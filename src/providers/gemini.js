// Gemini usage — combines:
// 1) Live Gemini model quotas from Antigravity CLI (agy), with local turn counts if agy is missing
// 2) Gemini Code Assist quota (loadCodeAssist + retrieveUserQuota) for licensed enterprise GCP accounts
// 3) Official GCP Cloud Monitoring + Service Usage for Gemini API (generativelanguage.googleapis.com)
const fs = require('fs');
const path = require('path');
const { geminiUsageEnabled, readGeminiUsage } = require('./cli');
const { http, home, readJsonFile, clampPct, toIso, fmtNum, ProviderError } = require('./util');

// OAuth client of the open-source Gemini CLI (installed-app client; its source documents the value as non-secret).
// The client secret is deliberately NOT stored in this repository (secret scanners flag it). To renew an expired token
// itself, CapyU reads it at runtime from the user's own installed Gemini CLI (npm global package), or from the
// CAPY_GEMINI_CLIENT_SECRET env var / the card's optional "clientSecret" setting. If none is found, the user is told to
// run `gemini` once (the CLI renews oauth_creds.json itself). Antigravity (`agy`) mode never needs any of this.
const CLIENT_ID = '681255809395-oo8ft2oprdrnp9e3aqf6av3hmdib135j.apps.googleusercontent.com';
let discoveredSecret;   // undefined = not looked up yet, '' = not found
function discoverClientSecret() {
  if (discoveredSecret !== undefined) return discoveredSecret;
  discoveredSecret = '';
  const roots = [process.env.APPDATA && path.join(process.env.APPDATA, 'npm', 'node_modules'), process.env.npm_config_prefix && path.join(process.env.npm_config_prefix, 'node_modules')].filter(Boolean);
  for (const root of roots) {
    const dir = path.join(root, '@google', 'gemini-cli', 'bundle');
    let files; try { files = fs.readdirSync(dir).filter(f => f.endsWith('.js')); } catch { continue; }
    for (const f of files) {
      try {
        const m = /OAUTH_CLIENT_SECRET\s*=\s*["']([^"']{20,})["']/.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (m) return (discoveredSecret = m[1]);
      } catch { /* unreadable chunk */ }
    }
  }
  return discoveredSecret;
}
const clientSecret = settings => (settings && settings.clientSecret) || process.env.CAPY_GEMINI_CLIENT_SECRET || discoverClientSecret();
const BASE = 'https://cloudcode-pa.googleapis.com/v1internal';

const caches = new Map(); // key = `${credFile}|${envProject}`

function getCache(key) {
  let c = caches.get(key);
  if (!c) { c = { token: null, exp: 0, project: null, tier: '', note: '', gcpProj: null, gcpProjName: '', dailyLimit: null }; caches.set(key, c); }
  return c;
}

// Compute exact UTC timestamps of today's 00:00 and tomorrow's 00:00 in America/Los_Angeles (PT)
function pacificDayWindow(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const partsOf = d => Object.fromEntries(fmt.formatToParts(d).filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]));
  const ptMidnightUtc = (y, m, d) => {
    let guess = Date.UTC(y, m - 1, d, 8, 0, 0);
    for (let i = 0; i < 2; i++) {
      const p = partsOf(new Date(guess));
      const got = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
      const want = Date.UTC(y, m - 1, d, 0, 0, 0);
      guess += (want - got);
    }
    return guess;
  };
  const p = partsOf(now);
  const startMs = ptMidnightUtc(p.year, p.month, p.day);
  const nextDate = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
  const nextResetMs = ptMidnightUtc(nextDate.getUTCFullYear(), nextDate.getUTCMonth() + 1, nextDate.getUTCDate());
  return { startMs, nextResetIso: new Date(nextResetMs).toISOString() };
}

