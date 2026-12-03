-- People can stop abandoned-booking reminder emails (one-click unsubscribe
-- from the reminder itself). The reminder job skips drafts stamped here.
alter table public.booking_drafts
  add column if not exists reminders_opted_out_at timestamptz;
