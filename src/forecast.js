// Usage history + "which plan fits next month?" estimator. Pure logic (no Electron, no network): it only looks at numbers
// the scheduler already fetched, so it never costs a request. Every result is an ESTIMATE, not billing advice.
//
//   record(history, inst, data, now)           - call after each successful refresh (keeps peaks per quota cycle, spend/balance per day)
//   estimateAll(history, config, state, now)   - per-card estimate + totals for the UI
//   load(file) / save(file, history)           - tiny JSON persistence (numbers only, never tokens)
const fs = require('fs');

const DAY = 86400e3, WEEK = 7 * DAY;
const BUCKET = 15 * 60e3;           // same resetsAt jitter bucketing as alerts.js
const { day } = require('./renderer/insights');
const KEEP_CYCLES = 60, KEEP_DAYS = 100;
const TARGET_UTIL = 0.85;           // recommend the smallest tier whose peak utilisation stays under this
const PRICES_ASOF = '2026-12';

// Tier ladders. `cap` = pool size relative to the entry tier, ONLY where the vendor states it (Max 5x/20x, Pro 5x/20x, Ultra 5x/20x).
// Prices are USD list prices as of PRICES_ASOF; users can override them in config.planPrices = { claude: { max5: 90 } }.
const LADDERS = {
  claude: [
    { id: 'pro', name: 'Pro', cap: 1, price: 20 },
    { id: 'max5', name: 'Max 5x', cap: 5, price: 100 },
    { id: 'max20', name: 'Max 20x', cap: 20, price: 200 },
  ],
  chatgpt: [
    { id: 'plus', name: 'Plus', cap: 1, price: 20 },
    { id: 'pro5', name: 'Pro 5x', cap: 5, price: 100 },
    { id: 'pro20', name: 'Pro 20x', cap: 20, price: 200 },
  ],
  gemini: [
    { id: 'pro', name: 'Google AI Pro', cap: 1, price: 19.99 },
    { id: 'ultra5', name: 'AI Ultra 5x', cap: 5, price: 99.99 },
    { id: 'ultra20', name: 'AI Ultra 20x', cap: 20, price: 199.99 },
  ],
};

function ladderFor(type, prices) {
  const base = LADDERS[type];
  if (!base) return null;
  const o = (prices && prices[type]) || {};
  return base.map(t => ({ ...t, price: Number(o[t.id]) > 0 ? Number(o[t.id]) : t.price }));
}

// Which tier is the user on? null = unknown (never guess).
function detectTier(type, plan, tier) {
  const p = String(plan || '').toUpperCase().replace(/[\s_-]+/g, ''), t = String(tier || '').toLowerCase();
  if (type === 'claude') {
    if (p === 'PRO') return 'pro';
    if (p.startsWith('MAX')) { if (/20x/.test(t)) return 'max20'; if (/5x/.test(t)) return 'max5'; }
    return null;
  }
  if (type === 'chatgpt') {
    if (p === 'PLUS') return 'plus';
    if (p === 'PROLITE') return 'pro5';
    return null;
  }
  return null;
}

// ---------- recording ----------
const mkey = m => m.key || m.label;
const dayKey = t => new Date(t).toISOString().slice(0, 10);

