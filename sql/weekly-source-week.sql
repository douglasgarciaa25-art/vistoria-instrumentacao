-- Additive source-week protocol. Run only after review and before new application deployment.
begin;
set local lock_timeout='3s';
alter table public.vistoria_weekly_direct_binding add column if not exists source_verified boolean not null default false;
alter table public.vistoria_weekly_direct_binding drop constraint if exists vistoria_weekly_direct_binding_unit_check;
alter table public.vistoria_weekly_direct_binding add constraint vistoria_weekly_direct_binding_unit_check check(unit ~ '^[A-Z0-9][A-Z0-9 _-]{0,39}$');
alter table public.vistoria_weekly_manager_archive drop constraint if exists vistoria_weekly_manager_archive_unit_check;
alter table public.vistoria_weekly_manager_archive add constraint vistoria_weekly_manager_archive_unit_check check(unit ~ '^[A-Z0-9][A-Z0-9 _-]{0,39}$');

-- Match JSON.stringify's compact array encoding (without removing spaces within text).
create or replace function public.vistoria_source_week_signature(g jsonb)
returns text language sql immutable strict security invoker set search_path='' as $$
select '[['||coalesce((select string_agg(v::text,',' order by n) from jsonb_array_elements(g->'techs') with ordinality t(v,n)),'')||'],['||
coalesce((select string_agg('['||coalesce(i->'os','null'::jsonb)::text||','||coalesce(i->'description','null'::jsonb)::text||','||coalesce(i->'day','null'::jsonb)::text||','||coalesce(i->'tag','null'::jsonb)::text||','||coalesce(i->'planned_minutes','null'::jsonb)::text||']',',' order by n) from jsonb_array_elements(g->'items') with ordinality a(i,n)),'')||']]';
$$;
revoke all on function public.vistoria_source_week_signature(jsonb) from public,anon,authenticated;
grant execute on function public.vistoria_source_week_signature(jsonb) to service_role;

-- Reject silent calendar-only advances even from older deployed clients.
-- An observed source-reset rollover is the only path to a new week.
create or replace function public.vistoria_guard_week_binding()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if new.week<old.week then raise exception 'Semana anterior preservada'; end if;
  if new.week>old.week and (not new.source_verified or new.confirmed_by is distinct from 'source:weekly-reset') then
   raise exception 'Aguardando confirmação da semana na planilha';
  end if;
  if old.source_verified and not new.source_verified then new.source_verified:=true; end if;
 elsif not new.source_verified or new.confirmed_by is distinct from 'source:weekly-reset' then
  -- PostgreSQL invokes BEFORE INSERT before ON CONFLICT UPDATE. Permit only
  -- existing same-week upserts; the UPDATE trigger still forbids rollover.
  if not exists(select 1 from public.vistoria_weekly_direct_binding b where b.unit=new.unit and b.week=new.week) then
   raise exception 'Aguardando confirmação inicial da semana na planilha';
  end if;
 end if;
 return new;
end;
$$;
revoke all on function public.vistoria_guard_week_binding() from public,anon,authenticated;
grant execute on function public.vistoria_guard_week_binding() to service_role;
drop trigger if exists vistoria_guard_week_binding on public.vistoria_weekly_direct_binding;
create trigger vistoria_guard_week_binding before insert or update on public.vistoria_weekly_direct_binding for each row execute function public.vistoria_guard_week_binding();

create or replace function public.vistoria_confirm_source_period()
returns trigger language plpgsql security invoker set search_path='' as $$
declare g jsonb; previous jsonb; other jsonb; previous_other jsonb; b record;
 w date:=date_trunc('week',now() at time zone 'America/Sao_Paulo')::date;
 sig text; u text; has_binding boolean; archived jsonb; prior_plan jsonb; old_count integer; changed_count integer;
