// 端到端验证（自然路径）：搜索「厦门市」→ 侧栏出现已收录兴趣点卡片 → 一键标出名称+类型
// → 点击标签 → 弹窗「加入行程」→ 行程计数 / 本地存储生效
// 用法：先启动服务(4173)与带 --remote-debugging-port 的浏览器，再 CDP=http://127.0.0.1:9333 node scripts/verify-xiamen-map.mjs
import { writeFile } from 'node:fs/promises';
const CDP = process.env.CDP || 'http://127.0.0.1:9222';
const BASE = 'http://127.0.0.1:4173';
const OUT = 'C:/Users/12466/Desktop/旅游必尝点/docs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const targets = await (await fetch(`${CDP}/json/list`)).json();
const pages = targets.filter((t) => t.type === 'page');
const target = pages.find((t) => t.url.includes('4173')) || pages[0];
if (!target) { console.log('NO PAGE TARGET'); process.exit(1); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 1; const pending = new Map(); const errors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);
};
const cmd = (method, params = {}) => new Promise((resolve, reject) => { const i = id++; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expression) => {
  const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
};
const shot = async (name) => { const s = await cmd('Page.captureScreenshot', { format: 'png' }); await writeFile(`${OUT}/${name}.png`, Buffer.from(s.data, 'base64')); };
await cmd('Page.enable'); await cmd('Runtime.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: `${BASE}/?verify=${Date.now()}` });
await sleep(8000);
await evaluate(`localStorage.removeItem('shiwei.trip.v1'); true`);
await cmd('Page.navigate', { url: `${BASE}/?verify=${Date.now()}` });
await sleep(8000);

// 1) 搜索「厦门市」→ 点击行政区结果
const step1 = await evaluate(`(async () => {
  const input = document.getElementById('search-input');
  input.value = '厦门市';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 900));
  const b = [...document.querySelectorAll('.search-result')].find(e => e.dataset.searchType === 'region' && e.innerText.includes('厦门市'));
  if (b) b.click();
  await new Promise(r => setTimeout(r, 4200));
  const card = document.querySelector('.region-poi-callout');
  return {
    clicked: !!b,
    cardText: card?.innerText.replace(/\\n+/g, ' / ') || null,
    labelsBefore: document.querySelectorAll('.poi-label').length,
    status: document.getElementById('status-hint')?.innerText.replace(/\\n+/g, ' ') || ''
  };
})()`);
await shot('poi-xiamen-city-view');

// 2) 点击卡片里的「在地图上标出名称与类型」
const step2 = await evaluate(`(async () => {
  const btn = document.querySelector('.region-poi-callout [data-poi-focus-city]');
  if (!btn) return { clicked: false };
  btn.click();
  await new Promise(r => setTimeout(r, 5000));
  const labels = [...document.querySelectorAll('.poi-label')];
  return {
    clicked: true,
    labelCount: labels.length,
    withTypeCount: labels.filter(l => l.querySelector('em')).length,
    sample: labels.slice(0, 6).map(l => l.innerText.replace(/\\n+/g, ' ')),
    status: document.getElementById('status-hint')?.innerText.replace(/\\n+/g, ' ') || ''
  };
})()`);
await shot('poi-xiamen-labels');

// 3) 点击一个标签 → 弹窗
const step3 = await evaluate(`(async () => {
  const labels = [...document.querySelectorAll('.poi-label')];
  const pick = labels.find(l => l.querySelector('em')?.textContent.includes('酒店') && /[\\u4e00-\\u9fff]/.test(l.querySelector('b')?.textContent || ''))
    || labels.find(l => l.querySelector('em'));
  if (!pick) return { clicked: null };
  const text = pick.innerText.replace(/\\n+/g, ' ');
  pick.click();
  await new Promise(r => setTimeout(r, 900));
  const pop = document.querySelector('.poi-popup');
  return { clicked: text, popup: pop?.innerText.replace(/\\n+/g, ' / ') || null, hasTripBtn: !!pop?.querySelector('[data-poi-trip]') };
})()`);
await shot('poi-xiamen-popup');

// 4) 加入行程
const step4 = await evaluate(`(async () => {
  const btn = document.querySelector('.poi-popup [data-poi-trip]');
  if (!btn) return { added: false, reason: 'no button' };
  btn.click();
  await new Promise(r => setTimeout(r, 1000));
  const saved = JSON.parse(localStorage.getItem('shiwei.trip.v1') || 'null');
  const ids = saved?.ids || [];
  const pop = document.querySelector('.poi-popup');
  return {
    added: ids.some(x => String(x).startsWith('poi:')),
    ids,
    btnTextNow: pop?.querySelector('[data-poi-trip]')?.innerText.trim() || null,
    tripBadge: document.getElementById('trip-count-badge')?.textContent ?? null,
    toast: document.getElementById('toast')?.innerText || null
  };
})()`);
await sleep(600);
await shot('poi-xiamen-trip');

console.log(JSON.stringify({ step1, step2, step3, step4, errors }, null, 2));
ws.close();
