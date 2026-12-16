import Link from "next/link";

import {
  PIPELINE_STAGE_LABELS,
  PIPELINE_STAGES,
  cleanerPipelineStage,
  formatTimeInStage,
  pipelineStageEnteredAt,
  type PipelineStage,
} from "@/lib/admin/cleaner-pipeline";
import { onboardingCall } from "@/lib/admin/onboarding-calls";
import { loadQuizPassIds } from "@/lib/cleaner/skills-exam-attempts";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cleaner pipeline" };

type PipelineCard = {
  call: ReturnType<typeof onboardingCall>;
  email: string | null;
  enteredAt: string | null;
  fullName: string;
  id: string;
  stage: PipelineStage;
  status: string;
};

export default async function CleanerPipelinePage() {
  const admin = createAdminClient();
  const [{ data: profiles }, quizPassIds] = await Promise.all([
    fetchAllRows((from, to) =>
      admin
        .from("profiles")
        .select(
          "id,full_name,email,created_at,cleaner_profiles!cleaner_profiles_id_fkey(*)",
        )
        .eq("role", "cleaner")
        .order("created_at", { ascending: false })
        .range(from, to),
    ),
    loadQuizPassIds(admin).catch(() => null),
  ]);
  const cards: PipelineCard[] = (profiles ?? []).map((profile) => {
    const cleaner = Array.isArray(profile.cleaner_profiles)
      ? profile.cleaner_profiles[0]
      : profile.cleaner_profiles;
    const row = {
      ...(cleaner ?? {}),
      skills_exam_passed: Boolean(cleaner?.skills_exam_passed || quizPassIds?.has(profile.id)),
      created_at: profile.created_at,
    };
    const stage = cleanerPipelineStage(row);
    return {
      call: onboardingCall(cleaner),
      email: (profile.email as string | null) ?? null,
      enteredAt: pipelineStageEnteredAt(stage, row),
      fullName: (profile.full_name as string) || "Cleaner",
      id: profile.id as string,
      stage,
      status: String(cleaner?.status ?? "pending"),
    };
  });

  const byStage = Object.fromEntries(
    PIPELINE_STAGES.map((stage) => [stage, [] as PipelineCard[]]),
  ) as Record<PipelineStage, PipelineCard[]>;
  for (const card of cards) byStage[card.stage].push(card);

  const visibleStages = PIPELINE_STAGES.filter(
    (stage) => byStage[stage].length > 0 || ["ready_to_activate", "documents_under_review", "onboarding_call"].includes(stage),
  );

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Cleaner pipeline</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Stages are derived from existing blockers. This board never changes a cleaner&apos;s status.
          </p>
        </div>
        <Link
          className="text-sm font-semibold text-[#524096] hover:underline"
          href="/admin/cleaners"
        >
          All cleaners list
        </Link>
      </div>

      {!quizPassIds ? (
        <p role="status" className="text-sm text-amber-800">Quiz history is unavailable. Only submitted quiz results are shown.</p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {PIPELINE_STAGES.map((stage) => (
          <div
            className="rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)]"
            key={stage}
          >
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#6f6a82]">
              {PIPELINE_STAGE_LABELS[stage]}
            </p>
            <p className="mt-1 text-2xl font-semibold tracking-[-0.03em] text-[#1E1848]">
              {byStage[stage].length}
            </p>
          </div>
        ))}
      </div>

      <div className="flex gap-4 overflow-x-auto pb-2">
        {visibleStages.map((stage) => (
          <section
            className="flex w-[280px] shrink-0 flex-col rounded-xl border bg-card"
            key={stage}
          >
            <header className="border-b px-4 py-3">
              <h2 className="text-sm font-semibold">
                {PIPELINE_STAGE_LABELS[stage]}
              </h2>
              <p className="text-xs text-muted-foreground">
                {byStage[stage].length} cleaner{byStage[stage].length === 1 ? "" : "s"}
              </p>
            </header>
            <ul className="max-h-[70vh] space-y-2 overflow-y-auto p-3">
              {byStage[stage].length ? (
                byStage[stage].map((card) => (
                  <li key={card.id}>
                    <Link
                      className="block rounded-lg border bg-white px-3 py-2 transition hover:border-[#524096]"
                      href={`/admin/cleaners/${card.id}`}
                    >
                      <p className="text-sm font-medium text-[#1c133b]">
                        {card.fullName}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {card.email || card.id.slice(0, 8)}
                      </p>
                      {card.call ? (
                        <p className="mt-1 text-xs font-medium text-[#524096]">
                          Call · {card.call.label} · <time dateTime={card.call.startsAt}>{card.call.when}</time>
                        </p>
                      ) : null}
                      <p className="mt-1 text-xs text-[#6f6a82]">
                        In stage {formatTimeInStage(card.enteredAt)}
                      </p>
                    </Link>
                  </li>
                ))
              ) : (
                <li className="px-2 py-6 text-center text-xs text-muted-foreground">
                  Empty
                </li>
              )}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
