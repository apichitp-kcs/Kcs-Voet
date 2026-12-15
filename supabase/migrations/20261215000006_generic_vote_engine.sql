-- =============================================================================
-- KCS Vote — generic vote engine: Topic -> Options -> Ballots
--
-- * Department-specific logic is replaced by an optional `group_name`.
-- * One ballot = one row in public.ballots with jsonb `selections`.
-- * The scoring constants (0.5 and max(...)) are fixed in this database code.
-- * All scoring happens in SQL. Voter and admin clients only submit/read.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Schema changes
-- ---------------------------------------------------------------------------
alter table public.topics
  add column if not exists ballot_type      text not null default 'single',
  add column if not exists ballot_config    jsonb not null default '{}'::jsonb,
  add column if not exists scoring_mode     text not null default 'raw',
  add column if not exists block_self_group boolean not null default false,
  add column if not exists voter_mode       text not null default 'roster',
  add column if not exists preset           text;

alter table public.topics drop constraint if exists topics_ballot_type_check;
alter table public.topics add constraint topics_ballot_type_check
  check (ballot_type in ('single', 'multi', 'ranked', 'yes_no', 'stars'));
alter table public.topics drop constraint if exists topics_scoring_mode_check;
alter table public.topics add constraint topics_scoring_mode_check
  check (scoring_mode in ('raw', 'group_weighted'));
alter table public.topics drop constraint if exists topics_voter_mode_check;
alter table public.topics add constraint topics_voter_mode_check
  check (voter_mode in ('roster', 'open'));

-- Existing topics were department-weighted when weighting_enabled = true.
update public.topics
   set scoring_mode = case when weighting_enabled then 'group_weighted' else 'raw' end,
       preset = case when weighting_enabled then 'dept_presentation' else preset end
 where true;

alter table public.topic_options
  add column if not exists image_url    text,
  add column if not exists number       text,
  add column if not exists subtitle     text,
  add column if not exists subtitle_en  text,
  add column if not exists group_name   text,
  add column if not exists category     text;

-- Old rows used `department` for group membership.
update public.topic_options
   set group_name = coalesce(nullif(btrim(group_name), ''), nullif(btrim(department), ''))
 where group_name is null and department is not null;

-- Labels may repeat in different categories, so the old topic-wide unique key goes.
alter table public.topic_options drop constraint if exists topic_options_topic_id_label_key;

-- Keep the old single-choice ballot table as a backup and create the one-row model.
alter table public.ballots rename to ballots_legacy;
alter index if exists public.ballots_topic_idx rename to ballots_legacy_topic_idx;
alter table public.ballots_legacy enable row level security;

create table public.ballots (
  id          uuid primary key default gen_random_uuid(),
  topic_id    uuid not null references public.topics (id) on delete cascade,
  voter_group text,
  selections  jsonb not null default '[]'::jsonb
    check (jsonb_typeof(selections) = 'array')
  -- intentionally NO emp_code / employee id / timestamp
);
create index ballots_topic_idx on public.ballots (topic_id);
create index ballots_group_idx on public.ballots (topic_id, voter_group);
alter table public.ballots enable row level security;
revoke all on table public.ballots from anon, authenticated;

-- Move old single-choice votes into one-row ballots (ids preserved for undo links).
insert into public.ballots (id, topic_id, voter_group, selections)
select b.id, b.topic_id, b.voter_department,
       jsonb_build_array(jsonb_build_object(
         'option_id', b.option_id,
         'category', (select nullif(btrim(o.category), '') from public.topic_options o where o.id = b.option_id),
         'value', 1))
  from public.ballots_legacy b
on conflict (id) do nothing;

revoke all on table public.ballots_legacy from anon, authenticated;

-- Old function return types change, so drop before recreating.
drop function if exists public.admin_live_stats(uuid);
drop function if exists public.score_topic(uuid);
drop function if exists public.dept_turnout(uuid);
drop function if exists public.submit_vote(uuid, uuid, uuid, uuid);

-- ---------------------------------------------------------------------------
-- 2. Turnout by group
-- ---------------------------------------------------------------------------
create function public.dept_turnout(p_topic uuid)
returns table (group_name text, headcount int, voted int, turnout_pct numeric,
               low_turnout boolean, excluded boolean)
