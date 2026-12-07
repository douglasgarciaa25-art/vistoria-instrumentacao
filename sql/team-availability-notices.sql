-- Availability notices are separate from report/weekly sync and retain immutable history.
create table if not exists public.vistoria_availability_notices (
 event_id uuid primary key default gen_random_uuid(),
 absence_id uuid not null references public.vistoria_team_absences(id),
 recipient_subject text not null references public.vistoria_members(google_subject),
 phase text not null check(phase in ('registered','before_start','started','before_return','returned','cancelled')),
 event_at timestamptz not null,
 technician text not null,
 kind text not null check(kind in ('vacation','day_off','leave','absence')),
 start_date date not null,
 end_date date not null,
 read_at timestamptz,
 sent_at timestamptz,
 unique(absence_id,recipient_subject,phase)
);
create index if not exists vistoria_availability_notice_recipient_idx on public.vistoria_availability_notices(recipient_subject,event_at desc);
create table if not exists public.vistoria_availability_deliveries (
 event_id uuid not null references public.vistoria_availability_notices(event_id),
 endpoint_hash text not null,
 attempts integer not null default 0,
 lease_until timestamptz not null default now(),
 sent_at timestamptz,
 primary key(event_id,endpoint_hash)
);
alter table public.vistoria_availability_notices enable row level security;
alter table public.vistoria_availability_deliveries enable row level security;
revoke all on public.vistoria_availability_notices,public.vistoria_availability_deliveries from public,anon,authenticated;
grant select,insert,update on public.vistoria_availability_notices,public.vistoria_availability_deliveries to service_role;

-- Current approved recipients: self, admins, coordination, area leadership,
-- and same-area members only for start/return. No email or medical detail.
create or replace function public.vistoria_availability_recipients(p_subject text,p_phase text)
returns table(recipient text) language sql stable security invoker set search_path='' as $$
 select distinct m.google_subject
 from public.vistoria_members a
 join public.vistoria_members m on m.status='approved'
 where a.google_subject=p_subject and a.status='approved' and (
 m.google_subject=a.google_subject or m.role='admin' or m.professional_profile->>'job'='coordination'
 or (
   (m.professional_profile->>'job'='leader' or p_phase in ('started','returned')) and
   exists(select 1 from jsonb_array_elements_text(case when jsonb_typeof(a.professional_profile->'areas')='array' then a.professional_profile->'areas' else '[]'::jsonb end) aa(v)
     join jsonb_array_elements_text(case when jsonb_typeof(m.professional_profile->'areas')='array' then m.professional_profile->'areas' else '[]'::jsonb end) ma(v) on lower(trim(aa.v))=lower(trim(ma.v)))
 )
 or exists(select 1 from public.vistoria_team_leaders l where l.leader_subject=m.google_subject and (
   l.area='ALL' or exists(select 1 from jsonb_array_elements_text(case when jsonb_typeof(a.professional_profile->'areas')='array' then a.professional_profile->'areas' else '[]'::jsonb end) aa(v) where lower(trim(aa.v))=lower(trim(l.area)))
 ))
 );
$$;

