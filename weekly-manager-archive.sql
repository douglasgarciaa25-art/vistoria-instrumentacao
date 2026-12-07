-- Arquivo gerencial independente da programação reutilizada. Sem alteração de dados de origem.
begin;
set local lock_timeout='2s';
set local statement_timeout='15s';
create table if not exists public.vistoria_weekly_manager_archive (
 week date not null check (extract(isodow from week)=1),
 unit text not null check (unit in ('BV','DW')),
 captured_at timestamptz not null,
 groups jsonb not null check (jsonb_typeof(groups)='array'),
 primary key (week,unit)
);
alter table public.vistoria_weekly_manager_archive enable row level security;
revoke all on public.vistoria_weekly_manager_archive from public,anon,authenticated;
grant select,insert,update on public.vistoria_weekly_manager_archive to service_role;

create table if not exists public.vistoria_weekly_manager_drive_queue (
 week date primary key check (extract(isodow from week)=1),
 changed_at timestamptz not null default clock_timestamp(), pending boolean not null default true
);
create table if not exists public.vistoria_weekly_manager_drive_files (
 resource_key text primary key, file_id text not null unique, content_hash text
);
create table if not exists public.vistoria_weekly_manager_drive_lock (
 id integer primary key check(id=1), lease uuid, lease_until timestamptz
);
insert into public.vistoria_weekly_manager_drive_lock(id) values(1) on conflict do nothing;
alter table public.vistoria_weekly_manager_drive_queue enable row level security;
alter table public.vistoria_weekly_manager_drive_files enable row level security;
alter table public.vistoria_weekly_manager_drive_lock enable row level security;
revoke all on public.vistoria_weekly_manager_drive_queue,public.vistoria_weekly_manager_drive_files,public.vistoria_weekly_manager_drive_lock from public,anon,authenticated;
grant select,insert,update on public.vistoria_weekly_manager_drive_queue,public.vistoria_weekly_manager_drive_files,public.vistoria_weekly_manager_drive_lock to service_role;
insert into public.vistoria_weekly_manager_drive_queue(week) select distinct week from public.vistoria_weekly_manager_archive on conflict do nothing;

-- Captura pelo período vinculado, inclusive após a virada do calendário.
-- JSONB evita diferenças de formatação entre JSON.stringify e o Postgres.
create or replace function public.vistoria_capture_weekly_manager_archive()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
 ref record; b record; planned jsonb; corrective jsonb; expected_signature jsonb; w date; prior_groups jsonb; previous_worked integer; live_worked integer;
