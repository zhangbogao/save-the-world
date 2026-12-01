# SOS团 · 让世界变得更热闹的凉宫春日团

同人致敬静态站点，纯 HTML/CSS/JS，无构建步骤、无外部依赖。
线上地址：<https://zhangbogao.github.io/save-the-world/>

两种运行模式，切换只改 `assets/config.js` 一个文件：

| 模式 | 触发条件 | 申请数据 | 审批 |
|---|---|---|---|
| 本机模式 | `config.js` 留空 | 访客自己的 localStorage | 无 |
| **云端模式** | 填入 Supabase 项目地址 + anon key | Supabase 数据库 | `admin.html` 登录后通过/驳回 |

> 云端模式的完整搭建步骤见 [`docs/deploy-supabase.md`](docs/deploy-supabase.md)，建表 SQL 见 [`supabase/schema.sql`](supabase/schema.sql)。

---

## 1. 目录结构

```
sos-site/
├─ index.html            首页：主视觉、打字机、抽签、团员速览、公告
├─ members.html          团员名簿：5 位团员档案 + 招募席位
├─ activities.html       活动记录：时间线 + CSS 示意图块
├─ join.html             入团申请：表单、公开名簿（只显示已通过）
├─ admin.html            团长后台：登录、待审/已通过/已驳回、通过/驳回/撤下
├─ assets/
│  ├─ style.css          全站样式（双主题变量、后台与状态组件、响应式）
│  ├─ config.js          ★ 后端开关：Supabase URL + anon key（留空=本机模式）
│  ├─ backend.js         Supabase REST 封装（提交、公开名簿、登录、审批）
│  ├─ common.js          主题切换、点击炸星星、访问计数、导航高亮
│  └─ join.js            申请页逻辑（本机 / 云端双模式）
├─ supabase/
│  └─ schema.sql         建表 + RLS 策略 + admins 白名单 + 自检查询
├─ docs/
│  ├─ deploy-supabase.md 云端接入步骤、接口表、安全清单、排错
│  └─ screenshots/       28 张验收截图 + 索引（见 screenshots/README.md）
├─ tools/
│  ├─ verify.mjs         本机模式功能自检（23 项）
│  ├─ verify-cloud.mjs   云端模式全流程自检（25 项）
│  ├─ mock-supabase.mjs  本地模拟 Supabase（自检用，勿部署）
│  └─ layout.mjs         布局越界自检 + 整页截图
└─ archive/
   └─ index-v1.html      改版前的单页版本（仅存档）
```

---

## 2. 本地预览

```powershell
python -m http.server 8788 --directory sos-site
# 打开 http://127.0.0.1:8788/index.html
```

不要直接双击 `file://` 打开：localStorage 与跨页会话在 file 协议下行为不一致。

部署：

```powershell
git add .
git commit -m "说明本次改动"
git push origin main
```

GitHub Pages 从 `main` 根目录发布，约 1 分钟生效（CDN 缓存最长约 10 分钟）。

---

## 3. 云端模式怎么工作

```
访客 join.html ──POST(anon)──▶ applications(status=pending)
                                     │
                          RLS：anon 只能读 approved
                                     ▼
团长 admin.html ──登录──▶ 待审列表 ──PATCH──▶ status=approved
                                     │
                                     ▼
                          公开名簿（所有人可见）
```

- **写**：anon 只能插 `pending`，`status` 由数据库策略强制，前端改不了
- **读**：anon 的 select 策略只放行 `approved`，待审与驳回的记录对外不可见
- **审**：只有 `admins` 表里的邮箱登录后，`is_admin()` 返回 true，才放行读写全部
- **登录态**：`sessionStorage`，关掉标签页即失效；过期自动用 refresh token 续期一次

前端没有引入 `supabase-js`，`assets/backend.js` 用原生 `fetch` 直接调 PostgREST 与 Auth，约 200 行，便于审计。

---

## 4. 自检

### 4.1 本机模式（23 项）

