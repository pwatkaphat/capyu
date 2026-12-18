// Supabase: the Management API has no usage/billing endpoint, so we measure what the free plan limits on
// directly — database size, file storage size and monthly active users — with read-only SQL via the official API.
const fs = require('fs');
const path = require('path');
const { http, home, fmtNum, readWinCred, winCredTimedOut, ProviderError } = require('./util');

const API = 'https://api.supabase.com/v1';
const MB = 1024 * 1024;
const COMBINED_SQL = "select pg_database_size(current_database())::bigint as db, "
  + "(select coalesce(sum((metadata->>'size')::bigint),0)::bigint from storage.objects) as st, "
  + "(select count(*)::bigint from auth.users where last_sign_in_at > now() - interval '30 days') as mau";

async function readCliToken() {
  if (process.env.CAPY_NO_CLI_AUTO === '1') return '';
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN.trim();
  const files = [
    home('.supabase', 'access-token'),
    home('.config', 'supabase', 'access-token'),
    process.env.APPDATA ? path.join(process.env.APPDATA, 'supabase', 'access-token') : '',
  ].filter(Boolean);
  for (const f of files) {
    try { const s = fs.readFileSync(f, 'utf8').trim(); if (s) return s; } catch {}
  }
  return readWinCred('Supabase CLI:supabase'); // async, never blocks the main process
}

async function sql(ref, token, query) {
  const rows = await http(`${API}/projects/${ref}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: { query, read_only: true },
  });
  return Array.isArray(rows) ? rows[0] || {} : (rows.result?.[0] || {});
}

module.exports = {
  type: 'supabase',
  name: 'Supabase',
  color: '#3ecf8e',
  glyph: '⚡',
  description: 'ขนาดฐานข้อมูลของแต่ละโปรเจกต์ + พื้นที่ไฟล์ + MAU — อ่าน token จาก Supabase CLI ในเครื่องอัตโนมัติ หรือใส่เองได้',
  iconUrls: ['https://www.google.com/s2/favicons?domain=supabase.com&sz=64', 'https://supabase.com/favicon/favicon-32x32.png', 'https://supabase.com/favicon.ico'],
  fields: [
    { key: 'token', label: 'Personal access token (เว้นว่าง = อ่านจาก Supabase CLI)', type: 'secret', help: 'ล็อกอินด้วย supabase login หรือสร้าง token ที่ supabase.com/dashboard/account/tokens' },
    { key: 'projects', label: 'project ref ที่จะดู (คั่นด้วย , — เว้นว่าง = ทุกโปรเจกต์ที่เปิดอยู่)', type: 'text' },
    { key: 'dbLimitMb', label: 'โควตาขนาด DB ต่อโปรเจกต์ (MB)', type: 'number', default: 500 },
    { key: 'storageLimitMb', label: 'โควตาพื้นที่ไฟล์ (MB)', type: 'number', default: 1024 },
    { key: 'mauLimit', label: 'โควตา MAU', type: 'number', default: 50000 },
  ],
  detect() { return readCliToken().then(t => !!t); },
  async fetch(settings = {}, secrets = {}) {
    const token = (secrets && secrets.token) || await readCliToken();
    if (!token && winCredTimedOut('Supabase CLI:supabase')) throw new ProviderError('อ่าน token จาก Windows Credential Manager ไม่ทัน (เครื่องกำลังช้า)', 'กดรีเฟรชอีกครั้งได้เลย — ไม่ต้องใส่ token ใหม่');
    if (!token) throw new ProviderError('ยังไม่ได้ใส่ token', 'รัน "supabase login" หรือกด ⚙ ใส่ access token จาก supabase.com/dashboard/account/tokens');
    const headers = { Authorization: `Bearer ${token}` };
    let projects;
    try { projects = await http(`${API}/projects`, { headers }); }
    catch (e) { if (e.status === 401) throw new ProviderError('token ใช้ไม่ได้', 'รัน "supabase login" ใหม่ หรือตรวจ access token ใน ⚙'); throw e; }
    if (!Array.isArray(projects)) throw new ProviderError('อ่านรายการโปรเจกต์ไม่ได้', 'ตรวจ Personal access token อีกครั้ง');
    const wanted = String(settings.projects || '').split(',').map(s => s.trim()).filter(Boolean);
    projects = projects.filter(p => (wanted.length ? wanted.includes(p.ref || p.id) : /^ACTIVE/.test(p.status || ''))).slice(0, 6);
    if (!projects.length) throw new ProviderError('ไม่พบโปรเจกต์ที่เปิดใช้งาน', 'โปรเจกต์ที่ถูก pause จะถูกข้าม');

    const dbLim = (Number(settings.dbLimitMb) || 500) * MB;
    const stLim = (Number(settings.storageLimitMb) || 1024) * MB;
    const mauLim = Number(settings.mauLimit) || 50000;
    const meters = [];
    let storage = 0, mau = 0, errors = 0;
    await Promise.all(projects.map(async p => {
      const ref = p.ref || p.id;
      let db = 0;
      try {
        // One round trip per project instead of three (same read-only SELECTs, just in a single statement).
        const r = await sql(ref, token, COMBINED_SQL);
        db = Number(r.db) || 0;
        storage += Number(r.st) || 0;
        mau += Number(r.mau) || 0;
      } catch (e) {
        if (!e.status || e.status === 401 || e.status === 403 || e.status === 429) { errors++; return; } // network / auth / rate-limit: don't multiply requests
        // e.g. no storage/auth schema in this project: fall back to the individual queries, in parallel
        const [d, s, m] = await Promise.allSettled([
          sql(ref, token, 'select pg_database_size(current_database())::bigint as db'),
          sql(ref, token, "select coalesce(sum((metadata->>'size')::bigint),0)::bigint as st from storage.objects"),
          sql(ref, token, "select count(*)::bigint as mau from auth.users where last_sign_in_at > now() - interval '30 days'"),
        ]);
        if (d.status !== 'fulfilled') { errors++; return; }
        db = Number(d.value.db) || 0;
        if (s.status === 'fulfilled') storage += Number(s.value.st) || 0;
        if (m.status === 'fulfilled') mau += Number(m.value.mau) || 0;
      }
      meters.push({ label: `DB · ${p.name}`, pct: Math.min(100, (db / dbLim) * 100), detail: `${fmtNum(db / MB)} / ${fmtNum(dbLim / MB)} MB` });
    }));
    meters.sort((a, b) => b.pct - a.pct);
    meters.push({ label: 'พื้นที่ไฟล์ (รวม)', pct: Math.min(100, (storage / stLim) * 100), detail: `${fmtNum(storage / MB)} / ${fmtNum(stLim / MB)} MB` });
    meters.push({ label: 'MAU 30 วัน (รวม)', pct: Math.min(100, (mau / mauLim) * 100), detail: `${fmtNum(mau)} / ${fmtNum(mauLim)}` });
    if (errors === projects.length) throw new ProviderError('อ่านขนาดฐานข้อมูลไม่ได้', 'ตรวจว่า token เป็นของบัญชีเจ้าของโปรเจกต์');
    return { plan: '', meters, note: errors ? `อ่านไม่ได้ ${errors} โปรเจกต์` : `${projects.length} โปรเจกต์` };
  },
};
