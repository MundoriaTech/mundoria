import assert from "node:assert/strict";
import { test } from "node:test";

import { onboardingChecksForTests } from "../../components/cleaner/onboarding-wizard";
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