language sql stable set search_path = public, pg_temp as $$
  -- Open polls have no roster, so group turnout does not apply to them.
  with t as (select * from public.topics where id = p_topic and voter_mode = 'roster'),
  opt_groups as (
    select distinct nullif(btrim(group_name), '') as g
      from public.topic_options where topic_id = p_topic and nullif(btrim(group_name), '') is not null
  ),
  heads as (
    select e.department as g, count(*)::int as hc
      from public.employees e where e.active group by 1
  ),
  votes as (
    select b.voter_group as g, count(*)::int as n
      from public.ballots b
     where b.topic_id = p_topic and b.voter_group is not null
     group by 1
  ),
  base as (
    select og.g, coalesce(h.hc, 0) as hc, coalesce(v.n, 0) as n
      from opt_groups og
      left join heads h on h.g = og.g
      left join votes v on v.g = og.g
  ),
  flagged as (
    select b.*, (b.hc > 0 and b.n * 100.0 < t.min_turnout_pct * b.hc) as low
      from base b cross join t
  )
  select f.g, f.hc, f.n,
         case when f.hc > 0 then round(f.n * 100.0 / f.hc, 2) else 0 end,
         f.low,
         (t.scoring_mode = 'group_weighted'
            and exists (select 1 from public.topic_options o
                         where o.topic_id = p_topic and nullif(btrim(o.group_name), '') is not null)
            and t.exclude_low_turnout and f.low
            and not (f.g = any (coalesce(t.low_turnout_included, '{}'))))
    from flagged f cross join t
   order by f.g;
$$;

