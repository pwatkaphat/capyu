// Offline smoke test for the real renderer with preview fixtures, no account access.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'capyu-ui-'));
app.setPath('userData',dir);
app.disableHardwareAcceleration();
async function smoke() {
  const check=(ok,what)=>{ if(!ok) throw Error(what); };
  const tick=()=>new Promise(resolve=>setTimeout(resolve,45));
  const click=async sel=>{ document.querySelector(sel).click(); await tick(); };
  const action=id=>click('[data-dash="'+id+'"]');
  const fit=()=>check($('#view-settings').scrollWidth <= $('#view-settings').clientWidth,'horizontal overflow');
  await tick();
  check($('.dash-switch') && $('.dash-stamp') && $('.meter .dash-note'),'suggestion, freshness and budget');
  const petLabel = () => $('#btn-pet span').textContent;
  const label = petLabel();
  check($('#btn-pet img').naturalWidth > 0, 'Capy logo');
  await click('#btn-pet');
  check(config.showPet === false && petLabel() !== label, 'hide pet');
  await click('#btn-pet');
  check(config.showPet === true && petLabel() === label, 'show pet');
  await click('#ask-capy');
  const chat = $('#quick-chat');
  check(chat.open && chat.scrollWidth<=chat.clientWidth,'quick chat layout');
  const input=chat.querySelector('input');
  input.value='Claude';
  chat.querySelector('form').requestSubmit();
  check(chat.querySelector('section').lastChild.textContent.includes('Claude'),'specific provider');
  await click('[data-topic]');
  check(chat.querySelector('section').lastChild.textContent.includes('%'),'remaining quota');
  const engine = window.speechSynthesis;
  let opened, spoken, cancelled;
  const voice = { lang: config.langResolved, localService:true };
  const synth = { getVoices: () => [{lang:voice.lang,localService:false},voice],
    speak: u => { spoken=u; }, cancel: () => { cancelled=true; } };
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:synth});
  const OriginalUtterance=window.SpeechSynthesisUtterance;
  window.SpeechSynthesisUtterance=class { constructor(text) { this.text=text; } };
  const previousOpen=capy.openUrl;
  capy.openUrl=url=>{opened=url;};
  await click('#ask-read');
  check(spoken?.voice===voice && spoken.text.includes('%'),'local voice');
  await click('#ask-web');
  check(cancelled && opened==='https://chatgpt.com/','stop and open without user data');
  capy.openUrl=previousOpen;
  window.SpeechSynthesisUtterance=OriginalUtterance;
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:engine});
  await click('#ask-close');
  check(!chat.open && !chat.querySelector('section').children.length,'clear chat');
  await click('#btn-settings');
  for (const size of [80,144,112]) {
    const select = $('#pref-pet-size');
    select.value = String(size);
    select.dispatchEvent(new Event('change', { bubbles:true }));
    await tick();
    check(config.petSize === size, 'pet size preference');
  }
  await click('#pref-cli'); check(config.allowCli===false,'disable background CLIs');
  await click('#btn-settings');
  await click('[data-enable-agy]');
  await click('#btn-settings');
  check(config.allowGeminiUsage && !config.allowCli,'Gemini only');
  await click('#pref-agy'); check(!config.allowGeminiUsage && !config.allowCli,'remove Gemini exception');
  await click('#pref-cli'); check(config.allowCli===true,'restore background CLIs');
  await action('open');
  for(const [i,count] of [7,30,90].entries()){
    await action('range'+i);
    check($('.dash-chart').children.length===count,'day range'); fit();
  }
  await action('tab1'); check($('.dash-row').textContent.includes('→'),'weekly'); fit();
  await action('tab2'); check($('.dash-total').textContent==='฿3,500','wallet'); fit();
  await action('tab3'); fit();
  await action('pause'); check(Insights.quiet(config),'snooze');
  await action('pause'); check(!Insights.quiet(config),'resume');
  await click('[data-strip]'); check(config.barHidden.includes('claude-1'),'taskbar');
  await action('wear-scarf'); check(config.outfit==='scarf' && $('[data-dash="wear-crown"]').disabled,'outfits');
  const transfer=new DataTransfer();
  transfer.items.add(new File([JSON.stringify({capyu:1,prefs:{usdRate:36,autoStart:false}})],'prefs.json'));
  $('#dash-file').files=transfer.files;
  $('#dash-file').dispatchEvent(new Event('change',{bubbles:true})); await tick();
  for(let i=0; i<60 && !document.querySelector('[data-dash="apply"]'); i++) await tick();
  await action('apply'); check(config.usdRate===36 && config.autoStart,'import allowlist');
  await click('[data-back]'); await click('[data-edit]');
  const date=$('[data-f="billingDate"]');
  date.value='2027-02-30'; await click('[data-save]');
  check(!date.validity.valid && view==='edit','invalid date');
  return 'passed';
}
app.whenReady().then(async()=>{
  const win=new BrowserWindow({width:340,height:580,show:false,frame:false,webPreferences:{backgroundThrottling:false}});
  for(const l of ['th','en','zh']){
    await win.loadFile(path.join(__dirname,'preview','index.html'),{query:{l,p:'95'}});
    console.log(l,await win.webContents.executeJavaScript('('+smoke.toString()+')()'));
  }
  // Preload only the local mock into the two auxiliary pages.
  const aux=new BrowserWindow({show:false,webPreferences:{
    contextIsolation:false, sandbox:true, backgroundThrottling:false, preload:path.join(__dirname,'preview','mock.js')
  }});
  for(const page of ['bar','pet']) {
    await aux.loadFile(path.join(__dirname,'../src/renderer',page+'.html'));
    const ok=await aux.webContents.executeJavaScript(page==='bar' ?
      "config.barHidden=['claude-1'];render();document.querySelectorAll('.it').length===7" :
      "document.querySelector('#capy').dataset.outfit==='scarf' && document.querySelector('#capy').getContext('2d').getImageData(240,270,1,1).data[3]===255");
    if(!ok) throw Error(page);
    if (page==='pet') {
      const preview = await aux.webContents.executeJavaScript('('+petSmoke.toString()+')()');
      if (process.env.CAPYU_PREVIEW) fs.writeFileSync(process.env.CAPYU_PREVIEW,Buffer.from(preview.split(',')[1],'base64'));
    }
    console.log(page,'passed');
  }
  app.exit(0);
}).catch(e=>{console.error(e); app.exit(1);});

