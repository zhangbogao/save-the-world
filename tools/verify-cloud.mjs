/* ============================================================
   SOS团 · 云端模式端到端自检（对 mock-supabase 跑）
   前置：
     1) node tools/mock-supabase.mjs                    （端口 9999）
     2) python -m http.server 8789 --directory <测试副本>  （config 指向 9999）
     3) msedge --headless=new --remote-debugging-port=9337 ...
   用法：node tools/verify-cloud.mjs
   ============================================================ */
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9337';
const BASE = process.env.SOS_BASE || 'http://127.0.0.1:8789/';
const API = process.env.SOS_API || 'http://127.0.0.1:9999';
const ANON = 'mock-anon-key-0123456789abcdef0123456789abcdef';
const ADMIN = { email: 'admin@sos.test', password: 'sos-test-pass' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let done = 0, failed = 0;

function check(name, ok, detail) {
  if (ok) done++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  → ' + detail : ''}`);
}

class Session {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(m.error.message)) : resolve(m.result);
        return;
      }
      if (m.method === 'Runtime.exceptionThrown') {
        this.errors.push('exception: ' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text));
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        this.errors.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
      }
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
        this.errors.push('log: ' + m.params.entry.text);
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
    await sleep(600);
  }
}

async function openTab(url) {
  const res = await fetch(`${CDP}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const target = await res.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, bad) => {
    ws.addEventListener('open', ok, { once: true });
    ws.addEventListener('error', bad, { once: true });
  });
  const s = new Session(ws);
  await s.send('Runtime.enable');
  await s.send('Log.enable');
  await s.send('Page.enable');
  await s.goto(url);
  return { s, id: target.id };
}

async function closeTab(id) {
  try { await fetch(`${CDP}/json/close/${id}`); } catch { /* ignore */ }
}

/* ---------------- 直接查 mock 数据库 ---------------- */
async function adminToken() {
  const res = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON },
    body: JSON.stringify(ADMIN)
  });
  if (!res.ok) throw new Error('管理员登录失败：' + res.status);
  return (await res.json()).access_token;
}

async function rows(token) {
  const res = await fetch(`${API}/rest/v1/applications?select=id,name,status&order=created_at.desc`, {
    headers: { apikey: ANON, Authorization: 'Bearer ' + token }
  });
  if (!res.ok) throw new Error('读取 applications 失败：' + res.status);
  return res.json();
}

(async () => {
  const token = await adminToken();
  check('mock 管理员登录', !!token);

  /* ---------- 1. 公开页初始状态 ---------- */
  const join1 = await openTab(BASE + 'join.html');
  const count0 = await join1.s.eval("return document.getElementById('count').textContent");
  check('公开页初始：已通过 0 位', count0.includes('已通过 0 位'), count0);
  const note = await join1.s.eval("return document.getElementById('modeNote').textContent");
  check('公开页提示已切换为待审队列', note.includes('待审'), note.slice(0, 24) + '…');
  const localToolsHidden = await join1.s.eval("return document.getElementById('localTools').hidden");
  check('云端模式隐藏本机清空按钮', localToolsHidden === true);
  const exportHidden = await join1.s.eval("return document.getElementById('exportBtn').hidden");
  check('云端模式隐藏导出按钮', exportHidden === true);

  /* ---------- 2. 提交申请 ---------- */
  await join1.s.eval(`
    document.getElementById('fName').value = '云端团员A';
    document.getElementById('fIdentity').value = '超能力者';
    document.getElementById('fReason').value = '想看看不可思议的事';
    document.getElementById('joinBtn').click();
    return 1;
  `);
  await sleep(900);
  const statusText = await join1.s.eval("return document.getElementById('submitStatus').textContent");
  check('提交后提示等待审阅', statusText.includes('等待团长审阅'), statusText);

  let db = await rows(token);
  check('mock 数据库收到 1 条 pending', db.length === 1 && db[0].status === 'pending', JSON.stringify(db.map((r) => r.name + ':' + r.status)));

  const approvedVisible = await join1.s.eval("return document.getElementById('count').textContent");
  check('未通过前不出现在公开名簿', approvedVisible.includes('已通过 0 位'), approvedVisible);
  check('公开页无脚本异常', join1.s.errors.length === 0, join1.s.errors.join(' | '));

  /* ---------- 3. 后台登录 ---------- */
  const admin = await openTab(BASE + 'admin.html');
  const loginVisible = await admin.s.eval("return !document.getElementById('loginBox').hidden");
  check('后台初始显示登录框', loginVisible === true);

  await admin.s.eval(`
    document.getElementById('aEmail').value = 'admin@sos.test';
    document.getElementById('aPass').value = 'wrong-password';
    document.getElementById('loginBtn').click();
    return 1;
  `);
  await sleep(800);
  const badLogin = await admin.s.eval("return document.getElementById('loginErr').textContent");
  check('错误密码被拒绝', badLogin.includes('不正确'), badLogin);
  admin.s.errors = []; // 预期内的 401/400 网络日志不计入异常

  await admin.s.eval(`
    document.getElementById('aPass').value = 'sos-test-pass';
    document.getElementById('loginBtn').click();
    return 1;
  `);
  await sleep(1200);
  const panelVisible = await admin.s.eval("return !document.getElementById('panelBox').hidden");
  check('正确密码登录后进入后台', panelVisible === true);
  const who = await admin.s.eval("return document.getElementById('whoami').textContent");
  check('后台显示当前管理员', who.includes('admin@sos.test'), who);

  const pendingCnt = await admin.s.eval("return document.getElementById('cntPending').textContent");
  check('后台待审计数 = 1', pendingCnt.trim() === '1', pendingCnt);
  const listText = await admin.s.eval("return document.getElementById('adminList').textContent");
  check('后台列表含该申请人', listText.includes('云端团员A'), listText.slice(0, 40) + '…');

  /* ---------- 4. 审批通过 ---------- */
  const clicked = await admin.s.eval(`
    const btns = [...document.querySelectorAll('#adminList .btn')];
    const ok = btns.find(b => b.textContent.trim() === '通过');
    if (!ok) return false;
    ok.click();
    return true;
  `);
  check('后台存在「通过」按钮', clicked === true);
  await sleep(1200);

  db = await rows(token);
  check('审批后数据库状态 = approved', db.length === 1 && db[0].status === 'approved', JSON.stringify(db.map((r) => r.name + ':' + r.status)));
  const pendingAfter = await admin.s.eval("return document.getElementById('cntPending').textContent");
  const approvedAfter = await admin.s.eval("return document.getElementById('cntApproved').textContent");
  check('后台计数迁移：待审 0 / 已通过 1', pendingAfter.trim() === '0' && approvedAfter.trim() === '1', pendingAfter + '/' + approvedAfter);
  check('后台无脚本异常', admin.s.errors.length === 0, admin.s.errors.join(' | '));

  /* ---------- 5. 公开页看到已通过 ---------- */
  const join2 = await openTab(BASE + 'join.html');
  await sleep(500);
  const count1 = await join2.s.eval("return document.getElementById('count').textContent");
  const list1 = await join2.s.eval("return document.getElementById('list').textContent");
  check('公开名簿已显示 1 位团员', count1.includes('已通过 1 位'), count1);
  check('公开名簿含名字与身份', list1.includes('云端团员A') && list1.includes('超能力者'), list1.slice(0, 50) + '…');

  /* ---------- 6. 重名拦截 ---------- */
  await join2.s.eval(`
    document.getElementById('fName').value = '云端团员A';
    document.getElementById('joinBtn').click();
    return 1;
  `);
  await sleep(400);
  const dupErr = await join2.s.eval("return document.getElementById('nameErr').textContent");
  check('重名申请被拦截', dupErr.includes('已经有一位'), dupErr);

  /* ---------- 7. 蜜罐拦截 ---------- */
  await join2.s.eval(`
    document.getElementById('fName').value = '机器人X';
    document.getElementById('fWebsite').value = 'https://spam.example';
    document.getElementById('joinBtn').click();
    return 1;
  `);
  await sleep(600);
  db = await rows(token);
  check('蜜罐命中不入库', db.length === 1, 'rows=' + db.length);

  /* ---------- 8. 退出登录 ---------- */
  await admin.s.eval("document.getElementById('logoutBtn').click(); return 1");
  await sleep(700);
  const backToLogin = await admin.s.eval("return !document.getElementById('loginBox').hidden");
  check('退出后回到登录框', backToLogin === true);
  const tokenGone = await admin.s.eval("return sessionStorage.getItem('sos-admin-session')");
  check('退出后会话已清除', tokenGone === null, String(tokenGone));

  await closeTab(join1.id);
  await closeTab(join2.id);
  await closeTab(admin.id);

  console.log(`\n${done}/${done + failed} 通过`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('自检异常:', e);
  process.exit(2);
});