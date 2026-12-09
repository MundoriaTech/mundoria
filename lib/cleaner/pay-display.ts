/**
 * A team booking's amount_cleaner is the whole team's pay; payouts split it
 * equally. Give one cleaner their own share so lists and totals add up.
 *
 * (Admins change what a cleaner earns with a custom hourly rate on the
 * booking, which changes the real pay: lib/bookings/cleaner-rate.ts.)
 */
export function withCleanerShare<
  T extends { allocated_cleaners?: number | null; amount_cleaner?: number | null },
>(job: T): T {
  const team = Math.max(1, Number(job.allocated_cleaners ?? 1) || 1);
  if (team === 1 || job.amount_cleaner == null) return job;
  return { ...job, amount_cleaner: Math.floor(Number(job.amount_cleaner) / team) };
}
