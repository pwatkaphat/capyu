// Claude (claude.ai Pro/Max plan limits) — reads the OAuth token Claude Code already saved on this PC.
// If the access token expires, delegates refresh to Claude Code CLI itself ("claude mcp list") so we never
// touch or race with Claude Code's rotating refresh token directly.
const cp = require('child_process');
const { http, home, readJsonFile, clampPct, toIso, ProviderError } = require('./util');

const LABELS = {
  five_hour: 'รอบ 5 ชม.',
  seven_day: 'สัปดาห์ (ทุกโมเดล)',
  seven_day_opus: 'สัปดาห์ (Opus)',
  seven_day_sonnet: 'สัปดาห์ (Sonnet)',
  seven_day_oauth_apps: 'สัปดาห์ (แอปอื่น)',
};

let lastCliRefresh = 0;
let cliRefreshPromise = null;

function refreshViaClaudeCli() {
  if (process.env.CAPY_NO_CLI_AUTO === '1') return Promise.resolve(false);
  if (cliRefreshPromise) return cliRefreshPromise;
  if (Date.now() - lastCliRefresh < 10 * 60 * 1000) return Promise.resolve(false);
  lastCliRefresh = Date.now();
  cliRefreshPromise = new Promise(resolve => {
    const cmd = process.platform === 'win32' ? 'cmd.exe' : 'claude';
    const args = process.platform === 'win32' ? ['/d', '/s', '/c', 'claude mcp list'] : ['mcp', 'list'];
    cp.execFile(cmd, args, { windowsHide: true, timeout: 30000 }, err => {
      cliRefreshPromise = null;
      resolve(!err);
    });
  });
  return cliRefreshPromise;
}

function readOauth(file) {
  const cred = readJsonFile(file);
  const oauth = cred && (cred.claudeAiOauth || cred);
  const token = oauth && oauth.accessToken;
  const expired = !!(token && oauth.expiresAt && Number(oauth.expiresAt) < Date.now());
  return { oauth, token, expired };
}

async function fetchOauthUsage(token) {
  return http('https://api.anthropic.com/api/oauth/usage', {
    headers: {
      Authorization: `Bearer ${token}`,
      'anthropic-beta': 'oauth-2025-04-20',
      'User-Agent': 'claude-code/2.0.0',
    },
  });
}

module.exports = {
  type: 'claude',
  name: 'Claude',
  color: '#d97757',
  glyph: 'C',
  description: 'ลิมิตแพ็กเกจ Pro/Max (รอบ 5 ชม. + รายสัปดาห์) — ใช้และต่ออายุ token ผ่าน Claude Code ในเครื่องอัตโนมัติ หรือใส่ sessionKey ของ claude.ai',
  iconAsset: 'mascots/claude.svg',
  iconUrls: ['https://www.google.com/s2/favicons?domain=claude.ai&sz=64', 'https://claude.ai/favicon.ico'],
  fields: [
    { key: 'sessionKey', label: 'หรือ sessionKey จาก claude.ai (ถ้าไม่ได้ใช้ Claude Code)', type: 'secret',
      help: 'เปิด claude.ai → F12 → Application → Cookies → คัดลอกค่า sessionKey (ขึ้นต้น sk-ant-sid…)' },
    { key: 'credPath', label: 'ไฟล์ credentials (เว้นว่าง = ค่าเริ่มต้น)', type: 'text', placeholder: '%USERPROFILE%\\.claude\\.credentials.json' },
  ],
  async fetch(settings = {}, secrets = {}) {
    const isDefaultPath = !settings.credPath;
    const file = settings.credPath || home('.claude', '.credentials.json');
    let { oauth, token, expired } = readOauth(file);

    if (expired && isDefaultPath) {
      await refreshViaClaudeCli();
      ({ oauth, token, expired } = readOauth(file));
    }

    if ((!token || expired) && secrets.sessionKey) return fromWebSession(secrets.sessionKey);
    if (!token) throw new ProviderError('ไม่พบ token ของ Claude', 'ติดตั้ง Claude Code แล้วรัน "claude" ล็อกอินหนึ่งครั้ง หรือกด ⚙ ใส่ sessionKey จาก claude.ai');
    if (expired) throw new ProviderError('token หมดอายุ', 'เปิด Claude Code หนึ่งครั้ง (พิมพ์ claude ใน terminal) ให้มันต่ออายุ token เอง');

    let data;
    try {
      data = await fetchOauthUsage(token);
    } catch (e) {
      if (e.status === 401 && isDefaultPath) {
        const refreshed = await refreshViaClaudeCli();
        if (refreshed) {
          ({ oauth, token, expired } = readOauth(file));
          if (token && !expired) {
            try { data = await fetchOauthUsage(token); } catch {}
          }
        }
      }
      if (!data) {
        if ((e.status === 401 || e.status === 403) && secrets.sessionKey) return fromWebSession(secrets.sessionKey);
        if (e.status === 401) throw new ProviderError('token ใช้ไม่ได้แล้ว', 'เปิด Claude Code หนึ่งครั้งเพื่อรีเฟรช token');
        if (e.status === 429) throw new ProviderError('เรียกถี่เกินไป (Rate Limit)', 'รอสักครู่แล้วกดรีเฟรช หรือเพิ่มระยะเวลารีเฟรชใน ⚙');
        throw e;
      }
    }
    return parse(data, oauth.subscriptionType, oauth.rateLimitTier);
  },
};

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

async function fromWebSession(sessionKey) {
  const headers = { Cookie: `sessionKey=${sessionKey}`, 'User-Agent': BROWSER_UA, 'anthropic-client-platform': 'web_claude_ai' };
  let orgs;
  try { orgs = await http('https://claude.ai/api/organizations', { headers }); }
  catch (e) {
    if (e.status === 401 || e.status === 403) throw new ProviderError('sessionKey ใช้ไม่ได้/หมดอายุ', 'ล็อกอิน claude.ai ใหม่แล้วคัดลอก sessionKey อีกครั้ง');
    throw e;
  }
  const org = (orgs || []).find(o => (o.capabilities || []).includes('chat')) || (orgs || [])[0];
  if (!org) throw new ProviderError('ไม่พบบัญชีใน claude.ai');
  const data = await http(`https://claude.ai/api/organizations/${org.uuid}/usage`, { headers });
  const plan = (org.capabilities || []).find(c => /max|pro|team|enterprise/i.test(c)) || '';
  return parse(data, plan.replace(/^claude_/, ''));
}

function parse(data, planName, tier) {
  const meters = [];
  for (const [key, v] of Object.entries(data || {})) {
    if (!v || typeof v !== 'object' || v.utilization === undefined || v.utilization === null) continue;
    meters.push({ key, label: LABELS[key] || key.replace(/_/g, ' '), pct: clampPct(v.utilization), resetsAt: toIso(v.resets_at) });
  }
  const order = Object.keys(LABELS);
  const rank = k => (order.indexOf(k) < 0 ? 99 : order.indexOf(k));
  meters.sort((a, b) => rank(a.key) - rank(b.key));
  const extra = data && data.extra_usage;
  let note = '';
  if (extra && extra.is_enabled && extra.used_credits !== undefined) {
    note = `Extra usage: $${(Number(extra.used_credits) / 100).toFixed(2)}` + (extra.monthly_limit ? ` / $${(Number(extra.monthly_limit) / 100).toFixed(0)}` : '');
  }
  const plan = planName ? String(planName).toUpperCase() : '';
  if (!meters.length) throw new ProviderError('ไม่มีข้อมูลลิมิตในบัญชีนี้');
  return { plan, tier: tier || '', meters, note };
}
