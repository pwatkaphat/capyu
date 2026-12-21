// CapyU — tray popup that shows AI / dev-service usage. 100% local: no server, no account, no fees.
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, safeStorage, shell, dialog, net, Notification, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const providers = require('./providers');
const { setCliEnabled } = require('./providers/cli');
const I18N = require('./renderer/i18n.js');
// config.lang: 'auto' (Windows UI language) | 'th' | 'en' | 'zh'. Source strings are Thai; I18N translates at the edges.
const curLang = () => (config && config.lang && config.lang !== 'auto' ? config.lang : (() => { const l = (app.getLocale() || 'en').slice(0, 2); return l === 'th' || l === 'zh' ? l : 'en'; })());
const tr = s => I18N.translate(s, curLang());
const { DEFAULT_REMAIN_TIERS, DEFAULT_BILLING_DAYS, parseRemainTiers, parseBillingDays, createAlertTracker, createBillingTracker, createRunoutTracker } = require('./alerts');
const RO = require('./renderer/runout.js');

// ---------- one-time migration from the old product name (CapyUsage → CapyU) ----------
// userData folder is named after productName, so the rename would otherwise orphan config + tokens.
// "Local State" holds the key safeStorage uses for secrets.bin, so it must be copied too.
// Copy (not move) so the old folder stays as a backup and a still-running old instance isn't disturbed.
(function migrateLegacyData() {
  try {
    const cur = app.getPath('userData');
    const old = path.join(app.getPath('appData'), 'CapyUsage');
    if (!fs.existsSync(old) || fs.existsSync(path.join(cur, 'config.json')) || fs.existsSync(path.join(cur, 'secrets.bin'))) return;
    fs.mkdirSync(cur, { recursive: true });
    for (const f of ['config.json', 'secrets.bin', 'icons.json', 'alerts.json', 'Local State']) {
      try { fs.copyFileSync(path.join(old, f), path.join(cur, f)); } catch {}
    }
  } catch {}
})();

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
// A small tray/taskbar widget doesn't need the GPU process: skipping it starts faster and saves RAM.
app.disableHardwareAcceleration();

const W = 340, H = 580;
const DATA = () => app.getPath('userData');
const CONFIG_FILE = () => path.join(DATA(), 'config.json');
const SECRET_FILE = () => path.join(DATA(), 'secrets.bin');
const ICON_FILE = () => path.join(DATA(), 'icons.json');
const ALERTS_FILE = () => path.join(DATA(), 'alerts.json');

const FAST_TYPES = new Set(['claude', 'chatgpt', 'gemini', 'openrouter', 'deepseek']);
let win, tray, timer, bar, barTopTimer;
let lastHide = 0;
const lastAttempt = new Map(); // instanceId -> timestamp ms
const backoffUntil = new Map(); // instanceId -> timestamp ms (after 429)
const alerts = createAlertTracker();
const runoutAlerts = createRunoutTracker();
let billingAlerts = createBillingTracker();

// ---------- log (next to the .exe for the portable build; never contains tokens) ----------
const LOG_DIR = () => process.env.PORTABLE_EXECUTABLE_DIR || DATA();
function log(...parts) {
  try {
    const f = path.join(LOG_DIR(), 'capy-log.txt');
    if (fs.existsSync(f) && fs.statSync(f).size > 300 * 1024) fs.renameSync(f, f + '.old');
    fs.appendFileSync(f, `${new Date().toISOString()} ${parts.join(' ')}\n`);
  } catch {}
}
async function diagnostics() {
  const os = require('os');
  const home = (...p) => path.join(os.homedir(), ...p);
  const peek = (file, fn) => {
    try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return 'found ' + fn(j); }
    catch (e) { return fs.existsSync(file) ? 'unreadable: ' + e.message : 'missing'; }
  };
  log('==== start', app.getVersion(), process.platform, os.release(), 'electron', process.versions.electron);
  log('claude creds', home('.claude', '.credentials.json'), peek(home('.claude', '.credentials.json'), j => {
    const o = j.claudeAiOauth || {}; return `keys=${Object.keys(o)} expired=${o.expiresAt ? o.expiresAt < Date.now() : '?'}`; }));
  log('codex auth', peek(home('.codex', 'auth.json'), j => `keys=${Object.keys(j)} tokenKeys=${Object.keys(j.tokens || {})} mode=${j.auth_mode || ''} last_refresh=${j.last_refresh || ''}`));
  log('gemini creds', peek(home('.gemini', 'oauth_creds.json'), j => `keys=${Object.keys(j)} expired=${j.expiry_date ? j.expiry_date < Date.now() : '?'}`));
  log('gemini settings', peek(home('.gemini', 'settings.json'), j => `authType=${j.selectedAuthType || j.security?.auth?.selectedType || ''}`));
  for (const t of ['supabase', 'vercel', 'github']) {
    try { log(`${t} cli`, (await providers.byType[t]?.detect?.()) ? 'found' : 'missing'); } catch { log(`${t} cli err`); }
  }
  try { log('.codex dir', fs.readdirSync(home('.codex')).join(',')); } catch { log('.codex dir missing'); }
}

