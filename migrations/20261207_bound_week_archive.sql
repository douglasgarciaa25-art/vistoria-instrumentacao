-- Refresh archive for the confirmed bound period, not calendar rollover.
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
