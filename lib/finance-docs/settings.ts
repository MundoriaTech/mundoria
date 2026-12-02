import { z } from "zod";

import { MUNDORIA_IDENTITY, registeredOfficeLine } from "@/lib/seo/identity";
import { createAdminClient } from "@/lib/supabase/admin";

/** Company details and tax treatment printed on financial documents. */
export const documentSettingsSchema = z.object({
  company_name: z.string().trim().max(160).default(""),
  company_number: z.string().trim().max(40).default(""),
  registered_office: z.string().trim().max(300).default(""),
  support_email: z.string().trim().max(160).default(""),
  /** Bookings charged on or after this date get documents (YYYY-MM-DD). */
  documents_from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .default("2026-11-01"),
  /** Agent: the cleaner supplies the clean, Mundoria earns commission. Principal: Mundoria supplies it. */
  supply_model: z.enum(["agent", "principal"]).default("agent"),
  vat_number: z.string().trim().max(40).default(""),
  /** VAT applies to documents issued on or after this date, once a number is set. */
  vat_from: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/)
    .default(""),
  vat_rate_percent: z.number().min(0).max(50).default(20),
});

export type DocumentSettings = z.infer<typeof documentSettingsSchema>;

export function normalizeDocumentSettings(raw: unknown): DocumentSettings {
  const parsed = documentSettingsSchema.safeParse(raw ?? {});
  const value = parsed.success ? parsed.data : documentSettingsSchema.parse({});
  return {
    ...value,
    company_name: value.company_name || MUNDORIA_IDENTITY.legalName,
    company_number: value.company_number || MUNDORIA_IDENTITY.companyNumber || "",
    registered_office: value.registered_office || registeredOfficeLine() || "",
    support_email: value.support_email || MUNDORIA_IDENTITY.supportEmail,
  };
}

export async function getDocumentSettings() {
  const { data } = await createAdminClient()
    .from("platform_settings")
    .select("document_settings")
    .eq("id", true)
    .maybeSingle();
  return normalizeDocumentSettings(data?.document_settings);
}

/** London calendar date of an instant. */
export function londonDate(at: Date = new Date()) {
  return at.toLocaleDateString("en-CA", { timeZone: "Europe/London" });
}

/** Whether VAT applies to a document issued at this moment. */
export function vatActive(settings: DocumentSettings, at: Date = new Date()) {
  return Boolean(settings.vat_number && settings.vat_from && settings.vat_from <= londonDate(at));
}

/** VAT inside a VAT-inclusive amount, to the penny. */
export function vatInside(grossPence: number, ratePercent: number) {
  if (!ratePercent) return 0;
  return Math.round((grossPence * ratePercent) / (100 + ratePercent));
}
