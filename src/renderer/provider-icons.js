const aiProviderTypes = new Set(['claude', 'chatgpt', 'gemini', 'openrouter', 'deepseek']);

function iconQuotaClass(type, status) {
  if (!aiProviderTypes.has(type) || status?.error || !status?.data) return '';
  const { creditAvailable, meters = [] } = status.data;
  if (creditAvailable === false || meters.some(m => Number.isFinite(m.pct) && m.pct >= 100)) {
    return ' quota-full';
  }
  return creditAvailable === true || meters.some(m => Number.isFinite(m.pct)) ? ' quota-available' : '';
}

function displayPercent(pct) {
  return pct >= 100 ? 100 : Math.min(99, Math.round(pct));
}