// Reuse live quota for five minutes unless manually refreshed.
const AGY_TTL_MS = 5 * 60 * 1000;
let agyCache = null;
async function fetchAntigravityQuota({ force = false } = {}) {
  if (!geminiUsageEnabled()) { agyCache = null; return null; }
  if (!force && agyCache && Date.now() - agyCache.at < AGY_TTL_MS) return agyCache.value;
  const value = await runAntigravityQuota();
  if (value) agyCache = { at: Date.now(), value };
  return value;
}
async function runAntigravityQuota() {
  const unavailable = () => new ProviderError(
    'ดึงโควตา Gemini จาก Antigravity CLI ไม่ได้',
    'เปิด agy ใน Terminal แล้วตรวจว่า /usage แสดงโควตา จากนั้นกดรีเฟรชใน CapyU'
  );
  let result;
  try {
    result = JSON.parse(await readGeminiUsage(home()));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw unavailable();
  }

  const groups = result?.command?.data?.groups;
  if (result?.status !== 'SUCCESS' || result?.command?.name !== 'usage' || !Array.isArray(groups)) {
    throw unavailable();
  }
  const gemini = groups.find(group => /^gemini(?: models)?$/i.test(group?.name));
  const buckets = Array.isArray(gemini?.buckets) ? gemini.buckets : [];
  const meters = [];
  for (const [window, label] of [['5h', 'Gemini · 5 ชม.'], ['weekly', 'Gemini · สัปดาห์']]) {
    const bucket = buckets.find(entry => entry?.window === window);
    const remaining = bucket?.remaining_fraction;
    if (!Number.isFinite(remaining) || remaining < 0 || remaining > 1) continue;
    meters.push({
      label,
      pct: (1 - remaining) * 100,
      detail: `เหลือ ${Math.round(remaining * 100)}%`,
      resetsAt: typeof bucket.reset_time === 'string' ? toIso(bucket.reset_time) : null,
    });
  }
  if (!meters.length) throw unavailable();
  return { plan: 'AGY CLI', meters, note: 'โควตาจาก /usage · แถบแสดงเปอร์เซ็นต์ที่ใช้ไป' };
}

function readAntigravityCliUsage(settings = {}) {
  const customDir = (settings.brainDir || '').trim();
  if (!customDir && process.env.CAPY_NO_CLI_AUTO === '1') return null;
  const brainDir = customDir || home('.gemini', 'antigravity-cli', 'brain');
  let dirs;
  try { dirs = fs.readdirSync(brainDir); } catch { return null; }

  const now = Date.now();
  const h5 = now - 5 * 3600e3;
  const d1 = now - 24 * 3600e3;
  const d7 = now - 7 * 86400e3;

  let c5 = 0, c24 = 0, c7 = 0;
  let t5 = 0, t24 = 0, t7 = 0;

  for (const id of dirs) {
    const f = path.join(brainDir, id, '.system_generated', 'logs', 'transcript.jsonl');
    let st;
    try { st = fs.statSync(f); } catch { continue; }
    if (st.mtimeMs < d7) continue;
    let raw;
    try { raw = fs.readFileSync(f, 'utf8'); } catch { continue; }
    for (const line of raw.split('\n')) {
      if (!line.includes('PLANNER_RESPONSE')) continue;
      let j;
      try { j = JSON.parse(line); } catch { continue; }
      if (j.type !== 'PLANNER_RESPONSE') continue;
      const ms = Date.parse(j.created_at || '');
      if (!isFinite(ms) || ms < d7 || ms > now + 60000) continue;
      const tok = (Number(j.input_tokens) || 0) + (Number(j.output_tokens) || 0) + (Number(j.cache_read_tokens) || 0);
      c7++; t7 += tok;
      if (ms >= d1) { c24++; t24 += tok; }
      if (ms >= h5) { c5++; t5 += tok; }
    }
  }

  if (c7 === 0 && (settings.mode || '').toLowerCase() !== 'cli') return null;

  return [
    ['CLI 5 ชม.', c5, t5],
    ['CLI 24 ชม.', c24, t24],
    ['CLI 7 วัน', c7, t7],
  ].map(([label, turns, tokens]) => ({
    label,
    pct: null,
    detail: `${fmtNum(turns)} รอบ` + (tokens ? ` · ${fmtNum(tokens)} tok` : ''),
  }));
}

