-- ADM-06.03: configurable gap between a cleaner's jobs (default 30 minutes).
alter table public.platform_settings
  add column if not exists matching_travel_buffer_minutes integer not null default 30
    check (matching_travel_buffer_minutes >= 0 and matching_travel_buffer_minutes <= 180);

comment on column public.platform_settings.matching_travel_buffer_minutes is
  'Minimum minutes between a cleaner''s jobs when matching (travel buffer).';
