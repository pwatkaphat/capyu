// CapyU core for the native (WebView2) shell — plain Node, no Electron.
// The C# host (native/host) owns every window, the tray icon, notifications and the registry; this process owns
// config, secrets, state cache, icons, alerts, the refresh scheduler and all providers (same files as the Electron build).
// Protocol: JSON lines. host → core on stdin, core → host on stdout. stderr is ignored.
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const providers = require('./providers');
const { setCliEnabled } = require('./providers/cli');
const I18N = require('./renderer/i18n.js');
const { DEFAULT_REMAIN_TIERS, DEFAULT_BILLING_DAYS, parseRemainTiers, parseBillingDays, createAlertTracker, createBillingTracker, createRunoutTracker } = require('./alerts');
const RO = require('./renderer/runout.js');

const VERSION = (() => { try { return require('../package.json').version; } catch { return '0.0.0'; } })();
const FAST_TYPES = new Set(['claude', 'chatgpt', 'gemini', 'openrouter', 'deepseek']);

// ---------- language ----------
// config.lang: 'auto' (follow Windows UI language) | 'th' | 'en' | 'zh'. Source strings are Thai; I18N translates them.
const lang = () => process.env.CAPY_LANG || (config && config.lang && config.lang !== 'auto' ? config.lang : (HELLO && HELLO.sysLang) || 'en');
const tr = s => I18N.translate(s, lang());

// ---------- host link ----------
let HELLO = null;              // { dataDir, secretKey, legacyKey, autoStart, ... }
let reqSeq = 0;
const pendingReq = new Map();
const out = o => { try { process.stdout.write(JSON.stringify(o) + '\n'); } catch {} };
const hostOp = (op, args = {}) => out({ t: 'op', op, ...args });
const hostReq = (op, args = {}) => new Promise(resolve => { const id = ++reqSeq; pendingReq.set(id, resolve); out({ t: 'req', id, op, ...args }); });
function sendUi(win, ch, data) { out({ t: 'ui', w: win, msg: JSON.stringify({ ch, data }) }); }
const sendAll = (ch, data) => sendUi('all', ch, data);

// ---------- paths / log ----------
let DATA = '';
const CONFIG_FILE = () => path.join(DATA, 'config.json');
const SECRET_FILE = () => path.join(DATA, 'secrets.native');
const LEGACY_SECRET_FILE = () => path.join(DATA, 'secrets.bin');
const ICON_FILE = () => path.join(DATA, 'icons.json');
const ALERTS_FILE = () => path.join(DATA, 'alerts.json');
const STATE_FILE = () => path.join(DATA, 'state-cache.json');
const LOG_FILE = () => path.join(DATA, 'capy-log.txt');

function log(...parts) {
  try {
    const f = LOG_FILE();
    if (fs.existsSync(f) && fs.statSync(f).size > 300 * 1024) fs.renameSync(f, f + '.old');
    fs.appendFileSync(f, `${new Date().toISOString()} ${parts.join(' ')}\n`);
  } catch {}
}
const up = () => Math.round(process.uptime() * 1000) + 'ms';

async function diagnostics() {
  const home = (...p) => path.join(os.homedir(), ...p);
  const peek = (file, fn) => {
    try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return 'found ' + fn(j); }
    catch (e) { return fs.existsSync(file) ? 'unreadable: ' + e.message : 'missing'; }
  };
  log('==== start', VERSION, process.platform, os.release(), 'native-shell node', process.versions.node);
  log('claude creds', peek(home('.claude', '.credentials.json'), j => { const o = j.claudeAiOauth || {}; return `keys=${Object.keys(o)} expired=${o.expiresAt ? o.expiresAt < Date.now() : '?'}`; }));
  log('codex auth', peek(home('.codex', 'auth.json'), j => `keys=${Object.keys(j)} mode=${j.auth_mode || ''}`));
  log('gemini creds', peek(home('.gemini', 'oauth_creds.json'), j => `expired=${j.expiry_date ? j.expiry_date < Date.now() : '?'}`));
  for (const t of ['supabase', 'vercel', 'github']) {
    try { log(`${t} cli`, (await providers.byType[t]?.detect?.()) ? 'found' : 'missing'); } catch { log(`${t} cli err`); }
  }
}

