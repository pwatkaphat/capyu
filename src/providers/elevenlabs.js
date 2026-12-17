// ElevenLabs character quota. Read-only: GET /v1/user/subscription (free, does not consume characters).
const { http, clampPct, toIso, fmtNum, ProviderError } = require('./util');

module.exports = {
  type: 'elevenlabs',
  name: 'ElevenLabs',
  color: '#a78bfa',
  glyph: 'E',
  description: 'โควตาตัวอักษร (เสียงพูด) ของ ElevenLabs ตามแพ็กเกจที่สมัครไว้ พร้อมวันรีเซ็ต',
  iconUrls: ['https://www.google.com/s2/favicons?domain=elevenlabs.io&sz=64'],
  fields: [
    { key: 'token', label: 'API Key', type: 'secret', help: 'สร้างที่ elevenlabs.io → Developers → API Keys (เปิดสิทธิ์ user_read ให้ key)', required: true },
  ],
  async fetch(settings = {}, secrets = {}) {
    if (!secrets.token) throw new ProviderError('ยังไม่ได้ใส่ API Key', 'กด ⚙ แล้วใส่ ElevenLabs API Key');
    let d;
    try { d = await http('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': secrets.token } }); }
    catch (e) {
      if (e.status === 401 || e.status === 403) throw new ProviderError('API Key ใช้ไม่ได้', 'ตรวจ Key และให้ Key มีสิทธิ์ user_read ใน ⚙');
      throw e;
    }
    const used = Number(d.character_count) || 0, limit = Number(d.character_limit) || 0;
    if (!limit) throw new ProviderError('ไม่พบข้อมูลโควตา');
    return {
      plan: d.tier ? String(d.tier).replace(/^./, c => c.toUpperCase()) : null,
      meters: [{ label: 'ตัวอักษร', pct: clampPct((used / limit) * 100), detail: `${fmtNum(used)} / ${fmtNum(limit)}`, resetsAt: toIso(d.next_character_count_reset_unix) }],
      note: '',
    };
  },
};