function record(history, inst, data, now = Date.now()) {
  if (!history.inst) history.inst = {};
  if (!data || !Array.isArray(data.meters)) return;
  const stamp = day(new Date(now));
  if (history.lastActive !== stamp) {
    history.lastActive = stamp;
    history.activeDays = (history.activeDays || 0) + 1;
  }
  const h = history.inst[inst.id] || (history.inst[inst.id] = { meters: {} });
  h.type = inst.type; h.plan = data.plan || ''; h.tier = data.tier || '';
  for (const m of data.meters) {
    const k = mkey(m); if (!k) continue;
    const mh = h.meters[k] || (h.meters[k] = { label: m.label, cycles: {}, vals: {} });
    mh.label = m.label;
    if (m.pct != null && isFinite(m.pct)) {
      const endMs = m.resetsAt ? Date.parse(m.resetsAt) : NaN;
      let id, end;
      if (isFinite(endMs)) { id = 'c' + Math.round(endMs / BUCKET); end = endMs; }
      else { const d = new Date(now); id = 'm' + d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1); end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); }
      const c = mh.cycles[id] || (mh.cycles[id] = { end, peak: 0, first: now, last: now, n: 0 });
      c.peak = Math.max(c.peak, m.pct); c.last = now; c.n++;
    }
    if (m.value != null && isFinite(m.value)) { mh.kind = m.kind || 'spend'; mh.unit = m.unit || '$'; mh.vals[dayKey(now)] = Math.round(m.value * 100) / 100; }
    // Store local calendar days separately from UTC accounting data.
    if (Number.isFinite(m.pct) || Number.isFinite(m.value)) {
      const daily = mh.daily ||= {};
      if (Number.isFinite(m.pct)) daily[stamp] = Math.max(daily[stamp] ?? 0, m.pct);
      else daily[stamp] = Math.round(m.value * 100) / 100;
      mh.dailyUnit = Number.isFinite(m.pct) ? '%' : mh.unit;
      const keys = Object.keys(daily);
      if (keys.length > KEEP_DAYS) for (const key of keys.sort().slice(0, -KEEP_DAYS)) delete daily[key];
    }
    // prune
    const ids = Object.keys(mh.cycles);
    if (ids.length > KEEP_CYCLES) ids.sort((a, b) => mh.cycles[a].end - mh.cycles[b].end).slice(0, ids.length - KEEP_CYCLES).forEach(i => delete mh.cycles[i]);
    const days = Object.keys(mh.vals).sort();
    if (days.length > KEEP_DAYS) days.slice(0, days.length - KEEP_DAYS).forEach(d => delete mh.vals[d]);
  }
}


// ---------- recent burn rate (in memory only; makes the run-out ETA follow what you are doing NOW) ----------
// Keeps (time, pct) samples per meter for the current quota cycle. pct is integer-quantised, so a rate is only reported once the
// samples span >= MIN_SPAN; per-minute deltas would be noise. Ring resets when the cycle changes or pct drops.
const RATE_KEEP = 3 * 3600e3, RATE_LOOK = 60 * 60e3, MIN_SPAN = 20 * 60e3;
function createRateTracker() {
  const rings = new Map();
  return {
    observe(key, pct, resetsAt, now = Date.now()) {
      if (pct == null || !isFinite(pct)) { rings.delete(key); return null; }
      const endMs = resetsAt ? Date.parse(resetsAt) : NaN, b = isFinite(endMs) ? Math.round(endMs / BUCKET) : 0;
      let r = rings.get(key);
      const last = r && r.s[r.s.length - 1];
      if (!r || (last && (last.b !== b || pct < last.pct - 0.5))) { r = { s: [] }; rings.set(key, r); }
      r.s.push({ t: now, pct, b });
      while (r.s.length && now - r.s[0].t > RATE_KEEP) r.s.shift();
      if (r.s.length > 240) r.s.splice(0, r.s.length - 240);
      const from = r.s.find(x => now - x.t <= RATE_LOOK) || r.s[0];
      const span = now - from.t;
      if (span < MIN_SPAN) return null;
      return { perHour: Math.max(0, (pct - from.pct) / span * 3600e3), spanMs: span, at: now };
    },
    clear() { rings.clear(); },
  };
}
// Sets m.rate on every meter of a fresh result (mutates `data`, which is what the UI receives).
function annotateRates(tracker, inst, data, now = Date.now()) {
  if (!data || !Array.isArray(data.meters)) return;
  for (const m of data.meters) {
    const r = tracker.observe(inst.id + '|' + mkey(m), m.pct, m.resetsAt, now);
    if (r) m.rate = r; else delete m.rate;
  }
}