async function accessToken(creds, cache, settings) {
  if (cache.token && cache.exp > Date.now() + 60000) return cache.token;
  if (creds.access_token && Number(creds.expiry_date) > Date.now() + 60000) {
    cache.token = creds.access_token;
    cache.exp = Number(creds.expiry_date);
    return creds.access_token;
  }
  if (!creds.refresh_token) throw new ProviderError('token หมดอายุ', 'รัน "gemini" หนึ่งครั้งให้มันล็อกอินใหม่');
  const body = new URLSearchParams({
    client_id: CLIENT_ID, client_secret: clientSecret(settings), refresh_token: creds.refresh_token, grant_type: 'refresh_token',
  }).toString();
  const r = await http('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  }).catch(() => { throw new ProviderError('ต่ออายุ token ไม่สำเร็จ', 'รัน "gemini" หนึ่งครั้งเพื่อล็อกอินใหม่'); });
  cache.token = r.access_token;
  cache.exp = Date.now() + (Number(r.expires_in) || 3000) * 1000;
  return cache.token;
}

function prettyModel(id) {
  return String(id || 'model').replace(/^models\//, '').replace(/^gemini-/, 'Gemini ').replace(/-/g, ' ');
}

function formatIneligible(ineligible) {
  const first = Array.isArray(ineligible) && ineligible[0];
  if (!first) return null;
  if (first.reasonCode === 'UNSUPPORTED_CLIENT') {
    return new ProviderError(
      'Google ปิดสิทธิ์ Free Tier ของ Gemini CLI OAuth แล้ว',
      'บัญชีส่วนตัวต้องย้ายไปใช้ Antigravity หรือถ้ามี Google Cloud Project ที่มีสิทธิ์ Gemini Code Assist (Standard/Enterprise) ให้ใส่ Project ID ใน ⚙'
    );
  }
  return new ProviderError(
    `บัญชีไม่มีสิทธิ์ใช้งาน (${first.reasonCode || 'INELIGIBLE'})`,
    first.reasonMessage || 'ใส่ Google Cloud Project ID ที่มีสิทธิ์ Gemini Code Assist ใน ⚙'
  );
}

// The Cloud Monitoring + Service Usage reads cost 3 round trips and only change slowly, while the 1-minute AI tick only needs the
// local CLI quota. Cache a SUCCESSFUL read for 10 min; drop it when the PT day rolls over (the "today" meter would be stale),
// or when the project / daily limit settings change. Failures are never cached.
const GCP_TTL = 10 * 60e3;
async function cachedGcp(cache, now, sig, loader) {
  const day = pacificDayWindow(new Date(now)).startMs;
  const c = cache.gcpData;
  if (c && c.day === day && c.sig === sig && now - c.at < GCP_TTL) return c.data;
  const data = await loader();
  if (data) cache.gcpData = { at: now, day, sig, data };
  return data;
}

async function fetchGeminiApiFromGcp(token, envProject, settings, cache) {
  const headers = { Authorization: `Bearer ${token}` };
  let projId = envProject || cache.gcpProj;
  let projName = cache.gcpProjName || projId || '';

  if (!projId) {
    const res = await http('https://cloudresourcemanager.googleapis.com/v1/projects', { headers });
    const active = (res.projects || []).filter(p => p.lifecycleState === 'ACTIVE');
    const picked = active.find(p => /^gen-lang-client/i.test(p.projectId))
      || active.find(p => /gemini/i.test(p.name || p.projectId || ''))
      || active[0];
    if (!picked) return null;
    projId = picked.projectId;
    projName = picked.name || picked.projectId;
    cache.gcpProj = projId;
    cache.gcpProjName = projName;
  }

  let dailyLimit = Number(settings.dailyLimit) > 0 ? Number(settings.dailyLimit) : cache.dailyLimit;
  if (!dailyLimit) {
    try {
      const su = await http(`https://serviceusage.googleapis.com/v1beta1/projects/${encodeURIComponent(projId)}/services/generativelanguage.googleapis.com/consumerQuotaMetrics?pageSize=50`, { headers });
      const freeMetric = (su.metrics || []).find(m => /generate_content_free_tier_requests$/i.test(m.metric || ''));
      const dayLim = freeMetric?.consumerQuotaLimits?.find(l => /^1\/d\//i.test(l.unit || ''));
      const val = Number(dayLim?.quotaBuckets?.[0]?.effectiveLimit);
      if (val > 0) dailyLimit = val;
    } catch {}
    dailyLimit = dailyLimit || 1500;
    cache.dailyLimit = dailyLimit;
  }

  const now = new Date();
  const { startMs: ptDayStart, nextResetIso } = pacificDayWindow(now);
  const weekStart = now.getTime() - 7 * 86400e3;
  const monthAgo = new Date(now.getTime() - 30 * 86400e3);

  const qs = new URLSearchParams({
    filter: 'metric.type="serviceruntime.googleapis.com/api/request_count" AND resource.labels.service="generativelanguage.googleapis.com"',
    'interval.startTime': monthAgo.toISOString(),
    'interval.endTime': now.toISOString(),
  });
  const mon = await http(`https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(projId)}/timeSeries?${qs}`, { headers });

  let todayReq = 0, today429 = 0;
  let weekReq = 0, week429 = 0;
  let monthReq = 0, month429 = 0, monthGen = 0, monthLive = 0;

  for (const ts of mon.timeSeries || []) {
    const code = String(ts.metric?.labels?.response_code || '');
    const is429 = code === '429';
    const method = String(ts.resource?.labels?.method || '');
    const isLive = /BidiGenerateContent|AuthTokenService/i.test(method);
    const isGen = !isLive && /GenerateContent|StreamGenerateContent/i.test(method);

    for (const pt of ts.points || []) {
      const v = Number(pt.value?.int64Value ?? pt.value?.doubleValue ?? 0);
      if (!v) continue;
      monthReq += v;
      if (is429) month429 += v;
      if (isGen) monthGen += v;
      else if (isLive) monthLive += v;

      const endMs = Date.parse(pt.interval?.endTime || '');
      if (isFinite(endMs)) {
        if (endMs >= weekStart) {
          weekReq += v;
          if (is429) week429 += v;
        }
        if (endMs >= ptDayStart) {
          todayReq += v;
          if (is429) today429 += v;
        }
      }
    }
  }

  const meters = [
    {
      label: 'Gemini API วันนี้ (PT)',
      pct: clampPct((todayReq / dailyLimit) * 100),
      detail: `${fmtNum(todayReq)} / ${fmtNum(dailyLimit)} req` + (today429 ? ` · 429: ${fmtNum(today429)}` : ''),
      resetsAt: nextResetIso,
    },
    {
      label: 'Gemini API 7 วัน',
      pct: null,
      detail: `${fmtNum(weekReq)} req` + (week429 ? ` · 429: ${fmtNum(week429)}` : ''),
    },
    {
      label: 'Gemini API 30 วัน',
      pct: null,
      detail: `${fmtNum(monthReq)} req` + (month429 ? ` · 429: ${fmtNum(month429)}` : ''),
    },
  ];
  const noteParts = [`โปรเจกต์: ${projName || projId}`];
  if (monthGen > 0 || monthLive > 0) {
    const sub = [];
    if (monthGen > 0) sub.push(`Gen ${fmtNum(monthGen)}`);
    if (monthLive > 0) sub.push(`Live ${fmtNum(monthLive)}`);
    noteParts.push(`30วัน: ${sub.join(' / ')}`);
  }
  return { plan: 'API', meters, note: noteParts.join(' · '), monthReq, month429 };
}

module.exports = {
  type: 'gemini',
  _cachedGcp: cachedGcp,   // exported for unit tests only
  name: 'Gemini',
  color: '#4f8cf7',
  glyph: 'g',
  description: 'โควตา Gemini จาก Antigravity CLI (5 ชม. / สัปดาห์), Gemini Code Assist หรือ Gemini API',
  iconAsset: 'mascots/gemini.svg',
  iconUrls: ['https://www.google.com/s2/favicons?domain=gemini.google.com&sz=64', 'https://gemini.google.com/favicon.ico', 'https://www.google.com/favicon.ico'],
  fields: [
    { key: 'mode', label: 'แหล่งข้อมูล (auto / cli / api)', type: 'text', placeholder: 'auto (ใช้โควตาจาก agy ก่อน)' },
    { key: 'credPath', label: 'ไฟล์ oauth_creds.json (เว้นว่าง = ค่าเริ่มต้น)', type: 'text', placeholder: '%USERPROFILE%\\.gemini\\oauth_creds.json' },
    { key: 'project', label: 'Google Cloud project ID (เว้นว่าง = หาอัตโนมัติ)', type: 'text', placeholder: 'เช่น gen-lang-client-xxx (ไม่ใช่ตัวเลข project number)' },
    { key: 'dailyLimit', label: 'โควตา Gemini API รายวัน (req/วัน · เว้นว่าง = อัตโนมัติ)', type: 'number', placeholder: '1500' },
  ],
  async fetch(settings = {}, _secrets, ctx = {}) {
    const mode = String(settings.mode || 'auto').trim().toLowerCase();
    // agy can fail transiently (slow start while Windows boots, a busy machine). Retry once, and if it still fails
    // fall through to the log / API sources below instead of failing the whole card; only report the agy error if
    // nothing else produces data.
    let agyError = null, agyQuota = null;
    if (mode !== 'api') {
      for (let attempt = 0; attempt < 2 && !agyQuota; attempt++) {
        try { agyQuota = await fetchAntigravityQuota({ force: !!ctx.manual }); agyError = null; break; }
        catch (e) { agyError = e; if (attempt === 0) await new Promise(r => setTimeout(r, 1500)); }
      }
    }
    if (agyQuota) return agyQuota;
    if (agyError) {
      try { return await this.fetchFallback(settings, mode); }
      catch (e) { throw (e && /Project ID|ต้องเป็นชื่อ/.test(e.message || '')) ? e : agyError; }
    }
    return this.fetchFallback(settings, mode);
  },
  async fetchFallback(settings = {}, mode = 'auto') {

    const cliNote = !geminiUsageEnabled()
      ? 'ปิดการอ่านโควตา Gemini ผ่าน agy อยู่ · ค่า API แยกจากโควตา 5 ชม. และรายสัปดาห์'
      : 'สถิติจาก log ในเครื่อง · เปิด agy เพื่อดูโควตาจริงด้วย /usage';
    const envProject = (settings.project || process.env.GOOGLE_CLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT_ID || '').trim() || undefined;
    if (envProject && /^\d+$/.test(envProject)) {
      throw new ProviderError('Project ID ต้องเป็นชื่อโปรเจกต์ ไม่ใช่ตัวเลข', 'ใช้ Project ID (เช่น my-project-123) แทน Project Number ใน ⚙');
    }

    const cliUsage = mode === 'api' ? null : readAntigravityCliUsage(settings);
    if (mode === 'cli') {
      if (!cliUsage) throw new ProviderError('ไม่พบ log ของ Antigravity CLI', 'ใช้งาน agy อย่างน้อย 1 ครั้ง แล้วกดรีเฟรช');
      return { plan: 'AGY CLI', meters: cliUsage, note: cliNote };
    }

    const credFile = settings.credPath || home('.gemini', 'oauth_creds.json');
    const creds = readJsonFile(credFile);
    if (!creds) {
      if (cliUsage) return { plan: 'AGY CLI', meters: cliUsage, note: cliNote };
      throw new ProviderError('ไม่พบ token ของ Gemini CLI', 'ติดตั้ง Gemini CLI แล้วรัน "gemini" เลือก Login with Google');
    }

    const cache = getCache(`${credFile}|${envProject || ''}`);
    const token = await accessToken(creds, cache, settings);
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    // Step 1: Try Gemini Code Assist quota first (for enterprise/licensed accounts)
    let fallbackErr = null;
    let project = cache.project;
    if (!project) {
      try {
        const lca = await http(`${BASE}:loadCodeAssist`, {
          method: 'POST', headers,
          body: { cloudaicompanionProject: envProject, metadata: { ideType: 'IDE_UNSPECIFIED', platform: 'PLATFORM_UNSPECIFIED', pluginType: 'GEMINI', duetProject: envProject } },
        });
        const lp = lca.cloudaicompanionProject;
        project = (lp && (lp.id || lp)) || (lca.currentTier ? envProject : null) || null;
        const tier = lca.paidTier || lca.currentTier;
        if (tier) {
          cache.tier = String(tier.name || tier.id || '').replace(/-tier$/i, '').replace(/^Gemini Code Assist( for)?\s*/i, '').toUpperCase().slice(0, 12);
        }
        const credits = lca.paidTier?.availableCredits;
        if (Array.isArray(credits) && credits.length) {
          const total = credits.reduce((s, c) => s + (Number(c.creditAmount) || 0), 0);
          if (total > 0) cache.note = `AI Credits คงเหลือ: ${total.toLocaleString('en-US')}`;
        }
        if (project) cache.project = project;
        else fallbackErr = formatIneligible(lca.ineligibleTiers) || new ProviderError('ยังไม่มี Google Cloud project สำหรับ Gemini CLI', 'ใส่ Google Cloud Project ID ใน ⚙');
      } catch (e) {
        if (e.status === 401) { cache.token = null; cache.exp = 0; throw new ProviderError('token หมดอายุ', 'รัน "gemini" หนึ่งครั้งเพื่อล็อกอินใหม่'); }
        fallbackErr = e.status === 403
          ? new ProviderError('บัญชี Google นี้ยังไม่มีสิทธิ์ Gemini Code Assist', 'ใส่ Google Cloud project ID ใน ⚙')
          : e;
      }
    }

    if (project) {
      try {
        const q = await http(`${BASE}:retrieveUserQuota`, { method: 'POST', headers, body: { project } });
        const buckets = (q.buckets || []).filter(b => b.remainingFraction !== undefined);
        const byModel = new Map();
        for (const b of buckets) {
          const k = b.modelId || 'all';
          if (!byModel.has(k) || /request/i.test(b.tokenType || '')) byModel.set(k, b);
        }
        const meters = [...byModel.values()]
          .map(b => ({ label: prettyModel(b.modelId), pct: clampPct((1 - Number(b.remainingFraction)) * 100), resetsAt: toIso(b.resetTime) }))
          .filter(m => !/vertex/i.test(m.label))
          .sort((a, b) => b.pct - a.pct)
          .slice(0, 4);
        if (meters.length) return { plan: cache.tier || '', meters, note: cache.note || '' };
        fallbackErr = new ProviderError('ยังไม่มีข้อมูลโควตา', 'ลองใช้ Gemini CLI สักครั้งแล้วกดรีเฟรช');
      } catch (e) {
        if (e.status === 401) { cache.token = null; cache.exp = 0; throw new ProviderError('token หมดอายุ', 'รัน "gemini" หนึ่งครั้งเพื่อล็อกอินใหม่'); }
        if (e.status === 403) cache.project = null;
        fallbackErr = e.status === 403
          ? new ProviderError('ไม่มีสิทธิ์ดูโควตา Code Assist ของโปรเจกต์นี้', 'ตรวจไลเซนส์ Gemini Code Assist ใน Google Cloud Console')
          : e;
      }
    }

    // Step 2: Official GCP Cloud Monitoring + Service Usage for Gemini API
    let apiData = null;
    try { apiData = await cachedGcp(cache, Date.now(), `${envProject || ''}|${settings.dailyLimit || ''}`, () => fetchGeminiApiFromGcp(token, envProject, settings, cache)); } catch {}

    // Combine local Antigravity CLI coding usage + Gemini API when in auto mode
    if (cliUsage) {
      const meters = [...cliUsage];
      if (apiData && apiData.meters[0]) meters.push(apiData.meters[0]);
      const noteParts = [cliNote];
      if (apiData) {
        noteParts.push(`API 30วัน: ${fmtNum(apiData.monthReq)} req` + (apiData.month429 ? ` (429: ${fmtNum(apiData.month429)})` : ''));
      }
      return { plan: 'AGY CLI', meters, note: noteParts.join(' · ') };
    }

    if (apiData) return { plan: apiData.plan, meters: apiData.meters, note: apiData.note };
    throw fallbackErr || new ProviderError('ดึงข้อมูลโควตา Gemini ไม่ได้', 'รัน "gemini" หรือใส่ Google Cloud Project ID ใน ⚙');
  },
};
