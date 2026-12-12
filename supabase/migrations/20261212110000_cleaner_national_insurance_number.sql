-- Cleaner onboarding collects a National Insurance number instead of UTR /
-- insurance document steps.

alter table public.cleaner_profiles
  add column if not exists national_insurance_number text;

comment on column public.cleaner_profiles.national_insurance_number is
  'UK National Insurance number collected during cleaner onboarding (normalised, no spaces).';

create unique index if not exists cleaner_profiles_national_insurance_number_uidx
  on public.cleaner_profiles (national_insurance_number)
  where national_insurance_number is not null;
