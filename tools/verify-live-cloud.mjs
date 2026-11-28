/* ============================================================
   SOS团 · 真实 Supabase 线上验收（会写真实数据，结束后清理）
   环境变量：
     SOS_SITE   https://zhangbogao.github.io/save-the-world/
     SOS_SB     https://xxxx.supabase.co
     SOS_ANON   anon key
     SOS_ADMIN_EMAIL / SOS_ADMIN_PASS
     SOS_CDP    http://127.0.0.1:9341
   ============================================================ */
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9341';
const SITE = process.env.SOS_SITE || 'https://zhangbogao.github.io/save-the-world/';
const SB = process.env.SOS_SB;
const ANON = process.env.SOS_ANON;
const EMAIL = process.env.SOS_ADMIN_EMAIL;
const PASS = process.env.SOS_ADMIN_PASS;
const TEST_NAME = '验收测试-' + Math.random().toString(36).slice(2, 6);

if (!SB || !ANON || !EMAIL || !PASS) {
  console.error('缺少环境变量 SOS_SB / SOS_ANON / SOS_ADMIN_EMAIL / SOS_ADMIN_PASS');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, detail) {
  ok ? pass++ : fail++;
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
      expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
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
    await sleep(700);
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
const closeTab = (id) => fetch(`${CDP}/json/close/${id}`).catch(() => {});

const headers = (token, extra = {}) => ({
  apikey: ANON,
  Authorization: 'Bearer ' + (token || ANON),
  'Content-Type': 'application/json',
  ...extra
});

async function rest(path, options = {}) {
  const res = await fetch(`${SB}/rest/v1/${path}`, {
    method: options.method || 'GET',
    headers: headers(options.token, options.headers),
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${options.method || 'GET'} ${path} → ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

async function login() {
  const res = await fetch(`${SB}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASS })
  });
  const data = await res.json();
  if (!res.ok) throw new Error('管理员登录失败：' + (data.error_description || data.msg || res.status));
  return data.access_token;
}

(async () => {
  const token = await login();
  check('管理员 API 登录成功', !!token);

  /* 1. 公开提交 */
  const join = await openTab(SITE + 'join.html');
  const initialCount = await join.s.eval("return document.getElementById('count').textContent");
  check('公开页加载云端名簿', /已通过\s*\d+\s*位/.test(initialCount), initialCount.trim());

  await join.s.eval(`
    document.getElementById('fName').value = ${JSON.stringify(TEST_NAME)};
    document.getElementById('fIdentity').value = '未来人';
    document.getElementById('fReason').value = '自动验收，稍后清理';
    document.getElementById('joinBtn').click();
    return 1;
  `);
  // 到 Supabase 的往返可能较慢，轮询等待状态文案落地
  let st = '';
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    st = await join.s.eval("return document.getElementById('submitStatus').textContent");
    if (st.includes('等待团长审阅') || st.includes('失败')) break;
  }
  check('提交成功并提示待审', st.includes('等待团长审阅'), st);

  const pending = await rest('applications?select=id,name,status&name=eq.' + encodeURIComponent(TEST_NAME), { token });
  check('云端已存在该申请（pending）', pending.length === 1 && pending[0].status === 'pending', JSON.stringify(pending));
  const rowId = pending[0] && pending[0].id;

  const notPublic = await rest('applications?select=id&name=eq.' + encodeURIComponent(TEST_NAME));
  check('未通过前 anon 读不到', notPublic.length === 0, 'anon rows=' + notPublic.length);

  /* 2. 后台审批 */
  const admin = await openTab(SITE + 'admin.html');
  await admin.s.eval(`
    document.getElementById('aEmail').value = ${JSON.stringify(EMAIL)};
    document.getElementById('aPass').value = ${JSON.stringify(PASS)};
    document.getElementById('loginBtn').click();
    return 1;
  `);
  let loggedIn = false;
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    loggedIn = await admin.s.eval("return !document.getElementById('panelBox').hidden");
    if (loggedIn) break;
  }
  check('后台登录成功', loggedIn === true);
  let found = false;
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    found = await admin.s.eval(`return document.getElementById('adminList').textContent.includes(${JSON.stringify(TEST_NAME)})`);
    if (found) break;
  }
  check('后台能看到这条待审', found === true, TEST_NAME);

  const clicked = await admin.s.eval(`
    const card = [...document.querySelectorAll('.adminRow')].find(c => c.textContent.includes(${JSON.stringify(TEST_NAME)}));
    if (!card) return false;
    const btn = [...card.querySelectorAll('.btn')].find(b => b.textContent.trim() === '通过');
    if (!btn) return false;
    btn.click();
    return true;
  `);
  check('点击「通过」', clicked === true);
  let after = [];
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    after = await rest('applications?select=status&id=eq.' + rowId, { token });
    if (after.length === 1 && after[0].status === 'approved') break;
  }
  check('数据库状态 = approved', after.length === 1 && after[0].status === 'approved', JSON.stringify(after));

  const pub = await rest('applications?select=name,status&id=eq.' + rowId);
  check('anon 现在能读到（已通过）', pub.length === 1, 'anon rows=' + pub.length);

  /* 3. 公开页回显 */
  const join2 = await openTab(SITE + 'join.html');
  let listText = '';
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    listText = await join2.s.eval("return document.getElementById('list').textContent");
    if (listText.includes(TEST_NAME)) break;
  }
  check('公开名簿显示该团员', listText.includes(TEST_NAME), TEST_NAME);

  /* 4. 清理 */
  await rest('applications?id=eq.' + rowId, { method: 'DELETE', token });
  const gone = await rest('applications?select=id&id=eq.' + rowId, { token });
  check('测试数据已清理', gone.length === 0);

  check('入团页无脚本异常', join.s.errors.length === 0, join.s.errors.join(' | '));
  check('后台页无脚本异常', admin.s.errors.length === 0, admin.s.errors.join(' | '));

  await closeTab(join.id); await closeTab(join2.id); await closeTab(admin.id);
  console.log(`\n${pass}/${pass + fail} 通过  （测试名：${TEST_NAME}）`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('验收异常：', e.message); process.exit(2); });