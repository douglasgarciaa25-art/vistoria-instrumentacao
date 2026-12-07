-- Additive migration: does not modify roster, hours or sheet sync.
begin;
create table if not exists public.vistoria_team_absences (
 id uuid primary key default gen_random_uuid(),
 subject text not null references public.vistoria_members(google_subject),
 kind text not null check (kind in ('vacation','day_off','leave','absence')),
 start_date date not null,
 end_date date not null check (end_date >= start_date and end_date-start_date<=366),
 created_by text not null references public.vistoria_members(google_subject),
 created_at timestamptz not null default now(),
 cancelled_on date,
 cancelled_by text references public.vistoria_members(google_subject),
 cancelled_at timestamptz,
 check ((cancelled_on is null and cancelled_by is null and cancelled_at is null) or (cancelled_on is not null and cancelled_by is not null and cancelled_at is not null))
);
create index if not exists vistoria_team_absences_subject_dates on public.vistoria_team_absences(subject,start_date,end_date);
alter table public.vistoria_team_absences enable row level security;
revoke all on public.vistoria_team_absences from public, anon, authenticated;
grant select,insert,update on public.vistoria_team_absences to service_role;
create or replace function public.vistoria_change_availability(p_actor text,p_subject text,p_operation text,p_kind text,p_start date,p_end date,p_id uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare actor_role text; today date := (now() at time zone 'America/Sao_Paulo')::date; changed integer;
begin
 select role into actor_role from public.vistoria_members where google_subject=p_actor and status='approved';
 if actor_role is null or p_subject is null or (actor_role<>'admin' and p_actor<>p_subject) then return 'forbidden'; end if;
 perform 1 from public.vistoria_members where google_subject=p_subject and status='approved' for update;
 if not found then return 'forbidden'; end if;
 if p_operation='add' then
  if p_kind is null or p_kind not in ('vacation','day_off','leave','absence') or p_start is null or p_end is null or p_end<p_start or p_end<today or p_end-p_start>366 or (actor_role<>'admin' and p_start<today) then return 'invalid'; end if;
  if exists(select 1 from public.vistoria_team_absences where subject=p_subject and start_date<=p_end and end_date>=p_start and (cancelled_on is null or cancelled_on>greatest(p_start,start_date))) then return 'overlap'; end if;
  insert into public.vistoria_team_absences(subject,kind,start_date,end_date,created_by) values(p_subject,p_kind,p_start,p_end,p_actor);
  return 'ok';
 elsif p_operation='cancel' then
  update public.vistoria_team_absences set cancelled_on=today,cancelled_by=p_actor,cancelled_at=now() where id=p_id and subject=p_subject and cancelled_on is null and end_date>=today;
  get diagnostics changed=row_count;
  return case when changed=1 then 'ok' else 'missing' end;
 end if;
 return 'invalid';
end;
$$;
revoke all on function public.vistoria_change_availability(text,text,text,text,date,date,uuid) from public,anon,authenticated;
grant execute on function public.vistoria_change_availability(text,text,text,text,date,date,uuid) to service_role;
commit;
