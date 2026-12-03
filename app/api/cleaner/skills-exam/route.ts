import { NextResponse } from "next/server";
import { z } from "zod";

import { SKILLS_EXAM_MAX_FAILS, SKILLS_EXAM_TOPIC_HELP } from "@/lib/cleaner/skills-exam";
import {
  consecutiveFails,
  listSkillsExamAttempts,
  skillsExamLock,
} from "@/lib/cleaner/skills-exam-attempts";
import { scoreSkillsExam } from "@/lib/cleaner/skills-exam-key";
import { alertAdmins } from "@/lib/notifications/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

const schema = z.object({
  answers: z.record(z.union([z.number().int(), z.array(z.number().int())])),
});

/** Where the cleaner stands: locked or not, and tries left. */
export async function GET(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const attempts = await listSkillsExamAttempts(createAdminClient(), user.id);
  return NextResponse.json({
    ...skillsExamLock(attempts),
    passed: attempts[0]?.passed ?? false,
  });
}

/**
 * Mark the cleaner's quiz answers on the server. Returns the score and the
 * topics they got wrong (never the right answers), and locks the quiz for
 * 24 hours after 3 fails in a row.
 */
export async function POST(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Answer every question first." }, { status: 400 });
  }

  const admin = createAdminClient();
  const before = await listSkillsExamAttempts(admin, user.id);
  const lock = skillsExamLock(before);
  if (lock.lockedUntil) {
    return NextResponse.json({ error: "locked", lockedUntil: lock.lockedUntil }, { status: 423 });
  }

  const result = scoreSkillsExam(parsed.data.answers);
  const { error } = await admin.from("skills_exam_attempts").insert({
    answers: parsed.data.answers,
    cleaner_id: user.id,
    passed: result.passed,
    score: result.score,
    total: result.total,
    wrong_question_ids: result.wrongIds,
    wrong_topics: result.wrongTopics,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const attempts = [
    {
      created_at: new Date().toISOString(),
      passed: result.passed,
      score: result.score,
      total: result.total,
      wrong_topics: result.wrongTopics,
    },
    ...before,
  ];
  const after = skillsExamLock(attempts);

  if (after.lockedUntil) {
    const { data: profile } = await admin
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle();
    const name = (profile?.full_name as string | null) ?? "A cleaner";
    await alertAdmins(
      "skills_exam_locked",
      "A cleaner failed the onboarding quiz 3 times",
      `${name} has failed the quiz ${consecutiveFails(attempts)} times in a row (latest ${result.score}/${result.total}) and is locked out for 24 hours. They struggled with: ${result.wrongTopics.join(", ") || "various topics"}. A quick call could help.`,
      {
        cleaner_id: user.id,
        cleanerUrl: `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/admin/cleaners/${user.id}`,
      },
    ).catch(() => undefined);
  }

  return NextResponse.json({
    lockedUntil: after.lockedUntil,
    maxFails: SKILLS_EXAM_MAX_FAILS,
    passed: result.passed,
    score: result.score,
    total: result.total,
    triesLeft: after.triesLeft,
    weakTopics: result.passed
      ? []
      : result.wrongTopics.map((topic) => ({
          help: SKILLS_EXAM_TOPIC_HELP[topic] ?? null,
          topic,
        })),
  });
}
