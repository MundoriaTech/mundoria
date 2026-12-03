-- ADM-23.01 (PRD D-07): staff roles for admin accounts.
-- profiles.role stays customer/cleaner/admin; admin_role says what an
-- admin may do (management, operations, support, finance, recruitment,
-- growth). A null admin_role on an admin is read as management in code
-- for rollout safety, and the team page shows it, so it stays visible.

alter table public.profiles
  add column if not exists admin_role text
    check (
      admin_role in (
        'management',
        'operations',
        'support',
        'finance',
        'recruitment',
        'growth'
      )
    );

comment on column public.profiles.admin_role is
  'Staff role for admin profiles (PRD ADM-23). Null reads as management for rollout safety.';

-- Everyone who administers the platform today keeps full access.
update public.profiles
  set admin_role = 'management'
  where role = 'admin'
    and admin_role is null;

-- Invitations carry the role the new admin starts with.
alter table public.admin_invitations
  add column if not exists admin_role text not null default 'operations'
    check (
      admin_role in (
        'management',
        'operations',
        'support',
        'finance',
        'recruitment',
        'growth'
      )
    );

comment on column public.admin_invitations.admin_role is
  'Staff role granted when this invitation is accepted.';
