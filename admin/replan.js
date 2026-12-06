// 已开课的课：按当前设定（星期 / 全局假期 / 照常上课 / 休讲日）重排「今天以后」的回次
// 回数不变，每一回的内容、老师、作业都跟着原来的那一回走，只换日期。
//   单门课：编辑课程弹窗里的单回明细（只改表格，按「保存」才写库）
//   多门课：课程统合里勾选几门，预览按课分开列，确认后直接写库
// 不动的回次：已经上过的（今天以前）、休讲的、有出席记录的；单独调整过的默认保留，预览里可以改成一起重排。
// 依赖：shared/constants.js（courseScan）、shared/course-confirm.js（ccOverlay / CC_BOX / ccMD / ccEsc）、admin/courses.js、admin/series.js（serQueueCoord / serFlushCoord）

let RP = null;   // 当前预览的状态：{ mode:'form'|'batch', items:[{course, sessions, frame, rows?}], includeManual, off:Set(courseId) }

function rpHasAtt(id) { return !!id && cachedSessionRecords.some(r => r.session_id === id && r.attendance); }

// 一门课的重排方案。sessions：[{id, session_number, session_date, is_cancelled, orig_date, orig_time_range, _manual}]；frame：{weekdays, skip_dates, holiday_except}
// 返回 { moves:[{s, num, from, to, manual}], same, past, off, att, manual:[s], err }
function rpPlan(sessions, frame, includeManual) {
  const today = acToday(), out = { moves: [], same: 0, past: 0, off: 0, att: 0, manual: [], err: '' };
  const movable = [], protect = new Set();
  sessions.forEach(s => {
    if (s.is_cancelled) { out.off++; return; }
    if (!s.session_date || s.session_date < today) { out.past++; return; }
    if (rpHasAtt(s.id)) { out.att++; protect.add(s.session_date); return; }
    const manual = !!(s.orig_date || s.orig_time_range || s._manual);
    if (manual) { out.manual.push(s); if (!includeManual) { protect.add(s.session_date); return; } }
    movable.push(s);
  });
  if (!movable.length) return out;
  if (!frame.weekdays) { out.err = '这门课没有设星期，没法排'; return out; }
  const sc = courseScan({ first_session_date: today, weekdays: frame.weekdays, skip_dates: frame.skip_dates || '', holiday_except: frame.holiday_except || '' }, { total: movable.length + protect.size });
  const targets = sc.dates.filter(d => !protect.has(d)).slice(0, movable.length);
  if (targets.length < movable.length) { out.err = '按这个星期排不出足够的上课日，请检查星期设置'; return out; }
  movable.sort((a, b) => (a.session_date || '').localeCompare(b.session_date || '') || ((parseInt(a.session_number) || 0) - (parseInt(b.session_number) || 0)));
  movable.forEach((s, i) => {
    if (targets[i] === s.session_date) out.same++;
    else out.moves.push({ s, num: s.session_number, from: s.session_date, to: targets[i], manual: !!(s.orig_date || s.orig_time_range || s._manual) });
  });
  return out;
}

// 写库 / 改表格的顺序：不能先把一回挪到「另一回现在还占着的那天」，否则中间会出现同一天两回（数据库会拦）。
// 谁的目标日期没被其他待挪的回占着，谁先挪；排不出（互相换）就按原顺序放最后。
function rpOrder(moves) {
  const rest = moves.slice(), out = [];
  while (rest.length) {
    const i = rest.findIndex(m => !rest.some(o => o !== m && o.from === m.to));
    if (i < 0) { out.push(...rest); break; }
    out.push(rest.splice(i, 1)[0]);
  }
  return out;
}
// 保存单回明细时用：没改日期的先写，改了日期的按上面的顺序写，新增行最后
function rpOrderRows(rows, existingMap) {
  const keep = [], mv = [], news = [];
  rows.forEach(r => {
    const s = r.id && existingMap[r.id];
    if (!s) news.push(r);
    else if (r.date && s.session_date && r.date !== s.session_date) mv.push({ r, from: s.session_date, to: r.date });
    else keep.push(r);
  });
  return keep.concat(rpOrder(mv).map(m => m.r), news);
}

