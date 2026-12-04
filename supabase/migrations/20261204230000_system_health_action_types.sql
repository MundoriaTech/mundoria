-- ADM-26.01: integration health / stale cron action item types.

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
        'delivery_failed'::text,
        'cron_stale'::text,
        'integration_degraded'::text
      ]
    )
  );
