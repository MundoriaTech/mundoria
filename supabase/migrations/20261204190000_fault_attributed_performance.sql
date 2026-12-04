-- ADM-10.01: fault-attributed performance metrics.

alter table public.cleaner_profiles
  add column if not exists cleaner_fault_cancel_count integer not null default 0
    check (cleaner_fault_cancel_count >= 0);

comment on column public.cleaner_profiles.cleaner_fault_cancel_count is
  'Lifetime cleaner-attributed cancellations for matching reliability (ADM-10.01).';

alter table public.performance_history
  add column if not exists cleaner_fault_cancels integer
    check (cleaner_fault_cancels is null or cleaner_fault_cancels >= 0),
  add column if not exists customer_fault_cancels integer
    check (customer_fault_cancels is null or customer_fault_cancels >= 0),
  add column if not exists platform_fault_cancels integer
    check (platform_fault_cancels is null or platform_fault_cancels >= 0),
  add column if not exists unspecified_fault_cancels integer
    check (unspecified_fault_cancels is null or unspecified_fault_cancels >= 0);

comment on column public.performance_history.cleaner_fault_cancels is
  'Cancels in the scored month attributed to the cleaner.';