// ---------- one-time migration from CapyUsage ----------
function migrateLegacyData() {
  try {
    const old = path.join(path.dirname(DATA), 'CapyUsage');
    if (!fs.existsSync(old) || fs.existsSync(path.join(DATA, 'config.json')) || fs.existsSync(path.join(DATA, 'secrets.bin'))) return;
    fs.mkdirSync(DATA, { recursive: true });
    for (const f of ['config.json', 'secrets.bin', 'icons.json', 'alerts.json', 'Local State']) {
      try { fs.copyFileSync(path.join(old, f), path.join(DATA, f)); } catch {}
    }
  } catch {}
}

// ---------- config ----------
const DEFAULT_CONFIG = {
  refreshFastMinutes: 1, refreshSlowMinutes: 10,
  notifyRemain: [...DEFAULT_REMAIN_TIERS], notifyBillingDays: [...DEFAULT_BILLING_DAYS],
  pinned: false, showBar: true,
  providers: [
    { id: 'claude-1', type: 'claude', enabled: true, settings: {} },
    { id: 'chatgpt-1', type: 'chatgpt', enabled: true, settings: {} },
    { id: 'gemini-1', type: 'gemini', enabled: true, settings: {} },
  ],
};
let config;
function loadConfig() {
  try {
    const loaded = JSON.parse(fs.readFileSync(CONFIG_FILE(), 'utf8'));
    const merged = { ...DEFAULT_CONFIG, ...loaded };
    if (loaded.notifyRemain === undefined) merged.notifyRemain = [...DEFAULT_REMAIN_TIERS];
    if (loaded.notifyBillingDays === undefined) merged.notifyBillingDays = [...DEFAULT_BILLING_DAYS];
    return merged;
  } catch { return JSON.parse(JSON.stringify(DEFAULT_CONFIG)); }
}
function saveConfig(c) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(CONFIG_FILE(), JSON.stringify(c, null, 2)); }

const alerts = createAlertTracker();
const runoutAlerts = createRunoutTracker();
let billingAlerts = createBillingTracker();
function loadBillingAlerts() { try { return createBillingTracker(JSON.parse(fs.readFileSync(ALERTS_FILE(), 'utf8'))); } catch { return createBillingTracker(); } }
function saveBillingAlerts() { try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(ALERTS_FILE(), JSON.stringify(billingAlerts.snapshot())); } catch {} }

// ---------- secrets ----------
// New format: 'CU1' + iv(12) + tag(16) + AES-256-GCM ciphertext; the key is a random 32 bytes the host keeps under DPAPI.
// Legacy (Electron safeStorage): 'v10' + nonce(12) + ciphertext + tag(16), key = DPAPI-unprotected os_crypt key of "Local State".
// Existing secrets.bin is migrated once, so tokens typed in the Electron build keep working.
let secretsCache = null;
const b64 = s => (s ? Buffer.from(s, 'base64') : null);
function decryptLegacy(buf, key) {
  if (buf.slice(0, 3).toString() !== 'v10') return JSON.parse(buf.toString('utf8')); // safeStorage unavailable => plain JSON
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.slice(3, 15));
  d.setAuthTag(buf.slice(buf.length - 16));
  return JSON.parse(Buffer.concat([d.update(buf.slice(15, buf.length - 16)), d.final()]).toString('utf8'));
}
function loadSecrets() {
  if (secretsCache) return secretsCache;
  const key = b64(HELLO.secretKey);
  try {
    const buf = fs.readFileSync(SECRET_FILE());
    const d = crypto.createDecipheriv('aes-256-gcm', key, buf.slice(3, 15));
    d.setAuthTag(buf.slice(15, 31));
    secretsCache = JSON.parse(Buffer.concat([d.update(buf.slice(31)), d.final()]).toString('utf8'));
    return secretsCache;
  } catch {}
  secretsCache = {};
  try {
    if (fs.existsSync(LEGACY_SECRET_FILE()) && b64(HELLO.legacyKey)) {
      secretsCache = decryptLegacy(fs.readFileSync(LEGACY_SECRET_FILE()), b64(HELLO.legacyKey));
      saveSecrets(secretsCache);
      log('secrets migrated from Electron safeStorage');
    }
  } catch (e) { log('secrets migration failed:', e.message); }
  return secretsCache;
}
function saveSecrets(s) {
  secretsCache = s;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', b64(HELLO.secretKey), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(s), 'utf8'), c.final()]);
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(SECRET_FILE(), Buffer.concat([Buffer.from('CU1'), iv, c.getAuthTag(), ct]));
}

