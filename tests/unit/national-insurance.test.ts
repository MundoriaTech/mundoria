import assert from "node:assert/strict";
import test from "node:test";

import { cleanerApprovalBlockers } from "../../lib/admin/cleaner-approval";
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
  for (const prefix of ["BG", "GB", "KN", "NK", "NT", "TN", "ZZ", "AO", "QQ"]) {
    assert.equal(isValidNiNumber(`${prefix}123456A`), false);
  }
  assert.equal(isValidNiNumber("OA123456A"), true);
  assert.equal(isValidNiNumber("JG10375"), false);
  assert.equal(isValidNiNumber(""), false);
});

test("approval accepts National Insurance and legacy UTR with verified documents", () => {
  const base = {
    dbs_document_status: "verified",
    dbs_document_url: "dbs.pdf",
    dbs_verified: true,
    headshot_status: "verified",
    headshot_url: "head.jpg",
    id_document_status: "verified",
    id_document_url: "id.jpg",
    insurance_certificate_url: "policy.pdf",
    insurance_status: "verified",
    interview_status: "completed",
    right_to_work_route: "british_irish",
    right_to_work_status: "verified",
    skills_exam_passed: true,
  };
  assert.deepEqual(cleanerApprovalBlockers({ ...base, national_insurance_number: "JG103759A" }), []);
  assert.deepEqual(cleanerApprovalBlockers({ ...base, utr_number: "1234567890" }), []);
  assert.deepEqual(cleanerApprovalBlockers({
    ...base, national_insurance_number: "JG103759A", insurance_certificate_url: null,
  }), ["Insurance (not uploaded)"]);
  assert.match(cleanerApprovalBlockers(base).join(", "), /(?:UTR|National Insurance number) \(not provided\)/);
});