// ---------- helpers ----------
const roles = {
  weekly: m => m.key === 'seven_day' || (/สัปดาห์|weekly|รอบยาว/i.test(m.label || '') && !/opus|sonnet|แอปอื่น|other|code review/i.test(m.label || '')),
  short: m => m.key === 'five_hour' || /5 ?ชม|5 ?h|รอบสั้น/i.test(m.label || ''),
};
function pickMeter(meters, role) {
  const c = meters.filter(roles[role]);
  return c.find(m => m.key === (role === 'weekly' ? 'seven_day' : 'five_hour')) || c.find(m => !/\(/.test(m.label || '')) || c[0] || null;
}
function p90(arr) { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(0.9 * s.length) - 1)]; }
const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const round1 = n => Math.round(n * 10) / 10;

function cycleStats(mh, now, windowMs) {
  const all = Object.values(mh.cycles || {}).sort((a, b) => a.end - b.end);
  const closed = all.filter(c => c.end <= now).slice(-8);
  const open = all.filter(c => c.end > now).pop() || null;
  const peaks = closed.map(c => c.peak);
  const hit = closed.filter(c => c.peak >= 95).length;
  let proj = null, f = null;
  if (open && windowMs) {
    f = 1 - (open.end - now) / windowMs;
    f = Math.max(0, Math.min(1, f));
    if (f >= 0.15) proj = Math.min(300, open.peak / f);
  }
  return { n: closed.length, peaks, avgPeak: avg(peaks), p90Peak: p90(peaks), maxPeak: peaks.length ? Math.max(...peaks) : null, hit, open, openPct: open ? open.peak : null, openFrac: f, proj };
}

// ---------- estimation: windowed quota (subscription) cards ----------
function estimateQuota(inst, data, mh, now, prices) {
  const ladder = ladderFor(inst.type, prices);
  const tierId = detectTier(inst.type, data.plan, data.tier);
  const cur = ladder && tierId ? ladder.find(t => t.id === tierId) : null;
  const weeklyMeter = pickMeter(data.meters || [], 'weekly');
  const shortMeter = pickMeter(data.meters || [], 'short');
  const res = { id: inst.id, type: inst.type, kind: 'quota', plan: data.plan || '', tier: tierId, currentTier: cur ? cur.name : null, currentPrice: cur ? cur.price : null };
  const wh = weeklyMeter && mh[mkey(weeklyMeter)];
  const w = wh ? cycleStats(wh, now, WEEK) : null;
  const sh = shortMeter && mh[mkey(shortMeter)];
  const s = sh ? cycleStats(sh, now, 5 * 3600e3) : null;
  res.weekly = w && { closed: w.n, avgPeak: w.avgPeak == null ? null : round1(w.avgPeak), p90Peak: w.p90Peak == null ? null : round1(w.p90Peak), hit: w.hit, nowPct: w.openPct == null ? null : round1(w.openPct), projPct: w.proj == null ? null : Math.round(w.proj) };
  res.short = s && s.n >= 5 ? { closed: s.n, hit: s.hit } : null;

  // basis for the decision: closed cycles once there are >= 2, otherwise extrapolate the running week (low confidence)
  let basis = null, confidence = 'none';
  if (w && w.n >= 2) { basis = w.p90Peak; confidence = w.n >= 4 ? 'high' : 'medium'; if (w.proj != null && w.proj > basis) basis = Math.max(basis, Math.min(w.proj, 100)); }
  else if (w && w.proj != null) { basis = w.proj; confidence = 'low'; }
  else if (w && w.openPct != null) { basis = null; confidence = 'none'; }
  res.confidence = confidence; res.basis = basis == null ? null : Math.round(basis);
  if (basis == null) { res.verdict = 'nodata'; return res; }

  const limitHit = basis >= 95 || (w && w.hit >= 2);
  res.limitHit = !!limitHit;
  if (!cur) {                                   // tier unknown: thresholds only, no money
    res.verdict = limitHit ? (confidence === 'low' ? 'watch' : 'limit') : basis <= 30 && confidence !== 'low' ? 'underused' : 'fit';
    return res;
  }
  // demand in "entry-tier units"; if the limit was hit it is only a lower bound, so require at least one tier up
  const demand = (Math.min(basis, 100) / 100) * cur.cap;
  let rec = ladder.find(t => t.cap * TARGET_UTIL >= demand) || ladder[ladder.length - 1];
  if (limitHit && rec.cap <= cur.cap) { const up = ladder.find(t => t.cap > cur.cap); if (up) rec = up; }
  res.recommended = rec.name; res.recommendedPrice = rec.price;
  res.delta = Math.round((rec.price - cur.price) * 100) / 100;
  res.verdict = rec.cap > cur.cap ? 'upgrade' : rec.cap < cur.cap ? 'downgrade' : 'keep';
  if (res.verdict === 'keep' && limitHit && !ladder.find(t => t.cap > cur.cap)) res.verdict = 'limit';
  if (confidence === 'low' && res.verdict === 'downgrade') res.verdict = 'keep';   // never advise a downgrade from one partial week
  if (confidence === 'low' && res.verdict === 'upgrade') {                          // nor pay more because of one partial week: watch first
    res.verdict = 'watch'; res.recommended = cur.name; res.recommendedPrice = cur.price; res.delta = 0;
  }
  return res;
}

