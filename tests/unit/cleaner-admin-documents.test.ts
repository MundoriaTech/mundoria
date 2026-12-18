import assert from "node:assert/strict";
import test from "node:test";

import {
  cleanerApprovalBlockers,
  type CleanerApprovalRow,
} from "../../lib/admin/cleaner-approval";
import {
  adminTaxReferenceFacts,
  draftUploadSummary,
  loadCleanerDocuments,
} from "../../lib/admin/cleaner-documents";
import { cleanerPipelineStage } from "../../lib/admin/cleaner-pipeline";
import { applicationLifecycleLabel } from "../../lib/cleaner/onboarding-compliance";
import { buildCleanerSnapshot } from "../../lib/zoho/cleaner-snapshot";

const ready: CleanerApprovalRow = {
  onboarding_complete: true,
  skills_exam_passed: true,
  interview_status: "completed",
  headshot_status: "verified",
  headshot_url: "user/headshot.jpg",
  id_document_url: "user/id.pdf",
  id_document_status: "verified",
  dbs_document_url: "user/dbs.pdf",
  dbs_document_status: "verified",
  dbs_verified: true,
  right_to_work_route: "british_irish",
  right_to_work_status: "verified",
};

test("admin checks show each submitted tax number, including both on older records", () => {
  const ni = { label: "National Insurance number", value: "JG 10 37 59 A" };
  const utr = { label: "Unique Taxpayer Reference (UTR)", value: "0123456789" };
  const submitted = { onboarding_complete: true };
  const both = { ...submitted, national_insurance_number: "JG103759A", utr_number: utr.value };
  assert.deepEqual(adminTaxReferenceFacts(both), [ni, utr]);
  assert.deepEqual(adminTaxReferenceFacts({ ...both, utr_number: null }), [ni]);
  assert.deepEqual(adminTaxReferenceFacts({ ...both, national_insurance_number: null }), [utr]);
  assert.deepEqual(adminTaxReferenceFacts({ ...both, onboarding_complete: false }), []);
  assert.deepEqual(adminTaxReferenceFacts({ ...submitted, utr_document_url: "[]" }), []);
  const proof = adminTaxReferenceFacts({ ...submitted, utr_document_url: '["user/utr.pdf"]' });
  assert.equal(proof[0].label, "UTR proof");
  assert.match(proof[0].value, /Document only/);
  assert.doesNotMatch(proof[0].value, /user\/utr/);
});

test("an NI number or verified UTR is sufficient regardless of historical liability documents", () => {
  for (const tax of [
    {
      national_insurance_number: "JG103759A",
      utr_document_status: "rejected",
      utr_document_url: "user/utr.pdf",
    },
    { utr_document_url: "user/utr.pdf", utr_document_status: "verified" },
    { utr_number: "1234567890", utr_verified: true },
  ]) {
    for (const insurance_status of [
      "pending",
      "rejected",
      "expired",
      "verified",
    ]) {
      const row = {
        ...ready,
        ...tax,
        status: "pending",
        insurance_status,
        insurance_expiry_date: "2020-01-01",
        insurance_certificate_url: "user/old.pdf",
      };
      assert.deepEqual(cleanerApprovalBlockers(row), []);
      assert.equal(cleanerPipelineStage(row), "ready_to_activate");
      assert.equal(applicationLifecycleLabel(row), "Under Review");
      const snapshot = buildCleanerSnapshot({
        cleaner: row,
        areas: [],
        availability: [],
        services: [],
      });
      assert.equal(snapshot.Documents_Awaiting_Approval, 0);
      assert.equal(snapshot.Outstanding_Document_Count, 0);
      assert.equal(JSON.stringify(snapshot).includes("JG103759A"), false);
    }
  }
});

test("a quiz pass cannot replace submission, document checks or the onboarding call", () => {
  const row = { ...ready, national_insurance_number: "JG103759A" };
  for (const missing of [
    { onboarding_complete: false },
    { interview_status: "not_started" },
    { skills_exam_passed: false },
    { dbs_document_url: null },
    { dbs_verified: false },
    { id_document_status: "pending" },
    { right_to_work_route: "share_code", right_to_work_restriction: null },
    { right_to_work_expires_on: "2000-01-01" },
    { headshot_status: "rejected" },
    {
      national_insurance_number: null,
      utr_verified: true,
      utr_number: "1234567890",
      utr_document_status: "rejected",
    },
  ]) {
    assert.ok(cleanerApprovalBlockers({ ...row, ...missing }).length > 0);
    assert.notEqual(
      cleanerPipelineStage({ ...row, ...missing }),
      "ready_to_activate",
    );
  }
  assert.equal(
    cleanerPipelineStage({
      skills_exam_passed: true,
      onboarding_complete: false,
    }),
    "application_incomplete",
  );
});

test("every submitted page stays visible and only the cleaner's own files get links", async () => {
  const signed: string[] = [];
  const admin = {
    storage: {
      from: (bucket: string) => ({
        getPublicUrl: (path: string) => ({
          data: { publicUrl: bucket + "/" + path },
        }),
        createSignedUrl: async (path: string) => {
          signed.push(path);
          if (path === "user/missing.pdf") throw new Error("Unavailable");
          return { data: { signedUrl: "fresh/" + path } };
        },
      }),
    },
  } as unknown as Parameters<typeof loadCleanerDocuments>[0];
  const docs = await loadCleanerDocuments(admin, "user", {
    headshot_url:
      "https://example.org/storage/v1/object/public/avatars/user/headshot.jpg",
    id_document_url: '["user/1.jpg","user/2.jpg","user/3.jpg"]',
    right_to_work_document_url: "other/file.jpg",
    dbs_document_url: '["user/dbs.pdf","user/missing.pdf"]',
    utr_document_url:
      "https://example.org/storage/v1/object/sign/cleaner-documents/user/utr.pdf?token=old",
    insurance_certificate_url: "user/old.pdf",
    training_certificate_url: "user/training.pdf",
  });
  assert.deepEqual(
    docs.id.map((file) => file.label),
    ["Government ID page 1", "Government ID page 2", "Government ID page 3"],
  );
  assert.equal(docs.headshot[0].url, "avatars/user/headshot.jpg");
  assert.equal(docs.utr[0].url, "fresh/user/utr.pdf");
  assert.equal(docs.rightToWork[0].url, null);
  assert.equal(docs.dbs[1].url, null);
  assert.equal(docs.insurance[0].url, "fresh/user/old.pdf");
  assert.equal(docs.training[0].url, "fresh/user/training.pdf");
  assert.equal(signed.length, 8);
  const back = await loadCleanerDocuments(admin, "user", {
    id_document_url: '["","user/back.jpg"]',
  });
  assert.equal(back.id[0].label, "ID back");
});

test("draft counts include repeated uploads and headshots without file names or account avatars", () => {
  assert.deepEqual(
    draftUploadSummary(
      [
        "id-page-1-a",
        "id-page-1-b",
        "id-page-2",
        "right_to_work-page-1",
        "right-to-work-page-2",
        "right_to_work-page-3",
      ],
      ["headshot-original", "headshot-copy", "avatar-other"],
    ),
    [
      { label: "Government ID", count: 3 },
      { label: "Right to work", count: 3 },
      { label: "Headshot", count: 2 },
    ],
  );
});
