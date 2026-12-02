-- Additive migration. Existing hours, history and bindings are not rewritten.
BEGIN;
CREATE TABLE IF NOT EXISTS public.vistoria_weekly_area_jobs (
 id uuid PRIMARY KEY,
 actor text NOT NULL,
 operation text NOT NULL CHECK(operation IN ('create','rename','archive')),
 unit text NOT NULL CHECK(unit ~ '^[A-Z0-9][A-Z0-9 _-]{0,39}$' AND unit NOT IN ('BV','DW')),
 new_unit text NOT NULL DEFAULT '',
 technicians jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(technicians)='array'),
 sheet_ids jsonb NOT NULL CHECK(jsonb_typeof(sheet_ids)='array' AND jsonb_array_length(sheet_ids)=2),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','synced','conflict')),
 detail text,
 created_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz,
 CHECK((operation='rename' AND new_unit ~ '^[A-Z0-9][A-Z0-9 _-]{0,39}$' AND new_unit NOT IN ('BV','DW') AND new_unit<>unit) OR (operation<>'rename' AND new_unit=''))
);
ALTER TABLE public.vistoria_weekly_area_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vistoria_weekly_area_jobs FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.vistoria_weekly_area_jobs TO service_role;
CREATE INDEX IF NOT EXISTS vistoria_weekly_area_pending ON public.vistoria_weekly_area_jobs(created_at,id) WHERE state='pending';
ALTER TABLE public.vistoria_weekly_direct_binding DROP CONSTRAINT IF EXISTS vistoria_weekly_direct_binding_unit_check;
ALTER TABLE public.vistoria_weekly_direct_binding ADD CONSTRAINT vistoria_weekly_direct_binding_unit_check CHECK(unit ~ '^[A-Z0-9][A-Z0-9 _-]{0,39}$');
ALTER TABLE public.vistoria_weekly_direct_jobs DROP CONSTRAINT IF EXISTS vistoria_weekly_direct_jobs_unit_check;
ALTER TABLE public.vistoria_weekly_direct_jobs ADD CONSTRAINT vistoria_weekly_direct_jobs_unit_check CHECK(unit ~ '^[A-Z0-9][A-Z0-9 _-]{0,39}$');
ALTER TABLE public.vistoria_weekly_roster_jobs DROP CONSTRAINT IF EXISTS vistoria_weekly_roster_jobs_unit_check;
ALTER TABLE public.vistoria_weekly_roster_jobs ADD CONSTRAINT vistoria_weekly_roster_jobs_unit_check CHECK(unit ~ '^[A-Z0-9][A-Z0-9 _-]{0,39}$');
-- All queue inserts take the same per-area transaction lock.
CREATE OR REPLACE FUNCTION public.vistoria_weekly_area_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE u text;
BEGIN
 IF TG_TABLE_NAME='vistoria_weekly_area_jobs' THEN
  IF NEW.state<>'pending' THEN RETURN NEW; END IF;
  FOR u IN SELECT DISTINCT v FROM unnest(ARRAY[NEW.unit,NULLIF(NEW.new_unit,'')]) AS t(v) WHERE v IS NOT NULL ORDER BY v LOOP
   PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('weekly-roster:'||u,0));
  END LOOP;
  IF EXISTS(SELECT 1 FROM public.vistoria_weekly_area_jobs j WHERE j.state='pending' AND (j.unit IN (NEW.unit,NEW.new_unit) OR (j.new_unit<>'' AND j.new_unit IN (NEW.unit,NEW.new_unit)))) THEN
   RAISE EXCEPTION 'Alteração de área pendente';
  END IF;
  IF EXISTS(SELECT 1 FROM public.vistoria_weekly_direct_jobs j WHERE j.unit IN (NEW.unit,NEW.new_unit) AND j.state IN ('pending','conflict'))
     OR EXISTS(SELECT 1 FROM public.vistoria_weekly_roster_jobs j WHERE j.unit IN (NEW.unit,NEW.new_unit) AND j.state IN ('pending','conflict')) THEN
   RAISE EXCEPTION 'Existem envios ou conflitos nesta área';
  END IF;
  u:=CASE WHEN NEW.operation='rename' THEN NEW.new_unit ELSE NEW.unit END;
  IF NEW.operation IN ('create','rename') AND (
     EXISTS(SELECT 1 FROM public.vistoria_weekly_area_jobs j WHERE j.state='synced' AND (j.unit=u OR j.new_unit=u))
     OR EXISTS(SELECT 1 FROM public.vistoria_weekly_direct_jobs j WHERE j.unit=u)
     OR EXISTS(SELECT 1 FROM public.vistoria_weekly_roster_jobs j WHERE j.unit=u)
     OR EXISTS(SELECT 1 FROM public.vistoria_weekly_direct_binding b WHERE b.unit=u)) THEN
    RAISE EXCEPTION 'Nome reservado pelo histórico';
  END IF;
 ELSE
  u:=NEW.unit;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('weekly-roster:'||u,0));
  IF EXISTS(SELECT 1 FROM public.vistoria_weekly_area_jobs j WHERE j.state='pending' AND (j.unit=u OR j.new_unit=u)) THEN
   RAISE EXCEPTION 'Área em atualização';
  END IF;
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.vistoria_weekly_area_guard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vistoria_weekly_area_guard() TO service_role;
DROP TRIGGER IF EXISTS weekly_area_guard ON public.vistoria_weekly_area_jobs;
CREATE TRIGGER weekly_area_guard BEFORE INSERT ON public.vistoria_weekly_area_jobs FOR EACH ROW EXECUTE FUNCTION public.vistoria_weekly_area_guard();
DROP TRIGGER IF EXISTS weekly_area_guard ON public.vistoria_weekly_direct_jobs;
CREATE TRIGGER weekly_area_guard BEFORE INSERT ON public.vistoria_weekly_direct_jobs FOR EACH ROW EXECUTE FUNCTION public.vistoria_weekly_area_guard();
DROP TRIGGER IF EXISTS weekly_area_guard ON public.vistoria_weekly_roster_jobs;
CREATE TRIGGER weekly_area_guard BEFORE INSERT ON public.vistoria_weekly_roster_jobs FOR EACH ROW EXECUTE FUNCTION public.vistoria_weekly_area_guard();
DROP TRIGGER IF EXISTS weekly_area_guard ON public.vistoria_weekly_direct_binding;
CREATE TRIGGER weekly_area_guard BEFORE INSERT OR UPDATE ON public.vistoria_weekly_direct_binding FOR EACH ROW EXECUTE FUNCTION public.vistoria_weekly_area_guard();
COMMIT;