async function autoDetectProviders() {
  const added = [];
  for (const p of providers.list) {
    if (typeof p.detect !== 'function') continue;
    if (config.providers.some(inst => inst.type === p.type)) continue;
    try {
      if (await p.detect()) {
        const inst = { id: `${p.type}-1`, type: p.type, enabled: true, settings: {} };
        config.providers.push(inst);
        added.push(p.type);
      }
    } catch {}
  }
  return added;
}
let state = {}; // instanceId -> { loading, data, error, hint, updatedAt }

// ---------- last-known-state cache (usage numbers only — no tokens) ----------
// Lets the popup / taskbar strip show the previous numbers instantly at launch while fresh data loads.
// Makes no network requests of its own, so it costs no quota or tokens.
const STATE_FILE = () => path.join(DATA(), 'state-cache.json');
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
const HIST_FILE = () => path.join(DATA(), 'usage-history.json');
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
    fs.mkdirSync(DATA(), { recursive: true });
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
    const out = {};
    for (const [id, v] of Object.entries(state)) if (v?.data) out[id] = { data: v.data, updatedAt: v.updatedAt };
    fs.mkdirSync(DATA(), { recursive: true });
    fs.writeFileSync(STATE_FILE(), JSON.stringify(out));
  } catch {}
}

// ---------- auto-start (portable build runs from a temp folder, so point at the real exe) ----------
const EXE = () => process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
const getAutoStart = () => app.getLoginItemSettings({ path: EXE() }).openAtLogin;
const setAutoStart = on => app.setLoginItemSettings({ openAtLogin: !!on, path: EXE() });

// ---------- storage ----------
const DEFAULT_CONFIG = {
  refreshFastMinutes: 1,
  refreshSlowMinutes: 10,
  notifyRemain: [...DEFAULT_REMAIN_TIERS],
  notifyBillingDays: [...DEFAULT_BILLING_DAYS],
  pinned: false,
  showBar: true,
  providers: [
    { id: 'claude-1', type: 'claude', enabled: true, settings: {} },
    { id: 'chatgpt-1', type: 'chatgpt', enabled: true, settings: {} },
    { id: 'gemini-1', type: 'gemini', enabled: true, settings: {} },
  ],
};

function loadConfig() {
  try {
    const loaded = JSON.parse(fs.readFileSync(CONFIG_FILE(), 'utf8'));
    const merged = { ...DEFAULT_CONFIG, ...loaded };
    if (loaded.refreshFastMinutes === undefined) merged.refreshFastMinutes = DEFAULT_CONFIG.refreshFastMinutes;
    if (loaded.refreshSlowMinutes === undefined) merged.refreshSlowMinutes = DEFAULT_CONFIG.refreshSlowMinutes;
    if (loaded.notifyRemain === undefined) merged.notifyRemain = [...DEFAULT_REMAIN_TIERS];
    if (loaded.notifyBillingDays === undefined) merged.notifyBillingDays = [...DEFAULT_BILLING_DAYS];
    return merged;
  } catch { return JSON.parse(JSON.stringify(DEFAULT_CONFIG)); }
}
function saveConfig(c) { fs.mkdirSync(DATA(), { recursive: true }); fs.writeFileSync(CONFIG_FILE(), JSON.stringify(c, null, 2)); }
function loadBillingAlerts() {
  try { return createBillingTracker(JSON.parse(fs.readFileSync(ALERTS_FILE(), 'utf8'))); }
  catch { return createBillingTracker(); }
}
function saveBillingAlerts() {
  try { fs.mkdirSync(DATA(), { recursive: true }); fs.writeFileSync(ALERTS_FILE(), JSON.stringify(billingAlerts.snapshot())); } catch {}
}

