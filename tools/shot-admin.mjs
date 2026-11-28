/* 自检辅助：给后台页/云端申请页拍图（对 mock 跑，勿部署） */
import fs from 'node:fs';

const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9340';
const BASE = process.env.SOS_BASE || 'http://127.0.0.1:8789/';
const API = process.env.SOS_API || 'http://127.0.0.1:9999';
const ANON = 'mock-anon-key-0123456789abcdef0123456789abcdef';
const OUT = process.env.SOS_SHOTS || 'shots';
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function seed(payload) {
  const res = await fetch(`${API}/rest/v1/applications`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error('seed failed ' + res.status + ' ' + (await res.text()));
}

async function main() {
  for (const p of [
    { name: '新来的转学生', identity: '超能力者', reason: '听说这里能遇到不可思议的事' },
    { name: '文学社的某人', identity: '外星人', reason: '想借阅文艺部的全部藏书' },
    { name: '屋顶常客', identity: '未来人', reason: '我来自三年后，想确认一件事' }
  ]) await seed(p);

  const target = await (await fetch(`${CDP}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', bad, { once: true }); });

  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  });
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  async function shoot(page, prefix, action) {
    await send('Page.navigate', { url: BASE + page });
    for (let i = 0; i < 60; i++) { await sleep(100); if (await evaluate('document.readyState') === 'complete') break; }
    await sleep(700);
    if (action) { await evaluate(action); await sleep(1500); }
    const h = await evaluate('document.documentElement.scrollHeight');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(`${OUT}/${prefix}-1280.png`, Buffer.from(shot.data, 'base64'));
    console.log('saved', `${prefix}-1280.png`);
  }

  await shoot('admin.html', 'admin-cloud', `
    document.getElementById('aEmail').value = 'admin@sos.test';
    document.getElementById('aPass').value = 'sos-test-pass';
    document.getElementById('loginBtn').click();
    return 1;
  `);
  await shoot('join.html', 'join-cloud');

  await fetch(`${CDP}/json/close/${target.id}`).catch(() => {});
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });