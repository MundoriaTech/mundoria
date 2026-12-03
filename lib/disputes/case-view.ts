/** Columns the customer's case tracker needs. */
export const DISPUTE_CASE_COLUMNS =
  "id,booking_id,status,description,evidence_urls,preferred_resolution,info_request,info_requested_at,customer_reply,customer_replied_at,resolution_offer,resolution_offer_status,resolution_offered_at,resolution_notes,resolved_at,created_at,category_path,structured_metadata,booking:bookings(service_type,scheduled_date,scheduled_start_time)";

type CaseRow = {
  booking: unknown;
  booking_id: string;
  category_path: string[] | null;
  created_at: string;
  customer_replied_at: string | null;
  customer_reply: string | null;
  description: string;
  evidence_urls: string[] | null;
  id: string;
  info_request: string | null;
  info_requested_at: string | null;
  preferred_resolution: string | null;
  resolution_notes: string | null;
  resolution_offer: string | null;
  resolution_offer_status: string | null;
  resolution_offered_at: string | null;
  resolved_at: string | null;
  status: string;
  structured_metadata: { selected_label?: string } | null;
};

/**
 * Where the case is, in the customer's words:
 * received → reviewing → action_required / resolution_offered → resolved.
 */
export function caseStage(row: Pick<
  CaseRow,
  | "customer_replied_at"
  | "info_requested_at"
  | "resolution_offer_status"
  | "status"
>) {
  if (row.status === "resolved" || row.status === "closed") return "resolved";
  if (row.resolution_offer_status === "offered") return "resolution_offered";
  if (
    row.info_requested_at &&
    (!row.customer_replied_at || row.customer_replied_at < row.info_requested_at)
  ) {
    return "action_required";
  }
  if (row.status === "under_review") return "reviewing";
  return "received";
}

/** MUN-SUP- plus the first 6 characters of the id, upper-cased. */
export function caseReference(id: string) {
  return `MUN-SUP-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

export function caseView(raw: unknown) {
  const row = raw as CaseRow;
  const booking = (Array.isArray(row.booking) ? row.booking[0] : row.booking) as
    | { scheduled_date?: string; scheduled_start_time?: string; service_type?: string }
    | null;
  return {
    bookingId: row.booking_id,
    createdAt: row.created_at,
    customerReply: row.customer_reply,
    description: row.description,
    id: row.id,
    infoRequest: row.info_request,
    issueLabel: row.structured_metadata?.selected_label ?? row.category_path?.at(-1) ?? "Issue",
    photos: row.evidence_urls ?? [],
    preferredResolution: row.preferred_resolution,
    reference: caseReference(row.id),
    resolutionNotes: row.resolution_notes,
    resolutionOffer: row.resolution_offer,
    resolutionOfferStatus: row.resolution_offer_status,
    resolvedAt: row.resolved_at,
    service: booking
      ? {
          date: booking.scheduled_date ?? null,
          serviceType: booking.service_type ?? null,
          time: String(booking.scheduled_start_time ?? "").slice(0, 5) || null,
        }
      : null,
    stage: caseStage(row),
  };
}
