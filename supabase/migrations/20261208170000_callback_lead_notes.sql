-- Callback desk notes become a log: one row per note, newest first, never
-- overwritten. callback_leads.notes keeps mirroring the latest note so the
-- leads table and older readers keep working.
create table if not exists public.callback_lead_notes (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.callback_leads(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz
);

create index if not exists callback_lead_notes_lead_idx
  on public.callback_lead_notes (lead_id, created_at desc);
-- At most one pinned summary per lead.
create unique index if not exists callback_lead_notes_one_pinned
  on public.callback_lead_notes (lead_id) where pinned;

-- Server-only, like callback_leads.
alter table public.callback_lead_notes enable row level security;
revoke all on public.callback_lead_notes from anon, authenticated;
grant all on public.callback_lead_notes to service_role;

-- Existing notes become each lead's first entry, credited to whoever last saved them.
insert into public.callback_lead_notes (lead_id, author_id, body, created_at)
select id, notes_updated_by, left(btrim(notes), 2000), coalesce(notes_updated_at, created_at)
from public.callback_leads
where notes is not null and btrim(notes) <> ''
  and not exists (select 1 from public.callback_lead_notes n where n.lead_id = callback_leads.id);
