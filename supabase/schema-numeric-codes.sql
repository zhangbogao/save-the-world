-- ============================================================
-- 统一为「纯数字口令」
--   团员入团码：8 位纯数字（原为 8 位十六进制）
--   团长口令  ：8 位纯数字（由 Supabase 密码承担）
-- ============================================================

-- ---------- 1. 新的发码函数：8 位纯数字，冲突自动重试 ----------
create or replace function public.issue_member_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_ok   boolean := false;
begin
  if new.status = 'approved' then
    if not exists (select 1 from public.member_codes where application_id = new.id) then
      while not v_ok loop
        v_code := lpad((floor(random() * 90000000) + 10000000)::bigint::text, 8, '0');
        begin
          insert into public.member_codes(application_id, code) values (new.id, v_code);
          v_ok := true;
        exception when unique_violation then
          v_ok := false;
        end;
      end loop;
    end if;
  end if;
  return new;
end;
$$;

-- ---------- 2. 把现有码全部迁移为 8 位纯数字 ----------
do $$
declare
  r      record;
  v_code text;
  v_ok   boolean;
begin
  for r in select application_id from public.member_codes loop
    v_ok := false;
    while not v_ok loop
      v_code := lpad((floor(random() * 90000000) + 10000000)::bigint::text, 8, '0');
      begin
        update public.member_codes set code = v_code where application_id = r.application_id;
        v_ok := true;
      exception when unique_violation then
        v_ok := false;
      end;
    end loop;
  end loop;
end $$;

-- ---------- 3. 校验：全部 8 位数字 ----------
select
  count(*) as total,
  count(*) filter (where code ~ '^[0-9]{8}$') as numeric_codes,
  min(code) as sample_min,
  max(code) as sample_max
from public.member_codes;