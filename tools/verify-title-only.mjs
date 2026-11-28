/* 最终校验：标题是 Save the World，但页面内部与改名前一致 */
import fs from 'node:fs';
import path from 'node:path';

const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9348';
const BASE = process.env.SOS_BASE || 'https://zhangbogao.github.io/save-the-world/';
const OUT = process.env.SOS_SHOTS || path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  → ' + d : ''}`); };

const PAGES = [
  { file: 'index.html', title: 'Save the World' },
  { file: 'members.html', title: '团员名簿 · Save the World' },
  { file: 'activities.html', title: '活动记录 · Save the World' },
  { file: 'join.html', title: '入团申请 · Save the World' },
  { file: 'admin.html', title: '团长后台 · Save the World' }
];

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
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

for (const p of PAGES) {
  errors = [];
  await send('Page.navigate', { url: BASE + p.file });
  for (let i = 0; i < 80; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
  await sleep(700);

  const title = await ev('return document.title');
  const brand = await ev("return document.querySelector('.brand')?.textContent.replace(/\\s+/g,' ').trim()");
  const badge = await ev("return document.querySelector('footer .badge')?.textContent.trim()");

  check(`${p.file} 标题 = ${p.title}`, title === p.title, title);
  check(`${p.file} 顶栏已还原为 SOS`, brand === 'SOS凉宫春日团', brand);
  check(`${p.file} 页脚徽标已还原`, badge === 'SOS BRIGADE · OFFICIAL FAN PAGE', badge);
  check(`${p.file} 无脚本异常`, errors.length === 0, errors.join(' | '));

  if (p.file === 'index.html') {
    const logo = await ev("return document.querySelector('.logo')?.textContent.trim()");
    check('首屏大标题已还原为 SOS', logo === 'SOS', logo);
    const full = await ev("return document.querySelector('.fullname')?.textContent.replace(/\\s+/g,' ').trim()");
    check('首屏副标题已还原', full.includes('让世界变得更热闹的凉宫春日团'), full.slice(0, 30));
    const ticker = await ev("return document.querySelector('.ticker span')?.textContent.trim().slice(0, 12)");
    check('跑马灯已还原', ticker.includes('SOS团'), ticker);

    const h = await ev('return document.documentElement.scrollHeight');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(400);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(path.join(OUT, 'index-final-1280.png'), Buffer.from(shot.data, 'base64'));
    console.log('  截图: index-final-1280.png');
  }
}

await fetch(`${CDP}/json/close/${target.id}`).catch(() => {});
console.log(`\n${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);