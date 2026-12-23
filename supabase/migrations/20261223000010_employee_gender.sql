-- KCS Vote — employee gender ('M' / 'F'), derived from the Thai title (นาย / นางสาว / นาง)
-- at import time. Used to build male/female contest options. Nullable: rows without a
-- recognised title simply stay out of gender contests.

alter table public.employees add column if not exists gender text;
alter table public.employees drop constraint if exists employees_gender_check;
alter table public.employees add constraint employees_gender_check
  check (gender is null or gender in ('M', 'F'));

drop function if exists public.admin_list_employees();
create function public.admin_list_employees()
returns table (emp_code text, first_name text, last_name text, department text, gender text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public._require_admin();
  return query select e.emp_code, e.first_name, e.last_name, e.department, e.gender
                 from public.employees e where e.active
                order by e.department, e.first_name, e.last_name;
end $$;
revoke all on function public.admin_list_employees() from public, anon, authenticated;
grant execute on function public.admin_list_employees() to authenticated;

-- p_rows: [{emp_code, first_name, last_name, department, gender?}], p_mode: 'replace' | 'merge'
-- A missing/blank gender keeps the stored value, so old-style imports never erase it.
create or replace function public.admin_import_employees(p_rows jsonb, p_mode text)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_total int; v_dupes text; v_blank int; v_badg int; v_deleted int := 0; v_before int;
begin
  perform public._require_admin();
  if p_mode not in ('replace', 'merge') then
    raise exception 'BAD_MODE' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'NO_ROWS' using errcode = 'P0001';
  end if;

  create temporary table _imp on commit drop as
    select btrim(r ->> 'emp_code')   as emp_code,
           btrim(r ->> 'first_name') as first_name,
           coalesce(btrim(r ->> 'last_name'), '') as last_name,
           btrim(r ->> 'department') as department,
           nullif(btrim(r ->> 'gender'), '') as gender
      from jsonb_array_elements(p_rows) r;

  select count(*) into v_blank from _imp
   where coalesce(emp_code, '') = '' or coalesce(first_name, '') = '' or coalesce(department, '') = '';
  if v_blank > 0 then
    raise exception 'BLANK_FIELDS:%', v_blank using errcode = 'P0001';
  end if;
  select count(*) into v_badg from _imp where gender is not null and gender not in ('M', 'F');
  if v_badg > 0 then
    raise exception 'BAD_GENDER:%', v_badg using errcode = 'P0001';
  end if;
  select string_agg(emp_code, ', ') into v_dupes
    from (select emp_code from _imp group by 1 having count(*) > 1 limit 20) d;
  if v_dupes is not null then
    raise exception 'DUPLICATE_CODES:%', v_dupes using errcode = 'P0001';
  end if;

  select count(*) into v_before from public.employees;
  if p_mode = 'replace' then
    delete from public.employees e where not exists (select 1 from _imp i where i.emp_code = e.emp_code);
    get diagnostics v_deleted = row_count;
  end if;

  insert into public.employees (emp_code, first_name, last_name, department, gender, active, updated_at)
  select emp_code, first_name, last_name, department, gender, true, now() from _imp
  on conflict (emp_code) do update
     set first_name = excluded.first_name, last_name = excluded.last_name,
         department = excluded.department,
         gender = coalesce(excluded.gender, public.employees.gender),
         active = true, updated_at = now();

  select count(*) into v_total from public.employees;
  perform public._audit('import_employees', null,
    jsonb_build_object('mode', p_mode, 'rows', jsonb_array_length(p_rows),
                       'deleted', v_deleted, 'total', v_total));
  return jsonb_build_object('rows', jsonb_array_length(p_rows), 'deleted', v_deleted,
                            'before', v_before, 'total', v_total);
end $$;
