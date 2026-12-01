-- Every time a cleaner checks their onboarding quiz answers. Marked on the
-- server; used for the 3-fails lock, admin history and weak topics.
create table if not exists public.skills_exam_attempts (
  id uuid primary key default gen_random_uuid(),
  cleaner_id uuid not null references public.profiles(id) on delete cascade,
  score integer not null,
  total integer not null,
  passed boolean not null,
  wrong_question_ids text[] not null default '{}',
  wrong_topics text[] not null default '{}',
  answers jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists skills_exam_attempts_cleaner_idx
  on public.skills_exam_attempts (cleaner_id, created_at desc);

-- Only the server (service role) reads and writes attempts.
alter table public.skills_exam_attempts enable row level security;
