-- Hotfix for an existing database that already has the older vote-engine schema.
-- Apply ONLY this file in the Supabase SQL Editor. Do not re-run 0006: it renames
-- ballots to ballots_legacy and would reset the live database.
--
-- This file replaces two RPC functions with the current definitions from 0006:
--   * admin_live_stats: eligible is null for open polls (no employee roster).
--   * admin_save_topic: clears preset on explicit null, rejects option ids that
--     do not belong to the topic, rejects duplicate option ids, and keeps the
--     current lock checks.
-- It changes no tables and no data. It is safe to run more than once.

create or replace function public.admin_save_topic(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_id          uuid := nullif(p ->> 'id', '')::uuid;
  v_votes       int := 0;
  v_opts        jsonb := coalesce(p -> 'options', '[]'::jsonb);
  v_old         public.topics;
  v_preset      text := nullif(btrim(p ->> 'preset'), '');
  v_type        text;
  v_scoring     text;
  v_voter_mode  text;
  v_block       boolean;
  v_config      jsonb;
begin
  perform public._require_admin();
  if jsonb_typeof(v_opts) <> 'array' then
    raise exception 'BAD_OPTIONS' using errcode = 'P0001';
  end if;

  if v_id is not null then
    select * into v_old from public.topics where id = v_id for update;
    if not found then raise exception 'TOPIC_NOT_FOUND' using errcode = 'P0001'; end if;
    select count(*) into v_votes from public.ballots where topic_id = v_id;
  end if;

  v_type := coalesce(nullif(btrim(p ->> 'ballot_type'), ''), v_old.ballot_type,
                     case v_preset when 'yes_no' then 'yes_no' else 'single' end);
  v_scoring := coalesce(nullif(btrim(p ->> 'scoring_mode'), ''), v_old.scoring_mode,
                        case v_preset when 'dept_presentation' then 'group_weighted' else 'raw' end);
  v_voter_mode := coalesce(nullif(btrim(p ->> 'voter_mode'), ''), v_old.voter_mode,
                           case when v_preset in ('costume_contest', 'yes_no', 'free_poll') then 'open' else 'roster' end);
  v_block := coalesce((p ->> 'block_self_group')::boolean, v_old.block_self_group, false);
  v_config := coalesce(nullif(p -> 'ballot_config', 'null'::jsonb), v_old.ballot_config, '{}'::jsonb);
  if v_type = 'multi' and not (v_config ? 'max_choices') then
    v_config := v_config || '{"max_choices":3}'::jsonb;
  elsif v_type = 'ranked' and not (v_config ? 'rank_points') then
    v_config := v_config || '{"rank_points":[3,2,1]}'::jsonb;
  elsif v_type = 'stars' and not (v_config ? 'max_stars') then
    v_config := v_config || '{"max_stars":5}'::jsonb;
  end if;

  if v_scoring = 'group_weighted' and v_voter_mode = 'open' then
    raise exception 'OPEN_REQUIRES_RAW' using errcode = 'P0001';
  end if;

  -- Preset helpers for a new topic with no explicit options.
  if jsonb_array_length(v_opts) = 0 then
    if v_preset = 'dept_presentation' then
      select coalesce(jsonb_agg(jsonb_build_object('label', d.department, 'group_name', d.department)
                                order by d.department), '[]'::jsonb)
        into v_opts
        from (select distinct department from public.employees where active) d;
    elsif v_type = 'yes_no' and v_old.id is null then
      v_opts := '[{"label":"เห็นด้วย","label_en":"Yes"},{"label":"ไม่เห็นด้วย","label_en":"No"},{"label":"งดออกเสียง","label_en":"Abstain"}]'::jsonb;
    end if;
  end if;

  -- Option ids must be new for a new topic and must belong to this topic on edit.
  if v_old.id is null then
    if exists (select 1 from jsonb_array_elements(v_opts) x
                where nullif(btrim(x ->> 'id'), '') is not null) then
      raise exception 'BAD_OPTIONS' using errcode = 'P0001';
    end if;
  elsif exists (
    select 1 from jsonb_array_elements(v_opts) x
     where nullif(btrim(x ->> 'id'), '') is not null
       and not exists (select 1 from public.topic_options o
                        where o.topic_id = v_id and o.id::text = lower(btrim(x ->> 'id')))
  ) then
    raise exception 'BAD_OPTIONS' using errcode = 'P0001';
  end if;
  if v_old.id is not null and exists (
    select 1 from jsonb_array_elements(v_opts) x
     where nullif(btrim(x ->> 'id'), '') is not null
     group by lower(btrim(x ->> 'id')) having count(*) > 1
  ) then
    raise exception 'BAD_OPTIONS' using errcode = 'P0001';
  end if;

  if v_old.id is null then
    insert into public.topics (title)
    values (coalesce(nullif(btrim(p ->> 'title'), ''), 'Untitled'))
    returning id into v_id;
  else
    if v_votes > 0 and (v_old.ballot_type <> v_type or v_old.scoring_mode <> v_scoring
                        or v_old.block_self_group <> v_block or v_old.voter_mode <> v_voter_mode
                        or v_old.ballot_config is distinct from v_config) then
      raise exception 'SETTINGS_LOCKED' using errcode = 'P0001';
    end if;

    if v_votes > 0 then
      if (select count(*) from jsonb_array_elements(v_opts) x
           where nullif(btrim(x ->> 'id'), '') is null) > 0
         or jsonb_array_length(v_opts) <> (select count(*) from public.topic_options where topic_id = v_id) then
        raise exception 'OPTIONS_LOCKED' using errcode = 'P0001';
      end if;
      -- Group and category are structural once votes exist.
      if exists (
        select 1 from jsonb_array_elements(v_opts) x
          join public.topic_options o on o.id::text = lower(btrim(x ->> 'id')) and o.topic_id = v_id
         where nullif(btrim(x ->> 'category'), '') is distinct from nullif(btrim(o.category), '')
            or nullif(btrim(x ->> 'group_name'), '') is distinct from nullif(btrim(o.group_name), '')
      ) then
        raise exception 'SETTINGS_LOCKED' using errcode = 'P0001';
      end if;
    else
      delete from public.topic_options o where o.topic_id = v_id
         and not exists (select 1 from jsonb_array_elements(v_opts) x
                          where nullif(btrim(x ->> 'id'), '')::uuid = o.id);
    end if;
  end if;

  -- One update covers new topics and edits, so the two paths cannot drift apart.
  update public.topics set
    title               = coalesce(nullif(btrim(p ->> 'title'), ''), title),
    title_en            = nullif(btrim(p ->> 'title_en'), ''),
    description         = nullif(btrim(p ->> 'description'), ''),
    description_en      = nullif(btrim(p ->> 'description_en'), ''),
    open_at             = nullif(p ->> 'open_at', '')::timestamptz,
    close_at            = nullif(p ->> 'close_at', '')::timestamptz,
    ballot_type         = v_type,
    ballot_config       = v_config,
    scoring_mode        = v_scoring,
    block_self_group    = v_block,
    voter_mode          = v_voter_mode,
    preset              = case when p ? 'preset' then v_preset else preset end,
    min_turnout_pct     = coalesce((p ->> 'min_turnout_pct')::numeric, min_turnout_pct),
    exclude_low_turnout = coalesce((p ->> 'exclude_low_turnout')::boolean, exclude_low_turnout),
    allow_undo          = coalesce((p ->> 'allow_undo')::boolean, allow_undo),
    updated_at          = now()
  where id = v_id;

  if v_old.id is not null and v_old.allow_undo and not coalesce((p ->> 'allow_undo')::boolean, true) then
    update public.voters_registry set ballot_id = null where topic_id = v_id;
  end if;

  -- temporary labels avoid clashes while reordering/renaming
  update public.topic_options set label = id::text where topic_id = v_id;
  insert into public.topic_options (id, topic_id, label, label_en, department,
                                    image_url, number, subtitle, subtitle_en,
                                    group_name, category, sort_order, person_name, person_title)
  select coalesce(nullif(btrim(o.x ->> 'id'), '')::uuid, gen_random_uuid()), v_id,
         btrim(o.x ->> 'label'),
         nullif(btrim(o.x ->> 'label_en'), ''),
         o.grp,
         nullif(btrim(o.x ->> 'image_url'), ''),
         nullif(btrim(o.x ->> 'number'), ''),
         nullif(btrim(o.x ->> 'subtitle'), ''),
         nullif(btrim(o.x ->> 'subtitle_en'), ''),
         o.grp,
         nullif(btrim(o.x ->> 'category'), ''),
         o.i::int,
         left(nullif(btrim(o.x ->> 'person_name'), ''), 120),
         left(nullif(btrim(o.x ->> 'person_title'), ''), 120)
    from (
      select x, i,
             coalesce(nullif(btrim(x ->> 'group_name'), ''), nullif(btrim(x ->> 'department'), '')) as grp
        from jsonb_array_elements(v_opts) with ordinality as a(x, i)
    ) o
  on conflict (id) do update set
    label = excluded.label, label_en = excluded.label_en, department = excluded.department,
    image_url = excluded.image_url, number = excluded.number,
    subtitle = excluded.subtitle, subtitle_en = excluded.subtitle_en,
    group_name = excluded.group_name, category = excluded.category,
    sort_order = excluded.sort_order,
    person_name = excluded.person_name, person_title = excluded.person_title
   where public.topic_options.topic_id = v_id;

  perform public._audit(case when v_old.id is null then 'create_topic' else 'update_topic' end, v_id,
                        (p - 'options') || jsonb_build_object('options', jsonb_array_length(v_opts)));
  return v_id;
end $$;

create or replace function public.admin_live_stats(p_topic uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t public.topics;
begin
  perform public._require_admin();
  select * into t from public.topics where id = p_topic;
  if not found then raise exception 'TOPIC_NOT_FOUND' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'topic',     to_jsonb(t),
    'accepting', public._topic_accepting(t),
    'voted',     (select count(*) from public.ballots where topic_id = p_topic),
    'eligible',  case when t.voter_mode = 'roster'
                      then (select count(*) from public.employees where active) end,
    'scores',    (select coalesce(jsonb_agg(to_jsonb(s) order by s.category nulls first, s."position"), '[]'::jsonb)
                    from public.score_topic(p_topic) s),
    'turnout',   (select coalesce(jsonb_agg(to_jsonb(d) order by d.group_name), '[]'::jsonb)
                    from public.dept_turnout(p_topic) d),
    'categories',(select coalesce(jsonb_agg(jsonb_build_object('name', c.cat, 'ballot_type', t.ballot_type)
                                             order by c.cat nulls first), '[]'::jsonb)
                    from (select distinct nullif(btrim(category), '') as cat
                            from public.topic_options where topic_id = p_topic) c),
    'server_time', now());
end $$;

revoke all on function public.admin_live_stats(uuid) from public, anon, authenticated;
revoke all on function public.admin_save_topic(jsonb) from public, anon, authenticated;
grant execute on function public.admin_live_stats(uuid) to authenticated;
grant execute on function public.admin_save_topic(jsonb) to authenticated;
