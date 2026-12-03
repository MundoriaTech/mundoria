-- Financial documents: customer invoices, cleaner settlement statements,
-- commission invoices and credit notes. Each is numbered once at issue
-- (MND-INV-26000001: type, 2-digit year, 6-digit sequence restarting each
-- year), stored with everything it shows, and never edited or deleted:
-- a mistake is corrected with a credit note. Server-only (service role).

create table if not exists public.financial_documents (
  id uuid primary key default gen_random_uuid(),
  doc_type text not null check (doc_type in ('invoice', 'settlement', 'commission', 'credit_note')),
  number text not null unique,
  year integer not null,
  seq integer not null,
  -- What it was issued for, so the same event never gets two documents.
  source_ref text not null unique,
  booking_id uuid,
  customer_id uuid,
  cleaner_id uuid,
  related_document_id uuid references public.financial_documents(id),
  total_pence bigint not null,
  vat_pence bigint not null default 0,
  snapshot jsonb not null,
  issued_at timestamptz not null default now(),
  unique (doc_type, year, seq)
);

create index if not exists financial_documents_booking_idx on public.financial_documents (booking_id);
create index if not exists financial_documents_customer_idx on public.financial_documents (customer_id);
create index if not exists financial_documents_cleaner_idx on public.financial_documents (cleaner_id);
create index if not exists financial_documents_issued_idx on public.financial_documents (issued_at desc);

alter table public.financial_documents enable row level security;

create table if not exists public.financial_document_counters (
  doc_type text not null,
  year integer not null,
  last_seq integer not null,
  primary key (doc_type, year)
);

alter table public.financial_document_counters enable row level security;

-- Issued documents are permanent.
create or replace function public.financial_documents_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Financial documents cannot be changed or deleted; issue a credit note instead.';
end;
$$;

drop trigger if exists financial_documents_immutable on public.financial_documents;
create trigger financial_documents_immutable
before update or delete on public.financial_documents
for each row execute function public.financial_documents_immutable();

-- Issue a document once per source_ref, with the next number in its series.
create or replace function public.issue_financial_document(
  p_doc_type text,
  p_source_ref text,
  p_booking_id uuid,
  p_customer_id uuid,
  p_cleaner_id uuid,
  p_related_document_id uuid,
  p_total_pence bigint,
  p_vat_pence bigint,
  p_snapshot jsonb
)
returns setof public.financial_documents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year integer := extract(year from (now() at time zone 'Europe/London'))::integer;
  v_seq integer;
  v_prefix text;
begin
  -- One caller per source at a time, so a retry can't burn a number.
  perform pg_advisory_xact_lock(hashtext('financial_document:' || p_source_ref));

  return query select * from public.financial_documents d where d.source_ref = p_source_ref;
  if found then
    return;
  end if;

  v_prefix := case p_doc_type
    when 'invoice' then 'INV'
    when 'settlement' then 'CLN'
    when 'commission' then 'PLT'
    when 'credit_note' then 'CN'
  end;
  if v_prefix is null then
    raise exception 'Unknown document type %', p_doc_type;
  end if;

  insert into public.financial_document_counters as c (doc_type, year, last_seq)
  values (p_doc_type, v_year, 1)
  on conflict (doc_type, year) do update set last_seq = c.last_seq + 1
  returning c.last_seq into v_seq;

  return query
    insert into public.financial_documents (
      doc_type, number, year, seq, source_ref, booking_id, customer_id, cleaner_id,
      related_document_id, total_pence, vat_pence, snapshot
    )
    values (
      p_doc_type,
      'MND-' || v_prefix || '-' || lpad((v_year % 100)::text, 2, '0') || lpad(v_seq::text, 6, '0'),
      v_year, v_seq, p_source_ref, p_booking_id, p_customer_id, p_cleaner_id,
      p_related_document_id, p_total_pence, p_vat_pence, p_snapshot
    )
    returning *;
end;
$$;

revoke all on function public.issue_financial_document(text, text, uuid, uuid, uuid, uuid, bigint, bigint, jsonb)
  from public, anon, authenticated;
grant execute on function public.issue_financial_document(text, text, uuid, uuid, uuid, uuid, bigint, bigint, jsonb)
  to service_role;

-- Company details, VAT and supply model for the documents (Admin > Settings).
alter table public.platform_settings
  add column if not exists document_settings jsonb not null default '{}'::jsonb;
