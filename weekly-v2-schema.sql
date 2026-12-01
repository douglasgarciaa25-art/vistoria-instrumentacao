-- Módulo isolado de apontamento; aplicar somente após validação.
create table public.vistoria_weekly_plans (
 id uuid primary key default gen_random_uuid(),
 week date not null check (extract(isodow from week)=1),
 os text not null check (char_length(os) between 1 and 40),
 description text not null check (char_length(description) between 1 and 500),
 tag text not null default '',
 area text not null,
 scheduled date check (scheduled is null or (scheduled>=week and scheduled<week+7)),
 planned_minutes integer not null check (planned_minutes between 0 and 600000),
 operation_key text not null,
 created_by text not null, created_at timestamptz not null default now(),
 unique(week,operation_key)
);
create table public.vistoria_weekly_logs (
 id uuid primary key,
 week date not null check(extract(isodow from week)=1),
 plan_id uuid references public.vistoria_weekly_plans(id) on delete restrict,
 os text not null, description text not null, tag text not null default '', area text not null,
 date date not null check(date>=week and date<week+7),
 actor_subject text not null,
 technician text not null, shift text not null check (shift in ('A','B','C','D','ADM')),
 specialty text not null check(specialty in ('Eletricista','Instrumentista','Outro')),
 start_min integer not null check(start_min between 0 and 1439),
 end_min integer not null check(end_min>start_min and end_min<=start_min+720),
 pause_minutes integer not null check(pause_minutes>=0 and pause_minutes<end_min-start_min),
 minutes integer generated always as (end_min-start_min-pause_minutes) stored,
 status text not null check(status in ('Concluída','Em andamento','Pendente')),
 notes text not null default '', impact text not null default 'Não informado',
 report_id text, created_at timestamptz not null default now()
);
create index vistoria_weekly_logs_week on public.vistoria_weekly_logs(week);
create index vistoria_weekly_logs_actor_date on public.vistoria_weekly_logs(actor_subject,date);
alter table public.vistoria_weekly_plans enable row level security;
alter table public.vistoria_weekly_logs enable row level security;
revoke all on public.vistoria_weekly_plans,public.vistoria_weekly_logs from anon,authenticated,public;
grant select,insert,update on public.vistoria_weekly_plans to service_role;
grant select,insert on public.vistoria_weekly_logs to service_role;
-- Serializa a validação por profissional e impede sobreposição inclusive na virada de dia.
create function public.vistoria_weekly_insert_log(p jsonb) returns public.vistoria_weekly_logs
language plpgsql security invoker set search_path='' as $$
declare r public.vistoria_weekly_logs; existing public.vistoria_weekly_logs; d date; a integer; b integer;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p->>'actor_subject',0));
 select * into existing from public.vistoria_weekly_logs where id=(p->>'id')::uuid;
 if found then
   if existing.actor_subject<>p->>'actor_subject' or existing.week<>(p->>'week')::date or existing.date<>(p->>'date')::date or existing.start_min<>(p->>'start_min')::integer or existing.end_min<>(p->>'end_min')::integer or existing.pause_minutes<>(p->>'pause_minutes')::integer or existing.plan_id is distinct from nullif(p->>'plan_id','')::uuid or existing.os<>p->>'os' or existing.description<>p->>'description' or existing.status<>p->>'status' or existing.notes<>p->>'notes' or existing.area<>p->>'area' or existing.tag<>p->>'tag' or existing.shift<>p->>'shift' or existing.specialty<>p->>'specialty' or existing.impact<>p->>'impact' or existing.report_id is distinct from nullif(p->>'report_id','') then raise exception 'ID já utilizado em outro lançamento'; end if;
   return existing;
 end if;
 d:=(p->>'date')::date; a:=(p->>'start_min')::integer; b:=(p->>'end_min')::integer;
 if exists(select 1 from public.vistoria_weekly_logs l where l.actor_subject=p->>'actor_subject'
 and l.date+make_interval(mins=>l.start_min)<d+make_interval(mins=>b)
 and d+make_interval(mins=>a)<l.date+make_interval(mins=>l.end_min)) then raise exception 'Horários sobrepostos'; end if;
 if (select coalesce(sum(end_min-start_min-pause_minutes),0) from public.vistoria_weekly_logs where actor_subject=p->>'actor_subject' and date=d)+b-a-(p->>'pause_minutes')::integer>720 then raise exception 'Limite diário de 12h excedido'; end if;
 insert into public.vistoria_weekly_logs(id,week,plan_id,os,description,tag,area,date,actor_subject,technician,shift,specialty,start_min,end_min,pause_minutes,status,notes,impact,report_id)
 values ((p->>'id')::uuid,(p->>'week')::date,nullif(p->>'plan_id','')::uuid,p->>'os',p->>'description',p->>'tag',p->>'area',d,p->>'actor_subject',p->>'technician',p->>'shift',p->>'specialty',a,b,(p->>'pause_minutes')::integer,p->>'status',p->>'notes',p->>'impact',nullif(p->>'report_id','')) returning * into r;
 return r;
end $$;
revoke all on function public.vistoria_weekly_insert_log(jsonb) from public,anon,authenticated;
grant execute on function public.vistoria_weekly_insert_log(jsonb) to service_role;
