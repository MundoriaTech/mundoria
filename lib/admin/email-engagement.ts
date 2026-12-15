/**
 * Email engagement: which follow-up and lifecycle emails led to a booking.
 *
 * A booking counts as a conversion when the person made it within
 * CONVERSION_WINDOW_DAYS of being emailed. It is credited to the most recent
 * email before it (last touch), so one booking is never counted twice.
 * Clicks come from Resend's click tracking (email_clicks), keyed by the
 * provider message id; a person counts as clicked once per series.
 * Pure: the page loads the rows and passes them in.
 */

export const CONVERSION_WINDOW_DAYS = 7;
const WINDOW_MS = CONVERSION_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export type EngagementMessage = {
  created_at: string;
  enrollment_id: string | null;
  id: string;
  lead_id: string;
  provider_id: string | null;
  subject: string | null;
};

export type EngagementLead = {
  booked_at: string | null;
  email: string | null;
  first_name: string | null;
  id: string;
  last_name: string | null;
  profile_id: string | null;
};

export type EngagementBooking = {
  amount_total: number | null;
  created_at: string;
  customer_id: string;
  id: string;
  status: string | null;
};

export type CampaignRow = {
  clicked: number;
  clickRate: number;
  conversionRate: number;
  converted: number;
  key: string;
  label: string;
  people: number;
  revenue: number;
  sent: number;
};

export type ConversionRow = {
  amount: number | null;
  bookedAt: string;
  bookingId: string | null;
  bookingStatus: string | null;
  campaign: string;
  /** Whether they clicked a link in the credited email. */
  clicked: boolean;
  emailedAt: string;
  leadId: string;
  name: string;
  profileId: string | null;
  subject: string | null;
};

export type EmailEngagementSnapshot = {
  byCampaign: CampaignRow[];
  conversions: ConversionRow[];
  totals: { clicked: number; clickRate: number; conversionRate: number; converted: number; people: number; revenue: number; sent: number };
};

const JOURNEY_LABELS: Record<string, string> = {
  callback_request: "Callback request follow-ups",
  signup_no_booking: "Signed up, no booking",
  unfinished_booking: "Unfinished booking",
};

const LIFECYCLE_LABELS: Record<string, string> = {
  "customer.21": "Lifecycle: 30 days since last clean",
  "customer.22": "Lifecycle: one-off, try regular",
  "customer.24": "Lifecycle: 90 days inactive",
};

/** "lifecycle:customer.22:<profile>:<anchor>:send" → "customer.22". */
export function lifecycleIdFromKey(key: string) {
  const match = /^lifecycle:([a-z]+\.\d+):/.exec(key);
  return match ? match[1] : null;
}

export function campaignLabel(key: string) {
  if (key.startsWith("journey:")) {
    const id = key.slice("journey:".length);
    return JOURNEY_LABELS[id] ?? id.replace(/_/g, " ");
  }
  if (key.startsWith("lifecycle:")) {
    const id = key.slice("lifecycle:".length);
    return LIFECYCLE_LABELS[id] ?? `Lifecycle: ${id}`;
  }
  return "One-off emails and replies";
}

function cancelled(status: string | null) {
  return Boolean(status && /cancel/i.test(status));
}

function rate(converted: number, people: number) {
  return people ? converted / people : 0;
}