-- ---------------------------------------------------------------------------
-- 3. Scoring (internal; called through admin_live_stats only)
-- ---------------------------------------------------------------------------
create function public.score_topic(p_topic uuid)
returns table (
  option_id uuid, label text, label_en text, image_url text, number text,
  subtitle text, subtitle_en text, group_name text, category text,
  sort_order int, tiebreak int, raw_votes int, raw_points numeric,
  score numeric, pct numeric, avg numeric, group_headcount int, group_voted int,
  rank int, is_tie boolean, "position" int
)
language sql stable set search_path = public, pg_temp as $$
  with t as (select * from public.topics where id = p_topic),
  opts as (
    select o.*, nullif(btrim(o.category), '') as cat
      from public.topic_options o where o.topic_id = p_topic
  ),
  has_groups as (
    select exists (select 1 from opts where nullif(btrim(group_name), '') is not null) as yes
  ),
  all_groups as (
    select nullif(btrim(group_name), '') as g from opts where nullif(btrim(group_name), '') is not null
    union
    select e.department from public.employees e where e.active
    union
    select b.voter_group from public.ballots b
     where b.topic_id = p_topic and b.voter_group is not null
  ),
  heads as (
    select e.department as g, count(*)::int as hc
      from public.employees e where e.active group by 1
  ),
  gvotes as (
    select b.voter_group as g, count(*)::int as n
      from public.ballots b
     where b.topic_id = p_topic and b.voter_group is not null
     group by 1
  ),
  gstats as (
    select g.g, coalesce(h.hc, 0) as hc, coalesce(v.n, 0) as n,
           (coalesce(h.hc, 0) > 0 and coalesce(v.n, 0) * 100.0 < t.min_turnout_pct * coalesce(h.hc, 0)) as low,
           (t.scoring_mode = 'group_weighted' and hg.yes and t.exclude_low_turnout
              and coalesce(h.hc, 0) > 0
              and coalesce(v.n, 0) * 100.0 < t.min_turnout_pct * coalesce(h.hc, 0)
              and not (g.g = any (coalesce(t.low_turnout_included, '{}')))) as excluded
      from all_groups g
      cross join t cross join has_groups hg
      left join heads h on h.g = g.g
      left join gvotes v on v.g = g.g
  ),
  selections as (
    select b.voter_group as vg, o.id as oid, o.cat, o.group_name, o.label, o.label_en,
           coalesce((s.e ->> 'value')::numeric, 1) as val,
           coalesce(gs.hc, 0) as hc, coalesce(gs.n, 0) as gv, coalesce(gs.excluded, false) as excluded,
           case when t.scoring_mode = 'group_weighted' and hg.yes and b.voter_group is not null
                then 1.0 / greatest(coalesce(gs.n, 0), ceil(0.5 * coalesce(gs.hc, 0)), 1)
                else 1 end as w,
           case when t.scoring_mode = 'group_weighted' and hg.yes and b.voter_group is not null
                     and nullif(btrim(o.group_name), '') is not null
                     and btrim(o.group_name) = b.voter_group
                then 0.5 else 1 end as own_mult
      from public.ballots b
      cross join lateral jsonb_array_elements(coalesce(b.selections, '[]'::jsonb)) s(e)
      join opts o on o.id = nullif(s.e ->> 'option_id', '')::uuid
      cross join t cross join has_groups hg
      left join gstats gs on gs.g = b.voter_group
     where b.topic_id = p_topic
  ),
  valid as (
    select * from selections where not excluded
  ),
  rawagg as (
    select oid, count(*)::int as raw_votes, sum(val) as raw_points
      from selections group by oid
  ),
  agg as (
    select oid,
           sum(val * w * own_mult) as weighted_sum,
           sum(w * own_mult) as weight_denom
      from valid group by oid
  ),
  base as (
    select o.id as option_id, o.label, o.label_en, o.image_url, o.number,
           o.subtitle, o.subtitle_en, nullif(btrim(o.group_name), '') as group_name,
           o.cat as category, o.sort_order, o.tiebreak,
           coalesce(ra.raw_votes, 0) as raw_votes,
           round(coalesce(ra.raw_points, 0), 6) as raw_points,
           round(case when t.scoring_mode = 'group_weighted' and hg.yes
                      then coalesce(a.weighted_sum, 0)
                      else coalesce(ra.raw_points, 0) end, 6) as score,
           case when coalesce(a.weight_denom, 0) > 0
                then round(a.weighted_sum / a.weight_denom, 6) end as avg,
           coalesce(gs.hc, 0) as group_headcount,
           coalesce(gs.n, 0) as group_voted,
           lower(coalesce(nullif(btrim(o.label_en), ''), o.label, '')) in ('abstain', 'งดออกเสียง') as is_abstain,
           t.ballot_type
      from opts o
      cross join t cross join has_groups hg
      left join rawagg ra on ra.oid = o.id
      left join agg a on a.oid = o.id
      left join gstats gs on gs.g = nullif(btrim(o.group_name), '')
  ),
  totals as (
    select category,
           sum(score) as total_all,
           sum(case when is_abstain then 0 else score end) as total_yesno
      from base group by category
  ),
  pcted as (
    select b.*,
           case
             when b.ballot_type = 'yes_no' and b.is_abstain then null
             when b.ballot_type = 'yes_no' then
               case when coalesce(tt.total_yesno, 0) > 0
                    then round(b.score * 100.0 / tt.total_yesno, 6) else 0 end
             else
               case when coalesce(tt.total_all, 0) > 0
                    then round(b.score * 100.0 / tt.total_all, 6) else 0 end
           end as pct
      from base b left join totals tt on tt.category is not distinct from b.category
  )
  select option_id, label, label_en, image_url, number, subtitle, subtitle_en,
         group_name, category, sort_order, tiebreak, raw_votes, raw_points,
         score, pct, avg, group_headcount, group_voted,
         (rank() over (partition by category order by score desc))::int,
         (count(*) over (partition by category, score)) > 1,
         (row_number() over (partition by category
                             order by score desc, tiebreak, sort_order, label))::int
    from pcted
   order by 9 nulls first, 21;
$$;

-- ---------------------------------------------------------------------------
-- 4. Ballot validation
-- Returns {ok:true, selections:[...]} or {ok:false, code:'...'}.
-- ---------------------------------------------------------------------------
create or replace function public._normalize_ballot(p_topic uuid, p_selections jsonb, p_voter_group text)
returns jsonb language plpgsql stable set search_path = public, pg_temp as $$
declare
  t public.topics;
  x jsonb;
  o public.topic_options;
  v_oid uuid;
  v_cat text;
  v_val numeric;
  v_key text;
  v_out jsonb := '[]'::jsonb;
  v_seen uuid[] := '{}';
  v_counts jsonb := '{}'::jsonb;
  v_rank_points jsonb;
  v_max_rank int;
  v_max_choices int;
  v_max_stars int;
  v_cat_key text;
  v_need int;
  v_rank int;
  v_is_int boolean;
