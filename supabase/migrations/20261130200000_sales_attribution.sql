-- How each booking was won, stamped when it is paid for: self-serve, or
-- assisted by a rep (who gets the credit, and why). Repeat visits take the
-- credit of the first booking in their series (parent_booking_id).
alter table public.bookings
  add column if not exists sales_channel text
    check (sales_channel in ('self_serve', 'rep_assisted')),
  add column if not exists sales_rep_id uuid references public.profiles(id) on delete set null,
  add column if not exists sales_reason text,
  add column if not exists sales_attributed_at timestamptz;

create index if not exists bookings_sales_rep_idx on public.bookings (sales_rep_id, created_at desc);

-- Which rep handled a call desk request, and when (for sales credit).
alter table public.callback_leads
  add column if not exists handled_by uuid references public.profiles(id) on delete set null,
  add column if not exists handled_at timestamptz;
