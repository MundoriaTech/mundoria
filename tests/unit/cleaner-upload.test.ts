import assert from "node:assert/strict";
import test from "node:test";

import { loadDocumentReceipts } from "../../lib/cleaner/document-receipts";
import { sanitiseCleanerUploadFileName } from "../../lib/cleaner/document-urls";
import { prepareDocumentUpload } from "../../lib/storage/prepare-document-upload";

test("receipts show only linked files in submission order, with storage timestamps", async () => {
  const front = "id-replacement-1797000000000-1-front.jpg";
  const back = "id-page-2-1797000000001-back.jpg";
  const created = "2026-12-09T07:41:00Z";
  const client = {
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string) => ({
          data: (bucket === "avatars"
            ? ["headshot-1797000000000-face.jpg"]
            : [back, "old.jpg", "draft.jpg", front]
          ).map((name) => ({
            name,
            id: prefix + "/" + name,
            created_at: created,
          })),
          error: null,
        }),
      }),
    },
  } as unknown as Parameters<typeof loadDocumentReceipts>[0];
  const receipts = await loadDocumentReceipts(client, "user", {
    id_document_url: JSON.stringify(["user/" + front, "user/" + back]),
    dbs_document_url: "other/old.jpg",
    utr_document_url: "user/%invalid",
    headshot_url:
      "https://example.org/storage/v1/object/public/avatars/user/headshot-1797000000000-face.jpg",
  });
  assert.deepEqual(receipts.id, [
    { name: "front.jpg", uploadedAt: created },
    { name: "back.jpg", uploadedAt: created },
  ]);
  assert.deepEqual(receipts.headshot, [
    { name: "face.jpg", uploadedAt: created },
  ]);
  assert.deepEqual(receipts.dbs, []);
  assert.deepEqual(receipts.utr, []);
  assert.equal(JSON.stringify(receipts).includes("draft.jpg"), false);
});

test("safe names stay readable through storage ownership checks", () => {
  assert.equal(
    sanitiseCleanerUploadFileName("front..copy..JPG"),
    "front.copy.jpg",
  );
});

test("recognise a PDF from a picker that omitted the MIME type", async () => {
  const result = await prepareDocumentUpload(
    new File(["%PDF-1.4"], "identity.pdf"),
  );
  assert.ok(result.ok);
  assert.equal(result.file.type, "application/pdf");
  const invalid = await prepareDocumentUpload(
    new File(["invalid"], "identity.pdf"),
  );
  assert.equal(invalid.ok, false);
});