begin
  select * into t from public.topics where id = p_topic;
  if not found then return jsonb_build_object('ok', false, 'code', 'TOPIC_NOT_FOUND'); end if;
  if p_selections is null or jsonb_typeof(p_selections) <> 'array'
     or jsonb_array_length(p_selections) = 0 then
    return jsonb_build_object('ok', false, 'code', 'BAD_BALLOT');
  end if;

  v_rank_points := coalesce(t.ballot_config -> 'rank_points', '[3,2,1]'::jsonb);
  if jsonb_typeof(v_rank_points) <> 'array' or jsonb_array_length(v_rank_points) = 0 then
    v_rank_points := '[3,2,1]'::jsonb;
  end if;
  v_max_rank := jsonb_array_length(v_rank_points);
  v_max_choices := greatest(1, coalesce((t.ballot_config ->> 'max_choices')::int, 3));
  v_max_stars := greatest(1, coalesce((t.ballot_config ->> 'max_stars')::int, 5));

  for x in select value from jsonb_array_elements(p_selections) loop
    if jsonb_typeof(x) <> 'object' then
      return jsonb_build_object('ok', false, 'code', 'BAD_BALLOT');
    end if;
    begin
      v_oid := nullif(x ->> 'option_id', '')::uuid;
    exception when others then
      return jsonb_build_object('ok', false, 'code', 'BAD_OPTION');
    end;
    select * into o from public.topic_options where id = v_oid and topic_id = p_topic;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'BAD_OPTION');
    end if;
    if t.block_self_group and p_voter_group is not null
       and nullif(btrim(o.group_name), '') = p_voter_group then
      return jsonb_build_object('ok', false, 'code', 'SELF_VOTE_BLOCKED');
    end if;
    if v_oid = any(v_seen) then
      return jsonb_build_object('ok', false, 'code', 'BAD_BALLOT');
    end if;
    v_seen := array_append(v_seen, v_oid);
    v_cat := nullif(btrim(o.category), '');
    v_key := coalesce(v_cat, '__default__');
    v_rank := coalesce((v_counts ->> v_key)::int, 0) + 1;
    v_counts := jsonb_set(v_counts, array[v_key], to_jsonb(v_rank), true);

    if t.ballot_type in ('single', 'multi', 'yes_no') then
      v_val := 1;
    elsif t.ballot_type = 'ranked' then
      if v_rank > v_max_rank then
        return jsonb_build_object('ok', false, 'code', 'BAD_BALLOT');
      end if;
      v_val := (v_rank_points ->> (v_rank - 1))::numeric;
    else -- stars
      v_val := null;
      begin
        v_val := (x ->> 'value')::numeric;
      exception when others then
        return jsonb_build_object('ok', false, 'code', 'BAD_BALLOT');
      end;
      v_is_int := v_val = trunc(v_val);
      if v_val is null or not v_is_int or v_val < 1 or v_val > v_max_stars then
        return jsonb_build_object('ok', false, 'code', 'BAD_BALLOT');
      end if;
    end if;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'option_id', v_oid, 'category', v_cat, 'value', v_val));
  end loop;

  -- Every category is an independent poll: check the selection count per category.
  for v_cat_key in
    select distinct coalesce(nullif(btrim(category), ''), '__default__')
      from public.topic_options where topic_id = p_topic
  loop
    v_need := coalesce((v_counts ->> v_cat_key)::int, 0);
    if t.ballot_type in ('single', 'yes_no') then
      if v_need <> 1 then return jsonb_build_object('ok', false, 'code', 'BAD_BALLOT'); end if;
    elsif t.ballot_type = 'multi' then
      if v_need < 1 or v_need > v_max_choices then
        return jsonb_build_object('ok', false, 'code', 'BAD_BALLOT');
      end if;
    elsif t.ballot_type = 'ranked' then
      if v_need < 1 or v_need > v_max_rank then
        return jsonb_build_object('ok', false, 'code', 'BAD_BALLOT');
      end if;
    else -- stars: at least one rated option per category
      if v_need < 1 then return jsonb_build_object('ok', false, 'code', 'BAD_BALLOT'); end if;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'selections', v_out);
end $$;

