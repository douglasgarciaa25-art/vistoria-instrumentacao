-- Migration candidate: validate in staging before applying to production.
-- Preserves rows, existing BV/DW IDs and existing RLS/permissions.
BEGIN;
ALTER TABLE public.vistoria_weekly_direct_binding DROP CONSTRAINT vistoria_weekly_direct_binding_unit_check, ADD CONSTRAINT vistoria_weekly_direct_binding_unit_check CHECK (unit ~ '^[A-ZÀ-ÖØ-Þ0-9][A-ZÀ-ÖØ-Þ0-9 _-]{1,39}$' AND unit=btrim(unit) AND unit !~ '  ' AND unit NOT IN ('ALL','TODAS','OUTROS','CONSTRUCTOR','PROTOTYPE'));
ALTER TABLE public.vistoria_weekly_direct_jobs DROP CONSTRAINT vistoria_weekly_direct_jobs_unit_check, ADD CONSTRAINT vistoria_weekly_direct_jobs_unit_check CHECK (unit ~ '^[A-ZÀ-ÖØ-Þ0-9][A-ZÀ-ÖØ-Þ0-9 _-]{1,39}$' AND unit=btrim(unit) AND unit !~ '  ' AND unit NOT IN ('ALL','TODAS','OUTROS','CONSTRUCTOR','PROTOTYPE'));
ALTER TABLE public.vistoria_weekly_manager_archive DROP CONSTRAINT vistoria_weekly_manager_archive_unit_check, ADD CONSTRAINT vistoria_weekly_manager_archive_unit_check CHECK (unit ~ '^[A-ZÀ-ÖØ-Þ0-9][A-ZÀ-ÖØ-Þ0-9 _-]{1,39}$' AND unit=btrim(unit) AND unit !~ '  ' AND unit NOT IN ('ALL','TODAS','OUTROS','CONSTRUCTOR','PROTOTYPE'));
ALTER TABLE public.vistoria_weekly_roster_jobs DROP CONSTRAINT vistoria_weekly_roster_jobs_unit_check, ADD CONSTRAINT vistoria_weekly_roster_jobs_unit_check CHECK (unit ~ '^[A-ZÀ-ÖØ-Þ0-9][A-ZÀ-ÖØ-Þ0-9 _-]{1,39}$' AND unit=btrim(unit) AND unit !~ '  ' AND unit NOT IN ('ALL','TODAS','OUTROS','CONSTRUCTOR','PROTOTYPE'));
ALTER TABLE public.vistoria_team_leaders DROP CONSTRAINT vistoria_team_leaders_area_check, ADD CONSTRAINT vistoria_team_leaders_area_check CHECK (area='ALL' OR (area ~ '^[A-ZÀ-ÖØ-Þ0-9][A-ZÀ-ÖØ-Þ0-9 _-]{1,39}$' AND area=btrim(area) AND area !~ '  ' AND area NOT IN ('ALL','TODAS','OUTROS','CONSTRUCTOR','PROTOTYPE')));
ALTER TABLE public.vistoria_leader_notices DROP CONSTRAINT vistoria_leader_notices_unit_check, ADD CONSTRAINT vistoria_leader_notices_unit_check CHECK ((kind IN ('leader_daily','weekly_ready','weekly_pending') AND (unit ~ '^[A-ZÀ-ÖØ-Þ0-9][A-ZÀ-ÖØ-Þ0-9 _-]{1,39}$' AND unit=btrim(unit) AND unit !~ '  ' AND unit NOT IN ('ALL','TODAS','OUTROS','CONSTRUCTOR','PROTOTYPE'))) OR (kind='leader_critical' AND char_length(unit) BETWEEN 1 AND 160 AND unit !~ '[[:cntrl:]<>]'));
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
 for b in select unit,week,signature from public.vistoria_weekly_direct_binding where week<=w loop
   select g into planned from jsonb_array_elements(ref.original_payload->'groups') g where g->>'unit'=b.unit and g->>'planned'='true';
   select g into corrective from jsonb_array_elements(ref.original_payload->'groups') g where g->>'unit'=b.unit and g->>'planned'='false';
   if planned is null or corrective is null or planned->>'read_only'='true' or corrective->>'read_only'='true' or jsonb_typeof(planned->'manager'->'metrics') is distinct from 'array' then continue; end if;
   if jsonb_array_length(planned->'manager'->'metrics')<>10 or jsonb_typeof(planned->'items') is distinct from 'array' or jsonb_typeof(corrective->'items') is distinct from 'array' then continue; end if;
   select jsonb_build_array(planned->'techs',coalesce(jsonb_agg(jsonb_build_array(i->'os',i->'description',i->'day',i->'tag',i->'planned_minutes') order by n),'[]'::jsonb)) into expected_signature from jsonb_array_elements(planned->'items') with ordinality a(i,n);
   -- Explicit independent week readiness from the planned tab A1.
   marker:=coalesce(ref.original_payload->'week_transitions'->b.unit->>'marker','');
   transition_signature:=ref.original_payload->'week_transitions'->b.unit->>'signature';
   marked_week:=null;
   if marker ~ '^SEMANA [0-9]{4}-[0-9]{2}-[0-9]{2} [|] (PRONTA|EM PREPARAÇÃO)$' then
    begin
     marked_week:=substring(marker from 8 for 10)::date;
     if extract(isodow from marked_week)<>1 then marked_week:=null; end if;
    exception when others then marked_week:=null;
    end;
   end if;
   if not (ref.original_payload ? 'week_transitions') and TG_OP='UPDATE' then
    legacy_marker:=coalesce(OLD.original_payload->'week_transitions'->b.unit->>'marker','');
    if legacy_marker ~ '^SEMANA [0-9]{4}-[0-9]{2}-[0-9]{2} [|] (PRONTA|EM PREPARAÇÃO)$' and substring(legacy_marker from 8 for 10)>to_char(b.week,'YYYY-MM-DD') then continue; end if;
   end if;
   if marked_week is not null and marked_week>b.week then
    -- Never replace the previous archive during preparation, even with an identical plan.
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
$function$;
CREATE OR REPLACE FUNCTION public.vistoria_enqueue_weekly_ready_notice()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE p jsonb; planned jsonb; corrective jsonb;
BEGIN
 IF NEW.week<=OLD.week OR NEW.confirmed_by IS DISTINCT FROM 'system:sheet-week-ready' THEN RETURN NEW; END IF;
 SELECT original_payload INTO p FROM public.vistoria_weekly_sheet_reference WHERE id=1;
 IF p->>'source_id' IS DISTINCT FROM '1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk' OR p->'week_transitions'->NEW.unit->>'marker' IS DISTINCT FROM ('SEMANA '||to_char(NEW.week,'YYYY-MM-DD')||' | PRONTA') THEN RETURN NEW; END IF;
 SELECT g INTO planned FROM jsonb_array_elements(p->'groups') g WHERE g->>'unit'=NEW.unit AND g->>'planned'='true';
 SELECT g INTO corrective FROM jsonb_array_elements(p->'groups') g WHERE g->>'unit'=NEW.unit AND g->>'planned'='false';
 IF NOT public.vistoria_weekly_transition_payload_valid(planned,corrective,p->'week_transitions'->NEW.unit->>'marker',NEW.signature,NEW.week) THEN RETURN NEW; END IF;
 INSERT INTO public.vistoria_leader_notices(event_id,recipient_subject,kind,unit,event_day,event_at,payload)
 SELECT 'leader:'||encode(sha256(convert_to(jsonb_build_array(m.google_subject,'weekly_ready',NEW.unit,NEW.week)::text,'UTF8')),'hex'),m.google_subject,'weekly_ready',NEW.unit,NEW.week,clock_timestamp(),
 jsonb_build_object('week',NEW.week,'previous_week',OLD.week,'planned',jsonb_array_length(planned->'items'),'corrective',jsonb_array_length(corrective->'items'),'legacy_roster',m.professional_profile IS NULL AND m.role<>'admin')
 FROM public.vistoria_members m
 WHERE m.status='approved' AND (m.role='admin' OR m.professional_profile->>'job'='coordination' OR m.professional_profile->>'all_areas'='true'
 OR coalesce(m.professional_profile->'areas','[]'::jsonb) ? lower(NEW.unit)
 OR (m.professional_profile IS NULL AND nullif(trim(m.technician_name),'') IS NOT NULL AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(planned->'techs') t WHERE lower(trim(t))=lower(trim(m.technician_name)))))
 ON CONFLICT(event_id) DO NOTHING;
 RETURN NEW;
EXCEPTION WHEN others THEN
 RAISE WARNING 'Falha ao registrar aviso de semana: %',SQLSTATE;
 RETURN NEW;
END
$function$;
COMMIT;
