-- Fixes a fairness gap in group-weighted ranking: an option picked by very
-- few voters could still outrank one picked by many, because a single voter
-- from a tiny department can carry close to full department weight while a
-- large department's voters each carry only a small fraction. The displayed
-- score/pct/avg are unchanged (still the documented formula); only the
-- rank/tie/position ordering is adjusted, automatically, by how many raw
-- voters actually chose each option relative to the category's average.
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
           t.ballot_type, t.scoring_mode, hg.yes as has_groups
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
  -- how many raw votes an option "should" have gotten, on average, within its
  -- category -- used only to discount the rank of options far below that bar.
  catagg as (
    select category, sum(raw_votes) as cat_raw_total, count(*)::numeric as n_opts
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
           end as pct,
           case when b.scoring_mode = 'group_weighted' and b.has_groups
                     and coalesce(ca.cat_raw_total, 0) > 0
                then b.score * (b.raw_votes::numeric
                     / (b.raw_votes + ca.cat_raw_total / greatest(ca.n_opts, 1)))
                else b.score end as rank_key
      from base b
      left join totals tt on tt.category is not distinct from b.category
      left join catagg ca on ca.category is not distinct from b.category
  )
  select option_id, label, label_en, image_url, number, subtitle, subtitle_en,
         group_name, category, sort_order, tiebreak, raw_votes, raw_points,
         score, pct, avg, group_headcount, group_voted,
         (rank() over (partition by category order by rank_key desc))::int,
         (count(*) over (partition by category, rank_key)) > 1,
         (row_number() over (partition by category
                             order by rank_key desc, tiebreak, sort_order, label))::int
    from pcted
   order by 9 nulls first, 21;
$$;
