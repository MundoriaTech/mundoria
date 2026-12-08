-- New callback requests email only admins holding the callback_alerts grant
-- (plus the ops inbox). Ijeoma runs the callback desk.
insert into public.admin_access_rules (email, grants, note)
values ('ijeomaegeonu2@gmail.com', array['callback_alerts'], 'Gets new callback request emails (Ijeoma)')
on conflict (email) do update
  set grants = (
        select array_agg(distinct g)
        from unnest(public.admin_access_rules.grants || array['callback_alerts']) as g
      ),
      updated_at = now();
