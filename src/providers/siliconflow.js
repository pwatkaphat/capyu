// SiliconFlow account balance. Read-only: GET /v1/user/info (free).
const { http, clampPct, ProviderError } = require('./util');

module.exports = {
  type: 'siliconflow',
  name: 'SiliconFlow',
  color: '#7c3aed',
  glyph: 'S',
  description: 'ยอดเครดิตคงเหลือของ SiliconFlow (ใส่ยอดตั้งต้นเพื่อแสดงแถบ % ที่ใช้ไปได้)',
  iconUrls: ['https://www.google.com/s2/favicons?domain=siliconflow.com&sz=64'],
  fields: [
    { key: 'token', label: 'API Key', type: 'secret', help: 'สร้างที่ cloud.siliconflow.com/account/ak (หรือ cloud.siliconflow.cn)', required: true },
    { key: 'region', label: 'ภูมิภาค (intl / cn)', type: 'text', placeholder: 'intl (เริ่มต้น) หรือ cn' },
    { key: 'budget', label: 'ยอดเติมตั้งต้นสำหรับคำนวณ % (ไม่บังคับ)', type: 'number', placeholder: 'เช่น 10 (เว้นว่าง = แสดงเฉพาะยอดคงเหลือ)' },
  ],
  async fetch(settings = {}, secrets = {}) {
    if (!secrets.token) throw new ProviderError('ยังไม่ได้ใส่ API Key', 'กด ⚙ แล้วใส่ SiliconFlow API Key');
    const cn = String(settings.region || '').toLowerCase() === 'cn';
    let data;
    try { data = await http(`https://api.siliconflow.${cn ? 'cn' : 'com'}/v1/user/info`, { headers: { Authorization: `Bearer ${secrets.token}` } }); }
    catch (e) {
      if (e.status === 401 || e.status === 403) throw new ProviderError('API Key ใช้ไม่ได้', 'ตรวจ Key และภูมิภาค (intl = .com, cn = .cn) ใน ⚙');
      throw e;
    }
    const d = data.data || {};
    if (d.totalBalance === undefined) throw new ProviderError('ไม่พบข้อมูลยอดคงเหลือ');
    const total = Number(d.totalBalance) || 0, charge = Number(d.chargeBalance) || 0;
    const sym = cn ? '¥' : '$';
    const budget = Number(settings.budget) > 0 ? Number(settings.budget) : null;
    const meter = budget
      ? { label: 'เครดิตที่ใช้ไป', value: total, unit: sym, kind: 'balance', pct: clampPct(((budget - total) / budget) * 100), detail: `คงเหลือ ${sym}${total.toFixed(2)} / ${sym}${budget.toFixed(2)}` }
      : { label: 'ยอดคงเหลือ', value: total, unit: sym, kind: 'balance', pct: total <= 0 ? 100 : null, detail: `${sym}${total.toFixed(2)}` };
    return { plan: cn ? 'CNY' : 'USD', meters: [meter], note: total <= 0 ? 'เครดิตหมด (ใช้งานไม่ได้)' : (charge > 0 && charge !== total ? `เติมเอง ${sym}${charge.toFixed(2)}` : ''), creditAvailable: total > 0 };
  },
};
