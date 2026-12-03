-- ADM-23.02: admin deactivation. A deactivated admin keeps their history
-- (audit rows, decisions) but can no longer sign in or use the API:
-- requireAdmin rejects any profile with deactivated_at set, and the
-- auth user is banned as a second layer.
alter table public.profiles
  add column if not exists deactivated_at timestamptz,
  add column if not exists deactivated_by uuid
    references public.profiles (id) on delete set null;
