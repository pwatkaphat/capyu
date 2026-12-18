// Local quota questions only. No conversation is persisted or sent to a provider.
const QuickChat = (() => {
  const lang = () => config.langResolved || 'en';
  const t = (th,en,zh) => ({th,en,zh})[lang()] || en;
  const title = () => t('ถาม Capy','Ask Capy','问问 Capy');
  const help = () => t('ถามชื่อบริการ เช่น “Claude เหลือเท่าไร” หรือเลือกหัวข้อด้านล่าง',
    'Try “How much Claude is left?” or choose a topic below.',
    '试试“Claude 还剩多少？”或选择下方主题。');
  const label = m => I18N.translate(m.label || '', lang());
  function answer(q) {
    const enabled = config.providers.filter(p => p.enabled);
    if (!enabled.length) return t('เพิ่มบริการในหน้าตั้งค่าก่อนนะ','Add a service in Settings first.','请先在设置中添加服务。');
    const query = q.toLowerCase();
    const matches = enabled.filter(p => [titleOf(p),p.type,typeOf(p.type).name].some(
      name => name && query.includes(name.toLowerCase())));
    const reset = /รีเซ็?ต|รีเซท|reset|重置/.test(query);
    const errors = /ปัญหา|ผิดพลาด|ไม่ได้|error|fail|错误|失败/.test(query);
    if (!matches.length && !reset && !errors && !/เหลือ|ใช้ไป|โควตา|สรุป|quota|usage|left|remain|剩余|用量|额度/.test(query)) return help();
    const selected = matches.length ? matches : enabled;
    if (errors) {
      const failed = selected.filter(p => state[p.id]?.error).map(titleOf);
      return failed.length ? t('ตรวจสอบการเชื่อมต่อ ', 'Check connection for ', '请检查连接 ') + failed.join(', ')
        : t('ยังไม่พบข้อผิดพลาด','No errors reported.','暂未报告错误。');
    }
    const rows = [];
    for (const p of selected) {
      const st = state[p.id];
      const name = titleOf(p);
      if (st?.error) {
        rows.push(name + t(' · อัปเดตไม่ได้',' · Update failed',' · 更新失败'));
        continue;
      }
      const lines = [];
      for (const m of st?.data?.meters || []) {
        if (reset) {
          const when = Date.parse(m.resetsAt);
          if (!m.nextDropAt && when > Date.now()) lines.push(label(m) + ' · ' + RO.when(lang(),when,Date.now()));
        } else if (Number.isFinite(m.pct)) {
          lines.push(label(m) + t(' · เหลือ ',' · Left ',' · 剩余 ') + Math.max(0,100-m.pct).toFixed(1).replace(/\.0$/,'') + '%');
        }
      }
      if (lines.length) rows.push(name + '\n' + lines.join('\n'));
      else if (matches.length) rows.push(name + t(' · ไม่มีข้อมูลนี้',' · No data available',' · 暂无数据'));
    }
    return rows.join('\n\n') || t('ยังไม่มีข้อมูลนี้','No data available yet.','暂无数据。');
  }

  let dialog, log, field, read, last = '', speaking = null;
  function stop() {
    if (speaking) window.speechSynthesis?.cancel();
    speaking = null;
    read.textContent = t('อ่านให้ฟัง','Read aloud','朗读');
  }
  function message(text, mine = false) {
    const line = document.createElement('p');
    line.className = mine ? 'ask-user' : 'ask-response';
    line.textContent = text;
    log.append(line);
    while (log.children.length > 20) log.firstChild.remove();
    log.scrollTop = line.offsetTop;
  }
  function speak() {
    if (speaking) return stop();
    const engine = window.speechSynthesis;
    const voice = engine?.getVoices().find(v => v.localService && v.lang.toLowerCase().split(/[-_]/)[0] === lang());
    if (!voice) return message(t('ไม่พบเสียงภาษานี้ในเครื่อง ลองเพิ่มเสียงใน Windows',
      'No local voice for this language. Add a voice in Windows.', '未找到本地语音，请在 Windows 中添加。'));
    const utterance = new SpeechSynthesisUtterance(last);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.onend = utterance.onerror = e => {
      if (speaking !== utterance) return;
      speaking = null;
      stop();
      if (e.type === 'error') message(t('อ่านออกเสียงไม่ได้','Could not play audio.','无法朗读。'));
    };
    speaking = utterance;
    read.textContent = t('หยุด','Stop','停止');
    engine.speak(utterance);
  }
  function ask(text) {
    if (!text) return;
    stop();
    message(text,true);
    last = answer(text);
    message(last);
    field.value = '';
    field.focus();
  }
  function closeChat() {
    stop();
    log.replaceChildren();
    field.value = '';
    last = '';
    dialog.close();
  }
  function localize() {
    $('#ask-capy').textContent = title() + ' ↗';
    if (dialog.open && dialog.lang !== lang()) closeChat();
  }
  function open() {
    if (dialog.open) return field.focus();
    dialog.lang = lang();
    $('#ask-title').textContent = title();
    $('#ask-close').ariaLabel = t('ปิด','Close','关闭');
    $('#ask-send').ariaLabel = t('ส่ง','Send','发送');
    $('#ask-note').textContent = t('ตอบจากข้อมูลในเครื่อง · พิมพ์ด้วยเสียง Win + H',
      'Local quota data · Dictate with Win + H','本地额度数据 · Win + H 语音输入');
    field.placeholder = t('ถามเรื่องโควตา…','Ask about quotas…','询问额度…');
    field.value = '';
    const topics = [t('เหลือเท่าไร','Quota left','剩余额度'),t('รีเซ็ตเมื่อไร','Reset times','重置时间'),t('มีปัญหาไหม','Errors','错误')];
    dialog.querySelectorAll('[data-topic]').forEach((b,i) => b.textContent = topics[i]);
    log.replaceChildren();
    last = help();
    stop();
    dialog.showModal();
    message(last);
    field.focus();
    window.speechSynthesis?.getVoices();
  }
  function init() {
    dialog = document.createElement('dialog');
    dialog.id = 'quick-chat';
    dialog.setAttribute('aria-labelledby','ask-title');
    dialog.innerHTML = `<header><strong id="ask-title"></strong><button id="ask-close">✕</button></header>
      <small id="ask-note"></small><section role="log" aria-live="polite"></section>
      <div><button data-topic></button><button data-topic></button><button data-topic></button></div>
      <form><input maxlength="180" autocomplete="off" autofocus><button id="ask-send">↑</button></form>
      <footer><button id="ask-read"></button><button id="ask-web">ChatGPT / Voice ↗</button></footer>`;
    document.body.append(dialog);
    field = dialog.querySelector('input');
    log = dialog.querySelector('section');
    read = $('#ask-read');
    localize();
    $('#ask-capy').onclick = open;
    capy.onAsk?.(open);
    $('#ask-close').onclick = closeChat;
    dialog.oncancel = e => { e.preventDefault(); closeChat(); };
    document.addEventListener('visibilitychange', () => { if (document.hidden && dialog.open) closeChat(); });
    read.onclick = speak;
    $('#ask-web').onclick = () => { stop(); capy.openUrl('https://chatgpt.com/'); };
    dialog.querySelector('form').onsubmit = e => { e.preventDefault(); ask(field.value.trim()); };
    dialog.querySelectorAll('[data-topic]').forEach(b => b.onclick = () => ask(b.textContent));
  }
  return { init, localize };
})();
