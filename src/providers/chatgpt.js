// ChatGPT plan limits as seen by Codex (5-hour + weekly windows) — reads the token Codex CLI saved on this PC.
const { http, home, readJsonFile, clampPct, toIso, windowLabel, ProviderError } = require('./util');

function meterFrom(w, fallbackLabel) {
  if (!w || w.used_percent === undefined) return null;
  let resetsAt = toIso(w.reset_at);
  if (!resetsAt && w.reset_after_seconds !== undefined) resetsAt = new Date(Date.now() + Number(w.reset_after_seconds) * 1000).toISOString();
  return { label: (wl => (wl === 'สัปดาห์' ? 'รายสัปดาห์' : wl ? `รอบ ${wl}` : fallbackLabel))(windowLabel(w.limit_window_seconds)), pct: clampPct(w.used_percent), resetsAt };
}

module.exports = {
  type: 'chatgpt',
  name: 'ChatGPT / Codex',
  color: '#10a37f',
  glyph: 'G',
  description: 'ลิมิต Codex ในแพ็กเกจ ChatGPT Plus/Pro — ใช้ token ของ Codex CLI ในเครื่อง',
  iconAsset: 'mascots/chatgpt.svg',
  iconUrls: ['https://www.google.com/s2/favicons?domain=chatgpt.com&sz=64', 'https://chatgpt.com/favicon.ico'],
  fields: [
    { key: 'authPath', label: 'ไฟล์ auth.json (เว้นว่าง = ค่าเริ่มต้น)', type: 'text', placeholder: '%USERPROFILE%\\.codex\\auth.json' },
  ],
  async fetch(settings) {
    const file = settings.authPath || home('.codex', 'auth.json');
    const auth = readJsonFile(file);
    const tokens = auth && auth.tokens;
    if (!tokens || !tokens.access_token) {
      throw new ProviderError('ไม่พบ token ของ Codex', 'ติดตั้ง Codex CLI แล้วรัน "codex login" ด้วยบัญชี ChatGPT');
    }
    const headers = { Authorization: `Bearer ${tokens.access_token}`, 'User-Agent': 'codex_cli_rs/0.50.0' };
    if (tokens.account_id) headers['ChatGPT-Account-Id'] = tokens.account_id;
    let data;
    try {
      data = await http('https://chatgpt.com/backend-api/wham/usage', { headers });
    } catch (e) {
      if (e.status === 401 || e.status === 403) throw new ProviderError('token หมดอายุ', 'รัน "codex" หนึ่งครั้งให้มันต่ออายุ token เอง');
      if (e.status === 429) throw new ProviderError('เรียกถี่เกินไป (Rate Limit)', 'รอสักครู่แล้วกดรีเฟรช หรือเพิ่มระยะเวลารีเฟรชใน ⚙');
      throw e;
    }
    const rl = data.rate_limit || data.rate_limits || {};
    const meters = [meterFrom(rl.primary_window || rl.primary, 'รอบสั้น'), meterFrom(rl.secondary_window || rl.secondary, 'รอบยาว')].filter(Boolean);
    const crl = data.code_review_rate_limit?.primary_window;
    if (crl && Number(crl.used_percent) > 0) {
      const m = meterFrom(crl, 'Code Review');
      if (m) { m.label = 'Code Review'; meters.push(m); }
    }
    let note = '';
    const cr = data.credits;
    if (cr && cr.has_credits && cr.balance !== undefined) note = `Credits คงเหลือ: ${cr.balance}`;
    if (!meters.length) throw new ProviderError('บัญชีนี้ไม่มีข้อมูลลิมิต');
    return { plan: data.plan_type ? String(data.plan_type).toUpperCase() : '', meters, note };
  },
};
