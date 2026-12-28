const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const I = require('../src/renderer/insights');
const { validDays, resolveNextBillingDate } = require('../src/renderer/billing');
const { parseBillingDays, createBillingTracker } = require('../src/alerts');
const forecast = require('../src/forecast');

test('Native pet menu and settings persist the same size and position for the host and renderer', () => {
  const src = fs.readFileSync(require.resolve('../src/native-main'), 'utf8');
  const config = {};
  let saved, host, renderer;
  const ctx = {
    config, Insights:I, lang:()=> 'th', schedule:()=>{}, setCliEnabled:()=>{},
    saveConfig:c=>{saved={...c};}, publicConfig:()=>({...config}),
    hostOp:(op,data)=>{if (op==='cfg') host=data;}, sendAll:(_,data)=>{renderer=data;}
  };
  const {menu,invoke} = vm.runInNewContext([
    src.match(/function pushCfg\(\).*$/m)[0],
    ...['invoke','menu'].map(name=>src.slice(src.indexOf('const '+name+' = {'),src.indexOf('\n};',src.indexOf('const '+name+' = {'))+3)),
    '({menu,invoke})'
  ].join('\n'),ctx);
  menu['pet-moved']([-40,300]);
  for (const size of [80,144,112]) {
    if (size===144) invoke['save-prefs']({petSize:size});
    else menu['pet-size'](size);
    for (const c of [saved,host,renderer]) {
      assert.equal(c.petSize,size);
      assert.equal(c.petX,-40);
      assert.equal(c.petY,300);
    }
  }
  invoke['save-prefs']({petSize:1});
  assert.equal(saved.petSize,112);
});

test('Reject impossible dates and invalid reminder tokens; preserve month-end rules', () => {
  const now = new Date(2027,2,1);
  for (const s of ['2027-02-30','2027-13-01','2027-02-29','2028-01-00','2028-01-02x','-1'])
    assert.equal(resolveNextBillingDate(s,now),null);
  assert.equal(createBillingTracker().check('x','2027-02-30',[1],now),null);
  assert.equal(resolveNextBillingDate('31',new Date(2028,1,2)).isoDate,'2028-02-29');
  assert.equal(resolveNextBillingDate('2028-02-29T01:23:45Z',now).day,29);
  assert.deepEqual(parseBillingDays('5,abc,-3,2.1'),[5]);
  assert.equal(validDays('5,abc,-3'),false);
  assert.equal(validDays('0,3,5'),true);
  assert.equal(validDays(''),true);
});

test('Local daily peaks, weekly comparison, pet milestones and retention', () => {
  const h={}, p={ id:'id',type:'claude' };
  for (let i=0;i<101;i++) for (const pct of [70,12]) {
    forecast.record(h,p,{meters:[{label:'m',pct},{label:'usd',value:12.5}]},+new Date(2026,0,i+1,14));
  }
  assert.equal(h.activeDays,101);
  const {m,usd}=h.inst.id.meters;
  assert.equal(Object.keys(m.daily).length,100);
  assert.equal(m.daily['2026-01-02'],70);
  assert.equal(usd.daily['2026-01-02'],12.5);
  const keys=I.dates(14,new Date(2026,0,14));
  assert.deepEqual(I.week({'2026-01-01':10,'2026-01-09':20,'2026-01-11':40},keys),[10,30]);
  assert.deepEqual(I.week({},keys),[null,null]);
});

test('Quiet hours, one-hour pause, safe preference backup and THB estimates', () => {
  const c={quietStart:'22:00',quietEnd:'07:00',barHidden:['a'],providers:[{token:'secret'}],autoStart:true,usdRate:35};
  assert(I.quiet(c,new Date(2026,0,1,22)));
  assert(I.quiet(c,new Date(2026,0,1,6,59)));
  assert(!I.quiet(c,new Date(2026,0,1,7)));
  assert(I.quiet({snoozeUntil:Date.now()+3600000}));
  assert.deepEqual(I.portable(c),{quietStart:'22:00',quietEnd:'07:00',barHidden:['a'],usdRate:35});
  assert.equal(I.amount('$20',35),700);
  assert.equal(I.amount('USD 20',0),null);
  assert.equal(I.amount('฿1,234.50'),1234.5);
  assert.equal(I.amount('EUR 20',35),null);
});

