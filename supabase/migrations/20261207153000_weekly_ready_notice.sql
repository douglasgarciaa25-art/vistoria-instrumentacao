-- Weekly notifications are recorded only on a confirmed forward transition.
ALTER TABLE public.vistoria_leader_notices DROP CONSTRAINT vistoria_leader_notices_kind_check,
 ADD CONSTRAINT vistoria_leader_notices_kind_check CHECK (kind IN ('leader_daily','leader_critical','weekly_ready','weekly_pending')),
 DROP CONSTRAINT vistoria_leader_notices_unit_check,
 ADD CONSTRAINT vistoria_leader_notices_unit_check CHECK (
 (kind IN ('leader_daily','weekly_ready','weekly_pending') AND unit IN ('BV','DW')) OR
 (kind='leader_critical' AND char_length(unit) BETWEEN 1 AND 160 AND unit !~ '[[:cntrl:]<>]'));
CREATE OR REPLACE FUNCTION public.vistoria_enqueue_weekly_ready_notice()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE p jsonb; planned jsonb; corrective jsonb;
BEGIN
 IF NEW.week<=OLD.week OR NEW.unit NOT IN ('BV','DW') OR NEW.confirmed_by IS DISTINCT FROM 'system:sheet-week-ready' THEN RETURN NEW; END IF;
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
$fn$;
REVOKE ALL ON FUNCTION public.vistoria_enqueue_weekly_ready_notice() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vistoria_enqueue_weekly_ready_notice() TO service_role;
CREATE TRIGGER vistoria_weekly_ready_notice AFTER UPDATE OF week ON public.vistoria_weekly_direct_binding FOR EACH ROW WHEN (NEW.week>OLD.week) EXECUTE FUNCTION public.vistoria_enqueue_weekly_ready_notice();
