-- ============================================================
-- 团员身份登录 + 认证发言
--
-- 设计要点：
--   1. 入团码存在独立表 member_codes，anon 完全无权读取
--   2. 审批通过时由触发器自动发码
--   3. 校验收在 SECURITY DEFINER 函数里，anon 只能"验证"，读不到码
--   4. 团员发言走 post_member_message()，昵称由服务端盖章，无法伪造
--   5. 访客发言仍然可以，但不能占用已通过团员的昵称
-- ============================================================

-- ---------- 1. 入团码表 ----------
create table if not exists public.member_codes (
  application_id uuid primary key references public.applications(id) on delete cascade,
  code           text not null unique,
  created_at     timestamptz not null default now()
);

alter table public.member_codes enable row level security;

revoke all on public.member_codes from anon;
revoke all on public.member_codes from authenticated;

-- 管理员可读（用于把码发给团员）
grant select on public.member_codes to authenticated;

drop policy if exists member_codes_admin_read on public.member_codes;
create policy member_codes_admin_read
  on public.member_codes
  for select
  to authenticated
  using (public.is_admin());

-- ---------- 2. 审批通过自动发码 ----------
create or replace function public.issue_member_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_code text;
begin
  if new.status = 'approved' then
    insert into public.member_codes(application_id, code)
    values (new.id, upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)))
    on conflict (application_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists applications_issue_code on public.applications;
create trigger applications_issue_code
  after insert or update of status on public.applications
  for each row execute function public.issue_member_code();

-- 给已有的通过者补发
insert into public.member_codes(application_id, code)
select a.id, upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
from public.applications a
where a.status = 'approved'
on conflict (application_id) do nothing;

-- ---------- 3. 消息表增加 member_id ----------
alter table public.messages add column if not exists member_id uuid references public.applications(id) on delete set null;

-- ---------- 4. 判断昵称是否已被团员占用 ----------
create or replace function public.is_member_name(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.applications a
    where a.status = 'approved'
      and lower(a.name) = lower(btrim(coalesce(p_name, '')))
  );
$$;

revoke all on function public.is_member_name(text) from public;
grant execute on function public.is_member_name(text) to anon, authenticated;

-- ---------- 5. 访客发言策略：不得占用团员昵称、不得自带 member_id ----------
drop policy if exists messages_public_insert on public.messages;
create policy messages_public_insert
  on public.messages
  for insert
  to anon
  with check (
    visible = true
    and member_id is null
    and not public.is_member_name(nick)
  );

-- ---------- 6. 团员登录校验 ----------
create or replace function public.member_login(p_name text, p_code text)
returns table (name text, identity text)
language sql
stable
security definer
set search_path = public
as $$
  select a.name, a.identity
  from public.applications a
  join public.member_codes c on c.application_id = a.id
  where a.status = 'approved'
    and lower(a.name) = lower(btrim(coalesce(p_name, '')))
    and upper(btrim(coalesce(p_code, ''))) = c.code
  limit 1;
$$;

revoke all on function public.member_login(text, text) from public;
grant execute on function public.member_login(text, text) to anon, authenticated;

-- ---------- 7. 团员发言（昵称由服务端盖章） ----------
create or replace function public.post_member_message(p_name text, p_code text, p_body text)
returns table (id uuid, nick text, body text, member_id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app public.applications;
  v_body text := btrim(coalesce(p_body, ''));
begin
  if char_length(v_body) < 1 or char_length(v_body) > 200 then
    raise exception '消息长度需在 1-200 字之间';
  end if;

  select a.* into v_app
  from public.applications a
  join public.member_codes c on c.application_id = a.id
  where a.status = 'approved'
    and lower(a.name) = lower(btrim(coalesce(p_name, '')))
    and upper(btrim(coalesce(p_code, ''))) = c.code
  limit 1;

  if v_app.id is null then
    raise exception '昵称或入团码不正确';
  end if;

  return query
    insert into public.messages(nick, body, visible, member_id)
    values (v_app.name, v_body, true, v_app.id)
    returning messages.id, messages.nick, messages.body, messages.member_id, messages.created_at;
end;
$$;

revoke all on function public.post_member_message(text, text, text) from public;
grant execute on function public.post_member_message(text, text, text) to anon, authenticated;

-- ---------- 8. 自检 ----------
select (select count(*) from public.member_codes) as codes,
       (select count(*) from public.applications where status = 'approved') as approved;

select policyname, cmd, roles::text from pg_policies
where schemaname = 'public' and tablename in ('member_codes','messages')
order by tablename, policyname;