// ---------- provider logos ----------
let icons = null;
const iconsInFlight = new Set();
function loadIcons() { if (!icons) { try { icons = JSON.parse(fs.readFileSync(ICON_FILE(), 'utf8')); } catch { icons = {}; } } return icons; }
function saveIcons() { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(ICON_FILE(), JSON.stringify(icons)); }
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon' };
function iconUrlsFor(inst) {
  const p = providers.byType[inst.type];
  if (!p || !p.iconUrls) return [];
  return typeof p.iconUrls === 'function' ? p.iconUrls(inst.settings || {}) : p.iconUrls;
}
function sniffMime(buf, header) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'image/x-icon';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.slice(0, 4).toString() === 'GIF8') return 'image/gif';
  if (buf.slice(0, 4).toString() === 'RIFF') return 'image/webp';
  if (/<svg/i.test(buf.slice(0, 512).toString())) return 'image/svg+xml';
  return /^image\//.test(header || '') ? header.split(';')[0] : null;
}
const FAIL_RETRY_MS = 60 * 60 * 1000;
const iconKey = url => 'auto2:' + url;
function iconStatus(url) {
  const v = loadIcons()[iconKey(url)];
  if (typeof v === 'string' && v.startsWith('data:')) return 'ok';
  if (v && v.failedAt && Date.now() - v.failedAt < FAIL_RETRY_MS) return 'fail';
  return 'unknown';
}
async function fetchIcon(url) {
  const key = iconKey(url);
  if (iconStatus(url) !== 'unknown' || iconsInFlight.has(key)) return;
  iconsInFlight.add(key);
  try {
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
    const res = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': ua } });
    const buf = Buffer.from(await res.arrayBuffer());
    const mime = res.ok && buf.length > 60 && buf.length < 512 * 1024 ? sniffMime(buf, res.headers.get('content-type')) : null;
    icons[key] = mime ? `data:${mime};base64,${buf.toString('base64')}` : { failedAt: Date.now() };
    log('icon', mime ? 'ok' : 'fail', res.status, url);
  } catch (e) { icons[key] = { failedAt: Date.now() }; log('icon error', url, e.message); }
  iconsInFlight.delete(key);
  saveIcons(); pushIcons();
}
function iconMap() {
  loadIcons();
  const outMap = {};
  for (const inst of config.providers) {
    if (icons['user:' + inst.id]) { outMap[inst.id] = icons['user:' + inst.id]; continue; }
    const bundled = providers.bundledIcon(providers.byType[inst.type]);
    if (bundled) { outMap[inst.id] = bundled; continue; }
    for (const url of iconUrlsFor(inst)) {
      const st = iconStatus(url);
      if (st === 'ok') { outMap[inst.id] = icons[iconKey(url)]; break; }
      if (st === 'unknown') { fetchIcon(url); break; }
    }
  }
  return outMap;
}
function pushIcons() { sendAll('icons', iconMap()); }

// ---------- state + cache ----------
let state = {};
const lastAttempt = new Map();
const backoffUntil = new Map();
const STATE_MAX_AGE = 24 * 3600e3;
let stateSaveTimer = null;
function loadStateCache() {
  try {
    const cached = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8'));
    const ids = new Set(config.providers.filter(p => p.enabled).map(p => p.id));
    for (const [id, v] of Object.entries(cached)) {
      if (!ids.has(id) || !v?.data || !(Date.now() - v.updatedAt < STATE_MAX_AGE)) continue;
      state[id] = { loading: false, data: v.data, error: null, hint: null, updatedAt: v.updatedAt, cached: true };
    }
  } catch {}
}

// ---------- usage history (powers the plan forecast; numbers only) ----------
const Insights = require('./renderer/insights');
const forecast = require('./forecast');
const HIST_FILE = () => path.join(DATA, 'usage-history.json');
const rates = forecast.createRateTracker();
let lastDays = 0;
let history = null, histTimer = null;
function loadHistory() { if (!history) history = forecast.load(HIST_FILE()); return history; }
function recordHistory(inst, data) {
  try { forecast.annotateRates(rates, inst, data, Date.now()); } catch (e) { log('rates', e.message); }
  try { forecast.record(loadHistory(), inst, data, Date.now()); } catch (e) { log('history', e.message); }
  if (history && history.activeDays !== lastDays) {
    lastDays = history.activeDays;
    sendAll('config', publicConfig());
  }
  if (!histTimer) histTimer = setTimeout(saveHistory, 120000);
}

