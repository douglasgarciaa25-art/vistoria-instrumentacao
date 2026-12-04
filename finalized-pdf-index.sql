-- Índice independente de atalhos. Nenhuma alteração nas tabelas das vistorias.
begin;
set local lock_timeout='2s';
create table if not exists public.vistoria_final_pdf_control (
 id integer primary key check (id=1), lease uuid, lease_until timestamptz,
 scan_cursor integer not null default 0 check(scan_cursor>=0), recheck_cursor integer not null default 0 check(recheck_cursor>=0)
);
insert into public.vistoria_final_pdf_control(id) values(1) on conflict do nothing;
create table if not exists public.vistoria_final_pdf_resources (
 resource_key text primary key, file_id text not null unique
);
create table if not exists public.vistoria_final_pdf_links (
 report_id text primary key, revision bigint not null, shortcut_id text not null unique,
 parent_id text not null, target_id text not null, source_created_at timestamptz not null,
 snapshot_hash text not null, active boolean not null default true, ready boolean not null default false
);
alter table public.vistoria_final_pdf_control enable row level security;
alter table public.vistoria_final_pdf_resources enable row level security;
alter table public.vistoria_final_pdf_links enable row level security;
revoke all on public.vistoria_final_pdf_control,public.vistoria_final_pdf_resources,public.vistoria_final_pdf_links from public,anon,authenticated;
grant select,insert,update on public.vistoria_final_pdf_control,public.vistoria_final_pdf_resources,public.vistoria_final_pdf_links to service_role;
commit;
