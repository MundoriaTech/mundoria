-- Minimum app versions: phone apps older than these show "Update required".
alter table public.platform_settings
  add column if not exists app_versions jsonb not null default '{}'::jsonb;
