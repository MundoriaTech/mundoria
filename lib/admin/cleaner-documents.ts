import { hasAnyDocument, parseDocumentUrls } from "@/lib/cleaner/document-urls";
import { formatNiNumber } from "@/lib/cleaner/onboarding-compliance";
import type { CleanerTaxReferenceFields } from "@/lib/cleaner/tax-reference";
import { ownStoragePath } from "@/lib/storage/own-object";
import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

const fields = {
  id: ["id_document_url", "Government ID"],
  headshot: ["headshot_url", "Headshot"],
  rightToWork: ["right_to_work_document_url", "Right to work"],
  dbs: ["dbs_document_url", "DBS certificate"],
  utr: ["utr_document_url", "UTR proof"],
  training: ["training_certificate_url", "Training certificate"],
  insurance: [
    "insurance_certificate_url",
    "Public liability insurance (historical)",
  ],
} as const;

type Kind = keyof typeof fields;
type DocumentRow = Partial<Record<(typeof fields)[Kind][0], string | null>>;
type FileLink = { label: string; path: string; url: string | null };

/** Full identifiers belong only on the individual admin review, never in shared status messages. */
export function adminTaxReferenceFacts(row: CleanerTaxReferenceFields & { onboarding_complete: boolean }) {
  if (!row.onboarding_complete) return [];
  const facts: Array<{ label: string; value: string }> = [];
  const ni = row.national_insurance_number?.trim();
  const utr = row.utr_number?.trim();
  if (ni) facts.push({ label: "National Insurance number", value: formatNiNumber(ni) });
  if (utr) {
    facts.push({ label: "Unique Taxpayer Reference (UTR)", value: utr });
  } else if (hasAnyDocument(row.utr_document_url)) {
    facts.push({ label: "UTR proof", value: "Document only. Open the HMRC document to check the number." });
  }
  return facts;
}

/** Retain each submitted page even when storage cannot provide a preview. */
export async function loadCleanerDocuments(
  admin: Admin,
  id: string,
  row: DocumentRow,
) {
  const entries = await Promise.all(
    (Object.keys(fields) as Kind[]).map(async (kind) => {
      const [column, title] = fields[kind];
      const bucket = kind === "headshot" ? "avatars" : "cleaner-documents";
      const slots = parseDocumentUrls(row[column]);
      const files = await Promise.all(
        slots.flatMap((reference, index) => {
          if (!reference) return [];
          const label =
            kind === "id" && slots.length === 2
              ? index === 0
                ? "ID front"
                : "ID back"
              : slots.length > 1
                ? `${title} page ${index + 1}`
                : title;
          return [resolveFile(admin, bucket, id, reference, label)];
        }),
      );
      return [kind, files] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<Kind, FileLink[]>;
}

async function resolveFile(
  admin: Admin,
  bucket: string,
  id: string,
  reference: string,
  label: string,
): Promise<FileLink> {
  try {
    const path = ownStoragePath(bucket, reference, id);
    if (path) {
      const storage = admin.storage.from(bucket);
      const url =
        bucket === "avatars"
          ? storage.getPublicUrl(path).data.publicUrl
          : ((await storage.createSignedUrl(path, 30 * 60)).data?.signedUrl ??
            null);
      return { label, path, url };
    }
  } catch {
    // A malformed reference or unavailable object must not hide the other pages.
  }
  return { label, path: reference, url: null };
}

export function draftUploadSummary(files: string[], avatars: string[]) {
  const counts = new Map<string, number>();
  function count(label: string) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  for (const file of files) {
    const prefix = file
      .replace(/^right[-_]to[-_]work/, "rightToWork")
      .split(/[-_.]/)[0];
    count(Object.hasOwn(fields, prefix) ? fields[prefix as Kind][1] : "Other");
  }
  for (const avatar of avatars) {
    if (avatar.startsWith("headshot-")) count(fields.headshot[1]);
  }
  return Array.from(counts, ([label, count]) => ({ label, count }));
}

/** Drafts can have superseded uploads. Only return counts, never names or links. */
export async function loadDraftUploads(admin: Admin, id: string) {
  async function list(bucket: string) {
    const names: string[] = [];
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await admin.storage
        .from(bucket)
        .list(id, { limit: 100, offset });
      if (error) throw error;
      names.push(...data.filter((file) => file.id).map((file) => file.name));
      if (data.length < 100) return names;
    }
  }
  const [files, avatars] = await Promise.all([
    list("cleaner-documents"),
    list("avatars"),
  ]);
  return draftUploadSummary(files, avatars);
}
