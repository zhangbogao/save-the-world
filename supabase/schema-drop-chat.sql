-- ============================================================
-- 删除闲聊室（已由社区广场取代）
-- ============================================================

drop function if exists public.post_member_message(text, text);
drop function if exists public.post_member_message(text, text, text);
drop table if exists public.messages;

-- 自检：期望 0 行
select table_name from information_schema.tables
where table_schema = 'public' and table_name = 'messages';