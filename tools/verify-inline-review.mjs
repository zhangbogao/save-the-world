/* ============================================================
   团长内嵌审核验收
   1. 普通访客看不到「待审申请」
   2. 团长登录后，申请页自动出现待审列表
   3. 点「通过」→ 数据库 status=approved，名簿立即出现
   4. 清理
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9354';
const SITE = process.env.SOS_SITE || 'http://127.0.0.1:8788/';
const SB = prov.projectUrl, ANON = prov.anonKey;
const OUT = process.env.SOS_SHOTS || path.join(ROOT, '..', 'sos-site-shots');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  → ' + d : ''}`); };

const NAME = '内嵌审核测试' + Math.random().toString(36).slice(2, 4);

/* 管理员 token */
const adminAuth = await (await fetch(`${SB}/auth/v1/token?grant_type=password`, {
  method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: prov.adminEmail, password: prov.adminPassword })
})).json();
const H = { apikey: ANON, Authorization: 'Bearer ' + adminAuth.access_token, 'Content-Type': 'application/json' };

/* 造一条待审申请（用匿名身份创建，模拟真实访客） */
const anonSession = await (await fetch(`${SB}/auth/v1/signup`, {
  method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ data: {}, gotrue_meta_security: {} })
})).json();
const visitorToken = anonSession.access_token;
const visitorId = anonSession.user.id;
const created = await (await fetch(`${SB}/rest/v1/applications`, {
  method: 'POST',
  headers: { apikey: ANON, Authorization: 'Bearer ' + visitorToken, 'Content-Type': 'application/json', Prefer: 'return=representation' },
  body: JSON.stringify({ name: NAME, identity: '超能力者', reason: '内嵌审核测试', status: 'pending', user_id: visitorId })
})).json();
const appId = Array.isArray(created) ? created[0]?.id : null;
check('测试申请已创建（pending）', !!appId, appId || JSON.stringify(created).slice(0, 120));

/* CDP */
const t = await (await fetch(`${CDP}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', bad, { once: true }); });
let sid = 0; const pend = new Map(); let errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
});
const send = (method, params = {}) => new Promise((res) => { const i = ++sid; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
  return r.result.value;
};
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });

async function goto(url, wait) {
  errors = [];
  await send('Page.navigate', { url });
  for (let i = 0; i < 90; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
  await sleep(wait || 1500);
}

/* 1. 未登录：看不到审核区 */
await goto(SITE + 'join.html');
await ev("localStorage.removeItem('sos-member'); sessionStorage.removeItem('sos-admin-session'); return 1");
await goto(SITE + 'join.html');
const hiddenForGuest = await ev("return document.getElementById('reviewSection').hidden");
check('未登录看不到待审申请', hiddenForGuest === true);

/* 2. 团长登录 */
await ev("document.querySelector('.authBtn').click(); return 1");
await sleep(400);
await ev(`
  document.querySelector('.authPanel .authInput').value = ${JSON.stringify(prov.adminPassword)};
  document.querySelector('.authPanel .authSubmit').click();
  return 1;
`);
for (let i = 0; i < 60; i++) { await sleep(500); if (await ev("return !!sessionStorage.getItem('sos-admin-session')")) break; }

/* 团长登录会 reload，等页面和审核区就绪 */
let visible = false;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  visible = await ev("return document.getElementById('reviewSection') && !document.getElementById('reviewSection').hidden");
  if (visible) break;
}
check('团长登录后自动出现待审区', visible === true);

/* 3. 列表里有这条申请 */
let hasRow = false;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  hasRow = await ev(`return document.getElementById('reviewList').textContent.includes(${JSON.stringify(NAME)})`);
  if (hasRow) break;
}
check('待审列表显示该申请', hasRow === true);

const countText = await ev("return document.getElementById('reviewCount').textContent");
check('待审计数显示', /\d+ 份待审/.test(countText), countText);

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(OUT, 'feature-inline-review-1280.png'), Buffer.from(shot.data, 'base64'));
console.log('  截图: feature-inline-review-1280.png');

/* 4. 点通过 */
const clicked = await ev(`
  const card = [...document.querySelectorAll('.reviewCard')].find(c => c.textContent.includes(${JSON.stringify(NAME)}));
  if (!card) return false;
  const btn = [...card.querySelectorAll('.btn')].find(b => b.textContent.trim() === '通过');
  if (!btn) return false;
  btn.click();
  return true;
`);
check('点到了「通过」按钮', clicked === true);

let approved = false;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  const st = await ev(`return document.getElementById('reviewMsg').textContent`);
  if (st.includes('已通过')) { approved = true; break; }
}
check('界面提示已通过', approved === true, await ev("return document.getElementById('reviewMsg').textContent"));

/* 5. 数据库状态 + 名簿出现 */
const dbRow = await (await fetch(`${SB}/rest/v1/applications?select=status&id=eq.${appId}`, { headers: H })).json();
check('数据库状态 = approved', dbRow[0] && dbRow[0].status === 'approved', JSON.stringify(dbRow));

let inRoster = false;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  inRoster = await ev(`return document.getElementById('list').textContent.includes(${JSON.stringify(NAME)})`);
  if (inRoster) break;
}
check('通过后立刻出现在公开名簿', inRoster === true);

/* 6. 清理 */
await fetch(`${SB}/rest/v1/applications?id=eq.${appId}`, { method: 'DELETE', headers: H });
const left = await (await fetch(`${SB}/rest/v1/applications?select=id&id=eq.${appId}`, { headers: H })).json();
check('测试数据已清理', Array.isArray(left) && left.length === 0);

check('页面无脚本异常', errors.length === 0, errors.join(' | '));

await fetch(`${CDP}/json/close/${t.id}`).catch(() => {});
console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);