// Secrets are encrypted with Windows DPAPI (safeStorage) — only your Windows user can decrypt them.
function loadSecrets() {
  try {
    const buf = fs.readFileSync(SECRET_FILE());
    return JSON.parse(safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf8'));
  } catch { return {}; }
}
function saveSecrets(s) {
  fs.mkdirSync(DATA(), { recursive: true });
  const json = JSON.stringify(s);
  fs.writeFileSync(SECRET_FILE(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(json) : Buffer.from(json));
}

let config;

// ---------- provider logos ----------
// Each service's own icon is downloaded once from its website (favicon) on this PC and cached in icons.json.
// Users can also pick their own image file per card.
let icons = null; // { 'user:<id>': dataUrl, 'auto:<url>': dataUrl | '' }
const iconsInFlight = new Set();
function loadIcons() { if (!icons) { try { icons = JSON.parse(fs.readFileSync(ICON_FILE(), 'utf8')); } catch { icons = {}; } } return icons; }
function saveIcons() { fs.mkdirSync(DATA(), { recursive: true }); fs.writeFileSync(ICON_FILE(), JSON.stringify(icons)); }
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
function iconStatus(url) { // 'ok' | 'fail' | 'unknown'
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
    let res;
    try { res = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': ua } }); }
    catch { res = await net.fetch(url, { headers: { 'User-Agent': ua } }); } // Windows proxy / antivirus certs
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
  const out = {};
  for (const inst of config.providers) {
    if (icons['user:' + inst.id]) { out[inst.id] = icons['user:' + inst.id]; continue; }
    const bundled = providers.bundledIcon(providers.byType[inst.type]);
    if (bundled) { out[inst.id] = bundled; continue; }
    for (const url of iconUrlsFor(inst)) {
      const st = iconStatus(url);
      if (st === 'ok') { out[inst.id] = icons[iconKey(url)]; break; }
      if (st === 'unknown') { fetchIcon(url); break; }
      // failed recently: try the next source
    }
  }
  return out;
}
function pushIcons() { sendAll('icons', iconMap()); }

// ---------- refresh ----------
function titleOf(inst) {
  const customLabel = (inst.settings?.label || '').trim();
  if (customLabel) return customLabel;
  const p = providers.byType[inst.type];
  return p?.title?.(inst.settings || {}) || p?.name || inst.type;
}
function checkAlerts(inst, data) {
  if (Insights.quiet(config)) return;
  const tiers = parseRemainTiers(config.notifyRemain);
  if (!tiers.length || !Notification.isSupported()) return;
  for (const m of data?.meters || []) {
    if (m.pct == null) continue;
    const hit = alerts.check(`${inst.id}|${m.label}`, m.pct, m.resetsAt, tiers);
    if (!hit) continue;
    try {
      const title = hit.tier <= 5
        ? `🚨 CapyU · ${titleOf(inst)} เหลือน้อยมาก!`
        : hit.tier <= 10
          ? `⚠ CapyU · ${titleOf(inst)} ใกล้หมดแล้ว!`
          : `CapyU · ${titleOf(inst)} เหลือ ≤ ${hit.tier}%`;
      const body = `${m.label}: เหลือ ${hit.rem}% (ใช้ไป ${hit.used}%)${m.detail ? ` · ${m.detail}` : ''}`;
      const n = new Notification({
        title: tr(title),
        body: tr(body),
        icon: path.join(__dirname, '..', 'assets', 'icon.png'),
        urgency: hit.tier <= 5 ? 'critical' : 'normal',
      });
      n.on('click', () => toggle(true));
      n.show();
      log('alert', inst.type, inst.id, `${m.label} remain=${hit.rem}% (tier<=${hit.tier}%)`);
    } catch {}
  }
}
function checkRunout(inst, data) {
  if (Insights.quiet(config)) return;
  if (config.notifyRunout === false) return;
  const now = Date.now();
  for (const m of data?.meters || []) {
    const hit = runoutAlerts.check(`${inst.id}|${m.label}`, RO.analyze(m, now), now);
    if (!hit) continue;
    const L = curLang(), d = RO.describe(L, m, now);
    if (!Notification.isSupported()) return;
    try {
      const n = new Notification({ title: tr(`⏳ CapyU · ${titleOf(inst)} จะหมดก่อนรีเซ็ต!`), body: tr(`${m.label}: ${d.risk}${d.reset ? ' · ' + d.reset : ''}`), icon: path.join(__dirname, '..', 'assets', 'icon.png') });
      n.on('click', () => toggle(true));
      n.show();
    } catch {}
    log('runout-alert', inst.type, inst.id, `${m.label} lead=${Math.round(hit.leadMs / 60000)}m gap=${Math.round(hit.gapMs / 60000)}m`);
  }
}
function checkBillingAlert(inst, data) {
  if (Insights.quiet(config)) return;
  if (!inst || !inst.enabled || !Notification.isSupported()) return;
  const days = parseBillingDays(config.notifyBillingDays);
  if (!days.length) return;
  const spec = (inst.settings?.billingDate || '').trim() || data?.billingDate || '';
  if (!spec) return;
  const hit = billingAlerts.check(inst.id, spec, days);
  if (!hit) return;
  saveBillingAlerts();
  const amount = (inst.settings?.billingAmount || '').trim() || data?.billingAmount || '';
  const amtText = amount ? ` · ${amount}` : '';
  const title = hit.daysLeft === 0
    ? `🚨 CapyU · ${titleOf(inst)} ครบกำหนดชำระวันนี้!`
    : hit.daysLeft === 1
      ? `🚨 CapyU · ${titleOf(inst)} พรุ่งนี้ครบกำหนดชำระเงิน!`
      : `💳 CapyU · ${titleOf(inst)} ใกล้ถึงวันชำระเงิน`;
  const body = hit.daysLeft === 0
    ? `ครบกำหนดชำระวันนี้ (${hit.thaiDate})${amtText}`
    : hit.daysLeft === 1
      ? `เหลือ 1 วัน (${hit.thaiDate})${amtText}`
      : `อีก ${hit.daysLeft} วันครบกำหนดชำระ (${hit.thaiDate})${amtText}`;
  try {
    const n = new Notification({
      title: tr(title),
      body: tr(body),
      icon: path.join(__dirname, '..', 'assets', 'icon.png'),
      urgency: hit.daysLeft <= 1 ? 'critical' : 'normal',
    });
    n.on('click', () => toggle(true));
    n.show();
    log('billing-alert', inst.type, inst.id, `due=${hit.dueDate} daysLeft=${hit.daysLeft} (tier<=${hit.tier}d)`);
  } catch {}
}
function checkAllBillingAlerts() {
  for (const inst of config.providers) {
    if (inst.enabled) checkBillingAlert(inst, state[inst.id]?.data);
  }
}
function sendAll(ch, data) { for (const w of [win, bar, pet]) if (w && !w.isDestroyed()) w.webContents.send(ch, data); }
function push() { sendAll('state', state); updateTray(); }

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
    if (e.status === 429 || /Rate Limit|429/i.test(e.message || '')) {
      backoffUntil.set(inst.id, Date.now() + 3 * 60 * 1000);
    }
    state[inst.id] = { ...(state[inst.id] || {}), loading: false, error: e.message || String(e), hint: e.hint || '', attemptedAt: Date.now() };
    log('ERR', inst.type, inst.id, e.message || String(e), e.hint ? '(' + e.hint + ')' : '', e.stack && !e.hint ? e.stack.split('\n')[1] : '');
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

function tickSchedule() {
  checkAllBillingAlerts();
  const now = Date.now();
  const due = config.providers.filter(inst => {
    if (!inst.enabled || state[inst.id]?.loading) return false;
    if ((backoffUntil.get(inst.id) || 0) > now) return false;
    const prev = lastAttempt.get(inst.id) || 0;
    return now - prev >= intervalMsFor(inst);
  });
  if (!due.length) return;
  const secrets = loadSecrets();
  for (const inst of due) refreshOne(inst, secrets);
}

function schedule() {
  clearInterval(timer);
  timer = setInterval(tickSchedule, 15000);
}

// ---------- tray ----------
function maxPct() {
  let m = 0;
  for (const inst of config.providers) {
    if (!inst.enabled) continue;
    for (const meter of state[inst.id]?.data?.meters || []) if (meter.pct != null) m = Math.max(m, meter.pct);
  }
  return m;
}
function mood(p) { return p >= 90 ? 'panic' : p >= 60 ? 'worried' : 'chill'; }
const iconCache = {};
function trayIcon(m) {
  if (!iconCache[m]) iconCache[m] = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', `tray-${m}.png`));
  return iconCache[m];
}
function updateTray() {
  if (!tray) return;
  const p = maxPct();
  tray.setImage(trayIcon(mood(p)));
  const lines = config.providers.filter(i => i.enabled).map(i => {
    const meters = state[i.id]?.data?.meters || [];
    const top = meters.filter(x => x.pct != null).sort((a, b) => b.pct - a.pct)[0];
    const name = titleOf(i);
    const val = top ? Math.round(top.pct) + '%' : meters[0]?.detail ? meters[0].detail : state[i.id]?.error ? '!' : '…';
    return `${name}: ${val}`;
  });
  tray.setToolTip(['CapyU', ...lines].join('\n').slice(0, 127));
}

function positionWindow(anchor) {
  const tb = anchor || tray.getBounds();
  const d = screen.getDisplayNearestPoint({ x: tb.x, y: tb.y });
  const wa = d.workArea;
  let x = Math.round(tb.x + tb.width / 2 - W / 2);
  let y = tb.y < wa.y + wa.height / 2 ? wa.y + 8 : wa.y + wa.height - H - 8; // taskbar top or bottom
  if (anchor && anchor.isPet) {                                   // next to the pet, never on top of it
    x = tb.x - W - 8 >= wa.x ? tb.x - W - 8 : tb.x + tb.width + 8;
    y = Math.min(Math.max(tb.y + tb.height - H, wa.y + 8), wa.y + wa.height - H - 8);
  } else if (tb.x === 0 && tb.y === 0) { x = wa.x + wa.width - W - 12; y = wa.y + wa.height - H - 12; }
  x = Math.min(Math.max(x, wa.x + 8), wa.x + wa.width - W - 8);
  if (pet && !pet.isDestroyed() && pet.isVisible()) {            // keep the pet visible beside the popup
    const pb = pet.getBounds();
    if (x < pb.x + pb.width && x + W > pb.x && y < pb.y + pb.height && y + H > pb.y && pb.x - W - 8 >= wa.x) x = pb.x - W - 8;
  }
  win.setPosition(x, y, false);
}

function toggle(force, anchor) {
  if (!win) return;
  if (force === undefined && !win.isVisible() && Date.now() - lastHide < 350) return; // click that just blurred it
  const show = force !== undefined ? force : !win.isVisible();
  if (show) {
    if (!config.pinned || !win._placed) { positionWindow(anchor); win._placed = true; }
    win.show(); win.focus();
  } else win.hide();
}

// ---------- taskbar bar ----------
// A slim always-on-top strip that sits on the Windows taskbar (drag the ⋮ grip to move it left/right).
function taskbarRect(d) {
  const b = d.bounds, w = d.workArea;
  if (w.height < b.height && w.y + w.height < b.y + b.height) return { edge: 'bottom', y: w.y + w.height, h: b.y + b.height - (w.y + w.height) };
  if (w.y > b.y) return { edge: 'top', y: b.y, h: w.y - b.y };
  return { edge: 'none', y: b.y + b.height - 48, h: 48 }; // auto-hide / vertical taskbar: sit at the bottom edge
}
let barWidth = 160;
function placeBar() {
  if (!bar || bar.isDestroyed()) return;
  const d = screen.getPrimaryDisplay();
  const tr = taskbarRect(d);
  const h = Math.max(28, Math.min(64, tr.h || 48));
  const left = Number.isFinite(config.barLeft) ? config.barLeft : 8;
  let x = Math.round(d.bounds.x + left);
  x = Math.max(d.bounds.x, Math.min(x, d.bounds.x + d.bounds.width - barWidth));
  bar._placing = true;
  bar.setBounds({ x, y: tr.y, width: Math.round(barWidth), height: h });
  bar._placing = false;
}
function createBar() {
  if (bar && !bar.isDestroyed()) return;
  bar = new BrowserWindow({
    width: barWidth, height: 40, show: false, frame: false, resizable: false, skipTaskbar: true, transparent: true,
    hasShadow: false, alwaysOnTop: true, fullscreenable: false, maximizable: false, minimizable: false, focusable: true,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  bar.setAlwaysOnTop(true, 'screen-saver');
  bar.loadFile(path.join(__dirname, 'renderer', 'bar.html'));
  bar.once('ready-to-show', () => { placeBar(); bar.showInactive(); });
  bar.on('moved', () => {
    if (bar._placing) return;
    const d = screen.getPrimaryDisplay();
    const [x] = bar.getPosition();
    config.barLeft = Math.max(0, Math.round(x - d.bounds.x));
    saveConfig(config);
    placeBar(); // snap back onto the taskbar row
  });
  bar.on('closed', () => { bar = null; });
}
// ---------- Capy desktop pet ----------
// A small transparent always-on-top window with the mascot (click = open CapyU, drag = move, right-click = menu).
let pet = null;
const PET_W = 240, PET_H = 250;
function petSize() { return [80,112,144].includes(config.petSize) ? config.petSize : 112; }
function placePet() {
  if (!pet || pet.isDestroyed()) return;
  const wa = screen.getPrimaryDisplay().workArea;
  let x = Number.isFinite(config.petX) ? config.petX : wa.x + wa.width - PET_W - 8;
  let y = Number.isFinite(config.petY) ? config.petY : wa.y + wa.height - PET_H + 4;
  const d = screen.getDisplayNearestPoint({ x: x + PET_W / 2, y: y + PET_H / 2 }).bounds;
  x = Math.max(d.x - (PET_W - petSize()) / 2, Math.min(x, d.x + d.width - (PET_W + petSize()) / 2)); y = Math.max(d.y, Math.min(y, d.y + d.height - PET_H));
  pet.setPosition(Math.round(x), Math.round(y));
}
function createPet() {
  if (pet && !pet.isDestroyed()) return;
  pet = new BrowserWindow({
    width: PET_W, height: PET_H, show: false, frame: false, resizable: false, skipTaskbar: true, transparent: true,
    hasShadow: false, alwaysOnTop: true, fullscreenable: false, maximizable: false, minimizable: false, focusable: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  pet.setAlwaysOnTop(true, 'screen-saver');
  pet.loadFile(path.join(__dirname, 'renderer', 'pet.html'));
  const showIt = () => { if (pet && !pet.isDestroyed() && !pet.isVisible()) { placePet(); pet.showInactive(); } };
  pet.once('ready-to-show', showIt);
  pet.webContents.once('did-finish-load', () => setTimeout(showIt, 400));   // transparent windows sometimes never fire ready-to-show
  // Allow clicks through the empty area around the sprite and its bubble.
  const overlay = pet;
  let ignored = false, captured = false;
  overlay.webContents.on('ipc-message', (_event, channel, value) => {
    if (channel === 'pet-capture') captured = !!value;
  });
  const hitTest = setInterval(() => {
    if (captured || !overlay.isVisible()) return;
    const bounds = overlay.getBounds(), cursor = screen.getCursorScreenPoint();
    const outside = Math.abs(cursor.x - bounds.x - bounds.width / 2) > petSize()/2 ||
      cursor.y < bounds.y + bounds.height - 4 - Math.ceil(petSize()*144/160);
    if (outside !== ignored) overlay.setIgnoreMouseEvents(ignored = outside);
  }, 60);
  overlay.on('closed', () => { clearInterval(hitTest); if (pet === overlay) pet = null; });
}
function destroyPet() { if (pet && !pet.isDestroyed()) pet.destroy(); pet = null; }
ipcMain.on('pet-click', () => toggle(undefined, pet && !pet.isDestroyed() ? { ...pet.getBounds(), isPet: true } : undefined));
ipcMain.on('pet-move', (_e, dx, dy) => { if (!pet || pet.isDestroyed()) return; const [x, y] = pet.getPosition(); pet.setPosition(Math.round(x + Number(dx) || x), Math.round(y + Number(dy) || y)); });
ipcMain.on('pet-drop', () => { if (!pet || pet.isDestroyed()) return; const [x, y] = pet.getPosition(); config.petX = x; config.petY = y; placePet(); [config.petX, config.petY] = pet.getPosition(); saveConfig(config); });
ipcMain.on('pet-menu', () => {
  if (!pet || pet.isDestroyed()) return;
  Menu.buildFromTemplate([
    { label: tr('เปิด CapyU'), click: () => toggle(true, pet && !pet.isDestroyed() ? { ...pet.getBounds(), isPet: true } : undefined) },
    { label: tr('รีเฟรชตอนนี้'), click: () => refreshAll({ manual: true }) },
    { label: { th: 'ถาม Capy', en: 'Ask Capy', zh: '问问 Capy' }[curLang()], click: () => {
      toggle(true, pet && !pet.isDestroyed() ? { ...pet.getBounds(), isPet: true } : undefined);
      win.webContents.send('ask-capy');
    } },
    { label: { th: 'ขนาด Capy', en: 'Capy size', zh: 'Capy 大小' }[curLang()],
      submenu: [80,112,144].map(size => ({
        label: size + ' px', type: 'radio', checked: petSize() === size,
        click: () => { config.petSize = size; saveConfig(config); placePet(); sendAll('config', publicConfig()); },
      })) },
    { label: { th: 'ซ่อนตัว Capy', en: 'Hide Capy', zh: '隐藏 Capy' }[curLang()], click: () => { config.showPet = false; saveConfig(config); destroyPet(); sendAll('config', publicConfig()); } },
    { type: 'separator' },
    { label: tr('ออก'), click: () => { app.isQuitting = true; app.quit(); } },
  ]).popup();
});
function destroyBar() { if (bar && !bar.isDestroyed()) bar.destroy(); bar = null; }
// Windows raises the taskbar above other windows when it is clicked; keep the bar on top.
barTopTimer = setInterval(() => { if (bar && !bar.isDestroyed() && bar.isVisible()) bar.moveTop(); }, 2000);

function createWindow() {
  win = new BrowserWindow({
    width: W, height: H, show: false, frame: false, resizable: false, skipTaskbar: true,
    alwaysOnTop: true, transparent: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#202020' : '#f3f3f3', fullscreenable: false, maximizable: false,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  nativeTheme.on('updated', () => { try { win && !win.isDestroyed() && win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#202020' : '#f3f3f3'); } catch {} });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.once('did-finish-load', () => log('boot popup-loaded', Math.round(process.uptime() * 1000) + 'ms'));
  win.on('blur', () => { if (!config.pinned && !win.webContents.isDevToolsOpened()) win.hide(); });
  win.on('hide', () => { lastHide = Date.now(); });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

function createTray() {
  tray = new Tray(trayIcon('chill'));
  tray.on('click', () => toggle());
  tray.setContextMenu(null);
  tray.on('right-click', () => {
    tray.popUpContextMenu(Menu.buildFromTemplate([
      { label: 'เปิด CapyU', click: () => toggle(true) },
      { label: 'รีเฟรชตอนนี้', click: () => refreshAll({ manual: true }) },
      { label: 'แสดงแถบบน Taskbar', type: 'checkbox', checked: config.showBar !== false,
        click: m => { config.showBar = m.checked; saveConfig(config); m.checked ? createBar() : destroyBar(); sendAll('config', publicConfig()); } },
      { label: tr('แสดงตัว Capy บนหน้าจอ'), type: 'checkbox', checked: config.showPet !== false,
        click: m => { config.showPet = m.checked; saveConfig(config); m.checked ? createPet() : destroyPet(); sendAll('config', publicConfig()); } },
      { label: 'เปิดไฟล์ log', click: () => shell.openPath(path.join(LOG_DIR(), 'capy-log.txt')) },
      { type: 'separator' },
      { label: 'เปิดพร้อม Windows', type: 'checkbox', checked: getAutoStart(),
        click: m => setAutoStart(m.checked) },
      { type: 'separator' },
      { label: 'ออก', click: () => { app.isQuitting = true; app.quit(); } },
    ]));
  });
  updateTray();
}

// ---------- IPC ----------
function publicConfig() {
  const secrets = loadSecrets();
  return {
    ...config,
    autoStart: getAutoStart(),
    activeDays: loadHistory().activeDays || 0,
    langResolved: curLang(),
    providers: config.providers.map(p => ({
      ...p,
      // tell the UI which secret fields are filled, never the values
      secretsSet: Object.fromEntries(Object.entries(secrets[p.id] || {}).map(([k, v]) => [k, !!v])),
    })),
  };
}

ipcMain.handle('history', () => loadHistory().inst || {});
ipcMain.handle('forecast', () => forecast.estimateAll(loadHistory(), config, state, Date.now()));
ipcMain.handle('init', () => ({ catalog: providers.catalog(), config: publicConfig(), state, icons: iconMap(), version: app.getVersion() }));
ipcMain.handle('pick-icon', async (_e, id) => {
  const r = await dialog.showOpenDialog(win, { title: 'เลือกรูปโลโก้', properties: ['openFile'],
    filters: [{ name: 'รูปภาพ', extensions: Object.keys(MIME) }] });
  if (r.canceled || !r.filePaths[0]) return iconMap();
  const f = r.filePaths[0];
  const buf = fs.readFileSync(f);
  if (buf.length > 1024 * 1024) { dialog.showErrorBox('ไฟล์ใหญ่เกินไป', 'เลือกรูปที่เล็กกว่า 1 MB'); return iconMap(); }
  const mime = MIME[path.extname(f).slice(1).toLowerCase()] || sniffMime(buf);
  loadIcons()['user:' + id] = `data:${mime};base64,${buf.toString('base64')}`;
  saveIcons();
  return iconMap();
});
ipcMain.handle('reset-icon', (_e, id) => {
  loadIcons();
  delete icons['user:' + id];
  const inst = config.providers.find(p => p.id === id);
  if (inst) for (const url of iconUrlsFor(inst)) delete icons[iconKey(url)];
  saveIcons();
  return iconMap();
});
ipcMain.handle('detect-providers', async () => {
  const added = await autoDetectProviders();
  config.autoDetectedCli = true;
  if (added.length) {
    saveConfig(config);
    log('auto-detected providers:', added.join(','));
    refreshAll();
    sendAll('config', publicConfig());
  }
  return { config: publicConfig(), added };
});
ipcMain.handle('refresh', async (_e, id) => {
  if (id) { const inst = config.providers.find(p => p.id === id); if (inst) await refreshOne(inst, null, { manual: true }); }
  else await refreshAll({ manual: true });
  return state;
});
ipcMain.handle('save-provider', async (_e, inst, secretPatch) => {
  const i = config.providers.findIndex(p => p.id === inst.id);
  const clean = { id: inst.id, type: inst.type, enabled: inst.enabled !== false, settings: inst.settings || {} };
  if (i >= 0) config.providers[i] = clean; else config.providers.push(clean);
  saveConfig(config);
  if (secretPatch && Object.keys(secretPatch).length) {
    const s = loadSecrets();
    s[inst.id] = { ...(s[inst.id] || {}) };
    for (const [k, v] of Object.entries(secretPatch)) { if (v === null) delete s[inst.id][k]; else s[inst.id][k] = v; }
    saveSecrets(s);
  }
  backoffUntil.delete(clean.id);
  delete state[clean.id];
  saveStateCache();
  if (clean.enabled) { checkBillingAlert(clean, null); refreshOne(clean, null, { manual: true }); } else push();
  pushIcons();
  sendAll('config', publicConfig());
  return publicConfig();
});
ipcMain.handle('remove-provider', (_e, id) => {
  config.providers = config.providers.filter(p => p.id !== id);
  saveConfig(config);
  const s = loadSecrets(); delete s[id]; saveSecrets(s);
  if (loadIcons()['user:' + id]) { delete icons['user:' + id]; saveIcons(); }
  delete state[id]; lastAttempt.delete(id); backoffUntil.delete(id); forecast.forget(loadHistory(), id);
  saveStateCache();
  saveHistory();
  push();
  sendAll('config', publicConfig());
  return publicConfig();
});
ipcMain.handle('move-provider', (_e, id, dir) => {
  const i = config.providers.findIndex(p => p.id === id); const j = i + dir;
  if (i >= 0 && j >= 0 && j < config.providers.length) {
    [config.providers[i], config.providers[j]] = [config.providers[j], config.providers[i]];
    saveConfig(config);
  }
  sendAll('config', publicConfig());
  return publicConfig();
});
ipcMain.handle('save-prefs', (_e, prefs) => {
  Object.assign(config, Insights.options(prefs));
  if (typeof prefs.allowCli === 'boolean') {
    config.allowCli = prefs.allowCli;
    config.allowGeminiUsage = false;
  }
  if (config.allowCli === false && typeof prefs.allowGeminiUsage === 'boolean') config.allowGeminiUsage = prefs.allowGeminiUsage;
  setCliEnabled(config.allowCli, config.allowGeminiUsage);
  if (prefs.refreshFastMinutes !== undefined) config.refreshFastMinutes = Math.max(1, Number(prefs.refreshFastMinutes) || 1);
  if (prefs.refreshSlowMinutes !== undefined) config.refreshSlowMinutes = Math.max(1, Number(prefs.refreshSlowMinutes) || 10);
  if (prefs.notifyRemain !== undefined) {
    config.notifyRemain = parseRemainTiers(prefs.notifyRemain);
    alerts.clear();
  }
  if (prefs.notifyBillingDays !== undefined) {
    config.notifyBillingDays = parseBillingDays(prefs.notifyBillingDays);
    billingAlerts.clear();
    saveBillingAlerts();
    checkAllBillingAlerts();
  }
  if (prefs.pinned !== undefined) config.pinned = !!prefs.pinned;
  if (prefs.autoStart !== undefined) setAutoStart(prefs.autoStart);
  if (prefs.lang !== undefined) config.lang = ['auto', 'th', 'en', 'zh'].includes(prefs.lang) ? prefs.lang : 'auto';
  if (Array.isArray(prefs.collapsedCards)) config.collapsedCards = prefs.collapsedCards.filter(x => typeof x === 'string').slice(0, 100);
  if (prefs.notifyRunout !== undefined) config.notifyRunout = !!prefs.notifyRunout;
  if (prefs.showPet !== undefined) { config.showPet = !!prefs.showPet; config.showPet ? createPet() : destroyPet(); }
  if ([80,112,144].includes(prefs.petSize)) { config.petSize = prefs.petSize; if (pet && !pet.isDestroyed()) placePet(); }
  if (prefs.showBar !== undefined) { config.showBar = !!prefs.showBar; config.showBar ? createBar() : destroyBar(); }
  if (prefs.resetBar) { delete config.barLeft; placeBar(); }
  saveConfig(config); schedule();
  sendAll('config', publicConfig());
  return publicConfig();
});
ipcMain.on('test-notify', () => {
  if (!Notification.isSupported()) return;
  const tiers = parseRemainTiers(config.notifyRemain);
  const bDays = parseBillingDays(config.notifyBillingDays);
  const parts = [];
  if (tiers.length) parts.push(`โควตาเหลือ ${tiers.map(t => t + '%').join(', ')}`);
  if (bDays.length) parts.push(`ก่อนวันชำระ ${bDays.join(', ')} วัน`);
  if (config.notifyRunout !== false) parts.push('คาดว่าจะหมดก่อนรีเซ็ต');
  try {
    const n = new Notification({
      title: tr('CapyU · ทดสอบการแจ้งเตือน'),
      body: tr(parts.length ? `แจ้งเตือนเมื่อ: ${parts.join(' | ')}` : 'ตอนนี้ปิดการแจ้งเตือนไว้ทั้งหมด'),
      icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    });
    n.on('click', () => toggle(true));
    n.show();
  } catch {}
});
ipcMain.on('bar-size', (_e, w) => { const nw = Math.max(60, Math.min(900, Math.ceil(Number(w) || 160))); if (nw !== barWidth) { barWidth = nw; placeBar(); } });
ipcMain.on('bar-click', () => toggle(undefined, bar && !bar.isDestroyed() ? bar.getBounds() : undefined));
ipcMain.on('bar-menu', () => {
  if (!bar || bar.isDestroyed()) return;
  Menu.buildFromTemplate([
    { label: 'เปิด CapyU', click: () => toggle(true, bar && !bar.isDestroyed() ? bar.getBounds() : undefined) },
    { label: 'รีเฟรชตอนนี้', click: () => refreshAll({ manual: true }) },
    { type: 'separator' },
    { label: 'รีเซ็ตตำแหน่งแถบ', click: () => { delete config.barLeft; saveConfig(config); placeBar(); } },
    { label: 'ซ่อนแถบบน Taskbar', click: () => { config.showBar = false; saveConfig(config); destroyBar(); sendAll('config', publicConfig()); } },
    { label: tr('แสดงตัว Capy บนหน้าจอ'), type: 'checkbox', checked: config.showPet !== false, click: m => { config.showPet = m.checked; saveConfig(config); m.checked ? createPet() : destroyPet(); sendAll('config', publicConfig()); } },
    { label: 'เปิดไฟล์ log', click: () => shell.openPath(path.join(LOG_DIR(), 'capy-log.txt')) },
    { type: 'separator' },
    { label: 'ออก', click: () => { app.isQuitting = true; app.quit(); } },
  ]).popup({ window: bar });
});
ipcMain.on('open-log', () => shell.openPath(path.join(LOG_DIR(), 'capy-log.txt')));
ipcMain.on('hide', () => win && win.hide());
ipcMain.on('quit', () => { app.isQuitting = true; app.quit(); });
ipcMain.on('open-url', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

// ---------- boot ----------
app.on('second-instance', () => toggle(true));
app.on('before-quit', () => { flushUsage(); clearInterval(timer); clearInterval(barTopTimer); });
app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('th.co.robocloud.capyu');
  log('boot ready', Math.round(process.uptime() * 1000) + 'ms');
  config = loadConfig();
  setCliEnabled(config.allowCli, config.allowGeminiUsage);
  billingAlerts = loadBillingAlerts();
  loadStateCache();            // last known numbers → cards are filled the moment the popup opens
  const firstRun = !fs.existsSync(CONFIG_FILE());
  createWindow();
  createTray();
  if (config.showBar !== false) createBar();
  if (config.showPet !== false) createPet();
  screen.on('display-metrics-changed', () => { placeBar(); placePet(); });
  screen.on('display-added', placeBar);
  screen.on('display-removed', placeBar);
  schedule();
  // show once on first launch so people know where it lives
  if (!config.seenIntro) { config.seenIntro = true; saveConfig(config); win.once('ready-to-show', () => toggle(true)); }
  // CLI auto-detection spawns child processes: do it after the UI exists, then refresh whatever it added.
  if (!config.autoDetectedCli) {
    const added = await autoDetectProviders();
    if (added.length) log('auto-detected providers:', added.join(','));
    config.autoDetectedCli = true;
    saveConfig(config);
    sendAll('config', publicConfig());
  } else if (firstRun) saveConfig(config);
  refreshAll();
  setTimeout(() => diagnostics().catch(() => {}), 5000);
});
app.on('window-all-closed', e => e.preventDefault());