// ---------- estimation: pay-as-you-go spend / prepaid balance ----------
function monthBounds(now) {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return { start, end, key: d.toISOString().slice(0, 7), days: (end - start) / DAY };
}
function estimateValue(inst, data, mh, now) {
  const m = (data.meters || []).find(x => x.value != null && mh[mkey(x)]);
  if (!m) return null;
  const h = mh[mkey(m)], keys = Object.keys(h.vals).sort();
  if (!keys.length) return null;
  const res = { id: inst.id, type: inst.type, kind: h.kind, unit: h.unit || '$', plan: data.plan || '' };
  const last = h.vals[keys[keys.length - 1]];
  const mb = monthBounds(now);
  if (h.kind === 'spend') {
    const frac = Math.max(0.0001, (now - mb.start) / (mb.end - mb.start));
    res.mtd = last;
    res.linear = Math.round((last / frac) * 100) / 100;
    const ref = h.vals[dayKey(now - 7 * DAY)];
    const remainingDays = (mb.end - now) / DAY;
    res.recent = ref != null && dayKey(now - 7 * DAY) >= mb.key + '-01' ? Math.round((last + Math.max(0, last - ref) / 7 * remainingDays) * 100) / 100 : null;
    res.projected = res.recent != null ? Math.round(((res.linear + res.recent) / 2) * 100) / 100 : res.linear;
    res.confidence = frac < 0.15 ? 'low' : frac < 0.4 ? 'medium' : 'high';
    const prev = {}; for (const k of keys) prev[k.slice(0, 7)] = h.vals[k];       // last value of each month = that month's total
    delete prev[mb.key]; res.prevMonths = Object.entries(prev).slice(-3).map(([month, v]) => ({ month, total: v }));
    res.suggestedBudget = Math.max(1, Math.ceil(res.projected * 1.2));
    res.verdict = res.mtd <= 0 ? 'nodata' : 'spend';
    return res;
  }
  // prepaid balance: burn = sum of decreases / days spanned (top-ups ignored)
  let drop = 0;
  for (let i = 1; i < keys.length; i++) { const dv = h.vals[keys[i - 1]] - h.vals[keys[i]]; if (dv > 0) drop += dv; }
  const span = Math.max(1, (Date.parse(keys[keys.length - 1]) - Date.parse(keys[0])) / DAY);
  res.balance = last;
  res.confidence = span < 3 ? 'low' : span < 10 ? 'medium' : 'high';
  if (drop > 0 && span >= 2) {
    const burn = drop / span;
    res.burnPerDay = Math.round(burn * 100) / 100; res.perMonth = Math.round(burn * 30 * 100) / 100;
    res.daysLeft = Math.floor(last / burn); res.suggestedTopUp = Math.ceil(burn * 30 * 1.2);
    res.verdict = 'balance';
  } else res.verdict = 'nodata';
  return res;
}

