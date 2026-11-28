/* 站名改版检查：标题 / 顶栏 / 首屏大标题 / 页面可正常渲染 */
import fs from 'node:fs';
import path from 'node:path';

const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9346';
const BASE = process.env.SOS_BASE || 'http://127.0.0.1:8788/';
const OUT = process.env.SOS_SHOTS || path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  → ' + d : ''}`); };

const PAGES = ['index.html', 'members.html', 'activities.html', 'join.html', 'admin.html'];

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

for (const page of PAGES) {
  errors = [];
  await send('Page.navigate', { url: BASE + page });
  for (let i = 0; i < 80; i++) { await sleep(100); if (await ev('document.readyState') === 'complete') break; }
  await sleep(700);

  const title = await ev('return document.title');
  const brand = await ev("return document.querySelector('.brand')?.textContent.replace(/\\s+/g,' ').trim()");
  const badge = await ev("return document.querySelector('footer .badge')?.textContent.trim()");
  const oldLeft = await ev("return document.body.textContent.includes('SOS团')");

  check(`${page} 标题含 Save the World`, title.includes('Save the World'), title);
  check(`${page} 顶栏品牌`, /^STW ?Save the World$/.test(brand), brand);
  check(`${page} 页脚徽标`, badge === 'SAVE THE WORLD · OFFICIAL FAN PAGE', badge);
  check(`${page} 渲染无脚本异常`, errors.length === 0, errors.join(' | '));

  if (page === 'index.html') {
    const logo = await ev("return document.querySelector('.logo')?.textContent.trim()");
    check('首屏大标题 = STW', logo === 'STW', logo);
    const fullname = await ev("return document.querySelector('.fullname')?.childNodes[0].textContent.trim()");
    check('首屏副标题 = Save the World', fullname === 'Save the World', fullname);

    const h = await ev('return document.documentElement.scrollHeight');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(400);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(path.join(OUT, 'index-rename-1280.png'), Buffer.from(shot.data, 'base64'));
    console.log('  截图: index-rename-1280.png');
  }
}

/* 说明：正文里的角色名与「SOS团」字样属于剧情内容，未替换 */
console.log('\n提示：团员档案、活动记录正文中仍有「SOS团」「凉宫春日」等剧情字样（未改）。');
await fetch(`${CDP}/json/close/${target.id}`).catch(() => {});
console.log(`${pass}/${pass + fail} 通过`);
process.exit(fail ? 1 : 0);