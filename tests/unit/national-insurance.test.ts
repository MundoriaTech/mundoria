import assert from "node:assert/strict";
import test from "node:test";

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

test("approval requires National Insurance instead of UTR", async () => {
  const { cleanerApprovalBlockers } = await import(
    "../../lib/admin/cleaner-approval"
  );
  const base = {
    dbs_document_status: "verified",
    dbs_document_url: null,
    headshot_status: "verified",
    headshot_url: "head.jpg",
    id_document_status: "verified",
    id_document_url: "id.jpg",
    interview_status: "completed",
    right_to_work_route: "british_irish",
    right_to_work_status: "verified",
    skills_exam_passed: true,
  };
  assert.ok(
    cleanerApprovalBlockers(base).includes(
      "National Insurance number (not provided)",
    ),
  );
  assert.equal(
    cleanerApprovalBlockers({
      ...base,
      national_insurance_number: "JG103759A",
    }).includes("National Insurance number (not provided)"),
    false,
  );
  assert.equal(
    cleanerApprovalBlockers({
      ...base,
      national_insurance_number: "JG103759A",
    }).includes("UTR (not provided)"),
    false,
  );
});