```powershell
python -m http.server 8788 --directory sos-site
msedge --headless=new --remote-debugging-port=9338 --user-data-dir=%TEMP%\sos-reg about:blank
$env:SOS_CDP="http://127.0.0.1:9338"; node sos-site/tools/verify.mjs
```

### 4.2 云端模式（25 项，对 mock 跑）

```powershell
# 1) 造一个 config 指向 mock 的副本
copy-item sos-site $env:TEMP\sos-cloud-site -recurse
#    把 assets/config.js 写成 url=http://127.0.0.1:9999、anon=mock-anon-key-...

# 2) 起 mock Supabase 与静态服务器
node sos-site/tools/mock-supabase.mjs
python -m http.server 8789 --directory $env:TEMP\sos-cloud-site

# 3) 起无头浏览器并跑断言
msedge --headless=new --remote-debugging-port=9337 --user-data-dir=%TEMP%\sos-cloud about:blank
$env:SOS_CDP="http://127.0.0.1:9337"; $env:SOS_BASE="http://127.0.0.1:8789/"
node sos-site/tools/verify-cloud.mjs
```

mock 的账号：`admin@sos.test` / `sos-test-pass`。

覆盖流程：初始空名簿 → 提交进 pending → 未通过不公开 → 错误密码被拒 → 登录 → 待审计数 → 点通过 → 数据库状态 → 公开名簿出现 → 重名拦截 → 蜜罐拦截 → 退出清会话。

### 4.3 布局

```powershell
$env:SOS_SHOTS="sos-site-shots"; node sos-site/tools/layout.mjs
```

当前结果：本机模式 23/23、云端模式 25/25、布局 10/10 无横向越界（1280 与 390 两档，含 `admin.html`）。

截图已归档到 [`docs/screenshots/`](docs/screenshots/README.md)（28 张，约 11.2 MB），索引里按「页面整页 / 云端模式 / 功能留档 / 历史留档」分组。想让 `layout.mjs` 直接覆写归档目录：

```powershell
$env:SOS_SHOTS="sos-site/docs/screenshots"; node sos-site/tools/layout.mjs
```

---

## 5. 数据存放位置

| 数据 | 本机模式 | 云端模式 |
|---|---|---|
| 入团申请 | `localStorage['sos-applicants']` | `applications` 表 |
| 本机提交记录（防重名提示） | — | `localStorage['sos-my-apps']` |
| 管理员会话 | — | `sessionStorage['sos-admin-session']` |
| 主题 | `localStorage['sos-theme']` | 同左 |
| 访问计数 | `localStorage['sos-visits']`（按会话计） | 同左 |

---

## 6. 「页面全是 0 / 按钮没反应」排查表

| 现象 | 原因 | 处理 |
|---|---|---|
| 「共 0 种可能」「00000000」「已收到 0 份」同时出现，抽签无反应 | 页面在**不执行 JavaScript** 的环境里被渲染（纯文本抓取、截图服务、部分 AI 预览器、阅读模式） | 用真实浏览器打开 |
| 只看到「共 0 种可能」，其余正常 | 抽签那段 `<script>` 被截断或改坏 | F12 → Console 看 `Uncaught SyntaxError` |
| 数字正常但刷新清零 | 无痕窗口 / 浏览器禁用本地存储 | 换普通窗口 |
| 计数一直是 1 | 按**会话**计数，同标签页刷新不累加 | 关标签页重开 |
| 子页 404 | 只推了 `index.html` | 确认 `members/activities/join/admin` 与 `assets/` 都在 `main` 上 |
| 白底无样式 | `assets/style.css` 路径或大小写不匹配 | 检查文件位置 |
| 提交后没反应、后台连不上 | `config.js` 填错，或 Supabase 策略没建 | 见 `docs/deploy-supabase.md` 第 8 节 |
| `admin.html` 一直显示「尚未连接云端」 | `config.js` 为空或被缓存 | 强刷；确认已提交部署 |

最快的定位方式：F12 → Console。有红色报错就不是「局部加载」，而是脚本在某一环断了。

---

## 7. 版权

同人致敬作品，与《凉宫春日的忧郁》官方及版权方无关联。页面未引用任何官方图片、字体或音频资源。