// ── 预览窗口 ──
function rpItemHtml(it, plan, off) {
  const c = it.course, e = ccEsc;
  const still = [];
  if (plan.past) still.push(`已上过 ${plan.past} 回`);
  if (plan.off) still.push(`休讲 ${plan.off} 回`);
  if (plan.att) still.push(`有出席记录 ${plan.att} 回`);
  if (plan.manual.length && !RP.includeManual) still.push(`单独调整过 ${plan.manual.length} 回（保留）`);
  const head = RP.mode === 'batch'
    ? `<div style="display:flex;align-items:center;gap:8px;margin-bottom:3px"><span class="filter-chip${off ? '' : ' active'}" onclick="rpToggleCourse('${e(c.id)}')" style="cursor:pointer;font-size:11px;padding:2px 10px">${off ? '不重排' : '重排'}</span><b>${e(c.name || '')}</b><span style="color:var(--text-3,#999)">${e(c.period || '')}</span></div>`
    : '';
  let body;
  if (plan.err) body = `<div style="color:#a02010">${e(plan.err)}</div>`;
  else if (!plan.moves.length) body = `<div style="color:var(--text-3,#999)">已经是按当前设定排好的，不用动</div>`;
  else body = `<div style="line-height:1.9">${plan.moves.map(m => `<span style="white-space:nowrap;margin-right:10px">第 ${e(m.num || '?')} 回 ${e(ccMD(m.from))} → <b>${e(ccMD(m.to))}</b></span>`).join('')}</div>`;
  return `<div style="padding:8px 0;border-bottom:1px solid var(--border,#e2ded6);${off ? 'opacity:.5' : ''}">${head}${body}${still.length ? `<div style="font-size:11px;color:var(--text-3,#999);margin-top:2px">不动：${e(still.join('、'))}</div>` : ''}</div>`;
}
function rpRender() {
  if (!RP) return;
  const ov = ccOverlay('rpOv'), e = ccEsc;
  const plans = RP.items.map(it => ({ it, plan: rpPlan(it.sessions, it.frame, RP.includeManual) }));
  const nManual = plans.reduce((n, p) => n + p.plan.manual.length, 0);
  const active = plans.filter(p => !RP.off.has(p.it.course.id) && !p.plan.err && p.plan.moves.length);
  const nMoves = active.reduce((n, p) => n + p.plan.moves.length, 0);
  RP.plans = plans;
  ov.innerHTML = `<div style="${CC_BOX}">
    <div style="padding:14px 18px;border-bottom:1px solid var(--border,#e2ded6);font-size:15px;font-weight:600">${RP.mode === 'batch' ? `按当前设定重排今天以后的回次（${RP.items.length} 门课）` : `按当前设定重排今天以后的回次`}</div>
    <div style="padding:10px 18px;overflow:auto;flex:1">
      <div style="font-size:11px;color:var(--text-2,#555);line-height:1.7;margin-bottom:6px">只改日期，回数不变；每一回的内容、老师、作业跟着原来的回次走。按现在的星期、全局假期、休讲日和「照常上课」设置从今天（${e(ccMD(acToday()))}）起重新排。</div>
      ${nManual ? `<div style="margin-bottom:6px"><span class="filter-chip${RP.includeManual ? ' active' : ''}" onclick="rpToggleManual()" style="cursor:pointer;font-size:11px;padding:3px 10px">单独调整过的回次也一起重排（${nManual} 回）</span></div>` : ''}
      ${plans.map(p => rpItemHtml(p.it, p.plan, RP.off.has(p.it.course.id))).join('')}
    </div>
    <div style="padding:10px 18px;border-top:1px solid var(--border,#e2ded6);display:flex;gap:8px;justify-content:flex-end;align-items:center">
      <span style="flex:1;font-size:11px;color:var(--text-3,#999)">${nMoves ? `共 ${active.length} 门课、${nMoves} 回会改日期` : '没有要改的回次'}${RP.mode === 'form' ? '；改完要按「保存」才写入' : ''}</span>
      <button type="button" class="btn btn-outline btn-sm" onclick="rpClose()" style="padding:6px 16px;cursor:pointer">取消</button>
      <button type="button" class="btn btn-primary btn-sm" id="rpOk" onclick="rpConfirm()" ${nMoves ? '' : 'disabled'} style="padding:6px 16px;cursor:pointer">${RP.mode === 'batch' ? '确认重排' : '套用到明细'}</button>
    </div></div>`;
}
function rpClose() { const o = document.getElementById('rpOv'); if (o) o.remove(); RP = null; }
function rpToggleManual() { if (!RP) return; RP.includeManual = !RP.includeManual; rpRender(); }
function rpToggleCourse(id) { if (!RP) return; if (RP.off.has(id)) RP.off.delete(id); else RP.off.add(id); rpRender(); }

