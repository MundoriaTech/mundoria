import { redirect } from "next/navigation";

import { BookingWizard } from "@/components/customer/booking-wizard";
import { getBookingDraftByToken } from "@/lib/bookings/drafts";
import { isBookingFlowStepId } from "@/lib/customer/booking-flow";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  normalizeStandard,
  recommendedStandardFor,
  SERVICES,
  SERVICE_CATEGORIES,
} from "@/lib/customer/services";
import type { BookingEntryLock } from "@/lib/customer/booking-flow";
import { normalizeUkPostcode } from "@/lib/customer/uk-postcode";
import {
  type HistoryRatingMood,
  type HistoryVisit,
} from "@/lib/customer/history-recommendation";
import { buildPrivateMetadata } from "@/lib/seo/site";
import { createServerClient } from "@/lib/supabase/server";
import type {
  Address,
  Booking,
  BookingDraft,
  CleanerPublicProfile,
  CleaningStandard,
  KnownCleaner,
  ServiceCategory,
  ServiceType,
} from "@/types/customer";

export const metadata = buildPrivateMetadata("Book a cleaner");
export const dynamic = "force-dynamic";

const serviceCategorySet = new Set(
  SERVICE_CATEGORIES.map((category) => category.value),
);
const serviceTypeSet = new Set(SERVICES.map((service) => service.value));

function canonicalService(value?: string) {
  if (value === "move_out") return "move_in";
  if (value === "postpartum") return "pregnancy_support";
  if (value === "same_day") return "one_off";
  // Retired: illness & injury recovery is no longer offered.
  if (value === "post_injury" || value === "illness_recovery") return undefined;
  return value;
}

function draftFromSearchParams(searchParams: {
  category?: string;
  focus?: string;
  service?: string;
}) {
  const rawService =
    searchParams.focus === "move" ? "move_in" : searchParams.service;
  const retiredToRecovery =
    rawService === "illness_recovery" || rawService === "post_injury";
  const requested = canonicalService(rawService);
  const category = serviceCategorySet.has(searchParams.category as ServiceCategory)
    ? (searchParams.category as ServiceCategory)
    : null;
  const serviceType = serviceTypeSet.has(requested as ServiceType)
    ? (requested as ServiceType)
    : null;
  const service = serviceType
    ? SERVICES.find(
        (item) => item.value === serviceType && item.hidden !== true,
      )
    : null;

  if (!category && !service && !retiredToRecovery) return undefined;

  const serviceTypeValue = service?.value ?? null;

  return {
    cleaningStandard: serviceTypeValue
      ? normalizeStandard(serviceTypeValue, recommendedStandardFor(serviceTypeValue))
      : null,
    frequencyChosen: false,
    isRecurring: false,
    preferSameCleaner: false,
    preferredCleanerId: null,
    rebookCleanerChoice: null,
    recurrencePattern: null,
    scheduledDate:
      rawService === "same_day"
        ? new Date().toISOString().slice(0, 10)
        : undefined,
    serviceCategory:
      service?.category ?? category ?? (retiredToRecovery ? "recovery" : null),
    serviceType: serviceTypeValue,
  } satisfies Partial<BookingDraft>;
}

function requestedProCoverage(value?: string) {
  if (!value) return [];
  return value
    .split(",")
    .map((part) => part.trim().toUpperCase())
    .filter((part) => /^[A-Z]{1,2}\d[A-Z\d]?$/.test(part))
    .slice(0, 24);
}

