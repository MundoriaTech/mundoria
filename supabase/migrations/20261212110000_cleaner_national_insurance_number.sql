-- Apply before enabling CLEANER_NATIONAL_INSURANCE_ENABLED.
-- National Insurance replaces the UTR step and insurance remains in onboarding.

alter table public.cleaner_profiles
  add column if not exists national_insurance_number text
  constraint cleaner_profiles_national_insurance_number_format check (
    national_insurance_number ~ '^[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z][0-9]{6}[A-D]$'
    and national_insurance_number !~ '^(BG|GB|KN|NK|NT|TN|ZZ)'
  );

comment on column public.cleaner_profiles.national_insurance_number is
  'UK National Insurance number collected during cleaner onboarding (normalised, no spaces).';

create unique index if not exists cleaner_profiles_national_insurance_number_uidx
  on public.cleaner_profiles (national_insurance_number)
  where national_insurance_number is not null;
