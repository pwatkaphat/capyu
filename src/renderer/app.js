/* CapyU renderer — plain JS, no frameworks. */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let catalog = [], config = { providers: [] }, state = {}, icons = {}, version = '';
let view = 'main';          // main | settings | pick | edit | forecast
let forecastData = null;
let editing = null;         // { inst, isNew, fromMain }
let confirmRemoveId = null;
let confirmTimer = null;

const typeOf = t => catalog.find(c => c.type === t) || { name: t, color: '#888', glyph: '?', fields: [] };
function glyphHtml(inst) {
  const t = typeOf(inst.type);
  const src = (inst.id && icons[inst.id]) || t.icon;
  const quota = iconQuotaClass(inst.type, state[inst.id]);
  if (src) return `<div class="glyph${quota}"><img src="${esc(src)}" alt=""></div>`;
  return `<div class="glyph${quota}" style="background:${t.color}">${esc(t.glyph)}</div>`;
}
const titleOf = inst => (inst.settings?.label || '').trim() || (inst.type === 'custom' && inst.settings?.title) || typeOf(inst.type).name;

// ---------- formatting ----------
function countdown(iso) {
  if (!iso) return '';
  let s = Math.max(0, (new Date(iso) - Date.now()) / 1000);
  if (s < 60) return 'รีเซ็ตเร็ว ๆ นี้';
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60);
  if (d) return `รีเซ็ตใน ${d}วัน ${h}ชม.`;
  if (h) return `รีเซ็ตใน ${h}ชม. ${m}น.`;
  return `รีเซ็ตใน ${m}น.`;
}
function ago(ts) {
  if (!ts) return '';
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? 'อัปเดตเมื่อกี้' : `อัปเดต ${m} นาทีที่แล้ว`;
}
function billingHtml(inst, data) {
  const spec = (inst.settings?.billingDate || '').trim() || data?.billingDate || '';
  const info = Billing.resolveNextBillingDate(spec);
  if (!info || info.daysLeft < 0) return '';
  const amt = (inst.settings?.billingAmount || '').trim() || data?.billingAmount || '';
  const cls = info.daysLeft <= 1 ? 'bill bad' : info.daysLeft <= 5 ? 'bill warn' : 'bill';
  const when = info.daysLeft === 0 ? 'ครบกำหนดวันนี้!' : info.daysLeft === 1 ? 'พรุ่งนี้!' : `อีก ${info.daysLeft} วัน`;
  return `<div class="${cls}"><span>💳 ชำระ ${esc(info.thaiDate)} (${when})</span><span>${esc(amt)}</span></div>`;
}
const colorFor = p => (p >= 90 ? 'var(--bad)' : p >= 60 ? 'var(--warn)' : 'var(--ok)');

function runoutDesc(m) { return window.RO ? window.RO.describe(config.langResolved || 'th', m) : null; }
function runoutHtml(d) { return d && d.risk ? `<div class="ro ${d.level}">${esc(d.risk)}</div>` : ''; }
function runoutPanel() {
  const l = config.langResolved || 'th';
  const rows = [];
  for (const inst of config.providers.filter(p => p.enabled)) {
    for (const m of state[inst.id]?.data?.meters || []) {
      const d = window.RO.describe(l, m);
      if (d && d.risk) rows.push(`<div class="fc-line"><b>${esc(titleOf(inst))} · ${esc(m.label)}</b> <span class="ro-${d.level}">${esc(d.risk)}</span>${d.reset ? ' · ' + esc(d.reset) : ''}</div>`);
    }
  }
  return `<div class="sec-title">${esc(window.FU.t(l, 'runTitle'))}</div><div class="card fc-card">${rows.join('') || `<div class="fc-line">${esc(window.FU.t(l, 'runNone'))}</div>`}</div>`;
}
function bar(pct) {
  const w = pct == null ? 0 : Math.max(0, Math.min(100, Number(pct)));
  return `<div class="bar" style="--c:${colorFor(w)}"><div class="fill" style="width:${w}%"></div></div>`;
}

