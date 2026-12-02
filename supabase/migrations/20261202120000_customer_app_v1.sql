-- Customer app V1 (Figma "Mundoria — Customer App V1").
-- Favourite cleaners, cleaner-suggested times, cleaner change requests,
-- calls through Mundoria, rating highlights, richer issue reports and
-- voice notes in messages. Every new table is server-only (service role);
-- the apps reach them through the API.

-- ---------------------------------------------------------------------------
-- Favourite cleaners
-- ---------------------------------------------------------------------------
create table if not exists public.favourite_cleaners (
  customer_id uuid not null references public.profiles(id) on delete cascade,
  cleaner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (customer_id, cleaner_id)
);

alter table public.favourite_cleaners enable row level security;

-- ---------------------------------------------------------------------------
-- A cleaner can't make the requested time but suggests another one.
-- ---------------------------------------------------------------------------
create table if not exists public.booking_time_proposals (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  cleaner_id uuid not null references public.profiles(id) on delete cascade,
  proposed_date date not null,
  proposed_start_time time not null,
  note text,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz not null default now(),
  responded_at timestamptz
);

create index if not exists booking_time_proposals_booking_idx
  on public.booking_time_proposals (booking_id, created_at desc);

create unique index if not exists booking_time_proposals_one_pending
  on public.booking_time_proposals (booking_id)
  where status = 'pending';

alter table public.booking_time_proposals enable row level security;

-- ---------------------------------------------------------------------------
-- Customer asks for a different cleaner after the cleaner has accepted.
-- Support handles these; before acceptance the switch happens straight away.
-- ---------------------------------------------------------------------------
create table if not exists public.booking_change_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('cleaner')),
  scope text not null default 'visit' check (scope in ('visit', 'series')),
  reasons text[] not null default '{}',
  note text,
  status text not null default 'open'
    check (status in ('open', 'done', 'declined')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists booking_change_requests_open_idx
  on public.booking_change_requests (status, created_at desc);

alter table public.booking_change_requests enable row level security;

-- ---------------------------------------------------------------------------
-- Calls between customer and cleaner, connected through the Mundoria number
-- so neither side sees the other's phone number.
-- ---------------------------------------------------------------------------
create table if not exists public.booking_calls (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  caller_id uuid not null references public.profiles(id) on delete cascade,
  callee_id uuid not null references public.profiles(id) on delete cascade,
  twilio_call_sid text,
  status text not null default 'connecting',
  created_at timestamptz not null default now(),
  ended_at timestamptz
);

create index if not exists booking_calls_booking_idx
  on public.booking_calls (booking_id, created_at desc);

alter table public.booking_calls enable row level security;

-- ---------------------------------------------------------------------------
-- Ratings: "What went well?" tags.
-- ---------------------------------------------------------------------------
alter table public.ratings
  add column if not exists highlights text[] not null default '{}';

-- ---------------------------------------------------------------------------
-- Issue reports: preferred fix, support questions and offered resolutions.
-- Photos use the existing evidence_urls column.
-- ---------------------------------------------------------------------------
alter table public.disputes
  add column if not exists preferred_resolution text
    check (preferred_resolution in ('reclean', 'payment_review', 'discuss', 'not_sure')),
  add column if not exists info_request text,
  add column if not exists info_requested_at timestamptz,
  add column if not exists customer_reply text,
  add column if not exists customer_replied_at timestamptz,
  add column if not exists resolution_offer text,
  add column if not exists resolution_offer_status text
    check (resolution_offer_status in ('offered', 'accepted', 'declined')),
  add column if not exists resolution_offered_at timestamptz;

-- ---------------------------------------------------------------------------
-- Voice notes in booking messages.
-- ---------------------------------------------------------------------------
update storage.buckets
set allowed_mime_types = array[
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/mpeg',
  'audio/webm',
  'audio/wav'
]
where id = 'message-media';

-- ---------------------------------------------------------------------------
-- "Anything specific?" note next to the customer's priority areas.
-- ---------------------------------------------------------------------------
alter table public.bookings
  add column if not exists priority_note text
    check (priority_note is null or char_length(priority_note) <= 1000);
