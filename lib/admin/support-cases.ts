import { createAdminClient } from "@/lib/supabase/admin";

export const SUPPORT_CASE_CATEGORIES = [
  "dispute",
  "inbox",
  "safety",
  "incident",
  "other",
] as const;
export type SupportCaseCategory = (typeof SUPPORT_CASE_CATEGORIES)[number];

export const SUPPORT_CASE_PRIORITIES = ["urgent", "high", "normal"] as const;
export type SupportCasePriority = (typeof SUPPORT_CASE_PRIORITIES)[number];

export const SUPPORT_CASE_STATUSES = [
  "open",
  "pending_customer",
  "pending_internal",
  "resolved",
  "closed",
] as const;
export type SupportCaseStatus = (typeof SUPPORT_CASE_STATUSES)[number];

export type SupportCaseRow = {
  booking_id: string | null;
  category: SupportCaseCategory;
  cleaner_id: string | null;
  created_at: string;
  customer_id: string | null;
  dispute_id: string | null;
  first_responded_at: string | null;
  id: string;
  incident_id: string | null;
  is_sensitive: boolean;
  owner_id: string | null;
  priority: SupportCasePriority;
  resolution_summary: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  safety_alert_id: string | null;
  sla_first_response_due_at: string | null;
  sla_resolve_due_at: string | null;
  status: SupportCaseStatus;
  subject: string;
  support_conversation_id: string | null;
  updated_at: string;
};

const CASE_SELECT =
  "id,subject,category,priority,status,booking_id,customer_id,cleaner_id,dispute_id,support_conversation_id,safety_alert_id,incident_id,owner_id,is_sensitive,sla_first_response_due_at,sla_resolve_due_at,first_responded_at,resolved_at,resolved_by,resolution_summary,created_at,updated_at";

/** D-08 defaults: urgent first response 1h; standard 4h; resolve in 48h. */
export function supportCaseSlaDueAts(priority: SupportCasePriority, from = new Date()) {
  const firstHours = priority === "urgent" ? 1 : priority === "high" ? 2 : 4;
  const resolveHours = priority === "urgent" ? 24 : 48;
  return {
    slaFirstResponseDueAt: new Date(
      from.getTime() + firstHours * 60 * 60 * 1000,
    ).toISOString(),
    slaResolveDueAt: new Date(
      from.getTime() + resolveHours * 60 * 60 * 1000,
    ).toISOString(),
  };
}

