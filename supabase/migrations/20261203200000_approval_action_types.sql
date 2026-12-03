-- ADM-24.02: the approval engine grows beyond refunds. Price overrides,
-- manual completions, account deletions and admin invites can all be
-- stored as approval requests and executed by a second admin.
alter table public.approval_requests
  drop constraint if exists approval_requests_action_type_check;

alter table public.approval_requests
  add constraint approval_requests_action_type_check
  check (
    action_type in (
      'refund',
      'price_override',
      'manual_completion',
      'account_deletion',
      'admin_invite'
    )
  );

-- New thresholds: price overrides (absolute change vs the recalculated
-- price) and manual completions (booking value) needing approval.
update public.platform_settings
set approval_thresholds =
  coalesce(approval_thresholds, '{}'::jsonb)
  || '{"price_override_pence": 10000, "manual_completion_pence": 10000}'::jsonb
where id = true;
