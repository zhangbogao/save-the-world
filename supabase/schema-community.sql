-- ============================================================
-- 社区广场：帖子 + 评论 + 点赞
--
-- 写入全部走 SECURITY DEFINER 函数（前端不直接 INSERT），
-- 这样访客与团员共用一套入口，昵称由服务端决定，无法冒用。
--   anon : 只能读（visible 内容）+ 调用函数
--   管理员: 可读全部、可删除
-- ============================================================

-- ---------- 1. 帖子 ----------
create table if not exists public.posts (
  id         uuid primary key default gen_random_uuid(),
  nick       text not null check (char_length(nick) between 1 and 16),
  body       text not null check (char_length(body) between 1 and 500),
  member_id  uuid references public.applications(id) on delete set null,
  visible    boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists posts_feed_idx on public.posts (visible, created_at desc);

-- ---------- 2. 评论 ----------
create table if not exists public.comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts(id) on delete cascade,
  nick       text not null check (char_length(nick) between 1 and 16),
  body       text not null check (char_length(body) between 1 and 300),
  member_id  uuid references public.applications(id) on delete set null,
  visible    boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists comments_post_idx on public.comments (post_id, created_at);

-- ---------- 3. 点赞（一个浏览器对一条帖子只能点一次） ----------
create table if not exists public.post_likes (
  post_id    uuid not null references public.posts(id) on delete cascade,
  client_key text not null check (char_length(client_key) between 8 and 64),
  created_at timestamptz not null default now(),
  primary key (post_id, client_key)
);

-- ---------- 4. RLS ----------
alter table public.posts      enable row level security;
alter table public.comments   enable row level security;
alter table public.post_likes enable row level security;

revoke all on public.posts      from anon;
revoke all on public.comments   from anon;
revoke all on public.post_likes from anon;
revoke all on public.posts      from authenticated;
revoke all on public.comments   from authenticated;
revoke all on public.post_likes from authenticated;

-- 读权限（RLS 再收窄到 visible）
grant select on public.posts      to anon;
grant select on public.comments   to anon;
grant select on public.post_likes to anon;

-- 管理员：可读全部 + 删除
grant select, update, delete on public.posts      to authenticated;
grant select, update, delete on public.comments   to authenticated;
grant select, delete         on public.post_likes to authenticated;

drop policy if exists posts_public_read on public.posts;
create policy posts_public_read on public.posts
  for select to anon using (visible = true);

drop policy if exists comments_public_read on public.comments;
create policy comments_public_read on public.comments
  for select to anon using (visible = true);

drop policy if exists post_likes_public_read on public.post_likes;
create policy post_likes_public_read on public.post_likes
  for select to anon using (true);

drop policy if exists posts_admin_all on public.posts;
create policy posts_admin_all on public.posts
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists comments_admin_all on public.comments;
create policy comments_admin_all on public.comments
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists post_likes_admin_all on public.post_likes;
create policy post_likes_admin_all on public.post_likes
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------- 5. 内部工具：根据入团码取成员 ----------
create or replace function public.member_by_code(p_code text)
returns public.applications
language sql
stable
security definer
set search_path = public
as $$
  select a.*
  from public.applications a
  join public.member_codes c on c.application_id = a.id
  where a.status = 'approved'
    and upper(btrim(coalesce(p_code, ''))) = c.code
  limit 1;
$$;
revoke all on function public.member_by_code(text) from public;
-- 函数内部使用，不授予外部执行

-- ---------- 6. 发帖 ----------
create or replace function public.create_post(p_nick text, p_body text, p_code text default null)
returns table (id uuid, nick text, body text, member_id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_nick text := btrim(coalesce(p_nick, ''));
  v_app  public.applications;
begin
  if char_length(v_body) < 1 or char_length(v_body) > 500 then
    raise exception '内容长度需在 1-500 字之间';
  end if;

  if coalesce(btrim(p_code), '') <> '' then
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
    insert into public.posts(nick, body, member_id)
    values (v_nick, v_body, v_app.id)
    returning posts.id, posts.nick, posts.body, posts.member_id, posts.created_at;
end;
$$;
revoke all on function public.create_post(text, text, text) from public;
grant execute on function public.create_post(text, text, text) to anon, authenticated;

-- ---------- 7. 评论 ----------
create or replace function public.create_comment(p_post_id uuid, p_nick text, p_body text, p_code text default null)
returns table (id uuid, post_id uuid, nick text, body text, member_id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_nick text := btrim(coalesce(p_nick, ''));
  v_app  public.applications;
begin
  if char_length(v_body) < 1 or char_length(v_body) > 300 then
    raise exception '评论长度需在 1-300 字之间';
  end if;

  if not exists (select 1 from public.posts p where p.id = p_post_id and p.visible) then
    raise exception '帖子不存在或已删除';
  end if;

  if coalesce(btrim(p_code), '') <> '' then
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
    insert into public.comments(post_id, nick, body, member_id)
    values (p_post_id, v_nick, v_body, v_app.id)
    returning comments.id, comments.post_id, comments.nick, comments.body, comments.member_id, comments.created_at;
end;
$$;
revoke all on function public.create_comment(uuid, text, text, text) from public;
grant execute on function public.create_comment(uuid, text, text, text) to anon, authenticated;

-- ---------- 8. 点赞 / 取消 ----------
create or replace function public.toggle_like(p_post_id uuid, p_client text)
returns table (liked boolean, like_count int)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := btrim(coalesce(p_client, ''));
  v_exists boolean;
begin
  if char_length(v_key) < 8 or char_length(v_key) > 64 then
    raise exception '客户端标识无效';
  end if;
  if not exists (select 1 from public.posts p where p.id = p_post_id and p.visible) then
    raise exception '帖子不存在或已删除';
  end if;

  select exists(
    select 1 from public.post_likes l where l.post_id = p_post_id and l.client_key = v_key
  ) into v_exists;

  if v_exists then
    delete from public.post_likes l where l.post_id = p_post_id and l.client_key = v_key;
  else
    insert into public.post_likes(post_id, client_key)
    values (p_post_id, v_key)
    on conflict do nothing;
  end if;

  return query
    select not v_exists,
           (select count(*)::int from public.post_likes l where l.post_id = p_post_id);
end;
$$;
revoke all on function public.toggle_like(uuid, text) from public;
grant execute on function public.toggle_like(uuid, text) to anon, authenticated;

-- ---------- 9. 读取帖子流（含计数与我是否点过赞） ----------
create or replace function public.get_feed(p_client text default null, p_limit int default 30)
returns table (
  id uuid, nick text, body text, member_id uuid, created_at timestamptz,
  like_count int, comment_count int, i_liked boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.nick, p.body, p.member_id, p.created_at,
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

-- ---------- 10. 读取某帖评论 ----------
create or replace function public.get_comments(p_post_id uuid)
returns table (id uuid, nick text, body text, member_id uuid, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.nick, c.body, c.member_id, c.created_at
  from public.comments c
  where c.post_id = p_post_id and c.visible
  order by c.created_at asc
  limit 200;
$$;
revoke all on function public.get_comments(uuid) from public;
grant execute on function public.get_comments(uuid) to anon, authenticated;

-- ---------- 11. 自检 ----------
select proname, pg_get_function_identity_arguments(oid) as args
from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('create_post','create_comment','toggle_like','get_feed','get_comments')
order by proname;