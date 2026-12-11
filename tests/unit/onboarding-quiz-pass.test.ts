import assert from "node:assert/strict";
import { test } from "node:test";

import { onboardingChecksForTests } from "../../components/cleaner/onboarding-wizard";
import { cleanerApprovalBlockers, type CleanerApprovalRow } from "../../lib/admin/cleaner-approval";
import { checkOnboardingSkillsExam } from "../../lib/cleaner/skills-exam-attempts";
import { CHARTER_AGREEMENTS, SKILLS_EXAM_QUESTIONS } from "../../lib/cleaner/skills-exam";

const { sanitizeOnboardingData, validateStep } = onboardingChecksForTests;

function quizData(passed: boolean) {
  const answers = Object.fromEntries(
    SKILLS_EXAM_QUESTIONS.map((question) => [question.id, question.multi ? [0] : 0]),
  );
  // Only the quiz fields matter for the quiz step; the rest is cleaned up.
  return {
    skills_exam_answers: answers,
    skills_exam_passed_check: passed,
    training_agreements: CHARTER_AGREEMENTS.map(() => true),
  } as unknown as Parameters<typeof validateStep>[1];
}

test("a passed quiz stays passed through the form's clean-up (December blocker)", () => {
  assert.equal(sanitizeOnboardingData(quizData(true)).skills_exam_passed_check, true);
  assert.equal(validateStep("quiz", quizData(true)), null);
});

test("an unchecked quiz still asks the cleaner to check their answers", () => {
  assert.match(validateStep("quiz", quizData(false))?.message ?? "", /Check your answers first/);
});

test("a saved pass remains valid when the browser draft has no answers", () => {
  const reopenedDraft = { ...quizData(true), skills_exam_answers: {} };
  assert.equal(validateStep("quiz", sanitizeOnboardingData(reopenedDraft)), null);
  assert.match(
    validateStep("quiz", { ...reopenedDraft, training_agreements: [] })?.message ?? "",
    /Tick every agreement/,
  );
});

type SkillsAdmin = Parameters<typeof checkOnboardingSkillsExam>[0];
type RecordedResult = {
  answers: Record<string, number>;
  created_at: string;
  score: number;
  total: number;
};

function skillsAdmin(result: RecordedResult | null, failures: string[] = []) {
  const filters: Record<string, string | boolean> = {};
  const query = {
    select: () => query,
    eq(field: string, value: string | boolean) {
      filters[field] = value;
      return query;
    },
    order: () => query,
    limit: () => query,
    async maybeSingle() {
      assert.deepEqual(filters, { cleaner_id: "applicant", passed: true });
      return { data: result, error: null };
    },
    then(resolve: (response: unknown) => void) {
      resolve({
        error: null,
        data: failures.map((created_at) => ({ created_at, passed: false, score: 8, total: 12, wrong_topics: [] })),
      });
    },
  };
  return { from: () => query } as unknown as SkillsAdmin;
}

test("application submission uses the server score and answers for a recorded pass", async () => {
  const pass = {
    score: 9,
    total: 12,
    created_at: "2026-12-10T10:11:00Z",
    answers: { arrival: 1 },
  };
  assert.deepEqual(
    await checkOnboardingSkillsExam(skillsAdmin(pass), "applicant", { arrival: 3 }),
    { outcome: "passed", ...pass },
  );
});

test("application submission still requires a pass when there is no recorded result", async () => {
  assert.deepEqual(await checkOnboardingSkillsExam(skillsAdmin(null), "applicant", {}), {
    outcome: "failed",
    score: 0,
    total: 12,
  });
  const recentFailures = [0, 1, 2].map((minutes) => new Date(Date.now() - minutes * 60_000).toISOString());
  const result = await checkOnboardingSkillsExam(skillsAdmin(null, recentFailures), "applicant", {});
  assert.equal(result.outcome, "locked");
});

test("approval and job eligibility agree on missing checks after an application is submitted", () => {
  const complete: CleanerApprovalRow = {
    onboarding_complete: true,
    interview_status: "completed",
    skills_exam_passed: true,
    headshot_url: "applicant/photo.jpg",
    headshot_status: "verified",
    id_document_url: "applicant/id.pdf",
    id_document_status: "verified",
    utr_number: "1234567890",
    dbs_document_url: "applicant/dbs.pdf",
    dbs_document_status: "verified",
    dbs_verified: true,
    insurance_certificate_url: "applicant/insurance.pdf",
    insurance_status: "verified",
    insurance_expiry_date: "2027-06-01",
    right_to_work_route: "british_irish",
    right_to_work_status: "verified",
  };
  const today = "2026-12-11";
  assert.deepEqual(cleanerApprovalBlockers(complete, today), []);
  assert.deepEqual(cleanerApprovalBlockers({ ...complete, dbs_document_url: null, insurance_certificate_url: null }, today), [
    "DBS (not uploaded)", "Insurance (not uploaded)",
  ]);
  assert.deepEqual(cleanerApprovalBlockers({ ...complete, onboarding_complete: false, dbs_verified: false }, today), [
    "Application submission", "DBS",
  ]);
  assert.deepEqual(cleanerApprovalBlockers({ ...complete, right_to_work_expires_on: "2026-12-10" }, today), [
    "Right to work (expired)",
  ]);
});
