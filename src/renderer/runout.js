// "Will it run out, and when does it reset?" — pure, cold-start friendly (needs only the current meter, no history).
// Burn rate = used% / time elapsed in the current quota window; ETA = when it would hit 100% at that rate.
// Works in the browser (window.RO) and in node (module.exports, used by the unit tests). All text is produced directly in th/en/zh.
(function (root) {
  const H = 3600e3, D = 24 * H;
  const MIN_FRAC = 0.08;      // below this fraction of the window elapsed there is nothing reliable to extrapolate from
  const LOW_FRAC = 0.2;       // below this the estimate is shown as rough ("~")

  // Window length in ms, or null if unknown. Only explicit hints are trusted; guessing a window from the time left is ambiguous
  // (3 h left could be a 5 h window or a daily one), so unknown windows get a reset time but no ETA.
  function windowMs(m, remMs) {
    if (m.windowMs > 0) return m.windowMs;
    const key = String(m.key || ''), lb = String(m.label || '');
    if (key === 'five_hour') return 5 * H;
    if (/^seven_day/.test(key)) return 7 * D;
    if (/สัปดาห์|weekly|每周|本周/i.test(lb)) return 7 * D;
    if (/วันนี้|today|daily|รายวัน|今日|今天/i.test(lb)) return D;
    if (/เดือน|month|每月|本月/i.test(lb)) return 31 * D;
    let x = lb.match(/(\d+(?:\.\d+)?) ?(?:ชม|h(?:our)?s?\b|小时)/i); if (x) return Number(x[1]) * H;
    x = lb.match(/(\d+(?:\.\d+)?) ?(?:วัน|days?\b|d\b|天)/i); if (x) return Number(x[1]) * D;
    if (remMs > 7 * D) return 31 * D;        // longer than any week-ish window: it is a monthly cycle
    return null;
  }

  // -> null (no %/no reset) | { state: 'full'|'runout'|'safe'|'idle'|'early'|'noreset', resetAt, runOutAt?, projPct?, rough?, rate? }
  function analyze(m, now = Date.now()) {
    if (!m || m.pct == null || !isFinite(m.pct)) return null;
    if (m.nextDropAt) return null;                           // rolling window: no single reset moment
    const end = m.resetsAt ? Date.parse(m.resetsAt) : NaN;
    if (!isFinite(end)) return m.pct >= 100 ? { state: 'full', resetAt: null } : null;
    const rem = end - now;
    if (rem <= 0) return null;
    const out = { resetAt: end };
    if (m.pct >= 100) return { ...out, state: 'full' };
    const W = windowMs(m, rem);
    if (!W || rem > W * 1.02) return { ...out, state: 'noreset' };        // reset time known, window unknown/inconsistent: no ETA
    const frac = (W - rem) / W, el = W - rem;
    if (m.pct <= 0.5) return { ...out, state: 'idle', projPct: 0 };
    if (frac < MIN_FRAC) return { ...out, state: 'early' };
    const avgRate = m.pct / el;                               // % per ms over the whole cycle so far
    let rate = avgRate, recent = false;
    const rr = m.rate;                                        // optional recent rate from the core (fresh only: cached data can be 24 h old)
    if (rr && isFinite(rr.perHour) && rr.spanMs >= 20 * 60e3 && now - rr.at < 15 * 60e3) { rate = 0.5 * avgRate + 0.5 * (rr.perHour / H); recent = true; }
    if (rate <= 0) return { ...out, state: 'safe', projPct: Math.round(m.pct), rough: frac < LOW_FRAC, recent };
    const eta = now + (100 - m.pct) / rate;
    const projPct = Math.min(999, Math.round(m.pct + rate * rem));
    const rough = frac < LOW_FRAC && !recent;
    return eta < end ? { ...out, state: 'runout', runOutAt: eta, projPct, rough, recent } : { ...out, state: 'safe', projPct, rough, recent };
  }

  const S = {
    th: { full: 'เต็มแล้ว', runout: 'คาดว่าหมด {when}', runoutBefore: 'คาดว่าหมด {when} — ก่อนรีเซ็ต {gap}', safe: 'ใช้ได้ถึงรีเซ็ต (คาดจบ ~{p}%)', idle: 'ยังไม่ได้ใช้ในรอบนี้', brief: 'จะหมดใน {left}', reset: 'รีเซ็ต {when}', in: 'ใน', today: 'วันนี้', tomorrow: 'พรุ่งนี้', h: 'ชม.', mn: 'น.', d: 'วัน', soon: 'อีกไม่นาน', early: 'เพิ่งเริ่มรอบ — ยังประเมินไม่ได้', rough: '≈', ago: 'ก่อนรีเซ็ต' },
    en: { full: 'Used up', runout: 'Likely runs out {when}', runoutBefore: 'Likely runs out {when} — {gap} before reset', safe: 'Should last until reset (≈{p}% by then)', idle: 'Not used yet this cycle', brief: 'runs out in {left}', reset: 'Resets {when}', in: 'in', today: 'today', tomorrow: 'tomorrow', h: 'h', mn: 'm', d: 'd', soon: 'very soon', early: 'Cycle just started — too early to tell', rough: '≈', ago: 'before reset' },
    zh: { full: '已用完', runout: '预计 {when} 用完', runoutBefore: '预计 {when} 用完 — 比重置早 {gap}', safe: '可撑到重置（届时约 {p}%）', idle: '本周期尚未使用', brief: '约 {left} 后用完', reset: '{when} 重置', in: '', today: '今天', tomorrow: '明天', h: '小时', mn: '分', d: '天', soon: '马上', early: '周期刚开始 — 暂时无法估算', rough: '≈', ago: '重置前' },
  };
  const L = l => (S[l] ? l : 'th');
  const LOC = { th: 'th-TH', en: 'en-US', zh: 'zh-CN' };
  const fmt = (s, p) => String(s).replace(/\{(\w+)\}/g, (_, k) => (p && p[k] != null ? p[k] : ''));

  function dur(l, ms) {
    const t = S[L(l)], mins = Math.max(0, Math.round(ms / 60e3));
    const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60, sp = l === 'zh' ? '' : ' ';
    if (d) return `${d}${sp}${t.d}${h ? sp + h + sp + t.h : ''}`;
    if (h) return `${h}${sp}${t.h}${m ? sp + m + sp + t.mn : ''}`;
    return `${Math.max(1, m)}${sp}${t.mn}`;
  }
  // "today 14:30" / "tomorrow 08:00" / "19 Dec 08:00" (+ "in 3 h 10 m" for the near ones)
  function when(l, ts, now = Date.now()) {
    const t = S[L(l)], loc = LOC[L(l)], d = new Date(ts);
    const hm = d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit', hour12: false });
    const day0 = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day0(d) - day0(new Date(now))) / D);
    const day = diff === 0 ? t.today : diff === 1 ? t.tomorrow : d.toLocaleDateString(loc, { day: 'numeric', month: 'short' });
    return `${day} ${hm}`;
  }
  const leftTxt = (l, ms) => (ms < 60e3 ? S[L(l)].soon : (S[L(l)].in ? S[L(l)].in + ' ' : '') + dur(l, ms));

  // Text for one meter. -> { reset, risk, level } or null. level: 'bad' (will run out before reset) | 'warn' | 'ok'.
  function describe(l, m, now = Date.now()) {
    const a = analyze(m, now); if (!a) return null;
    const t = S[L(l)];
    const short = a.resetAt ? when(l, a.resetAt, now) : '';
    const reset = a.resetAt ? fmt(t.reset, { when: short }) : '';
    if (a.state === 'full') return { reset, short, risk: t.full, level: 'bad', a };
    if (a.state === 'runout') {
      const w = (a.rough ? t.rough : '') + when(l, a.runOutAt, now) + ' (' + leftTxt(l, a.runOutAt - now) + ')';
      const gap = dur(l, a.resetAt - a.runOutAt);
      return { reset, short, risk: fmt(t.runoutBefore, { when: w, gap }), level: 'bad', a };
    }
    if (a.state === 'safe') return { reset, short, risk: fmt(t.safe, { p: a.projPct }), level: a.projPct >= 85 ? 'warn' : 'ok', a };
    if (a.state === 'idle') return { reset, short, risk: t.idle, level: 'ok', a };
    if (a.state === 'early') return { reset, short, risk: t.early, level: 'ok', a };
    return { reset, short, risk: '', level: 'ok', a };
  }

  // The most urgent meter across all enabled cards: runs out soonest before its reset (or already full).
  // items: [{ who, meters }]  -> { who, label, risk, reset, runOutAt } | null
  function worst(l, items, now = Date.now()) {
    let best = null;
    for (const it of items) for (const m of it.meters || []) {
      const a = analyze(m, now); if (!a) continue;
      const at = a.state === 'full' ? now : a.state === 'runout' ? a.runOutAt : null;
      if (at == null) continue;
      if (!best || at < best.at) best = { at, who: it.who, label: m.label, m, a };
    }
    if (!best) return null;
    const d = describe(l, best.m, now);
    const t = S[L(l)], brief = best.a.state === 'full' ? t.full : fmt(t.brief, { left: dur(l, Math.max(0, best.at - now)) });
    return { who: best.who, label: best.label, risk: d.risk, brief, short: d.short, reset: d.reset, runOutAt: best.at, full: best.a.state === 'full' };
  }

  const api = { analyze, describe, worst, when, dur, windowMs };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RO = api;
})(typeof window !== 'undefined' ? window : globalThis);
