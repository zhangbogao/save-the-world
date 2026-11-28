/* ============================================================
   社区广场验收：发帖 / 评论 / 点赞 / 团员认证 / 防冒名 / 去点赞
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9337';
const SITE = process.env.SOS_SITE || 'http://127.0.0.1:8788/';
const SB = prov.projectUrl, ANON = prov.anonKey;
const OUT = process.env.SOS_SHOTS || path.join(ROOT, '..', 'sos-site-shots');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  → ' + d : ''}`); };

/* 管理员 token + 团员码 */
const auth = await (await fetch(`${SB}/auth/v1/token?grant_type=password`, {
  method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: prov.adminEmail, password: prov.adminPassword })
})).json();
const H = { apikey: ANON, Authorization: 'Bearer ' + auth.access_token };

const apps = await (await fetch(`${SB}/rest/v1/applications?select=id,name&status=eq.approved&limit=5`, { headers: H })).json();
const codes = await (await fetch(`${SB}/rest/v1/member_codes?select=application_id,code&limit=500`, { headers: H })).json();
const codeMap = {};
codes.forEach((c) => { codeMap[c.application_id] = c.code; });
const member = apps.find((a) => codeMap[a.id]);
if (!member) { console.error('没有可用团员'); process.exit(2); }

const NICK = '路人' + Math.random().toString(36).slice(2, 5);
const POST = '这是一条验收动态 ' + Math.random().toString(36).slice(2, 6);
const CMT = '这是一条验收评论 ' + Math.random().toString(36).slice(2, 6);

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
await send('Page.navigate', { url: SITE + 'community.html' });
for (let i = 0; i < 90; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
await sleep(1500);
await ev("localStorage.removeItem('sos-member'); return 1");

/* 1. 页面结构 */
check('社区页有发布框', await ev("return !!document.getElementById('composer')") === true);
check('导航含社区广场', await ev("return !!document.querySelector('.nav a[href=\"community.html\"]')") === true);

/* 2. 访客发帖 */
await ev(`
  document.getElementById('composerNick').value = ${JSON.stringify(NICK)};
  document.getElementById('composerBody').value = ${JSON.stringify(POST)};
  document.getElementById('composerBody').dispatchEvent(new Event('input'));
  return 1;
`);
const cnt = await ev("return document.getElementById('composerCount').textContent");
check('字数统计工作', cnt.includes('500'), cnt);

await ev("document.getElementById('composerSend').click(); return 1");
let posted = false;
for (let i = 0; i < 30; i++) {
  await sleep(400);
  posted = await ev(`return document.getElementById('feed').textContent.includes(${JSON.stringify(POST)})`);
  if (posted) break;
}
check('访客发帖成功并出现在信息流', posted === true);

/* 3. 点赞 */
const likeBefore = await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  return card ? card.querySelectorAll('.postAct')[0].textContent : '';
`);
await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  card.querySelectorAll('.postAct')[0].click();
  return 1;
`);
let liked = false;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  liked = await ev(`
    const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
    return card && card.querySelectorAll('.postAct')[0].classList.contains('on');
  `);
  if (liked) break;
}
check('点赞成功（按钮高亮）', liked === true, likeBefore);

/* 重复点赞应取消 */
await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  card.querySelectorAll('.postAct')[0].click();
  return 1;
`);
await sleep(1200);
const unliked = await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  return card && !card.querySelectorAll('.postAct')[0].classList.contains('on');
`);
check('再次点击取消点赞', unliked === true);

/* 4. 评论 */
await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  card.querySelectorAll('.postAct')[1].click();
  return 1;
`);
await sleep(1500);
const cmtOpen = await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  return card && !card.querySelector('.cmtBox').hidden;
`);
check('评论区可展开', cmtOpen === true);

/* 等评论区表单渲染出来 */
let formReady = false;
for (let i = 0; i < 40; i++) {
  await sleep(500);
  formReady = await ev(`
    const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
    return !!(card && card.querySelector('.cmtBox .cmtSend'));
  `);
  if (formReady) break;
}
check('评论输入框就绪', formReady === true);

await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(POST)}));
  const box = card.querySelector('.cmtBox');
  box.querySelector('.cmtNick').value = ${JSON.stringify(NICK)};
  box.querySelector('.cmtInput').value = ${JSON.stringify(CMT)};
  box.querySelector('.cmtSend').click();
  return 1;
`);
let cmtOk = false;
for (let i = 0; i < 30; i++) {
  await sleep(400);
  cmtOk = await ev(`return document.getElementById('feed').textContent.includes(${JSON.stringify(CMT)})`);
  if (cmtOk) break;
}
check('发表评论成功', cmtOk === true);

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(OUT, 'feature-community-1280.png'), Buffer.from(shot.data, 'base64'));
console.log('  截图: feature-community-1280.png');

/* 5. 团员通过顶栏统一登录后发帖带认证 */
await ev("document.querySelector('.authBtn').click(); return 1");
await sleep(400);
await ev(`
  document.querySelector('.authPanel .authInput').value = ${JSON.stringify(codeMap[member.id])};
  document.querySelector('.authPanel .authSubmit').click();
  return 1;
`);
let mLogged = false;
for (let i = 0; i < 40; i++) {
  await sleep(400);
  mLogged = await ev("return document.getElementById('composerWho').textContent.includes('✓ 团员')");
  if (mLogged) break;
}
check('团员用入团码登录成功（统一入口）', mLogged === true);

const nickHidden = await ev("return document.getElementById('composerNick').hidden");
check('团员登录后隐藏昵称输入', nickHidden === true);

const MPOST = '团员动态 ' + Math.random().toString(36).slice(2, 6);
await ev(`
  document.getElementById('composerBody').value = ${JSON.stringify(MPOST)};
  document.getElementById('composerSend').click();
  return 1;
`);
let mPosted = false;
for (let i = 0; i < 30; i++) {
  await sleep(400);
  mPosted = await ev(`return document.getElementById('feed').textContent.includes(${JSON.stringify(MPOST)})`);
  if (mPosted) break;
}
check('团员发帖成功', mPosted === true);

const hasMemberBadge = await ev(`
  const card = [...document.querySelectorAll('.postCard')].find(c => c.textContent.includes(${JSON.stringify(MPOST)}));
  return card ? card.textContent.includes('✓ 团员') : false;
`);
check('团员帖子带认证标记', hasMemberBadge === true);

/* 6. 访客不能冒用团员昵称 */
const spoof = await fetch(`${SB}/rest/v1/rpc/create_post`, {
  method: 'POST',
  headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_nick: member.name, p_body: '冒名发帖测试', p_code: null })
});
check('访客不能冒用团员昵称发帖', !spoof.ok, 'HTTP ' + spoof.status);

/* 7. 清理 */
const posts = await (await fetch(`${SB}/rest/v1/posts?select=id,body&or=(body.eq.${encodeURIComponent(POST)},body.eq.${encodeURIComponent(MPOST)})`, { headers: H })).json();
for (const p of posts) {
  await fetch(`${SB}/rest/v1/posts?id=eq.${p.id}`, { method: 'DELETE', headers: H });
}
const left = await (await fetch(`${SB}/rest/v1/posts?select=id&or=(body.eq.${encodeURIComponent(POST)},body.eq.${encodeURIComponent(MPOST)})`, { headers: H })).json();
check('测试帖子已清理（评论级联删除）', Array.isArray(left) && left.length === 0);

check('页面无脚本异常', errors.length === 0, errors.join(' | '));

await fetch(`${CDP}/json/close/${t.id}`).catch(() => {});
console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);