-- 单词相机 · Supabase 初始化脚本
-- 在 Supabase Dashboard → SQL Editor 中整段执行一次即可。
-- 已有项目请执行 supabase/owner-lock.sql（内容与这里的站主锁、反馈箱一致）。
--
-- 说明：新项目的 Data API 默认暴露的 schema 是 "api"（不是 public），
-- 因此下面的表都建在 api schema 中，并显式授权给 authenticated 角色。
-- 所有表按 user_id 开启行级权限：每个登录账号只能读写自己的数据，互相看不到；
-- 站主账号 1770393665@qq.com 额外能查看反馈箱。

create schema if not exists api;

-- 词库
create table if not exists api.decks (
  uid uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  color text,
  created_at bigint not null,
  updated_at bigint not null,
  deleted boolean not null default false
);

-- 单词（含复习进度 srs）
create table if not exists api.words (
  uid uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  word text not null,
  phonetic_uk text,
  phonetic_us text,
  audio_uk_url text,
  audio_us_url text,
  senses jsonb not null default '[]'::jsonb,
  examples jsonb not null default '[]'::jsonb,
  related jsonb not null default '[]'::jsonb,
  note text,
  tags text[] not null default '{}',
  deck_uids uuid[] not null default '{}',
  starred boolean not null default false,
  source text,
  created_at bigint not null,
  updated_at bigint not null,
  srs jsonb not null,
  deleted boolean not null default false
);

-- 复习记录
create table if not exists api.reviews (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  word_uid uuid not null,
  grade smallint not null,
  mode text not null,
  t bigint not null
);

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

-- 反馈箱（首页“修改建议”）
create table if not exists api.feedback (
  id uuid primary key default gen_random_uuid(),
  content text not null,
  contact text,
  user_id uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint feedback_content_len check (char_length(btrim(content)) between 1 and 1000),
  constraint feedback_contact_len check (contact is null or char_length(contact) <= 200)
);

create index if not exists decks_user_idx on api.decks (user_id);
create index if not exists words_user_idx on api.words (user_id);
create index if not exists reviews_user_idx on api.reviews (user_id);
create index if not exists essays_user_idx on api.essays (user_id);
create index if not exists feedback_created_idx on api.feedback (created_at desc);

-- 行级权限
alter table api.decks enable row level security;
alter table api.words enable row level security;
alter table api.reviews enable row level security;
alter table api.essays enable row level security;
alter table api.feedback enable row level security;

-- 站主判断：只认 JWT 里的登录邮箱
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

-- 词库：读自己的，只能写自己的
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

-- 单词：读自己的，只能写自己的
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

-- 复习记录：读自己的，只能写自己的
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

-- 作文：读自己的，只能写自己的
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

-- 反馈箱：任何人可提交，只有站主能读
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

-- 显式授权（新默认策略下必需）
grant usage on schema api to anon, authenticated;

revoke all on api.decks, api.words, api.reviews, api.essays from anon;
grant select, insert, update, delete on api.decks to authenticated;
grant select, insert, update, delete on api.words to authenticated;
grant select, insert, update, delete on api.reviews to authenticated;
grant select, insert, update, delete on api.essays to authenticated;

revoke all on api.feedback from anon;
grant insert on api.feedback to anon;
grant select, insert, update, delete on api.feedback to authenticated;

-- 通知 PostgREST 刷新 schema 缓存
notify pgrst, 'reload schema';