function saveHistory() {
  clearTimeout(histTimer);
  histTimer = null;
  if (!history) return;
  try {
    fs.mkdirSync(DATA, { recursive: true });
    forecast.save(HIST_FILE(), history);
  } catch (e) { log('history', e.message); }
}

function flushUsage() {
  if (histTimer) saveHistory();
  if (stateSaveTimer) saveStateCache();
}

function saveStateCacheSoon() {
  if (!stateSaveTimer) stateSaveTimer = setTimeout(saveStateCache, 3000);
}

function saveStateCache() {
  clearTimeout(stateSaveTimer);
  stateSaveTimer = null;
  try {
    const o = {};
    for (const [id, v] of Object.entries(state)) if (v?.data) o[id] = { data: v.data, updatedAt: v.updatedAt };
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(STATE_FILE(), JSON.stringify(o));
  } catch {}
}

// ---------- alerts / notifications ----------
function titleOf(inst) {
  const customLabel = (inst.settings?.label || '').trim();
  if (customLabel) return customLabel;
  const p = providers.byType[inst.type];
  return p?.title?.(inst.settings || {}) || p?.name || inst.type;
}
const notify = (title, body, urgent) => hostOp('notify', { title: tr(title), body: tr(body), urgent: !!urgent });
function checkAlerts(inst, data) {
  if (Insights.quiet(config)) return;
  const tiers = parseRemainTiers(config.notifyRemain);
  if (!tiers.length) return;
  for (const m of data?.meters || []) {
    if (m.pct == null) continue;
    const hit = alerts.check(`${inst.id}|${m.label}`, m.pct, m.resetsAt, tiers);
    if (!hit) continue;
    const title = hit.tier <= 5 ? `🚨 CapyU · ${titleOf(inst)} เหลือน้อยมาก!`
      : hit.tier <= 10 ? `⚠ CapyU · ${titleOf(inst)} ใกล้หมดแล้ว!` : `CapyU · ${titleOf(inst)} เหลือ ≤ ${hit.tier}%`;
    notify(title, `${m.label}: เหลือ ${hit.rem}% (ใช้ไป ${hit.used}%)${m.detail ? ` · ${m.detail}` : ''}`, hit.tier <= 5);
    log('alert', inst.type, inst.id, `${m.label} remain=${hit.rem}% (tier<=${hit.tier}%)`);
  }
}
function checkRunout(inst, data) {
  if (Insights.quiet(config)) return;
  if (config.notifyRunout === false) return;
  const now = Date.now();
  for (const m of data?.meters || []) {
    const hit = runoutAlerts.check(`${inst.id}|${m.label}`, RO.analyze(m, now), now);
    if (!hit) continue;
    const L = lang(), d = RO.describe(L, m, now);
    notify(`⏳ CapyU · ${titleOf(inst)} จะหมดก่อนรีเซ็ต!`, `${m.label}: ${d.risk}${d.reset ? ' · ' + d.reset : ''}`, true);
    log('runout-alert', inst.type, inst.id, `${m.label} lead=${Math.round(hit.leadMs / 60000)}m gap=${Math.round(hit.gapMs / 60000)}m`);
  }
}
function checkBillingAlert(inst, data) {
  if (Insights.quiet(config)) return;
  if (!inst || !inst.enabled) return;
  const days = parseBillingDays(config.notifyBillingDays);
  if (!days.length) return;
  const spec = (inst.settings?.billingDate || '').trim() || data?.billingDate || '';
  if (!spec) return;
  const hit = billingAlerts.check(inst.id, spec, days);
  if (!hit) return;
  saveBillingAlerts();
  const amount = (inst.settings?.billingAmount || '').trim() || data?.billingAmount || '';
  const amtText = amount ? ` · ${amount}` : '';
  const title = hit.daysLeft === 0 ? `🚨 CapyU · ${titleOf(inst)} ครบกำหนดชำระวันนี้!`
    : hit.daysLeft === 1 ? `🚨 CapyU · ${titleOf(inst)} พรุ่งนี้ครบกำหนดชำระเงิน!` : `💳 CapyU · ${titleOf(inst)} ใกล้ถึงวันชำระเงิน`;
  const body = hit.daysLeft === 0 ? `ครบกำหนดชำระวันนี้ (${hit.thaiDate})${amtText}`
    : hit.daysLeft === 1 ? `เหลือ 1 วัน (${hit.thaiDate})${amtText}` : `อีก ${hit.daysLeft} วันครบกำหนดชำระ (${hit.thaiDate})${amtText}`;
  notify(title, body, hit.daysLeft <= 1);
  log('billing-alert', inst.type, inst.id, `due=${hit.dueDate} daysLeft=${hit.daysLeft} (tier<=${hit.tier}d)`);
}
function checkAllBillingAlerts() { for (const inst of config.providers) if (inst.enabled) checkBillingAlert(inst, state[inst.id]?.data); }

