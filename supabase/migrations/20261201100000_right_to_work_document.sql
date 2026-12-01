-- Right-to-work evidence a cleaner uploads: the GOV.UK share-code PDF or
-- eVisa screenshot, or (British/Irish without a passport) a birth
-- certificate and National Insurance letter. Stored like id_document_url:
-- one path, or a JSON list of paths in the private cleaner-documents bucket.
alter table public.cleaner_profiles
  add column if not exists right_to_work_document_url text;

comment on column public.cleaner_profiles.right_to_work_document_url is
  'Right-to-work evidence uploaded by the cleaner: a storage path or JSON list of paths in cleaner-documents.';
