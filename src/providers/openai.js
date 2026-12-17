// OpenAI API spend this month (pay-as-you-go). Read-only: GET /v1/organization/costs with an *Admin* key (free to call).
const { http, clampPct, monthRange, ProviderError } = require('./util');

module.exports = {
  type: 'openai',
  name: 'OpenAI API',
  color: '#10a37f',
  glyph: 'O',
  description: 'ยอดใช้จ่าย OpenAI API เดือนนี้ (จ่ายตามการใช้งาน) — ใช้ Admin key อ่านค่าใช้จ่ายอย่างเดียว ไม่เสียค่าเรียก',
  iconAsset: 'mascots/chatgpt.svg',
  iconUrls: ['https://www.google.com/s2/favicons?domain=openai.com&sz=64'],
  fields: [
    { key: 'token', label: 'Admin API Key', type: 'secret', help: 'สร้างที่ platform.openai.com/settings/organization/admin-keys (key ปกติ sk-… ใช้ไม่ได้)', required: true },
    { key: 'budget', label: 'งบรายเดือนที่ตั้งไว้ (USD — ไม่บังคับ)', type: 'number', placeholder: 'เช่น 50 (เว้นว่าง = แสดงเฉพาะยอดใช้จ่าย)' },
  ],
  async fetch(settings = {}, secrets = {}) {
    if (!secrets.token) throw new ProviderError('ยังไม่ได้ใส่ API Key', 'กด ⚙ แล้วใส่ OpenAI Admin API Key');
    const { start, next } = monthRange();
    let total = 0, pages = 0, cursor = '', days = 0;
    do {
      const url = `https://api.openai.com/v1/organization/costs?start_time=${Math.floor(start / 1000)}&bucket_width=1d&limit=31` + (cursor ? `&page=${encodeURIComponent(cursor)}` : '');
      let data;
      try { data = await http(url, { headers: { Authorization: `Bearer ${secrets.token}` } }); }
      catch (e) {
        if (e.status === 401 || e.status === 403) throw new ProviderError('API Key ใช้ไม่ได้', 'ต้องเป็น Admin key (ไม่ใช่ key ปกติ) ของเจ้าของ organization');
        throw e;
      }
      for (const b of data.data || []) { days++; for (const r of b.results || []) total += Number(r.amount && r.amount.value) || 0; }
      cursor = data.has_more ? data.next_page : '';
    } while (cursor && ++pages < 5);

    const budget = Number(settings.budget) > 0 ? Number(settings.budget) : null;
    const meters = [{
      label: 'ใช้จ่ายเดือนนี้', value: total, unit: '$', kind: 'spend',
      pct: budget ? clampPct((total / budget) * 100) : null,
      detail: budget ? `$${total.toFixed(2)} / $${budget.toFixed(2)}` : `$${total.toFixed(2)}`,
      resetsAt: next.toISOString(),
    }];
    return { plan: 'API', meters, note: days ? '' : 'ยังไม่มีค่าใช้จ่ายเดือนนี้' };
  },
};
