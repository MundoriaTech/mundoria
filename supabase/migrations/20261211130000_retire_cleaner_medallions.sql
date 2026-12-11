-- Retire cleaner tiers while keeping customer ratings and the dispute window.
-- Keep the legacy event log available to database administrators for audit.
drop function public.apply_rating_to_medallion(uuid, uuid, text);
drop function public.void_rating_from_medallion(uuid, uuid, text);
drop function public.medallion_tier_for_score(integer);
drop function public.rating_score_for_mood(public.rating_mood);

alter table public.cleaner_medallion_events rename to cleaner_medallion_events_archive;
drop policy "Admins read medallion events" on public.cleaner_medallion_events_archive;
revoke all on public.cleaner_medallion_events_archive from public, anon, authenticated, service_role;

-- Only resolved, applied feedback contributes to a cleaner's public rating.
create or replace function public.refresh_cleaner_rating()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_cleaner_id uuid := coalesce(new.cleaner_id, old.cleaner_id);
  average_score numeric;
begin
  perform 1 from public.cleaner_profiles where id = target_cleaner_id for no key update;

  select coalesce(avg(overall_score), 0) into average_score
  from public.ratings
  where cleaner_id = target_cleaner_id and application_status = 'applied';

  update public.cleaner_profiles
  set rating = round(average_score, 2),
      performance_score = least(100, greatest(
        0, average_score * 10
          + on_time_rate * 0.20
          + acceptance_rate * 0.15
          + greatest(0, 100 - (cancellation_count * 10)) * 0.15
      )),
      updated_at = now()
  where id = target_cleaner_id;

  return coalesce(new, old);
end;
$$;

-- Repair positive legacy ratings that were saved before the old RPC completed.
update public.ratings
set application_status = 'applied',
    applied_at = coalesce(applied_at, created_at)
where application_status = 'pending_hold' and dispute_deadline is null;

-- Recalculate the public average for cleaners affected by held or voided ratings.
update public.cleaner_profiles cleaner
set rating = coalesce((
  select round(avg(rating.overall_score), 2)
  from public.ratings rating
  where rating.cleaner_id = cleaner.id and rating.application_status = 'applied'
), 0)
where exists (
  select 1 from public.ratings rating
  where rating.cleaner_id = cleaner.id and rating.application_status <> 'applied'
);

alter table public.ratings drop column internal_score;

drop view public.cleaner_public_profiles;
alter table public.cleaner_profiles
  drop column tier,
  drop column medallion_score,
  drop column medallion_under_review_at;
alter table public.performance_history
  drop column tier_before,
  drop column tier_after;

create view public.cleaner_public_profiles
with (security_barrier = true)
as
select p.id, p.full_name, p.avatar_url, cp.bio, cp.rating, cp.total_jobs, cp.years_experience
from public.profiles p
join public.cleaner_profiles cp on cp.id = p.id
where p.role = 'cleaner'
  and public.is_matched_cleaner(p.id);

revoke all on public.cleaner_public_profiles from anon;
grant select on public.cleaner_public_profiles to authenticated;

create function public.resolve_customer_rating(
  target_rating_id uuid,
  resolution text,
  resolution_notes text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  rating public.ratings%rowtype;
begin
  select * into rating
  from public.ratings
  where id = target_rating_id
  for update;

  if not found then
    raise exception 'Rating not found';
  end if;

  if resolution is null or resolution not in ('apply', 'void', 'release_hold') then
    raise exception 'Invalid rating resolution';
  end if;

  if resolution = 'release_hold' and (
    rating.application_status <> 'pending_hold' or
    rating.dispute_deadline is null or rating.dispute_deadline > now()
  ) then
    return false;
  end if;

  if rating.application_status = 'applied' then
    if resolution = 'void' then
      raise exception 'This rating has already been applied';
    end if;
    return false;
  end if;

  if rating.application_status = 'voided' then
    if resolution = 'apply' then
      raise exception 'This rating has been voided';
    end if;
    return false;
  end if;

  update public.ratings
  set application_status = case when resolution = 'void'
      then 'voided'::public.rating_application_status
      else 'applied'::public.rating_application_status
    end,
    applied_at = case when resolution <> 'void' then now() else applied_at end,
    voided_at = case when resolution = 'void' then now() else voided_at end,
    admin_resolution_notes = coalesce(resolution_notes, admin_resolution_notes)
  where id = target_rating_id;

  return true;
end;
$$;

revoke all on function public.resolve_customer_rating(uuid, text, text) from public, anon, authenticated;
grant execute on function public.resolve_customer_rating(uuid, text, text) to service_role;
