// Injected into every CapyU page (WebView2 AddScriptToExecuteOnDocumentCreated). Recreates the `window.capy` API that
// the Electron preload exposed, so the renderer files (app.js / bar.js) run unchanged.
(function () {
  const pend = new Map(); let seq = 0;
  const L = { ask: [], state: [], icons: [], config: [], petInput: [] };
  const post = o => window.chrome.webview.postMessage(o);
  window.chrome.webview.addEventListener('message', e => {
    const m = e.data;
    if (m && m.id !== undefined) {
      const p = pend.get(m.id);
      if (p) { pend.delete(m.id); if (m.error) p.rej(new Error(m.error)); else p.res(m.value); }
    } else if (m && L[m.ch]) L[m.ch].forEach(f => f(m.data));
  });
  const inv = (ch, ...args) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); post({ k: 'invoke', id, ch, args }); });
  const snd = (ch, ...args) => post({ k: 'send', ch, args });
  const isBar = /bar\.html$/i.test(location.pathname);
  window.capy = {
    init: () => inv('init'),
    history: () => inv('history'),
    forecast: () => inv('forecast'),
    detectProviders: () => inv('detect-providers'),
    refresh: id => inv('refresh', id),
    saveProvider: (inst, secretPatch) => inv('save-provider', inst, secretPatch),
    removeProvider: id => inv('remove-provider', id),
    moveProvider: (id, dir) => inv('move-provider', id, dir),
    savePrefs: prefs => inv('save-prefs', prefs),
    onAsk: cb => L.ask.push(cb),
    onState: cb => L.state.push(cb),
    onIcons: cb => L.icons.push(cb),
    onConfig: cb => L.config.push(cb),
    pickIcon: id => inv('pick-icon', id),
    resetIcon: id => inv('reset-icon', id),
    barSize: w => snd('bar-size', isBar ? w - 4 : w),
    barClick: () => snd('bar-click'),
    petClick: () => snd('pet-click'),
    onPetInput: cb => L.petInput.push(cb),
    petMenu: () => snd('pet-menu'),
    petMove: (dx, dy) => snd('pet-move', dx, dy),
    petDrop: () => snd('pet-drop'),
    barMenu: () => snd('bar-menu'),
    openLog: () => snd('open-log'),
    testNotify: () => snd('test-notify'),
    hide: () => snd('hide'),
    quit: () => snd('quit'),
    openUrl: url => snd('open-url', url),
  };
  // -webkit-app-region replacement: press on a drag handle -> host starts a native window move
  document.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const t = e.target.closest && e.target.closest('.grip, header.top.drag');
    if (t && !e.target.closest('.no-drag, button, input, textarea, select, a')) post({ k: 'drag' });
  }, true);
  if (isBar) {
    const css = document.createElement('style');
    // the host window is exactly the strip (opaque, DWM-rounded): no transparency needed
    css.textContent = 'html,body{background:#202020!important}#bar{top:0!important;transform:none!important;height:100%!important;max-height:none!important;border-radius:0!important}';
    (document.head || document.documentElement).appendChild(css);
  }
})();
