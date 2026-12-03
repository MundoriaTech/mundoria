-- ADM-02.02: snoozing an action item parks it until a set time; the
-- sweep returns expired snoozes to the open queue.

alter table public.action_items
  add column if not exists snoozed_until timestamptz;

comment on column public.action_items.snoozed_until is 'While status is snoozed, the item stays out of the active queue until this time.';
