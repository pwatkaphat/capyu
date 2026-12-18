/* Popup dashboard. Uses the same config, title and escaping helpers as app.js. */
const Dashboard = (() => {
  const t = (th,en,zh) => ({ en,zh })[config.langResolved] || th;
  const tabs = () => [
    t('ประวัติ','History','历史'), t('รายสัปดาห์','Weekly','周报'),
    t('ค่าใช้จ่าย','Wallet','费用'), t('ตัวเลือก','Options','选项')
  ];
  let tab = 0, period = 7, history = {}, pendingImport;
  const enabled = () => config.providers.filter(p => p.enabled);
  const number = n => n.toLocaleString('en-US', {maximumFractionDigits:2});
  const fmt = (n,u) => n == null ? '–' : number(n) + ' ' + esc(u);
  const note = s => '<p class="dash-note">' + s + '</p>';
  const heading = s => '<div class="sec-title">' + s + '</div>';
  const btn = (label,action,on=false) => '<button class="small-btn '+(on?'chosen':'')+'" data-dash="'+action+'">'+label+'</button>';
  const row = (a,b) => '<div class="dash-row"><span>'+a+'</span><strong>'+b+'</strong></div>';
  const choices = (values,key,selected) => '<div class="dash-tabs">'+values.map((v,i) => btn(v,key+i,i===selected)).join('')+'</div>';

  function reports() {
    const days = Insights.dates(period), weeks = Insights.dates(14);
    let content = '';
    for (const p of enabled()) {
      let rows = '';
      for (const m of Object.values(history[p.id]?.meters || {})) {
        const series = m.daily || {}, unit = m.dailyUnit || '%';
        const label = esc(m.label);
        if (tab === 1) {
          const [prev, current] = Insights.week(series, weeks);
          if (prev == null && current == null) continue;
          const delta = prev == null || current == null ? '' :
            ' (' + (current > prev ? '+' : '') + number(current-prev) + (unit === '%' ? t(' จุด',' pp',' 个百分点') : ' '+esc(unit)) + ')';
          rows += row(label,fmt(prev,unit)+' → '+fmt(current,unit)+delta);
          continue;
        }
        const values = days.map(k => series[k]).filter(Number.isFinite);
        if (!values.length) continue;
        const max = Math.max(unit === '%' ? 100 : 1,...values);
        rows += row(label,fmt(values.at(-1),unit)) + '<div class="dash-chart">' + days.map(k => {
          const n = series[k];
          const tip = k+' · '+fmt(n,unit);
          return '<div title="'+tip+'"><i style="height:'+(n == null ? 0 : Math.max(2,100*n/max))+'%"></i></div>';
        }).join('')+'</div><div class="dash-axis"><span>'+days[0].slice(5)+'</span><span>'+days.at(-1).slice(5)+'</span></div>';
      }
      if (rows) content += heading(esc(titleOf(p))) + rows;
    }
    const intro = tab === 1 ? note(t('ค่าเฉลี่ย 7 วันก่อน → 7 วันล่าสุด รวมวันนี้ คิดเฉพาะวันที่มีข้อมูล','Daily averages, previous → latest 7 days including today. Missing days excluded.','前七天 → 最近七天（含今天）日均值，跳过空白日')) :
      choices([7,30,90].map(n=>n+t(' วัน',' days',' 天')),'range',[7,30,90].indexOf(period));
    return intro + note(t('ใช้ % สูงสุดของวัน หรือยอดล่าสุดของวันสำหรับมิเตอร์ที่ไม่มี %','Daily peak % or last daily value for non-percent meters.','每日最高百分比或非百分比指标的当日末值')) +
      (content || note(t('ยังไม่มีข้อมูลในช่วงนี้ ลองรีเฟรชบริการ','No samples yet. Refresh services to start.','尚无数据，请刷新服务')));
  }
  function wallet() {
    let total=0, missing=0, rows='';
    for (const p of enabled()) {
      const raw = p.settings?.billingAmount || state[p.id]?.data?.billingAmount;
      const cost = Insights.amount(raw,config.usdRate);
      if (cost == null) missing++; else total+=cost;
      rows += row(esc(titleOf(p)),(raw ? esc(raw)+' · ' : '')+(cost == null ? '–' : '฿'+number(cost)));
    }
    return heading(t('ประมาณการรายเดือน','Monthly estimate','月度估算')) +
      '<div class="dash-total">฿'+number(total)+'</div>'+row(t('ต่อปี','Per year','每年'),'฿'+number(total*12))+
      note(t('ถือว่ายอดบนการ์ดที่เปิดใช้เป็นรายเดือน ตัวเลขเปล่าคือบาท ยอดที่ไม่ได้รวม','Enabled cards count as monthly. Plain numbers are THB. Excluded','已启用的卡按月计算，纯数字为泰铢。未计入')+' · '+missing)+
      row('1 USD = ฿','<input class="px-input" type="number" min="0.01" max="10000" step="0.01" id="usd-rate" placeholder="THB" value="'+esc(config.usdRate||'')+'">')+
      note(t('กรอกอัตราแลกเปลี่ยนเองเพื่อรวม USD ตั้งยอดชำระด้วยปุ่ม ✎','Enter a rate to include USD. Use ✎ to set monthly amounts.','输入汇率以计入美元。用 ✎ 设置月费。'))+rows;
  }
  function options() {
    const days = config.activeDays || 0;
    const snoozing = config.snoozeUntil > Date.now();
    const time = k => '<input type="time" class="px-input" data-time="'+k+'" value="'+esc(config[k]||'')+'">';
    const outfits = [['auto',t('อัตโนมัติ','Auto','自动'),0],['classic','🍊',0],['scarf','🧣',3],['crown','👑',7]];
    return heading(t('งดแจ้งเตือนตามเวลาเครื่อง','Quiet hours · local time','免打扰 · 本地时间'))+
      '<div class="dash-times">'+time('quietStart')+' → '+time('quietEnd')+'</div>'+
      note(t('เว้นว่างเพื่อปิด รองรับช่วงข้ามคืน','Clear to disable. Supports overnight hours.','清空以关闭，支持跨夜'))+
      btn(snoozing?t('ยกเลิกพัก','Resume','恢复'):t('พัก 1 ชั่วโมง','Pause for 1 hour','暂停一小时'),'pause')+
      heading(t('แสดงบน Taskbar','Show on taskbar','任务栏显示'))+
      enabled().map(p=>'<label class="dash-row">'+esc(titleOf(p))+'<input class="px-check" type="checkbox" data-strip="'+esc(p.id)+'" '+(config.barHidden?.includes(p.id)?'':'checked')+'></label>').join('')+
      heading('Capy · '+days+t(' วันที่เก็บข้อมูล',' active days',' 活跃天数'))+
      '<div class="dash-tabs">'+outfits.map(([id,label,min])=>'<button class="small-btn '+((config.outfit||'auto')===id?'chosen':'')+'" data-dash="wear-'+id+'" '+(days<min?'disabled':'')+'>'+label+(days<min?' '+min:'')+'</button>').join('')+'</div>'+
      note(t('ปลดล็อกผ้าพันคอวันที่ 3 และมงกุฎวันที่ 7','Scarf on day 3, crown on day 7.','第 3 天解锁围巾，第 7 天解锁皇冠'))+
      heading(t('สำรองการตั้งค่า','Preference backup','备份偏好'))+
      note(t('เฉพาะการตั้งค่าทั่วไปและการแสดงผล ไม่รวมบัญชี โทเคน และประวัติ','General and display preferences only. Excludes accounts, tokens and history.','仅含通用及显示偏好，不含账号、令牌和历史记录'))+
      '<div class="dash-tabs">'+btn(t('ส่งออก','Export','导出'),'export')+btn(t('นำเข้า','Import','导入'),'import')+'</div><input type="file" accept=".json" id="dash-file" hidden>'+
      (pendingImport ? btn(t('ยืนยันใช้การตั้งค่า','Apply preferences','应用偏好'),'apply')+btn(t('ยกเลิก','Cancel','取消'),'cancel') : '');
  }
  function draw() {
    const el = $('#view-settings');
    const top = el.scrollTop;
    el.innerHTML = '<section class="dash">'+choices(tabs(),'tab',tab)+(tab<2?reports():tab===2?wallet():options())+
      '<button class="big-btn ghost" data-back>← กลับ</button></section>';
    el.scrollTop = top;
  }
  async function save(prefs) {
    config = await capy.savePrefs(prefs);
    if (view === 'dashboard') draw();
  }
  async function click(action) {
    if (action === 'open') {
      view = 'dashboard'; pendingImport = null; tab = 0; history = {};
      render(); $('#view-settings').scrollTop=0;
      try { history = await capy.history(); } catch { history = {}; }
      if (view === 'dashboard') draw();
      return;
    }
    if (action.startsWith('tab')) { tab=Number(action.slice(3)); $('#view-settings').scrollTop=0; pendingImport=null; }
    if (action.startsWith('range')) period=[7,30,90][Number(action.slice(5))];
    if (action.startsWith('wear-')) return save({ outfit:action.slice(5) });
    if (action==='pause') return save({ snoozeUntil:config.snoozeUntil>Date.now()?0:Date.now()+3600000 });
    if (action==='export') {
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([JSON.stringify({ capyu:1, prefs:Insights.portable(config) },null,2)],{ type:'application/json' }));
      link.download='CapyU-settings.json'; link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      return;
    }
    if (action==='import') return $('#dash-file').click();
    if (action==='cancel') pendingImport=null;
    if (action==='apply' && pendingImport) {
      const prefs=pendingImport; pendingImport=null;
      $('#view-settings').scrollTop = 0;
      await save(prefs); return alertBox(t('นำเข้าแล้ว','Imported','已导入'),true);
    }
    draw();
  }
  async function change(el) {
    if (el.dataset.time) {
      // Keep focus while the time picker edits hours and minutes separately.
      config = await capy.savePrefs({ [el.dataset.time]:el.value });
      return;
    }
    if (el.dataset.strip) {
      const ids=new Set(config.barHidden||[]);
      el.checked?ids.delete(el.dataset.strip):ids.add(el.dataset.strip);
      return save({ barHidden:[...ids] });
    }
    if (el.id==='usd-rate') {
      if (!el.reportValidity()) return;
      return save({ usdRate:Number(el.value) });
    }
    if (el.id==='dash-file' && el.files.length) {
      pendingImport=null;
      try {
        const file=el.files[0];
        if (file.size>65536) throw Error();
        const obj=JSON.parse(await file.text());
        const prefs=Insights.portable(obj.prefs);
        if (obj.capyu!==1 || !Object.keys(prefs).length) throw Error();
        pendingImport=prefs; draw(); $('#view-settings').scrollTop=$('#view-settings').scrollHeight;
      } catch { draw(); $('#view-settings').scrollTop=0; alertBox(t('ไฟล์ตั้งค่าไม่ถูกต้อง','Invalid settings file','设置文件无效')); }
    }
  }
  function suggestion() {
    const pick=Insights.suggest(config,state);
    if (!pick) return '';
    const {low,best}=pick;
    return '<div class="dash-switch">'+esc(titleOf(low.p))+' '+t('เหลือ','left','剩余')+' '+low.left+'% · '+t('ลองใช้','Try','尝试')+' <b>'+esc(titleOf(best.p))+'</b> ('+best.left+'%)</div>';
  }
  function allowance(st,p,m) {
    if (!Insights.fresh(st,p,config)) return '';
    const n=Insights.budget(m);
    if (n==null || n<=0) return '';
    return '<div class="dash-note">'+t('วันนี้ใช้เพิ่มได้ราว','Today’s allowance','今日建议增量')+' '+number(n)+'% '+t('ของโควตารอบนี้','of cycle quota','的周期额度')+'</div>';
  }
  function stamp(st,p) {
    const valid=Insights.fresh(st,p,config);
    const offline = st.error && (!navigator.onLine || /offline|ENOTFOUND|ECONN|ETIMEDOUT|fetch failed|network|ERR_INTERNET/i.test(st.error));
    const status=offline?t('ออฟไลน์','Offline','离线'):st.error?t('ดึงข้อมูลไม่ได้','Refresh failed','刷新失败'):st.cached?t('ข้อมูลในเครื่อง','Cached','缓存'):!valid&&st.data?t('ข้อมูลเก่า','Stale','已过期'):'';
    return '<div class="dash-stamp '+(valid?'':'old')+'" title="'+(st.updatedAt?esc(new Date(st.updatedAt).toLocaleString()):'')+'">'+[status,ago(st.updatedAt)].filter(Boolean).join(' · ')+'</div>';
  }
  return { draw,click,change,stamp,allowance,suggestion, title:()=>t('ประวัติ · รายสัปดาห์ · ค่าใช้จ่าย · ตัวเลือก','History · Weekly · Wallet · Options','历史 · 周报 · 费用 · 选项') };
})();
