/** SERVER ONLY: quiz attempt history and the 3-fails lock. */
import {
  SKILLS_EXAM_LOCK_HOURS,
  SKILLS_EXAM_MAX_FAILS,
  type SkillsExamAnswer,
} from "@/lib/cleaner/skills-exam";
import { scoreSkillsExam } from "@/lib/cleaner/skills-exam-key";
import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

type Admin = ReturnType<typeof createAdminClient>;

export type SkillsExamAttempt = {
  created_at: string;
  passed: boolean;
  score: number;
  total: number;
  wrong_topics: string[];
};

type RecordedSkillsPass = {
  answers: Record<string, SkillsExamAnswer>;
  created_at: string;
  score: number;
  total: number;
};

/** A marked pass belongs to the cleaner's account and survives reopening a draft. */
export async function getRecordedSkillsPass(admin: Admin, cleanerId: string) {
  const { data, error } = await admin
    .from("skills_exam_attempts")
    .select("answers,created_at,score,total")
    .eq("cleaner_id", cleanerId)
    .eq("passed", true)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as RecordedSkillsPass | null;
}

/** A pass can predate the final application submission and its profile flag. */
export async function loadQuizPassIds(admin: Admin) {
  const { data, error } = await fetchAllRows((from, to) =>
    admin.from("skills_exam_attempts").select("cleaner_id").eq("passed", true)
      .order("cleaner_id").order("id").range(from, to),
  );
  if (error) throw error;
  return new Set(data.map((attempt) => attempt.cleaner_id as string));
}

export async function listSkillsExamAttempts(admin: Admin, cleanerId: string) {
  const { data, error } = await admin
    .from("skills_exam_attempts")
    .select("created_at,passed,score,total,wrong_topics")
    .eq("cleaner_id", cleanerId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as SkillsExamAttempt[];
}

/** Fails in a row since the last pass (newest first input). */
export function consecutiveFails(attempts: SkillsExamAttempt[]) {
  let count = 0;
  for (const attempt of attempts) {
    if (attempt.passed) break;
    count += 1;
  }
  return count;
}

/**
 * Every 3rd fail in a row locks the quiz for 24 hours from that attempt.
 * After the lock they get 3 more tries.
 */
export function skillsExamLock(attempts: SkillsExamAttempt[], now = Date.now()) {
  const fails = consecutiveFails(attempts);
  if (fails === 0 || fails % SKILLS_EXAM_MAX_FAILS !== 0) {
    return { lockedUntil: null as string | null, triesLeft: SKILLS_EXAM_MAX_FAILS - (fails % SKILLS_EXAM_MAX_FAILS) };
  }
  const until = new Date(attempts[0].created_at).getTime() + SKILLS_EXAM_LOCK_HOURS * 3_600_000;
  return until > now
    ? { lockedUntil: new Date(until).toISOString(), triesLeft: 0 }
    : { lockedUntil: null, triesLeft: SKILLS_EXAM_MAX_FAILS };
}

/** Submit against the recorded result. Older clients may send answers for server marking. */
export async function checkOnboardingSkillsExam(
  admin: Admin,
  cleanerId: string,
  answers: Record<string, SkillsExamAnswer>,
) {
  const recordedPass = await getRecordedSkillsPass(admin, cleanerId);
  if (recordedPass) return { outcome: "passed" as const, ...recordedPass };

  const lock = skillsExamLock(await listSkillsExamAttempts(admin, cleanerId));
  if (lock.lockedUntil) return { outcome: "locked" as const, lockedUntil: lock.lockedUntil };

  const { passed, score, total } = scoreSkillsExam(answers);
  if (!passed) return { outcome: "failed" as const, score, total };
  return { outcome: "passed" as const, answers, created_at: new Date().toISOString(), score, total };
}

/** Topics missed more than once across failed attempts, most often first. */
export function weakTopics(attempts: SkillsExamAttempt[]) {
  const counts = new Map<string, number>();
  for (const attempt of attempts) {
    for (const topic of attempt.wrong_topics ?? []) {
      counts.set(topic, (counts.get(topic) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([topic, times]) => ({ times, topic }));
}
