-- KCS Vote — admin can see who voted for what.
--
-- Only possible for roster topics with allow_undo = true: that setting is what keeps the
-- name<->ballot link (voters_registry.ballot_id). With allow_undo = false the link is never
-- stored and the ballot stays secret. The voter page is told (`traceable`) so it can say so.

-- DEPLOY ORDER: publish the voter page first, then run this file. An old voter page does not
-- know `traceable` and would still promise a secret ballot.

-- Topics already opened promised voters a secret ballot, so they stay untraceable for good.
-- Drafts nobody has voted in, and every topic created from now on, are traceable.
alter table public.topics add column if not exists trace_votes boolean not null default false;
alter table public.topics alter column trace_votes set default true;
update public.topics t set trace_votes = true
 where t.status = 'draft'
   and not exists (select 1 from public.voters_registry r where r.topic_id = t.id);

-- A secret topic cannot become traceable while voters are using it.
create or replace function public._lock_trace_votes()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if ((new.allow_undo and not old.allow_undo) or (new.trace_votes and not old.trace_votes))
     and (old.status = 'open' or exists (select 1 from public.voters_registry r where r.topic_id = old.id)) then
    raise exception 'TRACE_LOCKED' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public._lock_trace_votes() from public, anon, authenticated;
drop trigger if exists topics_lock_trace_votes on public.topics;
create trigger topics_lock_trace_votes before update on public.topics
  for each row execute function public._lock_trace_votes();

create or replace function public.admin_vote_details(p_topic uuid)
returns table (first_name text, last_name text, department text, voted_at timestamptz, choices jsonb)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare t public.topics;
begin
  perform public._require_admin();
  select * into t from public.topics where id = p_topic;
  if not found then raise exception 'TOPIC_NOT_FOUND' using errcode = 'P0001'; end if;
  if t.voter_mode <> 'roster' or not t.allow_undo or not t.trace_votes then
    raise exception 'NOT_TRACEABLE' using errcode = 'P0001';
  end if;
  perform public._audit('view_vote_details', p_topic, '{}'::jsonb);
  return query
    select coalesce(e.first_name, r.emp_code), coalesce(e.last_name, ''), coalesce(e.department, '-'), r.voted_at,
           coalesce((
             select jsonb_agg(jsonb_build_object(
                      'category', nullif(btrim(o.category), ''), 'label', o.label, 'number', o.number,
                      'group_name', o.group_name, 'value', (s ->> 'value')::numeric)
                    order by o.sort_order)
               from jsonb_array_elements(b.selections) s
               join public.topic_options o on o.id = (s ->> 'option_id')::uuid
              where o.topic_id = p_topic), '[]'::jsonb)
      from public.voters_registry r
      left join public.employees e on e.emp_code = r.emp_code -- may have left the staff list since
      join public.ballots b on b.id = r.ballot_id
     where r.topic_id = p_topic
     order by e.department, e.first_name, e.last_name;
end $$;
revoke all on function public.admin_vote_details(uuid) from public, anon, authenticated;
grant execute on function public.admin_vote_details(uuid) to authenticated;

-- Voter page: also tell whether the admin can trace ballots to names.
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
             'traceable', (t.voter_mode = 'roster' and t.allow_undo and t.trace_votes),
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
