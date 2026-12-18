// Builds tools/preview/mock.js — fake data so the UI can be previewed in a normal browser.
const c = require('../src/providers').catalog();
const pkg = require('../package.json');
const now = Date.now(), h = 3600e3;
const iso = x => '@@' + x + '@@';        // resolved at page load so reset times are always in the future
const config = {
  lang: 'auto', langResolved: 'th', refreshFastMinutes: 1, refreshSlowMinutes: 10, notifyRemain: [30, 20, 10, 5, 3, 1], notifyBillingDays: [5, 3, 1], pinned: false, autoStart: true, showBar: true,
  providers: [
    { id: 'claude-1', type: 'claude', enabled: true, settings: { billingDate: '25', billingAmount: '$100' }, secretsSet: {} },
    { id: 'chatgpt-1', type: 'chatgpt', enabled: true, settings: {}, secretsSet: {} },
    { id: 'gemini-1', type: 'gemini', enabled: true, settings: {}, secretsSet: {} },
    { id: 'openrouter-1', type: 'openrouter', enabled: true, settings: {}, secretsSet: { token: true } },
    { id: 'deepseek-1', type: 'deepseek', enabled: true, settings: {}, secretsSet: { token: true } },
    { id: 'vercel-1', type: 'vercel', enabled: true, settings: {}, secretsSet: { token: true } },
    { id: 'github-1', type: 'github', enabled: true, settings: { username: 'kong' }, secretsSet: { token: true } },
    { id: 'supabase-1', type: 'supabase', enabled: true, settings: {}, secretsSet: { token: true } },
  ],
};
const state = {
  'claude-1': { data: { plan: 'MAX', meters: [{ label: 'รอบ 5 ชม.', pct: '__P__', resetsAt: iso(2.2 * h) }, { label: 'สัปดาห์ (ทุกโมเดล)', pct: 41, resetsAt: iso(3.2 * 24 * h) }, { label: 'สัปดาห์ (Opus)', pct: 18, resetsAt: iso(3.2 * 24 * h) }] }, updatedAt: now - 120e3 },
  'chatgpt-1': { data: { plan: 'PLUS', meters: [{ label: 'รอบ 5 ชม.', pct: 12, resetsAt: iso(4 * h) }, { label: 'รายสัปดาห์', pct: 63, resetsAt: iso(5 * 24 * h) }] }, updatedAt: now },
  'gemini-1': { data: { plan: 'STANDARD', meters: [{ label: 'Gemini 2.5 pro', pct: 30, resetsAt: iso(9 * h) }, { label: 'Gemini 2.5 flash', pct: 4, resetsAt: iso(9 * h) }] }, updatedAt: now },
  'openrouter-1': { data: { plan: 'PAID', meters: [{ label: 'ลิมิตคีย์ (รายเดือน)', pct: 35, detail: '$3.50 / $10.00' }, { label: 'ใช้ไปวันนี้', pct: null, detail: '$0.42' }], note: 'คงเหลือ $6.50' }, updatedAt: now },
  'deepseek-1': { data: { plan: 'USD', meters: [{ label: 'ยอดคงเหลือ', pct: null, detail: '$4.80' }], note: 'เติมเอง $4.80' }, updatedAt: now },
  'vercel-1': { data: { meters: [{ label: 'Fast Data Transfer', pct: 22, detail: '22.4 / 100 GB' }, { label: 'Edge Requests', pct: 9, detail: '91.2K / 1M requests' }], note: 'ค่าใช้จ่ายเดือนนี้ $0.00' }, updatedAt: now },
  'github-1': { data: { meters: [{ label: 'Actions minutes', pct: 15, detail: '312 / 2,000 นาที', resetsAt: iso(12 * 24 * h) }] }, updatedAt: now },
  'supabase-1': { error: 'HTTP 401: Unauthorized', hint: 'ตรวจว่า token เป็นของบัญชีเจ้าของโปรเจกต์', updatedAt: now },
};
const js = `const __now = Date.now(), __iso = x => new Date(__now + x).toISOString();
const P = Number(new URLSearchParams(location.search).get('p') || 76);
const VIEW = new URLSearchParams(location.search).get('v');
const LANG = new URLSearchParams(location.search).get('l') || 'th';
const previewConfig = Object.assign(${JSON.stringify(config)}, {langResolved:LANG, activeDays:5, usdRate:35});
const previewState = ${JSON.stringify(state).replace('"__P__"', 'P').replace(/"@@(.*?)@@"/g, '__iso($1)')};
for(const st of Object.values(previewState)) st.updatedAt = st.error ? undefined : __now;
window.capy = {
  init: async () => ({ catalog: ${JSON.stringify(c)}, config: previewConfig, state: previewState, icons: {}, version: ${JSON.stringify(pkg.version)} }),
  detectProviders: async () => ({ config: ${JSON.stringify(config)}, added: [] }),
  refresh: async () => ({}), saveProvider: async () => (${JSON.stringify(config)}), removeProvider: async () => (${JSON.stringify(config)}), moveProvider: async () => (${JSON.stringify(config)}),
  savePrefs: async prefs => Object.assign(previewConfig,prefs), onState: () => {}, onIcons: () => {}, onConfig: () => {},
  history: async () => Object.fromEntries(['claude-1','chatgpt-1'].map((id,j)=>[id,{ meters: {
    demo: { label: previewState[id].data.meters[0].label, dailyUnit:'%', daily:Object.fromEntries(Insights.dates(90).map((key,i)=>[key,Math.round(50+25*Math.sin(i*0.6+j)+i%15)])) }
  }}])),
  forecast: async () => ({ asOf: '2026-12', now: __now, items: [], totals: {} }), petClick() {}, petMenu() {}, petMove() {}, petDrop() {},
  pickIcon: async () => ({}), resetIcon: async () => ({}),
  barSize: () => {}, barClick: () => {}, barMenu: () => {}, openLog: () => {}, testNotify: () => {},
  hide: () => {}, quit: () => {}, openUrl: () => {},
};
if (VIEW) setTimeout(() => {
  const click = s => document.querySelector(s)?.click();
  click('#btn-settings');
  if (VIEW === 'pick') setTimeout(() => click('[data-add]'), 50);
  if (VIEW === 'edit') setTimeout(() => { click('[data-add]'); setTimeout(() => click('[data-pick="openrouter"]'), 50); }, 50);
}, 200);
`;
require('fs').writeFileSync(require('path').join(__dirname, 'preview', 'mock.js'), js);
console.log('mock ok');

// preview/index.html = the real popup page, with mock.js first and paths pointing at src/renderer
const fs = require('fs'), path = require('path');
let html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*/, '')
  .replace(/(href|src)="(?!http|\.\.)([^"]+)"/g, '$1="../../src/renderer/$2"')
  .replace('<script src="../../src/renderer/i18n.js">', '<script src="mock.js"></script>\n  <script src="../../src/renderer/i18n.js">');
fs.writeFileSync(path.join(__dirname, 'preview', 'index.html'), html);
