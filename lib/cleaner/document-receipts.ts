import type { SupabaseClient } from "@supabase/supabase-js";

import type { CleanerDocumentKind } from "@/lib/cleaner/document-reviews";
import { parseDocumentList } from "@/lib/cleaner/document-urls";
import { ownStoragePath } from "@/lib/storage/own-object";

const columns = {
  id: "id_document_url",
  dbs: "dbs_document_url",
  utr: "utr_document_url",
  headshot: "headshot_url",
  insurance: "insurance_certificate_url",
  right_to_work: "right_to_work_document_url",
} as const;

export type DocumentReceipt = { name: string; uploadedAt: string };
export type DocumentReceipts = Partial<
  Record<CleanerDocumentKind, DocumentReceipt[]>
>;

// Only return metadata for the exact objects linked to this application.
// Superseded uploads and abandoned drafts must never look like submissions.
export async function readDocumentReceipts(
  client: SupabaseClient,
  userId: string,
  bucket: "cleaner-documents" | "avatars",
  paths: string[],
) {
  const wanted = new Set(paths);
  const receipts = new Map<string, DocumentReceipt>();
  if (!wanted.size) return receipts;
  const storage = client.storage.from(bucket);
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await storage.list(userId, {
      limit: 100,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw error;
    for (const file of data) {
      const path = userId + "/" + file.name;
      if (!file.id || !file.created_at || !wanted.has(path)) continue;
      const name = file.name.replace(
        /^(?:id|headshot|dbs|utr|insurance|right_to_work|training)-(?:replacement-\d{13}-\d+|(?:(?:page-\d+|front|back)-)?\d{13})-/,
        "",
      );
      receipts.set(path, { name, uploadedAt: file.created_at });
    }
    if (data.length < 100 || receipts.size === wanted.size) break;
  }
  return receipts;
}

export async function loadDocumentReceipts(
  client: SupabaseClient,
  userId: string,
  row: Partial<Record<(typeof columns)[CleanerDocumentKind], string | null>>,
) {
  const result: DocumentReceipts = {};
  await Promise.all(
    (["cleaner-documents", "avatars"] as const).map(async (bucket) => {
      const entries = (Object.keys(columns) as CleanerDocumentKind[])
        .filter((kind) => (kind === "headshot") === (bucket === "avatars"))
        .map((kind) => {
          const paths = parseDocumentList(row[columns[kind]]).flatMap((ref) => {
            try {
              const path = ownStoragePath(bucket, ref, userId);
              return path ? [path] : [];
            } catch {
              return [];
            }
          });
          return { kind, paths };
        });
      const files = await readDocumentReceipts(
        client,
        userId,
        bucket,
        entries.flatMap((e) => e.paths),
      ).catch(() => null);
      if (!files) return;
      for (const { kind, paths } of entries) {
        result[kind] = paths.flatMap((path) => files.get(path) ?? []);
      }
    }),
  );
  return result;
}
