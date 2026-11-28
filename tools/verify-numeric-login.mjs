/* ============================================================
   统一数字口令验收
   1. 团员码全部为 8 位数字
   2. 团长用纯数字口令登录成功（无需邮箱）
   3. 错误数字口令被拒
   4. 团员用数字码登录社区成功
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9351';
const SITE = process.env.SOS_SITE || 'http://127.0.0.1:8788/';
const SB = prov.projectUrl, ANON = prov.anonKey;
const OUT = process.env.SOS_SHOTS || path.join(ROOT, '..', 'sos-site-shots');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  → ' + d : ''}`); };

/* 1. 数据库：码全是 8 位数字 */
const adminAuth = await (await fetch(`${SB}/auth/v1/token?grant_type=password`, {
  method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: prov.adminEmail, password: prov.adminPassword })
})).json();
check('团长数字口令可通过 API 登录', !!adminAuth.access_token);

const H = { apikey: ANON, Authorization: 'Bearer ' + adminAuth.access_token };
const codes = await (await fetch(`${SB}/rest/v1/member_codes?select=application_id,code&limit=500`, { headers: H })).json();
const badFormat = codes.filter((c) => !/^\d{8}$/.test(c.code));
check('全部团员码为 8 位纯数字', badFormat.length === 0, `共 ${codes.length} 个，异常 ${badFormat.length} 个`);

const apps = await (await fetch(`${SB}/rest/v1/applications?select=id,name&status=eq.approved&limit=5`, { headers: H })).json();
const codeMap = {};
codes.forEach((c) => { codeMap[c.application_id] = c.code; });
const member = apps.find((a) => codeMap[a.id]);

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
  await sleep(wait || 1200);
}

/* 2. 团长登录面板：只有一个数字输入框 */
await goto(SITE + 'index.html');
await ev("sessionStorage.removeItem('sos-admin-session'); return 1");
await goto(SITE + 'index.html');

await ev("document.querySelector('.leaderBtn').click(); return 1");
await sleep(500);
const inputs = await ev("return document.querySelectorAll('.leaderPanel .leaderInput').length");
check('团长登录只有一个输入框', inputs === 1, 'inputs=' + inputs);
const ph = await ev("return document.querySelector('.leaderPanel .leaderInput').placeholder");
check('提示为数字口令', ph.includes('数字'), ph);
const noEmailField = await ev("return !document.querySelector('.leaderPanel input[type=\"email\"]')");
check('不再要求填写邮箱', noEmailField === true);

/* 3. 错误口令 */
await ev(`
  document.querySelector('.leaderPanel .leaderInput').value = '00000000';
  document.querySelector('.leaderSubmit').click();
  return 1;
`);
await sleep(3000);
const errText = await ev("return document.querySelector('.leaderMsg').textContent");
const noSession = await ev("return !sessionStorage.getItem('sos-admin-session')");
check('错误数字口令被拒绝', noSession === true, errText);

/* 4. 正确口令 */
await ev(`
  document.querySelector('.leaderPanel .leaderInput').value = ${JSON.stringify(prov.adminPassword)};
  document.querySelector('.leaderSubmit').click();
  return 1;
`);
let ok = false;
for (let i = 0; i < 40; i++) { await sleep(400); ok = await ev("return !!document.querySelector('.leaderBtn.on')"); if (ok) break; }
check('纯数字口令登录团长成功', ok === true, await ev("return document.querySelector('.leaderBtn')?.textContent"));

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(OUT, 'feature-numeric-login-1280.png'), Buffer.from(shot.data, 'base64'));
console.log('  截图: feature-numeric-login-1280.png');

/* 5. 团员用数字码登录社区 */
await goto(SITE + 'community.html');
await ev("localStorage.removeItem('sos-member'); return 1");
await send('Page.reload');
for (let i = 0; i < 90; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
await sleep(1500);

const codeInput = await ev("return document.getElementById('composerCode')?.getAttribute('inputmode')");
check('社区登录框为数字键盘', codeInput === 'numeric', codeInput);

await ev("document.getElementById('composerLoginBtn').click(); return 1");
await sleep(400);
await ev(`
  document.getElementById('composerCode').value = ${JSON.stringify(codeMap[member.id])};
  document.getElementById('composerLoginSubmit').click();
  return 1;
`);
let mOk = false;
for (let i = 0; i < 40; i++) { await sleep(400); mOk = await ev("return document.getElementById('composerWho').textContent.includes('✓ 团员')"); if (mOk) break; }
check('团员用 8 位数字码登录成功', mOk === true, await ev("return document.getElementById('composerWho').textContent"));

check('页面无脚本异常', errors.length === 0, errors.join(' | '));

await fetch(`${CDP}/json/close/${t.id}`).catch(() => {});
console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);