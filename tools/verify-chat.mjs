/* ============================================================
   闲聊室验收：发送 / 轮询 / 多端可见 / 后台删除
   前置：本地 8788 + headless Edge 9332
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9332';
const SITE = process.env.SOS_SITE || 'http://127.0.0.1:8788/';
const SB = prov.projectUrl, ANON = prov.anonKey;
const OUT = process.env.SOS_SHOTS || path.join(ROOT, '..', 'sos-site-shots');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  → ' + d : ''}`); };

function mkSession(ws) {
  let sid = 0; const pend = new Map(); const errors = [];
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
  return { send, ev, errors };
}

async function openTab(url) {
  const t = await (await fetch(`${CDP}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', bad, { once: true }); });
  const s = mkSession(ws);
  await s.send('Page.enable'); await s.send('Runtime.enable'); await s.send('Log.enable');
  await s.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  s.errors.length = 0;
  await s.send('Page.navigate', { url });
  for (let i = 0; i < 90; i++) { await sleep(100); if (await s.ev('document.readyState') === 'complete') break; }
  await sleep(1200);
  return { s, id: t.id };
}

const NICK_A = '测试甲' + Math.random().toString(36).slice(2, 4);
const NICK_B = '测试乙' + Math.random().toString(36).slice(2, 4);
const MSG_A = '你好，我是' + NICK_A + '，今天天气不错。';
const MSG_B = '回复' + NICK_A + '：确实不错，适合去天台。';

/* ---------- 访客 A ---------- */
const A = await openTab(SITE + 'index.html');
await A.s.ev("localStorage.removeItem('sos-chat-nick'); localStorage.removeItem('sos-chat-last'); return 1");

const btnExists = await A.s.ev("return !!document.querySelector('.chatBtn')");
check('右下角出现聊天按钮', btnExists === true);

await A.s.ev("document.querySelector('.chatBtn').click(); return 1");
await sleep(900);
const panelOpen = await A.s.ev("return !document.querySelector('.chatPanel').hidden");
check('点击后聊天面板展开', panelOpen === true);

await A.s.ev(`
  document.querySelector('.chatGuestBox .chatNick').value = ${JSON.stringify(NICK_A)};
  document.querySelector('.chatInput').value = ${JSON.stringify(MSG_A)};
  document.querySelector('.chatSendBtn').click();
  return 1;
`);
let sent = false;
for (let i = 0; i < 30; i++) {
  await sleep(400);
  const s = await A.s.ev("return document.querySelector('.chatFootStatus').textContent");
  if (s.includes('已发送')) { sent = true; break; }
  if (s.includes('失败') || s.includes('频繁')) break;
}
check('访客 A 发送成功', sent === true);

/* 等列表刷新（send 内部会再拉一次） */
let shown = false;
for (let i = 0; i < 30; i++) {
  await sleep(400);
  shown = await A.s.ev(`return document.querySelector('.chatList').textContent.includes(${JSON.stringify(MSG_A)})`);
  if (shown) break;
}
check('自己的消息显示在列表', shown === true);

const mine = await A.s.ev("return document.querySelectorAll('.chatList .chatMsg.mine').length");
check('自己的消息有区分样式', mine >= 1, 'mine=' + mine);

/* 等发送完成（按钮恢复），立刻再发一条验证冷却 */
for (let i = 0; i < 40; i++) {
  await sleep(300);
  const busy = await A.s.ev("return document.querySelector('.chatSendBtn').disabled");
  if (!busy) break;
}
await A.s.ev(`
  document.querySelector('.chatInput').value = '连续发送测试';
  document.querySelector('.chatSendBtn').click();
  return 1;
`);
await sleep(600);
const coolMsg = await A.s.ev("return document.querySelector('.chatFootStatus').textContent");
check('20 秒冷却生效', coolMsg.includes('太频繁'), coolMsg);

const shot = await A.s.send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(OUT, 'feature-chat-1280.png'), Buffer.from(shot.data, 'base64'));
console.log('  截图: feature-chat-1280.png');

