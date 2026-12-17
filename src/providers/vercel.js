// Vercel usage this billing month via the official REST API (GET /v1/billing/charges, FOCUS JSONL).
const fs = require('fs');
const path = require('path');
const { http, home, readJsonFile, monthRange, fmtNum, ProviderError } = require('./util');

const DEFAULT_LIMITS = 'Fast Data Transfer=100\nEdge Requests=1000000\nFunction Invocations=1000000\nImage Optimization=5000';
// Public OAuth client ID of the open-source Vercel CLI (vercel npm package).
const VERCEL_CLI_CLIENT_ID = 'cl_HYyOPBNtFMfHhaUn9L4QPfTZz6TP47bp';

function parseLimits(text) {
  const out = [];
  for (const line of String(text || '').split(/[\n,]/)) {
    const m = line.match(/^\s*(.+?)\s*=\s*([\d.]+)\s*$/);
    if (m) out.push({ name: m[1].toLowerCase(), limit: Number(m[2]) });
  }
  return out;
}

function readVercelCli() {
  if (process.env.CAPY_NO_CLI_AUTO === '1') return {};
  const dirs = [
    process.env.APPDATA ? path.join(process.env.APPDATA, 'com.vercel.cli', 'Data') : '',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'com.vercel.cli', 'Data') : '',
    home('.local', 'share', 'com.vercel.cli'),
    home('Library', 'Application Support', 'com.vercel.cli'),
    home('.config', 'vercel'),
  ].filter(Boolean);
  for (const d of dirs) {
    const authFile = path.join(d, 'auth.json');
    const auth = readJsonFile(authFile);
    if (auth && (auth.token || auth.refreshToken)) {
      const config = readJsonFile(path.join(d, 'config.json')) || {};
      return { auth, authFile, config, dir: d };
    }
  }
  return {};
}

async function refreshVercelCliToken(cli) {
  if (!cli.auth?.refreshToken) return '';
  const r = await http('https://api.vercel.com/login/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: VERCEL_CLI_CLIENT_ID,
      grant_type: 'refresh_token',
      refresh_token: cli.auth.refreshToken,
    }).toString(),
  });
  if (!r || !r.access_token) return '';
  // Persist rotated token + refreshToken back to Vercel CLI auth.json so CLI stays logged in.
  const updated = {
    ...cli.auth,
    token: r.access_token,
    expiresAt: Math.floor(Date.now() / 1000) + (Number(r.expires_in) || 3600),
    ...(r.refresh_token ? { refreshToken: r.refresh_token } : {}),
  };
  try {
    const tmp = cli.authFile + '.capy.tmp';
    fs.writeFileSync(tmp, JSON.stringify(updated, null, 2));
    fs.renameSync(tmp, cli.authFile);
  } catch {
    try { fs.writeFileSync(cli.authFile, JSON.stringify(updated, null, 2)); } catch {}
  }
  cli.auth = updated;
  return r.access_token;
}

// Team billing info (period start/end, plan) only changes once a month: keep it for 30 min instead of one extra
// request on every refresh. A 401/403 on the billing call still triggers a token refresh below.
const TEAM_TTL = 30 * 60 * 1000;
const teamCache = new Map(); // teamId -> { info, at }

const pick = (o, ...keys) => { for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k]; return undefined; };