-- ---------------------------------------------------------------------------
-- 5. Voter RPCs (anon)
-- ---------------------------------------------------------------------------
create or replace function public.get_open_topics()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', t.id, 'title', t.title, 'title_en', t.title_en,
             'description', t.description, 'description_en', t.description_en,
             'open_at', t.open_at, 'close_at', t.close_at,
             'ballot_type', t.ballot_type, 'ballot_config', t.ballot_config,
             'scoring_mode', t.scoring_mode, 'block_self_group', t.block_self_group,
             'voter_mode', t.voter_mode,
             'state', case when t.open_at is not null and now() < t.open_at then 'scheduled'
                           when t.close_at is not null and now() >= t.close_at then 'ended'
                           else 'open' end,
             'options', (select coalesce(jsonb_agg(jsonb_build_object(
                                  'id', o.id, 'label', o.label, 'label_en', o.label_en,
                                  'image_url', o.image_url, 'number', o.number,
                                  'subtitle', o.subtitle, 'subtitle_en', o.subtitle_en,
                                  'group_name', o.group_name, 'category', o.category,
                                  'department', o.group_name,
                                  'person_name', o.person_name, 'person_title', o.person_title)
                                  order by o.sort_order, o.label), '[]'::jsonb)
                           from public.topic_options o where o.topic_id = t.id))
           order by t.opened_at nulls last, t.title)
      from public.topics t
     where t.status = 'open'), '[]'::jsonb);
end $$;

