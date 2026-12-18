// GitHub metered usage this month (Actions minutes, Copilot premium requests, …) via the official billing API,
// with automatic fallback to workflow runs + API rate limit when gh CLI lacks the "user" billing scope.
const fs = require('fs');
const { cliEnabled } = require('./cli');
const path = require('path');
const { http, home, monthRange, fmtNum, toIso, execQuietAsync, ProviderError } = require('./util');

function ghHostsPath() {
  const candidates = [
    process.env.APPDATA ? path.join(process.env.APPDATA, 'GitHub CLI', 'hosts.yml') : '',
    home('.config', 'gh', 'hosts.yml'),
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || '';
}

function readGhUsername() {
  const p = ghHostsPath();
  if (!p) return '';
  try {
    const text = fs.readFileSync(p, 'utf8');
    const m = text.match(/^\s+user:\s*([^\s#]+)/m);
    return m ? m[1].trim() : '';
  } catch { return ''; }
}

// `gh auth token` spawns a process (~0.3-1 s), so keep the token for a while; it is dropped on any 401.
let ghTokenCache = { val: '', ts: 0 };
const GH_TOKEN_TTL = 30 * 60 * 1000;
async function readGhToken(force = false) {
  if (!cliEnabled()) return '';
  if (!force && ghTokenCache.val && Date.now() - ghTokenCache.ts < GH_TOKEN_TTL) return ghTokenCache.val;
  const val = await execQuietAsync('gh', ['auth', 'token']);
  ghTokenCache = { val, ts: Date.now() };
  return val;
}
// When the billing endpoint says 403/404 (gh token lacks the "user" scope) it will keep saying so — skip the
// doomed request for a while and go straight to the workflow-run estimate.
let billingUnavailableUntil = 0;
const BILLING_RETRY_MS = 60 * 60 * 1000;

async function fetchFallbackFromRepos(headers, settings, year, month) {
  const monthStart = new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10);
  const nextMonth = new Date(Date.UTC(year, month, 1)).toISOString();
  const [rl, repos] = await Promise.all([
    http('https://api.github.com/rate_limit', { headers }).catch(() => null),
    http('https://api.github.com/user/repos?sort=pushed&per_page=8&affiliation=owner', { headers }).catch(() => []),
  ]);
  let totalMin = 0, totalRuns = 0, activeRepos = 0;
  if (Array.isArray(repos) && repos.length) {
    await Promise.all(repos.slice(0, 6).map(async repo => {
      try {
        const r = await http(`https://api.github.com/repos/${repo.full_name}/actions/runs?created=>=${monthStart}&per_page=100`, { headers });
        const runs = r.workflow_runs || [];
        if (runs.length) activeRepos++;
        for (const run of runs) {
          totalRuns++;
          if (run.run_started_at && run.updated_at) {
            const ms = new Date(run.updated_at) - new Date(run.run_started_at);
            if (ms > 0 && ms < 6 * 3600e3) totalMin += Math.ceil(ms / 60000);
          }
        }
      } catch {}
    }));
  }
  const aLim = Number(settings.actionsLimit) || 2000;
  const meters = [
    {
      label: 'Actions (ประมาณ)',
      pct: Math.min(100, (totalMin / aLim) * 100),
      detail: `${fmtNum(totalMin)} / ${fmtNum(aLim)} นาที`,
      resetsAt: nextMonth,
    },
  ];
  const core = rl?.resources?.core;
  if (core && core.limit > 0) {
    meters.push({
      label: 'GitHub API (Core)',
      pct: Math.min(100, (Number(core.used || 0) / Number(core.limit)) * 100),
      detail: `${fmtNum(core.used || 0)} / ${fmtNum(core.limit)} req`,
      resetsAt: toIso(core.reset),
    });
  }
  const note = `${totalRuns} runs (${activeRepos} repo) · เพิ่ม Copilot: รัน gh auth refresh -s user`;
  return { plan: 'CLI', meters, note };
}

module.exports = {
  type: 'github',
  name: 'GitHub',
  color: '#a371f7',
  glyph: '◆',
  description: 'Actions minutes และ Copilot premium requests เดือนนี้ — อ่านจาก gh CLI อัตโนมัติ หรือใส่ PAT เองได้',
  iconAsset: 'mascots/github.svg',
  iconUrls: ['https://www.google.com/s2/favicons?domain=github.com&sz=64', 'https://github.com/favicon.ico'],
  fields: [
    { key: 'username', label: 'GitHub username (เว้นว่าง = อ่านจาก gh CLI)', type: 'text', placeholder: 'เช่น octocat' },
    { key: 'token', label: 'Personal access token (เว้นว่าง = อ่านจาก gh CLI)', type: 'secret', help: 'อ่านจาก gh CLI อัตโนมัติ (เพิ่ม Copilot ด้วย "gh auth refresh -s user") หรือใส่ classic PAT จาก github.com/settings/tokens' },
    { key: 'actionsLimit', label: 'โควตา Actions (นาที/เดือน)', type: 'number', default: 2000 },
    { key: 'premiumLimit', label: 'โควตา Copilot premium requests/เดือน', type: 'number', default: 300 },
  ],
  detect() { return process.env.CAPY_NO_CLI_AUTO !== '1' && !!ghHostsPath(); },
  async fetch(settings = {}, secrets = {}) {
    const manualToken = (secrets && secrets.token) || '';
    const token = manualToken || await readGhToken();
    if (!token) throw new ProviderError('ยังไม่ได้ใส่ username / token', 'ล็อกอิน "gh auth login" หรือกด ⚙ ใส่ username + classic PAT (scope user)');
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'capy-u' };
    let username = (settings.username || '').trim() || (process.env.CAPY_NO_CLI_AUTO === '1' ? '' : readGhUsername());
    if (!username) {
      try {
        const me = await http('https://api.github.com/user', { headers });
        username = me.login || '';
      } catch (e) {
        if (e.status === 401) throw new ProviderError('token ใช้ไม่ได้');
      }
    }
    if (!username) throw new ProviderError('ยังไม่ได้ใส่ GitHub username', 'กด ⚙ แล้วกรอก GitHub username');
    const { year, month } = monthRange();
    if (!manualToken && Date.now() < billingUnavailableUntil) return fetchFallbackFromRepos(headers, settings, year, month);
    let data;
    try {
      data = await http(`https://api.github.com/users/${encodeURIComponent(username)}/settings/billing/usage?year=${year}&month=${month}`, { headers });
    } catch (e) {
      if (e.status === 401) {
        if (!manualToken) ghTokenCache = { val: '', ts: 0 };
        throw new ProviderError('token ใช้ไม่ได้');
      }
      if ((e.status === 403 || e.status === 404) && !manualToken) {
        billingUnavailableUntil = Date.now() + BILLING_RETRY_MS;
        return fetchFallbackFromRepos(headers, settings, year, month);
      }
      if (e.status === 403 || e.status === 404) {
        throw new ProviderError('ดู billing ไม่ได้', 'ต้องเป็น token แบบ classic ที่ติ๊ก scope "user" และ username ต้องตรงกับเจ้าของ token');
      }
      throw e;
    }
    let actions = 0, premium = 0, cost = 0;
    for (const it of data.usageItems || []) {
      const qty = Number(it.quantity ?? it.grossQuantity ?? 0);
      const product = String(it.product || '').toLowerCase();
      const unit = String(it.unitType || '').toLowerCase();
      const sku = String(it.sku || '').toLowerCase();
      cost += Number(it.netAmount || 0);
      if (product.includes('action') && unit.includes('minute')) actions += qty;
      else if (product.includes('copilot') && (sku.includes('premium') || unit.includes('request'))) premium += qty;
    }
    const aLim = Number(settings.actionsLimit) || 2000;
    const pLim = Number(settings.premiumLimit) || 300;
    const meters = [
      { label: 'Actions minutes', pct: Math.min(100, (actions / aLim) * 100), detail: `${fmtNum(actions)} / ${fmtNum(aLim)} นาที` },
    ];
    if (premium > 0 || settings.premiumLimit) {
      meters.push({ label: 'Copilot premium req.', pct: Math.min(100, (premium / pLim) * 100), detail: `${fmtNum(premium)} / ${fmtNum(pLim)}` });
    }
    const nextMonth = new Date(Date.UTC(year, month, 1)).toISOString();
    meters.forEach(m => { m.resetsAt = nextMonth; });
    return { plan: '', meters, note: cost > 0 ? `ค่าใช้จ่ายส่วนเกิน $${cost.toFixed(2)}` : '' };
  },
};
