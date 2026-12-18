// Original 48 x 52 pixel character. Draw whole pixels even on fractional-DPI displays.
(() => {
  const pet = document.querySelector('#capy');
  const ctx = pet.getContext('2d');
  const ink = '#321f27', fur = '#dd9556', light = '#ffbf74', shade = '#ac5e38';
  function rect(x,y,w,h,color) {
    ctx.fillStyle = color;
    ctx.fillRect(x,y,w,h);
  }
  // Stair-stepped corners with a solid outer contour.
  function block(x,y,w,h,r,color) {
    for (let i=0; i<h; i++) {
      const edge = Math.min(i,h-i-1);
      const inset = edge >= r ? 0 : Math.round(r - Math.sqrt(r*r - (r-edge)**2));
      rect(x+inset,y+i,w-inset*2,1,color);
    }
  }
  function shape(x,y,w,h,r,color,border=1) {
    block(x,y,w,h,r,ink);
    block(x+border,y+border,w-2*border,h-2*border,Math.max(0,r-border),color);
  }
  function hat(t) {
    if (pet.dataset.outfit === 'crown') {
      shape(16,7,16,7,1,'#ffb633');
      for (const x of [16,22,28]) shape(x,x===22?3:5,4,6,1,'#ffe676');
      rect(17,9,14,2,'#ffcf41'); rect(23,9,2,2,'#ff5365');
      return;
    }
    ctx.save();
    ctx.translate(0,t%36===5?-1:0);
    shape(18,5,12,9,4,'#ff8219');
    block(20,6,8,5,2,'#ffb425'); rect(21,7,2,2,'#fff39b');
    rect(23,3,2,3,ink); shape(24,1,7,4,1,'#68be52');
    ctx.restore();
  }
  function draw(t) {
    const drag = pet.classList.contains('drag');
    const action = drag ? 'run' : pet.dataset.action || pet.dataset.mood || 'idle';
    const sleep = action==='sleep', happy = action==='pat', panic = action==='panic';
    const busy = action==='busy', wave = action==='wave', worried = action==='worried';
    const stride = drag || busy || panic ? [0,2,0,-2][t%4] : 0;
    const bob = sleep ? 3 : stride ? -1 : Number(t%24>=14);
    ctx.clearRect(0,0,48,52);
    ctx.save();
    if (drag && pet.dataset.direction==='left') { ctx.translate(48,0); ctx.scale(-1,1); }
    block(6,47,36,4,2,'#261a2844');
    // Hind feet, haunches, cream belly.
    for (const x of [11,28]) shape(x,43+(x===11?stride:-stride),9,6,2,'#82442f');
    shape(8,25+bob,32,22-bob,9,shade,2);
    block(11,29+bob,25,15-bob,6,fur);
    block(16,33+bob,16,12-bob,5,'#ffcf8d');
    if (pet.dataset.outfit!=='classic') {
      shape(29,34,6,10,2,'#007987'); rect(30,40,4,1,'#9af6df');
      shape(9,31+bob,30,7,3,'#12b8ac'); rect(14,35+bob,19,1,'#8cf4dd');
    }
    for (const x of [10,31]) {
      const raised = x===31 && wave;
      const y = raised ? 26+t%3 : 36+(x===10?-stride:stride);
      shape(raised?38:x,y,7,8,3,shade);
      block(raised?39:x+1,y+1,5,4,1,light);
      if (raised) rect(40,y+3,3,2,'#8f4e3d');
    }
    ctx.translate(panic ? stride : 0,bob);
    for (const x of [8,31]) {
      const y = x===31 && t%43===8 ? 6 : 8;
      shape(x,y,9,10,3,fur,1); block(x+2,y+2,5,6,2,'#773b32');
    }
    shape(5,12,38,24,10,shade,2);
    block(7,14,34,19,8,fur);
    block(10,14,28,6,4,light); block(9,17,30,6,3,fur);
    rect(12,17,4,1,'#ffda9d'); rect(10,19,2,1,light);
    for (const x of [13,33]) {
      block(x-3,27,6,2,1,'#f67d61');
      if (happy || wave) {
        rect(x-2,23,5,1,ink); rect(x-1,22,3,1,ink);
        rect(x-2,24,1,1,ink); rect(x+2,24,1,1,ink);
      } else if (sleep || (!panic && t%34===0)) rect(x-2,24,5,1,ink);
      else {
        if (panic) block(x-3,20,7,7,3,'#fff4df');
        block(x-1,21,3,5,1,ink); rect(x,22,1,1,'white');
        if (worried) rect(x+(x<24?0:-3),19,4,1,ink);
      }
    }
    shape(16,23,16,11,4,'#955033');
    block(18,24,12,5,2,'#b96c40');
    for (const x of [20,26]) rect(x,25,2,2,ink);
    if (panic || happy) { block(21,28,6,5,2,ink); rect(22,31,4,1,'#ff9797'); }
    else { rect(23,27,2,3,ink); rect(20,30,8,1,ink); }
    hat(t);
    ctx.restore();
    if (worried || panic) shape(39,16+t%5,5,7,2,'#55e3ff');
    if (sleep) {
      const y = 8-Math.floor(t%12/3);
      rect(37,y,6,2,ink); rect(37,y+5,6,2,ink);
      for (let i=0;i<4;i++) rect(41-i,y+1+i,2,2,ink);
    }
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let tick = 0;
  draw(1);
  setInterval(() => {
    if (!document.hidden) draw(reduced.matches ? 1 : ++tick);
  }, 125);
  new MutationObserver(() => draw(reduced.matches ? 1 : tick))
    .observe(pet,{attributes:true});
})();