export function supportCaseReference(id: string) {
  return `MUN-CASE-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

export async function ensureSupportCase(input: {
  bookingId?: string | null;
  category: SupportCaseCategory;
  cleanerId?: string | null;
  customerId?: string | null;
  disputeId?: string | null;
  incidentId?: string | null;
  isSensitive?: boolean;
  priority?: SupportCasePriority;
  safetyAlertId?: string | null;
  subject: string;
  supportConversationId?: string | null;
}): Promise<SupportCaseRow> {
  const admin = createAdminClient();
  const priority = input.priority ?? "normal";
  const isSensitive =
    input.isSensitive ??
    (input.category === "safety" || Boolean(input.safetyAlertId));

  if (input.disputeId) {
    const { data: existing } = await admin
      .from("support_cases")
      .select(CASE_SELECT)
      .eq("dispute_id", input.disputeId)
      .maybeSingle();
    if (existing) return existing as SupportCaseRow;
  }
  if (input.supportConversationId) {
    const { data: existing } = await admin
      .from("support_cases")
      .select(CASE_SELECT)
      .eq("support_conversation_id", input.supportConversationId)
      .maybeSingle();
    if (existing) return existing as SupportCaseRow;
  }
  if (input.safetyAlertId) {
    const { data: existing } = await admin
      .from("support_cases")
      .select(CASE_SELECT)
      .eq("safety_alert_id", input.safetyAlertId)
      .maybeSingle();
    if (existing) return existing as SupportCaseRow;
  }
  if (input.incidentId) {
    const { data: existing } = await admin
      .from("support_cases")
      .select(CASE_SELECT)
      .eq("incident_id", input.incidentId)
      .maybeSingle();
    if (existing) return existing as SupportCaseRow;
  }

  const sla = supportCaseSlaDueAts(priority);
  const { data, error } = await admin
    .from("support_cases")
    .insert({
      booking_id: input.bookingId ?? null,
      category: input.category,
      cleaner_id: input.cleanerId ?? null,
      customer_id: input.customerId ?? null,
      dispute_id: input.disputeId ?? null,
      incident_id: input.incidentId ?? null,
      is_sensitive: isSensitive,
      priority,
      safety_alert_id: input.safetyAlertId ?? null,
      sla_first_response_due_at: sla.slaFirstResponseDueAt,
      sla_resolve_due_at: sla.slaResolveDueAt,
      subject: input.subject.slice(0, 200),
      support_conversation_id: input.supportConversationId ?? null,
    })
    .select(CASE_SELECT)
    .single();
  if (error) {
    // Unique race: re-read.
    if (error.code === "23505") {
      if (input.disputeId) {
        const { data: raced } = await admin
          .from("support_cases")
          .select(CASE_SELECT)
          .eq("dispute_id", input.disputeId)
          .maybeSingle();
        if (raced) return raced as SupportCaseRow;
      }
      if (input.supportConversationId) {
        const { data: raced } = await admin
          .from("support_cases")
          .select(CASE_SELECT)
          .eq("support_conversation_id", input.supportConversationId)
          .maybeSingle();
        if (raced) return raced as SupportCaseRow;
      }
    }
    throw new Error(error.message);
  }
  return data as SupportCaseRow;
}

export async function updateSupportCase(
  caseId: string,
  patch: {
    ownerId?: string | null;
    priority?: SupportCasePriority;
    resolutionSummary?: string | null;
    resolvedBy?: string | null;
    status?: SupportCaseStatus;
  },
) {
  const admin = createAdminClient();
  const updates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (patch.ownerId !== undefined) updates.owner_id = patch.ownerId;
  if (patch.priority !== undefined) updates.priority = patch.priority;
  if (patch.status !== undefined) {
    updates.status = patch.status;
    if (patch.status === "resolved" || patch.status === "closed") {
      updates.resolved_at = new Date().toISOString();
      if (patch.resolvedBy) updates.resolved_by = patch.resolvedBy;
    }
  }
  if (patch.resolutionSummary !== undefined) {
    updates.resolution_summary = patch.resolutionSummary;
  }
  const { data, error } = await admin
    .from("support_cases")
    .update(updates)
    .eq("id", caseId)
    .select(CASE_SELECT)
    .single();
  if (error) throw new Error(error.message);
  return data as SupportCaseRow;
}

export async function touchSupportCaseFirstResponse(caseId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("support_cases")
    .select("id,first_responded_at")
    .eq("id", caseId)
    .maybeSingle();
  if (!data || data.first_responded_at) return;
  await admin
    .from("support_cases")
    .update({
      first_responded_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", caseId)
    .is("first_responded_at", null);
}

export async function syncSupportCaseFromDispute(input: {
  disputeId: string;
  status: "resolved" | "closed" | "under_review" | "open";
}) {
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("support_cases")
    .select("id,first_responded_at")
    .eq("dispute_id", input.disputeId)
    .maybeSingle();
  if (!existing) return;

  if (input.status === "resolved" || input.status === "closed") {
    await admin
      .from("support_cases")
      .update({
        resolved_at: new Date().toISOString(),
        status: input.status === "closed" ? "closed" : "resolved",
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
    return;
  }
  if (input.status === "under_review") {
    await admin
      .from("support_cases")
      .update({
        first_responded_at:
          existing.first_responded_at ?? new Date().toISOString(),
        status: "pending_internal",
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
  }
}

export async function syncSupportCaseFromConversation(input: {
  conversationId: string;
  status: "open" | "closed";
}) {
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("support_cases")
    .select("id")
    .eq("support_conversation_id", input.conversationId)
    .maybeSingle();
  if (!existing) return;
  await admin
    .from("support_cases")
    .update({
      resolved_at:
        input.status === "closed" ? new Date().toISOString() : null,
      status: input.status === "closed" ? "closed" : "open",
      updated_at: new Date().toISOString(),
    })
    .eq("id", existing.id);
}

export async function listSupportCases(filters: {
  category?: string;
  includeSensitive?: boolean;
  owner?: "mine" | "unassigned" | "all";
  ownerId?: string | null;
  priority?: string;
  q?: string;
  status?: string;
} = {}) {
  const admin = createAdminClient();
  let query = admin
    .from("support_cases")
    .select(
      `${CASE_SELECT},customer:profiles!support_cases_customer_id_fkey(full_name,email),owner:profiles!support_cases_owner_id_fkey(full_name)`,
    )
    .order("created_at", { ascending: false })
    .limit(300);

  if (!filters.status || filters.status === "queue") {
    query = query.in("status", ["open", "pending_customer", "pending_internal"]);
  } else if (filters.status !== "all") {
    query = query.eq("status", filters.status);
  }
  if (filters.priority && filters.priority !== "all") {
    query = query.eq("priority", filters.priority);
  }
  if (filters.category && filters.category !== "all") {
    query = query.eq("category", filters.category);
  }
  if (!filters.includeSensitive) {
    query = query.eq("is_sensitive", false);
  }
  if (filters.owner === "unassigned") {
    query = query.is("owner_id", null);
  } else if (filters.owner === "mine" && filters.ownerId) {
    query = query.eq("owner_id", filters.ownerId);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const q = filters.q?.trim().toLowerCase() ?? "";
  return (data ?? [])
    .map((row) => {
      const customer = Array.isArray(row.customer) ? row.customer[0] : row.customer;
      const owner = Array.isArray(row.owner) ? row.owner[0] : row.owner;
      return {
        ...(row as unknown as SupportCaseRow),
        customerEmail: (customer?.email as string | null) ?? null,
        customerName: (customer?.full_name as string | null) ?? null,
        ownerName: (owner?.full_name as string | null) ?? null,
        reference: supportCaseReference(row.id as string),
      };
    })
    .filter((row) => {
      if (!q) return true;
      return (
        row.subject.toLowerCase().includes(q) ||
        row.reference.toLowerCase().includes(q) ||
        row.customerName?.toLowerCase().includes(q) ||
        row.customerEmail?.toLowerCase().includes(q)
      );
    });
}

export async function getSupportCase(id: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("support_cases")
    .select(
      `${CASE_SELECT},customer:profiles!support_cases_customer_id_fkey(id,full_name,email),owner:profiles!support_cases_owner_id_fkey(id,full_name),cleaner:profiles!support_cases_cleaner_id_fkey(id,full_name)`,
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const customer = Array.isArray(data.customer) ? data.customer[0] : data.customer;
  const owner = Array.isArray(data.owner) ? data.owner[0] : data.owner;
  const cleaner = Array.isArray(data.cleaner) ? data.cleaner[0] : data.cleaner;
  return {
    ...(data as unknown as SupportCaseRow),
    cleanerName: (cleaner?.full_name as string | null) ?? null,
    customerEmail: (customer?.email as string | null) ?? null,
    customerName: (customer?.full_name as string | null) ?? null,
    ownerName: (owner?.full_name as string | null) ?? null,
    reference: supportCaseReference(data.id as string),
  };
}

/** One-shot backfill for open disputes, inbox, safety, and incidents. */
export async function backfillSupportCases() {
  const { isSensitiveIncident } = await import("@/lib/admin/sensitive-cases");
  const admin = createAdminClient();
  let created = 0;

  const { data: disputes } = await admin
    .from("disputes")
    .select("id,booking_id,raised_by,type,description,status,booking:bookings(customer_id,cleaner_id)")
    .in("status", ["open", "under_review"])
    .limit(500);
  for (const dispute of disputes ?? []) {
    const booking = Array.isArray(dispute.booking)
      ? dispute.booking[0]
      : dispute.booking;
    await ensureSupportCase({
      bookingId: dispute.booking_id as string,
      category: "dispute",
      cleanerId: (booking?.cleaner_id as string | null) ?? null,
      customerId:
        (booking?.customer_id as string | null) ??
        (dispute.raised_by as string | null),
      disputeId: dispute.id as string,
      priority: "high",
      subject:
        (dispute.description as string | null)?.slice(0, 120) ||
        `Dispute (${dispute.type})`,
    });
    created += 1;
  }

  const { data: conversations } = await admin
    .from("support_conversations")
    .select("id,user_id,subject,guest_name,status")
    .eq("status", "open")
    .limit(500);
  for (const conversation of conversations ?? []) {
    await ensureSupportCase({
      category: "inbox",
      customerId: (conversation.user_id as string | null) ?? null,
      priority: "normal",
      subject:
        (conversation.subject as string | null) ||
        (conversation.guest_name
          ? `Message from ${conversation.guest_name}`
          : "Support message"),
      supportConversationId: conversation.id as string,
    });
    created += 1;
  }

  const { data: safety } = await admin
    .from("booking_safety_alerts")
    .select("id,booking_id,customer_id,cleaner_id,reason,status")
    .in("status", ["open", "acknowledged", "in_progress"])
    .limit(500);
  for (const alert of safety ?? []) {
    await ensureSupportCase({
      bookingId: alert.booking_id as string,
      category: "safety",
      cleanerId: (alert.cleaner_id as string | null) ?? null,
      customerId: (alert.customer_id as string | null) ?? null,
      isSensitive: true,
      priority: "urgent",
      safetyAlertId: alert.id as string,
      subject: `Safety alert: ${alert.reason}`,
    });
    created += 1;
  }

  const { data: incidents } = await admin
    .from("cleaner_incidents")
    .select(
      "id,booking_id,cleaner_id,title,category,severity,riddor_required,status",
    )
    .in("status", ["submitted", "under_review", "action_required"])
    .limit(500);
  for (const incident of incidents ?? []) {
    await ensureSupportCase({
      bookingId: (incident.booking_id as string | null) ?? null,
      category: "incident",
      cleanerId: incident.cleaner_id as string,
      incidentId: incident.id as string,
      isSensitive: isSensitiveIncident(incident),
      priority:
        incident.severity === "emergency" || incident.severity === "urgent"
          ? "urgent"
          : "high",
      subject: (incident.title as string) || "Cleaner incident",
    });
    created += 1;
  }

  return { created };
}
