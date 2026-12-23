-- JukuCalendar のクラウド保存。Supabase の SQL Editor で実行する（何度実行してもよい）
-- records = 今の状態（生徒・毎週の授業・コマ・講習・テスト等を1件1行）、history = 変更履歴（自動で記録、書き換え不可）
begin;

create sequence if not exists public.records_rev;

create table if not exists public.records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('students', 'rules', 'lessons', 'koushu', 'tests')),
  id text not null,
  data jsonb not null,
  deleted boolean not null default false,
  actor text not null default 'app' check (actor in ('app', 'claude', 'import')),
  rev bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);
create index if not exists records_user_rev on public.records (user_id, rev);

create table if not exists public.history (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now(),
  tx bigint not null default txid_current(), -- 同じ操作でまとめて変わったものは同じ番号
  actor text not null,
  kind text not null,
  record_id text not null,
  before jsonb,
  after jsonb
);
create index if not exists history_user_id on public.history (user_id, id desc);

create or replace function public.records_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- 番号の順番と保存の順番をそろえる（取りこぼし防止）
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(new.user_id::text));
  if tg_op = 'UPDATE' and new.data = old.data and new.deleted = old.deleted then
    return null; -- 何も変わっていない
  end if;
  new.rev := pg_catalog.nextval('public.records_rev');
  new.updated_at := pg_catalog.now();
  return new;
end $$;

create or replace function public.records_log() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.actor = 'import' then return null; end if; -- 最初の引っ越しは履歴に残さない
  insert into public.history (user_id, actor, kind, record_id, before, after)
  values (
    new.user_id, new.actor, new.kind, new.id,
    case when tg_op = 'UPDATE' and not old.deleted then old.data end,
    case when not new.deleted then new.data end
  );
  return null;
end $$;

drop trigger if exists records_stamp on public.records;
create trigger records_stamp before insert or update on public.records
  for each row execute function public.records_stamp();
drop trigger if exists records_log on public.records;
create trigger records_log after insert or update on public.records
  for each row execute function public.records_log();

revoke all on function public.records_stamp() from public, anon, authenticated;
revoke all on function public.records_log() from public, anon, authenticated;

alter table public.records enable row level security;
alter table public.history enable row level security;
revoke all on public.records, public.history from anon, authenticated;
grant select, insert, update on public.records to authenticated;
grant select on public.history to authenticated;

drop policy if exists own_select on public.records;
create policy own_select on public.records for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists own_insert on public.records;
create policy own_insert on public.records for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists own_update on public.records;
create policy own_update on public.records for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists own_select on public.history;
create policy own_select on public.history for select to authenticated using ((select auth.uid()) = user_id);

commit;
