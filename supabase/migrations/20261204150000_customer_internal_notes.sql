-- ADM-08.01: audited internal notes on customer profiles (append-only).
create table if not exists public.customer_internal_notes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(trim(body)) >= 1 and char_length(body) <= 4000),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists customer_internal_notes_customer_idx
  on public.customer_internal_notes (customer_id, created_at desc);

alter table public.customer_internal_notes enable row level security;

revoke all on public.customer_internal_notes from authenticated;
grant all on public.customer_internal_notes to service_role;

-- Append-only: block updates and deletes.
create or replace function public.reject_customer_internal_note_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'customer_internal_notes is append-only';
end;
$$;

drop trigger if exists customer_internal_notes_no_update on public.customer_internal_notes;
create trigger customer_internal_notes_no_update
  before update on public.customer_internal_notes
  for each row execute function public.reject_customer_internal_note_mutation();

drop trigger if exists customer_internal_notes_no_delete on public.customer_internal_notes;
create trigger customer_internal_notes_no_delete
  before delete on public.customer_internal_notes
  for each row execute function public.reject_customer_internal_note_mutation();
