// CapyU capybara. Art coordinates are 160 × 144, rendered at 3× for high-DPI screens.
(() => {
  const pet = document.querySelector('#capy');
  const ctx = pet.getContext('2d');
  ctx.scale(3, 3);
  ctx.translate(0,8);
  ctx.lineJoin = ctx.lineCap = 'round';
  const ink = '#412820', dark = '#281b19', honey = '#d89550', cream = '#ffda91';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const paths = new Map();
  function paint(shape, fill, stroke = ink, width = 3.6) {
    if (fill) { ctx.fillStyle = fill; ctx.fill(shape); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(shape); }
  }
  function path(d, ...style) {
    if (!paths.has(d)) paths.set(d, new Path2D(d));
    paint(paths.get(d), ...style);
  }
  function oval(x,y,rx,ry,fill,stroke = null,width,angle = 0) {
    const p = new Path2D();
    p.ellipse(x,y,rx,ry,angle,0,Math.PI*2);
    paint(p,fill,stroke,width);
  }
  function line(d, color = ink, size = 2.6) { path(d,null,color,size); }
  function shade(top, bottom, ...colors) {
    const gradient = ctx.createLinearGradient(0,top,0,bottom);
    colors.forEach((c,i) => gradient.addColorStop(i/(colors.length-1),c));
    return gradient;
  }
  function pivot(x,y,angle) {
    ctx.translate(x,y); ctx.rotate(angle); ctx.translate(-x,-y);
  }

  function fruit(crown) {
    if (crown) {
      path('M80 35 L74 15 L88 22 L96 8 L104 22 L118 14 L113 35 Q95 30 80 35Z','#ffbd27',ink,3);
      line('M81 29 Q96 26 111 29','#fff19a',3);
      oval(96,24,3.5,4,'#de4c35',ink,1.5);
      return;
    }
    oval(97,23,15,12,shade(11,35,'#ffcc3a','#ff8e0b','#e96914'),ink,3);
    line('M97 13 Q95 9 96 6',ink,3);
    path('M97 11 Q103 1 115 6 Q109 16 97 11Z','#79ab42',ink,2.3);
    line('M87 21 Q88 17 92 17','#ffe99a',3);
    oval(106,24,1.4,1.4,'#dc6212'); oval(102,27,1,1,'#dc6212');
  }
  function foot(x,y,angle,far) {
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(angle);
    path('M-9 -21 L-7 -4 Q-7 1 -2 1 L10 1 Q15 1 12 -5 Q11 -8 6 -9 L8 -22Z',
      far ? '#714331' : '#a26337',ink,3.2);
    path('M-5 -5 Q3 -9 9 -6 L11 -1 L-4 -1Z','#68402c',null);
    line('M3 0 L2 -3 M8 0 L7 -3',dark,1.7);
    ctx.restore();
  }
  function scarf() {
    path('M80 76 Q64 82 52 98 L63 106 Q72 93 88 88Z','#0d8887',ink,3);
    line('M58 94 L67 100','#84ebce',3);
    path('M73 57 Q83 84 118 86 L114 98 Q79 96 68 68Z','#10aaa0',ink,3.3);
    line('M74 69 Q88 88 110 90','#80e6c7',3);
    oval(78,84,7,7,'#0a908e',ink,2.6);
  }
  function face(action,phase,blink,outfit) {
    const alarm = action === 'panic', worry = action === 'worried';
    const smile = action === 'wave' || action === 'pat';
    // The forehead slopes down into a deep, blunt muzzle. The small ear sits behind the eye.
    oval(112,37,6,8,'#814729',ink,3,.44);
    path('M65 67 Q66 47 80 38 Q92 29 113 35 Q124 38 134 50 L148 61 Q155 67 153 80 Q152 94 139 96 L112 96 Q87 94 78 79',
      shade(32,94,'#efb75f','#d28a46','#b16a38'));
    path('M77 47 Q90 32 111 37 Q123 40 129 49 Q113 41 102 44 Q92 43 77 52Z','#f4be70',null);
    path('M83 71 Q91 83 105 78 L128 75 L137 94 L112 94 Q92 92 83 71Z','#e9ac68',null);
    ctx.save();
    pivot(78,48,phase);
    path('M72 48 Q61 42 66 33 Q71 26 79 31 Q87 36 82 46','#bf7439',ink,3.4);
    path('M73 45 Q67 39 71 36 Q77 33 79 43Z','#6c3927',null);
    ctx.restore();
    line('M89 43 L94 41 M96 45 L100 44',cream,2);
    oval(99,71,7,3.4,'#dc7551',null,0,-.14);
    if (smile) line('M98 61 Q104 54 110 60',dark,3.4);
    else if (blink || action === 'sleep') line('M97 59 Q103 63 110 59',dark,3.1);
    else if (alarm) {
      oval(105,59,7.2,8,'#fff7dd',ink,2);
      oval(107,59,3.9,5,dark); oval(108,57,1.4,1.4,'white');
    } else {
      oval(104,60,4.3,4.6,dark);
      oval(105.3,58.6,1.3,1.3,'#fff4d8');
      if (worry) line('M97 52 Q101 53 107 49',ink,2.8);
      else line('M98 57 L108 57',dark,2.7);
    }
    // Broad dark nose leather, nostril, split lip and whisker follicles.
    path('M119 87 Q114 69 126 61 Q135 56 148 63 Q154 67 152 80 Q151 94 138 94 L129 94 Q122 94 119 87Z',
      shade(60,94,'#986041','#75412f','#633726'),null);
    path('M136 63 Q142 59 149 65 L151 70 Q149 77 143 76 Q137 75 136 63Z','#432620',null);
    oval(144,68,2.6,4,dark,null,0,-.45);
    line('M139 64 L143 64','#b18061',1.7);
    line('M143 75 L142 81',dark,2.4);
    if (alarm || action === 'pat') {
      oval(139,85,6,5,dark); oval(138,87,3.7,2,'#ed9072');
    } else line('M132 83 Q138 85 142 81 Q145 84 149 82',dark,2.5);
    for (const [x,y] of [[125,73],[130,76],[124,79]]) oval(x,y,1.15,1.15,'#40231d');
    line('M124 77 L113 75 M125 81 L114 84','#f3c287',1.3);
    fruit(outfit === 'crown');
  }

  function draw(t) {
    const drag = pet.classList.contains('drag');
    const action = drag ? 'run' : pet.dataset.action || pet.dataset.mood || 'chill';
    const sleep = action === 'sleep', wave = action === 'wave', panic = action === 'panic';
    const moving = drag || action === 'busy';
    const step = moving && !reduced.matches ? Math.sin(t*Math.PI/4) : 0;
    const breath = Math.sin(t*.14);
    const bounce = sleep ? 5 : panic ? Math.sin(t*1.9)*1.8 : -Math.abs(step)*3;
    const outfit = pet.dataset.outfit || 'classic';
    ctx.clearRect(0,-8,160,144);
    ctx.save();
    if (drag && pet.dataset.direction === 'left') { ctx.translate(160,0); ctx.scale(-1,1); }
    oval(76,128,64,5,'#30180e38');
    foot(46-step*8,124-Math.max(0,step)*6,-step*.25,true);
    foot(104+step*8,124+Math.min(0,step)*6,step*.25,true);
    foot(26+step*8,129+Math.min(0,step)*6,step*.25,false);
    if (!wave) foot(83-step*8,129-Math.max(0,step)*6,-step*.25,false);
    ctx.translate(0,bounce);
    ctx.save();
    ctx.translate(0,118); ctx.scale(1,1+breath*.014); ctx.translate(0,-118);
    path('M8 97 Q7 72 24 60 Q36 50 58 52 Q72 52 82 44 L110 61 Q125 87 106 109 Q98 119 78 119 L39 119 Q9 119 8 97Z',
      shade(51,119,'#eab060','#ce8642','#ae632f'),ink,4);
    path('M16 80 Q26 52 57 55 L71 54 Q61 62 44 63 Q27 64 16 80Z','#f4b866',null);
    path('M36 109 Q71 115 96 100 L101 109 Q90 118 63 117 L39 117Z','#df9e59',null);
    path('M29 114 Q19 104 28 90 Q37 80 48 89 Q56 96 48 109','#c68140','#a55d30',2.4);
    line('M31 68 l6 -3 M41 70 l5 -3 M54 68 l4 -2 M21 87 l3 -4 M34 95 l4 -3','#f5b768',2.4);
    line('M48 77 l4 -2 M60 79 l4 -3 M55 88 l3 -2 M65 99 l4 -3','#a86134',2.3);
    ctx.restore();
    if (outfit === 'scarf' || outfit === 'crown') scarf();
    if (wave) {
      ctx.save();
      pivot(91,106,Math.sin(t*.78)*.21);
      path('M81 103 Q86 115 101 111 L118 100 Q122 93 115 91 Q111 89 105 94 L94 98','#ca8241',ink,3.4);
      line('M112 93 L116 97 M108 95 L111 99',ink,2);
      ctx.restore();
    }
    ctx.save();
    pivot(81,74,sleep ? .25 : wave ? -.09 : action === 'pat' ? -.08 : breath*.018);
    face(action,!reduced.matches && t%65<6 ? Math.sin(t*.95)*.18 : 0,t%48<2,outfit);
    ctx.restore();
    ctx.restore();
    if (panic || action === 'worried') {
      ctx.save(); ctx.translate(0,Math.sin(t*.5)*2);
      path('M49 25 Q36 40 47 43 Q60 44 49 25Z','#65d9f7',ink,2.4);
      line('M46 36 l0 2','white',2);
      ctx.restore();
    }
    if (sleep) {
      ctx.save(); ctx.translate(0,breath*3);
      const z = 'M41 39 h10 l-10 9 h10 M22 18 h14 l-14 13 h14';
      line(z,'#fff3cf',6); line(z,ink,3);
      ctx.restore();
    }
  }

  let tick = 8;
  const refresh = () => draw(reduced.matches ? 8 : tick);
  refresh();
  setInterval(() => {
    if (!document.hidden && !reduced.matches) { tick++; refresh(); }
  }, 80);
  new MutationObserver(refresh).observe(pet,{attributes:true});
})();
