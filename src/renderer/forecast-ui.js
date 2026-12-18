// "Next month's plan" view + short pet sentences. Text is produced directly in th / en / zh (the forecast is structured data),
// so it does not go through the Thai→en/zh translator.
(function () {
  const S = {
    th: {
      runTitle: 'จะหมดเมื่อไร · รีเซ็ตเมื่อไร', runNone: 'ยังไม่มีมิเตอร์ที่มีเวลารีเซ็ต — รอให้การ์ดดึงข้อมูล',
      title: 'ประเมินแพ็กเกจเดือนหน้า', open: '📈 ประเมินแพ็กเกจเดือนหน้า', back: '← กลับ', refresh: 'คำนวณใหม่',
      disclaimer: 'เป็นการประมาณจากตัวเลขการใช้งานจริงที่บันทึกไว้ในเครื่อง ไม่ใช่คำแนะนำทางการเงิน · ราคาเป็นราคาโดยประมาณ (USD, ณ {asOf}) โปรดตรวจราคาจริงกับผู้ให้บริการ · ยิ่งใช้แอปนาน ผลยิ่งแม่น',
      totals: 'สรุปเดือนหน้า', subsNow: 'แพ็กเกจที่จ่ายอยู่ตอนนี้', subsRec: 'แพ็กเกจที่แนะนำ', api: 'ค่า API แบบจ่ายตามใช้ (คาดการณ์)', next: 'รวมโดยประมาณ', perMonth: '/เดือน',
      unknownPrice: '{n} บริการยังไม่ทราบรุ่นแพ็กเกจ จึงไม่รวมในยอดแพ็กเกจ', empty: 'ยังไม่มีข้อมูลให้ประเมิน — รอให้การ์ดดึงข้อมูลสักครู่',
      conf_low: 'ความมั่นใจต่ำ', conf_medium: 'ความมั่นใจปานกลาง', conf_high: 'ความมั่นใจสูง', conf_none: '',
      upgrade: 'น่าจะควรขยับเป็น {rec} ({delta}{per})', downgrade: 'น่าจะลดเป็น {rec} ได้ (ประหยัด ~{save}{per})', keep: 'แพ็กเกจปัจจุบันน่าจะเหมาะสมแล้ว',
      limit: 'ใช้ถึงลิมิตบ่อย — พิจารณาแพ็กเกจที่สูงขึ้น หรือกระจายการใช้งาน', underused: 'ใช้ไม่ถึงครึ่ง — อาจลดแพ็กเกจลงได้ (ตรวจรุ่นและราคากับผู้ให้บริการ)', fit: 'น่าจะเหมาะสมแล้ว',
      watch: 'สัปดาห์นี้มีแนวโน้มใกล้ลิมิต — ดูอีกสัปดาห์สองสัปดาห์ก่อนตัดสินใจเปลี่ยนแพ็กเกจ',
      nodata: 'ข้อมูลยังไม่พอ — ใช้แอปต่ออีกสักสองสามวัน', high: 'ใช้ค่อนข้างสูง — ระวังชนลิมิต',
      weeklyPeak: 'ใช้สูงสุดประมาณ {p}% ของลิมิตรายสัปดาห์', weeklyHit: 'ชนลิมิตรายสัปดาห์ {hit} จาก {n} สัปดาห์ล่าสุด', shortHit: 'ชนลิมิต 5 ชม. {hit} จาก {n} รอบ',
      thisWeek: 'สัปดาห์นี้ใช้ไป {now}% · คาดว่าจบที่ ~{proj}%', nowOnly: 'สัปดาห์นี้ใช้ไป {now}%',
      spend: 'เดือนนี้ใช้ไป {mtd} · คาดว่าสิ้นเดือน ~{proj}', budget: 'งบเดือนหน้าที่เหมาะ ~{b} (เผื่อ 20%)', prev: 'เดือนก่อน: {list}',
      balance: 'คงเหลือ {bal} · ใช้เฉลี่ย {burn}/วัน (~{pm}/เดือน)', balanceLeft: 'พอใช้อีก ~{d} วัน · เติมเดือนละ ~{t}',
      generic: '{label}: ใช้สูงสุด ~{p}%',
      petTotal: 'เดือนหน้าน่าจะจ่ายราว {n}', petUp: '{who}: น่าจะควรขยับเป็น {rec}', petDown: '{who}: ลดเป็น {rec} ได้นะ ประหยัด ~{save}', petKeep: 'แพ็กเกจตอนนี้ดูเหมาะสมแล้ว',
    },
    en: {
      runTitle: 'When will it run out · when does it reset', runNone: 'No meter with a reset time yet — wait for the cards to load',
      title: 'Next-month plan estimate', open: '📈 Next-month plan estimate', back: '← Back', refresh: 'Recalculate',
      disclaimer: 'An estimate from the real usage recorded on this PC — not financial advice. Prices are approximate list prices (USD, as of {asOf}); please confirm with the provider. The longer the app runs, the better it gets.',
      totals: 'Next month', subsNow: 'Subscriptions you pay now', subsRec: 'Suggested subscriptions', api: 'Pay-as-you-go API (projected)', next: 'Estimated total', perMonth: '/mo',
      unknownPrice: '{n} service(s) have an unknown plan tier, so they are not in the subscription total', empty: 'Nothing to estimate yet — wait for the cards to load', conf_low: 'low confidence', conf_medium: 'medium confidence', conf_high: 'high confidence', conf_none: '',
      upgrade: 'Probably worth moving up to {rec} ({delta}{per})', downgrade: 'Could probably drop to {rec} (save ~{save}{per})', keep: 'Your current plan looks about right',
      limit: 'You hit the limit often — consider a higher tier or spreading usage out', underused: 'Using under half — you may be able to drop a tier (check tiers and prices with the provider)', fit: 'Looks about right',
      watch: 'This week is trending toward the limit — watch another week or two before changing plans',
      nodata: 'Not enough data yet — keep the app running a few more days', high: 'Fairly high — watch out for hitting the limit',
      weeklyPeak: 'Peak usage about {p}% of the weekly limit', weeklyHit: 'Hit the weekly limit in {hit} of the last {n} weeks', shortHit: 'Hit the 5-hour limit in {hit} of {n} windows',
      thisWeek: 'This week: {now}% used · on track for ~{proj}%', nowOnly: 'This week: {now}% used',
      spend: 'This month so far {mtd} · projected ~{proj} by month end', budget: 'Suggested budget for next month ~{b} (20% headroom)', prev: 'Previous months: {list}',
      balance: 'Balance {bal} · burning {burn}/day (~{pm}/mo)', balanceLeft: 'About {d} days left · top up ~{t} per month',
      generic: '{label}: peak ~{p}%',
      petTotal: 'Next month you will probably pay about {n}', petUp: '{who}: probably worth moving up to {rec}', petDown: '{who}: you could drop to {rec} and save ~{save}', petKeep: 'Your current plans look about right',
    },
    zh: {
      runTitle: '何时用完 · 何时重置', runNone: '暂无带重置时间的额度 — 请等待卡片加载',
      title: '下月套餐估算', open: '📈 下月套餐估算', back: '← 返回', refresh: '重新计算',
      disclaimer: '根据本机记录的实际用量估算，不构成财务建议。价格为大致标价（美元，截至 {asOf}），请以服务商为准。使用时间越长越准确。',
      totals: '下月汇总', subsNow: '当前订阅费用', subsRec: '建议订阅费用', api: '按量付费 API（预测）', next: '预计合计', perMonth: '/月',
      unknownPrice: '{n} 个服务的套餐档位未知，未计入订阅合计', empty: '暂无可估算的数据 — 请等待卡片加载', conf_low: '置信度低', conf_medium: '置信度中', conf_high: '置信度高', conf_none: '',
      upgrade: '可能值得升级到 {rec}（{delta}{per}）', downgrade: '可能可以降级到 {rec}（节省约 {save}{per}）', keep: '当前套餐看起来比较合适',
      limit: '经常用到上限 — 建议考虑更高档位或分散使用', underused: '用量不到一半 — 也许可以降一档（请向服务商核实档位与价格）', fit: '看起来比较合适',
      watch: '本周有触及上限的趋势 — 再观察一两周再决定是否更换套餐',
      nodata: '数据还不够 — 请再运行几天', high: '用量偏高 — 注意别触顶',
      weeklyPeak: '峰值约为每周额度的 {p}%', weeklyHit: '最近 {n} 周中有 {hit} 周触及每周上限', shortHit: '{n} 个 5 小时周期中有 {hit} 次触及上限',
      thisWeek: '本周已用 {now}% · 预计将达 ~{proj}%', nowOnly: '本周已用 {now}%',
      spend: '本月已花费 {mtd} · 预计月底约 {proj}', budget: '建议下月预算约 {b}（留 20% 余量）', prev: '前几个月：{list}',
      balance: '余额 {bal} · 日均消耗 {burn}（约 {pm}/月）', balanceLeft: '约可再用 {d} 天 · 建议每月充值约 {t}',
      generic: '{label}：峰值约 {p}%',
      petTotal: '下个月大概要花 {n}', petUp: '{who}：可能值得升级到 {rec}', petDown: '{who}：可降级到 {rec}，约省 {save}', petKeep: '目前的套餐看起来比较合适',
    },
  };
  const L = l => (S[l] ? l : 'th');
  const fmt = (s, p) => String(s).replace(/\{(\w+)\}/g, (_, k) => (p && p[k] != null ? p[k] : ''));
  const t = (l, k, p) => fmt(S[L(l)][k] || S.th[k] || k, p);
  const money = (n, u) => (u === '¥' || u === '$' || !u ? (u || '$') : u) + Number(n).toFixed(Number(n) % 1 ? 2 : 0);
  const signed = n => (n >= 0 ? '+' : '−') + '$' + Math.abs(n).toFixed(Math.abs(n) % 1 ? 2 : 0);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function lines(l, it) {
    const out = [];
    const conf = it.confidence && it.confidence !== 'none' ? t(l, 'conf_' + it.confidence) : '';
    if (it.kind === 'quota') {
      const w = it.weekly;
      if (it.verdict === 'nodata') { out.push(t(l, 'nodata')); if (w && w.nowPct != null) out.push(t(l, 'nowOnly', { now: Math.round(w.nowPct) })); return { lines: out, conf }; }
      const head = {
        upgrade: t(l, 'upgrade', { rec: it.recommended, delta: signed(it.delta), per: t(l, 'perMonth') }),
        downgrade: t(l, 'downgrade', { rec: it.recommended, save: money(-it.delta), per: t(l, 'perMonth') }),
        keep: t(l, 'keep'), limit: t(l, 'limit'), underused: t(l, 'underused'), fit: t(l, 'fit'), watch: t(l, 'watch'),
      }[it.verdict];
      out.push(head);
      if (w && w.hit >= 1 && w.closed >= 2) out.push(t(l, 'weeklyHit', { hit: w.hit, n: w.closed }));
      else if (it.basis != null && it.confidence !== 'low') out.push(t(l, 'weeklyPeak', { p: Math.min(100, it.basis) }));
      if (w && w.nowPct != null) out.push(w.projPct != null ? t(l, 'thisWeek', { now: Math.round(w.nowPct), proj: w.projPct }) : t(l, 'nowOnly', { now: Math.round(w.nowPct) }));
      if (it.short && it.short.hit >= 1) out.push(t(l, 'shortHit', { hit: it.short.hit, n: it.short.closed }));
      return { lines: out, conf };
    }
    if (it.kind === 'spend') {
      if (it.verdict === 'nodata') { out.push(t(l, 'nodata')); return { lines: out, conf }; }
      out.push(t(l, 'spend', { mtd: money(it.mtd, it.unit), proj: money(it.projected, it.unit) }));
      out.push(t(l, 'budget', { b: money(it.suggestedBudget, it.unit) }));
      if (it.prevMonths && it.prevMonths.length) out.push(t(l, 'prev', { list: it.prevMonths.map(p => p.month + ' ' + money(p.total, it.unit)).join(' · ') }));
      return { lines: out, conf };
    }
    if (it.kind === 'balance') {
      out.push(t(l, 'balance', { bal: money(it.balance, it.unit), burn: it.burnPerDay != null ? money(it.burnPerDay, it.unit) : '–', pm: it.perMonth != null ? money(it.perMonth, it.unit) : '–' }));
      if (it.verdict === 'balance') out.push(t(l, 'balanceLeft', { d: it.daysLeft, t: money(it.suggestedTopUp, it.unit) })); else out.push(t(l, 'nodata'));
      return { lines: out, conf };
    }
    const top = it.top || {};
    out.push(t(l, it.verdict === 'limit' ? 'limit' : it.verdict === 'high' ? 'high' : 'fit'));
    for (const r of it.rows || []) out.push(t(l, 'generic', { label: r.label, p: r.p90Peak ?? r.nowPct ?? 0 }));
    return { lines: out, conf };
  }

  // fc: result of capy.forecast(); ctx: { titleOf, glyphHtml, instById }
  function render(l, fc, ctx) {
    const tt = fc.totals || {};
    let h = `<div class="sec-title">${esc(t(l, 'title'))}</div><div class="about fc-disc">${esc(t(l, 'disclaimer', { asOf: fc.asOf }))}</div>`;
    if (!fc.items.length) return h + `<div class="about">${esc(t(l, 'empty'))}</div><button class="big-btn ghost" data-back>${esc(t(l, 'back'))}</button>`;
    h += `<div class="card fc-total">
      <div class="fc-row"><span>${esc(t(l, 'subsNow'))}</span><b>${money(tt.subsNow)}${esc(t(l, 'perMonth'))}</b></div>
      <div class="fc-row"><span>${esc(t(l, 'subsRec'))}</span><b>${money(tt.subsRec)}${esc(t(l, 'perMonth'))}</b></div>
      ${tt.apiCount ? `<div class="fc-row"><span>${esc(t(l, 'api'))}</span><b>~${money(tt.apiProjected)}</b></div>` : ''}
      <div class="fc-row fc-sum"><span>${esc(t(l, 'next'))}</span><b>~${money(tt.nextMonth)}</b></div>
      ${tt.subsUnknown ? `<div class="fc-note">${esc(t(l, 'unknownPrice', { n: tt.subsUnknown }))}</div>` : ''}
    </div>`;
    for (const it of fc.items) {
      const inst = ctx.instById(it.id); if (!inst) continue;
      const r = lines(l, it);
      const cls = it.verdict === 'upgrade' || it.verdict === 'limit' ? 'is-bad' : '';
      const tier = it.currentTier ? `${esc(it.currentTier)}${it.currentPrice != null ? ' · ' + money(it.currentPrice) : ''}` : esc(it.plan || '');
      h += `<div class="card fc-card ${cls}" style="--svc:${esc(ctx.color(inst))}">
        <div class="fc-head">${ctx.glyphHtml(inst)}<div class="fc-name">${esc(ctx.titleOf(inst))}<span>${tier}</span></div>${r.conf ? `<em class="fc-conf">${esc(r.conf)}</em>` : ''}</div>
        ${r.lines.map((x, i) => `<div class="fc-line${i === 0 ? ' fc-main' : ''}">${esc(x)}</div>`).join('')}
      </div>`;
    }
    return h + `<div class="btn-row"><button class="big-btn ghost" data-back>${esc(t(l, 'back'))}</button><button class="big-btn ghost" data-fc-refresh>${esc(t(l, 'refresh'))}</button></div>`;
  }

  // one short sentence for the pet (or null)
  function petLine(l, fc, titleOf) {
    if (!fc || !fc.items || !fc.items.length) return null;
    const pick = fc.items.filter(i => i.kind === 'quota' && (i.verdict === 'upgrade' || i.verdict === 'downgrade') && i.confidence !== 'low')[0];
    if (pick) return t(l, pick.verdict === 'upgrade' ? 'petUp' : 'petDown', { who: titleOf(pick), rec: pick.recommended, save: money(-(pick.delta || 0)) });
    if (fc.totals && fc.totals.nextMonth > 0) return t(l, 'petTotal', { n: money(fc.totals.nextMonth) });
    return null;
  }

  window.FU = { render, petLine, t };
})();
