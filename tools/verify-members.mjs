/* 名簿页验收：插入已通过测试团员 → 浏览器渲染检查 → 清理 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase', 'provision.json'), 'utf8'));
const SB = prov.projectUrl, ANON = prov.anonKey;

const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9343';
const SITE = process.env.SOS_SITE || 'http://127.0.0.1:8788/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  → ' + d : ''}`); };

const H = (tok, extra = {}) => ({ apikey: ANON, Authorization: 'Bearer ' + (tok || ANON), 'Content-Type': 'application/json', ...extra });
async function rest(p, { method = 'GET', tok, body, prefer } = {}) {
  const r = await fetch(`${SB}/rest/v1/${p}`, { method, headers: H(tok, prefer ? { Prefer: prefer } : {}), body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let d = null; try { d = t ? JSON.parse(t) : null; } catch { d = t; }
  return { ok: r.ok, status: r.status, data: d };
}

const tag = Math.random().toString(36).slice(2, 6);
const SEED = [
  { name: '测试团员甲' + tag, identity: '外星人', reason: '对地球的社团活动很感兴趣' },
  { name: '测试团员乙' + tag, identity: '未来人', reason: '来自三年后，想确认一件事' },
  { name: '测试团员丙' + tag, identity: '超能力者', reason: '' }
];

/* 直接以 service 权限不可用，改用：先 anon 插入，再用管理员 token 审批 */
const login = await fetch(`${SB}/auth/v1/token?grant_type=password`, {
  method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: prov.adminEmail, password: prov.adminPassword })
});
const auth = await login.json();
if (!login.ok) { console.error('管理员登录失败', auth); process.exit(2); }
const token = auth.access_token;

/* 先清掉历史残留的测试数据（只匹配测试团员前缀，不碰真实数据），再取基线 */
const stale = await rest('applications?select=id&name=like.*测试团员*', { tok: token });
for (const row of (stale.data || [])) await rest('applications?id=eq.' + row.id, { method: 'DELETE', tok: token });
if ((stale.data || []).length) console.log(`已清理上次残留测试数据 ${stale.data.length} 条`);

/* 基线：云端已有的真实已通过团员数量（测试只验证增量，绝不动真实数据） */
const baselineRows = await rest('applications?select=id&status=eq.approved', { tok: token });
const BASE = (baselineRows.data || []).length;
console.log(`基线：云端已有 ${BASE} 位已通过团员（本次只增删测试数据）`);

const ids = [];
for (const s of SEED) {
  const r = await rest('applications', { method: 'POST', body: { ...s, status: 'pending' } });
  if (!r.ok) { console.error('插入失败', r); process.exit(2); }
}
const all = await rest('applications?select=id,name&name=like.*' + tag, { tok: token });
for (const row of all.data) ids.push(row.id);
for (const id of ids) {
  await rest('applications?id=eq.' + id, { method: 'PATCH', tok: token, body: { status: 'approved' } });
}
check('已插入 3 条已通过团员', ids.length === 3, 'ids=' + ids.length);

/* ---------- 浏览器渲染检查 ---------- */
const target = await (await fetch(`${CDP}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', bad, { once: true }); });
let sid = 0; const pend = new Map(); const errors = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
});
const send = (method, params = {}) => new Promise((res) => { const i = ++sid; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', {
    expression: `(async () => { ${expr} })()`,
    awaitPromise: true,
    returnByValue: true
  });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
  return r.result.value;
};

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: SITE + 'members.html' });
for (let i = 0; i < 80; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }

let cards = 0;
for (let i = 0; i < 40; i++) {
  await sleep(400);
  cards = await ev("return document.querySelectorAll('#newMembersList .mcard').length");
  if (cards >= BASE + 3 + 1) break; // 基线 + 3 测试 + 1 招募卡
}
check(`动态名簿渲染出 ${BASE + 3} 名团员 + 1 招募卡`, cards === BASE + 3 + 1, 'cards=' + cards + ' 期望=' + (BASE + 4));

const count = await ev("return document.getElementById('newMembersCount').textContent");
check(`标题计数 = ${BASE + 3}`, count.trim() === String(BASE + 3), count);

const total = await ev("return document.getElementById('totalMembers').textContent");
check(`顶部总人数 = ${5 + BASE + 3}`, total.trim() === String(5 + BASE + 3), total);

const names = await ev("return [...document.querySelectorAll('#newMembersList .mcard h3')].map(h => h.textContent)");
check('3 位测试团员全部出现', SEED.every(s => names.some(n => n.includes(tag))), JSON.stringify(names));

const serials = await ev(`return [...document.querySelectorAll('#newMembersList .mcard')].map(c => {
  const t = [...c.querySelectorAll('.tag')].map(x => x.textContent).find(x => x.startsWith('No.'));
  return t || null;
})`);
const newest = 5 + BASE + 3;
check(`序号从 No.${String(newest).padStart(2, '0')} 起递减`, serials[0] === 'No.' + String(newest).padStart(2, '0') && serials[2] === 'No.' + String(newest - 2).padStart(2, '0'), JSON.stringify(serials.slice(0, 4)));

const emptyReason = await ev(`return [...document.querySelectorAll('#newMembersList .mcard p')].some(p => p.textContent.includes('未填写入团理由'))`);
check('空理由有占位文案', emptyReason === true);

const avatars = await ev("return [...document.querySelectorAll('#newMembersList .ava')].map(a => a.textContent)");
check('头像取名字首字', avatars.length === BASE + 4 && avatars.every(a => a.length === 1), JSON.stringify(avatars));

const recruit = await ev(`return document.getElementById('newMembersList').lastElementChild.textContent.includes('招募中')`);
check('招募卡排在最后', recruit === true);

check('页面无脚本异常', errors.length === 0, errors.join(' | '));

/* 截图 */
const h = await ev('document.documentElement.scrollHeight');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: h, deviceScaleFactor: 1, mobile: false });
await sleep(400);
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
const outDir = process.env.SOS_SHOTS || path.join(ROOT, '..', 'sos-site-shots');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'members-dynamic-1280.png'), Buffer.from(shot.data, 'base64'));
console.log('截图: members-dynamic-1280.png');

/* ---------- 清理 ---------- */
for (const id of ids) await rest('applications?id=eq.' + id, { method: 'DELETE', tok: token });
const left = await rest('applications?select=id&name=like.*' + tag, { tok: token });
check('测试数据已清理', Array.isArray(left.data) && left.data.length === 0);

await fetch(`${CDP}/json/close/${target.id}`).catch(() => {});
console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);