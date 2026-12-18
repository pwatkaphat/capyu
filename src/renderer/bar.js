/* Taskbar strip: logo + highest % + up to two mini bars per service. Click = open popup, right-click = menu. */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const colorFor = p => (p >= 90 ? 'var(--bad)' : p >= 60 ? 'var(--warn)' : 'var(--ok)');
let catalog = [], config = { providers: [] }, state = {}, icons = {};
const typeOf = t => catalog.find(c => c.type === t) || { name: t, color: '#888', glyph: '?' };
const titleOf = inst => (inst.settings?.label || '').trim() || (inst.type === 'custom' && inst.settings?.title) || typeOf(inst.type).name;

function render() {
  const list = config.providers.filter(p => p.enabled && !config.barHidden?.includes(p.id));
  const el = document.getElementById('items');
  if (!list.length) el.innerHTML = '<span class="empty">CapyU</span>';
  else el.innerHTML = list.map(inst => {
    const t = typeOf(inst.type);
    const st = state[inst.id] || {};
    const allMeters = st.data?.meters || [];
    const meters = allMeters.filter(m => m.pct != null);
    const top = meters.reduce((a, m) => (a == null || m.pct > a.pct ? m : a), null);
    const quota = iconQuotaClass(inst.type, st);
    const src = icons[inst.id] || t.icon;
    const logo = src
      ? `<div class="logo${quota}"><img src="${esc(src)}" alt=""></div>`
      : `<div class="logo${quota}" style="background:${t.color}">${esc(t.glyph)}</div>`;
    const name = titleOf(inst);
    let col;
    if (top) {
      col = `<span class="pct" style="color:${colorFor(top.pct)}">${displayPercent(top.pct)}%</span>` +
        meters.slice(0, 2).map(m => `<div class="mb"><i style="width:${Math.max(3, m.pct)}%;background:${colorFor(m.pct)}"></i></div>`).join('');
    } else if (allMeters[0]?.detail) {
      col = `<span class="val">${esc(allMeters[0].detail.split(' ')[0])}</span>`;
    } else if (st.error) {
      col = `<span class="err">!</span>`;
    } else {
      col = `<span class="pct pulse">..</span>`;
    }
    const tip = allMeters.length
      ? allMeters.map(m => m.pct != null ? `${m.label} ${displayPercent(m.pct)}%` : `${m.label}: ${m.detail || '-'}`).join('\n')
      : (st.error || 'กำลังโหลด');
    return `<div class="it" title="${esc(name + '\n' + tip)}">${logo}<div class="col">${col}</div></div>`;
  }).join('');
  requestAnimationFrame(() => capy.barSize(document.getElementById('bar').getBoundingClientRect().width + 4));
}

document.getElementById('bar').addEventListener('click', e => { if (!e.target.closest('.grip')) capy.barClick(); });
document.getElementById('bar').addEventListener('contextmenu', e => { e.preventDefault(); capy.barMenu?.(); });

(async () => {
  const init = await capy.init();
  catalog = init.catalog; config = init.config; state = init.state || {}; icons = init.icons || {};
  window.I18N_DOM.setLang(config.langResolved);
  render();
  capy.onState(s => { state = s; render(); });
  capy.onIcons(m => { icons = m; render(); });
  capy.onConfig(c => { config = c; window.I18N_DOM.setLang(config.langResolved); render(); });
})();
