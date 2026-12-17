// Moonshot / Kimi API prepaid balance. Read-only: GET /v1/users/me/balance (free).
const { http, clampPct, ProviderError } = require('./util');

module.exports = {
  type: 'kimi',
  name: 'Kimi (Moonshot)',
  color: '#1783ff',
  glyph: 'K',
  description: 'ยอดเครดิตคงเหลือของ Kimi / Moonshot API (ใส่ยอดตั้งต้นเพื่อแสดงแถบ % ที่ใช้ไปได้)',
  iconUrls: ['https://www.google.com/s2/favicons?domain=moonshot.ai&sz=64'],
  fields: [
    { key: 'token', label: 'API Key', type: 'secret', help: 'สร้างที่ platform.kimi.ai (ระดับสากล) หรือ platform.moonshot.cn (จีน) — key สองฝั่งใช้ข้ามกันไม่ได้', required: true },
    { key: 'region', label: 'ภูมิภาค (intl / cn)', type: 'text', placeholder: 'intl (เริ่มต้น) หรือ cn' },
    { key: 'budget', label: 'ยอดเติมตั้งต้นสำหรับคำนวณ % (ไม่บังคับ)', type: 'number', placeholder: 'เช่น 10 (เว้นว่าง = แสดงเฉพาะยอดคงเหลือ)' },
  ],
  async fetch(settings = {}, secrets = {}) {
    if (!secrets.token) throw new ProviderError('ยังไม่ได้ใส่ API Key', 'กด ⚙ แล้วใส่ Kimi API Key');
    const cn = String(settings.region || '').toLowerCase() === 'cn';
    let data;
    try { data = await http(`https://api.moonshot.${cn ? 'cn' : 'ai'}/v1/users/me/balance`, { headers: { Authorization: `Bearer ${secrets.token}` } }); }
    catch (e) {
      if (e.status === 401 || e.status === 403) throw new ProviderError('API Key ใช้ไม่ได้', 'ตรวจ Key และภูมิภาค (intl = moonshot.ai, cn = moonshot.cn) ใน ⚙');
      throw e;
    }
    const d = data.data || data;
    if (d.available_balance === undefined) throw new ProviderError('ไม่พบข้อมูลยอดคงเหลือ');
    const avail = Number(d.available_balance) || 0;
    const sym = cn ? '¥' : '$';
    const budget = Number(settings.budget) > 0 ? Number(settings.budget) : null;
    const parts = [];
    if (Number(d.voucher_balance) > 0) parts.push(`โบนัส ${sym}${Number(d.voucher_balance).toFixed(2)}`);
    if (Number(d.cash_balance) > 0) parts.push(`เติมเอง ${sym}${Number(d.cash_balance).toFixed(2)}`);
    const meter = budget
      ? { label: 'เครดิตที่ใช้ไป', value: avail, unit: sym, kind: 'balance', pct: clampPct(((budget - avail) / budget) * 100), detail: `คงเหลือ ${sym}${avail.toFixed(2)} / ${sym}${budget.toFixed(2)}` }
      : { label: 'ยอดคงเหลือ', value: avail, unit: sym, kind: 'balance', pct: avail <= 0 ? 100 : null, detail: `${sym}${avail.toFixed(2)}` };
    return { plan: cn ? 'CNY' : 'USD', meters: [meter], note: avail <= 0 ? 'เครดิตหมด (ใช้งานไม่ได้)' : parts.join(' · '), creditAvailable: avail > 0 };
  },
};
