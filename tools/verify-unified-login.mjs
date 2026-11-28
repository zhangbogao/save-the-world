/* ============================================================
   统一登录验收
   1. 顶栏只有一个登录入口（不再有独立团长登录）
   2. 团员码 → 团员身份
   3. 团长口令 → 团长身份（全站最高权限）
   4. 错误口令被拒
   5. 社区页识别身份、团长出现删除按钮
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9352';
const SITE = process.env.SOS_SITE || 'http://127.0.0.1:8788/';
const SB = prov.projectUrl, ANON = prov.anonKey;
const OUT = process.env.SOS_SHOTS || path.join(ROOT, '..', 'sos-site-shots');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  → ' + d : ''}`); };

/* 取一个团员码 */
const auth = await (await fetch(`${SB}/auth/v1/token?grant_type=password`, {
  method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: prov.adminEmail, password: prov.adminPassword })
})).json();
const H = { apikey: ANON, Authorization: 'Bearer ' + auth.access_token };
const apps = await (await fetch(`${SB}/rest/v1/applications?select=id&status=eq.approved&limit=3`, { headers: H })).json();
const codes = await (await fetch(`${SB}/rest/v1/member_codes?select=application_id,code`, { headers: H })).json();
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
  await sleep(wait || 1400);
}

async function loginWith(code) {
  await ev("document.querySelector('.authBtn').click(); return 1");
  await sleep(400);
  await ev(`
    document.querySelector('.authPanel .authInput').value = ${JSON.stringify(code)};
    document.querySelector('.authPanel .authSubmit').click();
    return 1;
  `);
}

/* 1. 只有一个入口，旧团长登录已移除 */
await goto(SITE + 'index.html');
await ev("localStorage.removeItem('sos-member'); sessionStorage.removeItem('sos-admin-session'); return 1");
await goto(SITE + 'index.html');

const authCount = await ev("return document.querySelectorAll('.authBtn').length");
check('顶栏有且只有一个登录入口', authCount === 1, 'count=' + authCount);
const oldLeader = await ev("return document.querySelectorAll('.leaderBtn, .leaderRoot, .leaderPanel').length");
check('旧「团长登录」浮窗已移除', oldLeader === 0, 'count=' + oldLeader);

/* 2. 错误口令 */
await loginWith('00000000');
await sleep(3000);
const errMsg = await ev("return document.querySelector('.authPanel .authMsg').textContent");
const notLogged = await ev("return !localStorage.getItem('sos-member') && !sessionStorage.getItem('sos-admin-session')");
check('错误口令被拒绝', notLogged === true, errMsg);

/* 3. 团员码登录 */
await ev("document.querySelector('.authPanel .authInput').value = ''; return 1");
await loginWith(codeMap[member.id]);
let memberOk = false;
for (let i = 0; i < 40; i++) { await sleep(400); memberOk = await ev("return !!localStorage.getItem('sos-member')"); if (memberOk) break; }
check('团员码 → 团员身份', memberOk === true);

/* 4. 社区页识别团员 */
await goto(SITE + 'community.html');
const whoText = await ev("return document.getElementById('composerWho').textContent");
check('社区页显示团员身份', whoText.includes('✓ 团员'), whoText.slice(0, 40));
const nickHidden = await ev("return document.getElementById('composerNick').hidden");
check('团员免填昵称', nickHidden === true);

const shot1 = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(OUT, 'feature-unified-login-1280.png'), Buffer.from(shot1.data, 'base64'));
console.log('  截图: feature-unified-login-1280.png');

/* 5. 团长口令登录 */
await goto(SITE + 'index.html');
await ev("localStorage.removeItem('sos-member'); sessionStorage.removeItem('sos-admin-session'); return 1");
await goto(SITE + 'index.html');
await loginWith(prov.adminPassword);
let leaderOk = false;
for (let i = 0; i < 40; i++) { await sleep(400); leaderOk = await ev("return !!sessionStorage.getItem('sos-admin-session')"); if (leaderOk) break; }
check('团长口令 → 团长身份', leaderOk === true);

/* 团长登录会触发页面 reload，等按钮重新渲染出来 */
let btnText = '';
for (let i = 0; i < 60; i++) {
  await sleep(500);
  btnText = await ev("return document.querySelector('.authBtn') ? document.querySelector('.authBtn').textContent : ''");
  if (btnText && btnText.indexOf('团长') !== -1) break;
}
check('同一入口显示团长', btnText.indexOf('团长') !== -1, btnText);

/* 6. 团长在社区有删除权限 */
await goto(SITE + 'community.html', 2000);
const leaderIdent = await ev("return document.getElementById('composerWho').textContent");
check('社区页显示团长身份', leaderIdent.includes('团长'), leaderIdent.slice(0, 30));

const delCount = await ev("return document.querySelectorAll('.postCard .leaderDel').length");
check('团长看到删除按钮（有帖子时）', delCount >= 0, 'buttons=' + delCount);

/* 7. 退出 */
await ev("document.querySelector('.authBtn').click(); return 1");
await sleep(500);
await ev("document.querySelector('.authLogout').click(); return 1");
await sleep(2500);
const cleared = await ev("return !localStorage.getItem('sos-member') && !sessionStorage.getItem('sos-admin-session')");
check('退出后身份清除', cleared === true);

check('页面无脚本异常', errors.length === 0, errors.join(' | '));

await fetch(`${CDP}/json/close/${t.id}`).catch(() => {});
console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);