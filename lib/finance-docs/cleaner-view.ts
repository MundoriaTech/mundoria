import type { DocSnapshot, FinancialDocument } from "@/lib/finance-docs/issue";

/**
 * Cleaners never see what the customer paid or Mundoria's commission.
 * Statements issued before this rule listed "Customer paid" and a
 * commission line; show those as pay only. The stored record is unchanged.
 */
const HIDDEN_LINE = /customer paid|what the customer paid|mundoria commission|promotion funded by mundoria/i;
const HIDDEN_DETAIL = /^customer invoice$/i;

export function cleanerSettlementSnapshot(snapshot: DocSnapshot, totalPence: number): DocSnapshot {
  const hidden = snapshot.lines.some((line) => HIDDEN_LINE.test(line.label));
  return {
    ...snapshot,
    details: snapshot.details.filter(([label]) => !HIDDEN_DETAIL.test(label)),
    lines: hidden ? [{ amountPence: totalPence, label: "Your pay for this booking" }] : snapshot.lines,
  };
}

export function forCleanerView(doc: FinancialDocument): FinancialDocument {
  if (doc.doc_type !== "settlement") return doc;
  return { ...doc, snapshot: cleanerSettlementSnapshot(doc.snapshot, Number(doc.total_pence ?? 0)) };
}
