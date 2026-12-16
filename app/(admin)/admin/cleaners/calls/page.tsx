import Link from "next/link";
import { ChevronRight } from "lucide-react";
import {
  CALL_GROUPS,
  groupCalls,
  onboardingCall,
} from "@/lib/admin/onboarding-calls";
import {
  INTERVIEW_DURATION_MINUTES,
  interviewEarliestStartsAt,
} from "@/lib/cleaner/interview-slots";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

export const dynamic = "force-dynamic";
export const metadata = { title: "Onboarding calls" };

export default async function OnboardingCallsPage() {
  const admin = createAdminClient();
  const { data, error } = await fetchAllRows((from, to) =>
    admin
      .from("cleaner_profiles")
      .select(
        "id,interview_scheduled_at,interview_status,onboarding_complete,profile:profiles!cleaner_profiles_id_fkey!inner(full_name,role)",
      )
      .eq("profile.role", "cleaner")
      .is("profile.closed_at", null)
      .not("interview_scheduled_at", "is", null)
      .order("interview_scheduled_at")
      .order("id")
      .range(from, to),
  );
  if (error) {
    return (
      <p role="alert">
        Couldn’t load onboarding calls. Refresh the page to try again.
      </p>
    );
  }

  const rows = data.flatMap((row) => {
    const call = onboardingCall(row);
    const profile = Array.isArray(row.profile) ? row.profile[0] : row.profile;
    return call
      ? [{ id: row.id, name: profile?.full_name || "Cleaner", call }]
      : [];
  });
  const groups = groupCalls(rows);
  const earliest = interviewEarliestStartsAt().getTime();
  const taken = new Set(
    rows
      .filter(
        ({ call }) => call.status === "awaiting" || call.status === "completed",
      )
      .map(({ call }) => Date.parse(call.startsAt)),
  );
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        All times are UK local time. Calls last {INTERVIEW_DURATION_MINUTES}{" "}
        minutes. Open a cleaner’s record to review the application or record the
        outcome.
      </p>
      {(Object.keys(CALL_GROUPS) as Array<keyof typeof CALL_GROUPS>).map(
        (group) => {
          const calls = groups[group];
          if (group !== "upcoming" && !calls.length) return null;
          return (
            <section
              className="overflow-hidden rounded-2xl border bg-white"
              key={group}
            >
              <header className="bg-[#F3F1FA] px-4 py-3 sm:px-5">
                <h2 className="text-base font-semibold text-[#1E1848]">
                  {CALL_GROUPS[group]}{" "}
                  <span className="ml-1 text-sm text-[#635691]">
                    ({calls.length})
                  </span>
                </h2>
                {group === "draft" ? (
                  <p className="mt-1 text-sm text-muted-foreground">
                    These times are provisional. A slot is only reserved when
                    the cleaner submits.
                  </p>
                ) : null}
              </header>
              {!calls.length ? (
                <p className="p-5 text-sm text-muted-foreground">
                  No upcoming calls booked.
                </p>
              ) : null}
              <ul className="divide-y">
                {calls.map(({ id, name, call }) => (
                  <li key={id}>
                    <Link
                      className="flex items-center gap-3 px-4 py-3 hover:bg-[#faf9ff] sm:px-5"
                      href={`/admin/cleaners/${id}`}
                    >
                      <div className="grid min-w-0 flex-1 gap-1 sm:grid-cols-[14rem_1fr] sm:gap-4">
                        <time
                          dateTime={call.startsAt}
                          className="text-sm font-semibold tabular-nums text-[#524096]"
                        >
                          {call.when}
                        </time>
                        <span className="break-words text-sm font-medium">
                          {name}
                        </span>
                      </div>
                      <span className="max-w-28 text-right text-xs font-medium text-muted-foreground">
                        {group === "awaiting"
                          ? "Check outcome"
                          : call.draft &&
                              (Date.parse(call.startsAt) <= earliest ||
                                taken.has(Date.parse(call.startsAt)))
                            ? "New time needed"
                            : call.label}
                      </span>
                      <ChevronRight
                        aria-hidden
                        className="h-4 w-4 shrink-0 text-muted-foreground"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        },
      )}
    </div>
  );
}
