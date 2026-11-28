/* 验证线上后台可以用指定密码登录 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9345';
const SITE = process.env.SOS_SITE || 'https://zhangbogao.github.io/save-the-world/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const target = await (await fetch(`${CDP}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', bad, { once: true }); });
let sid = 0; const pend = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const i = ++sid; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};

await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: SITE + 'admin.html' });
for (let i = 0; i < 80; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
await sleep(800);

await ev(`
  document.getElementById('aEmail').value = ${JSON.stringify(prov.adminEmail)};
  document.getElementById('aPass').value = ${JSON.stringify(prov.adminPassword)};
  document.getElementById('loginBtn').click();
  return 1;
`);

let loggedIn = false;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  loggedIn = await ev("return !document.getElementById('panelBox').hidden");
  if (loggedIn) break;
}
const err = await ev("return document.getElementById('loginErr').textContent");
const who = await ev("return document.getElementById('whoami').textContent");
const pending = await ev("return document.getElementById('cntPending').textContent");
const approved = await ev("return document.getElementById('cntApproved').textContent");

console.log(loggedIn ? 'PASS  线上后台用新密码登录成功' : 'FAIL  登录失败');
console.log('  登录用户 :', who);
console.log('  待审     :', pending, ' 已通过:', approved);
if (err) console.log('  错误信息 :', err);

await fetch(`${CDP}/json/close/${target.id}`).catch(() => {});
process.exit(loggedIn ? 0 : 1);