module.exports = {
  type: 'vercel',
  name: 'Vercel',
  color: '#f2f2f2',
  glyph: '▲',
  description: 'ปริมาณการใช้และค่าใช้จ่ายเดือนนี้ (Data Transfer, Edge Requests, Functions ฯลฯ) — อ่านและต่ออายุจาก Vercel CLI อัตโนมัติ หรือใส่ Access Token',
  iconUrls: ['https://www.google.com/s2/favicons?domain=vercel.com&sz=64', 'https://vercel.com/favicon.ico'],
  fields: [
    { key: 'token', label: 'Access Token (เว้นว่าง = อ่านจาก Vercel CLI)', type: 'secret', help: 'อ่านและต่ออายุจาก Vercel CLI อัตโนมัติ หรือสร้าง token ถาวรที่ vercel.com/account/settings/tokens' },
    { key: 'teamId', label: 'Team ID (เว้นว่าง = ใช้จาก Vercel CLI / บัญชีส่วนตัว)', type: 'text', placeholder: 'team_xxx' },
    { key: 'limits', label: 'โควตาที่จะเทียบ (ชื่อบริการ=จำนวน ต่อบรรทัด)', type: 'textarea', default: DEFAULT_LIMITS },
  ],
  detect() { const c = readVercelCli(); return !!(c.auth?.token || c.auth?.refreshToken); },
  async fetch(settings = {}, secrets = {}) {
    const cli = readVercelCli();
    const manualToken = (secrets && secrets.token) || '';
    let token = manualToken || cli.auth?.token || '';
    if (!manualToken && !token && !cli.auth?.refreshToken) {
      throw new ProviderError('ยังไม่ได้ใส่ token', 'กด ⚙ แล้วใส่ Vercel Access Token จาก vercel.com/account/settings/tokens');
    }
    const cliExpired = !manualToken && (!token || (cli.auth?.expiresAt && Number(cli.auth.expiresAt) * 1000 < Date.now() + 60000));
    if (cliExpired) {
      try {
        token = await refreshVercelCliToken(cli);
      } catch {
        token = '';
      }
      if (!token) {
        throw new ProviderError('token ของ Vercel CLI หมดอายุ', 'รัน "npx vercel login" หรือใส่ Access Token ถาวรจาก vercel.com/account/settings/tokens ใน ⚙');
      }
    }
    const teamId = (settings.teamId || '').trim() || cli.config?.currentTeam || '';
    let usedToken = token;
    let refreshed = false;
    const refreshOnce = async () => {
      if (refreshed || manualToken || !cli.auth?.refreshToken) return '';
      refreshed = true;
      const fresh = await refreshVercelCliToken(cli);
      if (fresh) usedToken = fresh;
      return fresh || '';
    };
    const fetchTeamInfo = tk => http(`https://api.vercel.com/v2/teams/${encodeURIComponent(teamId)}`, {
      headers: { Authorization: `Bearer ${tk}` },
    });
    let teamInfo = null;
    const cachedTeam = teamId ? teamCache.get(teamId) : null;
    if (cachedTeam && Date.now() - cachedTeam.at < TEAM_TTL) teamInfo = cachedTeam.info;
    else if (teamId) {
      try {
        teamInfo = await fetchTeamInfo(usedToken);
        if (teamInfo) teamCache.set(teamId, { info: teamInfo, at: Date.now() });
      } catch (e) {
        if (e.status === 401 || e.status === 403) {
          try {
            const fresh = await refreshOnce();
            if (fresh) { teamInfo = await fetchTeamInfo(fresh); if (teamInfo) teamCache.set(teamId, { info: teamInfo, at: Date.now() }); }
          } catch {
            teamInfo = null;
          }
        }
      }
    }
    const nowMs = Date.now();
    const periodStart = Number(teamInfo?.billing?.period?.start);
    const periodEnd = Number(teamInfo?.billing?.period?.end);
    const hasPeriod = Number.isFinite(periodStart) && periodStart > 0 && periodStart <= nowMs;
    const fromMs = hasPeriod ? periodStart : monthRange(new Date(nowMs)).start.getTime();
    // Vercel /v1/billing/charges uses 1-day granularity (exclusive `to`): span >= 24h avoids 404 costs_not_found on day 1,
    // while clamping to nowMs (after 24h) avoids fetching future projected rows.
    let toMs = Math.max(nowMs, fromMs + 86400e3);
    if (hasPeriod && Number.isFinite(periodEnd) && periodEnd >= fromMs + 86400e3) toMs = Math.min(toMs, periodEnd);
    const qs = new URLSearchParams({ from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString() });
    if (teamId) qs.set('teamId', teamId);
    const callBilling = tk => http(`https://api.vercel.com/v1/billing/charges?${qs}`, {
      headers: { Authorization: `Bearer ${tk}` }, raw: true, timeoutMs: 60000,
    });
    let text;
    try {
      text = await callBilling(usedToken);
    } catch (e) {
      let err = e;
      if ((e.status === 401 || e.status === 403) && !refreshed) {
        try {
          const fresh = await refreshOnce();
          if (fresh) text = await callBilling(fresh);
        } catch (e2) {
          err = e2;
        }
      }
      if (text === undefined) {
        if (err.status === 404 && (err.code === 'costs_not_found' || /costs_not_found|costs not found/i.test(err.message || ''))) {
          text = '';
        } else if ((err.status === 401 || err.status === 403) && !manualToken) {
          throw new ProviderError('token ของ Vercel CLI หมดอายุหรือไม่มีสิทธิ์', 'รัน "npx vercel login" หรือใส่ Access Token ถาวรจาก vercel.com/account/settings/tokens ใน ⚙');
        } else if (err.status === 403) {
          throw new ProviderError('token ไม่มีสิทธิ์ดู billing', 'ใช้ token ของเจ้าของบัญชี/ทีม หรือใส่ Team ID ให้ถูก');
        } else if ((err.status === 400 || err.status === 404) && !teamId) {
          throw new ProviderError('ต้องระบุ Team ID', 'ดูได้ที่ Vercel → Settings → General → Team ID (บัญชี Hobby ก็มี)');
        } else if (err.status === 404) {
          throw new ProviderError('ไม่พบข้อมูล billing ของทีมนี้', 'ตรวจสอบ Team ID ที่ Vercel → Settings → General → Team ID');
        } else {
          throw err;
        }
      }
    }
    const bInfo = teamInfo?.billing || {};
    const plan = bInfo.plan ? String(bInfo.plan).toUpperCase() : '';
    const billingDate = bInfo.period?.end ? new Date(Number(bInfo.period.end)).toISOString().slice(0, 10) : '';
    const proItem = bInfo.invoiceItems?.pro;
    const billingAmount = proItem && proItem.price && proItem.quantity ? `$${((Number(proItem.price) * Number(proItem.quantity)) / 100).toFixed(0)}` : '';
    const agg = new Map();
    let cost = 0;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let r; try { r = JSON.parse(line); } catch { continue; }
      const name = pick(r, 'ServiceName', 'serviceName', 'ChargeDescription') || 'Other';
      const qty = Number(pick(r, 'ConsumedQuantity', 'consumedQuantity', 'PricingQuantity') || 0);
      const unit = pick(r, 'ConsumedUnit', 'consumedUnit', 'PricingUnit') || '';
      const c = Number(pick(r, 'BilledCost', 'billedCost', 'EffectiveCost') || 0);
      cost += c;
      const a = agg.get(name) || { name, qty: 0, unit, cost: 0 };
      a.qty += qty; a.cost += c; agg.set(name, a);
    }
    const limits = parseLimits(settings.limits === undefined ? DEFAULT_LIMITS : settings.limits);
    const meters = [];
    for (const a of agg.values()) {
      const lim = limits.find(l => l.limit > 0 && (a.name.toLowerCase().includes(l.name) || l.name.includes(a.name.toLowerCase())));
      meters.push({
        label: a.name,
        pct: lim ? Math.min(100, (a.qty / lim.limit) * 100) : null,
        detail: lim ? `${fmtNum(a.qty)} / ${fmtNum(lim.limit)} ${a.unit}`.trim() : `${fmtNum(a.qty)} ${a.unit}`.trim(),
        _w: lim ? 1e9 + (a.qty / lim.limit) : a.cost,
      });
    }
    meters.sort((x, y) => y._w - x._w);
    const shown = meters.slice(0, 4).map(({ _w, ...m }) => m);
    if (!shown.length) shown.push({ label: hasPeriod ? 'ยังไม่มีการใช้งานรอบบิลนี้' : 'ยังไม่มีการใช้งานเดือนนี้', pct: 0 });
    return { plan, meters: shown, note: `${hasPeriod ? 'ค่าใช้จ่ายรอบบิลนี้' : 'ค่าใช้จ่ายเดือนนี้'} $${cost.toFixed(2)}`, ...(billingDate ? { billingDate } : {}), ...(billingAmount ? { billingAmount } : {}) };
  },
};