create or replace function public.vistoria_refresh_availability_notices(p_absence uuid default null,p_recipient text default null)
returns integer language plpgsql security invoker set search_path='' as $$
declare today date := (now() at time zone 'America/Sao_Paulo')::date; inserted integer;
begin
 insert into public.vistoria_availability_notices(absence_id,recipient_subject,phase,event_at,technician,kind,start_date,end_date)
 select a.id,r.recipient,e.phase,e.event_at,coalesce(nullif(trim(m.technician_name),''),'Integrante da equipe'),a.kind,a.start_date,a.end_date
 from public.vistoria_team_absences a
 join public.vistoria_members m on m.google_subject=a.subject and m.status='approved'
 cross join lateral (
  select 'registered'::text phase,a.created_at event_at where p_absence is not null
  union all select 'cancelled',a.cancelled_at where p_absence is not null and a.cancelled_at is not null
  union all select 'before_start',((a.start_date-3)::timestamp+interval '7 hours') at time zone 'America/Sao_Paulo'
    where a.cancelled_on is null and a.start_date>today and a.start_date-3 between today-3 and today
    and (a.created_at at time zone 'America/Sao_Paulo')::date<a.start_date-3
  union all select 'started',(a.start_date::timestamp+interval '7 hours') at time zone 'America/Sao_Paulo'
    where a.cancelled_on is null and a.start_date between today-3 and today and a.end_date>=today
  union all select 'before_return',(a.end_date::timestamp+interval '7 hours') at time zone 'America/Sao_Paulo'
    where a.cancelled_on is null and a.end_date=today and a.end_date>a.start_date
  union all select 'returned',((a.end_date+1)::timestamp+interval '7 hours') at time zone 'America/Sao_Paulo'
    where a.cancelled_on is null and a.end_date+1 between today-3 and today
    and not exists(select 1 from public.vistoria_team_absences b where b.subject=a.subject and b.id<>a.id and b.start_date<=today and b.end_date>=today and (b.cancelled_on is null or b.cancelled_on>today))
 ) e
 cross join lateral public.vistoria_availability_recipients(a.subject,e.phase) r
 where (p_absence is null or a.id=p_absence) and (p_recipient is null or r.recipient=p_recipient)
 and e.event_at<=now()
 on conflict(absence_id,recipient_subject,phase) do nothing;
 get diagnostics inserted=row_count;return inserted;
end;
$$;
create or replace function public.vistoria_availability_notice_trigger()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then perform public.vistoria_refresh_availability_notices(new.id,null);
 elsif old.cancelled_at is distinct from new.cancelled_at then perform public.vistoria_refresh_availability_notices(new.id,null);
 end if;
 return new;
end;
$$;
drop trigger if exists vistoria_availability_notice_event on public.vistoria_team_absences;
create trigger vistoria_availability_notice_event after insert or update on public.vistoria_team_absences for each row execute function public.vistoria_availability_notice_trigger();

-- Lease per event/device, retry capped, no duplicate concurrent delivery claims.
create or replace function public.vistoria_claim_availability_push(p_actor text default null)
returns table(event_id uuid,endpoint_hash text,recipient_subject text,subscription jsonb,attempts integer)
language sql security invoker set search_path='' as $$
 with candidates as (
 select n.event_id,s.endpoint_hash,n.recipient_subject,s.subscription
 from public.vistoria_availability_notices n
 join public.vistoria_team_absences a on a.id=n.absence_id
 join public.vistoria_members m on m.google_subject=n.recipient_subject and m.status='approved'
 join public.vistoria_push_subscriptions s on s.owner_subject=n.recipient_subject
 left join public.vistoria_availability_deliveries d on d.event_id=n.event_id and d.endpoint_hash=s.endpoint_hash
 where n.event_at>=now()-interval '36 hours' and n.event_at<=now()
 and n.read_at is null
 and (a.cancelled_on is null or n.phase='cancelled')
 and (p_actor is null or p_actor in (a.subject,a.created_by,a.cancelled_by))
 and exists(select 1 from public.vistoria_availability_recipients(a.subject,n.phase) r where r.recipient=n.recipient_subject)
 and (d.event_id is null or (d.sent_at is null and d.attempts<3 and d.lease_until<=now()))
 order by n.event_at desc,n.event_id,s.endpoint_hash limit 20
 ), claimed as (
 insert into public.vistoria_availability_deliveries as d(event_id,endpoint_hash,attempts,lease_until)
 select c.event_id,c.endpoint_hash,1,now()+interval '5 minutes' from candidates c
 on conflict(event_id,endpoint_hash) do update set attempts=d.attempts+1,lease_until=excluded.lease_until
 where d.sent_at is null and d.attempts<3 and d.lease_until<=now()
 returning d.event_id,d.endpoint_hash,d.attempts
 )
 select c.event_id,c.endpoint_hash,c.recipient_subject,c.subscription,k.attempts
 from candidates c join claimed k using(event_id,endpoint_hash);
$$;
revoke all on function public.vistoria_availability_recipients(text,text),public.vistoria_refresh_availability_notices(uuid,text),public.vistoria_availability_notice_trigger(),public.vistoria_claim_availability_push(text) from public,anon,authenticated;
grant execute on function public.vistoria_availability_recipients(text,text),public.vistoria_refresh_availability_notices(uuid,text),public.vistoria_availability_notice_trigger(),public.vistoria_claim_availability_push(text) to service_role;