/* ---------- 访客 B（另一个标签；同源共享 localStorage，先清冷却键模拟新访客） ---------- */
const B = await openTab(SITE + 'members.html');
await B.s.ev("localStorage.removeItem('sos-chat-last'); localStorage.removeItem('sos-chat-nick'); return 1");
await B.s.ev("document.querySelector('.chatBtn').click(); return 1");
let sawA = false;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  sawA = await B.s.ev(`return document.querySelector('.chatList').textContent.includes(${JSON.stringify(MSG_A)})`);
  if (sawA) break;
}
check('另一访客能看到 A 的消息', sawA === true);

await B.s.ev(`
  document.querySelector('.chatGuestBox .chatNick').value = ${JSON.stringify(NICK_B)};
  document.querySelector('.chatInput').value = ${JSON.stringify(MSG_B)};
  document.querySelector('.chatSendBtn').click();
  return 1;
`);
let bOk = false;
for (let i = 0; i < 30; i++) {
  await sleep(400);
  const s = await B.s.ev("return document.querySelector('.chatFootStatus').textContent");
  if (s.includes('已发送')) { bOk = true; break; }
  if (s.includes('频繁') || s.includes('失败')) break;
}
check('访客 B 发送成功', bOk === true);

/* A 轮询能否收到 B 的消息（A 的轮询间隔 5 秒） */
let aSawB = false;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  aSawB = await A.s.ev(`return document.querySelector('.chatList').textContent.includes(${JSON.stringify(MSG_B)})`);
  if (aSawB) break;
}
check('A 通过轮询收到 B 的消息', aSawB === true);

/* ---------- 数据库校验 ---------- */
const anonRows = await (await fetch(`${SB}/rest/v1/messages?select=id,nick,body&nick=like.*测试*`, {
  headers: { apikey: ANON, Authorization: 'Bearer ' + ANON }
})).json();
check('数据已写入 Supabase', Array.isArray(anonRows) && anonRows.length >= 2, 'rows=' + anonRows.length);

/* 匿名不能改别人消息 */
const badPatch = await fetch(`${SB}/rest/v1/messages?nick=like.*测试*`, {
  method: 'PATCH',
  headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ body: 'hacked' })
});
check('匿名无法篡改消息', !badPatch.ok, 'HTTP ' + badPatch.status);

/* ---------- 后台删除 ---------- */
const auth = await (await fetch(`${SB}/auth/v1/token?grant_type=password`, {
  method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: prov.adminEmail, password: prov.adminPassword })
})).json();

const admin = await openTab(SITE + 'admin.html');
await admin.s.ev(`
  document.getElementById('aEmail').value = ${JSON.stringify(prov.adminEmail)};
  document.getElementById('aPass').value = ${JSON.stringify(prov.adminPassword)};
  document.getElementById('loginBtn').click();
  return 1;
`);
for (let i = 0; i < 40; i++) { await sleep(500); if (await admin.s.ev("return !document.getElementById('panelBox').hidden")) break; }
let adminSees = '';
for (let i = 0; i < 40; i++) {
  await sleep(500);
  adminSees = await admin.s.ev("return document.getElementById('msgList').textContent");
  if (adminSees.includes('测试甲') || adminSees.includes('测试乙')) break;
}
check('后台能看到聊天记录', adminSees.includes('测试甲') || adminSees.includes('测试乙'), adminSees.slice(0, 40));

const adminRows = await (await fetch(`${SB}/rest/v1/messages?select=id,nick,body&nick=like.*测试*`, {
  headers: { apikey: ANON, Authorization: 'Bearer ' + auth.access_token }
})).json();
for (const r of adminRows) {
  await fetch(`${SB}/rest/v1/messages?id=eq.${r.id}`, {
    method: 'DELETE', headers: { apikey: ANON, Authorization: 'Bearer ' + auth.access_token }
  });
}
const left = await (await fetch(`${SB}/rest/v1/messages?select=id&nick=like.*测试*`, {
  headers: { apikey: ANON, Authorization: 'Bearer ' + auth.access_token }
})).json();
check('测试消息已清理', Array.isArray(left) && left.length === 0);

check('访客页无脚本异常', A.s.errors.length === 0, A.s.errors.join(' | '));
check('后台页无脚本异常', admin.s.errors.length === 0, admin.s.errors.join(' | '));

for (const id of [A.id, B.id, admin.id]) await fetch(`${CDP}/json/close/${id}`).catch(() => {});
console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);