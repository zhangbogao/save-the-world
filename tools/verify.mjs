/* ============================================================
   SOS团 · 本地端到端自检（通过 Chrome DevTools Protocol 驱动 Edge）
   用法：
     1) 先启动静态服务器： python -m http.server 8788 --directory sos-site
     2) 再启动 Edge： msedge --headless=new --remote-debugging-port=9333 --user-data-dir=%TEMP%\sos-verify about:blank
     3) node tools/verify.mjs
   退出码 0 = 全部通过，1 = 有失败项
   ============================================================ */
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9333';
const BASE = process.env.SOS_BASE || 'http://127.0.0.1:8788/';

const results = [];
let failures = 0;

function check(name, ok, detail) {
  results.push({ name, ok, detail });
  if (!ok) failures++;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

class Session {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.errors = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push('exception: ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text));
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.errors.push('console.error: ' + msg.params.args.map(a => a.value ?? a.description).join(' '));
      }
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        this.errors.push('log: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', {
      expression: `(async () => { ${expr} })()`,
      awaitPromise: true,
      returnByValue: true
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
    return r.result.value;
  }
  async goto(url) {
    this.errors = [];
    await this.send('Page.navigate', { url });
    for (let i = 0; i < 100; i++) {
      await sleep(100);
      const st = await this.send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true });
      if (st.result.value === 'complete') break;
    }
    await sleep(400);
  }
}

async function openTab(url) {
  const res = await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const target = await res.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const s = new Session(ws);
  await s.send('Runtime.enable');
  await s.send('Log.enable');
  await s.send('Page.enable');
  await s.goto(url);
  return { session: s, targetId: target.id };
}

async function closeTab(targetId) {
  try { await fetch(`${CDP}/json/close/${targetId}`); } catch { /* ignore */ }
}

/* ---------------- 各页断言 ---------------- */

async function testIndex(s) {
  const pool = await s.eval("return document.getElementById('poolCount').textContent");
  check('首页：抽签语料计数 = 15', pool === '15', 'poolCount=' + pool);

  const visits = await s.eval("return document.querySelector('[data-visits]').textContent");
  check('首页：访问计数已渲染（8 位）', /^\d{8}$/.test(visits), 'visits=' + visits);

  const cur = await s.eval("return document.querySelector('.nav a[aria-current=\"page\"]')?.getAttribute('href')");
  check('首页：导航高亮 index.html', cur === 'index.html', 'current=' + cur);

  await s.eval("document.getElementById('drawBtn').click(); return 1");
  await sleep(1300);
  const drawn = await s.eval("return document.getElementById('drawResult').textContent");
  check('首页：抽签后可出结果', typeof drawn === 'string' && drawn.length > 8 && !drawn.startsWith('点击下方'), 'result=' + drawn);

  const theme = await s.eval("document.querySelector('[data-theme-toggle]').click(); return document.documentElement.dataset.theme");
  check('首页：主题切换生效', theme === 'light', 'theme=' + theme);
  const stored = await s.eval("return localStorage.getItem('sos-theme')");
  check('首页：主题写入 localStorage', stored === 'light', 'stored=' + stored);
  await s.eval("document.querySelector('[data-theme-toggle]').click(); return 1");

  const navLinks = await s.eval("return [...document.querySelectorAll('.nav a')].map(a => a.getAttribute('href'))");
  check('首页：四个导航入口齐全', ['members.html', 'activities.html', 'join.html'].every(h => navLinks.includes(h)), JSON.stringify(navLinks));

  check('首页：无脚本异常', s.errors.length === 0, s.errors.join(' | '));
}

async function testMembers(s) {
  const cards = await s.eval("return [...document.querySelectorAll('.mcard')].map(c => c.querySelector('p')?.textContent.trim() || '')");
  check('团员页：共 6 张卡片（含招募中）', cards.length === 6, 'count=' + cards.length);
  check('团员页：每张卡片都有正文', cards.every(t => t.length > 5), JSON.stringify(cards.map(t => t.length)));
  check('团员页：无脚本异常', s.errors.length === 0, s.errors.join(' | '));
}

async function testActivities(s) {
  const acts = await s.eval("return document.querySelectorAll('.act').length");
  check('活动页：5 条活动记录', acts === 5, 'count=' + acts);
  const shots = await s.eval("return document.querySelectorAll('.shot').length");
  check('活动页：6 个示意图块', shots === 6, 'count=' + shots);
  check('活动页：无脚本异常', s.errors.length === 0, s.errors.join(' | '));
}

