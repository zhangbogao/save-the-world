# 验收截图归档

本目录收录站点各阶段的验收截图，共 28 张、约 11.2 MB。

- `*-1280.png`：桌面视口（1280px）
- `*-390.png`：手机视口（390px）

页面整页截图由 [`tools/layout.mjs`](../../tools/layout.mjs) 生成，重新生成：

```powershell
$env:SOS_SHOTS="sos-site/docs/screenshots"; node sos-site/tools/layout.mjs
```

---

## 1. 页面整页截图（6 个页面 × 2 档视口）

| 文件 | 页面 | 视口 |
|---|---|---|
| `index-1280.png` / `index-390.png` | 首页：主视觉、打字机、抽签、团员速览、公告 | 桌面 / 手机 |
| `community-1280.png` / `community-390.png` | 社区广场：发帖、评论、点赞 | 桌面 / 手机 |
| `members-1280.png` / `members-390.png` | 团员名簿：团员档案 + 招募席位 | 桌面 / 手机 |
| `activities-1280.png` / `activities-390.png` | 活动记录：时间线 + 示意图块 | 桌面 / 手机 |
| `join-1280.png` / `join-390.png` | 入团申请：表单 + 公开名簿 | 桌面 / 手机 |
| `admin-1280.png` / `admin-390.png` | 团长后台：登录、待审/已通过/已驳回 | 桌面 / 手机 |

## 2. 云端模式（接真实 Supabase）

| 文件 | 内容 |
|---|---|
| `admin-cloud-1280.png` | 团长后台连真实 Supabase 后的待审列表 |
| `join-cloud-1280.png` | 申请页在云端模式下的提交表单 |
| `members-dynamic-1280.png` | 团员名簿由数据库记录动态渲染（非写死） |

## 3. 功能留档

| 文件 | 功能 | 相关提交 |
|---|---|---|
| `feature-annbar-1280.png` | 团长公告条：顶部公告，可关闭 | `8969f93` |
| `feature-cert-1280.png` | 团员证生成：弹窗预览 + 下载团员证 | `8969f93` |
| `feature-community-1280.png` | 社区广场：发帖 / 评论，团员认证标记 | `bde4fd1` |
| `feature-inline-review-1280.png` | 申请页内嵌待审列表，团长就地通过 / 驳回 | `3bb5b2e` |
| `feature-leader-1280.png` | 团长身份登录与站点级管理权限 | `3be0c96` |
| `feature-leader-post-1280.png` | 团长发言免昵称，带 👑 团长 标记 | `5cdd18c` |
| `feature-member-login-1280.png` | 团员身份登录：凭入团码发言并带认证标记 | `8749c88` |
| `feature-numeric-login-1280.png` | 数字口令登录 | `69e2650` |
| `feature-one-application-1280.png` | 一人一申请：数据库唯一索引 + RLS 强制限制 | `531624a` |
| `feature-unified-login-1280.png` | 顶栏统一登录，输入口令自动识别团长 / 团员 | `69e2650` |

## 4. 历史留档

| 文件 | 说明 |
|---|---|
| `index-final-1280.png` | 首页改版完成时的留档 |
| `index-rename-1280.png` | 站名改为 Save the World 后的首页 |
| `feature-chat-1280.png` | 闲聊室浮动聊天窗 —— 该功能已在 `bde4fd1` 下线，仅作历史留档 |