// ---------- mascot ----------
function overall() {
  let max = 0, who = '', errors = 0, any = false, anyData = false;
  for (const inst of config.providers.filter(p => p.enabled)) {
    const st = state[inst.id];
    if (st?.error && !st?.data) errors++;
    if (st?.data?.meters?.length) anyData = true;
    for (const m of st?.data?.meters || []) {
      if (m.pct == null) continue;
      any = true;
      if (m.pct >= max) { max = m.pct; who = `${titleOf(inst)} · ${m.label}`; }
    }
  }
  return { max, who, errors, any, anyData };
}
function overallLeader() {
  let max = -1, lead = null;
  for (const inst of config.providers.filter(p => p.enabled)) {
    for (const m of state[inst.id]?.data?.meters || []) if (m.pct != null && m.pct > max) { max = m.pct; lead = inst; }
  }
  return { max, lead };
}
function renderLead() {
  const { max, lead } = overallLeader();
  const el = $('#lead');
  if (!lead) { el.title = "CapyU"; el.innerHTML = '<img src="../../assets/icon-small.png" alt="CapyU">'; document.body.classList.remove('shake'); return; }
  const t = typeOf(lead.type);
  const src = icons[lead.id] || t.icon;
  el.innerHTML = (src ? `<img class="${iconQuotaClass(lead.type, state[lead.id]).trim()}" src="${esc(src)}" alt="">` : `<span class="letter" style="color:${t.color === '#f2f2f2' ? 'var(--text)' : t.color}">${esc(t.glyph)}</span>`)
    + `<div class="ring" style="--c:${colorFor(max)}"><i style="width:${Math.max(4, max)}%"></i></div>`;
  el.title = `${titleOf(lead)} ${displayPercent(max)}%`;
  document.body.classList.toggle('shake', max >= 90);
}
function bubble() {
  const o = overall();
  const enabled = config.providers.filter(p => p.enabled).length;
  let t, w;
  if (!enabled) t = 'ยังไม่มีอะไรให้ดูเลย กด ⚙ เพิ่มได้นะ';
  else if (!o.any && !o.anyData && o.errors) t = 'ยังดึงข้อมูลไม่ได้ ดูวิธีแก้ในการ์ดด้านล่าง';
  else if (!o.any && o.anyData) t = 'อัปเดตยอดเรียบร้อย ดูรายละเอียดด้านล่าง';
  else if (!o.any) t = 'กำลังไปดูตัวเลขให้…';
  else if (window.RO && (w = window.RO.worst(config.langResolved || 'th', config.providers.filter(p => p.enabled).map(inst => ({ who: titleOf(inst), meters: state[inst.id]?.data?.meters || [] }))))) t = `${w.who} · ${w.label}: ${w.brief}${w.reset ? ' · ' + w.reset : ''}`;
  else if (o.max >= 90) t = `ใกล้เต็มแล้ว!! ${Math.round(o.max)}% — ${o.who}`;
  else if (o.max >= 60) t = `เริ่มเยอะแล้วนะ ${Math.round(o.max)}% — ${o.who}`;
  else t = `สบาย ๆ สูงสุดแค่ ${Math.round(o.max)}% — ${o.who}`;
  $('#bubble').textContent = t;
}

