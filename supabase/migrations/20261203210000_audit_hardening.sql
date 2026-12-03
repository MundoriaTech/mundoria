-- ADM-25.01: audit trail hardening.
-- 1) Every entry records where it came from (legacy rows keep the
--    'legacy' label), whether it succeeded, and the approval request
--    that authorised it where one did.
-- 2) The log is append-only at the database: UPDATE and DELETE raise,
--    even for the service role. The one permitted update is the
--    referential nulling of admin_id when an actor's profile is deleted.

alter table public.admin_action_logs
  add column if not exists source text not null default 'legacy'
    check (source in ('legacy', 'ui', 'api', 'cron', 'system')),
  add column if not exists result text not null default 'success'
    check (result in ('success', 'failed')),
  add column if not exists approval_request_id uuid
    references public.approval_requests (id) on delete set null;

create index if not exists admin_action_logs_approval_idx
  on public.admin_action_logs (approval_request_id)
  where approval_request_id is not null;

create or replace function public.prevent_audit_rewrite()
returns trigger
language plpgsql
as $$
begin
  -- Allow only the foreign-key cascade that nulls admin_id when the
  -- actor's profile is deleted; every other rewrite is refused.
  if TG_OP = 'UPDATE'
     and TG_TABLE_NAME = 'admin_action_logs'
     and new.admin_id is null
     and old.admin_id is not null
     and (to_jsonb(new) - 'admin_id') = (to_jsonb(old) - 'admin_id') then
    return new;
  end if;
  raise exception '% is append-only', TG_TABLE_NAME
    using errcode = 'raise_exception';
end;
$$;

drop trigger if exists admin_action_logs_append_only on public.admin_action_logs;
create trigger admin_action_logs_append_only
  before update or delete on public.admin_action_logs
  for each row execute function public.prevent_audit_rewrite();

-- The booking status timeline is trigger-written and must keep cascading
-- when a booking is removed, so only rewrites (UPDATE) are blocked there.
drop trigger if exists booking_status_history_no_rewrite on public.booking_status_history;
create trigger booking_status_history_no_rewrite
  before update on public.booking_status_history
  for each row execute function public.prevent_audit_rewrite();
