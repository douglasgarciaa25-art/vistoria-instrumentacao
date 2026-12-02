-- Serialize pending entries by destination technician. Keep submitting actor for audit.
create or replace function public.vistoria_weekly_direct_guard_queue() returns trigger language plpgsql set search_path to '' as $$
declare d integer; s integer; e integer;
begin
 if new.state<>'pending' then return new; end if;
 d:=public.vistoria_weekly_direct_day_index(new.target->>'day');
 if d is null then raise exception 'Dia inválido'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.technician||':'||new.unit||':'||new.week::text,0));
 if not exists(select 1 from public.vistoria_weekly_direct_binding b where b.unit=new.unit and b.week=new.week and b.signature=new.signature) then raise exception 'Programação alterada';end if;
 if exists(select 1 from public.vistoria_weekly_direct_jobs j where j.technician=new.technician and j.unit=new.unit and j.week=new.week and j.planned=new.planned and j.state='pending' and btrim(j.target->>'os')=btrim(new.target->>'os') and btrim(j.target->>'description')=btrim(new.target->>'description') and btrim(j.target->>'tag')=btrim(new.target->>'tag') and public.vistoria_weekly_direct_day_index(j.target->>'day')=d) then raise exception 'Apontamento pendente nesta OS';end if;
 if new.target->>'reset'='true' then return new;end if;
 s:=d*1440+new.start_min;e:=d*1440+new.end_min;
 if exists(select 1 from public.vistoria_weekly_direct_jobs j where j.technician=new.technician and j.unit=new.unit and j.week=new.week and j.state='pending' and coalesce(j.target->>'reset','false')<>'true' and public.vistoria_weekly_direct_day_index(j.target->>'day')*1440+j.start_min<e and s<public.vistoria_weekly_direct_day_index(j.target->>'day')*1440+j.end_min) then raise exception 'Horários pendentes sobrepostos';end if;
 if (select coalesce(sum(j.end_min-j.start_min),0) from public.vistoria_weekly_direct_jobs j where j.technician=new.technician and j.unit=new.unit and j.week=new.week and j.state='pending' and coalesce(j.target->>'reset','false')<>'true' and public.vistoria_weekly_direct_day_index(j.target->>'day')=d)+new.end_min-new.start_min>720 then raise exception 'Limite de 12 HH pendentes';end if;
 return new;
end $$;
create unique index if not exists vistoria_weekly_direct_pending_technician_slot on public.vistoria_weekly_direct_jobs(unit,week,planned,technician,btrim(target->>'os'),btrim(target->>'description'),btrim(target->>'tag'),translate(lower(btrim(target->>'day')),'áàâãéêíóôõúç','aaaaeeiooouc')) where state='pending';
drop index if exists public.vistoria_weekly_direct_pending_slot;
