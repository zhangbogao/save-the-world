-- ============================================================
-- v2：只需入团码即可登录（不用输昵称）
-- 昵称由数据库根据码反查，彻底杜绝冒名
-- ============================================================

-- 删除旧的双参数版本
drop function if exists public.member_login(text, text);
drop function if exists public.post_member_message(text, text, text);

-- ---------- 1. 用码登录 ----------
create or replace function public.member_login(p_code text)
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
    and upper(btrim(coalesce(p_code, ''))) = c.code
  limit 1;
$$;

revoke all on function public.member_login(text) from public;
grant execute on function public.member_login(text) to anon, authenticated;

-- ---------- 2. 用码发言（昵称由码决定） ----------
create or replace function public.post_member_message(p_code text, p_body text)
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
    and upper(btrim(coalesce(p_code, ''))) = c.code
  limit 1;

  if v_app.id is null then
    raise exception '入团码不正确，或审核已撤销';
  end if;

  return query
    insert into public.messages(nick, body, visible, member_id)
    values (v_app.name, v_body, true, v_app.id)
    returning messages.id, messages.nick, messages.body, messages.member_id, messages.created_at;
end;
$$;

revoke all on function public.post_member_message(text, text) from public;
grant execute on function public.post_member_message(text, text) to anon, authenticated;

-- ---------- 3. 自检 ----------
select proname, pg_get_function_identity_arguments(oid) as args
from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('member_login','post_member_message')
order by proname;