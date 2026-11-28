-- ============================================================
-- 团长发言免昵称 + 内容带「👑 团长」标记
--   * create_post / create_comment 内部用 is_admin() 判断请求 JWT
--   * 团长发言时昵称固定为「团长」，by_leader = true
-- ============================================================

-- ---------- 1. 增加标记列 ----------
alter table public.posts    add column if not exists by_leader boolean not null default false;
alter table public.comments add column if not exists by_leader boolean not null default false;

-- ---------- 2. 发帖 ----------
drop function if exists public.create_post(text, text, text);

create or replace function public.create_post(p_nick text, p_body text, p_code text default null)
returns table (id uuid, nick text, body text, member_id uuid, by_leader boolean, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_body   text := btrim(coalesce(p_body, ''));
  v_nick   text := btrim(coalesce(p_nick, ''));
  v_app    public.applications;
  v_leader boolean := public.is_admin();
begin
  if char_length(v_body) < 1 or char_length(v_body) > 500 then
    raise exception '内容长度需在 1-500 字之间';
  end if;

  if v_leader then
    v_nick := '团长';
  elsif coalesce(btrim(p_code), '') <> '' then
    v_app := public.member_by_code(p_code);
    if v_app.id is null then raise exception '入团码不正确，或审核已撤销'; end if;
    v_nick := v_app.name;
  else
    if char_length(v_nick) < 1 or char_length(v_nick) > 16 then
      raise exception '昵称长度需在 1-16 字之间';
    end if;
    if public.is_member_name(v_nick) then
      raise exception '该昵称属于已入团团员，请登录或换个昵称';
    end if;
  end if;

  return query
    insert into public.posts(nick, body, member_id, by_leader)
    values (v_nick, v_body, v_app.id, v_leader)
    returning posts.id, posts.nick, posts.body, posts.member_id, posts.by_leader, posts.created_at;
end;
$$;
revoke all on function public.create_post(text, text, text) from public;
grant execute on function public.create_post(text, text, text) to anon, authenticated;

-- ---------- 3. 评论 ----------
drop function if exists public.create_comment(uuid, text, text, text);

create or replace function public.create_comment(p_post_id uuid, p_nick text, p_body text, p_code text default null)
returns table (id uuid, post_id uuid, nick text, body text, member_id uuid, by_leader boolean, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_body   text := btrim(coalesce(p_body, ''));
  v_nick   text := btrim(coalesce(p_nick, ''));
  v_app    public.applications;
  v_leader boolean := public.is_admin();
begin
  if char_length(v_body) < 1 or char_length(v_body) > 300 then
    raise exception '评论长度需在 1-300 字之间';
  end if;

  if not exists (select 1 from public.posts p where p.id = p_post_id and p.visible) then
    raise exception '帖子不存在或已删除';
  end if;

  if v_leader then
    v_nick := '团长';
  elsif coalesce(btrim(p_code), '') <> '' then
    v_app := public.member_by_code(p_code);
    if v_app.id is null then raise exception '入团码不正确，或审核已撤销'; end if;
    v_nick := v_app.name;
  else
    if char_length(v_nick) < 1 or char_length(v_nick) > 16 then
      raise exception '昵称长度需在 1-16 字之间';
    end if;
    if public.is_member_name(v_nick) then
      raise exception '该昵称属于已入团团员，请登录或换个昵称';
    end if;
  end if;

  return query
    insert into public.comments(post_id, nick, body, member_id, by_leader)
    values (p_post_id, v_nick, v_body, v_app.id, v_leader)
    returning comments.id, comments.post_id, comments.nick, comments.body, comments.member_id, comments.by_leader, comments.created_at;
end;
$$;
revoke all on function public.create_comment(uuid, text, text, text) from public;
grant execute on function public.create_comment(uuid, text, text, text) to anon, authenticated;

-- ---------- 4. 读取函数需返回新列：先删再建 ----------
drop function if exists public.get_feed(text, int);
create or replace function public.get_feed(p_client text default null, p_limit int default 30)
returns table (
  id uuid, nick text, body text, member_id uuid, by_leader boolean, created_at timestamptz,
  like_count int, comment_count int, i_liked boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.nick, p.body, p.member_id, p.by_leader, p.created_at,
         (select count(*)::int from public.post_likes l where l.post_id = p.id) as like_count,
         (select count(*)::int from public.comments c where c.post_id = p.id and c.visible) as comment_count,
         exists(
           select 1 from public.post_likes l
           where l.post_id = p.id and l.client_key = btrim(coalesce(p_client, ''))
         ) as i_liked
  from public.posts p
  where p.visible
  order by p.created_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;
revoke all on function public.get_feed(text, int) from public;
grant execute on function public.get_feed(text, int) to anon, authenticated;

drop function if exists public.get_comments(uuid);
create or replace function public.get_comments(p_post_id uuid)
returns table (id uuid, nick text, body text, member_id uuid, by_leader boolean, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.nick, c.body, c.member_id, c.by_leader, c.created_at
  from public.comments c
  where c.post_id = p_post_id and c.visible
  order by c.created_at asc
  limit 200;
$$;
revoke all on function public.get_comments(uuid) from public;
grant execute on function public.get_comments(uuid) to anon, authenticated;

-- ---------- 5. 自检 ----------
select proname, pg_get_function_identity_arguments(oid) as args
from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('create_post','create_comment','get_feed','get_comments')
order by proname;