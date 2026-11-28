# SOS团 · 让世界变得更热闹的凉宫春日团

同人致敬静态站点，纯 HTML/CSS/JS，无构建步骤、无后端、无外部依赖。
线上地址：<https://zhangbogao.github.io/sos-site/>

---

## 1. 目录结构

```
sos-site/
├─ index.html            首页：主视觉、打字机台词、今日不可思议抽签、团员速览、团内公告
├─ members.html          团员名簿：5 位团员档案 + 1 个招募中席位
├─ activities.html       活动记录：5 条时间线 + 6 个 CSS 示意图块
├─ join.html             入团申请：表单、名簿、删除、导出 JSON、清空
├─ assets/
│  ├─ style.css          全站共享样式（双主题变量、响应式）
│  ├─ common.js          主题切换、点击炸星星、访问计数、导航高亮
│  └─ join.js            入团申请的读写、校验、导出、清空
├─ tools/
│  ├─ verify.mjs         端到端功能自检（CDP 驱动 Edge，23 项断言）
│  └─ layout.mjs         布局越界自检 + 整页截图
└─ archive/
   └─ index-v1.html      改版前的单页版本（仅存档，不参与线上导航）
```

线上部署只依赖前 4 项；`tools/`、`archive/` 不会被页面引用。

---

## 2. 本地预览

```powershell
# 任意静态服务器均可，不要直接双击 file:// 打开（localStorage 在 file:// 下行为不一致）
python -m http.server 8788 --directory sos-site
# 浏览器打开 http://127.0.0.1:8788/index.html
```

部署（推送到 GitHub Pages 的 main 分支根目录）：

```powershell
git add .
git commit -m "站点改版：多页结构 + 入团表单增强"
git push origin main
# 约 1 分钟后自动生效
```

---

## 3. v1 → v2 改了什么

| 项目 | v1（单页） | v2 |
|---|---|---|
| 页面 | 1 个 `index.html`（23.6 KB，样式脚本全内联） | 4 个页面 + 共享 `style.css` / `common.js` |
| 导航 | 无（只有页脚文字） | 吸顶导航栏，当前页高亮，移动端可横向滚动 |
| 主题 | 切换后刷新即丢，只在当前页有效 | 写入 `sos-theme`，全站跨页面保持 |
| 访问计数 | 每次刷新 +1，切页面不计 | 按浏览器会话计一次，切换页面不重复累加 |
| 团员 | 卡片点击展开，详情藏在 `data-detail` | 独立名簿页，标题、职务、档案、关键词、台词全部可见，无需点击 |
| 入团申请 | 只能看最近 8 条，无法删除、无法导出 | 全部可看，逐条删除，导出 JSON，清空需二次确认，重名拦截，120 字计数 |
| 空状态 | 提交前名簿空白 | 显示「名簿还是空的」提示 |
| 图标 | 无 favicon（控制台 404） | 内联 SVG 星星 favicon |
| 无障碍 | 卡片是 `div`，只能鼠标点 | 全站语义标签、`aria-current`、按钮可键盘操作、`aria-label` |
| 后端 | 无 | 无（仍为纯静态，数据仅存本机） |

### 关于「第 5 张卡片缺 data-detail」的复核结论

上一轮我说「5 张团员卡里有 1 张没写 `data-detail`」，**这个结论是错的**。
实测：`class="member` 匹配到 6 处，是因为 `.members` 容器也被同一正则匹配进去；5 张卡片本身都有 `data-detail`。v1 的展开逻辑没有这个缺陷。
v2 之所以仍改掉展开交互，只是因为它对触屏和键盘不友好，不是因为修 bug。

---

## 4. v1 是怎么实现的（原站原理）

单文件、全部内联，脚本按 7 个 IIFE 分段，互不依赖：

