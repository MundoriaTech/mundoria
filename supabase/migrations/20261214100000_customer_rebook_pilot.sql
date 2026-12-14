-- Email 23 is a one-time pilot per customer. Retain the claim even if a
-- provider request times out, since it may already have accepted the contact.
create table public.customer_rebook_pilot_attempts (
  customer_id uuid primary key references public.profiles(id) on delete cascade,
  booking_id uuid not null unique references public.bookings(id) on delete cascade,
  outcome text not null default 'claimed'
    check (outcome in ('claimed', 'submitted', 'suppressed', 'needs_review')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.customer_rebook_pilot_attempts enable row level security;
revoke all on public.customer_rebook_pilot_attempts from public, anon, authenticated;
grant select, insert, update on public.customer_rebook_pilot_attempts to service_role;

create function public.customer_rebook_pilot_candidates(p_booking_id uuid default null)
returns table (
  booking_id uuid,
  customer_id uuid,
  email text,
  customer_first_name text,
  cleaner_first_name text
)
language sql stable
set search_path = ''
as $$
  with send_day as (
    select (now() at time zone 'Europe/London')::date as today
  )
  select distinct on (visit.customer_id)
    visit.id, visit.customer_id, lower(customer.email),
    split_part(regexp_replace(trim(customer.full_name), '\s+', ' ', 'g'), ' ', 1),
    split_part(regexp_replace(trim(cleaner.full_name), '\s+', ' ', 'g'), ' ', 1)
  from send_day
  join public.bookings visit on visit.scheduled_date = send_day.today - 7
  join public.ratings rating on rating.booking_id = visit.id
    and rating.customer_id = visit.customer_id and rating.cleaner_id = visit.cleaner_id
  join public.profiles customer on customer.id = visit.customer_id
  join public.profiles cleaner on cleaner.id = visit.cleaner_id
  join public.cleaner_profiles cleaner_profile on cleaner_profile.id = visit.cleaner_id
  join public.addresses address on address.id = visit.address_id and address.archived_at is null
  join public.leads lead on lead.profile_id = customer.id and lower(lead.email) = lower(customer.email)
  join lateral (
    select consent.granted, consent.basis
    from public.lead_consents consent
    where consent.lead_id = lead.id and consent.channel = 'email'
    order by consent.captured_at desc, consent.granted, (consent.basis = 'opt_in')
    limit 1
  ) consent on consent.granted and consent.basis = 'opt_in'
  where (p_booking_id is null or visit.id = p_booking_id)
    and visit.status = 'completed'
    and not visit.is_recurring
    and rating.application_status = 'applied' and rating.overall_score >= 4
    and customer.role = 'customer'
    and customer.closed_at is null and customer.restricted_at is null
    and customer.email not ilike '%@seed.mundoria.local'
    and cleaner.role = 'cleaner' and trim(cleaner.full_name) <> ''
    and cleaner.email not ilike '%@seed.mundoria.local'
    and cleaner_profile.status in ('certified', 'active')
    and cleaner_profile.dbs_verified and cleaner_profile.dbs_document_status = 'verified'
    and cleaner_profile.insurance_status = 'verified'
    and (cleaner_profile.insurance_expiry_date is null or cleaner_profile.insurance_expiry_date >= send_day.today)
    and cleaner_profile.right_to_work_status = 'verified'
    and (cleaner_profile.right_to_work_expires_on is null or cleaner_profile.right_to_work_expires_on >= send_day.today)
    and exists (
      select 1 from public.cleaner_services service
      where service.cleaner_id = cleaner.id and service.is_active and service.service_type = visit.service_type
    )
    and not lead.do_not_contact and lead.status <> 'unsubscribed'
    and not lead.automation_paused and not lead.needs_human
    and not exists (
      select 1 from public.bookings other
      where other.customer_id = visit.customer_id and other.id <> visit.id
        and (other.created_at > visit.created_at
          or (other.scheduled_date > visit.scheduled_date and other.status <> 'cancelled'))
    )
    and not exists (
      select 1 from public.booking_team_members member
      where member.booking_id = visit.id and member.cleaner_id <> visit.cleaner_id
    )
    and not exists (
      select 1 from public.blocked_pairs pair
      where pair.customer_id = visit.customer_id and pair.cleaner_id = visit.cleaner_id
    )
    and not exists (
      select 1 from public.disputes dispute
      join public.bookings disputed_visit on disputed_visit.id = dispute.booking_id
      where disputed_visit.customer_id = visit.customer_id and dispute.status in ('open', 'under_review')
    )
    and not exists (
      select 1 from public.support_cases support
      where (support.customer_id = visit.customer_id or support.booking_id = visit.id)
        and support.status in ('open', 'pending_customer', 'pending_internal')
    )
    and not exists (
      select 1 from public.support_conversations conversation
      where conversation.user_id = visit.customer_id and conversation.status = 'open'
    )
    and not exists (
      select 1 from public.outreach_enrollments enrollment
      where enrollment.lead_id = lead.id and enrollment.status = 'active'
    )
    and not exists (
      select 1 from public.customer_rebook_pilot_attempts attempt
      where attempt.customer_id = visit.customer_id
        and (p_booking_id is null or attempt.booking_id <> visit.id or attempt.outcome <> 'claimed')
    )
  order by visit.customer_id, visit.scheduled_start_time desc, visit.id;
$$;

revoke all on function public.customer_rebook_pilot_candidates(uuid) from public, anon, authenticated;
grant execute on function public.customer_rebook_pilot_candidates(uuid) to service_role;
