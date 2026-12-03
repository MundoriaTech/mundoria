/** SERVER ONLY: quiz attempt history and the 3-fails lock. */
import {
  SKILLS_EXAM_LOCK_HOURS,
  SKILLS_EXAM_MAX_FAILS,
} from "@/lib/cleaner/skills-exam";
import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

export type SkillsExamAttempt = {
  created_at: string;
  passed: boolean;
  score: number;
  total: number;
  wrong_topics: string[];
};

export async function listSkillsExamAttempts(admin: Admin, cleanerId: string) {
  const { data } = await admin
    .from("skills_exam_attempts")
    .select("created_at,passed,score,total,wrong_topics")
    .eq("cleaner_id", cleanerId)
    .order("created_at", { ascending: false })
    .limit(50);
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
