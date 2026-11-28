/* ============================================================
   访客身份 + 一人一申请 验收
   1. 自动匿名登录拿到身份
   2. 提交成功，写入 user_id
   3. 同一身份第二次提交被数据库拒绝
   4. 页面显示"已提交待审"，表单隐藏
   5. 清掉身份（模拟换人）后可再提交一次
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9341';
const SITE = process.env.SOS_SITE || 'http://127.0.0.1:8788/';
const SB = prov.projectUrl, ANON = prov.anonKey;
const OUT = process.env.SOS_SHOTS || path.join(ROOT, '..', 'sos-site-shots');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  → ' + d : ''}`); };

const adminAuth = await (await fetch(`${SB}/auth/v1/token?grant_type=password`, {
  method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: prov.adminEmail, password: prov.adminPassword })
})).json();
const H = { apikey: ANON, Authorization: 'Bearer ' + adminAuth.access_token, 'Content-Type': 'application/json' };

const NAME = '防刷测试' + Math.random().toString(36).slice(2, 5);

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
await send('Page.navigate', { url: SITE + 'join.html' });
for (let i = 0; i < 90; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
await sleep(1500);

/* 清掉旧身份，模拟全新访客 */
await ev("localStorage.removeItem('sos-user-session'); localStorage.removeItem('sos-my-apps'); return 1");
await send('Page.reload');
for (let i = 0; i < 90; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
await sleep(2500);

/* 1. 自动匿名登录 */
let session = null;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  session = await ev("return localStorage.getItem('sos-user-session')");
  if (session) break;
}
check('自动获得访客身份（无需填邮箱）', !!session);
const parsed = session ? JSON.parse(session) : null;
check('身份含 user_id', !!(parsed && parsed.user_id), parsed && parsed.user_id);

/* 2. 提交 */
await ev(`
  document.getElementById('fName').value = ${JSON.stringify(NAME)};
  document.getElementById('fIdentity').value = '未来人';
  document.getElementById('fReason').value = '防重复提交测试';
  document.getElementById('joinBtn').click();
  return 1;
`);
let submitted = false;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  const s = await ev("return document.getElementById('submitStatus').textContent");
  if (s.includes('已提交') || s.includes('已经提交')) { submitted = true; break; }
}
check('提交成功', submitted === true);

const rows = await (await fetch(`${SB}/rest/v1/applications?select=id,name,status,user_id&name=eq.${encodeURIComponent(NAME)}`, { headers: H })).json();
check('数据库记录已写入 user_id', rows.length === 1 && !!rows[0].user_id, JSON.stringify(rows[0] || {}));
const appId = rows[0] && rows[0].id;

/* 3. 页面显示"已提交待审"且表单隐藏 */
await send('Page.reload');
for (let i = 0; i < 90; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
let stateShown = false;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  stateShown = await ev("return !document.getElementById('myStateBox').hidden");
  if (stateShown) break;
}
check('刷新后显示「我的申请状态」', stateShown === true);
const stateText = await ev("return document.getElementById('myState').textContent");
check('状态文案为等待审阅', stateText.includes('等待团长审阅'), stateText.slice(0, 40));
const formHidden = await ev("return document.getElementById('joinForm').hidden");
check('表单已隐藏（防止重复提交）', formHidden === true);

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(OUT, 'feature-one-application-1280.png'), Buffer.from(shot.data, 'base64'));
console.log('  截图: feature-one-application-1280.png');

/* 4. 用同一身份直接调 API 再提交，应被唯一索引拒绝 */
const userId = parsed.user_id;
const dupRes = await fetch(`${SB}/rest/v1/applications`, {
  method: 'POST',
  headers: { apikey: ANON, Authorization: 'Bearer ' + parsed.access_token, 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: NAME + 'B', identity: '外星人', reason: '重复提交', status: 'pending', user_id: userId })
});
const dupText = await dupRes.text();
check('同一身份二次提交被数据库拒绝', !dupRes.ok, 'HTTP ' + dupRes.status + ' ' + dupText.slice(0, 90));

/* 5. 未登录（纯 anon）不能直接提交 */
const anonPost = await fetch(`${SB}/rest/v1/applications`, {
  method: 'POST',
  headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: '匿名绕过测试', identity: '外星人', reason: 'x', status: 'pending' })
});
check('未登录身份无法直接提交', !anonPost.ok, 'HTTP ' + anonPost.status);

/* 清理 */
if (appId) await fetch(`${SB}/rest/v1/applications?id=eq.${appId}`, { method: 'DELETE', headers: H });
// 清理：删主记录，再按名字兜底过滤（避免中文 like 编码问题）
if (appId) await fetch(`${SB}/rest/v1/applications?id=eq.${appId}`, { method: 'DELETE', headers: H });
const allRows = await (await fetch(`${SB}/rest/v1/applications?select=id,name`, { headers: H })).json();
const leftovers = (allRows || []).filter(r => r.name && (r.name.indexOf('防刷测试') !== -1 || r.name.indexOf('匿名绕过') !== -1));
for (const r of leftovers) {
  await fetch(`${SB}/rest/v1/applications?id=eq.${r.id}`, { method: 'DELETE', headers: H });
}
const allRows2 = await (await fetch(`${SB}/rest/v1/applications?select=id,name`, { headers: H })).json();
const left = (allRows2 || []).filter(r => r.name && (r.name.indexOf('防刷测试') !== -1 || r.name.indexOf('匿名绕过') !== -1));
check('测试数据已清理', left.length === 0, '剩余=' + left.length);

check('页面无脚本异常', errors.length === 0, errors.join(' | '));

await fetch(`${CDP}/json/close/${t.id}`).catch(() => {});
console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);
