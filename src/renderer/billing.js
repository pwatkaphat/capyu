(() => {
const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

function lastDayOfMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function pad2(n) { return String(n).padStart(2, '0'); }

// Resolve a billing spec ("15" = 15th of every month, or "2026-12-17" / ISO date)
// into local calendar date + whole days remaining from today.
function resolveNextBillingDate(spec, now = new Date()) {
  const s = String(spec ?? '').trim();
  if (!s) return null;
  const todayY = now.getFullYear();
  const todayM = now.getMonth();
  const todayD = now.getDate();
  const todayMs = new Date(todayY, todayM, todayD).getTime();

  let targetY, targetM, targetD, recurring = false;
  if (/^\d{1,2}$/.test(s)) {
    const day = Number(s);
    if (day < 1 || day > 31) return null;
    recurring = true;
    targetY = todayY;
    targetM = todayM;
    targetD = Math.min(day, lastDayOfMonth(targetY, targetM));
    if (new Date(targetY, targetM, targetD).getTime() < todayMs) {
      targetM += 1;
      if (targetM > 11) { targetM = 0; targetY += 1; }
      targetD = Math.min(day, lastDayOfMonth(targetY, targetM));
    }
  } else {
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/);
    if (!m || (s.includes('T') && !Number.isFinite(Date.parse(s)))) return null;
    targetY = Number(m[1]);
    targetM = Number(m[2]) - 1;
    targetD = Number(m[3]);
    if (targetY < 100 || targetM < 0 || targetM > 11 || targetD < 1 ||
        targetD > lastDayOfMonth(targetY, targetM)) return null;
  }

  const targetMs = new Date(targetY, targetM, targetD).getTime();
  const daysLeft = Math.round((targetMs - todayMs) / 86400000);
  const isoDate = `${targetY}-${pad2(targetM + 1)}-${pad2(targetD)}`;
  const thaiDate = `${targetD} ${THAI_MONTHS[targetM]}`;
  return { year: targetY, month: targetM + 1, day: targetD, isoDate, thaiDate, daysLeft, recurring };
}

function validDays(s) {
  return String(s).split(/[,\s]+/).filter(Boolean).every(x => /^\d+$/.test(x) && Number(x) <= 60);
}

const api = { resolveNextBillingDate, validDays };
if (typeof module !== 'undefined') module.exports = api;
else window.Billing = api;
})();
