/**
 * An admin's "Request more info" to a cleaner, kept in
 * cleaner_profiles.verification_flags.info_request so admins can see it's
 * waiting on the cleaner, and the cleaner can see what was asked and reply.
 * It closes when the cleaner replies or uploads a document.
 */
export type InfoRequest = {
  note: string;
  requested_at: string;
  requested_by: string;
  responded_at?: string | null;
  response?: string | null;
};

type Flags = Record<string, unknown> | null | undefined;

export function readInfoRequest(flags: Flags): InfoRequest | null {
  const raw = flags?.info_request;
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.note !== "string" || typeof row.requested_at !== "string") return null;
  return {
    note: row.note,
    requested_at: row.requested_at,
    requested_by: String(row.requested_by ?? ""),
    responded_at: typeof row.responded_at === "string" ? row.responded_at : null,
    response: typeof row.response === "string" ? row.response : null,
  };
}

/** The request still waiting on the cleaner, if any. */
export function openInfoRequest(flags: Flags) {
  const request = readInfoRequest(flags);
  return request && !request.responded_at ? request : null;
}

export function withInfoRequest(flags: Flags, note: string, adminId: string) {
  return {
    ...(flags ?? {}),
    info_request: {
      note,
      requested_at: new Date().toISOString(),
      requested_by: adminId,
      responded_at: null,
      response: null,
    } satisfies InfoRequest,
  };
}

/** Close the open request with the cleaner's reply (or what they did). */
export function withInfoResponse(flags: Flags, response: string) {
  const open = openInfoRequest(flags);
  if (!open) return flags ?? {};
  return {
    ...(flags ?? {}),
    info_request: {
      ...open,
      responded_at: new Date().toISOString(),
      response,
    } satisfies InfoRequest,
  };
}

export function withoutInfoRequest(flags: Flags) {
  const next = { ...(flags ?? {}) };
  delete next.info_request;
  return next;
}