test('Time-weighted daily allowance and only comparable fresh AI quotas', () => {
  const now=+new Date(2026,0,1,12);
  const meter=pct=>({pct,resetsAt:new Date(now+86400000).toISOString()});
  assert.equal(I.budget(meter(40),now),30);
  assert.equal(I.budget({...meter(40),nextDropAt:'rolling'},now),null);
  const config={providers:['claude','chatgpt','github'].map(type=>({id:type,type,enabled:true}))};
  const state=Object.fromEntries(config.providers.map((p,i)=>[p.id,{updatedAt:now,data:{meters:[meter([95,20,0][i])]}}]));
  assert.equal(I.suggest(config,state,now).best.p.id,'chatgpt');
  assert(!I.suggest(config,state,now+600000));
  state.chatgpt.error='offline';
  assert(!I.suggest(config,state,now));
});

// Run the actual refresh and mutation handlers without booting a tray, reading secrets or calling APIs.
function harness(native) {
  const source=fs.readFileSync(require.resolve(native?'../src/native-main':'../src/main'),'utf8');
  function block(start,end) {
    const a=source.indexOf(start), b=source.indexOf(end,a);
    assert(a>=0 && b>a);
    return source.slice(a,b);
  }
  const handlers={}, calls=[], events=[], noop=()=>{}, empty=()=>({});
  const inst={id:'a',type:'mock',enabled:true,settings:{}};
  const ctx={state:{a:{updatedAt:123,data:{plan:'prior'}}},config:{providers:[inst]},
    providers:{withDeadline:p=>p,byType:{mock:{fetch:()=>new Promise((resolve,reject)=>calls.push({resolve,reject}))}}},
    ipcMain:{handle:(key,fn)=>{ handlers[key]=(...args)=>fn(null,...args); }},handlers,
    backoffUntil:new Map(),lastAttempt:new Map(),push:noop,log:noop,saveStateCacheSoon:noop,saveStateCache:noop,
    checkAlerts:()=>events.push('alert'),recordHistory:()=>events.push('history'),checkRunout:noop,checkBillingAlert:noop,
    saveConfig:noop,saveHistory:noop,loadSecrets:empty,saveSecrets:noop,publicConfig:empty,sendAll:noop,pushIcons:noop,
    loadIcons:empty,loadHistory:empty,HIST_FILE:noop,history:{},forecast:{forget:noop,save:noop}};
  const code=native?"Object.assign(handlers,{"+block("'save-provider':","'move-provider':")+"})":
    block("ipcMain.handle('save-provider'","ipcMain.handle('move-provider'");
  vm.runInNewContext(block('async function refreshOne','async function refreshAll')+code,ctx);
  return {ctx,inst,calls,handlers,events,start:()=>ctx.refreshOne(inst)};
}
for (const native of [false,true]) {
  const name=native?'Native':'Electron';
  test(name+' discards responses after removal or disabling', async()=>{
    for(const remove of [true,false]){
      const {ctx,inst,calls,handlers,events,start}=harness(native);
      const first=start();
      if(remove) handlers['remove-provider']('a');
      else await handlers['save-provider']({...inst,enabled:false});
      calls[0].resolve({meters:[]}); await first;
      assert(!ctx.state.a); assert.deepEqual(events,[]);
    }
  });
  test(name+' new account wins even against a late 429 or success', async()=>{
    for(const fail of [false,true]){
      const {ctx,inst,calls,handlers,events,start}=harness(native);
      const first=start();
      await handlers['save-provider']({...inst,settings:{account:'new'}});
      assert.equal(calls.length,2); assert(!ctx.state.a.data);
      calls[1].resolve({plan:'new',meters:[]}); await new Promise(setImmediate);
      if(fail) calls[0].reject(Error('429')); else calls[0].resolve({plan:'old'});
      await first;
      assert.equal(ctx.state.a.data.plan,'new'); assert(!ctx.backoffUntil.size);
      assert.deepEqual(events,['history','alert']);
    }
  });
  test(name+' failed refresh keeps last good timestamp',async()=>{
    const {ctx,calls,start}=harness(native);
    const first=start(); calls[0].reject(Error('offline')); await first;
    assert.equal(ctx.state.a.updatedAt,123); assert.equal(ctx.state.a.data.plan,'prior');
    assert(ctx.state.a.attemptedAt>123);
  });
}

