-- Including/excluding a low-turnout department from scoring must wait until
-- voting is closed, so an admin can't flip it mid-vote after seeing live
-- leaning results.
create or replace function public.admin_set_low_turnout_included(p_topic uuid, p_departments text[])
returns void language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  if (select status from public.topics where id = p_topic) = 'open' then
    raise exception 'CLOSE_FIRST' using errcode = 'P0001';
  end if;
  update public.topics set low_turnout_included = coalesce(p_departments, '{}'), updated_at = now()
   where id = p_topic;
  perform public._audit('low_turnout_included', p_topic, jsonb_build_object('departments', p_departments));
end $$;
