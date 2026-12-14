import assert from "node:assert/strict";
import test from "node:test";

import { cleanerApprovalBlockers, type CleanerApprovalRow } from "../../lib/admin/cleaner-approval";
import { cleanerPipelineStage } from "../../lib/admin/cleaner-pipeline";
import {
  formatNiNumber,
  isValidNiNumber,
  normaliseNiNumber,
} from "../../lib/cleaner/onboarding-compliance";

test("normalises and validates UK National Insurance numbers", () => {
  assert.equal(normaliseNiNumber("jg 10 37 59 a"), "JG103759A");
  assert.equal(isValidNiNumber("JG 10 37 59 A"), true);
  assert.equal(isValidNiNumber("JG103759A"), true);
  assert.equal(formatNiNumber("jg103759a"), "JG 10 37 59 A");
  assert.equal(isValidNiNumber("TN123456A"), false);
  assert.equal(isValidNiNumber("QQ123456C"), false);
  assert.equal(isValidNiNumber("JG10375"), false);
  assert.equal(isValidNiNumber(""), false);
});

test("approval accepts either a saved NI number or verified UTR proof", () => {
  const base: CleanerApprovalRow = {
    dbs_document_status: "verified",
    dbs_document_url: "dbs.pdf",
    dbs_verified: true,
    headshot_status: "verified",
    headshot_url: "head.jpg",
    id_document_status: "verified",
    id_document_url: "id.jpg",
    interview_status: "completed",
    onboarding_complete: true,
    right_to_work_route: "british_irish",
    right_to_work_status: "verified",
    skills_exam_passed: true,
  };
  const utrOnly = {
    ...base,
    utr_document_url: '["applicant/utr-proof.pdf"]',
    utr_document_status: "verified",
  };
  assert.deepEqual(cleanerApprovalBlockers(utrOnly), []);
  assert.equal(cleanerPipelineStage(utrOnly), "ready_to_activate");

  const utrInReview = { ...utrOnly, utr_document_status: "pending" };
  assert.deepEqual(cleanerApprovalBlockers(utrInReview), ["UTR proof awaiting review"]);
  assert.equal(cleanerPipelineStage(utrInReview), "documents_under_review");

  const rejectedUtr = { ...utrOnly, utr_document_status: "rejected" };
  assert.deepEqual(cleanerApprovalBlockers(rejectedUtr), ["UTR proof needs replacing"]);
  assert.equal(cleanerPipelineStage(rejectedUtr), "documents_pending");

  const niOnly = { ...base, national_insurance_number: "JG103759A" };
  const niWithRejectedUtr = { ...rejectedUtr, national_insurance_number: niOnly.national_insurance_number };
  for (const row of [niOnly, niWithRejectedUtr]) {
    assert.deepEqual(cleanerApprovalBlockers(row), []);
    assert.equal(cleanerPipelineStage(row), "ready_to_activate");
  }

  const noProof = { ...utrOnly, utr_number: "1234567890", utr_document_url: "[]" };
  for (const row of [base, noProof]) {
    assert.deepEqual(cleanerApprovalBlockers(row), ["National Insurance number or UTR proof needed"]);
    assert.equal(cleanerPipelineStage(row), "documents_pending");
  }
});