async function petSmoke() {
  const el = document.querySelector('#capy');
  const sheet = document.createElement('canvas');
  sheet.width = 960; sheet.height = 216;
  const ctx = sheet.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  // Wait past the initial blink before exporting the preview.
  await new Promise(resolve => setTimeout(resolve, 180));
  const actions = ['chill','wave','worried','panic'];
  for (const [i,action] of actions.entries()) {
    el.dataset.action = action;
    el.dataset.outfit = ['classic','scarf','classic','crown'][i];
    await Promise.resolve();
    ctx.drawImage(el,i*240,0,240,216);
  }
  for (const size of [80,112,144]) {
    document.documentElement.style.setProperty('--size', size+'px');
    if (el.offsetWidth!==size || el.offsetHeight!==Math.round(size*.9)) throw Error('pet dimensions');
  }
  for (const action of [...actions,'sleep','busy','pat']) {
    el.dataset.action = action;
    await Promise.resolve();
    const pixels = el.getContext('2d');
    for (const [x,y,w,h] of [[0,0,el.width,1],[0,el.height-1,el.width,1],[0,0,1,el.height],[el.width-1,0,1,el.height]]) {
      if (pixels.getImageData(x,y,w,h).data.some(Boolean)) throw Error('clipped pet: '+action);
    }
  }
  delete el.dataset.action;
  el.setPointerCapture = () => {};
  const fire = (name,x=0) => el.dispatchEvent(new PointerEvent(name,{button:0,screenX:x}));
  fire('pointerdown'); fire('pointermove',-20);
  if (!el.classList.contains('drag') || el.dataset.direction!=='left') throw Error('drag');
  fire('pointerup');
  for(let i=0;i<2;i++) { fire('pointerdown'); fire('pointerup'); }
  if(el.dataset.action!=='pat' || el.classList.contains('drag')) throw Error('pat');
  return sheet.toDataURL();
}
