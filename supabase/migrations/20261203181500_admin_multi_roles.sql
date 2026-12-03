-- ADM-23.01 (multi-role): an admin can hold several staff roles at once
-- (for example Management + Finance, or Operations + Support). Permissions
-- are the union of the held roles. profiles.admin_role stays as the
-- primary role (first entry) for backwards compatibility and is kept in
-- step by trigger whichever column a writer touches.

alter table public.profiles
  add column if not exists admin_roles text[] not null default '{}'::text[];

alter table public.admin_invitations
  add column if not exists admin_roles text[];

update public.profiles
set admin_roles = array[coalesce(admin_role, 'operations')]
where role = 'admin' and cardinality(admin_roles) = 0;

update public.admin_invitations
set admin_roles = array[coalesce(admin_role, 'operations')]
where admin_roles is null;

alter table public.profiles
  drop constraint if exists profiles_admin_roles_vocabulary,
  add constraint profiles_admin_roles_vocabulary check (
    admin_roles <@ array['management', 'operations', 'support', 'finance', 'recruitment', 'growth']::text[]
  );

alter table public.admin_invitations
  drop constraint if exists admin_invitations_admin_roles_vocabulary,
  add constraint admin_invitations_admin_roles_vocabulary check (
    admin_roles is null
    or admin_roles <@ array['management', 'operations', 'support', 'finance', 'recruitment', 'growth']::text[]
  );

create or replace function public.profiles_sync_admin_role()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if cardinality(coalesce(new.admin_roles, '{}'::text[])) > 0 then
      new.admin_role := new.admin_roles[1];
    elsif new.admin_role is not null then
      new.admin_roles := array[new.admin_role];
    end if;
    return new;
  end if;

  if new.admin_roles is distinct from old.admin_roles
    and cardinality(coalesce(new.admin_roles, '{}'::text[])) > 0 then
    new.admin_role := new.admin_roles[1];
  elsif new.admin_role is distinct from old.admin_role
    and new.admin_role is not null then
    new.admin_roles := array[new.admin_role];
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_sync_admin_role on public.profiles;
create trigger profiles_sync_admin_role
before insert or update on public.profiles
for each row execute function public.profiles_sync_admin_role();

comment on column public.profiles.admin_roles is 'Staff roles held by an admin (ADM-23.01); admin_role mirrors the first entry.';
comment on column public.admin_invitations.admin_roles is 'Staff roles granted when this invitation is accepted (ADM-23.01).';
