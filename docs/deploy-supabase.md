# 把站点接到 Supabase：真实收申请 + 团长审批

目标：访客提交的申请进入云端待审队列，只有你在 `admin.html` 登录并点「通过」后，才会出现在公开名簿。

全程约 15 分钟，免费额度足够（500 MB 数据库 / 50,000 月活）。

---

## 0. 你现在处在哪种模式

| `assets/config.js` 状态 | 行为 |
|---|---|
| `supabaseUrl` / `supabaseAnonKey` 为空 | **本机模式**：写 localStorage，只有自己浏览器可见（当前线上就是这状态） |
| 两个值都填好 | **云端模式**：提交进 Supabase，`join.html` 只展示已通过的人，`admin.html` 可审批 |

切换不需要改任何页面代码，只改这一个配置文件。

---

## 1. 创建 Supabase 项目

1. 打开 <https://supabase.com> → 注册 / 登录 → **New project**
2. Name 随意（如 `sos-site`），Database Password 自己保存好，Region 建议 **Southeast Asia (Singapore)** 或 **Tokyo**
3. 等 1–2 分钟项目初始化完成
4. 记下 **Project URL**：`Project Settings → API → Project URL`，形如 `https://abcdefghijk.supabase.co`

## 2. 建表与权限（执行 SQL）

1. 左侧 **SQL Editor → New query**
2. 把仓库里的 [`supabase/schema.sql`](../supabase/schema.sql) 整段粘进去 → **Run**
3. 期望结果：
   - `public.applications`、`public.admins` 两张表，`row_security = true`
   - 最后两条自检查询返回策略列表
4. 把最后那段注释打开、换成**你的登录邮箱**再执行一次：

```sql
insert into public.admins(email) values ('you@example.com')
  on conflict (email) do nothing;
```

> `admins` 表开了 RLS 但**故意没有任何 policy**，所以 anon key 读不到它；只有 `is_admin()`（security definer）能查。这是整套权限的支点。

## 3. 创建管理员账号

1. **Authentication → Users → Add user → Create new user**
2. Email = 第 2 步写进 `admins` 的那个邮箱，Password 自定义（至少 6 位）→ 勾选 **Auto Confirm User**
3. 建议同时关闭公开注册：**Authentication → Sign In / Providers → Email** → 关掉 **Enable email signups**
   （即使不关，注册出来的账号也不在 `admins` 名单里，读写全部被 RLS 拒绝）

## 4. 填入前端配置

打开 `assets/config.js`：

```js
window.SOS_CONFIG = {
  supabaseUrl: 'https://abcdefghijk.supabase.co',   // ← 第 1 步的 Project URL
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6...' // ← Project Settings → API → anon public
};
```

`anon public` key 放在前端是**设计允许**的：它只代表"匿名访客"身份，能做什么完全由 RLS 决定。

⚠️ **绝对不要**把 `service_role` key 写进任何前端文件——它绕过所有 RLS。

## 5. 发布并验证

```powershell
git add .
git commit -m "接入 Supabase：云端收申请 + 团长审批后台"
git push origin main
```

等 GitHub Pages 刷新（1–2 分钟）后按顺序验证：

1. 打开 `join.html` → 顶部说明应变成「申请会进入待审队列」
2. 填名字提交 → 出现「已提交，等待团长审阅。」
3. 此时刷新页面，**公开名簿里看不到自己**（还没通过）✅
4. 打开 `admin.html` → 用第 3 步的邮箱密码登录
5. 「待审」页签出现刚才的申请 → 点 **通过**
6. 回到 `join.html` → 名字出现在公开名簿，计数变成「已通过 1 位团员」✅
7. 再试一次同名提交 → 被「名簿里已经有一位」拦下 ✅

## 6. 数据与接口一览

表 `public.applications`：

| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid | 主键 |
| name | text | 1–20 字（数据库 check 约束） |
| identity | text | 普通人类 / 外星人 / 未来人 / 超能力者 / 异世界人 |
| reason | text | ≤120 字，可空 |
| status | text | `pending` / `approved` / `rejected` |
| created_at | timestamptz | 提交时间 |
| reviewed_at | timestamptz | 审批时间 |

前端用的接口（`assets/backend.js` 封装，无 SDK 依赖）：

| 动作 | 请求 | 权限 |
|---|---|---|
| 提交申请 | `POST /rest/v1/applications` | anon，只能写 pending |
| 公开名簿 | `GET /rest/v1/applications?status=eq.approved` | anon，只能读到 approved |
| 登录 | `POST /auth/v1/token?grant_type=password` | 邮箱密码 |
| 待审列表 | `GET /rest/v1/applications`（带登录 token） | 仅 `admins` 名单 |
| 通过 / 驳回 | `PATCH /rest/v1/applications?id=eq.<id>` | 仅 `admins` 名单 |

## 7. 安全清单

- [x] 两张表都开 RLS，没有例外
- [x] anon 只能 insert 且 `status` 必须为 pending（无法自己给自己盖章）
- [x] anon 只能 select `approved`，待审 / 驳回的数据不对外
- [x] 审批权限绑定 `admins` 邮箱白名单，不是"登录即可"
- [x] `service_role` 只存在于服务端，前端只有 anon key
- [x] 前端蜜罐字段拦简单脚本提交
- [ ] 如被刷得厉害，再开 Supabase Captcha（Authentication → Attack Protection）或加 Cloudflare Turnstile
- [ ] 建议给 `applications` 加一条定时清理：把 `rejected` 满 90 天的记录删掉

## 8. 常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| 提交报「new row violates row-level security policy」 | `status` 不是 pending，或表上策略没建成功 | 重跑 `schema.sql` 第 5 节 |
| 提交报 401 / `JWT 无效` | `supabaseAnonKey` 填错或用了 `service_role` | 换成 anon public key |
| 后台登录成功但列表 401/403 | 登录邮箱不在 `admins` 表 | `insert into public.admins(email) values (...)` |
| 公开名簿一直为空 | 审批没成功，或 anon 的 select 策略缺失 | 在 Supabase Table Editor 看 `status` 是否为 `approved` |
| `admin.html` 一直显示「尚未连接云端」 | `config.js` 没被部署（缓存）或值为空 | 强刷；确认 `git status` 里 `assets/config.js` 已提交 |
| 登录总是「邮箱或密码不正确」 | 用户未 Auto Confirm，或密码错 | Authentication → Users 里确认已确认状态 |

## 9. 回滚

把 `assets/config.js` 两个值清空并推送，站点立刻回到本机模式，云端数据仍在 Supabase 里不动。