-- Reconcile only older conflicts whose exact intent has subsequently been verified in the sheet.
create or replace function public.vistoria_reconcile_confirmed_hours()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
 if old.state <> 'pending' or new.state <> 'synced' then return new; end if;
 update public.vistoria_weekly_direct_jobs j
 set state='synced', synced_at=coalesce(new.synced_at,now()),
 detail=concat('Conflito conciliado automaticamente; envio confirmado ',new.id::text,'; sem novo lançamento. Motivo original: ',coalesce(j.detail,''))
 where j.state='conflict' and j.created_at < new.created_at
 and j.unit=new.unit and j.week=new.week and j.planned=new.planned
 and j.technician=new.technician and j.start_min=new.start_min and j.end_min=new.end_min
 and j.executed=new.executed
 and j.target->>'os'=new.target->>'os'
 and j.target->>'tag'=new.target->>'tag'
 and j.target->>'description'=new.target->>'description'
 and j.target->>'day'=new.target->>'day'
 and coalesce(j.target->>'reset','false')=coalesce(new.target->>'reset','false')
 and coalesce(j.target->>'edit','false')=coalesce(new.target->>'edit','false')
 and coalesce(j.target->>'new_corrective','false')=coalesce(new.target->>'new_corrective','false')
 and (coalesce(new.target->>'reset','false')<>'true' or
 (j.target->>'previous_start'=new.target->>'previous_start' and j.target->>'previous_end'=new.target->>'previous_end'));
 return new;
end;
$$;
revoke all on function public.vistoria_reconcile_confirmed_hours() from public, anon, authenticated;
drop trigger if exists vistoria_reconcile_confirmed_hours on public.vistoria_weekly_direct_jobs;
create trigger vistoria_reconcile_confirmed_hours after update of state on public.vistoria_weekly_direct_jobs
for each row when (old.state='pending' and new.state='synced')
execute function public.vistoria_reconcile_confirmed_hours();