function requestedProName(value?: string) {
  const name = value?.trim().slice(0, 40) ?? "";
  if (!/^[A-Za-z][A-Za-z'’. -]{0,39}$/.test(name)) return null;
  return name;
}

function safeReturnTo(value?: string) {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

export default async function NewBookingPage({
  searchParams,
}: {
  searchParams: {
    category?: string;
    draft?: string;
    focus?: string;
    fresh?: string;
    cleaner?: string;
    keep?: string;
    postcode?: string;
    cover?: string;
    pro?: string;
    rebook?: string;
    returnTo?: string;
    service?: string;
    step?: string;
  };
}) {
  const supabase = createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && searchParams.rebook) {
    const params = new URLSearchParams({ rebook: searchParams.rebook });
    if (searchParams.keep === "1") params.set("keep", "1");
    if (searchParams.fresh === "1") params.set("fresh", "1");
    redirect(`/login?${new URLSearchParams({ redirectTo: `/booking/new?${params}` })}`);
  }

  let addresses: Address[] = [];
  let cleaningHistory: HistoryVisit[] = [];
  let knownCleaners: KnownCleaner[] = [];
  let customerEmail: string | null = null;
  let customerFirstName: string | null = null;
  let profileNeedsPhone = false;
  let initialDraft: Partial<BookingDraft> | undefined = draftFromSearchParams(
    searchParams,
  );
  let previousCleaner: CleanerPublicProfile | null = null;
  let resumePrepared = false;
  const fresh = searchParams.fresh === "1" || searchParams.fresh === "true";
  const entryLock: BookingEntryLock = initialDraft?.serviceType
    ? "service"
    : initialDraft?.serviceCategory
      ? "category"
      : null;
  const returnTo = safeReturnTo(searchParams.returnTo);

  if (user) {
    const [{ data }, { data: profile }] = await Promise.all([
      supabase
        .from("addresses")
        .select("*")
        .eq("customer_id", user.id)
        .is("archived_at", null)
        .order("is_default", { ascending: false }),
      supabase
        .from("profiles")
        .select("email, full_name, phone")
        .eq("id", user.id)
        .maybeSingle(),
    ]);
    addresses = (data ?? []) as Address[];
    const profileRow = profile as {
      email?: string | null;
      full_name?: string | null;
      phone?: string | null;
    } | null;
    customerEmail = profileRow?.email?.trim() || user.email || null;
    customerFirstName =
      profileRow?.full_name?.trim().split(/\s+/)[0] || null;
    profileNeedsPhone = !profileRow?.phone?.trim();
    cleaningHistory = await loadCleaningHistory(supabase, user.id);
    knownCleaners = await loadKnownCleaners(supabase, user.id);

    if (searchParams.rebook) {
      const { data: bookingData } = await supabase
        .from("bookings")
        .select("*")
        .eq("id", searchParams.rebook)
        .eq("customer_id", user.id)
        .single();
      const booking = bookingData as Booking | null;

      if (booking) {
        if (
          booking.cleaner_id &&
          !knownCleaners.some((cleaner) => cleaner.id === booking.cleaner_id)
        ) {
          const { data: cleaner } = await supabase
            .from("cleaner_public_profiles")
            .select("id, full_name, avatar_url, rating")
            .eq("id", booking.cleaner_id)
            .maybeSingle();
          const profile = cleaner as Pick<
            CleanerPublicProfile,
            "id" | "full_name" | "avatar_url" | "rating"
          > | null;
          if (profile) {
            knownCleaners = [
              {
                addressIds: [booking.address_id],
                avatarUrl: profile.avatar_url,
                fullName: profile.full_name,
                id: profile.id,
                lastVisitDate: booking.scheduled_date,
                rating: Number(profile.rating ?? 0),
                visitCount: 0,
              },
              ...knownCleaners,
            ];
          }
        }
        if (booking.cleaner_id) {
          const { data: cleaner } = await supabase
            .from("cleaner_public_profiles")
            .select("*")
            .eq("id", booking.cleaner_id)
            .maybeSingle();
          previousCleaner = (cleaner as CleanerPublicProfile | null) ?? null;
        }

        if (!addresses.some((address) => address.id === booking.address_id)) {
          const { data: bookedAddress } = await supabase
            .from("addresses")
            .select("*")
            .eq("id", booking.address_id)
            .eq("customer_id", user.id)
            .maybeSingle();
          if (bookedAddress) {
            addresses = [bookedAddress as Address, ...addresses];
          }
        }

        initialDraft = {
          addressId: booking.address_id,
          cleaningStandard: booking.cleaning_standard,
          estimatedDurationHours: booking.estimated_duration_hours,
          isRecurring: booking.is_recurring,
          preferSameCleaner: false,
          preferredCleanerId: null,
          propertyCondition: booking.property_condition,
          recentlyMoved: booking.recently_moved,
          rebookCleanerChoice: null,
          recurrencePattern: booking.recurrence_pattern,
          serviceCategory: booking.service_category,
          serviceType: booking.service_type,
          specialAttentionAreas: booking.special_attention_areas,
          specialInstructions: booking.special_instructions ?? "",
        };
        if (searchParams.keep === "1" && booking.cleaner_id && previousCleaner) {
          initialDraft = {
            ...initialDraft,
            preferSameCleaner: true,
            preferredCleanerId: booking.cleaner_id,
            rebookCleanerChoice: "same",
          };
        }
      } else if (searchParams.keep === "1") {
        return (
          <div className="mx-auto max-w-xl space-y-4 p-8">
            <p>This repeat-booking link is unavailable. Use the account that made the original booking, or book a new clean.</p>
            <a className="font-semibold underline" href="/booking/new">Book a new clean</a>
          </div>
        );
      }
    }

    if (searchParams.cleaner && !searchParams.rebook) {
      const match = knownCleaners.find(
        (cleaner) => cleaner.id === searchParams.cleaner,
      );
      if (match) {
        initialDraft = {
          ...(initialDraft ?? {}),
          preferSameCleaner: true,
          preferredCleanerId: match.id,
          rebookCleanerChoice: "same",
        };
      }
    }
  }

  // Resume link (abandoned-booking reminder, or a booking an admin prepared
  // for the customer): load the draft here, on the server. Doing it client
  // side only meant the prepared address — a saved address the wizard can
  // only see when its owner is signed in — never resolved for signed-out
  // customers, so checkout bounced them back to the start of a fresh
  // booking. With the draft and its address loaded up front, and the step
  // pinned in the URL, every customer continues at checkout (or the sign-in
  // gate just before it), exactly like a normal booking.
  if (searchParams.draft) {
    const row = await getBookingDraftByToken(searchParams.draft).catch(
      () => null,
    );
    if (!row || row.completed_at) {
      if (row?.completed_booking_id && user?.id === row.user_id) redirect(`/booking/${row.completed_booking_id}`);
      return <p className="mx-auto max-w-xl p-8" data-journey="draft-unavailable">This booking link is no longer available. Sign in to view your bookings, or contact Mundoria for an updated link.</p>;
    }
    if (user && row.user_id && user.id !== row.user_id) {
      return <p className="mx-auto max-w-xl p-8" data-journey="draft-other-customer">This booking was prepared for a different customer account. Sign out and use the email address that received the booking link.</p>;
    }
    if (row && !row.completed_at) {
      const savedDraft = (row.draft ?? {}) as Partial<BookingDraft>;
      initialDraft = { ...(initialDraft ?? {}), ...savedDraft };
      resumePrepared = Boolean(row.prepared_by);
      if (
        row.user_id &&
        savedDraft.addressId &&
        !addresses.some((address) => address.id === savedDraft.addressId)
      ) {
        const { data: draftAddress } = await createAdminClient()
          .from("addresses")
          .select("*")
          .eq("id", savedDraft.addressId)
          .eq("customer_id", row.user_id)
          .maybeSingle();
        if (draftAddress) {
          addresses = [draftAddress as Address, ...addresses];
        }
      }
      if (!searchParams.step) {
        const step =
          row.current_step &&
          row.current_step !== "checkout" &&
          isBookingFlowStepId(row.current_step)
            ? row.current_step
            : user
              ? "checkout"
              : "auth";
        redirect(
          `/booking/new?draft=${encodeURIComponent(searchParams.draft)}&step=${step}`,
        );
      }
    }
  }

  return (
    <BookingWizard
      cleaningHistory={cleaningHistory}
      customerEmail={customerEmail}
      customerFirstName={customerFirstName}
      entryLock={
        searchParams.rebook
          ? initialDraft?.serviceType
            ? "service"
            : null
          : entryLock
      }
      fresh={fresh}
      initialAddresses={addresses}
      initialDraft={initialDraft}
      initialPostcode={searchParams.draft || searchParams.rebook ? null : normalizeUkPostcode(searchParams.postcode)}
      knownCleaners={knownCleaners}
      previousCleaner={previousCleaner}
      profileNeedsPhone={profileNeedsPhone}
      requestedPro={requestedProName(searchParams.pro)}
      requestedProCoverage={requestedProCoverage(searchParams.cover)}
      resumePrepared={resumePrepared}
      resumeToken={searchParams.draft ?? null}
      returnTo={returnTo}
      suggestFromHistory={!searchParams.rebook}
      userId={user?.id ?? null}
    />
  );
}

async function loadKnownCleaners(
  supabase: ReturnType<typeof createServerClient>,
  customerId: string,
) {
  const { data } = await supabase
    .from("bookings")
    .select("address_id, cleaner_id, scheduled_date")
    .eq("customer_id", customerId)
    .eq("status", "completed")
    .not("cleaner_id", "is", null)
    .order("scheduled_date", { ascending: false })
    .limit(80);

  const grouped = new Map<
    string,
    { addressIds: Set<string>; lastVisitDate: string; visitCount: number }
  >();
  for (const row of (data ?? []) as Array<{
    address_id: string;
    cleaner_id: string | null;
    scheduled_date: string;
  }>) {
    if (!row.cleaner_id) continue;
    const current = grouped.get(row.cleaner_id);
    if (!current) {
      grouped.set(row.cleaner_id, {
        addressIds: new Set([row.address_id]),
        lastVisitDate: row.scheduled_date,
        visitCount: 1,
      });
      continue;
    }
    current.visitCount += 1;
    current.addressIds.add(row.address_id);
    if (row.scheduled_date > current.lastVisitDate) {
      current.lastVisitDate = row.scheduled_date;
    }
  }

  const ids = Array.from(grouped.keys()).slice(0, 6);
  if (!ids.length) return [];

  const { data: profiles } = await supabase
    .from("cleaner_public_profiles")
    .select("id, full_name, avatar_url, rating")
    .in("id", ids);

  const byId = new Map(
    (
      (profiles ?? []) as Array<{
        avatar_url: string | null;
        full_name: string;
        id: string;
        rating: number | null;
      }>
    ).map((profile) => [profile.id, profile]),
  );

  return ids.flatMap((id) => {
    const profile = byId.get(id);
    const summary = grouped.get(id);
    if (!profile || !summary) return [];
    return [
      {
        addressIds: Array.from(summary.addressIds),
        avatarUrl: profile.avatar_url,
        fullName: profile.full_name,
        id: profile.id,
        lastVisitDate: summary.lastVisitDate,
        rating: Number(profile.rating ?? 0),
        visitCount: summary.visitCount,
      } satisfies KnownCleaner,
    ];
  });
}

const HISTORY_MOODS = new Set<HistoryRatingMood>([
  "awful",
  "bad",
  "excellent",
  "fair",
  "good",
]);

const HISTORY_STANDARDS = new Set<CleaningStandard>([
  "comprehensive",
  "enhanced",
  "essential",
]);

const HISTORY_PATTERNS = new Set<HistoryVisit["recurrencePattern"]>([
  "custom",
  "fortnightly",
  "monthly",
  "weekly",
]);

async function loadCleaningHistory(
  supabase: ReturnType<typeof createServerClient>,
  customerId: string,
) {
  const { data } = await supabase
    .from("bookings")
    .select(
      "address_id, service_type, cleaning_standard, scheduled_date, is_recurring, recurrence_pattern, special_attention_areas, booking_add_ons(add_on_id), ratings(mood)",
    )
    .eq("customer_id", customerId)
    .eq("status", "completed")
    .order("scheduled_date", { ascending: false })
    .limit(40);

  const rows = (data ?? []) as Array<{
    address_id: string;
    booking_add_ons: { add_on_id: string }[] | null;
    cleaning_standard: string | null;
    is_recurring: boolean | null;
    ratings: { mood: string | null } | { mood: string | null }[] | null;
    recurrence_pattern: string | null;
    scheduled_date: string;
    service_type: string;
    special_attention_areas: string[] | null;
  }>;

  return rows.flatMap((row) => {
    if (!serviceTypeSet.has(row.service_type as ServiceType)) return [];
    if (!row.cleaning_standard || !HISTORY_STANDARDS.has(row.cleaning_standard as CleaningStandard)) {
      return [];
    }
    const rating = Array.isArray(row.ratings) ? row.ratings[0] : row.ratings;
    const mood = rating?.mood;
    const pattern = HISTORY_PATTERNS.has(
      row.recurrence_pattern as HistoryVisit["recurrencePattern"],
    )
      ? (row.recurrence_pattern as HistoryVisit["recurrencePattern"])
      : null;
    return [
      {
        addOnIds: (row.booking_add_ons ?? []).map((item) => item.add_on_id),
        addressId: row.address_id,
        cleaningStandard: row.cleaning_standard as CleaningStandard,
        isRecurring: Boolean(row.is_recurring),
        mood: mood && HISTORY_MOODS.has(mood as HistoryRatingMood)
          ? (mood as HistoryRatingMood)
          : null,
        recurrencePattern: pattern,
        scheduledDate: row.scheduled_date,
        serviceType: row.service_type as ServiceType,
        specialAttentionAreas: row.special_attention_areas ?? [],
      } satisfies HistoryVisit,
    ];
  });
}
