-- AI英语 自动更新源：创建公开 Storage bucket
-- 在 Supabase Dashboard → SQL Editor 运行一次即可。
-- 客户端通过公开 URL 读取 latest.json 和更新包；
-- 发布脚本用 service_role key 上传（service_role 默认绕过 RLS）。

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'updates',
  'updates',
  true,
  104857600,
  array[
    'application/json',
    'application/zip',
    'application/vnd.android.package-archive',
    'application/octet-stream'
  ]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- 公开读：public bucket 本身允许匿名通过公开 URL 访问，这里补一条 select 策略保险。
drop policy if exists "updates public read" on storage.objects;
create policy "updates public read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'updates');

-- 上传/覆盖/删除只交给 service_role（默认绕过 RLS，无需额外策略）。
