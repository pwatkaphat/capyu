(() => {
  const pad = n => String(n).padStart(2, '0');
  function day(d = new Date()) {
    return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
  }
  function dates(count, now = new Date()) {
    return Array.from({ length: count }, (_, i) =>
      day(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i + 1 - count)));
  }
  function quiet(c, now = new Date()) {
    if (c.snoozeUntil > now.getTime()) return true;
    const a = c.quietStart, b = c.quietEnd;
    if (!a || !b || a === b) return false;
    const t = pad(now.getHours()) + ':' + pad(now.getMinutes());
    return a < b ? t >= a && t < b : t >= a || t < b;
  }
  function fresh(st, p, config, now = Date.now()) {
    const fast = ['claude','chatgpt','gemini','openrouter','deepseek'].includes(p.type);
    const minutes = fast ? config.refreshFastMinutes || 1 : config.refreshSlowMinutes || 10;
    return !!st?.updatedAt && !st.error && !st.cached && now - st.updatedAt <= Math.max(3, minutes * 2) * 60000;
  }
  function budget(m, now = Date.now()) {
    const reset = Date.parse(m.resetsAt);
    if (!Number.isFinite(m.pct) || !(reset > now) || m.nextDropAt || m.kind === 'balance') return null;
    const d = new Date(now);
    const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    return Math.max(0, 100 - m.pct) * Math.min(1, (midnight - now) / (reset - now));
  }
  function suggest(config, state, now = Date.now()) {
    const choices = [];
    for (const p of config.providers) {
      const st = state[p.id];
      if (!p.enabled || !fresh(st, p, config, now) || !['claude','chatgpt','gemini'].includes(p.type)) continue;
      if (p.type === 'gemini' && st.data?.plan !== 'AGY CLI') continue;
      const meters = (st.data?.meters || []).filter(m => m.label !== 'Code Review' &&
        (p.type !== 'claude' || !m.key || ['five_hour','seven_day'].includes(m.key)) &&
        Number.isFinite(m.pct) && Date.parse(m.resetsAt) > now && !m.nextDropAt);
      if (meters.length) choices.push({ p, left: Math.max(0, Math.floor(100 - Math.max(...meters.map(m => m.pct)))) });
    }
    choices.sort((a,b) => a.left - b.left);
    const low = choices[0], best = choices.at(-1);
    return low?.left <= 10 && best.left >= 30 ? { low, best } : null;
  }
  function amount(raw, rate) {
    const m = String(raw || '').trim().match(/^(฿|THB|\$|USD)?\s*(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?\s*(บาท|THB|USD)?$/i);
    if (!m || (m[1] && m[4])) return null;
    const usd = /USD|\$/i.test(m[1] || m[4] || '');
    if (usd && !(rate > 0)) return null;
    const total = Number(m[2].replace(/,/g, '') + '.' + (m[3] || '0')) * (usd ? rate : 1);
    return Number.isFinite(total) ? total : null;
  }
  function average(values) {
    const nums = values.filter(Number.isFinite);
    return nums.length ? nums.reduce((sum,n) => sum+n,0) / nums.length : null;
  }
  function week(series, keys = dates(14)) {
    const samples = keys.map(k => series[k]);
    return [average(samples.slice(0,7)), average(samples.slice(7))];
  }
  function options(prefs) {
    const out = {};
    for (const k of ['quietStart','quietEnd']) {
      if (typeof prefs[k] === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$|^$/.test(prefs[k])) out[k] = prefs[k];
    }
    if (Number.isFinite(prefs.usdRate) && prefs.usdRate >= 0 && prefs.usdRate <= 10000) out.usdRate = prefs.usdRate;
    if (Number.isFinite(prefs.snoozeUntil)) out.snoozeUntil = Math.max(0, Math.min(Date.now()+86400000, prefs.snoozeUntil));
    if (Array.isArray(prefs.barHidden)) out.barHidden = prefs.barHidden.filter(x => typeof x === 'string').slice(0,500);
    if (['auto','classic','scarf','crown'].includes(prefs.outfit)) out.outfit = prefs.outfit;
    return out;
  }

  // Explicit portable allowlist. Never serialize credentials, URLs, provider fields or paths.
  function portable(c) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error('Invalid preferences');
    const o = options(c);
    delete o.snoozeUntil;
    for (const k of ['showPet','showBar','notifyRunout','pinned']) if (typeof c[k] === 'boolean') o[k] = c[k];
    for (const k of ['refreshFastMinutes','refreshSlowMinutes']) if (Number.isFinite(c[k]) && c[k] >= 1 && c[k] <= 1440) o[k] = c[k];
    if (Array.isArray(c.notifyRemain) && c.notifyRemain.every(n => Number.isFinite(n) && n>0 && n<100)) o.notifyRemain = c.notifyRemain;
    if (Array.isArray(c.notifyBillingDays) && c.notifyBillingDays.every(n => Number.isInteger(n) && n>=0 && n<=60)) o.notifyBillingDays = c.notifyBillingDays;
    if (['auto','th','en','zh'].includes(c.lang)) o.lang = c.lang;
    for (const k of ['barHidden','collapsedCards']) if (Array.isArray(c[k])) o[k] = c[k].filter(id => typeof id === 'string' && /^[\w-]{1,80}$/.test(id)).slice(0,100);
    return o;
  }
  const api = { day, dates, quiet, fresh, budget, suggest, amount, week, options, portable };
  if (typeof module !== 'undefined') module.exports = api;
  else window.Insights = api;
})();
