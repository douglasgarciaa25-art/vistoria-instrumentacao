-- New confirmed direct HH only; no historic backfill.
begin;
create table public.vistoria_hours_push_outbox (
 job_id uuid not null, endpoint_hash text not null references public.vistoria_push_subscriptions(endpoint_hash) on delete cascade,
 owner_subject text not null, created_at timestamptz not null default now(),
 next_attempt timestamptz not null default now(), attempts integer not null default 0, sent_at timestamptz,
 primary key(job_id,endpoint_hash)
);
alter table public.vistoria_hours_push_outbox enable row level security;
revoke all on public.vistoria_hours_push_outbox from public,anon,authenticated;
grant select,insert,update,delete on public.vistoria_hours_push_outbox to service_role;
create index vistoria_hours_push_due_idx on public.vistoria_hours_push_outbox(next_attempt) where sent_at is null;
create function public.vistoria_enqueue_hours_push() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
 if old.state='pending' and new.state='synced'
 and coalesce(new.target->>'edit','false') <> 'true'
 and coalesce(new.target->>'reset','false') <> 'true' then
  begin
  insert into public.vistoria_hours_push_outbox(job_id,endpoint_hash,owner_subject)
  select new.id,s.endpoint_hash,s.owner_subject
  from public.vistoria_push_subscriptions s
  join public.vistoria_members m on m.google_subject::text=s.owner_subject and m.status='approved'
  on conflict do nothing;
  exception when others then
   raise warning 'Falha isolada na fila de notificações HH';
  end;
 end if;
 return new;
end;$$;
revoke all on function public.vistoria_enqueue_hours_push() from public,anon,authenticated;
create trigger vistoria_enqueue_hours_push_confirmed after update of state on public.vistoria_weekly_direct_jobs for each row execute function public.vistoria_enqueue_hours_push();
create function public.vistoria_claim_hours_push(p_job_id uuid default null)
returns table(job_id uuid,endpoint_hash text,owner_subject text,attempts integer)
language sql security invoker set search_path = '' as $$
 with selected as (
  select o.job_id,o.endpoint_hash from public.vistoria_hours_push_outbox o
  join public.vistoria_push_subscriptions s on s.endpoint_hash=o.endpoint_hash and s.owner_subject=o.owner_subject
  join public.vistoria_members m on m.google_subject::text=o.owner_subject and m.status='approved'
  where o.sent_at is null and o.attempts<5 and o.next_attempt<=now() and o.created_at>now()-interval '48 hours'
  and (p_job_id is null or o.job_id=p_job_id)
  order by o.created_at limit 25 for update of o skip locked
 ), claimed as (
  update public.vistoria_hours_push_outbox o set attempts=o.attempts+1,next_attempt=now()+interval '5 minutes'
  from selected x where o.job_id=x.job_id and o.endpoint_hash=x.endpoint_hash
  returning o.job_id,o.endpoint_hash,o.owner_subject,o.attempts
 ) select c.job_id,c.endpoint_hash,c.owner_subject,c.attempts from claimed c;
$$;
revoke all on function public.vistoria_claim_hours_push(uuid) from public,anon,authenticated;
grant execute on function public.vistoria_claim_hours_push(uuid) to service_role;
commit;
