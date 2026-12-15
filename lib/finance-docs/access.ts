import type { FinancialDocument } from "@/lib/finance-docs/issue";
import { createAdminClient } from "@/lib/supabase/admin";

/** Customers see their invoices and credit notes; cleaners their settlement statements only; admins all. */
export function canView(doc: FinancialDocument, viewer: { id: string; role: string | null }) {
  if (viewer.role === "admin") return true;
  if ((doc.doc_type === "invoice" || doc.doc_type === "credit_note") && doc.customer_id === viewer.id) return true;
  // Commission invoices are Mundoria's record; cleaners never see commission.
  if (doc.doc_type === "settlement" && doc.cleaner_id === viewer.id) return true;
  return false;
}

/** A settlement's payout date and reference, added when the payout is sent. */
export async function settlementPayoutDetails(doc: FinancialDocument): Promise<Array<[string, string]>> {
  if (doc.doc_type !== "settlement" || !doc.booking_id || !doc.cleaner_id) return [];
  const { data: items } = await createAdminClient()
    .from("payout_items")
    .select("kind,stripe_transfer_id,transferred_at,payout_id")
    .eq("booking_id", doc.booking_id)
    .eq("cleaner_id", doc.cleaner_id)
    .neq("kind", "tip");
  const sent = (items ?? []).filter((item) => item.transferred_at);
  if (!sent.length) return [["Payout", "Not sent yet: goes out in your next payout"]];
  const last = sent.map((item) => String(item.transferred_at)).sort().at(-1) as string;
  return [
    [
      "Paid to you",
      new Date(last).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/London", year: "numeric" }),
    ],
    ["Payout reference", sent.map((item) => item.stripe_transfer_id).filter(Boolean).join(", ")],
  ];
}

export function documentFilename(doc: FinancialDocument) {
  return `Mundoria-${doc.number}.pdf`;
}
