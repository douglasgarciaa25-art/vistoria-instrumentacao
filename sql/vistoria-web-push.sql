-- Apply only after review and backup; no historical reports are enqueued.
begin;
create table if not exists public.vistoria_push_subscriptions (
 endpoint_hash text primary key, owner_subject text not null, subscription jsonb not null,
 updated_at timestamptz not null default now(), last_test timestamptz
);
create table if not exists public.vistoria_push_outbox (
 report_id text not null, endpoint_hash text not null references public.vistoria_push_subscriptions(endpoint_hash) on delete cascade,
 owner_subject text not null, created_at timestamptz not null default now(),
 next_attempt timestamptz not null default now(), attempts integer not null default 0, sent_at timestamptz,
 primary key(report_id,endpoint_hash)
);
alter table public.vistoria_push_subscriptions enable row level security;
alter table public.vistoria_push_outbox enable row level security;
revoke all on public.vistoria_push_subscriptions,public.vistoria_push_outbox from public,anon,authenticated;
grant select,insert,update,delete on public.vistoria_push_subscriptions,public.vistoria_push_outbox to service_role;
create index if not exists vistoria_push_due_idx on public.vistoria_push_outbox(next_attempt) where sent_at is null;
create or replace function public.vistoria_enqueue_push() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
 if new.deleted_at is null then
  insert into public.vistoria_push_outbox(report_id,endpoint_hash,owner_subject)
  select new.report_id::text,s.endpoint_hash,s.owner_subject
  from public.vistoria_push_subscriptions s
  join public.vistoria_members m on m.google_subject::text=s.owner_subject and m.status='approved'
  on conflict do nothing;
 end if;
 return new;
end;$$;
revoke all on function public.vistoria_enqueue_push() from public,anon,authenticated;
drop trigger if exists vistoria_enqueue_push_new on public.vistoria_report_index;
create trigger vistoria_enqueue_push_new after insert on public.vistoria_report_index for each row execute function public.vistoria_enqueue_push();
create or replace function public.vistoria_claim_push(p_report_id text default null)
returns table(report_id text, endpoint_hash text, owner_subject text, attempts integer, subscription jsonb)
language sql security invoker set search_path = '' as $$
 with selected as (
  select o.report_id,o.endpoint_hash from public.vistoria_push_outbox o
  join public.vistoria_push_subscriptions s on s.endpoint_hash=o.endpoint_hash and s.owner_subject=o.owner_subject
  join public.vistoria_members m on m.google_subject::text=o.owner_subject and m.status='approved'
  join public.vistoria_report_index ri on ri.report_id::text=o.report_id and ri.deleted_at is null and ri.purged_at is null
  where o.sent_at is null and o.attempts<5 and o.next_attempt<=now() and o.created_at>now()-interval '48 hours'
    and (p_report_id is null or o.report_id=p_report_id)
  order by o.created_at limit 25 for update of o skip locked
 ), claimed as (
  update public.vistoria_push_outbox o set attempts=o.attempts+1,next_attempt=now()+interval '5 minutes'
  from selected x where o.report_id=x.report_id and o.endpoint_hash=x.endpoint_hash
  returning o.report_id,o.endpoint_hash,o.owner_subject,o.attempts
 )
 select c.report_id,c.endpoint_hash,c.owner_subject,c.attempts,s.subscription from claimed c
 join public.vistoria_push_subscriptions s on s.endpoint_hash=c.endpoint_hash and s.owner_subject=c.owner_subject;
$$;
revoke all on function public.vistoria_claim_push(text) from public,anon,authenticated;
grant execute on function public.vistoria_claim_push(text) to service_role;
commit;
