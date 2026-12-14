import { hasAnyDocument } from "@/lib/cleaner/document-urls";

export type CleanerTaxReferenceFields = {
  national_insurance_number?: string | null;
  utr_document_status?: string | null;
  utr_document_url?: string | null;
};

export function cleanerTaxReferenceCheck(
  row: CleanerTaxReferenceFields,
): { status: "complete" | "pending" | "missing"; detail: string } {
  if (row.national_insurance_number?.trim()) {
    return { status: "complete", detail: "National Insurance number on file" };
  }
  if (hasAnyDocument(row.utr_document_url)) {
    if (row.utr_document_status === "verified") {
      return { status: "complete", detail: "UTR verified" };
    }
    if (row.utr_document_status === "rejected" || row.utr_document_status === "expired") {
      return { status: "missing", detail: "UTR proof needs replacing" };
    }
    return { status: "pending", detail: "UTR proof awaiting review" };
  }
  return { status: "missing", detail: "National Insurance number or UTR proof needed" };
}
