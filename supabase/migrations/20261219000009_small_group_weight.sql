-- Replaces the 0008 "rank confidence" key with a fix in the weight itself.
--
-- 0008 ordered results by a hidden key while score / % stayed the plain
-- formula, so a winner could show a LOWER score than 2nd place on screen; it
-- also let ballots from excluded low-turnout groups move the order, and could
-- overturn a clearly higher weighted score just because the other option had
-- more raw voters.
--
-- Root cause: a tiny group (e.g. 1 person) carried a full group's voice, so
-- one person could out-score many. Now a voter never weighs more than a voter
-- in a median-size group:
--   w = 1 / max(voted_in_group, ceil(0.5 * group_size), ceil(0.5 * median_group_size), 1)
-- Score, %, rank and tie all come from this one number again.
-- Safe to run more than once; changes no tables and no data.
create or replace function public.score_topic(p_topic uuid)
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
  med as (
    select coalesce(percentile_cont(0.5) within group (order by hc), 0)::numeric as m from heads
  ),
  gvotes as (
    select b.voter_group as g, count(*)::int as n
      from public.ballots b
     where b.topic_id = p_topic and b.voter_group is not null
     group by 1
  ),
  gstats as (
    select g.g, coalesce(h.hc, 0) as hc, coalesce(v.n, 0) as n,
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
    select o.id as oid,
           coalesce((s.e ->> 'value')::numeric, 1) as val,
           coalesce(gs.excluded, false) as excluded,
           case when t.scoring_mode = 'group_weighted' and hg.yes and b.voter_group is not null
                then 1.0 / greatest(coalesce(gs.n, 0), ceil(0.5 * coalesce(gs.hc, 0)), ceil(0.5 * med.m), 1)
                else 1 end as w,
           case when t.scoring_mode = 'group_weighted' and hg.yes and b.voter_group is not null
                     and nullif(btrim(o.group_name), '') is not null
                     and btrim(o.group_name) = b.voter_group
                then 0.5 else 1 end as own_mult
      from public.ballots b
      cross join lateral jsonb_array_elements(coalesce(b.selections, '[]'::jsonb)) s(e)
      join opts o on o.id = nullif(s.e ->> 'option_id', '')::uuid
      cross join t cross join has_groups hg cross join med
      left join gstats gs on gs.g = b.voter_group
     where b.topic_id = p_topic
  ),
  rawagg as (
    select oid, count(*)::int as raw_votes, sum(val) as raw_points
      from selections group by oid
  ),
  agg as (
    select oid,
           sum(val * w * own_mult) as weighted_sum,
           sum(w * own_mult) as weight_denom
      from selections where not excluded group by oid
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

revoke all on function public.score_topic(uuid) from public, anon, authenticated;
