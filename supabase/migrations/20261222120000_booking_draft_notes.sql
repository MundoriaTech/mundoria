-- Internal notes on abandoned bookings (booking_drafts), e.g. "Called, will book in January".
-- Append-only and audited, like customer_internal_notes.
create table if not exists public.booking_draft_notes (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.booking_drafts(id) on delete cascade,
  body text not null check (char_length(trim(body)) >= 1 and char_length(body) <= 2000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists booking_draft_notes_draft_idx
  on public.booking_draft_notes (draft_id, created_at desc);

alter table public.booking_draft_notes enable row level security;

revoke all on public.booking_draft_notes from anon, authenticated;
grant all on public.booking_draft_notes to service_role;

create or replace function public.reject_booking_draft_note_update()
returns trigger
language plpgsql
as $$
begin
  raise exception 'booking_draft_notes is append-only';
end;
$$;

drop trigger if exists booking_draft_notes_no_update on public.booking_draft_notes;
create trigger booking_draft_notes_no_update
  before update on public.booking_draft_notes
  for each row execute function public.reject_booking_draft_note_update();
