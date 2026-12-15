-- ai英语 · 背诵阶段 + 共享合集
-- 在 Supabase Dashboard → SQL Editor 整段执行一次即可。
-- 依赖 supabase/schema.sql 已执行（api schema、auth、is_owner()）。

create schema if not exists api;

-- 背诵阶段（每个账号自己的范围锁定记录）
create table if not exists api.plans (
  uid uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  deck_uids uuid[] not null default '{}',
  daily_new integer not null default 20,
  end_mode text not null default 'manual',
  status text not null default 'active',
  started_at bigint not null,
  ended_at bigint,
  last_session_date text,
  new_today integer not null default 0,
  deleted boolean not null default false
);

-- 共享合集：用户上传自己的集合，站主审核通过后所有人可见
create table if not exists api.packs (
  uid uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  author_email text,
  kind text not null check (kind in ('words', 'essays')),
  name text not null,
  description text,
  groups jsonb not null default '[]'::jsonb,
  essays jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewer_note text,
  created_at bigint not null,
  updated_at bigint not null,
  published_at bigint,
  deleted boolean not null default false
);

create index if not exists plans_user_idx on api.plans (user_id);
create index if not exists packs_status_idx on api.packs (status);
create index if not exists packs_user_idx on api.packs (user_id);

alter table api.plans enable row level security;
alter table api.packs enable row level security;

revoke all on api.plans, api.packs from anon;
grant select, insert, update, delete on api.plans to authenticated;
grant select, insert, update on api.packs to authenticated;
grant usage on schema api to authenticated;

-- 背诵阶段：只能读写自己的
drop policy if exists "plans own rows" on api.plans;
create policy "plans read own" on api.plans
  for select to authenticated using (auth.uid() = user_id);
create policy "plans insert own" on api.plans
  for insert to authenticated with check (auth.uid() = user_id);
create policy "plans update own" on api.plans
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "plans delete own" on api.plans
  for delete to authenticated using (auth.uid() = user_id);

-- 共享合集：所有人可读「已发布」的，作者可读自己的全部投稿，站主可读全部
drop policy if exists "packs read published or own" on api.packs;
create policy "packs read published or own" on api.packs
  for select to authenticated using (status = 'approved' or auth.uid() = user_id or api.is_owner());

-- 用户只能插入自己的投稿，且新投稿必须是 pending（不能自己设为 approved）
drop policy if exists "packs insert own pending" on api.packs;
create policy "packs insert own pending" on api.packs
  for insert to authenticated with check (auth.uid() = user_id and status = 'pending');

-- 作者可修改待审/被退回的投稿，但不能改动已发布内容；站主通过 RPC 审核
drop policy if exists "packs update own pending" on api.packs;
create policy "packs update own pending" on api.packs
  for update to authenticated
  using (auth.uid() = user_id and status in ('pending', 'rejected'))
  with check (auth.uid() = user_id and status in ('pending', 'rejected'));

-- 站主审核函数：security definer，绕过 RLS，只认 JWT 邮箱
create or replace function api.review_shared_pack(
  p_uid uuid,
  p_status text,
  p_note text default ''
) returns void
language plpgsql
security definer
set search_path = api, pg_temp
as $$
begin
  if not api.is_owner() then
    raise exception 'only owner can review shared packs';
  end if;
  if p_status not in ('approved', 'rejected') then
    raise exception 'invalid status';
  end if;
  update api.packs
     set status = p_status,
         reviewer_note = coalesce(p_note, ''),
         published_at = case when p_status = 'approved' then extract(epoch from now()) * 1000::bigint else null end,
         updated_at = extract(epoch from now()) * 1000::bigint
   where uid = p_uid;
end;
$$;

revoke all on function api.review_shared_pack(uuid, text, text) from public, anon;
grant execute on function api.review_shared_pack(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