export function buildEmailEngagement(input: {
  bookings: EngagementBooking[];
  /** provider message ids that had at least one tracked click */
  clicked?: Set<string>;
  /** enrollment id → journey id */
  journeys: Map<string, string>;
  leads: EngagementLead[];
  /** provider message id → lifecycle email id (customer.22 …) */
  lifecycle: Map<string, string>;
  messages: EngagementMessage[];
}): EmailEngagementSnapshot {
  const leads = new Map(input.leads.map((lead) => [lead.id, lead]));
  const campaignOf = (message: EngagementMessage) => {
    const lifecycleId = message.provider_id ? input.lifecycle.get(message.provider_id) : undefined;
    if (lifecycleId) return `lifecycle:${lifecycleId}`;
    const journey = message.enrollment_id ? input.journeys.get(message.enrollment_id) : undefined;
    return journey ? `journey:${journey}` : "other";
  };

  const bookingsByProfile = new Map<string, EngagementBooking[]>();
  for (const booking of input.bookings) {
    const list = bookingsByProfile.get(booking.customer_id) ?? [];
    list.push(booking);
    bookingsByProfile.set(booking.customer_id, list);
  }

  const messagesByLead = new Map<string, EngagementMessage[]>();
  for (const message of input.messages) {
    const list = messagesByLead.get(message.lead_id) ?? [];
    list.push(message);
    messagesByLead.set(message.lead_id, list);
  }

  const clickedIds = input.clicked ?? new Set<string>();
  const wasClicked = (message: EngagementMessage) => Boolean(message.provider_id && clickedIds.has(message.provider_id));
  const clickedPeople = new Set<string>();
  const campaigns = new Map<string, { clicked: Set<string>; converted: Set<string>; people: Set<string>; revenue: number; sent: number }>();
  const bucket = (key: string) => {
    let row = campaigns.get(key);
    if (!row) {
      row = { clicked: new Set(), converted: new Set(), people: new Set(), revenue: 0, sent: 0 };
      campaigns.set(key, row);
    }
    return row;
  };
  for (const message of input.messages) {
    const row = bucket(campaignOf(message));
    row.sent += 1;
    row.people.add(message.lead_id);
    if (wasClicked(message)) {
      row.clicked.add(message.lead_id);
      clickedPeople.add(message.lead_id);
    }
  }

  const conversions: ConversionRow[] = [];
  messagesByLead.forEach((messages, leadId) => {
    const lead = leads.get(leadId);
    if (!lead) return;
    const sorted = messages.slice().sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    const events: { at: number; booking: EngagementBooking | null }[] = (
      lead.profile_id ? bookingsByProfile.get(lead.profile_id) ?? [] : []
    ).map((booking) => ({ at: Date.parse(booking.created_at), booking }));
    // A lead marked booked with no booking we can see (e.g. no linked account).
    if (!events.length && lead.booked_at) events.push({ at: Date.parse(lead.booked_at), booking: null });
    events.sort((a, b) => a.at - b.at);

    for (const event of events) {
      let touch: EngagementMessage | null = null;
      for (const message of sorted) {
        const sentAt = Date.parse(message.created_at);
        if (sentAt <= event.at && event.at - sentAt <= WINDOW_MS) touch = message;
      }
      if (!touch) continue;
      const key = campaignOf(touch);
      const row = bucket(key);
      const amount = event.booking?.amount_total ?? null;
      const counts = !cancelled(event.booking?.status ?? null);
      if (counts) {
        row.converted.add(leadId);
        row.revenue += amount ?? 0;
      }
      conversions.push({
        amount,
        bookedAt: new Date(event.at).toISOString(),
        bookingId: event.booking?.id ?? null,
        bookingStatus: event.booking?.status ?? null,
        campaign: campaignLabel(key),
        clicked: wasClicked(touch),
        emailedAt: touch.created_at,
        leadId,
        name: [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email || "Unknown",
        profileId: lead.profile_id,
        subject: touch.subject,
      });
    }
  });

  const byCampaign: CampaignRow[] = Array.from(campaigns.entries())
    .map(([key, row]) => ({
      clickRate: rate(row.clicked.size, row.people.size),
      clicked: row.clicked.size,
      conversionRate: rate(row.converted.size, row.people.size),
      converted: row.converted.size,
      key,
      label: campaignLabel(key),
      people: row.people.size,
      revenue: row.revenue,
      sent: row.sent,
    }))
    .filter((row) => row.sent > 0)
    .sort((a, b) => b.converted - a.converted || b.sent - a.sent);

  const convertedPeople = new Set(
    conversions.filter((row) => !cancelled(row.bookingStatus)).map((row) => row.leadId),
  );
  const people = messagesByLead.size;
  return {
    byCampaign,
    conversions: conversions.sort((a, b) => Date.parse(b.bookedAt) - Date.parse(a.bookedAt)),
    totals: {
      clicked: clickedPeople.size,
      clickRate: rate(clickedPeople.size, people),
      conversionRate: rate(convertedPeople.size, people),
      converted: convertedPeople.size,
      people,
      revenue: byCampaign.reduce((sum, row) => sum + row.revenue, 0),
      sent: input.messages.length,
    },
  };
}
