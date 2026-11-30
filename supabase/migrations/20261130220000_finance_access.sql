-- Internal finance (Finance overview, Payouts, revenue figures) is visible
-- only to admins granted the 'finance' area: Maritha and Bosoye Fadiora.
insert into public.admin_access_rules (email, grants, note)
values
  ('marithamiracle4@gmail.com', array['finance'], 'Finance'),
  ('fadiorabosoye@gmail.com', array['finance'], 'Finance')
on conflict (email) do update
  set grants = (
        select array(select distinct unnest(public.admin_access_rules.grants || array['finance']))
      ),
      updated_at = now();
