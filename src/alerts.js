// Multi-tier remaining-quota alerts (default: 30%, 20%, 10%, 5%, 3%, 1% remaining)
// and billing due-date reminders (default: 5, 3, 1 days before due date).
const DEFAULT_REMAIN_TIERS = [30, 20, 10, 5, 3, 1];
const DEFAULT_BILLING_DAYS = [5, 3, 1];
const { resolveNextBillingDate } = require('./renderer/billing');

function parseRemainTiers(input) {
  if (input === null || input === undefined) return [...DEFAULT_REMAIN_TIERS];
  const raw = Array.isArray(input)
    ? input
    : String(input).split(/[,\s]+/).filter(Boolean);
  const nums = raw
    .map(v => Number(String(v).replace(/%$/, '')))
    .filter(n => isFinite(n) && n > 0 && n < 100)
    .map(n => Math.round(n * 10) / 10);
  return [...new Set(nums)].sort((a, b) => b - a);
}

function parseBillingDays(input) {
  if (input === null || input === undefined) return [...DEFAULT_BILLING_DAYS];
  const raw = Array.isArray(input)
    ? input
    : String(input).split(/[,\s]+/).filter(Boolean);
  const nums = raw
    .filter(v => /^\d+$/.test(String(v).trim()))
    .map(Number)
    .filter(n => isFinite(n) && n >= 0 && n <= 60)
    .map(n => Math.round(n));
  return [...new Set(nums)].sort((a, b) => b - a);
}

function normalizeCycle(resetsAt) {
  if (!resetsAt) return 'active';
  const ms = Date.parse(resetsAt);
  // Bucket to nearest 15 minutes so sub-second/minute API jitter in resets_at never re-triggers alerts.
  if (isFinite(ms)) return String(Math.round(ms / (15 * 60000)));
  return String(resetsAt);
}

function createAlertTracker() {
  const seen = new Map(); // key -> { cycle, lowestNotified }

  function check(key, pct, resetsAt, tiersInput) {
    if (pct == null || !isFinite(Number(pct))) return null;
    const tiersDesc = parseRemainTiers(tiersInput);
    if (!tiersDesc.length) return null;
    const tiersAsc = [...tiersDesc].sort((a, b) => a - b); // [1, 3, 5, 10, 20, 30]

    const used = Math.max(0, Math.min(100, Number(pct)));
    const rem = Math.max(0, 100 - used);
    const cycle = normalizeCycle(resetsAt);

    let st = seen.get(key);
    if (!st || st.cycle !== cycle) {
      st = { cycle, lowestNotified: Infinity };
      seen.set(key, st);
    } else if (st.lowestNotified < Infinity && rem > st.lowestNotified + 3) {
      const next = tiersAsc.find(t => rem <= t + 1e-6);
      st.lowestNotified = next !== undefined ? next : Infinity;
    }

    const hit = tiersAsc.find(t => rem <= t + 1e-6);
    if (hit !== undefined && hit < st.lowestNotified) {
      st.lowestNotified = hit;
      return { tier: hit, rem: Math.round(rem), used: Math.round(used) };
    }
    return null;
  }

  function clear() { seen.clear(); }

  return { check, clear };
}

function createBillingTracker(initialState = {}) {
  const seen = { ...(initialState || {}) }; // `${instId}|${isoDate}` -> lowestDayTierNotified

  function check(instId, spec, daysInput, now = new Date()) {
    const info = resolveNextBillingDate(spec, now);
    if (!info || info.daysLeft < 0) return null;
    const tiersDesc = parseBillingDays(daysInput);
    if (!tiersDesc.length) return null;
    const tiersAsc = [...tiersDesc].sort((a, b) => a - b); // [1, 3, 5]

    const hit = tiersAsc.find(t => info.daysLeft <= t);
    if (hit === undefined) return null;

    const key = `${instId}|${info.isoDate}`;
    const prev = seen[key] === undefined ? Infinity : Number(seen[key]);
    if (hit < prev) {
      seen[key] = hit;
      return { tier: hit, daysLeft: info.daysLeft, dueDate: info.isoDate, thaiDate: info.thaiDate };
    }
    return null;
  }

  function snapshot(now = new Date()) {
    const cutoff = now.getTime() - 45 * 86400000;
    const out = {};
    for (const [k, v] of Object.entries(seen)) {
      const datePart = k.split('|')[1];
      const ms = Date.parse(datePart || '');
      if (!isFinite(ms) || ms >= cutoff) out[k] = v;
    }
    return out;
  }

  function clear() { for (const k of Object.keys(seen)) delete seen[k]; }

  return { check, snapshot, clear };
}

// "Will run out before it resets" alert. Takes an analysis from renderer/runout.js (pure) so this stays dependency-free.
// Fires at most once per meter per quota cycle, and only when it is actionable: a non-rough projection, the run-out is
// within LEAD_MAX, and it happens at least GAP_MIN before the reset (otherwise you would just wait it out).
const RUNOUT_LEAD_MAX = 60 * 60e3, RUNOUT_GAP_MIN = 10 * 60e3, RUNOUT_BUCKET = 15 * 60e3;
function createRunoutTracker() {
  const fired = new Map(); // key -> cycle bucket already notified
  function check(key, a, now = Date.now()) {
    if (!a || a.state !== 'runout' || a.rough || !isFinite(a.runOutAt) || !isFinite(a.resetAt)) return null;
    const lead = a.runOutAt - now, gap = a.resetAt - a.runOutAt;
    if (lead < 0 || lead > RUNOUT_LEAD_MAX || gap < RUNOUT_GAP_MIN) return null;
    const cycle = Math.round(a.resetAt / RUNOUT_BUCKET);
    if (fired.get(key) === cycle) return null;
    fired.set(key, cycle);
    if (fired.size > 500) fired.delete(fired.keys().next().value);
    return { leadMs: lead, gapMs: gap, runOutAt: a.runOutAt, resetAt: a.resetAt };
  }
  return { check, clear: () => fired.clear() };
}

module.exports = {
  DEFAULT_REMAIN_TIERS,
  DEFAULT_BILLING_DAYS,
  parseRemainTiers,
  parseBillingDays,
  resolveNextBillingDate,
  createAlertTracker,
  createBillingTracker,
  createRunoutTracker,
};
