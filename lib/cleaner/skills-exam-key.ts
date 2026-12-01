/**
 * SERVER ONLY: the quiz answers. Never import this from a client component;
 * cleaners would be able to read the answers in the browser.
 */
import {
  SKILLS_EXAM_PASS_SCORE,
  SKILLS_EXAM_QUESTIONS,
  type SkillsExamAnswer,
  topicsForQuestions,
} from "@/lib/cleaner/skills-exam";

type AnswerKey = { correctIndex?: number; correctIndexes?: number[] };

const ANSWER_KEY: Record<string, AnswerKey> = {
  cancel: { correctIndex: 2 },
  emergency: { correctIndex: 0 },
  arrival: { correctIndex: 1 },
  overtime: { correctIndex: 1 },
  damage: { correctIndex: 1 },
  offer: { correctIndex: 0 },
  order: { correctIndexes: [0, 3] },
  bedroom: { correctIndex: 0 },
  bleach: { correctIndex: 1 },
  hazard: { correctIndex: 2 },
  hob: { correctIndex: 0 },
  offplatform: { correctIndex: 1 },
};

export function answerIsCorrect(questionId: string, answer: SkillsExamAnswer | undefined) {
  const key = ANSWER_KEY[questionId];
  if (!key) return false;
  if (key.correctIndexes) {
    if (!Array.isArray(answer)) return false;
    const chosen = [...answer].sort((a, b) => a - b);
    const expected = [...key.correctIndexes].sort((a, b) => a - b);
    return (
      chosen.length === expected.length &&
      chosen.every((value, index) => value === expected[index])
    );
  }
  return answer === key.correctIndex;
}

export function scoreSkillsExam(answers: Record<string, SkillsExamAnswer | undefined>) {
  const wrongIds = SKILLS_EXAM_QUESTIONS.filter(
    (question) => !answerIsCorrect(question.id, answers[question.id]),
  ).map((question) => question.id);
  const total = SKILLS_EXAM_QUESTIONS.length;
  const score = total - wrongIds.length;
  return {
    passed: score >= SKILLS_EXAM_PASS_SCORE,
    score,
    total,
    wrongIds,
    wrongTopics: topicsForQuestions(wrongIds),
  };
}
