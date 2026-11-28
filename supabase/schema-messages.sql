-- ============================================================
-- 闲聊室（聊天消息）
-- 权限：
--   anon        : 可读 visible = true，可写入（只能写 visible = true）
--   authenticated: 只有 admins 名单内可读全部 / 隐藏 / 删除
-- ============================================================

create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  nick       text not null check (char_length(nick) between 1 and 16),
  body       text not null check (char_length(body) between 1 and 200),
  visible    boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists messages_visible_created_idx
  on public.messages (visible, created_at desc);

alter table public.messages enable row level security;

revoke all on public.messages from anon;
revoke all on public.messages from authenticated;

grant select, insert on public.messages to anon;
grant select, insert, update, delete on public.messages to authenticated;

drop policy if exists messages_public_read on public.messages;
create policy messages_public_read
  on public.messages
  for select
  to anon
  using (visible = true);

drop policy if exists messages_public_insert on public.messages;
create policy messages_public_insert
  on public.messages
  for insert
  to anon
  with check (visible = true);

drop policy if exists messages_admin_all on public.messages;
create policy messages_admin_all
  on public.messages
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 自检：期望 3 条策略
select policyname, cmd, roles::text from pg_policies
where schemaname = 'public' and tablename = 'messages';