// ---------- generic cycle meters (Vercel, Supabase, GitHub, ElevenLabs, ...) ----------
function estimateGeneric(inst, data, mh, now) {
  const rows = [];
  for (const m of data.meters || []) {
    const h = mh[mkey(m)]; if (!h || m.value != null) continue;
    const cs = Object.values(h.cycles || {}).sort((a, b) => a.end - b.end);
    const closed = cs.filter(c => c.end <= now).slice(-6), open = cs.filter(c => c.end > now).pop();
    const peaks = closed.map(c => c.peak);
    rows.push({ label: m.label, nowPct: m.pct == null ? null : Math.round(m.pct), p90Peak: peaks.length >= 2 ? Math.round(p90(peaks)) : null, hit: peaks.filter(p => p >= 95).length, closed: peaks.length, openPeak: open ? Math.round(open.peak) : null });
  }
  if (!rows.length) return null;
  const top = [...rows].sort((a, b) => (b.p90Peak ?? b.nowPct ?? 0) - (a.p90Peak ?? a.nowPct ?? 0))[0];
  const lvl = top.p90Peak ?? top.nowPct ?? 0;
  return { id: inst.id, type: inst.type, kind: 'generic', plan: data.plan || '', top, verdict: top.hit >= 2 || lvl >= 95 ? 'limit' : lvl >= 80 ? 'high' : 'fit', rows: rows.slice(0, 4) };
}

// ---------- everything ----------
function estimateAll(history, config, state, now = Date.now()) {
  const items = [];
  let subsNow = 0, subsRec = 0, subsKnown = 0, subsUnknown = 0, apiProjected = 0, apiCount = 0;
  for (const inst of (config && config.providers) || []) {
    if (!inst.enabled) continue;
    const data = state && state[inst.id] && state[inst.id].data; if (!data) continue;
    const mh = (history.inst && history.inst[inst.id] && history.inst[inst.id].meters) || {};
    let it = null;
    if (LADDERS[inst.type]) it = estimateQuota(inst, data, mh, now, config && config.planPrices);
    else it = estimateValue(inst, data, mh, now) || estimateGeneric(inst, data, mh, now);
    if (!it) continue;
    it.title = inst.label || inst.title || null;
    items.push(it);
    if (it.kind === 'quota') {
      if (it.currentPrice != null) { subsKnown++; subsNow += it.currentPrice; subsRec += it.recommendedPrice != null ? it.recommendedPrice : it.currentPrice; }
      else subsUnknown++;
    } else if (it.kind === 'spend' && it.projected != null) { apiProjected += it.projected; apiCount++; }
  }
  const covered = Math.min(0, 0);
  return {
    asOf: PRICES_ASOF, now,
    items,
    totals: { subsNow: Math.round(subsNow * 100) / 100, subsRec: Math.round(subsRec * 100) / 100, subsKnown, subsUnknown, apiProjected: Math.round(apiProjected * 100) / 100, apiCount, nextMonth: Math.round((subsRec + apiProjected) * 100) / 100, covered },
  };
}

// ---------- persistence ----------
function load(file) {
  try { const h = JSON.parse(fs.readFileSync(file, 'utf8')); if (h && h.inst) return h; } catch { /* first run or corrupt */ }
  return { v: 1, inst: {} };
}
function save(file, history) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(history));
  fs.renameSync(tmp, file);
}
function forget(history, instId) { if (history.inst) delete history.inst[instId]; }

module.exports = { createRateTracker, annotateRates, record, estimateAll, load, save, forget, detectTier, ladderFor, LADDERS, PRICES_ASOF };
