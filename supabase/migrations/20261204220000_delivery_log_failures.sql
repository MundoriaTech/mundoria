-- ADM-18.01: channel-wide delivery log + failure action items.

alter table public.email_log
  add column if not exists channel text not null default 'email'
    check (channel = any (array['email'::text, 'sms'::text, 'push'::text]));

alter table public.email_log
  add column if not exists recipient_phone text;

comment on column public.email_log.channel is
  'ADM-18.01 delivery channel: email, sms, or push.';
comment on column public.email_log.recipient_phone is
  'SMS recipient when the user_id is unknown or for audit.';

create index if not exists email_log_status_created_idx
  on public.email_log (status, created_at desc);
create index if not exists email_log_channel_created_idx
  on public.email_log (channel, created_at desc);

alter table public.action_items
  drop constraint if exists action_items_type_check;

alter table public.action_items
  add constraint action_items_type_check
  check (
    type = any (
      array[
        'capture_failed'::text,
        'cleaner_no_show'::text,
        'dispute_opened'::text,
        'document_expiring'::text,
        'no_cleaner'::text,
        'payout_failed'::text,
        'preauth_failed'::text,
        'chargeback_opened'::text,
        'delivery_failed'::text
      ]
    )
  );