begin
 select original_payload,original_updated_at into ref from public.vistoria_weekly_sheet_reference where id=1;
 if ref.original_updated_at is null or ref.original_payload->>'source_id' is distinct from '1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk' or jsonb_typeof(ref.original_payload->'groups') is distinct from 'array' then return new; end if;
 w:=date_trunc('week',ref.original_updated_at at time zone 'America/Sao_Paulo')::date;
 if w<>date_trunc('week',now() at time zone 'America/Sao_Paulo')::date then return new; end if;
 for b in select unit,week,signature from public.vistoria_weekly_direct_binding where week<=w and unit in ('BV','DW') loop
   select g into planned from jsonb_array_elements(ref.original_payload->'groups') g where g->>'unit'=b.unit and g->>'planned'='true';
   select g into corrective from jsonb_array_elements(ref.original_payload->'groups') g where g->>'unit'=b.unit and g->>'planned'='false';
   if planned is null or corrective is null or jsonb_typeof(planned->'manager'->'metrics') is distinct from 'array' then continue; end if;
   if jsonb_array_length(planned->'manager'->'metrics')<>10 or jsonb_typeof(planned->'items') is distinct from 'array' or jsonb_typeof(corrective->'items') is distinct from 'array' then continue; end if;
   select jsonb_build_array(planned->'techs',coalesce(jsonb_agg(jsonb_build_array(i->'os',i->'description',i->'day',i->'tag',i->'planned_minutes') order by n),'[]'::jsonb)) into expected_signature from jsonb_array_elements(planned->'items') with ordinality a(i,n);
   begin
    if b.signature::jsonb is distinct from expected_signature then continue; end if;
   exception when invalid_text_representation then continue;
   end;
   -- Do not overwrite the old archive if an identical programme is reused with all HH reset.
   if b.week<w then
    select groups into prior_groups from public.vistoria_weekly_manager_archive where week=b.week and unit=b.unit;
    select count(*) into previous_worked from jsonb_array_elements(coalesce(prior_groups,'[]'::jsonb)) g cross join lateral jsonb_array_elements(g->'items') i where g->>'planned'='true' and coalesce((i->>'total_minutes')::numeric,0)>0;
    select count(*) into live_worked from jsonb_array_elements(planned->'items') i where coalesce((i->>'total_minutes')::numeric,0)>0;
    if previous_worked>=2 and live_worked=0 then continue; end if;
   end if;
   insert into public.vistoria_weekly_manager_archive(week,unit,captured_at,groups)
   values(b.week,b.unit,ref.original_updated_at,jsonb_build_array(planned,corrective))
   on conflict (week,unit) do update set captured_at=excluded.captured_at,groups=excluded.groups
   where public.vistoria_weekly_manager_archive.captured_at<=excluded.captured_at
     and (public.vistoria_weekly_manager_archive.groups #- '{0,manager,captured_at}') is distinct from (excluded.groups #- '{0,manager,captured_at}');
   if found then
    insert into public.vistoria_weekly_manager_drive_queue(week,changed_at,pending) values(b.week,clock_timestamp(),true)
    on conflict(week) do update set changed_at=excluded.changed_at,pending=true;
   end if;
 end loop;
 return new;
exception when others then
 -- Falha de arquivo nunca deve impedir sincronização de horas; nova leitura tentará novamente.
 raise warning 'Falha no arquivo gerencial semanal: %', SQLSTATE;
 return new;
end;
$$;
revoke execute on function public.vistoria_capture_weekly_manager_archive() from public,anon,authenticated;
grant execute on function public.vistoria_capture_weekly_manager_archive() to service_role;
drop trigger if exists vistoria_archive_reference on public.vistoria_weekly_sheet_reference;
create trigger vistoria_archive_reference after insert or update of original_payload,original_updated_at on public.vistoria_weekly_sheet_reference for each row execute function public.vistoria_capture_weekly_manager_archive();
drop trigger if exists vistoria_archive_binding on public.vistoria_weekly_direct_binding;
create trigger vistoria_archive_binding after insert or update of week,signature on public.vistoria_weekly_direct_binding for each row execute function public.vistoria_capture_weekly_manager_archive();
-- Captura inicial exclusivamente a partir da referência confirmada; não altera a origem.
with ref as (
 select original_payload,original_updated_at,date_trunc('week',original_updated_at at time zone 'America/Sao_Paulo')::date as week
 from public.vistoria_weekly_sheet_reference
 where id=1 and original_payload->>'source_id'='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk'
), valid as (
 select b.week,b.unit,r.original_updated_at as captured_at,jsonb_build_array(p,c) as groups
 from ref r join public.vistoria_weekly_direct_binding b on b.week=r.week
 cross join lateral jsonb_array_elements(r.original_payload->'groups') p
 cross join lateral jsonb_array_elements(r.original_payload->'groups') c
 where b.unit in ('BV','DW') and r.week=date_trunc('week',now() at time zone 'America/Sao_Paulo')::date
 and p->>'unit'=b.unit and p->>'planned'='true' and c->>'unit'=b.unit and c->>'planned'='false'
 and jsonb_array_length(p->'manager'->'metrics')=10
 and b.signature::jsonb=jsonb_build_array(p->'techs',coalesce((select jsonb_agg(jsonb_build_array(i->'os',i->'description',i->'day',i->'tag',i->'planned_minutes') order by n) from jsonb_array_elements(p->'items') with ordinality a(i,n)),'[]'::jsonb))
), saved as (
 insert into public.vistoria_weekly_manager_archive(week,unit,captured_at,groups)
 select week,unit,captured_at,groups from valid on conflict(week,unit) do nothing returning week
)
insert into public.vistoria_weekly_manager_drive_queue(week)
select distinct week from saved on conflict(week) do update set pending=true,changed_at=clock_timestamp();
commit;