// ── 单门课：编辑弹窗里的单回明细（只改表格）──
function rpFormSessions() {
  const out = [];
  document.querySelectorAll('#ac_details_body tr').forEach(tr => {
    const inp = tr.querySelectorAll('input'); if (!inp[1]) return;
    const db = tr.dataset.id ? cachedSessions.find(x => x.id === tr.dataset.id) : null;
    const num = inp[0].value.trim(), off = num === '休讲' || inp[3].value.trim() === '休讲';
    out.push({ id: tr.dataset.id || '', session_number: num, session_date: inp[1].value, is_cancelled: off || !!(db && db.is_cancelled),
      orig_date: db && db.orig_date, orig_time_range: db && db.orig_time_range, _manual: tr.dataset.manual === '1', _tr: tr });
  });
  return out;
}
function rpFormOpen() {
  const c = acEditingCourse();
  if (!c || acPhase !== 2) { alert('这个按钮只用于已经开课的课。还没开课的课，改上面的设置，单回会自动跟着排'); return; }
  const f = acFrame();
  if (!f.weekdays) { alert('请先选星期'); return; }
  RP = { mode: 'form', items: [{ course: c, sessions: rpFormSessions(), frame: f }], includeManual: false, off: new Set() };
  rpRender();
}
function rpFormApply() {
  const p = RP.plans[0].plan; let n = 0;
  p.moves.forEach(m => {
    const tr = m.s._tr; if (!tr) return;
    const inp = tr.querySelectorAll('input');
    inp[1].value = m.to; tr.dataset.manual = ''; tr.dataset.dframe = '1';
    if (m.s.orig_date || m.s.orig_time_range) tr.dataset.rpclear = '1';   // 单独调整的记录一起清掉（保存时处理）
    n++;
  });
  rpClose();
  const ds = rpFormSessions().filter(s => !s.is_cancelled && s.session_date).map(s => s.session_date).sort();
  const lastEl = document.getElementById('ac_last_date'); if (lastEl && ds.length) lastEl.value = ds[ds.length - 1];
  acRangeRefresh(); acPhaseAlerts();
  acAlertSet('replan', `已按当前设定重排 ${n} 回，请核对后按「保存」才写入。`, 'orange');
}

// ── 多门课：课程统合里勾选的课，直接写库 ──
function rpBatchOpen() {
  const vis = new Set(cleanupLastFiltered.map(c => c.id));
  const ids = [...cleanupSelected].filter(id => vis.has(id));
  if (!ids.length) { alert('请先在列表里勾选要重排的课程'); return; }
  const items = [], skipped = [];
  ids.forEach(id => {
    const c = cachedCourses.find(x => x.id === id); if (!c) return;
    if (c.series_id) { skipped.push(`${c.name}（系列课，请在系列里调整）`); return; }
    const sessions = cachedSessions.filter(s => s.course_id === id);
    if (!sessions.length) { skipped.push(`${c.name}（没有单回）`); return; }
    items.push({ course: c, sessions, frame: { weekdays: c.weekdays || '', skip_dates: c.skip_dates || '', holiday_except: c.holiday_except || '' } });
  });
  if (!items.length) { alert('选中的课里没有可以重排的：\n' + skipped.join('\n')); return; }
  RP = { mode: 'batch', items, includeManual: false, off: new Set(), skipped };
  rpRender();
  if (skipped.length) {
    const body = document.querySelector('#rpOv div[style*="overflow:auto"]');
    if (body) body.insertAdjacentHTML('beforeend', `<div style="padding:8px 0;font-size:11px;color:var(--text-3,#999)">不重排：${ccEsc(skipped.join('、'))}</div>`);
  }
}
async function rpBatchApply() {
  const jobs = RP.plans.filter(p => !RP.off.has(p.it.course.id) && !p.plan.err && p.plan.moves.length);
  const okBtn = document.getElementById('rpOk'); if (okBtn) { okBtn.disabled = true; okBtn.textContent = '写入中…'; }
  let done = 0; const failed = [];
  for (const { it, plan } of jobs) {
    const c = it.course; let n = 0;
    try {
      for (const m of rpOrder(plan.moves)) {
        const s = m.s, tm = s.time_range || c.time_range || '';
        const patch = { session_date: m.to };
        if (s.orig_date || s.orig_time_range) Object.assign(patch, CS_ORIG_CLEAR);
        if (typeof serQueueCoord === 'function') serQueueCoord(c, { id: s.id, num: s.session_number, from: { date: m.from, time: tm, cancelled: false }, to: { date: m.to, time: tm, cancelled: false } });
        await sb(`/rest/v1/course_sessions?id=eq.${encodeURIComponent(s.id)}`, 'PATCH', patch);
        Object.assign(s, patch); n++;
      }
      const ds = cachedSessions.filter(x => x.course_id === c.id && !x.is_cancelled).map(x => x.session_date).sort();
      if (ds.length && ds[ds.length - 1] !== c.end_date) { await sb(`/rest/v1/courses?id=eq.${encodeURIComponent(c.id)}`, 'PATCH', { end_date: ds[ds.length - 1] }); c.end_date = ds[ds.length - 1]; }
      done += n;
    } catch (er) { failed.push(`${c.name}（已改 ${n} 回后出错：${er.message}）`); }
  }
  rpClose();
  if (typeof serFlushCoord === 'function') { try { await serFlushCoord(); } catch (e) { console.warn(e); } }
  renderCourseCleanupPage(document.getElementById('mainContent'));
  acShowNotice(`已按当前设定重排 ${jobs.length - failed.length} 门课、${done} 回的日期。` + (failed.length ? `以下课没改完，请到课程安排里检查：${failed.join('；')}` : ''));
}

function rpConfirm() {
  if (!RP) return;
  if (RP.mode === 'form') rpFormApply(); else rpBatchApply();
}
