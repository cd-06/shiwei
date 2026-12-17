import { writeFile } from 'node:fs/promises';
const CDP = 'http://127.0.0.1:9333';
const BASE = 'http://127.0.0.1:4173';
const OUT = 'C:/Users/12466/Desktop/鏃呮父蹇呭皾鐐?docs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const targets = await (await fetch(`${CDP}/json/list`)).json();
const target = targets.find((t) => t.type === 'page');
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
// 涓嶅叧闂紦瀛橈紝妯℃嫙鐢ㄦ埛鐪熷疄娴忚鍣?await cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: `${BASE}/?fresh=${Date.now()}` });
await sleep(11000);
const info = await evaluate(`({
  coverage: document.querySelector('#poi-coverage')?.textContent,
  counts: [...document.querySelectorAll('[data-poi-category]')].map(l => l.innerText.replace(/\\n+/g, ' '))
})`);
await evaluate(`(async () => {
  const input = document.getElementById('search-input');
  input.value = '鍖椾含甯?;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 900));
  const b = [...document.querySelectorAll('.search-result')].find(e => e.dataset.searchType === 'region' && e.textContent.includes('鍖椾含甯?));
  if (b) b.click();
  return !!b;
})()`);
await sleep(7000);
const bj = await evaluate(`({
  clusters: document.querySelectorAll('.poi-cluster').length,
  status: document.getElementById('status-hint')?.textContent
})`);
// 鎼滄晠瀹紝鐪?POI 缁撴灉
const search = await evaluate(`(async () => {
  const input = document.getElementById('search-input');
  input.value = '棰愬拰鍥?;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 900));
  return [...document.querySelectorAll('.search-result')].slice(0, 4).map(e => ({ type: e.dataset.searchType, text: e.innerText.replace(/\\n+/g, ' / ') }));
})()`);
await shot('poi-beijing');
console.log(JSON.stringify({ info, bj, search, errors }, null, 2));
ws.close();

