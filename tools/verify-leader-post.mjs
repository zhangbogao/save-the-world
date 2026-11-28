/* ============================================================
   团长免昵称发言验收
   1. 团长登录后：发帖框不显示昵称输入
   2. 团长发帖成功，帖子带 👑 团长 标记
   3. 团长评论：评论区也不显示昵称输入
   4. 团长评论成功，带 👑 团长 标记
   5. 清理
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9356';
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

const POST = '团长免昵称测试 ' + Math.random().toString(36).slice(2, 6);
const CMT = '团长评论免昵称 ' + Math.random().toString(36).slice(2, 6);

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
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1100, deviceScaleFactor: 1, mobile: false });

async function goto(url, wait) {
  errors = [];
  await send('Page.navigate', { url });
  for (let i = 0; i < 90; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
  await sleep(wait || 1500);
}

/* 以团长身份登录 */
await goto(SITE + 'index.html');
await ev("localStorage.removeItem('sos-member'); sessionStorage.removeItem('sos-admin-session'); return 1");
await goto(SITE + 'index.html');
await ev("document.querySelector('.authBtn').click(); return 1");
await sleep(400);
await ev(`
  document.querySelector('.authPanel .authInput').value = ${JSON.stringify(prov.adminPassword)};
  document.querySelector('.authPanel .authSubmit').click();
  return 1;
`);
for (let i = 0; i < 60; i++) { await sleep(500); if (await ev("return !!sessionStorage.getItem('sos-admin-session')")) break; }
await sleep(2000);

/* 进入社区 */
await goto(SITE + 'community.html', 2500);

const ident = await ev("return document.getElementById('composerWho').textContent");
check('社区页识别为团长', ident.includes('团长'), ident.slice(0, 30));

const nickHidden = await ev("return document.getElementById('composerNick').hidden");
check('发帖框不显示昵称输入', nickHidden === true);

/* 团长发帖 */
await ev(`
  document.getElementById('composerBody').value = ${JSON.stringify(POST)};
  document.getElementById('composerSend').click();
  return 1;
`);
let posted = false;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  posted = await ev(`return document.getElementById('feed').textContent.includes(${JSON.stringify(POST)})`);
  if (posted) break;
}
check('团长发帖成功（未填昵称）', posted === true);

const hasLeaderBadge = await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  return card ? card.textContent.includes('👑 团长') : false;
`);
check('帖子显示 👑 团长 标记', hasLeaderBadge === true);

/* 展开评论 */
await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  card.querySelectorAll('.postAct')[1].click();
  return 1;
`);
let formReady = false;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  formReady = await ev(`
    const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
    return !!(card && card.querySelector('.cmtBox .cmtSend'));
  `);
  if (formReady) break;
}
check('评论框就绪', formReady === true);

const cmtNickHidden = await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  return card.querySelector('.cmtBox .cmtNick').hidden;
`);
check('评论区不显示昵称输入', cmtNickHidden === true);

/* 团长评论 */
await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  const box = card.querySelector('.cmtBox');
  box.querySelector('.cmtInput').value = ${JSON.stringify(CMT)};
  box.querySelector('.cmtSend').click();
  return 1;
`);
let cmtOk = false;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  cmtOk = await ev(`return document.getElementById('feed').textContent.includes(${JSON.stringify(CMT)})`);
  if (cmtOk) break;
}
check('团长评论成功（未填昵称）', cmtOk === true);

const cmtLeaderBadge = await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  const items = [...card.querySelectorAll('.cmtItem')];
  const hit = items.find(i => i.textContent.includes(${JSON.stringify(CMT)}));
  return hit ? hit.textContent.includes('👑 团长') : false;
`);
check('评论显示 👑 团长 标记', cmtLeaderBadge === true);

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(OUT, 'feature-leader-post-1280.png'), Buffer.from(shot.data, 'base64'));
console.log('  截图: feature-leader-post-1280.png');

/* 数据库校验 */
const rows = await (await fetch(`${SB}/rest/v1/posts?select=id,body,nick,by_leader&body=eq.${encodeURIComponent(POST)}`, { headers: H })).json();
check('数据库记录 by_leader = true', rows.length === 1 && rows[0].by_leader === true, JSON.stringify(rows[0] || {}));
check('昵称由服务端写为「团长」', rows[0] && rows[0].nick === '团长', rows[0] && rows[0].nick);

/* 清理 */
for (const r of rows) await fetch(`${SB}/rest/v1/posts?id=eq.${r.id}`, { method: 'DELETE', headers: H });
const left = await (await fetch(`${SB}/rest/v1/posts?select=id&body=eq.${encodeURIComponent(POST)}`, { headers: H })).json();
check('测试数据已清理', Array.isArray(left) && left.length === 0);

check('页面无脚本异常', errors.length === 0, errors.join(' | '));

await fetch(`${CDP}/json/close/${t.id}`).catch(() => {});
console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);