// OpenRouter API key usage & credits via official REST API (GET /api/v1/key + optional /api/v1/credits).
const { http, clampPct, ProviderError } = require('./util');

const fmtUsd = n => `$${Number(n || 0).toFixed(2)}`;

module.exports = {
  type: 'openrouter',
  name: 'OpenRouter',
  color: '#6366f1',
  glyph: 'R',
  description: 'ยอดใช้จ่ายและเครดิตคงเหลือของ OpenRouter API key (รายวัน / รายเดือน / ลิมิตของคีย์)',
  iconAsset: 'mascots/openrouter.svg',
  iconUrls: ['https://www.google.com/s2/favicons?domain=openrouter.ai&sz=64', 'https://openrouter.ai/favicon.ico'],
  fields: [
    { key: 'token', label: 'API Key', type: 'secret', help: 'สร้างที่ openrouter.ai/settings/keys', required: true },
    { key: 'budget', label: 'งบเทียบรายเดือน (USD — ใช้เมื่อคีย์ไม่ได้ตั้ง limit)', type: 'number', placeholder: 'เช่น 20 (เว้นว่าง = ใช้ limit จากคีย์/เครดิต)' },
  ],
  async fetch(settings = {}, secrets = {}) {
    if (!secrets.token) throw new ProviderError('ยังไม่ได้ใส่ API Key', 'กด ⚙ แล้วใส่ OpenRouter API Key');
    const headers = { Authorization: `Bearer ${secrets.token}` };
    let res;
    try {
      res = await http('https://openrouter.ai/api/v1/key', { headers });
    } catch (e) {
      if (e.status === 401 || e.status === 403) throw new ProviderError('API Key ใช้ไม่ได้', 'ตรวจ OpenRouter API Key ใน ⚙');
      throw e;
    }
    const d = res.data || res;
    const usage = Number(d.usage ?? 0);
    const keyLimit = d.limit != null && Number(d.limit) > 0 ? Number(d.limit) : null;
    const budget = Number(settings.budget) > 0 ? Number(settings.budget) : null;
    const meters = [];
    let note = '';

    if (keyLimit) {
      const resetLbl = d.limit_reset === 'daily' ? 'ลิมิตคีย์ (รายวัน)' : d.limit_reset === 'weekly' ? 'ลิมิตคีย์ (รายสัปดาห์)' : d.limit_reset === 'monthly' ? 'ลิมิตคีย์ (รายเดือน)' : 'ลิมิตของคีย์';
      meters.push({
        label: resetLbl,
        pct: clampPct((usage / keyLimit) * 100),
        detail: `${fmtUsd(usage)} / ${fmtUsd(keyLimit)}`,
      });
      if (d.limit_remaining != null) note = `คงเหลือ ${fmtUsd(d.limit_remaining)}`;
    } else {
      // Try account-wide credits endpoint when the key has no explicit limit
      let cred = null;
      try {
        const cr = await http('https://openrouter.ai/api/v1/credits', { headers });
        cred = cr.data || cr;
      } catch {}
      const totalCredits = cred && Number(cred.total_credits) > 0 ? Number(cred.total_credits) : null;
      const totalUsage = cred && cred.total_usage != null ? Number(cred.total_usage) : usage;
      if (totalCredits) {
        meters.push({
          label: 'เครดิตบัญชี',
          pct: clampPct((totalUsage / totalCredits) * 100),
          detail: `${fmtUsd(totalUsage)} / ${fmtUsd(totalCredits)}`,
        });
        note = `คงเหลือ ${fmtUsd(Math.max(0, totalCredits - totalUsage))}`;
      } else if (budget) {
        const spent = d.usage_monthly != null ? Number(d.usage_monthly) : usage;
        meters.push({
          label: 'ใช้เดือนนี้',
          pct: clampPct((spent / budget) * 100),
          detail: `${fmtUsd(spent)} / ${fmtUsd(budget)}`,
        });
      } else {
        meters.push({ label: 'ยอดใช้รวมของคีย์', pct: null, detail: fmtUsd(usage) });
      }
    }

    if (d.usage_daily != null && Number(d.usage_daily) > 0) {
      meters.push({ label: 'ใช้ไปวันนี้', pct: null, detail: fmtUsd(d.usage_daily) });
    }
    if (d.usage_monthly != null && (!budget || keyLimit)) {
      meters.push({ label: 'ใช้ไปเดือนนี้', pct: null, detail: fmtUsd(d.usage_monthly) });
    }

    const plan = d.is_free_tier ? 'FREE' : 'PAID';
    return { plan, meters: meters.slice(0, 4), note };
  },
};