-- Name list: ONLY for roster topics while accepting votes.
create or replace function public.list_voters(p_topic uuid)
returns table (id uuid, first_name text, last_name text, department text, voted boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t public.topics;
begin
  select * into t from public.topics where topics.id = p_topic;
  if not found or not public._topic_accepting(t) or t.voter_mode <> 'roster' then
    return;
  end if;
  return query
    select e.id, e.first_name, e.last_name, e.department,
           exists (select 1 from public.voters_registry r
                    where r.topic_id = p_topic and r.emp_code = e.emp_code)
      from public.employees e
     where e.active
     order by e.first_name, e.last_name;
end $$;

create or replace function public.voter_names(p_topic uuid)
returns table (id uuid, first_name text, last_name text, department text, voted boolean)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if not public._hit('names:' || public._client_ip(), 1500, 60) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;
  return query select * from public.list_voters(p_topic);
end $$;

-- Atomic, idempotent ballot submission: ONE row in ballots per ballot.
create or replace function public.submit_ballot(
  p_topic uuid, p_employee uuid, p_selections jsonb, p_request uuid)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  t        public.topics;
  e        public.employees;
  v_ballot uuid := gen_random_uuid();
  v_prev   uuid;
  v_norm   jsonb;
  v_group  text;
  v_empkey text;
begin
  if p_topic is null or p_selections is null or p_request is null then
    return jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
  end if;
  if not public._hit('submit:' || public._client_ip(), 600, 60)
     or (p_employee is not null and not public._hit('emp:' || p_employee::text, 10, 60)) then
    return jsonb_build_object('ok', false, 'code', 'RATE_LIMITED');
  end if;

  select * into t from public.topics where id = p_topic for share;
  if not found then return jsonb_build_object('ok', false, 'code', 'TOPIC_NOT_FOUND'); end if;
  if t.status <> 'open' then return jsonb_build_object('ok', false, 'code', 'TOPIC_CLOSED'); end if;
  if t.open_at is not null and now() < t.open_at then
    return jsonb_build_object('ok', false, 'code', 'NOT_STARTED');
  end if;
  if t.close_at is not null and now() >= t.close_at then
    return jsonb_build_object('ok', false, 'code', 'TIME_ENDED');
  end if;

  if t.voter_mode = 'roster' then
    if p_employee is null then return jsonb_build_object('ok', false, 'code', 'BAD_REQUEST'); end if;
    select * into e from public.employees where id = p_employee and active;
    if not found then return jsonb_build_object('ok', false, 'code', 'UNKNOWN_VOTER'); end if;
    v_group := e.department;
    v_empkey := e.emp_code;
  else
    v_group := null;
    v_empkey := 'open:' || p_request::text;
  end if;

  v_norm := public._normalize_ballot(p_topic, p_selections, v_group);
  if not coalesce((v_norm ->> 'ok')::boolean, false) then
    return v_norm;
  end if;

  insert into public.voters_registry (topic_id, emp_code, request_id, ballot_id)
  values (p_topic, v_empkey, p_request, case when t.allow_undo then v_ballot end)
  on conflict (topic_id, emp_code) do nothing;

  if not found then
    select r.request_id into v_prev from public.voters_registry r
     where r.topic_id = p_topic and r.emp_code = v_empkey;
    if v_prev = p_request then
      return jsonb_build_object('ok', true, 'duplicate', true);
    end if;
    return jsonb_build_object('ok', false, 'code', 'ALREADY_VOTED');
  end if;

  insert into public.ballots (id, topic_id, voter_group, selections)
  values (v_ballot, p_topic, v_group, v_norm -> 'selections');

  insert into public.topic_counters (topic_id, votes, updated_at) values (p_topic, 1, now())
  on conflict (topic_id) do update set votes = public.topic_counters.votes + 1, updated_at = now();

  return jsonb_build_object('ok', true);
end $$;

-- Backwards-compatible single-choice wrapper for old links/scripts.
create or replace function public.submit_vote(p_topic uuid, p_employee uuid, p_option uuid, p_request uuid)
returns jsonb language sql volatile security definer set search_path = public, pg_temp as $$
  select public.submit_ballot(p_topic, p_employee,
     jsonb_build_array(jsonb_build_object('option_id', p_option, 'value', 1)), p_request);
$$;

-- ---------------------------------------------------------------------------
-- 6. Admin RPCs
-- ---------------------------------------------------------------------------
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

create or replace function public.admin_duplicate_topic(p_topic uuid)
returns uuid language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_new uuid;
begin
  perform public._require_admin();
  insert into public.topics (title, title_en, description, description_en, weighting_enabled,
                             self_vote_weight, min_turnout_pct, min_dept_voters,
                             exclude_low_turnout, allow_undo, ballot_type, ballot_config,
                             scoring_mode, block_self_group, voter_mode, preset)
  select title || ' (copy)', title_en, description, description_en, weighting_enabled,
         self_vote_weight, min_turnout_pct, min_dept_voters, exclude_low_turnout, allow_undo,
         ballot_type, ballot_config, scoring_mode, block_self_group, voter_mode, preset
    from public.topics where id = p_topic
  returning id into v_new;
  if v_new is null then raise exception 'TOPIC_NOT_FOUND' using errcode = 'P0001'; end if;
  insert into public.topic_options (topic_id, label, label_en, department, image_url, number,
                                    subtitle, subtitle_en, group_name, category, sort_order,
                                    person_name, person_title)
  select v_new, label, label_en, department, image_url, number, subtitle, subtitle_en,
         group_name, category, sort_order, person_name, person_title
    from public.topic_options where topic_id = p_topic;
  perform public._audit('duplicate_topic', v_new, jsonb_build_object('from', p_topic));
  return v_new;
end $$;

-- Live numbers for admin / display. Aggregates only, no identities.
create function public.admin_live_stats(p_topic uuid)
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

-- ---------------------------------------------------------------------------
-- 7. Grants (new functions default to PUBLIC execute, so lock them down)
-- ---------------------------------------------------------------------------
revoke all on function public._normalize_ballot(uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.dept_turnout(uuid) from public, anon, authenticated;
revoke all on function public.score_topic(uuid) from public, anon, authenticated;
revoke all on function public.admin_live_stats(uuid) from public, anon, authenticated;

revoke all on function public.get_open_topics() from public, anon, authenticated;
revoke all on function public.voter_names(uuid) from public, anon, authenticated;
revoke all on function public.submit_ballot(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.submit_vote(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_save_topic(jsonb) from public, anon, authenticated;
revoke all on function public.admin_duplicate_topic(uuid) from public, anon, authenticated;

grant execute on function public.get_open_topics() to anon, authenticated;
grant execute on function public.voter_names(uuid) to anon, authenticated;
grant execute on function public.submit_ballot(uuid, uuid, jsonb, uuid) to anon, authenticated;
grant execute on function public.submit_vote(uuid, uuid, uuid, uuid) to anon, authenticated;
grant execute on function public.admin_live_stats(uuid) to authenticated;
grant execute on function public.admin_save_topic(jsonb) to authenticated;
grant execute on function public.admin_duplicate_topic(uuid) to authenticated;
