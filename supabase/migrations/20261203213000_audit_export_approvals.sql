-- ADM-25.02: bulk audit exports pass through the approval engine
-- (completing the sensitive-exports item deferred from ADM-24.02).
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
      'admin_invite',
      'audit_export'
    )
  );