// ---------- tray ----------
function maxPct() {
  let m = 0;
  for (const inst of config.providers) {
    if (!inst.enabled) continue;
    for (const meter of state[inst.id]?.data?.meters || []) if (meter.pct != null) m = Math.max(m, meter.pct);
  }
  return m;
}
const mood = p => (p >= 90 ? 'panic' : p >= 60 ? 'worried' : 'chill');
let lastTray = '';
function updateTray() {
  const lines = config.providers.filter(i => i.enabled).map(i => {
    const meters = state[i.id]?.data?.meters || [];
    const top = meters.filter(x => x.pct != null).sort((a, b) => b.pct - a.pct)[0];
    const val = top ? Math.round(top.pct) + '%' : meters[0]?.detail ? meters[0].detail : state[i.id]?.error ? '!' : '…';
    return `${titleOf(i)}: ${val}`;
  });
  const msg = JSON.stringify({ mood: mood(maxPct()), tip: ['CapyU', ...lines].join('\n').slice(0, 127) });
  if (msg !== lastTray) { lastTray = msg; out({ t: 'op', op: 'tray', ...JSON.parse(msg) }); }
}
function push() { sendAll('state', state); updateTray(); }
function pushCfg() { hostOp('cfg', { lang: lang(), pinned: !!config.pinned, showBar: config.showBar !== false, barLeft: Number.isFinite(config.barLeft) ? config.barLeft : null, showPet: config.showPet !== false, petSize: config.petSize || 112, petX: Number.isFinite(config.petX) ? config.petX : null, petY: Number.isFinite(config.petY) ? config.petY : null }); }

// ---------- refresh ----------
function intervalMsFor(inst) {
  const fast = Math.max(1, Number(config.refreshFastMinutes) || 1);
  const slow = Math.max(1, Number(config.refreshSlowMinutes) || 10);
  return (FAST_TYPES.has(inst.type) ? fast : slow) * 60 * 1000;
}
async function refreshOne(inst, secretsAll, { manual = false } = {}) {
  const p = providers.byType[inst.type];
  if (!p || !inst.enabled) return;
  if (state[inst.id]?.loading) return;
  const now = Date.now();
  if (!manual && (backoffUntil.get(inst.id) || 0) > now) return;
  lastAttempt.set(inst.id, now);
  const t0 = Date.now();
  // The pending object identifies this request even if the same ID is reused.
  const pending = { ...state[inst.id], loading: true };
  state[inst.id] = pending;
  push();
  try {
    const data = await providers.withDeadline(p.fetch(inst.settings || {}, (secretsAll || loadSecrets())[inst.id] || {}, { manual }), 120000);
    if (state[inst.id] !== pending) return;
    backoffUntil.delete(inst.id);
    state[inst.id] = { loading: false, data, error: null, hint: null, updatedAt: Date.now() };
    log('ok', inst.type, inst.id, `took=${Date.now() - t0}ms`, (data.meters || []).map(m => `${m.label}=${m.pct == null ? (m.detail || '-') : Math.round(m.pct)}`).join(' | '));
    recordHistory(inst, data);          // first: attaches the recent burn rate (m.rate) that the run-out alert uses
    checkAlerts(inst, data);
    checkRunout(inst, data);
    checkBillingAlert(inst, data);
    saveStateCacheSoon();
  } catch (e) {
    if (state[inst.id] !== pending) return;
    if (e.status === 429 || /Rate Limit|429/i.test(e.message || '')) backoffUntil.set(inst.id, Date.now() + 3 * 60 * 1000);
    state[inst.id] = { ...(state[inst.id] || {}), loading: false, error: e.message || String(e), hint: e.hint || '', attemptedAt: Date.now() };
    log('ERR', inst.type, inst.id, e.message || String(e), e.hint ? '(' + e.hint + ')' : '');
  }
  push();
}
async function refreshAll({ manual = false } = {}) {
  pushIcons();
  checkAllBillingAlerts();
  const secrets = loadSecrets();
  for (const id of Object.keys(state)) if (!config.providers.find(p => p.id === id)) delete state[id];
  await Promise.all(config.providers.filter(p => p.enabled).map(p => refreshOne(p, secrets, { manual })));
}
let timer;
function tickSchedule() {
  checkAllBillingAlerts();
  const now = Date.now();
  const due = config.providers.filter(inst => {
    if (!inst.enabled || state[inst.id]?.loading) return false;
    if ((backoffUntil.get(inst.id) || 0) > now) return false;
    return now - (lastAttempt.get(inst.id) || 0) >= intervalMsFor(inst);
  });
  if (!due.length) return;
  const secrets = loadSecrets();
  for (const inst of due) refreshOne(inst, secrets);
}
function schedule() { clearInterval(timer); timer = setInterval(tickSchedule, 15000); }