// ---------- main view ----------
function renderMain() {
  const list = config.providers.filter(p => p.enabled);
  if (!list.length) {
    $('#view-main').innerHTML = `<div class="empty">ยังไม่ได้เลือกบริการ<br>กด ⚙ แล้ว “+ เพิ่ม” ได้เลย</div>`;
    return;
  }
  $('#view-main').innerHTML = Dashboard.suggestion() + list.map(inst => {
    const t = typeOf(inst.type);
    const st = state[inst.id] || { loading: true };
    const cardMax = Math.max(-1, ...(st.data?.meters || []).map(m => (m.pct == null ? -1 : m.pct)));
    const cls = ['card', cardMax >= 90 ? 'is-bad' : '', st.error && !st.data ? 'is-err' : ''].filter(Boolean).join(' ');
    let body = '';
    const folded = (config.collapsedCards || []).includes(inst.id);
    if (folded && st.data) {
      const ms = st.data.meters || [], hot = ms.filter(m => m.pct != null).sort((a, b) => b.pct - a.pct)[0];
      const w = window.RO && window.RO.worst(config.langResolved || 'th', [{ who: '', meters: ms }]);
      body = `<div class="fold-sum"><span style="color:${hot ? colorFor(hot.pct) : 'var(--muted)'}">${hot ? displayPercent(hot.pct) + '%' : ''}</span><span>${esc(w ? w.brief + (w.reset ? ' · ' + w.reset : '') : (hot ? hot.label : ''))}</span></div>`;
    } else if (st.data) {
      body = st.data.meters.map(m => { const ro = runoutDesc(m); return `
        <div class="meter">
          <div class="meter-row"><span class="lbl">${esc(m.label)}</span><span class="pct" style="color:${m.pct == null ? 'var(--muted)' : colorFor(m.pct)}">${m.pct == null ? '' : displayPercent(m.pct) + '%'}</span></div>
          ${m.pct == null ? '' : bar(m.pct)}
          <div class="sub"><span>${esc(m.detail || '')}</span><span>${esc(m.nextDropAt
            ? `ยอดลด ${new Date(m.nextDropAt).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
            : countdown(m.resetsAt))}${ro && ro.short && !m.nextDropAt ? `<i class="abs"> · ${esc(ro.short)}</i>` : ''}</span></div>
          ${runoutHtml(ro)}
          ${Dashboard.allowance(st,inst,m)}
        </div>`; }).join('');
      if (st.data.note) body += `<div class="note">${esc(st.data.note)}</div>`;
    }
    if (st.error) body += `<div class="err">⚠ ${esc(st.error)}</div>${st.hint ? `<div class="err-hint">${linkify(esc(st.hint))}</div>` : ''}`;
    if (!st.data && !st.error) body = `<div class="loading"><span class="spin">◐</span> กำลังโหลด…</div>`;
    if (!folded && inst.type === 'gemini' && config.allowCli === false && !config.allowGeminiUsage &&
        String(inst.settings?.mode || 'auto').trim().toLowerCase() !== 'api') {
      body += '<button class="big-btn ghost" data-enable-agy="1">เปิดอ่านโควตา Gemini อัตโนมัติผ่าน agy</button>';
    }
    if (!folded) body += billingHtml(inst, st.data);
    body += Dashboard.stamp(st,inst);
    return `
      <div class="${cls}" style="--svc:${t.color === '#f2f2f2' ? 'var(--text)' : t.color}">
        <div class="card-head">
          ${glyphHtml(inst)}
          <div class="name">${esc(titleOf(inst))}</div>
          ${st.data?.plan ? `<span class="plan">${esc(st.data.plan)}</span>` : ''}
          <button class="mini fold" data-collapse="${inst.id}" title="${folded ? 'ขยายการ์ด' : 'พับการ์ด'}">${folded ? '▸' : '▾'}</button>
          <button class="mini" data-quickedit="${inst.id}" title="ตั้งค่าการ์ดนี้">✎</button>
          <button class="mini" data-refresh="${inst.id}" title="รีเฟรชอันนี้">${st.loading ? '<span class="spin">⟳</span>' : '⟳'}</button>
        </div>
        ${body}
      </div>`;
  }).join('');
}

// ---------- settings ----------
function fieldsForEdit(inst) {
  const t = typeOf(inst.type);
  const base = t.fields || [];
  const billingFields = [
    { key: 'billingDate', label: 'วันชำระเงิน (1–31 ของทุกเดือน หรือ YYYY-MM-DD)', type: 'text', placeholder: 'เช่น 15 หรือ 2026-12-17 (เว้นว่าง = อัตโนมัติถ้ามี)' },
    { key: 'billingAmount', label: 'ยอดชำระ (ไม่บังคับ)', type: 'text', placeholder: 'เช่น $20 หรือ ฿700' },
  ];
  if (inst.type === 'custom') return [...base, ...billingFields];
  return [
    { key: 'label', label: 'ชื่อการ์ด (ไม่บังคับ — ใช้แยกหลายบัญชี)', type: 'text', placeholder: t.name },
    ...base,
    ...billingFields,
  ];
}

async function loadForecast() {
  try { forecastData = await capy.forecast(); } catch { forecastData = { items: [], totals: {}, asOf: '' }; }
  if (view === 'forecast') render();
}
function renderSettings() {
  const el = $('#view-settings');
  if (view === 'dashboard') return Dashboard.draw();
  if (view === 'forecast') {
    el.innerHTML = forecastData ? runoutPanel() + window.FU.render(config.langResolved || 'th', forecastData, {
      titleOf, glyphHtml, instById: id => config.providers.find(p => p.id === id), color: inst => typeOf(inst.type).color || '#60cdff',
    }) : '<div class="about">…</div>';
    return;
  }
  if (view === 'pick') {
    el.innerHTML = `<div class="sec-title">เลือกบริการที่จะเพิ่ม</div>
      <div class="type-grid">${catalog.map(c => `
        <button class="type-opt" data-pick="${c.type}">
          ${c.icon ? `<div class="glyph"><img src="${esc(c.icon)}" alt=""></div>` : `<div class="glyph" style="background:${c.color}">${esc(c.glyph)}</div>`}
          <div><div class="name">${esc(c.name)}</div><div class="d">${esc(c.description)}</div></div>
        </button>`).join('')}</div>
      <button class="big-btn ghost" data-back>← กลับ</button>`;
    return;
  }
  if (view === 'edit') {
    const { inst, isNew } = editing;
    const t = typeOf(inst.type);
    const editFields = fieldsForEdit(inst);
    const fields = editFields.map(f => {
      const val = f.type === 'secret' ? '' : (inst.settings[f.key] ?? f.default ?? '');
      const isSet = inst.secretsSet?.[f.key];
      const ph = f.type === 'secret' ? (isSet ? '•••••• ตั้งค่าแล้ว (เว้นว่าง = ใช้ค่าเดิม)' : 'วางที่นี่') : (f.placeholder || '');
      const input = f.type === 'textarea'
        ? `<textarea class="px-input" data-f="${f.key}" placeholder="${esc(ph)}">${esc(val)}</textarea>`
        : `<input class="px-input" data-f="${f.key}" data-kind="${f.type}" type="${f.type === 'secret' ? 'password' : f.type === 'number' ? 'number' : 'text'}" value="${esc(val)}" placeholder="${esc(ph)}" spellcheck="false">`;
      const help = f.help ? `<div class="help">${linkify(esc(f.help))}</div>` : '';
      return `<div class="field"><label>${esc(f.label)}${f.required ? ' *' : ''}</label>${input}${help}</div>`;
    }).join('');
    const isConfirm = confirmRemoveId === inst.id;
    el.innerHTML = `
      <div class="icon-row">${glyphHtml(inst)}<div class="name">${esc(t.name)}</div>
        ${isNew ? '' : `<button class="small-btn" data-pickicon="${inst.id}">เลือกรูปโลโก้</button><button class="small-btn" data-reseticon="${inst.id}" title="ใช้ไอคอนเริ่มต้นของบริการ">รีเซ็ต</button>`}</div>
      <div class="about" style="margin-top:0">${esc(t.description)}</div>
      ${fields}
      <div class="btn-row">
        <button class="big-btn ghost" data-back>ยกเลิก</button>
        <button class="big-btn" data-save>${isNew ? '+ เพิ่ม' : 'บันทึก'}</button>
      </div>
      ${isNew ? '' : `<button class="big-btn ${isConfirm ? 'confirm' : 'ghost danger'}" data-remove="${inst.id}">${isConfirm ? 'กดอีกครั้งเพื่อยืนยันลบ' : 'ลบออก'}</button>`}`;
    return;
  }
  el.innerHTML = `
    <button class="big-btn" data-dash="open">${Dashboard.title()}</button>
    <button class="big-btn ghost" data-forecast>${esc(window.FU.t(config.langResolved || 'th', 'open'))}</button>
    <div class="sec-title">บริการที่แสดง</div>
    ${config.providers.map((p, i) => `
      <div class="row-item ${p.enabled ? '' : 'off'}">
        <input type="checkbox" class="px-check" data-toggle="${p.id}" ${p.enabled ? 'checked' : ''} title="แสดง/ซ่อน">
        ${glyphHtml(p)}
        <div class="name">${esc(titleOf(p))}</div>
        <button class="mini" data-move="${p.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="ขึ้น">▲</button>
        <button class="mini" data-move="${p.id}" data-dir="1" ${i === config.providers.length - 1 ? 'disabled' : ''} title="ลง">▼</button>
        <button class="mini" data-edit="${p.id}" title="แก้ไข">✎</button>
      </div>`).join('') || '<div class="about">ยังว่างอยู่</div>'}
    <button class="big-btn" data-add>+ เพิ่มบริการ</button>

    <div class="sec-title">ทั่วไป</div>
    <div class="pref"><span>รีเฟรช AI (Claude/ChatGPT/Gemini) ทุก (นาที)</span><input class="px-input" id="pref-refresh-fast" type="number" min="1" value="${esc(config.refreshFastMinutes ?? 1)}"></div>
    <div class="pref"><span>รีเฟรช Dev/Billing (Vercel/GitHub/Supabase) ทุก (นาที)</span><input class="px-input" id="pref-refresh-slow" type="number" min="1" value="${esc(config.refreshSlowMinutes ?? 10)}"></div>
    <div class="pref"><span>เตือนเมื่อเหลือ (%)</span><input class="px-input wide" id="pref-notify" type="text" value="${esc(Array.isArray(config.notifyRemain) ? config.notifyRemain.join(', ') : '30, 20, 10, 5, 3, 1')}" placeholder="เว้นว่าง = ปิด"></div>
    <div class="pref"><span>เตือนก่อนวันชำระ (วัน)</span><input class="px-input wide" id="pref-billdays" type="text" value="${esc(Array.isArray(config.notifyBillingDays) ? config.notifyBillingDays.join(', ') : '5, 3, 1')}" placeholder="เว้นว่าง = ปิด"></div>
    <div class="pref"><span>ภาษา · Language · 语言</span><select class="px-input" id="pref-lang">${[['auto', 'Auto'], ['th', 'ไทย'], ['en', 'English'], ['zh', '中文']].map(([v, n]) => `<option value="${v}"${(config.lang || 'auto') === v ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="pref"><span>เปิดพร้อม Windows</span><input type="checkbox" class="px-check" id="pref-auto" ${config.autoStart ? 'checked' : ''}></div>
    <div class="pref"><span>ปักหมุด (ไม่ซ่อนเมื่อคลิกที่อื่น · ลากหัวเพื่อย้าย)</span><input type="checkbox" class="px-check" id="pref-pin" ${config.pinned ? 'checked' : ''}></div>
    <div class="pref"><span>แสดงแถบบน Taskbar (ลาก ⋮ เลื่อน · คลิกขวาเปิดเมนู)</span><input type="checkbox" class="px-check" id="pref-bar" ${config.showBar !== false ? 'checked' : ''}></div>
    <label class="pref"><span>อนุญาตให้เรียก CLI เบื้องหลัง</span><input type="checkbox" class="px-check" id="pref-cli" ${config.allowCli !== false ? 'checked' : ''}></label>
    ${config.allowCli === false ? '<label class="pref"><span>ยกเว้นให้ Gemini อ่านโควตาผ่าน agy</span><input type="checkbox" class="px-check" id="pref-agy" ' + (config.allowGeminiUsage ? 'checked' : '') + '></label>' : ''}
    <div class="dash-note">ถ้า Terminal เด้ง ให้ปิดตัวเลือกนี้ บางบริการอาจต้องใช้โทเคนหรือแสดงได้เฉพาะข้อมูลในเครื่อง</div>
    <div class="pref"><span>เตือนเมื่อคาดว่าจะหมดก่อนรีเซ็ต</span><input type="checkbox" class="px-check" id="pref-runout" ${config.notifyRunout !== false ? 'checked' : ''}></div>
    <div class="pref"><span>แสดงตัว Capy (pet) บนหน้าจอ (คลิก = เปิด · ลากย้าย · คลิกขวา = เมนู)</span><input type="checkbox" class="px-check" id="pref-pet" ${config.showPet !== false ? 'checked' : ''}></div>
    <label class="pref"><span>ขนาดตัว Capy</span><select id="pref-pet-size">${[80,112,144].map(n => `<option value="${n}" ${n === (config.petSize || 112) ? 'selected' : ''}>${n} px</option>`).join('')}</select></label>
    <div class="btn-wrap">
      <button class="small-btn" id="pref-testnotify">ทดสอบแจ้งเตือน</button>
      <button class="small-btn" id="pref-detect">ตรวจหา CLI ในเครื่อง</button>
      <button class="small-btn" id="pref-resetbar">รีเซ็ตตำแหน่งแถบ</button>
      <button class="small-btn" id="pref-log">เปิดไฟล์ log</button>
    </div>
    <div class="about">${version ? `CapyU v${esc(version)} · ` : ''}ทุกอย่างทำงานในเครื่องคุณ ไม่มี server ไม่มีค่าบริการ<br>token เข้ารหัสด้วยระบบของ Windows (DPAPI) และส่งไปที่ API ของเจ้าของบริการนั้นโดยตรงเท่านั้น</div>
    <div class="btn-row">
      <button class="big-btn ghost" data-back>← กลับ</button>
      <button class="big-btn ghost danger" data-quit>ปิดแอป</button>
    </div>`;
}

function linkify(s) {
  return s.replace(/((?:[a-z0-9-]+\.)+(?:com|app|io|dev|ai|google)(?:\/[\w\-./]*)?)/gi, m => `<a data-url="https://${m}">${m}</a>`);
}

function clearConfirm() {
  confirmRemoveId = null;
  clearTimeout(confirmTimer);
}

// ---------- render ----------
function syncPetControls() {
  const visible = config.showPet !== false;
  $('#btn-pet span').textContent = I18N.translate(visible ? 'ซ่อน Capy' : 'แสดง Capy', config.langResolved);
  const pref = $('#pref-pet');
  if (pref) pref.checked = visible;
  const size = $('#pref-pet-size');
  if (size) size.value = String(config.petSize || 112);
}

function render() {
  syncPetControls();
  const inSettings = view !== 'main';
  $('#view-main').classList.toggle('hidden', inSettings);
  $('#view-settings').classList.toggle('hidden', !inSettings);
  $('#btn-settings').classList.toggle('on', inSettings);
  $('#btn-pin').classList.toggle('on', !!config.pinned);
  const loading = Object.values(state).some(s => s.loading);
  $('#btn-refresh').innerHTML = loading ? '<span class="spin">⟳</span>' : '⟳';
  if (inSettings) renderSettings(); else renderMain();
  bubble(); renderLead();
  const ts = Math.max(0, ...Object.values(state).map(s => s.updatedAt || 0));
  $('#foot-left').textContent = ts ? ago(ts) : '–';
}

// ---------- events ----------
document.addEventListener('click', async e => {
  const b = e.target.closest('button, a, input[type=checkbox]');
  if (!b) return;
  const d = b.dataset;
  if (d.dash) return Dashboard.click(d.dash);
  if (b.id === 'btn-pet') {
    config = await capy.savePrefs({ showPet: config.showPet === false });
    syncPetControls();
    return;
  }
  if (b.id === 'btn-close') return capy.hide();
  if (b.id === 'btn-refresh') { capy.refresh(); return; }
  if (b.id === 'btn-settings') { clearConfirm(); view = view === 'main' ? 'settings' : 'main'; return render(); }
  if (b.id === 'btn-pin') { config = await capy.savePrefs({ pinned: !config.pinned }); return render(); }
  if (d.url) return capy.openUrl(d.url);
  if (d.collapse) {
    const set = new Set(config.collapsedCards || []);
    set.has(d.collapse) ? set.delete(d.collapse) : set.add(d.collapse);
    config.collapsedCards = [...set]; render();                      // optimistic; the core persists it
    capy.savePrefs({ collapsedCards: config.collapsedCards }).then(c => { if (c) config.collapsedCards = c.collapsedCards || config.collapsedCards; });
    return;
  }
  if (d.refresh) return capy.refresh(d.refresh);
  if (d.pickicon) {
    icons = await capy.pickIcon(d.pickicon);
    const g = document.querySelector('#view-settings .icon-row .glyph');
    if (g && editing?.inst) g.outerHTML = glyphHtml(editing.inst);
    renderLead();
    return;
  }
  if (d.reseticon) {
    icons = await capy.resetIcon(d.reseticon);
    const g = document.querySelector('#view-settings .icon-row .glyph');
    if (g && editing?.inst) g.outerHTML = glyphHtml(editing.inst);
    renderLead();
    return;
  }
  if (d.back !== undefined) {
    clearConfirm();
    if (view === 'edit' && editing?.fromMain) view = 'main';
    else view = ['dashboard','forecast'].includes(view) ? 'settings' : view === 'edit' && !editing?.isNew ? 'settings' : view === 'edit' ? 'pick' : view === 'pick' ? 'settings' : 'main';
    return render();
  }
  if (d.forecast !== undefined) { clearConfirm(); view = 'forecast'; forecastData = null; render(); return loadForecast(); }
  if (d.fcRefresh !== undefined) { forecastData = null; render(); return loadForecast(); }
  if (d.add !== undefined) { clearConfirm(); view = 'pick'; return render(); }
  if (d.pick) {
    clearConfirm();
    const t = typeOf(d.pick);
    const settings = {};
    for (const f of t.fields) if (f.default !== undefined && f.type !== 'secret') settings[f.key] = f.default;
    editing = { isNew: true, fromMain: false, inst: { id: `${d.pick}-${Date.now().toString(36)}`, type: d.pick, enabled: true, settings, secretsSet: {} } };
    view = 'edit'; return render();
  }
  if (d.edit || d.quickedit) {
    clearConfirm();
    const id = d.edit || d.quickedit;
    const found = config.providers.find(p => p.id === id);
    if (!found) return;
    editing = { isNew: false, fromMain: !!d.quickedit, inst: JSON.parse(JSON.stringify(found)) };
    view = 'edit'; return render();
  }
  if (d.toggle) {
    const inst = config.providers.find(p => p.id === d.toggle);
    config = await capy.saveProvider({ ...inst, enabled: b.checked }, null); return render();
  }
  if (d.move) { config = await capy.moveProvider(d.move, Number(d.dir)); return render(); }
  if (d.remove) {
    if (confirmRemoveId !== d.remove) {
      confirmRemoveId = d.remove;
      b.textContent = 'กดอีกครั้งเพื่อยืนยันลบ';
      b.className = 'big-btn confirm';
      clearTimeout(confirmTimer);
      confirmTimer = setTimeout(() => {
        if (confirmRemoveId === d.remove) {
          confirmRemoveId = null;
          b.textContent = 'ลบออก';
          b.className = 'big-btn ghost danger';
        }
      }, 4000);
      return;
    }
    clearConfirm();
    config = await capy.removeProvider(d.remove);
    view = editing?.fromMain ? 'main' : 'settings';
    return render();
  }
  if (d.quit !== undefined) return capy.quit();
  if (d.save !== undefined) {
    clearConfirm();
    const { inst } = editing;
    const editFields = fieldsForEdit(inst);
    const settings = { ...inst.settings }, secrets = {};
    let missing = [];
    for (const f of editFields) {
      const el = document.querySelector(`[data-f="${f.key}"]`);
      const v = el ? el.value.trim() : '';
      if (f.type === 'secret') { if (v) secrets[f.key] = v; else if (f.required && !inst.secretsSet?.[f.key]) missing.push(f.label); }
      else { settings[f.key] = f.type === 'number' && v !== '' ? Number(v) : v; if (f.required && !v) missing.push(f.label); }
    }
    if (missing.length) { alertBox('ยังไม่ได้กรอก: ' + missing.join(', ')); return; }
    if (settings.billingDate && !Billing.resolveNextBillingDate(settings.billingDate)) {
      const field = $('[data-f="billingDate"]');
      field.focus();
      field.setCustomValidity(I18N.translate('กรอกวันที่ที่มีจริงในรูป YYYY-MM-DD หรือเลข 1–31', config.langResolved));
      field.reportValidity();
      field.oninput = () => field.setCustomValidity('');
      return;
    }
    config = await capy.saveProvider({ ...inst, settings }, secrets);
    view = 'main'; return render();
  }
  if (b.id === 'pref-auto') { config = await capy.savePrefs({ autoStart: b.checked }); return; }
  if (b.id === 'pref-pin') { config = await capy.savePrefs({ pinned: b.checked }); return render(); }
  if (b.id === 'pref-cli' || b.id === 'pref-agy' || d.enableAgy) {
    config = await capy.savePrefs(b.id === 'pref-cli' ? { allowCli: b.checked } : { allowGeminiUsage: !!d.enableAgy || b.checked });
    render();
    for (const p of config.providers) if (p.enabled && p.type === 'gemini') capy.refresh(p.id);
    return;
  }
  if (b.id === 'pref-runout') { config = await capy.savePrefs({ notifyRunout: b.checked }); return; }
  if (b.id === 'pref-pet') { config = await capy.savePrefs({ showPet: b.checked }); syncPetControls(); return; }
  if (b.id === 'pref-bar') { config = await capy.savePrefs({ showBar: b.checked }); return; }
  if (b.id === 'pref-testnotify') { capy.testNotify?.(); return; }
  if (b.id === 'pref-detect') {
    const res = await capy.detectProviders();
    if (res?.config) config = res.config;
    render();
    if (res?.added?.length) alertBox('พบและเพิ่มแล้ว: ' + res.added.join(', '), true);
    else alertBox('ไม่พบบริการ CLI ใหม่เพิ่มเติม (หรือมีอยู่แล้วครบ)', true);
    return;
  }
  if (b.id === 'pref-resetbar') { config = await capy.savePrefs({ resetBar: true }); return; }
  if (b.id === 'pref-log') return capy.openLog();
});
document.addEventListener('change', async e => {
  if (e.target.id === 'pref-pet-size') {
    config = await capy.savePrefs({ petSize: Number(e.target.value) });
    syncPetControls();
    return;
  }
  if (view === 'dashboard') return Dashboard.change(e.target);
  if (e.target.id === 'pref-lang') { config = await capy.savePrefs({ lang: e.target.value }); window.I18N_DOM.setLang(config.langResolved); return; }
  if (e.target.id === 'pref-refresh-fast') config = await capy.savePrefs({ refreshFastMinutes: Number(e.target.value) });
  if (e.target.id === 'pref-refresh-slow') config = await capy.savePrefs({ refreshSlowMinutes: Number(e.target.value) });
  if (e.target.id === 'pref-notify') {
    config = await capy.savePrefs({ notifyRemain: e.target.value });
    e.target.value = (config.notifyRemain || []).join(', ');
  }
  if (e.target.id === 'pref-billdays') {
    if (!Billing.validDays(e.target.value)) {
      e.target.value = (config.notifyBillingDays || []).join(', ');
      e.target.setCustomValidity(I18N.translate('ใช้จำนวนเต็ม 0–60 คั่นด้วยจุลภาค', config.langResolved));
      e.target.reportValidity();
      e.target.oninput = () => e.target.setCustomValidity('');
      return;
    }
    config = await capy.savePrefs({ notifyBillingDays: e.target.value });
    e.target.value = (config.notifyBillingDays || []).join(', ');
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.querySelector('#quick-chat[open]')) {
    clearConfirm();
    if (view !== 'main') { view = 'main'; render(); }
    else capy.hide();
  }
});

function alertBox(msg, ok = false) {
  const el = document.createElement('div');
  el.className = ok ? 'note' : 'err';
  el.style.margin = '6px 0';
  if (ok) el.style.color = 'var(--ok)';
  el.textContent = (ok ? '✓ ' : '⚠ ') + msg;
  $('#view-settings').prepend(el);
  setTimeout(() => el.remove(), 4000);
}

// ---------- boot ----------
(async () => {
  const init = await capy.init();
  catalog = init.catalog; config = init.config; state = init.state || {}; icons = init.icons || {}; version = init.version || '';
  window.I18N_DOM.setLang(config.langResolved);
  render();
  QuickChat.init();
  capy.onState(s => { state = s; if (view === 'main') render(); else { bubble(); renderLead(); } });
  capy.onIcons(m => {
    icons = m;
    if (view === 'edit') {
      const g = document.querySelector('#view-settings .icon-row .glyph');
      if (g && editing?.inst) g.outerHTML = glyphHtml(editing.inst);
      renderLead();
    } else render();
  });
  capy.onConfig(c => { config = c; syncPetControls(); QuickChat.localize(); window.I18N_DOM.setLang(config.langResolved); if (view === 'main') render(); });
  setInterval(() => { if (view === 'main') renderMain(); $('#foot-left').textContent = ago(Math.max(0, ...Object.values(state).map(s => s.updatedAt || 0))) || '–'; }, 30000);
})();
