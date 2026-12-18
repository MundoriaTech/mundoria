import { hasAnyDocument } from "@/lib/cleaner/document-urls";
import { isValidNiNumber, isValidUtr } from "@/lib/cleaner/onboarding-compliance";

export type CleanerTaxReferenceFields = {
  utr_number?: string | null;
  utr_verified?: boolean | null;
  national_insurance_number?: string | null;
  utr_document_status?: string | null;
  utr_document_url?: string | null;
};

export const CLEANER_TAX_REFERENCE_METHODS = ["ni", "utr"] as const;
export type CleanerTaxReferenceMethod = (typeof CLEANER_TAX_REFERENCE_METHODS)[number];

type OnboardingTaxReference = {
  national_insurance_number?: string | null;
  tax_reference_method?: CleanerTaxReferenceMethod | null;
  utr_clarity_confirmed?: boolean;
  utr_number?: string | null;
  utr_document_url?: string | null;
  utr_path?: string | null;
};

export function cleanerOnboardingTaxReferenceMethod(
  value: OnboardingTaxReference,
): CleanerTaxReferenceMethod | null {
  if (value.tax_reference_method === "ni" || value.tax_reference_method === "utr") {
    return value.tax_reference_method;
  }
  // Drafts and older clients used these fields before there was an explicit choice.
  if (value.national_insurance_number?.trim()) return "ni";
  return value.utr_path === "have" ? "utr" : null;
}

export function cleanerOnboardingTaxReferenceIssue(value: OnboardingTaxReference) {
  const method = cleanerOnboardingTaxReferenceMethod(value);
  if (!method) {
    return { field: "tax_reference_method", message: "Choose a National Insurance number or UTR proof." };
  }
  if (method === "ni" && !isValidNiNumber(value.national_insurance_number ?? "")) {
    return {
      field: "national_insurance_number",
      message: "Enter a valid National Insurance number (for example JG 10 37 59 A).",
    };
  }
  if (method === "utr") {
    if (value.utr_number?.trim() && !isValidUtr(value.utr_number)) {
      return { field: "utr_number", message: "Enter the 10 digits of your UTR or leave this field blank." };
    }
    if (!hasAnyDocument(value.utr_document_url)) {
      return { field: "utr_document_url", message: "Upload an HMRC document showing your name and UTR." };
    }
    if (!value.utr_clarity_confirmed) {
      return { field: "utr_clarity_confirmed", message: "Confirm that your name and UTR are clearly visible." };
    }
  }
  return null;
}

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
  // Accept a verified legacy number without a file, never an unverified entry.
  if (row.utr_verified && row.utr_number?.trim() &&
      (!row.utr_document_status || ["missing", "verified"].includes(row.utr_document_status))) {
    return { status: "complete", detail: "UTR verified" };
  }
  return { status: "missing", detail: "National Insurance number or UTR proof needed" };
}
