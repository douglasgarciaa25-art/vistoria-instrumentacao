alter table public.vistoria_report_index add column if not exists purge_requested_by text references public.vistoria_members(google_subject);
create or replace function public.vistoria_admin_purge_trash(p_actor_subject text,p_items jsonb) returns integer language plpgsql security invoker set search_path='' as $$
declare r record; n integer:=0; v_count integer;
begin
 if not exists(select 1 from public.vistoria_members where google_subject=p_actor_subject and status='approved' and role='admin') then raise exception 'Administrador necessário'; end if;
 if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Seleção inválida'; end if;
 v_count:=jsonb_array_length(p_items);
 if v_count<1 or v_count>500 then raise exception 'Seleção inválida'; end if;
 if (select count(distinct x.report_id) from jsonb_to_recordset(p_items) x(report_id text,revision bigint))<>v_count then raise exception 'Seleção duplicada'; end if;
 for r in select x.report_id,x.revision from jsonb_to_recordset(p_items) x(report_id text,revision bigint) order by x.report_id loop
  if r.report_id is null or r.report_id !~ '^[A-Za-z0-9_-]{1,100}$' or r.revision is null or r.revision<1 then raise exception 'Seleção inválida'; end if;
  perform 1 from public.vistoria_report_index where report_id=r.report_id and revision=r.revision and deleted_at is not null and purged_at is null for update;
  if not found then raise exception 'Lixeira alterada; atualize a seleção'; end if;
 end loop;
 for r in select i.report_id,i.drive_file_id from public.vistoria_report_index i join jsonb_to_recordset(p_items) x(report_id text,revision bigint) on i.report_id=x.report_id loop
  update public.vistoria_report_index set purged_at=now(),purge_requested_by=p_actor_subject,revision=revision+1,updated_at=now() where report_id=r.report_id;
  insert into public.vistoria_trash_purge_files(report_id,file_id,kind)
  select r.report_id,f,'report' from (select r.drive_file_id as f union select a.drive_file_id from public.vistoria_audit a where a.report_id=r.report_id) q where f is not null on conflict do nothing;
  n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function public.vistoria_admin_purge_trash(text,jsonb) from public,anon,authenticated;
grant execute on function public.vistoria_admin_purge_trash(text,jsonb) to service_role;