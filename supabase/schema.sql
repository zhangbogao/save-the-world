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

-- ---------- 6. 落地你的管理员邮箱 ----------
-- 把下面的邮箱改成你登录 Supabase 用的邮箱，然后取消注释执行：
-- insert into public.admins(email) values ('you@example.com')
--   on conflict (email) do nothing;

-- ---------- 7. 自检 ----------
-- 期望：1 行，且 public 下有 applications / admins 两张表
select table_name, row_security
from information_schema.tables
where table_schema = 'public' and table_name in ('applications','admins');

-- 期望：4 条（insert / select / all 等）策略
select policyname, cmd, roles::text
from pg_policies
where schemaname = 'public' and tablename = 'applications';