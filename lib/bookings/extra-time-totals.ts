import { extraTimeCleanerPence } from "@/lib/payments/cleaner-pay";

type Extension = { minutes: number; status: string };

export function agreedExtraTimeChargePence(
  rows: readonly { amount_pence: number; status: string }[],
) {
  return rows.reduce((total, row) =>
    ["approved", "charged", "failed"].includes(row.status)
      ? total + row.amount_pence
      : total, 0);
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
