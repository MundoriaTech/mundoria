-- ADM-25.01 fix: check the table name before touching new.admin_id so
-- booking_status_history (which has no admin_id) gets the clean
-- append-only message instead of a missing-field error.
create or replace function public.prevent_audit_rewrite()
returns trigger
language plpgsql
as $$
begin
  if TG_TABLE_NAME = 'admin_action_logs' and TG_OP = 'UPDATE' then
    -- Allow only the foreign-key cascade that nulls admin_id when the
    -- actor's profile is deleted; every other rewrite is refused.
    if new.admin_id is null
       and old.admin_id is not null
       and (to_jsonb(new) - 'admin_id') = (to_jsonb(old) - 'admin_id') then
      return new;
    end if;
  end if;
  raise exception '% is append-only', TG_TABLE_NAME
    using errcode = 'raise_exception';
end;
$$;