async function testJoin(s) {
  const emptyText = await s.eval("return document.getElementById('list').textContent.trim()");
  check('入团页：空名簿提示', emptyText.includes('名簿还是空的'), JSON.stringify(emptyText));

  // 空名字提交
  await s.eval("document.getElementById('joinBtn').click(); return 1");
  await sleep(200);
  const err1 = await s.eval("return document.getElementById('nameErr').textContent");
  check('入团页：空名字被拦截', err1.includes('请先填写'), JSON.stringify(err1));

  // 正常提交
  await s.eval(`
    document.getElementById('fName').value = '测试团员';
    document.getElementById('fIdentity').value = '超能力者';
    document.getElementById('fReason').value = '想看看不可思议的事';
    document.getElementById('fReason').dispatchEvent(new Event('input'));
    document.getElementById('joinBtn').click();
    return 1;
  `);
  await sleep(300);
  const count = await s.eval("return document.getElementById('count').textContent");
  check('入团页：提交后计数 = 1', count.includes('1 份'), JSON.stringify(count));
  const rows = await s.eval("return document.querySelectorAll('#list .applicant').length");
  check('入团页：名簿出现 1 条', rows === 1, 'rows=' + rows);
  const stored = await s.eval("return JSON.parse(localStorage.getItem('sos-applicants') || '[]')");
  check('入团页：数据写入 localStorage', stored.length === 1 && stored[0].name === '测试团员', JSON.stringify(stored));

  // 重名拦截（提交成功后按钮有 1.4s 防连点，先等它恢复）
  await sleep(1500);
  await s.eval(`
    document.getElementById('fName').value = '测试团员';
    document.getElementById('joinBtn').click();
    return 1;
  `);
  await sleep(200);
  const err2 = await s.eval("return document.getElementById('nameErr').textContent");
  check('入团页：重名被拦截', err2.includes('已经有一位'), JSON.stringify(err2));

  // 删除
  await s.eval("document.querySelector('#list .applicant .del').click(); return 1");
  await sleep(200);
  const after = await s.eval("return document.getElementById('count').textContent");
  check('入团页：删除后计数 = 0', after.includes('0 份'), JSON.stringify(after));

  // 清空按钮两步确认
  await s.eval("document.getElementById('clearBtn').click(); return 1");
  const label = await s.eval("return document.getElementById('clearBtn').textContent");
  check('入团页：清空需二次确认', label.includes('再点一次'), JSON.stringify(label));

  check('入团页：无脚本异常', s.errors.length === 0, s.errors.join(' | '));
}

async function testAdminLocal(s) {
  const notice = await s.eval("return !document.getElementById('cfgNotice').hidden");
  const login = await s.eval("return !document.getElementById('loginBox').hidden");
  check('后台页：未配置时提示接入云端', notice === true && login === false, 'notice=' + notice + ' login=' + login);
  check('后台页：无脚本异常', s.errors.length === 0, s.errors.join(' | '));
}

/* ---------------- 主流程 ---------------- */

(async () => {
  const ver = await (await fetch(`${CDP}/json/version`)).json();
  console.log('浏览器:', ver.Browser);

  const index = await openTab(BASE + 'index.html');
  await testIndex(index.session);
  await closeTab(index.targetId);

  const members = await openTab(BASE + 'members.html');
  await testMembers(members.session);
  await closeTab(members.targetId);

  const acts = await openTab(BASE + 'activities.html');
  await testActivities(acts.session);
  await closeTab(acts.targetId);

  const join = await openTab(BASE + 'join.html');
  await testJoin(join.session);
  await closeTab(join.targetId);

  const admin = await openTab(BASE + 'admin.html');
  await testAdminLocal(admin.session);
  await closeTab(admin.targetId);

  const pad = (s, n) => s + ' '.repeat(Math.max(0, n - [...s].reduce((w, c) => w + (c.charCodeAt(0) > 255 ? 2 : 1), 0)));
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${pad(r.name, 34)} ${r.detail ?? ''}`);
  console.log(`\n${results.length - failures}/${results.length} 通过`);

  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error('自检脚本异常:', e);
  process.exit(2);
});