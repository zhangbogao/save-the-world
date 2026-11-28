-- ============================================================
-- 访客身份 + 一人一申请
--
-- 思路：每个浏览器自动获得一个 Supabase 匿名账号（无需注册），
--       申请必须带 user_id，且数据库层面只允许一个待审/已通过申请。
-- ============================================================

-- ---------- 1. 申请表增加 user_id ----------
alter table public.applications add column if not exists user_id uuid;

-- ---------- 2. 只允许每个账号一个有效申请 ----------
-- 被驳回（rejected）不算占用，可以重新申请
create unique index if not exists applications_one_active_per_user
  on public.applications (user_id)
  where user_id is not null and status in ('pending', 'approved');

-- ---------- 3. 取消匿名直接提交，必须登录 ----------
drop policy if exists applications_public_insert on public.applications;

-- ---------- 4. 登录用户（含匿名账号）只能提交自己的 ----------
drop policy if exists applications_user_insert on public.applications;
create policy applications_user_insert
  on public.applications
  for insert
  to authenticated
  with check (
    user_id is not null
    and auth.uid() = user_id
    and status = 'pending'
  );

-- ---------- 5. 登录用户可以看自己的申请（用于显示"已提交待审"） ----------
drop policy if exists applications_user_read_own on public.applications;
create policy applications_user_read_own
  on public.applications
  for select
  to authenticated
  using (auth.uid() = user_id);

-- ---------- 6. 公开名簿：anon 与 登录访客都能看已通过 ----------
drop policy if exists applications_public_read_approved on public.applications;
create policy applications_public_read_approved
  on public.applications
  for select
  to anon, authenticated
  using (status = 'approved');

-- ---------- 7. 自检 ----------
select policyname, cmd, roles::text
from pg_policies
where schemaname = 'public' and tablename = 'applications'
order by policyname;

select indexname from pg_indexes
where schemaname = 'public' and tablename = 'applications';