begin
 if new.original_payload->>'source_id' is distinct from '1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk'
 or jsonb_typeof(new.original_payload->'groups') is distinct from 'array'
 or old.original_payload->>'source_id' is distinct from new.original_payload->>'source_id'
 or jsonb_typeof(old.original_payload->'groups') is distinct from 'array'
 or new.original_updated_at is null or old.original_updated_at is null
 or new.original_updated_at-old.original_updated_at<interval '30 seconds'
 or new.original_updated_at<now()-interval '5 minutes'
 or new.original_updated_at>now()+interval '30 seconds'
 then return new; end if;
 if not exists(select 1 from public.vistoria_weekly_fast_control c where c.id=1 and c.mode='active' and c.lease is not null and c.lease_until>now()) then return new; end if;
 for g in select value from jsonb_array_elements(new.original_payload->'groups') where value->>'planned'='true' loop
  u:=g->>'unit';
  if u is null or u !~ '^[A-Z0-9][A-Z0-9 _-]{0,39}$' then continue; end if;
  if (select count(*) from jsonb_array_elements(new.original_payload->'groups') x where x->>'unit'=u)<>2
  or (select count(*) from jsonb_array_elements(old.original_payload->'groups') x where x->>'unit'=u)<>2 then continue; end if;
  select x into previous from jsonb_array_elements(old.original_payload->'groups') x where x->>'unit'=u and x->>'planned'='true';
  select x into other from jsonb_array_elements(new.original_payload->'groups') x where x->>'unit'=u and x->>'planned'='false';
  select x into previous_other from jsonb_array_elements(old.original_payload->'groups') x where x->>'unit'=u and x->>'planned'='false';
  if previous is null or other is null or previous_other is null
  or jsonb_typeof(g->'items') is distinct from 'array' or jsonb_typeof(other->'items') is distinct from 'array'
  or jsonb_typeof(g->'techs') is distinct from 'array'
  or jsonb_typeof(g->'manager'->'metrics') is distinct from 'array' then continue; end if;
  if jsonb_array_length(g->'items')=0 or jsonb_array_length(g->'manager'->'metrics')<>10 then continue; end if;
  if (g #- '{manager,captured_at}') is distinct from (previous #- '{manager,captured_at}') or other is distinct from previous_other then continue; end if;
  sig:=public.vistoria_source_week_signature(g);
  select * into b from public.vistoria_weekly_direct_binding where unit=u for update;
  has_binding:=found;
  -- Never infer a week for an area with no proven baseline, or skip missing weeks.
  if not has_binding or b.week<>w-7 then continue; end if;
  select a.groups into archived from public.vistoria_weekly_manager_archive a where a.unit=u and a.week=b.week;
  if archived is null then continue; end if;
  select x into prior_plan from jsonb_array_elements(archived) x where x->>'planned'='true';
  if prior_plan is null or jsonb_typeof(prior_plan->'items') is distinct from 'array' then continue; end if;
  -- The corrective tab must be emptied and every planned slot must be zero.
  if jsonb_array_length(other->'items')<>0 then continue; end if;
  if exists(select 1 from jsonb_array_elements(g->'items') i where
   nullif(trim(i->>'os'),'') is null or nullif(trim(i->>'tag'),'') is null or nullif(trim(i->>'description'),'') is null
   or coalesce(i->>'day','') not in ('SEGUNDA','TERÇA','QUARTA','QUINTA','SEXTA','SÁBADO','DOMINGO')
   or jsonb_typeof(i->'planned_minutes') is distinct from 'number' or (i->>'planned_minutes')::numeric<0
   or upper(trim(coalesce(i->>'executed',''))) not in ('','NÃO','NAO')
   or jsonb_typeof(i->'total_minutes') is distinct from 'number' or (i->>'total_minutes')::numeric<>0
   or jsonb_typeof(i->'technicians') is distinct from 'array'
   or exists(select 1 from jsonb_array_elements(i->'technicians') t where
    coalesce(trim(t->>'start'),'') not in ('','0:00','00:00','0:00:00','00:00:00')
    or coalesce(trim(t->>'end'),'') not in ('','0:00','00:00','0:00:00','00:00:00')
    or (t->>'minutes') is not null and (t->>'minutes')::numeric<>0)
  ) then continue; end if;
  -- Compare OS identity, not ordering, assigned team, weekday or HH.
  select count(distinct i->>'os') into old_count from jsonb_array_elements(prior_plan->'items') i;
  select count(distinct i->>'os') into changed_count from jsonb_array_elements(g->'items') i
    where not exists(select 1 from jsonb_array_elements(prior_plan->'items') o where o->>'os'=i->>'os');
  if old_count=0 or changed_count<greatest(1,ceil(old_count/2.0)) or changed_count<ceil(jsonb_array_length(g->'items')/2.0) then continue; end if;
  -- A genuine reset must also clear evidence of work recorded in the old plan.
  if not exists(select 1 from jsonb_array_elements(prior_plan->'items') i
   where coalesce((i->>'total_minutes')::numeric,0)>0 or upper(coalesce(i->>'executed',''))='SIM') then continue; end if;
  if exists(select 1 from public.vistoria_weekly_direct_jobs j where j.unit=u and (j.state='pending' or (j.state='conflict' and j.week=coalesce(b.week,w))))
  or exists(select 1 from public.vistoria_weekly_roster_jobs j where j.unit=u and j.state='pending') then continue; end if;
  insert into public.vistoria_weekly_direct_binding(unit,week,signature,confirmed_by,confirmed_at,source_verified)
  values(u,w,sig,'source:weekly-reset',now(),true)
  on conflict(unit) do update set week=excluded.week,signature=excluded.signature,confirmed_by=excluded.confirmed_by,confirmed_at=excluded.confirmed_at,source_verified=true
  where public.vistoria_weekly_direct_binding.week<=excluded.week;
  -- Archive each confirmed area, including future read-only areas.
  insert into public.vistoria_weekly_manager_archive(week,unit,captured_at,groups)
  values(w,u,new.original_updated_at,jsonb_build_array(g,other))
  on conflict(week,unit) do nothing;
 end loop;
 return new;
exception when others then
 raise warning 'Transição semanal preservada: %',SQLSTATE;
 return new;
end;
$$;
revoke all on function public.vistoria_confirm_source_period() from public,anon,authenticated;
grant execute on function public.vistoria_confirm_source_period() to service_role;
drop trigger if exists vistoria_confirm_source_period on public.vistoria_weekly_sheet_reference;
create trigger vistoria_confirm_source_period after update of original_payload,original_updated_at on public.vistoria_weekly_sheet_reference for each row execute function public.vistoria_confirm_source_period();
commit;
