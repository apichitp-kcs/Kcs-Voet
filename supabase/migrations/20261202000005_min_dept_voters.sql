-- Minimum voters per department for a full 1-point weight.
-- A department's weight = min(1, voters / min_dept_voters). With the default of 3,
-- a department where only 1 person voted gives 1/3 point, 2 people 2/3, 3+ a full point.
-- Existing topics keep 1 (= no change); new topics default to 3.
alter table public.topics add column if not exists min_dept_voters int not null default 1
  check (min_dept_voters between 1 and 100);
alter table public.topics alter column min_dept_voters set default 3;

create or replace function public.score_topic(p_topic uuid)
returns table (option_id uuid, label text, label_en text, department text, sort_order int,
               tiebreak int, raw_votes int, score numeric, rank int, is_tie boolean, "position" int)
language sql stable set search_path = public, pg_temp as $$
  with t as (select * from public.topics where id = p_topic),
  ex as (select dt.department from public.dept_turnout(p_topic) dt where dt.excluded),
  b as (
    select b.voter_department as d, b.option_id as oid,
           (case when o.department is not null and o.department = b.voter_department
                 then t.self_vote_weight else 1 end)::numeric as w
      from public.ballots b
      join public.topic_options o on o.id = b.option_id
      cross join t
     where b.topic_id = p_topic
       and not exists (select 1 from ex where ex.department = b.voter_department)
  ),
  tot as (select d, sum(w) as s, count(*) as n from b group by d),
  weighted as (select b.oid, sum(b.w / tot.s * least(1.0, tot.n::numeric / t.min_dept_voters)) as sc
                 from b join tot on tot.d = b.d cross join t where tot.s > 0 group by b.oid),
  raw as (select b.option_id as oid, count(*)::int as c
            from public.ballots b where b.topic_id = p_topic group by 1),
  base as (
    select o.id, o.label, o.label_en, o.department, o.sort_order, o.tiebreak,
           coalesce(r.c, 0) as rv,
           round(case when t.weighting_enabled then coalesce(w.sc, 0) else coalesce(r.c, 0) end, 6) as sc
      from public.topic_options o
      cross join t
      left join weighted w on w.oid = o.id
      left join raw r on r.oid = o.id
     where o.topic_id = p_topic
  )
  select id, label, label_en, department, sort_order, tiebreak, rv, sc,
         (rank() over (order by sc desc))::int,
         (count(*) over (partition by sc)) > 1,
         (row_number() over (order by sc desc, tiebreak, sort_order, label))::int
    from base
   order by 11;
$$;

create or replace function public.admin_save_topic(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_id    uuid := nullif(p ->> 'id', '')::uuid;
  v_votes int := 0;
  v_opts  jsonb := coalesce(p -> 'options', '[]'::jsonb);
  v_old   public.topics;
begin
  perform public._require_admin();
  if jsonb_typeof(v_opts) <> 'array' then
    raise exception 'BAD_OPTIONS' using errcode = 'P0001';
  end if;

  if v_id is null then
    insert into public.topics (title) values (coalesce(nullif(btrim(p ->> 'title'), ''), 'Untitled'))
    returning id into v_id;
  else
    select * into v_old from public.topics where id = v_id for update;
    if not found then raise exception 'TOPIC_NOT_FOUND' using errcode = 'P0001'; end if;
    select count(*) into v_votes from public.ballots where topic_id = v_id;
  end if;

  update public.topics set
    title               = coalesce(nullif(btrim(p ->> 'title'), ''), title),
    title_en            = nullif(btrim(p ->> 'title_en'), ''),
    description         = nullif(btrim(p ->> 'description'), ''),
    description_en      = nullif(btrim(p ->> 'description_en'), ''),
    open_at             = nullif(p ->> 'open_at', '')::timestamptz,
    close_at            = nullif(p ->> 'close_at', '')::timestamptz,
    weighting_enabled   = coalesce((p ->> 'weighting_enabled')::boolean, weighting_enabled),
    self_vote_weight    = coalesce((p ->> 'self_vote_weight')::numeric, self_vote_weight),
    min_turnout_pct     = coalesce((p ->> 'min_turnout_pct')::numeric, min_turnout_pct),
    min_dept_voters     = coalesce((p ->> 'min_dept_voters')::int, min_dept_voters),
    exclude_low_turnout = coalesce((p ->> 'exclude_low_turnout')::boolean, exclude_low_turnout),
    allow_undo          = coalesce((p ->> 'allow_undo')::boolean, allow_undo),
    updated_at          = now()
  where id = v_id;

  if v_old.allow_undo and not coalesce((p ->> 'allow_undo')::boolean, true) then
    update public.voters_registry set ballot_id = null where topic_id = v_id;
  end if;

  if v_votes > 0 then
    if (select count(*) from jsonb_array_elements(v_opts) x
         where (x ->> 'id') is null
            or not exists (select 1 from public.topic_options o
                            where o.id = (x ->> 'id')::uuid and o.topic_id = v_id))
       > 0
       or jsonb_array_length(v_opts) <> (select count(*) from public.topic_options where topic_id = v_id) then
      raise exception 'OPTIONS_LOCKED' using errcode = 'P0001';
    end if;
  else
    delete from public.topic_options o where o.topic_id = v_id
       and not exists (select 1 from jsonb_array_elements(v_opts) x where (x ->> 'id')::uuid = o.id);
  end if;

  update public.topic_options set label = id::text where topic_id = v_id;
  insert into public.topic_options (id, topic_id, label, label_en, department, sort_order,
                                    person_name, person_title)
  select coalesce(nullif(x ->> 'id', '')::uuid, gen_random_uuid()), v_id, btrim(x ->> 'label'),
         nullif(btrim(x ->> 'label_en'), ''), nullif(btrim(x ->> 'department'), ''), i::int,
         left(nullif(btrim(x ->> 'person_name'), ''), 120), left(nullif(btrim(x ->> 'person_title'), ''), 120)
    from jsonb_array_elements(v_opts) with ordinality as a(x, i)
  on conflict (id) do update set label = excluded.label, label_en = excluded.label_en,
     department = excluded.department, sort_order = excluded.sort_order,
     person_name = excluded.person_name, person_title = excluded.person_title
   where public.topic_options.topic_id = v_id;

  perform public._audit(case when v_old.id is null then 'create_topic' else 'update_topic' end, v_id,
                        p - 'options' || jsonb_build_object('options', jsonb_array_length(v_opts)));
  return v_id;
end $$;

create or replace function public.admin_duplicate_topic(p_topic uuid)
returns uuid language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_new uuid;
begin
  perform public._require_admin();
  insert into public.topics (title, title_en, description, description_en, weighting_enabled,
                             self_vote_weight, min_turnout_pct, min_dept_voters, exclude_low_turnout, allow_undo)
  select title || ' (copy)', title_en, description, description_en, weighting_enabled,
         self_vote_weight, min_turnout_pct, min_dept_voters, exclude_low_turnout, allow_undo
    from public.topics where id = p_topic
  returning id into v_new;
  if v_new is null then raise exception 'TOPIC_NOT_FOUND' using errcode = 'P0001'; end if;
  insert into public.topic_options (topic_id, label, label_en, department, sort_order, person_name, person_title)
  select v_new, label, label_en, department, sort_order, person_name, person_title
    from public.topic_options where topic_id = p_topic;
  perform public._audit('duplicate_topic', v_new, jsonb_build_object('from', p_topic));
  return v_new;
end $$;
