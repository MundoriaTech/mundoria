import { extraTimeCleanerPence } from "@/lib/payments/cleaner-pay";

type Extension = { minutes: number; status: string };
type ExtensionCharge = { amount_pence: number; charged_at?: string | null; status: string };

export function extraTimeChargeBreakdown(rows: readonly ExtensionCharge[]) {
  let approvedPence = 0;
  let chargedPence = 0;
  let failedPence = 0;
  for (const row of rows) {
    if (row.status === "charged" || (row.status === "failed" && row.charged_at)) {
      chargedPence += row.amount_pence;
    } else if (row.status === "approved") {
      approvedPence += row.amount_pence;
    } else if (row.status === "failed") {
      failedPence += row.amount_pence;
    }
  }
  return {
    approvedPence,
    chargedPence,
    failedPence,
    totalPence: approvedPence + chargedPence + failedPence,
    outstandingPence: approvedPence + failedPence,
  };
}

export function agreedExtraTimeChargePence(rows: readonly ExtensionCharge[]) {
  return extraTimeChargeBreakdown(rows).totalPence;
}

/** Prefer the payout ledger for charged time, alongside pay for agreed time awaiting collection. */
export function agreedExtraTimePayPence(
  rows: readonly Extension[],
  cleanerRatePence: number,
  recordedPayPence?: number,
) {
  let chargedMinutes = 0;
  let unchargedMinutes = 0;
  for (const row of rows) {
    if (row.status === "charged") chargedMinutes += row.minutes;
    if (row.status === "approved" || row.status === "failed") unchargedMinutes += row.minutes;
  }
  return (recordedPayPence ?? extraTimeCleanerPence(chargedMinutes, cleanerRatePence)) +
    extraTimeCleanerPence(unchargedMinutes, cleanerRatePence);
}
