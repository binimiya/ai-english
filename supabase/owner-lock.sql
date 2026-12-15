-- 单词相机 · 账号隔离 + 反馈箱
-- 在 Supabase Dashboard → SQL Editor 中整段执行一次；可重复执行，不清空数据。
--
-- 账号隔离：
--   1. 每个登录账号只能读写自己的词库、单词、复习记录和作文（同一账号多台设备可互通）；
--   2. 任何账号都看不到、也改不了其他账号的数据；
--   3. 未登录（anon）没有任何读写权限。
--
-- 站主账号固定为：1770393665@qq.com，只用于决定谁能查看反馈箱。
--
-- 反馈箱：
--   1. 任何人（含未登录访客）都可以提交建议；
--   2. 只有站主账号能读取、删除建议。
--
-- 以后要换站主账号：把下面 is_owner() 里的邮箱改成新邮箱，再执行一次本脚本。

create schema if not exists api;

-- 站主判断：只认 JWT 里的登录邮箱（Supabase 保证邮箱唯一）
create or replace function api.is_owner()
returns boolean
language sql
stable
security definer
set search_path = api, pg_temp
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = '1770393665@qq.com';
$$;

create or replace function api.am_i_owner()
returns text
language sql
stable
security definer
set search_path = api, pg_temp
as $$
  select case when api.is_owner() then 'owner' else 'guest' end;
$$;

revoke all on function api.is_owner() from public, anon;
revoke all on function api.am_i_owner() from public, anon;
grant execute on function api.is_owner() to authenticated;
grant execute on function api.am_i_owner() to authenticated;

-- 反馈箱
create table if not exists api.feedback (
  id uuid primary key default gen_random_uuid(),
  content text not null,
  contact text,
  user_id uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint feedback_content_len check (char_length(btrim(content)) between 1 and 1000),
  constraint feedback_contact_len check (contact is null or char_length(contact) <= 200)
);

create index if not exists feedback_created_idx on api.feedback (created_at desc);

alter table api.feedback enable row level security;

drop policy if exists "feedback anyone insert" on api.feedback;
drop policy if exists "feedback owner read" on api.feedback;
drop policy if exists "feedback owner update" on api.feedback;
drop policy if exists "feedback owner delete" on api.feedback;

create policy "feedback anyone insert" on api.feedback
  for insert to anon, authenticated
  with check (char_length(btrim(content)) between 1 and 1000);

create policy "feedback owner read" on api.feedback
  for select to authenticated using (api.is_owner());

create policy "feedback owner update" on api.feedback
  for update to authenticated
  using (api.is_owner())
  with check (api.is_owner());

create policy "feedback owner delete" on api.feedback
  for delete to authenticated using (api.is_owner());

-- 权限：匿名只能提交反馈；其余表只给登录用户
grant usage on schema api to anon, authenticated;

revoke all on api.feedback from anon;
grant insert on api.feedback to anon;
grant select, insert, update, delete on api.feedback to authenticated;

revoke all on api.decks, api.words, api.reviews from anon;

-- 作文（云端同步）
create table if not exists api.essays (
  uid uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  content text not null,
  translation text,
  note text,
  phrases jsonb not null default '[]'::jsonb,
  patterns jsonb not null default '[]'::jsonb,
  created_at bigint not null,
  updated_at bigint not null,
  deleted boolean not null default false
);

create index if not exists essays_user_idx on api.essays (user_id);

alter table api.essays enable row level security;

drop policy if exists "essays own rows" on api.essays;
drop policy if exists "essays read own" on api.essays;
drop policy if exists "essays owner insert" on api.essays;
drop policy if exists "essays owner update" on api.essays;
drop policy if exists "essays owner delete" on api.essays;

create policy "essays read own" on api.essays
  for select to authenticated using (auth.uid() = user_id);
create policy "essays owner insert" on api.essays
  for insert to authenticated with check (auth.uid() = user_id);
create policy "essays owner update" on api.essays
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy "essays owner delete" on api.essays
  for delete to authenticated using (auth.uid() = user_id);

revoke all on api.essays from anon;
grant select, insert, update, delete on api.essays to authenticated;

-- 行级权限：每个账号读自己的、写自己的（互相隔离）
drop policy if exists "decks own rows" on api.decks;
drop policy if exists "decks read own" on api.decks;
drop policy if exists "decks owner insert" on api.decks;
drop policy if exists "decks owner update" on api.decks;
drop policy if exists "decks owner delete" on api.decks;

create policy "decks read own" on api.decks
  for select to authenticated using (auth.uid() = user_id);
create policy "decks owner insert" on api.decks
  for insert to authenticated with check (auth.uid() = user_id);
create policy "decks owner update" on api.decks
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy "decks owner delete" on api.decks
  for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "words own rows" on api.words;
drop policy if exists "words read own" on api.words;
drop policy if exists "words owner insert" on api.words;
drop policy if exists "words owner update" on api.words;
drop policy if exists "words owner delete" on api.words;

create policy "words read own" on api.words
  for select to authenticated using (auth.uid() = user_id);
create policy "words owner insert" on api.words
  for insert to authenticated with check (auth.uid() = user_id);
create policy "words owner update" on api.words
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy "words owner delete" on api.words
  for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "reviews own rows" on api.reviews;
drop policy if exists "reviews read own" on api.reviews;
drop policy if exists "reviews owner insert" on api.reviews;
drop policy if exists "reviews owner update" on api.reviews;
drop policy if exists "reviews owner delete" on api.reviews;

create policy "reviews read own" on api.reviews
  for select to authenticated using (auth.uid() = user_id);
create policy "reviews owner insert" on api.reviews
  for insert to authenticated with check (auth.uid() = user_id);
create policy "reviews owner update" on api.reviews
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy "reviews owner delete" on api.reviews
  for delete to authenticated using (auth.uid() = user_id);

notify pgrst, 'reload schema';
