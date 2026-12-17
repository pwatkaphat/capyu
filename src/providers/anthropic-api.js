// Anthropic API spend this month (pay-as-you-go). Read-only: GET /v1/organizations/cost_report with an *Admin* key (free to call).
const { http, clampPct, monthRange, ProviderError } = require('./util');

module.exports = {
  type: 'anthropic-api',
  name: 'Anthropic API',
  color: '#d97757',
  glyph: 'A',
  description: 'ยอดใช้จ่าย Anthropic API เดือนนี้ (จ่ายตามการใช้งาน ไม่ใช่แพ็กเกจ Pro/Max) — ใช้ Admin key อ่านค่าใช้จ่ายอย่างเดียว ไม่เสียค่าเรียก',
  iconAsset: 'mascots/claude.svg',
  iconUrls: ['https://www.google.com/s2/favicons?domain=anthropic.com&sz=64'],
  fields: [
    { key: 'token', label: 'Admin API Key', type: 'secret', help: 'สร้างที่ console.anthropic.com → Settings → Admin keys (ขึ้นต้น sk-ant-admin…) — ต้องเป็นบัญชี organization', required: true },
    { key: 'budget', label: 'งบรายเดือนที่ตั้งไว้ (USD — ไม่บังคับ)', type: 'number', placeholder: 'เช่น 50 (เว้นว่าง = แสดงเฉพาะยอดใช้จ่าย)' },
  ],
  async fetch(settings = {}, secrets = {}) {
    if (!secrets.token) throw new ProviderError('ยังไม่ได้ใส่ API Key', 'กด ⚙ แล้วใส่ Anthropic Admin API Key');
    const { start, next } = monthRange();
    let cents = 0, pages = 0, page = '', days = 0;
    do {
      const url = `https://api.anthropic.com/v1/organizations/cost_report?starting_at=${encodeURIComponent(start.toISOString())}&bucket_width=1d&limit=31` + (page ? `&page=${encodeURIComponent(page)}` : '');
      let data;
      try { data = await http(url, { headers: { 'x-api-key': secrets.token, 'anthropic-version': '2023-06-01' } }); }
      catch (e) {
        if (e.status === 401 || e.status === 403) throw new ProviderError('API Key ใช้ไม่ได้', 'ต้องเป็น Admin key (sk-ant-admin…) ของ organization');
        throw e;
      }
      for (const b of data.data || []) { days++; for (const r of b.results || []) cents += Number(r.amount) || 0; }
      page = data.has_more ? data.next_page : '';
    } while (page && ++pages < 5);
    const total = cents / 100; // amounts are reported in cents as decimal strings
    const budget = Number(settings.budget) > 0 ? Number(settings.budget) : null;
    return {
      plan: 'API',
      meters: [{
        label: 'ใช้จ่ายเดือนนี้', value: total, unit: '$', kind: 'spend',
        pct: budget ? clampPct((total / budget) * 100) : null,
        detail: budget ? `$${total.toFixed(2)} / $${budget.toFixed(2)}` : `$${total.toFixed(2)}`,
        resetsAt: next.toISOString(),
      }],
      note: days ? '' : 'ยังไม่มีค่าใช้จ่ายเดือนนี้',
    };
  },
};
