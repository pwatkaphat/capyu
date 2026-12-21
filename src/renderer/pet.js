// Capy — the CapyU mascot as a small desktop pet: floats above windows, mirrors how much of
// your quota is used, talks in a speech bubble, click = open CapyU, drag = move, right-click = menu, double-click = pat.
(function () {
  const $ = s => document.querySelector(s);
  const S = {
    th: {
      hello: 'สวัสดี! ฉัน Capy คอยดูโควตาให้นะ', high: 'ใกล้เต็มแล้ว!! {p}% — {who}', mid: 'เริ่มเยอะแล้วนะ {p}% — {who}', ok: 'สบาย ๆ สูงสุดแค่ {p}% — {who}', err: '{who} ดึงข้อมูลไม่ได้ เปิดดูวิธีแก้ได้เลย', loading: 'กำลังไปดูตัวเลขให้…', none: 'ยังไม่มีบริการให้ดูเลย คลิกที่ฉันแล้วกด ⚙ เพิ่มได้นะ',
      pat: ['อุ๊ย ขอบคุณนะ 💕', 'ชอบจัง~', 'แช่ออนเซ็นกันไหม ♨️'], idle: ['จิบน้ำหน่อยนะ 💧', 'ยืดเส้นยืดสายหน่อยไหม', 'ฉันอยู่ตรงนี้นะ 🍊', 'โควตาเหลือเฟือ สบายใจได้', 'ลากฉันไปวางตรงไหนก็ได้นะ'],
    },
    en: {
      hello: "Hi! I'm Capy — I'll keep an eye on your quotas", high: 'Almost full!! {p}% — {who}', mid: 'Getting high: {p}% — {who}', ok: 'All good, peak only {p}% — {who}', err: "Couldn't read {who} — open me to see the fix", loading: 'Checking the numbers…', none: 'Nothing to watch yet — click me, then ⚙ to add services',
      pat: ['Aww thank you 💕', 'Love it~', 'Hot spring time? ♨️'], idle: ['Sip some water 💧', 'Time for a stretch?', "I'm right here 🍊", 'Plenty of quota left — relax', 'Drag me anywhere you like'],
    },
    zh: {
      hello: '你好！我是 Capy，帮你盯着额度', high: '快满了！！{p}% — {who}', mid: '用量上升：{p}% — {who}', ok: '很宽裕，最高仅 {p}% — {who}', err: '{who} 获取失败，点我查看解决办法', loading: '正在查看数据…', none: '还没有可监控的服务，点我再点 ⚙ 添加',
      pat: ['哎呀，谢谢 💕', '好喜欢~', '一起泡温泉吗 ♨️'], idle: ['喝口水吧 💧', '起来活动一下？', '我就在这儿 🍊', '额度还很充足，放心', '可以把我拖到任意位置'],
    },
  };
  let catalog = [], config = { providers: [] }, state = {}, fc = null;
  let lang = 'th', mood = 'chill', lastRank = 0, bubbleTimer = null;
  const L = () => (S[lang] ? lang : 'th');
  const fmt = (s, p) => String(s).replace(/\{(\w+)\}/g, (_, k) => (p && p[k] != null ? p[k] : ''));
  const typeOf = t => catalog.find(c => c.type === t) || { name: t };
  const titleOf = inst => (inst.settings && inst.settings.label || '').trim() || (inst.type === 'custom' && inst.settings && inst.settings.title) || typeOf(inst.type).name;
  const pick = a => a[Math.floor(Math.random() * a.length)];

  function summary() {
    let max = -1, who = '', errWho = '', anyData = false, loading = false;
    for (const inst of config.providers || []) {
      if (!inst.enabled) continue;
      const st = state[inst.id] || {};
      if (st.loading) loading = true;
      if (st.error && !st.data) errWho = errWho || titleOf(inst);
      for (const m of (st.data && st.data.meters) || []) { anyData = true; if (m.pct != null && m.pct > max) { max = m.pct; who = titleOf(inst); } }
    }
    return { max, who, errWho, anyData, loading, enabled: (config.providers || []).some(p => p.enabled) };
  }
  function worstRunout() {
    if (!window.RO) return null;
    const items = (config.providers || []).filter(p => p.enabled).map(inst => ({ who: titleOf(inst), meters: ((state[inst.id] || {}).data || {}).meters || [] }));
    return window.RO.worst(L(), items);
  }
  function statusLine(s) {
    const t = S[L()];
    if (!s.enabled) return t.none;
    if (s.max < 0) return s.errWho ? fmt(t.err, { who: s.errWho }) : t.loading;
    const pick = Insights.suggest(config, state);
    if (pick) return titleOf(pick.low.p) + ' ' + pick.low.left + '% → ' + titleOf(pick.best.p) + ' ' + pick.best.left + '% ' + ({ th:'คงเหลือ', en:'left', zh:'剩余' })[L()];
    const w = worstRunout();                                   // will it run out before it resets? that beats a plain % line
    if (w) { const lb = window.I18N ? window.I18N.translate(w.label, L()) : w.label; return `${w.who} · ${lb}: ${w.brief}${w.reset ? ' · ' + w.reset : ''}`; }
    const p = Math.round(s.max);
    return fmt(s.max >= 90 ? t.high : s.max >= 60 ? t.mid : t.ok, { p, who: s.who });
  }
  function say(text, ms = 6500) {
    if (!text || Insights.quiet(config)) return;
    $('#bubble-text').textContent = text; $('#bubble').classList.remove('hidden');
    clearTimeout(bubbleTimer); bubbleTimer = setTimeout(() => $('#bubble').classList.add('hidden'), ms);
  }
  let actionTimer;
  function react(name, ms) {
    clearTimeout(actionTimer);
    el.dataset.action = name;
    actionTimer = setTimeout(() => { delete el.dataset.action; }, ms);
  }
  function update(initial) {
    const days = config.activeDays || 0;
    const unlocked = days >= 7 ? 'crown' : days >= 3 ? 'scarf' : 'classic';
    const outfit = config.outfit || 'auto';
    $('#capy').dataset.outfit = outfit === 'auto' || (outfit === 'crown' && days < 7) || (outfit === 'scarf' && days < 3) ? unlocked : outfit;
    if (Insights.quiet(config)) $('#bubble').classList.add('hidden');
    const s = summary();
    const m = s.max >= 90 ? 'panic' : s.max >= 60 ? 'worried' : (s.loading && !s.anyData) ? 'busy' : 'chill';
    mood = m;
    el.dataset.mood = mood;
    if (mood !== 'chill' && el.dataset.action === 'sleep') delete el.dataset.action;
    document.documentElement.style.setProperty('--size', ([80,112,144].includes(config.petSize) ? config.petSize : 112) + 'px');
    const rank = s.max >= 90 ? 2 : s.max >= 60 ? 1 : 0;
    if (!initial && rank > lastRank) say(statusLine(s), 9000);         // things just got worse: tell the user
    lastRank = rank;
    $('#capy').setAttribute('title', statusLine(s));
  }
  function fx(sym) {
    const e = document.createElement('div'); e.className = 'fx'; e.textContent = sym;
    e.style.setProperty('--x', (Math.random() * 60 - 30) + 'px'); e.style.marginLeft = (Math.random() * 50 - 25) + 'px';
    $('#fx').appendChild(e); setTimeout(() => e.remove(), 1400);
  }
  function hop() { const el = $('#capy'); el.classList.remove('hop'); void el.getBoundingClientRect(); el.classList.add('hop'); }
  async function refreshForecast() { try { fc = await capy.forecast(); } catch { fc = null; } }

  // ---- input: click / double-click / drag / right-click ----
  const el = $('#capy');
  el.addEventListener('pointerenter', () => {
    if (!dragging && !down && mood === 'chill' && el.dataset.action !== 'pat') react('wave', 1280);
  });
  el.addEventListener('lostpointercapture', () => {
    capy.petCapture?.(false);
    if (dragging) capy.petDrop();
    down = null; dragging = false; el.classList.remove('drag');
  });
  let down = null, dragging = false, lastClick = 0;
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    down = { x: e.screenX, y: e.screenY }; dragging = false; el.setPointerCapture(e.pointerId); capy.petCapture?.(true);
  });
  el.addEventListener('pointermove', e => {
    if (!down) return;
    const dx = e.screenX - down.x, dy = e.screenY - down.y;
    if (!dragging && Math.hypot(dx, dy) < 4) return;
    if (dx) el.dataset.direction = dx < 0 ? 'left' : 'right';
    lastClick = 0;
    dragging = true; el.classList.add('drag');
    capy.petMove(dx, dy); down = { x: e.screenX, y: e.screenY };
  });
  el.addEventListener('pointerup', e => {
    if (!down) return;
    const wasDrag = dragging; down = null; dragging = false; el.classList.remove('drag');
    capy.petCapture?.(false);
    try { el.releasePointerCapture(e.pointerId); } catch {}
    if (wasDrag) { capy.petDrop(); react('jump', 910); hop(); return; }
    clickPet();
  });
  function clickPet() {
    const now = Date.now();
    if (now - lastClick < 380) { lastClick = 0; react('pat', 1820); hop(); for (let i = 0; i < 3; i++) setTimeout(() => fx(pick(['💕', '✨', '🍊'])), i * 140); say(pick(S[L()].pat), 3500); return; }
    lastClick = now; hop();
    setTimeout(() => { if (lastClick === now) { lastClick = 0; say(statusLine(summary()), 5000); capy.petClick(); } }, 390);
  }
  capy.onPetInput?.(action => {
    if (action === 'click') return clickPet();
    if (action === 'wave') {
      if (mood === 'chill' && !el.dataset.action) react('wave', 1280);
      return;
    }
    lastClick = 0;
    dragging = action === 'left' || action === 'right';
    el.classList.toggle('drag', dragging);
    if (dragging) el.dataset.direction = action;
    if (action === 'jump') { react('jump', 910); hop(); }
  });
  document.addEventListener('contextmenu', e => { e.preventDefault(); capy.petMenu(); });

  // ---- talk now and then ----
  function chatter() {
    const s = summary();
    const fcLine = window.FU && fc ? window.FU.petLine(L(), fc, titleOf) : null;
    const r = Math.random();
    say(r < 0.35 && fcLine ? fcLine : r < 0.6 ? statusLine(s) : pick(S[L()].idle), 7000);
  }
  setInterval(() => { if (!document.hidden) chatter(); }, 17 * 60 * 1000);
  setInterval(refreshForecast, 30 * 60 * 1000);
  setInterval(() => {
    if (!document.hidden && !down && !el.dataset.action && mood === 'chill' && !el.matches(':hover')) react('sleep', 7600);
  }, 60000);

  capy.init().then(init => {
    catalog = init.catalog; config = init.config; state = init.state || {}; lang = config.langResolved || 'th';
    update(true); if (mood === 'chill') react('wave', 1500);
    say(S[L()].hello, 6000); refreshForecast();
    capy.onState(s => { state = s; update(false); });
    capy.onConfig(c => { config = c; lang = c.langResolved || 'th'; update(true); });
  });
})();