1. **主题切换**：`:root[data-theme="dark"|"light"]` 各定义一套 CSS 变量（`--bg1/--card/--yellow` 等），切换只改 `<html data-theme>`，颜色由变量自动重算；选择存 `localStorage['sos-theme']`。
2. **点击炸星星**：`document` 上监听 `click`，排除 `input/textarea/select/button`，在鼠标位置生成 6 个 `span.spark`，用 CSS 自定义属性 `--dx/--dy/--rot` 配合 `@keyframes` 飞散，950 ms 后移除。
3. **打字机**：`setTimeout` 递归，逐字加 1、退格减 2，5 句台词循环，末尾淡入下一句。
4. **抽签**：15 条语料写死在数组里，点击后 `setInterval` 每 70 ms 随机闪 9 次，最后定格并加 `★` 前缀；`poolCount` 由 `pool.length` 写入——**这就是「共 0 种可能」的真相**：`0` 是 HTML 里的占位符，脚本没跑才是 0。
5. **团员展开**：把 `data-detail` 写进 `.more`，点击 `.member` 切换 `.open`，靠 `max-height` 过渡。
6. **入团申请**：`localStorage['sos-applicants']` 存数组，`render()` 倒序取前 8 条，全部用 `textContent`/`createElement` 构造 DOM（天然防 XSS）。
7. **访问计数**：`localStorage['sos-visits']` 每次载入 +1，`padStart(8, '0')` 补零。

v2 保留了这个设计语言（夜空、霓虹黄/粉/青、跑马灯、抽签），把样式与公共逻辑抽出来复用，并补上页面级功能。

---

## 5. 「页面全是 0 / 按钮没反应」排查表

| 现象 | 原因 | 处理 |
|---|---|---|
| 「共 0 种可能」「00000000」「已收到 0 份」同时出现，抽签无反应，打字机不动 | 页面在**不执行 JavaScript** 的环境里被渲染：纯文本抓取、截图服务、AI 预览器、阅读模式 | 用真实浏览器打开；或在 URL 前加 `view-source:` 之外的正常访问方式 |
| 只看到「共 0 种可能」，其余正常 | `index.html` 里抽签那段 `<script>` 被截断或删改 | 查看开发者工具 Console 是否报 `Uncaught SyntaxError` |
| 数字正常但刷新后清零 | 用了无痕/隐私窗口，或浏览器禁用了本地存储 | 换普通窗口；`join.js` 会提示「浏览器存储不可用」 |
| 计数一直是 1 | v2 按**会话**计数（`sessionStorage` 标记），同一标签页多次刷新不累加 | 关闭标签页后重新打开才会 +1 |
| 团员页 / 活动页 404 | 只部署了 `index.html` | 确认 `members.html`、`activities.html`、`join.html`、`assets/` 一并推送 |
| 样式全丢（白底无排版） | `assets/style.css` 路径或大小写不匹配 | 检查文件是否在 `assets/` 下、文件名全小写 |
| 中文乱码 | 服务器未声明 UTF-8 | 页面已带 `<meta charset="UTF-8">`；确认文件以 UTF-8 无 BOM 保存 |

最快的定位方式：F12 → Console。只要那里有红色报错，站点就不是「局部加载」，而是脚本在某一环断了。

---

## 6. 自检工具

需要 Node 22+（内置 `WebSocket`）与 Edge / Chrome：

```powershell
# 终端 1：静态服务器
python -m http.server 8788 --directory sos-site

# 终端 2：无头浏览器（调试端口 9333）
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless=new --disable-gpu `
  --remote-debugging-port=9333 --user-data-dir="$env:TEMP\sos-verify" about:blank

# 终端 3：功能断言（23 项）
node sos-site/tools/verify.mjs

# 布局越界检查 + 整页截图（桌面 1280 / 移动 390）
$env:SOS_SHOTS="sos-site-shots"; node sos-site/tools/layout.mjs
```

当前结果：功能 23/23 通过，布局 8/8 无横向越界。

---

## 7. 版权

同人致敬作品，与《凉宫春日的忧郁》官方及版权方无关联。页面未引用任何官方图片、字体或音频资源。