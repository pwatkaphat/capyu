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
  await click('#btn-settings');
  await click('#pref-cli'); check(config.allowCli===false,'disable background CLIs');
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
      "document.querySelector('#capy').dataset.outfit==='scarf' && getComputedStyle(document.querySelector('.scarf')).display!=='none'");
    if(!ok) throw Error(page);
    console.log(page,'passed');
  }
  app.exit(0);
}).catch(e=>{console.error(e); app.exit(1);});