async function autoDetectProviders() {
  const added = [];
  for (const p of providers.list) {
    if (typeof p.detect !== 'function') continue;
    if (config.providers.some(inst => inst.type === p.type)) continue;
    try {
      if (await p.detect()) { config.providers.push({ id: `${p.type}-1`, type: p.type, enabled: true, settings: {} }); added.push(p.type); }
    } catch {}
  }
  return added;
}

// ---------- IPC (renderer → core) ----------
function publicConfig() {
  const secrets = loadSecrets();
  return {
    ...config,
    autoStart: !!HELLO.autoStart,
    activeDays: loadHistory().activeDays || 0,
    langResolved: lang(),
    providers: config.providers.map(p => ({
      ...p,
      secretsSet: Object.fromEntries(Object.entries(secrets[p.id] || {}).map(([k, v]) => [k, !!v])),
    })),
  };
}
const invoke = {
  history: () => loadHistory().inst || {},
  forecast: () => forecast.estimateAll(loadHistory(), config, state, Date.now()),
  init: () => ({ catalog: providers.catalog(), config: publicConfig(), state, icons: iconMap(), version: VERSION }),
  'pick-icon': async (id) => {
    const f = await hostReq('pick-file', { title: tr('เลือกรูปโลโก้'), filter: tr('รูปภาพ') + '|' + Object.keys(MIME).map(e => '*.' + e).join(';') });
    if (!f) return iconMap();
    const buf = fs.readFileSync(f);
    if (buf.length > 1024 * 1024) { notify('ไฟล์ใหญ่เกินไป', 'เลือกรูปที่เล็กกว่า 1 MB'); return iconMap(); }
    const mime = MIME[path.extname(f).slice(1).toLowerCase()] || sniffMime(buf);
    loadIcons()['user:' + id] = `data:${mime};base64,${buf.toString('base64')}`;
    saveIcons();
    return iconMap();
  },
  'reset-icon': id => {
    loadIcons(); delete icons['user:' + id];
    const inst = config.providers.find(p => p.id === id);
    if (inst) for (const url of iconUrlsFor(inst)) delete icons[iconKey(url)];
    saveIcons();
    return iconMap();
  },
  'detect-providers': async () => {
    const added = await autoDetectProviders();
    config.autoDetectedCli = true;
    if (added.length) { saveConfig(config); log('auto-detected providers:', added.join(',')); refreshAll(); sendAll('config', publicConfig()); }
    return { config: publicConfig(), added };
  },
  refresh: async id => {
    if (id) { const inst = config.providers.find(p => p.id === id); if (inst) await refreshOne(inst, null, { manual: true }); }
    else await refreshAll({ manual: true });
    return state;
  },
  'save-provider': (inst, secretPatch) => {
    const i = config.providers.findIndex(p => p.id === inst.id);
    const clean = { id: inst.id, type: inst.type, enabled: inst.enabled !== false, settings: inst.settings || {} };
    if (i >= 0) config.providers[i] = clean; else config.providers.push(clean);
    saveConfig(config);
    if (secretPatch && Object.keys(secretPatch).length) {
      const s = { ...loadSecrets() };
      s[inst.id] = { ...(s[inst.id] || {}) };
      for (const [k, v] of Object.entries(secretPatch)) { if (v === null) delete s[inst.id][k]; else s[inst.id][k] = v; }
      saveSecrets(s);
    }
    backoffUntil.delete(clean.id);
    delete state[clean.id];
    saveStateCache();
    if (clean.enabled) { checkBillingAlert(clean, null); refreshOne(clean, null, { manual: true }); } else push();
    pushIcons(); sendAll('config', publicConfig());
    return publicConfig();
  },
  'remove-provider': id => {
    config.providers = config.providers.filter(p => p.id !== id);
    saveConfig(config);
    const s = { ...loadSecrets() }; delete s[id]; saveSecrets(s);
    if (loadIcons()['user:' + id]) { delete icons['user:' + id]; saveIcons(); }
    delete state[id]; lastAttempt.delete(id); backoffUntil.delete(id); forecast.forget(loadHistory(), id);
    saveStateCache();
    saveHistory();
    push();
    sendAll('config', publicConfig());
    return publicConfig();
  },
  'move-provider': (id, dir) => {
    const i = config.providers.findIndex(p => p.id === id); const j = i + dir;
    if (i >= 0 && j >= 0 && j < config.providers.length) { [config.providers[i], config.providers[j]] = [config.providers[j], config.providers[i]]; saveConfig(config); }
    sendAll('config', publicConfig());
    return publicConfig();
  },
  'save-prefs': prefs => {
    Object.assign(config, Insights.options(prefs));
    if (typeof prefs.allowCli === 'boolean') {
      config.allowCli = prefs.allowCli;
      config.allowGeminiUsage = false;
    }
    if (config.allowCli === false && typeof prefs.allowGeminiUsage === 'boolean') config.allowGeminiUsage = prefs.allowGeminiUsage;
    setCliEnabled(config.allowCli, config.allowGeminiUsage);
    if (prefs.refreshFastMinutes !== undefined) config.refreshFastMinutes = Math.max(1, Number(prefs.refreshFastMinutes) || 1);
    if (prefs.refreshSlowMinutes !== undefined) config.refreshSlowMinutes = Math.max(1, Number(prefs.refreshSlowMinutes) || 10);
    if (prefs.notifyRemain !== undefined) { config.notifyRemain = parseRemainTiers(prefs.notifyRemain); alerts.clear(); }
    if (prefs.notifyBillingDays !== undefined) {
      config.notifyBillingDays = parseBillingDays(prefs.notifyBillingDays);
      billingAlerts.clear(); saveBillingAlerts(); checkAllBillingAlerts();
    }
    if (prefs.pinned !== undefined) config.pinned = !!prefs.pinned;
    if (prefs.autoStart !== undefined) { HELLO.autoStart = !!prefs.autoStart; hostOp('autostart', { on: HELLO.autoStart }); }
    if (prefs.showBar !== undefined) config.showBar = !!prefs.showBar;
    if (Array.isArray(prefs.collapsedCards)) config.collapsedCards = prefs.collapsedCards.filter(x => typeof x === 'string').slice(0, 100);
    if (prefs.notifyRunout !== undefined) config.notifyRunout = !!prefs.notifyRunout;
    if (prefs.showPet !== undefined) config.showPet = !!prefs.showPet;
    if ([80,112,144].includes(prefs.petSize)) config.petSize = prefs.petSize;
    if (prefs.lang !== undefined) { config.lang = ['auto', 'th', 'en', 'zh'].includes(prefs.lang) ? prefs.lang : 'auto'; lastTray = ''; updateTray(); }
    if (prefs.resetBar) delete config.barLeft;
    saveConfig(config); schedule(); pushCfg();
    if (prefs.resetBar) hostOp('bar', { reset: true });
    sendAll('config', publicConfig());
    return publicConfig();
  },
};
const send = {
  'test-notify': () => {
    const tiers = parseRemainTiers(config.notifyRemain);
    const bDays = parseBillingDays(config.notifyBillingDays);
    const parts = [];
    if (tiers.length) parts.push(`โควตาเหลือ ${tiers.map(t => t + '%').join(', ')}`);
    if (bDays.length) parts.push(`ก่อนวันชำระ ${bDays.join(', ')} วัน`);
    if (config.notifyRunout !== false) parts.push('คาดว่าจะหมดก่อนรีเซ็ต');
    notify('CapyU · ทดสอบการแจ้งเตือน', parts.length ? `แจ้งเตือนเมื่อ: ${parts.join(' | ')}` : 'ตอนนี้ปิดการแจ้งเตือนไว้ทั้งหมด');
  },
  'open-log': () => hostOp('open', { target: LOG_FILE() }),
  'open-url': url => { if (/^https:\/\//.test(url)) hostOp('open', { target: url }); },
};
// menu clicks that need core state (tray + taskbar bar context menus are built by the host)
const menu = {
  refresh: () => refreshAll({ manual: true }),
  'showbar': v => { config.showBar = !!v; saveConfig(config); pushCfg(); sendAll('config', publicConfig()); },
  'resetbar': () => { delete config.barLeft; saveConfig(config); pushCfg(); hostOp('bar', { reset: true }); },
  'autostart': v => { HELLO.autoStart = !!v; sendAll('config', publicConfig()); },
  'showpet': v => { config.showPet = !!v; saveConfig(config); pushCfg(); sendAll('config', publicConfig()); },
  'pet-size': v => { if ([80,112,144].includes(v)) { config.petSize = v; saveConfig(config); pushCfg(); sendAll('config', publicConfig()); } },
  'pet-moved': v => { if (Array.isArray(v)) { config.petX = Math.round(v[0]); config.petY = Math.round(v[1]); saveConfig(config); pushCfg(); } },
  'bar-moved': left => { config.barLeft = Math.max(0, Math.round(left)); saveConfig(config); pushCfg(); },
};

async function onRpc(w, m) {
  if (m.k === 'invoke') {
    try {
      const fn = invoke[m.ch];
      if (!fn) throw new Error('unknown channel ' + m.ch);
      const value = await fn(...(m.args || []));
      out({ t: 'ui', w, msg: JSON.stringify({ id: m.id, value: value === undefined ? null : value }) });
    } catch (e) {
      out({ t: 'ui', w, msg: JSON.stringify({ id: m.id, error: e.message || String(e) }) });
    }
  } else if (m.k === 'send') {
    try { send[m.ch]?.(...(m.args || [])); } catch {}
  }
}

// ---------- boot ----------
async function boot() {
  DATA = HELLO.dataDir;
  fs.mkdirSync(DATA, { recursive: true });
  migrateLegacyData();
  log('boot hello', up());
  config = loadConfig();
  setCliEnabled(config.allowCli, config.allowGeminiUsage);
  billingAlerts = loadBillingAlerts();
  loadStateCache();
  const firstRun = !fs.existsSync(CONFIG_FILE());
  pushCfg();
  push();
  schedule();
  if (!config.autoDetectedCli) {
    const added = await autoDetectProviders();
    if (added.length) log('auto-detected providers:', added.join(','));
    config.autoDetectedCli = true;
    saveConfig(config);
    sendAll('config', publicConfig());
  } else if (firstRun) saveConfig(config);
  if (!config.seenIntro) { config.seenIntro = true; saveConfig(config); hostOp('popup', { show: true }); }
  refreshAll();
  log('boot refresh-started', up());
  setTimeout(() => diagnostics().catch(() => {}), 5000);
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (m.t === 'hello') { HELLO = m; boot().catch(e => log('boot error', e.stack || e.message)); }
    else if (m.t === 'rpc') onRpc(m.w, m.m);
    else if (m.t === 'res') { const r = pendingReq.get(m.id); if (r) { pendingReq.delete(m.id); r(m.value); } }
    else if (m.t === 'menu') { try { menu[m.id]?.(m.value); } catch {} }
  }
});
process.stdin.on('end', () => { flushUsage(); process.exit(0); });
process.on('uncaughtException', e => { log('uncaught', e.stack || e.message); });
process.on('unhandledRejection', e => { log('unhandled', (e && e.stack) || e); });
