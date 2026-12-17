// Applies I18N.translate() to everything on screen (text nodes + title/placeholder), and keeps doing so as the
// renderer re-renders. The code keeps producing Thai source strings; this layer is the only thing that localizes them.
(function () {
  let lang = 'th';
  const rec = new WeakMap();          // text node -> { src, out }
  const arec = new WeakMap();         // element -> { attr: { src, out } }
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1 };
  let busy = false, queued = false, obs = null;

  function doText(node) {
    const cur = node.nodeValue; let r = rec.get(node);
    if (!r || cur !== r.out) r = { src: cur, out: cur };       // new node or changed by the app: its value is the new source
    const out = window.I18N.translate(r.src, lang);
    if (out !== cur) node.nodeValue = out;
    rec.set(node, { src: r.src, out });
  }
  function doAttrs(el) {
    let m = arec.get(el); if (!m) { m = {}; arec.set(el, m); }
    for (const a of ATTRS) {
      const cur = el.getAttribute(a); if (cur === null) continue;
      let r = m[a]; if (!r || cur !== r.out) r = { src: cur, out: cur };
      const out = window.I18N.translate(r.src, lang);
      if (out !== cur) el.setAttribute(a, out);
      m[a] = { src: r.src, out };
    }
  }
  function walk(root) {
    if (root.nodeType === 3) { if (root.parentNode && !SKIP[root.parentNode.tagName]) doText(root); return; }
    if (root.nodeType !== 1 || SKIP[root.tagName]) return;
    doAttrs(root);
    for (let c = root.firstChild; c; c = c.nextSibling) walk(c);
  }
  function run() {
    queued = false; busy = true;
    try { walk(document.documentElement); document.documentElement.lang = lang; } finally { busy = false; if (obs) obs.takeRecords(); }
  }
  function schedule() { if (!queued && !busy) { queued = true; requestAnimationFrame(run); } }
  function start() {
    obs = new MutationObserver(schedule);
    obs.observe(document.documentElement, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ATTRS });
    run();
  }
  window.I18N_DOM = { setLang(l) { l = l === 'en' || l === 'zh' ? l : 'th'; if (l !== lang) { lang = l; run(); } } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
