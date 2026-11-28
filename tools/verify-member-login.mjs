/* ============================================================
   团员身份登录验收
   1. 后台能读到入团码
   2. 错误码登录被拒
   3. 正确码登录成功，发言带 member 标记
   4. 访客无法冒用团员昵称
   5. 退出后回到访客态
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9334';
const SITE = process.env.SOS_SITE || 'http://127.0.0.1:8788/';
const SB = prov.projectUrl, ANON = prov.anonKey;
const OUT = process.env.SOS_SHOTS || path.join(ROOT, '..', 'sos-site-shots');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  → ' + d : ''}`); };

/* ---------- 取一个真实团员及其入团码 ---------- */
const auth = await (await fetch(`${SB}/auth/v1/token?grant_type=password`, {
  method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: prov.adminEmail, password: prov.adminPassword })
})).json();
const token = auth.access_token;
const H = { apikey: ANON, Authorization: 'Bearer ' + token };

const apps = await (await fetch(`${SB}/rest/v1/applications?select=id,name,identity&status=eq.approved&limit=5`, { headers: H })).json();
const codes = await (await fetch(`${SB}/rest/v1/member_codes?select=application_id,code&limit=500`, { headers: H })).json();
const codeMap = {};
codes.forEach((c) => { codeMap[c.application_id] = c.code; });
const target = apps.find((a) => codeMap[a.id]);
if (!target) { console.error('数据库里没有带码的团员，先跑 schema-member-login.sql'); process.exit(2); }
console.log(`测试团员：${target.name}（${target.identity}）  码=${codeMap[target.id]}`);

/* ---------- 访客视角：读不到码表 ---------- */
const anonCodes = await fetch(`${SB}/rest/v1/member_codes?select=code`, {
  headers: { apikey: ANON, Authorization: 'Bearer ' + ANON }
});
check('匿名读不到入团码表', !anonCodes.ok, 'HTTP ' + anonCodes.status);

/* ---------- CDP ---------- */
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
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: SITE + 'index.html' });
for (let i = 0; i < 90; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
await sleep(1200);
await ev("localStorage.removeItem('sos-member'); localStorage.removeItem('sos-chat-last'); sessionStorage.setItem('sos-chat-open','1'); return 1");
await send('Page.reload');
for (let i = 0; i < 90; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
await sleep(1500);

/* ---------- 打开面板 ---------- */
await ev("if (document.querySelector('.chatPanel').hidden) document.querySelector('.chatBtn').click(); return 1");
await sleep(800);

const guestVisible = await ev("return !document.querySelector('.chatGuestBox').hidden");
check('默认是访客态（显示昵称输入）', guestVisible === true);

/* ---------- 错误入团码 ---------- */
await ev("document.querySelector('.chatLoginLink').click(); return 1"); // 团员登录
await sleep(300);
const loginShown = await ev("return !document.querySelector('.chatLoginForm').hidden");
check('点「团员登录」出现登录表单', loginShown === true);

await ev(`
  document.querySelector('.chatLoginForm .chatNick').value = 'WRONGCODE';
  document.querySelector('.chatLoginBtn').click();
  return 1;
`);
await sleep(1500);
const badMsg = await ev("return document.querySelector('.chatLoginForm .chatStatus').textContent");
check('错误的入团码被拒绝', badMsg.includes('不正确'), badMsg);

/* ---------- 正确入团码（只需码，不用昵称） ---------- */
await ev(`
  document.querySelector('.chatLoginForm .chatNick').value = ${JSON.stringify(codeMap[target.id])};
  document.querySelector('.chatLoginBtn').click();
  return 1;
`);
let loggedIn = false;
for (let i = 0; i < 30; i++) {
  await sleep(400);
  loggedIn = await ev("return !document.querySelector('.chatMemberBar').hidden");
  if (loggedIn) break;
}
check('正确入团码登录成功', loggedIn === true);

const memberName = await ev("return document.querySelector('.chatMemberName').textContent");
check('状态条显示团员昵称', memberName.includes(target.name), memberName);

const guestHidden = await ev("return document.querySelector('.chatGuestBox').hidden");
check('登录后隐藏昵称输入框', guestHidden === true);

/* ---------- 团员发言 ---------- */
const MSG = '团员发言测试 ' + Math.random().toString(36).slice(2, 6);
await ev(`
  document.querySelector('.chatInput').value = ${JSON.stringify(MSG)};
  document.querySelector('.chatSendBtn').click();
  return 1;
`);
let sent = false;
for (let i = 0; i < 30; i++) {
  await sleep(400);
  const s = await ev("return document.querySelector('.chatFootStatus').textContent");
  if (s.includes('已发送')) { sent = true; break; }
  if (s.includes('失败') || s.includes('不正确')) break;
}
check('团员发言成功（无需输入昵称）', sent === true);

let hasBadge = false;
for (let i = 0; i < 30; i++) {
  await sleep(400);
  hasBadge = await ev("return document.querySelector('.chatList').textContent.includes('✓ 团员')");
  if (hasBadge) break;
}
check('消息带「✓ 团员」认证标记', hasBadge === true);

/* ---------- 数据库校验 ---------- */
const rows = await (await fetch(`${SB}/rest/v1/messages?select=id,nick,body,member_id&body=eq.${encodeURIComponent(MSG)}`, {
  headers: H
})).json();
check('数据库记录带 member_id', Array.isArray(rows) && rows.length === 1 && !!rows[0].member_id, JSON.stringify(rows[0] || {}));
check('服务端盖章的昵称正确', rows[0] && rows[0].nick === target.name, rows[0] && rows[0].nick);

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(OUT, 'feature-member-login-1280.png'), Buffer.from(shot.data, 'base64'));
console.log('  截图: feature-member-login-1280.png');

/* ---------- 访客不能冒用团员昵称 ---------- */
const spoof = await fetch(`${SB}/rest/v1/messages`, {
  method: 'POST',
  headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
  body: JSON.stringify({ nick: target.name, body: '冒名测试', visible: true })
});
check('访客无法冒用团员昵称发言', !spoof.ok, 'HTTP ' + spoof.status);

/* ---------- 退出 ---------- */
await ev("document.querySelector('.chatLogout').click(); return 1");
await sleep(400);
const backToGuest = await ev("return !document.querySelector('.chatGuestBox').hidden && document.querySelector('.chatMemberBar').hidden");
check('退出后回到访客态', backToGuest === true);

const saved = await ev("return localStorage.getItem('sos-member')");
check('退出后本地会话已清除', saved === null, String(saved));

/* ---------- 清理 ---------- */
for (const r of rows) {
  await fetch(`${SB}/rest/v1/messages?id=eq.${r.id}`, { method: 'DELETE', headers: H });
}
const left = await (await fetch(`${SB}/rest/v1/messages?select=id&body=eq.${encodeURIComponent(MSG)}`, { headers: H })).json();
check('测试消息已清理', Array.isArray(left) && left.length === 0);

check('页面无脚本异常', errors.length === 0, errors.join(' | '));

await fetch(`${CDP}/json/close/${t.id}`).catch(() => {});
console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);