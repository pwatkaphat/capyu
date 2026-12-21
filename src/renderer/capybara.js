// CapyU capybara — Caramel Capybara Duck Float sprite sheet animated at 3× on 160 × 144 logical coords.
(() => {
  const pet = document.querySelector('#capy');
  const ctx = pet.getContext('2d');
  ctx.scale(3, 3);
  ctx.lineJoin = ctx.lineCap = 'round';

  const CELL_W = 256, CELL_H = 288;
  const DRAW_W = 104, DRAW_H = 117;
  const DRAW_X = 28, DRAW_Y = 21, BASE_Y = DRAW_Y + DRAW_H;
  const ink = '#412820';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const paths = new Map();

  // [col, row, durationMs, yOff, shadowScale] matching CapyU-Splash.gif sequences.
  const SEQS = {
    chill: [[0,0,3200,0,1], [3,0,650,0,1], [0,0,2800,0,1], [0,3,2200,0,1.02], [3,0,450,0,1]],
    wave:  [[2,0,170,0,1], [1,0,150,0,1], [2,0,170,0,1], [1,0,150,0,1], [2,0,170,0,1], [1,0,150,0,1], [0,0,320,0,1]],
    run:   [[1,1,90,-2,0.94], [0,1,110,-4,0.88], [3,1,90,-1,0.96], [2,1,110,-5,0.86]],
    busy:  [[1,1,130,-1.5,0.95], [0,1,150,-3.5,0.90], [3,1,130,-1,0.97], [2,1,150,-4,0.89]],
    pat:   [[0,2,140,1,1.04], [1,2,60,-8,0.84], [2,2,60,-11,0.78], [2,2,60,-15,0.72], [2,2,90,-17,0.68],
            [2,2,60,-15,0.72], [2,2,60,-11,0.78], [1,2,60,-8,0.84], [3,2,130,1,1.04], [0,0,180,0,1]],
    jump:  [[0,2,140,1,1.04], [1,2,60,-8,0.84], [2,2,60,-11,0.78], [2,2,60,-15,0.72], [2,2,90,-17,0.68],
            [2,2,60,-15,0.72], [2,2,60,-11,0.78], [1,2,60,-8,0.84], [3,2,130,1,1.04], [0,0,180,0,1]],
    worried: [[1,3,2200,0,1.02], [0,3,550,0,1.02], [1,3,1800,0,1.02]],
    panic: [[3,0,180,0,1], [3,0,160,-2,0.96], [2,2,180,-7,0.86], [3,0,160,-1,0.98]],
    sleep: [[2,3,420,0,1.02], [3,3,1600,0,1.04], [2,3,520,0,1.02], [3,3,1800,0,1.04],
            [2,3,520,0,1.02], [3,3,1600,0,1.04], [2,3,320,0,1.02], [1,3,240,0,1.02], [0,3,500,0,1.02]],
  };
  const STILL = {
    chill: [0,0], wave: [2,0], run: [0,1], busy: [0,1],
    pat: [2,2], jump: [2,2], worried: [1,3], panic: [3,0], sleep: [3,3],
  };

  // Per-cell logical head-top [hx, hy] and neck [nx, ny] anchors relative to DRAW_X/DRAW_Y.
  const ANCHORS = {
    '0,0': [78, 33, 77, 74], '1,0': [78, 33, 77, 74], '2,0': [78, 33, 77, 74], '3,0': [78, 33, 77, 74],
    '0,1': [81, 34, 79, 73], '1,1': [79, 31, 78, 70], '2,1': [80, 32, 78, 70], '3,1': [79, 32, 78, 72],
    '0,2': [80, 33, 78, 75], '1,2': [78, 28, 77, 68], '2,2': [78, 34, 77, 74], '3,2': [78, 34, 77, 74],
    '0,3': [76, 33, 76, 75], '1,3': [76, 33, 76, 75], '2,3': [77, 34, 77, 76], '3,3': [80, 41, 78, 82],
  };

  let sheet = document.querySelector('#capy-sheet');
  if (!sheet) {
    sheet = new Image();
    sheet.src = 'capybara-sheet.png';
  }

  function paint(shape, fill, stroke = ink, width = 2.6) {
    if (fill) { ctx.fillStyle = fill; ctx.fill(shape); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(shape); }
  }
  function path(d, ...style) {
    if (!paths.has(d)) paths.set(d, new Path2D(d));
    paint(paths.get(d), ...style);
  }
  function line(d, color = ink, size = 2.4) { path(d, null, color, size); }
  function oval(x, y, rx, ry, fill, stroke = null, width = 0) {
    const p = new Path2D();
    p.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    paint(p, fill, stroke, width);
  }

  function frameAt(action, elapsed, isReduced) {
    if (isReduced) {
      const [col, row] = STILL[action] || STILL.chill;
      return [col, row, 0, 1];
    }
    const seq = SEQS[action] || SEQS.chill;
    const total = seq.reduce((s, f) => s + f[2], 0);
    let t = ((elapsed % total) + total) % total;
    for (const f of seq) {
      if (t < f[2]) return [f[0], f[1], f[3], f[4]];
      t -= f[2];
    }
    const last = seq[0];
    return [last[0], last[1], last[3], last[4]];
  }

  function drawScarf(nx, ny) {
    ctx.save();
    ctx.translate(nx, ny);
    path('M-15 -1 Q-23 5 -26 14 L-19 16 Q-16 8 -9 3Z', '#0d8887', ink, 2.2);
    line('M-23 11 L-17 13', '#84ebce', 1.8);
    path('M-16 -5 Q-2 5 18 2 L16 8 Q-3 11 -18 1Z', '#10aaa0', ink, 2.4);
    line('M-14 -1 Q0 7 14 5', '#80e6c7', 1.8);
    oval(-13, 1, 4.2, 4.2, '#0a908e', ink, 2);
    ctx.restore();
  }

  function drawCrown(hx, hy) {
    ctx.save();
    ctx.translate(hx, hy);
    path('M-11 2 L-14 -10 L-6 -5 L0 -14 L6 -5 L14 -10 L11 2 Q0 -1 -11 2Z', '#ffbd27', ink, 2.2);
    line('M-10 -2 Q0 -4 10 -2', '#fff19a', 1.8);
    oval(0, -5, 2.2, 2.6, '#de4c35', ink, 1.1);
    ctx.restore();
  }

  function drawSweat(x, y, bob) {
    ctx.save();
    ctx.translate(x, y + bob);
    path('M0 -9 Q-8 1 0 4 Q8 4 0 -9Z', '#65d9f7', ink, 2.1);
    line('M-1.5 -1 L-1.5 1', '#ffffff', 1.6);
    ctx.restore();
  }

  function drawAlert(x, y) {
    ctx.save();
    ctx.translate(x, y);
    oval(0, 0, 7, 7, '#ffbd38', ink, 2.1);
    line('M0 -3.5 L0 0.5', ink, 2.2);
    oval(0, 3.2, 1.1, 1.1, ink);
    ctx.restore();
  }

  function drawSleepZ(bob) {
    ctx.save();
    ctx.translate(0, bob);
    const z = 'M33 43 h9 l-9 8 h9 M18 24 h12 l-12 11 h12';
    line(z, '#fff3cf', 5.2);
    line(z, ink, 2.5);
    ctx.restore();
  }

  let currentAction = '';
  let actionStart = performance.now();

  function activeAction() {
    const drag = pet.classList.contains('drag');
    return drag ? 'run' : pet.dataset.action || pet.dataset.mood || 'chill';
  }

  function draw(now) {
    const drag = pet.classList.contains('drag');
    const action = activeAction();
    if (action !== currentAction) {
      currentAction = action;
      actionStart = now;
    }
    const isReduced = reduced.matches;
    const [col, row, yOff, shadowScale] = frameAt(action, now - actionStart, isReduced);
    const outfit = pet.dataset.outfit || 'classic';
    const [hx, hy, nx, ny] = ANCHORS[`${col},${row}`] || ANCHORS['0,0'];
    const shiver = action === 'panic' && !isReduced ? Math.sin(now / 35) * 1.6 : 0;
    const breath = action === 'chill' && !isReduced ? 1 + Math.sin(now / 450) * 0.012 : 1;

    ctx.clearRect(0, 0, 160, 144);

    // Ground shadow anchored at baseY.
    oval(80 + shiver * 0.4, 136, 36 * shadowScale, 4.2 * shadowScale, '#30180e38');

    ctx.save();
    if (drag && pet.dataset.direction === 'left') {
      ctx.translate(160, 0);
      ctx.scale(-1, 1);
    }
    ctx.translate(shiver, yOff);
    if (breath !== 1) {
      ctx.translate(80, BASE_Y);
      ctx.scale(1, breath);
      ctx.translate(-80, -BASE_Y);
    }

    if (sheet.complete && sheet.naturalWidth) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        sheet,
        col * CELL_W, row * CELL_H, CELL_W, CELL_H,
        DRAW_X, DRAW_Y, DRAW_W, DRAW_H
      );
    }

    if (outfit === 'scarf' || outfit === 'crown') drawScarf(nx, ny);
    if (outfit === 'crown') drawCrown(hx, hy);
    ctx.restore();

    if (action === 'worried' || action === 'panic') {
      drawSweat(34, 38, isReduced ? 0 : Math.sin(now / 190) * 2);
    }
    if (action === 'panic') {
      drawAlert(126, 26 + (isReduced ? 0 : Math.sin(now / 95) * 1.2));
    }
    if (action === 'sleep') {
      drawSleepZ(isReduced ? 0 : Math.sin(now / 420) * 2.5);
    }
  }

  const refresh = () => draw(performance.now());
  if (sheet.complete && sheet.naturalWidth) refresh();
  sheet.addEventListener('load', refresh);
  window.addEventListener('load', refresh);
  setInterval(() => {
    if (!document.hidden && !reduced.matches) refresh();
  }, 40);
  new MutationObserver(refresh).observe(pet, { attributes: true });
})();
