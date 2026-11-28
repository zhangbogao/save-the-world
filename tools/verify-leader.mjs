/* ============================================================
   团长登录验收
   1. 全站出现「团长登录」按钮
   2. 错误密码被拒
   3. 正确登录后按钮变为「团长」，并显示最高权限菜单
   4. 社区页出现删除动态/评论按钮且真的能删
   5. 退出后权限消失
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9339';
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

const POST = '团长删除测试 ' + Math.random().toString(36).slice(2, 6);
const CMT = '团长删除评论 ' + Math.random().toString(36).slice(2, 6);

/* 准备一条帖子和一条评论 */
await fetch(`${SB}/rest/v1/rpc/create_post`, {
  method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_nick: '验收路人', p_body: POST, p_code: null })
});
const posts = await (await fetch(`${SB}/rest/v1/posts?select=id,body&body=eq.${encodeURIComponent(POST)}`, { headers: H })).json();
const postId = posts[0].id;
await fetch(`${SB}/rest/v1/rpc/create_comment`, {
  method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_post_id: postId, p_nick: '验收路人', p_body: CMT, p_code: null })
});
check('测试数据已准备', !!postId);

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

async function goto(url) {
  errors = [];
  await send('Page.navigate', { url });
  for (let i = 0; i < 90; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
  await sleep(1400);
}

/* 1. 全站按钮存在 */
await goto(SITE + 'index.html');
await ev("sessionStorage.removeItem('sos-admin-session'); return 1");
await goto(SITE + 'index.html');
const hasBtn = await ev("return !!document.querySelector('.leaderRoot .leaderBtn')");
check('首页右下角出现「团长登录」按钮', hasBtn === true, await ev("return document.querySelector('.leaderBtn')?.textContent"));
check('未登录时显示「团长登录」文案', (await ev("return document.querySelector('.leaderBtn').textContent")).includes('团长登录'));

/* 2. 错误密码 */
await ev("document.querySelector('.leaderBtn').click(); return 1");
await sleep(400);
const panelOpen = await ev("return !document.querySelector('.leaderPanel').hidden");
check('点击后弹出登录框', panelOpen === true);

await ev(`
  document.querySelectorAll('.leaderInput')[0].value = ${JSON.stringify(prov.adminEmail)};
  document.querySelectorAll('.leaderInput')[1].value = 'wrong-pass-xxx';
  document.querySelector('.leaderSubmit').click();
  return 1;
`);
await sleep(2500);
const badMsg = await ev("return document.querySelector('.leaderMsg').textContent");
check('错误密码被拒绝', badMsg.length > 0 && !(await ev("return sessionStorage.getItem('sos-admin-session')")), badMsg);

/* 3. 正确登录 */
await ev(`
  document.querySelectorAll('.leaderInput')[1].value = ${JSON.stringify(prov.adminPassword)};
  document.querySelector('.leaderSubmit').click();
  return 1;
`);
for (let i = 0; i < 40; i++) { await sleep(400); if (await ev("return !!document.querySelector('.leaderBtn.on')")) break; }

const isOn = await ev("return !!document.querySelector('.leaderBtn.on')");
check('登录后按钮变为「团长」状态', isOn === true, await ev("return document.querySelector('.leaderBtn')?.textContent"));

const session = await ev("return sessionStorage.getItem('sos-admin-session')");
check('登录态写入会话', !!session, session ? 'yes' : 'no');

await ev("document.querySelector('.leaderBtn').click(); return 1");
await sleep(400);
const menuText = await ev("return document.querySelector('.leaderPanel').textContent");
check('菜单显示最高权限说明', menuText.includes('最高权限'), menuText.slice(0, 40));
check('菜单提供进入后台入口', await ev("return !!document.querySelector('.leaderPanel a[href=\"admin.html\"]')") === true);

/* 4. 社区页删除权限 */
await goto(SITE + 'community.html');
let leaderDelCount = 0;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  leaderDelCount = await ev(`return [...document.querySelectorAll('.postCard')].filter(c => c.textContent.includes(${JSON.stringify(POST)})).length ? [...[...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)})).querySelectorAll('.leaderDel')].length : 0`);
  if (leaderDelCount > 0) break;
}
check('团长在社区页看到「删除动态」按钮', leaderDelCount > 0, 'buttons=' + leaderDelCount);

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(OUT, 'feature-leader-1280.png'), Buffer.from(shot.data, 'base64'));
console.log('  截图: feature-leader-1280.png');

/* 展开评论并删除评论 */
await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  card.querySelectorAll('.postAct')[1].click();
  return 1;
`);
let cmtDelReady = false;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  cmtDelReady = await ev(`
    const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
    const box = card && card.querySelector('.cmtBox');
    return !!(box && box.querySelector('.cmtItem .leaderDel'));
  `);
  if (cmtDelReady) break;
}
check('团长在评论上看到删除按钮', cmtDelReady === true);

await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  card.querySelector('.cmtBox .cmtItem .leaderDel').click();
  return 1;
`);
await sleep(2500);
const cmtGone = await (await fetch(`${SB}/rest/v1/comments?select=id&post_id=eq.${postId}`, { headers: H })).json();
check('评论已被团长删除', Array.isArray(cmtGone) && cmtGone.length === 0, 'left=' + cmtGone.length);

/* 删除动态 */
await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  card.querySelector('.leaderDel').click();
  return 1;
`);
await sleep(2500);
const postGone = await (await fetch(`${SB}/rest/v1/posts?select=id&id=eq.${postId}`, { headers: H })).json();
check('动态已被团长删除', Array.isArray(postGone) && postGone.length === 0, 'left=' + postGone.length);

/* 5. 退出后权限消失 */
await ev("document.querySelector('.leaderBtn').click(); return 1");
await sleep(400);
await ev("document.querySelector('.leaderLogout').click(); return 1");
for (let i = 0; i < 40; i++) { await sleep(400); if (!(await ev("return !!document.querySelector('.leaderBtn.on')"))) break; }
const afterLogout = await ev("return document.querySelector('.leaderBtn').textContent");
check('退出后按钮恢复为「团长登录」', afterLogout.includes('团长登录'), afterLogout);
check('退出后会话已清除', (await ev("return sessionStorage.getItem('sos-admin-session')")) === null);

const stillLeaderDel = await ev("return document.querySelectorAll('.leaderDel').length");
check('退出后删除按钮消失', stillLeaderDel === 0, 'buttons=' + stillLeaderDel);

check('页面无脚本异常', errors.length === 0, errors.join(' | '));

await fetch(`${CDP}/json/close/${t.id}`).catch(() => {});
console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);