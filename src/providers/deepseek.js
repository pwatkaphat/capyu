// DeepSeek API credit balance via official REST API (GET /user/balance).
const { http, clampPct, ProviderError } = require('./util');

const SYM = { USD: '$', CNY: '¥' };

module.exports = {
  type: 'deepseek',
  name: 'DeepSeek',
  color: '#4d6bfe',
  glyph: 'D',
  description: 'ยอดเครดิตคงเหลือของ DeepSeek API (ใส่ยอดตั้งต้นเพื่อแสดงแถบ % ที่ใช้ไปได้)',
  iconAsset: 'mascots/deepseek.svg',
  iconUrls: ['https://www.google.com/s2/favicons?domain=deepseek.com&sz=64', 'https://www.deepseek.com/favicon.ico'],
  fields: [
    { key: 'token', label: 'API Key', type: 'secret', help: 'สร้างที่ platform.deepseek.com/api_keys', required: true },
    { key: 'budget', label: 'ยอดเติมตั้งต้นสำหรับคำนวณ % (ไม่บังคับ)', type: 'number', placeholder: 'เช่น 10 (เว้นว่าง = แสดงเฉพาะยอดคงเหลือ)' },
  ],
  async fetch(settings = {}, secrets = {}) {
    if (!secrets.token) throw new ProviderError('ยังไม่ได้ใส่ API Key', 'กด ⚙ แล้วใส่ DeepSeek API Key');
    let data;
    try {
      data = await http('https://api.deepseek.com/user/balance', {
        headers: { Authorization: `Bearer ${secrets.token}` },
      });
    } catch (e) {
      if (e.status === 401 || e.status === 403) throw new ProviderError('API Key ใช้ไม่ได้', 'ตรวจ DeepSeek API Key ใน ⚙');
      throw e;
    }
    const infos = Array.isArray(data.balance_infos) ? data.balance_infos : [];
    const primary = infos.find(b => b.currency === 'USD') || infos[0];
    if (!primary) throw new ProviderError('ไม่พบข้อมูลยอดคงเหลือ');

    const cur = primary.currency || 'USD';
    const sym = SYM[cur] || `${cur} `;
    const total = Number(primary.total_balance) || 0;
    const granted = Number(primary.granted_balance) || 0;
    const topped = Number(primary.topped_up_balance) || 0;
    const budget = Number(settings.budget) > 0 ? Number(settings.budget) : null;

    const meters = [];
    if (budget) {
      const used = Math.max(0, budget - total);
      meters.push({
        label: 'เครดิตที่ใช้ไป', value: total, unit: sym, kind: 'balance',
        pct: clampPct((used / budget) * 100),
        detail: `คงเหลือ ${sym}${total.toFixed(2)} / ${sym}${budget.toFixed(2)}`,
      });
    } else {
      meters.push({
        label: 'ยอดคงเหลือ', value: total, unit: sym, kind: 'balance',
        pct: data.is_available === false ? 100 : null,
        detail: `${sym}${total.toFixed(2)}`,
      });
    }

    const parts = [];
    if (topped > 0) parts.push(`เติมเอง ${sym}${topped.toFixed(2)}`);
    if (granted > 0) parts.push(`โบนัส ${sym}${granted.toFixed(2)}`);
    const note = data.is_available === false ? 'เครดิตหมด (ใช้งานไม่ได้)' : parts.join(' · ');
    return { plan: cur, meters, note, creditAvailable: data.is_available === false ? false : total > 0 };
  },
};
