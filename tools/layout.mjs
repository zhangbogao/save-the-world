/* ============================================================
   SOS团 · 布局自检 + 整页截图
   前置：静态服务器 8788 + Edge 调试端口 9333（与 verify.mjs 相同）
   输出：<SOS_SHOTS>/<页面>-<宽度>.png
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';

const CDP = process.env.SOS_CDP || 'http://127.0.0.1:9333';
const BASE = process.env.SOS_BASE || 'http://127.0.0.1:8788/';
const OUT = process.env.SOS_SHOTS || path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });

const PAGES = ['index.html', 'community.html', 'members.html', 'activities.html', 'join.html', 'admin.html'];
const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 900, dpr: 1 },
  { name: 'mobile', width: 390, height: 844, dpr: 2 }
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;

class Session {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(m.error.message)) : resolve(m.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  }
}

const res = await fetch(`${CDP}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' });
const target = await res.json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', bad, { once: true }); });
const s = new Session(ws);
await s.send('Page.enable');
await s.send('Runtime.enable');

for (const vp of VIEWPORTS) {
  for (const page of PAGES) {
    await s.send('Emulation.setDeviceMetricsOverride', {
      width: vp.width, height: vp.height, deviceScaleFactor: vp.dpr, mobile: vp.name === 'mobile'
    });
    await s.send('Page.navigate', { url: BASE + page });
    for (let i = 0; i < 80; i++) {
      await sleep(100);
      if (await s.eval('document.readyState') === 'complete') break;
    }
    await sleep(500);

    const report = await s.eval(`(() => {
      const de = document.documentElement;
      const vw = window.innerWidth;
      // 被祖先裁切（overflow:hidden/auto）的内容属于设计内元素（如跑马灯），不算越界
      const clipped = (el) => {
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
          if (/hidden|clip|auto|scroll/.test(getComputedStyle(p).overflowX)) return true;
        }
        return false;
      };
      const overflow = [...document.querySelectorAll('body *')]
        .filter(el => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.right > vw + 1 && !clipped(el);
        })
        .slice(0, 5)
        .map(el => el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).split(' ')[0] : ''));
      return {
        scrollWidth: de.scrollWidth,
        clientWidth: de.clientWidth,
        scrollHeight: de.scrollHeight,
        overflow,
        title: document.title
      };
    })()`);

    const okH = report.scrollWidth <= report.clientWidth + 1;
    const okO = report.overflow.length === 0;
    if (!okH || !okO) failures++;
    console.log(`${okH && okO ? 'PASS' : 'FAIL'}  ${page} @${vp.name}(${vp.width})  scrollW=${report.scrollWidth} clientW=${report.clientWidth} 越界=${JSON.stringify(report.overflow)}`);

    // 整页截图
    await s.send('Emulation.setDeviceMetricsOverride', {
      width: vp.width, height: report.scrollHeight, deviceScaleFactor: vp.dpr, mobile: vp.name === 'mobile'
    });
    await sleep(300);
    const shot = await s.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(path.join(OUT, `${page.replace('.html', '')}-${vp.width}.png`), Buffer.from(shot.data, 'base64'));
  }
}

await fetch(`${CDP}/json/close/${target.id}`).catch(() => {});
console.log(`\n截图目录: ${OUT}`);
process.exit(failures ? 1 : 0);