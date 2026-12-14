import * as Sentry from "@sentry/nextjs";

import {
  isPermanentZohoCode,
  readZohoRecordResult,
  ZohoPermanentError,
  zohoErrorCode,
  zohoFetch,
  zohoOrigin,
} from "@/lib/zoho/http";
import {
  RECRUIT_LIFECYCLE,
  RECRUIT_ORIGIN,
  RECRUIT_SOURCE,
  zohoDateTime,
} from "@/lib/zoho/mapping";
import { maySyncZohoEmail } from "@/lib/zoho/preview";

type ZohoCandidate = {
  email: string;
  fullName: string;
  phone?: string | null;
  userId: string;
};

type CandidateEnrichment = {
  /** Cleaner account just created (sign-up or first OAuth sign-in). */
  accountCreated?: boolean;
  applicationReference?: string;
  applicationSubmitted?: boolean;
  /** Profile edit: send name/phone only, leave the hiring fields alone. */
  identityOnly?: boolean;
  /** Onboarding call booked in the application (ISO time). */
  interviewAt?: string | null;
};

type CachedToken = {
  accessToken: string;
  apiDomain: string;
  expiresAt: number;
};

let cachedToken: CachedToken | null = null;

function accountsUrl() {
  return (
    process.env.ZOHO_RECRUIT_ACCOUNTS_URL?.trim().replace(/\/$/, "") ||
    "https://accounts.zoho.eu"
  );
}

function defaultApiDomain() {
  return (
    process.env.ZOHO_RECRUIT_API_DOMAIN?.trim().replace(/\/$/, "") ||
    zohoOrigin(accountsUrl(), "accounts").replace("accounts.", "recruit.")
  );
}

function credentials() {
  const clientId = process.env.ZOHO_RECRUIT_CLIENT_ID?.trim();
  const clientSecret = process.env.ZOHO_RECRUIT_CLIENT_SECRET?.trim();
  const refreshToken = process.env.ZOHO_RECRUIT_REFRESH_TOKEN?.trim();
  if (!clientId || !clientSecret || !refreshToken) return null;
  return { clientId, clientSecret, refreshToken };
}

/** True when Zoho Recruit OAuth env is fully configured. */
export function isZohoRecruitConfigured() {
  return Boolean(credentials());
}

function splitName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { firstName: "", lastName: "Mundoria cleaner" };
  }
  if (parts.length === 1) {
    return { firstName: "", lastName: parts[0] };
  }
  return {
    firstName: parts.slice(0, -1).join(" "),
    lastName: parts.slice(-1)[0],
  };
}

function additionalInfo(
  person: ZohoCandidate,
  enrichment?: CandidateEnrichment,
) {
  return [
    `Mundoria user id: ${person.userId}`,
    "Role: cleaner",
    enrichment?.applicationSubmitted ? "Application: submitted" : "Signup",
    enrichment?.applicationReference
      ? `Reference: ${enrichment.applicationReference}`
      : null,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 2000);
}

async function getAccessToken(): Promise<CachedToken | null> {
  const creds = credentials();
  if (!creds) return null;

  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60_000) {
    return cachedToken;
  }

  const body = new URLSearchParams({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    grant_type: "refresh_token",
    refresh_token: creds.refreshToken,
  });

  const response = await zohoFetch(`${zohoOrigin(accountsUrl(), "accounts")}/oauth/v2/token`, {
    body,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(`Zoho Recruit token refresh failed (${response.status})`);
  }

  const json = (await response.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
  } | null;

  if (!json?.access_token) {
    throw new Error("Zoho Recruit token refresh returned no access_token");
  }

  cachedToken = {
    accessToken: json.access_token,
    // Recruit v2 uses the recruit service origin, even when OAuth returns zohoapis.
    apiDomain: zohoOrigin(defaultApiDomain(), "recruit"),
    expiresAt: now + Math.max(60, Number(json.expires_in ?? 3600)) * 1000,
  };
  return cachedToken;
}

// Only enable automatic routing for a verified opening. Never publish a job,
// move an applicant to a hiring stage or contact them as part of this call.
export async function associateCleanerApplication(candidateId: string, opening: string) {
  if (!/^\d+$/.test(candidateId) || !/^\d+$/.test(opening)) throw new ZohoPermanentError("RECRUIT_INVALID_OPENING_OR_CANDIDATE");
  const token = await getAccessToken();
  if (!token) throw new ZohoPermanentError("RECRUIT_NOT_CONFIGURED");
  const response = await zohoFetch(`${token.apiDomain}/recruit/v2/Candidates/actions/associate`, {
    method: "PUT",
    headers: { Authorization: `Zoho-oauthtoken ${token.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({data:[{ids:[candidateId],jobids:[opening]}]}),
  });
  if (response.status === 401) cachedToken = null;
  const result = await readZohoRecordResult(response);
  if ((response.ok && result.status === "success" && result.code === "SUCCESS") || result.code === "ALREADY_ASSOCIATED") return;
  const message = `RECRUIT_ASSOCIATION_${zohoErrorCode(result.code)}`;
  throw isPermanentZohoCode(result.code) ? new ZohoPermanentError(message) : new Error(message);
}

async function upsertCandidate(record: Record<string, unknown>) {
  const token = await getAccessToken();
  if (!token) return null;

  const response = await zohoFetch(
    `${token.apiDomain}/recruit/v2/Candidates/upsert`,
    {
      body: JSON.stringify({
        data: [record],
        duplicate_check_fields: ["Email"],
      }),
      headers: {
        Authorization: `Zoho-oauthtoken ${token.accessToken}`,
        "Content-Type": "application/json",
      },
      method: "POST",
    },
  );

  if (response.status === 401) cachedToken = null;
  return { response, result: await readZohoRecordResult(response) };
}

function identityRecord(person: ZohoCandidate) {
  const { firstName, lastName } = splitName(person.fullName);
  return {
    Email: person.email,
    First_Name: firstName || undefined,
    Last_Name: lastName,
    Phone: person.phone?.trim() || undefined,
  };
}

/**
 * The org's own candidate fields (Mundoria_User_ID, lifecycle stage,
 * application reference, onboarding call). Source and Origin are set only
 * when the website is where the candidate came from.
 */
function hiringFields(person: ZohoCandidate, enrichment?: CandidateEnrichment) {
  if (!enrichment || enrichment.identityOnly) return {};
  const fields: Record<string, unknown> = {
    Mundoria_User_ID: person.userId,
    Origin: RECRUIT_ORIGIN,
    Source: RECRUIT_SOURCE,
  };
  if (enrichment.applicationSubmitted) {
    fields.Cleaner_Lifecycle_Stage = RECRUIT_LIFECYCLE.applicationSubmitted;
    fields.Application_Submitted_At = zohoDateTime(Date.now());
    if (enrichment.applicationReference) fields.Application_Reference = enrichment.applicationReference;
    if (enrichment.interviewAt) {
      fields.Onboarding_Call_At = zohoDateTime(enrichment.interviewAt);
      fields.Onboarding_Call_Status = "Scheduled";
    }
  } else if (enrichment.accountCreated) {
    fields.Cleaner_Lifecycle_Stage = RECRUIT_LIFECYCLE.accountCreated;
  }
  return fields;
}

/**
 * Upsert a cleaner Candidate by Email. Soft-fails when Recruit is unset or errors.
 */
export async function upsertZohoCandidate(
  person: ZohoCandidate,
  enrichment?: CandidateEnrichment,
) {
  if (!isZohoRecruitConfigured()) return;
  const email = person.email.trim().toLowerCase();
  if (!maySyncZohoEmail(email)) return;

  const identity = identityRecord({ ...person, email });
  const full = enrichment?.identityOnly
    ? identity
    : {
        ...identity,
        ...hiringFields({ ...person, email }, enrichment),
        Additional_Info: additionalInfo({ ...person, email }, enrichment),
      };

  try {
    let outcome = await upsertCandidate(full);
    // A field this org does not have (or a value it rejects) should not cost
    // the candidate record: retry with the identity fields only.
    const rejected = outcome?.result.details?.api_name;
    if (outcome?.result.status === "error" && rejected && !(rejected in identity)) {
      Sentry.captureMessage(`Zoho Recruit rejected candidate field ${rejected}`, "warning");
      outcome = await upsertCandidate(identity);
    }
    if (outcome && (!outcome.response.ok || outcome.result.status !== "success" || !outcome.result.details?.id)) {
      throw new Error(`Zoho Recruit Candidates upsert failed (${outcome.response.status}, ${zohoErrorCode(outcome.result.code)})`);
    }
  } catch (error) {
    Sentry.captureException(error);
  }
}

/**
 * Upsert a candidate with the given hiring fields and return its id. Throws
 * (for the sync queue). A field or value the org rejects is dropped and the
 * rest is sent again, so one bad field never blocks the others.
 */
export async function upsertZohoCandidateStrict(
  person: ZohoCandidate,
  fields: Record<string, unknown>,
) {
  if (!isZohoRecruitConfigured()) throw new ZohoPermanentError("Zoho Recruit credentials are missing");
  const email = person.email.trim().toLowerCase();
  const identity = identityRecord({ ...person, email });
  let record: Record<string, unknown> = { ...identity, ...fields };
  const dropped: string[] = [];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const outcome = await upsertCandidate(record);
    if (!outcome) throw new ZohoPermanentError("Zoho Recruit credentials are missing");
    const { response, result } = outcome;
    if (response.ok && result.status === "success" && result.details?.id) {
      if (dropped.length) Sentry.captureMessage(`Zoho Recruit rejected candidate fields: ${dropped.join(", ")}`, "warning");
      const opening = process.env.ZOHO_RECRUIT_CLEANER_OPENING_ID?.trim();
      if (opening && record.Application_Reference && record.Mundoria_User_ID &&
        ![RECRUIT_LIFECYCLE.rejected, RECRUIT_LIFECYCLE.activeCleaner, RECRUIT_LIFECYCLE.onHold].some(stage => stage === record.Cleaner_Lifecycle_Stage)) {
        await associateCleanerApplication(result.details.id, opening);
      }
      return result.details.id;
    }
    const rejected = result.details?.api_name;
    if (result.status === "error" && rejected && rejected in record && !(rejected in identity)) {
      if (["Application_Reference", "Mundoria_User_ID", "Cleaner_Availability", "Onboarding_Call_At",
        "Onboarding_Call_Status", "Service_Areas", "Cleaning_Specialities"].includes(rejected)) {
        throw new ZohoPermanentError(`RECRUIT_REQUIRED_FIELD_${rejected}`);
      }
      dropped.push(rejected);
      const { [rejected]: _omit, ...rest } = record;
      void _omit;
      record = rest;
      continue;
    }
    const message = `Zoho Recruit Candidates upsert failed (${response.status}, ${zohoErrorCode(result.code)})`;
    throw isPermanentZohoCode(result.code) ? new ZohoPermanentError(message) : new Error(message);
  }
  throw new ZohoPermanentError(`Zoho Recruit kept rejecting candidate fields: ${dropped.join(", ")}`);
}
