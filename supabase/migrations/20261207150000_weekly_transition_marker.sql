CREATE OR REPLACE FUNCTION public.vistoria_weekly_transition_payload_valid(planned jsonb, corrective jsonb, marker text, signature text, target_week date)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path TO '' AS $check$
DECLARE expected jsonb;
BEGIN
 IF target_week IS NULL OR extract(isodow from target_week)<>1 OR marker IS DISTINCT FROM ('SEMANA '||to_char(target_week,'YYYY-MM-DD')||' | PRONTA') THEN RETURN false; END IF;
 IF jsonb_typeof(planned->'items') IS DISTINCT FROM 'array' OR jsonb_typeof(corrective->'items') IS DISTINCT FROM 'array' OR jsonb_typeof(planned->'techs') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 IF planned->>'planned' IS DISTINCT FROM 'true' OR corrective->>'planned' IS DISTINCT FROM 'false' OR planned->>'unit' IS DISTINCT FROM corrective->>'unit' THEN RETURN false; END IF;
 IF jsonb_array_length(planned->'items')=0 OR jsonb_array_length(planned->'techs')=0 OR planned->>'read_only'='true' THEN RETURN false; END IF;
 IF jsonb_typeof(planned->'manager'->'metrics') IS DISTINCT FROM 'array' OR jsonb_array_length(planned->'manager'->'metrics')<>10 THEN RETURN false; END IF;
 SELECT jsonb_build_array(planned->'techs',coalesce(jsonb_agg(jsonb_build_array(i->'os',i->'description',i->'day',i->'tag',i->'planned_minutes') ORDER BY n),'[]'::jsonb)) INTO expected FROM jsonb_array_elements(planned->'items') WITH ORDINALITY a(i,n);
 IF signature IS NULL OR signature::jsonb IS DISTINCT FROM expected THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(planned->'items') i WHERE nullif(trim(i->>'os'),'') IS NULL OR nullif(trim(i->>'description'),'') IS NULL OR coalesce(i->>'day','') NOT IN ('SEGUNDA','TERÇA','QUARTA','QUINTA','SEXTA','SÁBADO','DOMINGO') OR nullif(trim(i->>'tag'),'') IS NULL) THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(planned->'items') i GROUP BY i->>'os',i->>'description',i->>'day',i->>'tag' HAVING count(*)>1) THEN RETURN false; END IF;
 -- A clean new programme cannot carry hours or completion flags from the old week.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements((planned->'items')||(corrective->'items')) i WHERE coalesce((i->>'total_minutes')::numeric,0)<>0 OR coalesce(i->>'executed','')<>'' OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(i->'technicians','[]'::jsonb)) t WHERE coalesce(t->>'start','')<>'' OR coalesce(t->>'end','')<>'' OR coalesce((t->>'minutes')::numeric,0)<>0)) THEN RETURN false; END IF;
 RETURN true;
EXCEPTION WHEN others THEN RETURN false;
END
$check$;
REVOKE ALL ON FUNCTION public.vistoria_weekly_transition_payload_valid(jsonb,jsonb,text,text,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vistoria_weekly_transition_payload_valid(jsonb,jsonb,text,text,date) TO service_role;

CREATE OR REPLACE FUNCTION public.vistoria_capture_weekly_manager_archive()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 ref record; b record; planned jsonb; corrective jsonb; expected_signature jsonb; w date; prior_groups jsonb; previous_worked integer; live_worked integer; marker text; marked_week date; transition_signature text; prior_signature jsonb; prior_planned jsonb; legacy_marker text;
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
   -- Explicit independent week readiness from the planned tab A1.
   marker:=coalesce(ref.original_payload->'week_transitions'->b.unit->>'marker','');
   transition_signature:=ref.original_payload->'week_transitions'->b.unit->>'signature';
   marked_week:=null;
   if marker ~ '^SEMANA [0-9]{4}-[0-9]{2}-[0-9]{2} [|] (PRONTA|EM PREPARAÇÃO)
   exception when invalid_text_representation then continue;
   end;
   -- Do not overwrite the old archive if an identical programme is reused with all HH reset.
   if b.week<w then
    select groups into prior_groups from public.vistoria_weekly_manager_archive where week=b.week and unit=b.unit;
    select count(*) into previous_worked from jsonb_array_elements(coalesce(prior_groups,'[]'::jsonb)) g cross join lateral jsonb_array_elements(g->'items') i where g->>'planned'='true' and coalesce((i->>'total_minutes')::numeric,0)>0;
    select count(*) into live_worked from jsonb_array_elements(planned->'items') i where coalesce((i->>'total_minutes')::numeric,0)>0;
    if previous_worked>=1 and live_worked=0 then continue; end if;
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
$function$
 then
    begin
     marked_week:=substring(marker from 8 for 10)::date;
     if extract(isodow from marked_week)<>1 then marked_week:=null; end if;
    exception when others then marked_week:=null;
    end;
   end if;
   -- A legacy reader without marker support may never confirm a week or overwrite
   -- the old archive while a previously observed future marker is still active.
   if not (ref.original_payload ? 'week_transitions') and TG_OP='UPDATE' then
    legacy_marker:=coalesce(OLD.original_payload->'week_transitions'->b.unit->>'marker','');
    if legacy_marker ~ '^SEMANA [0-9]{4}-[0-9]{2}-[0-9]{2} [|] (PRONTA|EM PREPARAÇÃO)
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
$function$
 and substring(legacy_marker from 8 for 10)>to_char(b.week,'YYYY-MM-DD') then continue; end if;
   end if;
   if marked_week is not null and marked_week>b.week then
    -- Preparing, future, incomplete or dirty snapshots must not replace last week's archive.
    if marked_week<>w or not public.vistoria_weekly_transition_payload_valid(planned,corrective,marker,transition_signature,w) then continue; end if;
    if not exists(select 1 from public.vistoria_weekly_fast_control where id=1 and mode='active' and lease is not null and lease_until>now()) then continue; end if;
    if exists(select 1 from public.vistoria_weekly_direct_jobs where unit=b.unit and state<>'synced') or exists(select 1 from public.vistoria_weekly_roster_jobs where unit=b.unit and state='pending') then continue; end if;
    select groups into prior_groups from public.vistoria_weekly_manager_archive where week=b.week and unit=b.unit;
    if jsonb_typeof(prior_groups) is distinct from 'array' or jsonb_array_length(prior_groups)<>2 then continue; end if;
    select g into prior_planned from jsonb_array_elements(prior_groups) g where g->>'planned'='true' and g->>'unit'=b.unit;
    if prior_planned is null or jsonb_typeof(prior_planned->'items') is distinct from 'array' then continue; end if;
    select jsonb_build_array(prior_planned->'techs',coalesce(jsonb_agg(jsonb_build_array(i->'os',i->'description',i->'day',i->'tag',i->'planned_minutes') order by n),'[]'::jsonb)) into prior_signature from jsonb_array_elements(prior_planned->'items') with ordinality a(i,n);
    begin
     if prior_signature is distinct from b.signature::jsonb then continue; end if;
    exception when others then continue;
    end;
    update public.vistoria_weekly_direct_binding set week=w,signature=transition_signature,confirmed_by='system:sheet-week-ready',confirmed_at=clock_timestamp()
    where unit=b.unit and week=b.week and signature=b.signature
      and not exists(select 1 from public.vistoria_weekly_direct_jobs where unit=b.unit and state<>'synced')
      and not exists(select 1 from public.vistoria_weekly_roster_jobs where unit=b.unit and state='pending');
    if not found then continue; end if;
    b.week:=w; b.signature:=transition_signature;
   end if;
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
$function$

