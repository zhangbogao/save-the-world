-- ============================================================
-- SOS团 · Supabase 建表与权限（RLS）
-- 在 Supabase 控制台 → SQL Editor 里整段执行一次即可
-- 执行后务必：insert into public.admins(email) values ('你的登录邮箱');
-- ============================================================

-- ---------- 1. 申请表 ----------
create table if not exists public.applications (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 20),
  identity    text not null default '普通人类'
                check (identity in ('普通人类','外星人','未来人','超能力者','异世界人')),
  reason      text check (char_length(reason) <= 120),
  status      text not null default 'pending'
                check (status in ('pending','approved','rejected')),
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists applications_status_created_idx
  on public.applications (status, created_at desc);

-- ---------- 2. 管理员名单 ----------
-- 只有名单里的邮箱登录后才有审批权限；名单本身对 anon 不可读
create table if not exists public.admins (
  email      text primary key,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
-- 故意不建任何 policy：anon / 普通登录用户都读不到，只有 service_role 和后端函数能读

-- ---------- 3. 判断当前登录者是否管理员 ----------
-- security definer：以函数所有者身份读 admins，绕过 RLS
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admins a
    where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------- 4. 开启 RLS ----------
alter table public.applications enable row level security;

-- ---------- 5. 策略 ----------

-- 5.1 任何访客都能提交，但只能写成 pending，且不能自带审核时间
drop policy if exists applications_public_insert on public.applications;
create policy applications_public_insert
  on public.applications
  for insert
  to anon
  with check (
    status = 'pending'
    and reviewed_at is null
    and char_length(name) between 1 and 20
  );

-- 5.2 访客只能看到「已通过」的申请
drop policy if exists applications_public_read_approved on public.applications;
create policy applications_public_read_approved
  on public.applications
  for select
  to anon
  using (status = 'approved');

-- 5.3 管理员（admins 名单内的登录用户）可读写全部
drop policy if exists applications_admin_all on public.applications;
create policy applications_admin_all
  on public.applications
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------- 6. 表级授权 ----------
-- RLS 策略之外，角色还需要表级 GRANT 才能访问。
-- 通过 Management API 建表时默认权限不会自动下发，必须显式授予。
-- 这里用「先收全量、再按最小权限授予」，避免默认 ALL 里带上
-- TRUNCATE / REFERENCES / TRIGGER —— TRUNCATE 不受 RLS 约束，必须收回。
grant usage on schema public to anon, authenticated;

revoke all on public.applications from anon;
revoke all on public.applications from authenticated;

-- 访客：可提交、可读（读的范围再由 RLS 收窄到 approved）
grant select, insert on public.applications to anon;
-- 登录用户：读写全量（范围由 RLS 的 is_admin() 收窄）
grant select, insert, update, delete on public.applications to authenticated;

-- 管理员名单：任何前端角色都无权直接读写，只有 is_admin() 能查
revoke all on public.admins from anon, authenticated;

-- ---------- 7. 落地你的管理员邮箱 ----------
-- 把下面的邮箱改成你登录 Supabase 用的邮箱，然后取消注释执行：
-- insert into public.admins(email) values ('you@example.com')
--   on conflict (email) do nothing;

-- ---------- 8. 自检 ----------
-- 期望：applications / admins 两行，rowsecurity 均为 true
select tablename as table_name, rowsecurity
from pg_tables
where schemaname = 'public' and tablename in ('applications','admins');

-- 期望：3 条策略（insert / select approved / admin all）
select policyname, cmd, roles::text
from pg_policies
where schemaname = 'public' and tablename = 'applications';