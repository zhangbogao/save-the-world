-- ============================================================
-- 团长公告表（在 supabase/schema.sql 之后执行）
-- 权限模型与 applications 一致：
--   anon        : 只能读到 active = true 的公告
--   authenticated: 只有 admins 名单内可增删改
-- ============================================================

create table if not exists public.announcements (
  id         uuid primary key default gen_random_uuid(),
  body       text not null check (char_length(body) between 1 and 200),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists announcements_active_created_idx
  on public.announcements (active, created_at desc);

alter table public.announcements enable row level security;

-- 表级授权：先收回再按最小权限授予
revoke all on public.announcements from anon;
revoke all on public.announcements from authenticated;

grant select on public.announcements to anon;
grant select, insert, update, delete on public.announcements to authenticated;

drop policy if exists announcements_public_read on public.announcements;
create policy announcements_public_read
  on public.announcements
  for select
  to anon
  using (active = true);

drop policy if exists announcements_admin_all on public.announcements;
create policy announcements_admin_all
  on public.announcements
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 自检：期望 2 条策略
select policyname, cmd, roles::text from pg_policies
where schemaname = 'public' and tablename = 'announcements';