test('Provider CLI guard blocks all launches when disabled; otherwise uses hidden non-interactive pipes', async () => {
  const launches = [];
  const mod = { exports: {} };
  const proc = { platform:'win32', env:{ PATH:'C:\\tools' } };
  const cp = { execFile(program,args,options,done) {
    const call = {program,args,options};
    launches.push(call);
    queueMicrotask(()=>done(null,'ok'));
    return {stdin:{end:()=>{call.closed=true;}}};
  }};
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/providers/cli'),'utf8'), {
    module:mod, process:proc, require:key=>key==='node:child_process'?cp:require(key)
  });
  const cli=mod.exports;
  cli.setCliEnabled(false);
  for (const cmd of ['agy','gh','powershell.exe']) await assert.rejects(cli.runCli(cmd,[]),{code:'CLI_DISABLED'});
  await assert.rejects(cli.refreshClaude(),{code:'CLI_DISABLED'});
  assert.equal(launches.length,0);
  cli.setCliEnabled(true);
  await cli.refreshClaude();
  assert.equal(launches[0].program,'claude.exe');
  for(const cmd of ['agy','gh','powershell.exe']) assert.equal(await cli.runCli(cmd,[]),'ok');
  for (const call of launches) {
    assert.equal(call.options.windowsHide,true);
    assert.equal(call.options.shell,false);
    assert(call.closed);
  }
  proc.env.CAPY_NO_CLI_AUTO='1';
  await assert.rejects(cli.runCli('agy',[]),{code:'CLI_DISABLED'});
  assert.equal(launches.length,4);
});

test('Windows background process has no visible console and stdin reaches EOF',
  { skip:process.platform!=='win32' || process.env.CAPY_NO_CLI_AUTO==='1' }, async () => {
    const {runCli} = require('../src/providers/cli');
    const probe = [
      'Add-Type -TypeDefinition @"',
      'using System.Runtime.InteropServices;',
      'public class CapyConsoleProbe {',
      '  [DllImport("kernel32.dll")] public static extern System.IntPtr GetConsoleWindow();',
      '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr hwnd);',
      '}',
      '"@',
      '[CapyConsoleProbe]::IsWindowVisible([CapyConsoleProbe]::GetConsoleWindow())',
      '[Console]::In.Read()'
    ].join('\n');
    const output=await runCli('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',probe],{timeout:20000});
    assert.deepEqual(output.trim().split(/\r?\n/),['False','-1']);
  });

test('A response body that stalls mid-download times out instead of hanging the card for ever', async () => {
  const http = require('node:http');
  const { http: get, withDeadline } = require('../src/providers/util');
  const srv = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"a":'); /* never finishes */ });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const t0 = Date.now();
  try {
    await assert.rejects(get(`http://127.0.0.1:${srv.address().port}/`, { timeoutMs: 300 }), /หมดเวลา/);
    assert(Date.now() - t0 < 3000);
    await assert.rejects(withDeadline(new Promise(() => {}), 100), /นานเกินไป/);
  } finally { srv.closeAllConnections(); srv.close(); }
});

test('Gemini-only permission reads agy usage without unlocking any other CLI', async () => {
  const calls = [];
  const proc = {platform:'win32',env:{}};
  const cp = {execFile(program,args,opts,done) {
    calls.push([program,...args]);
    assert.equal(opts.env.AGY_CLI_DISABLE_AUTO_UPDATE,'1');
    queueMicrotask(() => done(null,JSON.stringify({status:'SUCCESS',command:{name:'usage',data:{
      groups:[{name:'Gemini Models',buckets:[
        {window:'weekly',remaining_fraction:0.28,reset_time:'2027-02-01T00:00:00Z'},
        {window:'5h',remaining_fraction:1}
      ]}]
    }}})));
    return {stdin:{end(){}}};
  }};
  function load(file,stubs) {
    const mod = {exports:{}};
    vm.runInNewContext(fs.readFileSync(require.resolve('../src/providers/'+file),'utf8'),{
      module:mod,process:proc,require:k=>stubs[k] || require(k),setTimeout
    });
    return mod.exports;
  }
  const cli = load('cli',{'node:child_process':cp});
  const gemini = load('gemini',{'./cli':cli,'./util':require('../src/providers/util')});
  const settings={mode:'cli',brainDir:__dirname};
  cli.setCliEnabled(false,true);
  const result=await gemini.fetch(settings);
  assert.deepEqual(Array.from(result.meters,m=>m.pct),[0,72]);
  assert.deepEqual(calls,[['agy','usage','--json']]);
  await assert.rejects(cli.runCli('gh',[]),{code:'CLI_DISABLED'});
  await assert.rejects(cli.runCli('agy',['other']),{code:'CLI_DISABLED'});
  await gemini.fetch(settings);
  assert.equal(calls.length,1);
  cli.setCliEnabled(false,false);
  const fallback=await gemini.fetch(settings);
  assert.ok(fallback.meters.every(m=>m.pct===null));
  assert.match(fallback.note,/ปิด/);
  cli.setCliEnabled(false,true);
  proc.env.CAPY_NO_CLI_AUTO='1';
  await gemini.fetch(settings,{}, {manual:true});
  assert.equal(calls.length,1);
});
