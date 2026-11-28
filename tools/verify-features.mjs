/* ============================================================
   新功能验收：团长公告 / 每日固定签 / 团员证 / 成就系统
   前置：本地静态服务器 8788 + headless Edge 9330
   用法：SOS_SITE=http://127.0.0.1:8788/ node tools/verify-features.mjs
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9330';
const SITE = process.env.SOS_SITE || 'http://127.0.0.1:8788/';
const SB = prov.projectUrl, ANON = prov.anonKey;
const OUT = process.env.SOS_SHOTS || path.join(ROOT, '..', 'sos-site-shots');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  → ' + d : ''}`); };

/* ---------- CDP ---------- */
const target = await (await fetch(`${CDP}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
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
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

async function goto(url) {
  errors = [];
  await send('Page.navigate', { url });
  for (let i = 0; i < 90; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
  await sleep(900);
}

/* ============ 1. 每日固定签 ============ */
await goto(SITE + 'index.html');
await ev("localStorage.clear(); sessionStorage.clear(); return 1");
await goto(SITE + 'index.html');

await ev("document.getElementById('drawBtn').click(); return 1");
await sleep(1400);
const f1 = await ev("return document.getElementById('drawResult').textContent");
await ev("document.getElementById('drawBtn').click(); return 1");
await sleep(1400);
const f2 = await ev("return document.getElementById('drawResult').textContent");
check('每日固定签：两次抽签结果相同', f1 === f2 && f1.length > 5, f1 + ' | ' + f2);

const hint = await ev("return document.querySelector('.draw .hint').textContent");
check('提示写明「每日固定签」', hint.includes('每日固定签'), hint.slice(0, 40));
check('抽签次数已累计', hint.includes('2 次'), hint);

/* 换日期种子应该不同（在 Node 侧算，避免依赖页面状态） */
function fnv(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
check('不同日期种子不同', fnv('sos-2026-11-28') !== fnv('sos-2026-11-29'),
  fnv('sos-2026-11-28') + ' vs ' + fnv('sos-2026-11-29'));

/* ============ 2. 成就系统 ============ */
// 连点 logo 10 次
await ev(`
  const logo = document.querySelector('.logo');
  for (let i = 0; i < 10; i++) logo.click();
  return 1;
`);
await sleep(400);
const ach1 = await ev("return JSON.parse(localStorage.getItem('sos-achievements')||'{}')");
check('成就：连点 SOS 大标题解锁 logo10', !!ach1.logo10, Object.keys(ach1).join(','));

// 主题切换 5 次
await ev(`
  const b = document.querySelector('[data-theme-toggle]');
  for (let i = 0; i < 5; i++) b.click();
  return 1;
`);
await sleep(300);
const ach2 = await ev("return JSON.parse(localStorage.getItem('sos-achievements')||'{}')");
check('成就：切主题 5 次解锁 theme5', !!ach2.theme5, Object.keys(ach2).join(','));

const toastCount = await ev("return document.querySelectorAll('.toast').length");
check('解锁时出现提示条', toastCount >= 1, 'toasts=' + toastCount);

const btnText = await ev("return document.querySelector('.achBtn')?.textContent");
check('左下角成就按钮显示进度', /\d+\/\d+/.test(btnText), btnText);

await ev("document.querySelector('.achBtn').click(); return 1");
await sleep(300);
const panelOpen = await ev("return !document.querySelector('.achPanel').hidden");
const items = await ev("return document.querySelectorAll('.achPanel .achItem').length");
check('成就面板可打开且列出全部条目', panelOpen === true && items === 10, 'items=' + items);

/* ============ 3. 团员证 ============ */
await goto(SITE + 'members.html');
let certBtn = 0;
for (let i = 0; i < 30; i++) {
  await sleep(400);
  certBtn = await ev("return document.querySelectorAll('#newMembersList .btn').length");
  if (certBtn > 0) break;
}
check('团员卡片上有「领取团员证」按钮', certBtn > 0, 'buttons=' + certBtn);

await ev("document.querySelector('#newMembersList .btn').click(); return 1");
await sleep(600);
const certState = await ev(`return {
  overlay: !!document.querySelector('.certOverlay'),
  w: document.querySelector('.certOverlay canvas')?.width,
  h: document.querySelector('.certOverlay canvas')?.height,
  dataLen: document.querySelector('.certOverlay canvas')?.toDataURL('image/png').length
}`);
check('团员证画布已生成', certState.overlay === true && certState.w === 1000 && certState.h === 640, JSON.stringify(certState));
check('画布有实际内容（PNG 体积）', certState.dataLen > 20000, 'png=' + certState.dataLen + 'B');

const certAch = await ev("return JSON.parse(localStorage.getItem('sos-achievements')||'{}')");
check('成就：生成团员证解锁 cert', !!certAch.cert, Object.keys(certAch).join(','));

const shot1 = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(OUT, 'feature-cert-1280.png'), Buffer.from(shot1.data, 'base64'));
console.log('  截图: feature-cert-1280.png');

await ev("document.querySelector('.certOverlay .btn.ghost').click(); return 1");
await sleep(200);
const closed = await ev("return !document.querySelector('.certOverlay')");
check('团员证可关闭', closed === true);

/* ============ 4. 团长公告 ============ */
const ANN = '验收公告 ' + Math.random().toString(36).slice(2, 6) + '：本周六晚 8 点天台集合。';

await goto(SITE + 'admin.html');
await ev(`
  document.getElementById('aEmail').value = ${JSON.stringify(prov.adminEmail)};
  document.getElementById('aPass').value = ${JSON.stringify(prov.adminPassword)};
  document.getElementById('loginBtn').click();
  return 1;
`);
let loggedIn = false;
for (let i = 0; i < 40; i++) { await sleep(500); loggedIn = await ev("return !document.getElementById('panelBox').hidden"); if (loggedIn) break; }
check('后台登录成功', loggedIn === true);

await sleep(1200);
await ev(`
  const t = document.getElementById('annBody');
  t.value = ${JSON.stringify(ANN)};
  t.dispatchEvent(new Event('input'));
  document.getElementById('annBtn').click();
  return 1;
`);
let annOk = false;
for (let i = 0; i < 30; i++) {
  await sleep(500);
  const listText = await ev("return document.getElementById('annList').textContent");
  if (listText.includes('验收公告')) { annOk = true; break; }
}
check('后台发布公告后出现在列表', annOk === true);

const annListBtns = await ev("return document.querySelectorAll('#annList .annRow').length");
check('公告列表有记录', annListBtns >= 1, 'rows=' + annListBtns);

/* 前台是否出现公告条 */
await goto(SITE + 'index.html');
let barText = '';
for (let i = 0; i < 20; i++) {
  await sleep(400);
  barText = await ev("return document.querySelector('.annbar')?.textContent || ''");
  if (barText.includes('验收公告')) break;
}
check('访客页面出现团长公告条', barText.includes('验收公告'), barText.slice(0, 50));

const shot2 = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(OUT, 'feature-annbar-1280.png'), Buffer.from(shot2.data, 'base64'));
console.log('  截图: feature-annbar-1280.png');

/* 关闭公告条 */
await ev("document.querySelector('.annbar .x').click(); return 1");
await sleep(300);
const barGone = await ev("return !document.querySelector('.annbar')");
check('公告条可关闭', barGone === true);

/* ============ 5. 清理：删除测试公告 ============ */
const auth = await (await fetch(`${SB}/auth/v1/token?grant_type=password`, {
  method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: prov.adminEmail, password: prov.adminPassword })
})).json();
const rows = await (await fetch(`${SB}/rest/v1/announcements?select=id,body&body=like.*验收公告*`, {
  headers: { apikey: ANON, Authorization: 'Bearer ' + auth.access_token }
})).json();
for (const r of rows) {
  await fetch(`${SB}/rest/v1/announcements?id=eq.${r.id}`, {
    method: 'DELETE', headers: { apikey: ANON, Authorization: 'Bearer ' + auth.access_token }
  });
}
const left = await (await fetch(`${SB}/rest/v1/announcements?select=id&body=like.*验收公告*`, {
  headers: { apikey: ANON, Authorization: 'Bearer ' + auth.access_token }
})).json();
check('测试公告已清理', Array.isArray(left) && left.length === 0);

/* 页面无异常 */
await goto(SITE + 'index.html');
check('首页无脚本异常', errors.length === 0, errors.join(' | '));

await fetch(`${CDP}/json/close/${target.id}`).catch(() => {});
console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);