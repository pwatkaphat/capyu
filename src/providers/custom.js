// "Add your own" provider: any HTTP JSON endpoint that returns a usage number.
const { http, clampPct, toIso, fmtNum, getPath, ProviderError } = require('./util');

function toNum(v) {
  if (v === null || v === undefined || v === '') return NaN;
  return Number(v);
}

module.exports = {
  type: 'custom',
  name: 'กำหนดเอง',
  color: '#f5c542',
  glyph: '★',
  description: 'ดึงตัวเลขจาก API อะไรก็ได้ที่ตอบเป็น JSON (เช่น API ของคุณเอง หรือบริการ AI อื่น ๆ)',
  iconUrls: s => { try { const u = new URL(s.url); return [`https://www.google.com/s2/favicons?domain=${u.hostname}&sz=64`, u.origin + '/favicon.ico']; } catch { return []; } },
  fields: [
    { key: 'title', label: 'ชื่อที่จะแสดง', type: 'text', required: true, placeholder: 'เช่น My API' },
    { key: 'url', label: 'URL (GET)', type: 'text', required: true, placeholder: 'https://api.example.com/v1/usage' },
    { key: 'authHeader', label: 'ชื่อ header สำหรับ token', type: 'text', default: 'Authorization' },
    { key: 'authPrefix', label: 'คำนำหน้า token', type: 'text', default: 'Bearer ' },
    { key: 'token', label: 'Token / API key', type: 'secret' },
    { key: 'usedPath', label: 'path ของค่าที่ใช้ไป', type: 'text', placeholder: 'data.usage' },
    { key: 'limitPath', label: 'path ของโควตา (หรือใส่ตัวเลขในช่องถัดไป)', type: 'text', placeholder: 'data.limit' },
    { key: 'limitValue', label: 'โควตาแบบตัวเลขคงที่', type: 'number' },
    { key: 'pctPath', label: 'หรือ path ของ % ที่ใช้ไปโดยตรง', type: 'text' },
    { key: 'resetPath', label: 'path ของเวลารีเซ็ต (ถ้ามี)', type: 'text' },
    { key: 'unit', label: 'หน่วย', type: 'text', placeholder: 'เช่น $ หรือ req' },
  ],
  title: s => s.title || 'กำหนดเอง',
  async fetch(settings, secrets) {
    if (!settings.url) throw new ProviderError('ยังไม่ได้ใส่ URL', 'กด ⚙ เพื่อตั้งค่า');
    const headers = {};
    if (secrets.token) headers[settings.authHeader || 'Authorization'] = `${settings.authPrefix ?? 'Bearer '}${secrets.token}`;
    const data = await http(settings.url, { headers });
    let pct = settings.pctPath ? clampPct(toNum(getPath(data, settings.pctPath))) : null;
    const used = settings.usedPath ? toNum(getPath(data, settings.usedPath)) : NaN;
    const limit = settings.limitPath ? toNum(getPath(data, settings.limitPath)) : toNum(settings.limitValue);
    if (pct === null && isFinite(used) && isFinite(limit) && limit > 0) pct = clampPct((used / limit) * 100);
    if (pct === null && !isFinite(used)) throw new ProviderError('หา path ไม่เจอในข้อมูลตอบกลับ', 'ตรวจ usedPath / pctPath อีกครั้ง');
    const unit = settings.unit || '';
    const detail = isFinite(used) ? (isFinite(limit) && limit > 0 ? `${fmtNum(used)} / ${fmtNum(limit)} ${unit}` : `${fmtNum(used)} ${unit}`) : '';
    return { plan: '', meters: [{ label: settings.title || 'การใช้งาน', pct, detail: detail.trim(), resetsAt: settings.resetPath ? toIso(getPath(data, settings.resetPath)) : null }] };
  },
};
