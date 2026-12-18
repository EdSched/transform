// ══════════════════════════════════
// attendance-detail.js — 学生整期出席详情（管理端 / 老师端共用，一个组件）
// 入口：①出席状况页顶部选学生 / 点矩阵里的姓名（admin/attendance.js）②学生情报里的「出席汇总」按钮（asdOpen，弹窗）
// 内容：起算日（可编辑）→ 整体汇总 → 按期分组（期 → 课程 → 每次课明细）→ 月度出席
// 统计口径全部来自 shared/monthly-report.js 的 attStatCalc / smsCalc（不在这里另算）
// 依赖：shared/supabase.js、shared/constants.js、shared/monthly-report.js
// ══════════════════════════════════

const ASD_STATE = {};   // 容器 id → { stu, ctx, openCourses:{}, closedPeriods:{}, ym, opts }
let asdMonthYm = '';

function asdEsc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
const asdLabel = { pre: '报名前', future: '未上课', untaken: '未点名', ok: '出席', late: '迟到', leave: '请假', absent: '缺席', none: '未记录' };
const asdColor = { ok: '#1a6d3a', late: '#8a6d10', leave: '#5a6a7a', absent: '#c0392b', none: '#9a9590', untaken: '#9a9590', future: '#bbb', pre: '#bbb' };

// 谁能改正式上课日：管理端 = 能进学生档案页的人；老师端 = 有「档案修改」权限的老师
function asdCanEdit() {
  try {
    if (typeof mgrPageAllowed === 'function') return !!mgrPageAllowed('students');
    if (typeof teacherData !== 'undefined' && teacherData && teacherData.permissions) return (teacherData.permissions.student_mgmt_items || []).includes('profile_edit');
  } catch (e) { /* 取不到权限就不给编辑 */ }
  return false;
}

async function asdLoadStudent(sid) {
  const rows = await sb(`/rest/v1/students?id=eq.${encodeURIComponent(sid)}&select=*`, 'GET', null, { cache: 'no-store' }).catch(() => []);
  return (rows && rows[0]) || null;
}

// 渲染到容器 boxId；opts.onChange：改完上课日后的回调（刷新别处）
async function asdRender(boxId, sid, opts) {
  const box = document.getElementById(boxId); if (!box) return;
  box.innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:16px">加载中…</div>';
  try {
    const stu = await asdLoadStudent(sid);
    if (!stu) { box.innerHTML = '<div style="font-size:12px;color:var(--danger);padding:16px">未找到该学生</div>'; return; }
    const ctx = await smsLoad('');
    ASD_STATE[boxId] = { stu, ctx, sid, openCourses: {}, closedPeriods: {}, opts: opts || {} };
    asdDraw(boxId);
  } catch (e) {
    box.innerHTML = `<div style="font-size:12px;color:var(--danger);padding:16px">出席统计加载失败：${asdEsc((e && e.message) || e)}</div>`;
  }
}

function asdStatRow(st) {
  const td = (v, extra) => `<td style="text-align:center;font-size:12px;padding:6px${extra || ''}">${v}</td>`;
  return td(st.held) + td(st.present) + td(st.late) + td(st.absentRec) + td(st.leave) + td(st.none) + td(st.rate == null ? '—' : st.rate + '%', ';font-weight:600');
}
function asdTotalCells(st) {
  const cells = [['应到', st.held], ['出席', st.present], ['迟到', st.late], ['缺席', st.absentRec], ['请假', st.leave], ['未记录', st.none], ['出席率', st.rate == null ? '—' : st.rate + '%']];
  return `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(70px,1fr));gap:8px">${cells.map(([l, v]) => `<div style="background:var(--bg);border:1px solid var(--border-light);border-radius:6px;padding:8px 6px;text-align:center"><div style="font-size:16px;font-weight:700;color:var(--accent,#b8953a)">${v}</div><div style="font-size:10px;color:var(--text-3);margin-top:2px">${l}</div></div>`).join('')}</div>`;
}

function asdDraw(boxId) {
  const S = ASD_STATE[boxId], box = document.getElementById(boxId); if (!S || !box) return;
  const { stu, ctx } = S;
  const info = studentStartInfo(stu);
  const srcLabel = info.source === 'manual' ? '手动设定' : info.source === 'signup' ? '报名日 / 签约日' : '';
  const canEdit = asdCanEdit();
  const startFuture = !!info.date && info.date > jstToday();
  const daysTo = startFuture ? Math.round((new Date(info.date + 'T00:00:00Z') - new Date(jstToday() + 'T00:00:00Z')) / 86400000) : 0;
  const editBtn = canEdit ? `<button class="btn btn-outline btn-sm" onclick="asdEditStart('${boxId}')">编辑上课日期</button>` : '';

  // 本学生所有必修课次 → 按课程 → 按期
  const sess = smsStudentSessions(stu, ctx);
  const total = smsCalc(stu, sess, ctx);
  const byCourse = {};
  sess.forEach(se => { (byCourse[String(se.course_id)] = byCourse[String(se.course_id)] || []).push(se); });
  const today = jstToday(), startD = info.date || '';
  const periods = {};   // 期名 → { key, first, courses[] }
  Object.entries(byCourse).forEach(([cid, list]) => {
    const c = ctx.courseById[cid];
    const key = c ? periodKeyOf(c) : '未分期';
    const g = periods[key] = periods[key] || { key, first: '', list: [], courses: [] };
    const first = (c && c.first_session_date) || (list[0] && list[0].session_date) || '';
    if (first > g.first) g.first = first;
    // 状态由「今天」「起算日」「课次日期」推导：无需记录 / 未开课 / 已开课
    const dates = list.map(x => String(x.session_date || '')).filter(Boolean).sort();
    const lastD = dates[dates.length - 1] || '';
    const firstAfter = dates.find(d => !startD || d >= startD) || '';
    const st = smsCalc(stu, list, ctx);
    if (startD && lastD && lastD < startD) return;   // 无需记录：整门课在起算日之前结束，不显示
    const notStarted = !!firstAfter && firstAfter > today;
    g.list = g.list.concat(list);
    g.courses.push({ cid, name: list[0].course_name || (c && c.name) || '', first, st, notStarted, firstAfter, list });
  });
  Object.keys(periods).forEach(k => { if (!periods[k].courses.length) delete periods[k]; });   // 期下全是无需记录 → 整期不显示
  const plist = Object.values(periods).sort((a, b) => b.first.localeCompare(a.first));   // 最近的期在前
  plist.forEach(g => {
    const started = g.courses.filter(c => !c.notStarted);
    g.allNotStarted = !started.length;
    g.st = smsCalc(stu, started.reduce((a, c) => a.concat(c.list), []), ctx);   // 期标题只汇总已开课课程
    g.courses.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  });

  const head = `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px">
      <div style="font-size:15px;font-weight:600">${asdEsc(stu.name)}</div>
      <div style="font-size:12px;color:var(--text-2)">${info.date ? `正式上课日：<b>${info.date}</b>（来源：${srcLabel}）` : ''}${startFuture ? ' <span style="background:#eee;color:#777;border-radius:3px;padding:1px 7px;font-size:11px;margin-left:4px">未开始上课</span>' : ''}</div>
      <div style="margin-left:auto">${editBtn}</div>
    </div>
    ${info.date ? '' : `<div style="background:#fff4e0;border:1px solid #e8c47a;color:#8a5a00;border-radius:4px;padding:8px 12px;font-size:12px;margin-bottom:12px">未设定上课日，暂按所在班级首节课计算${canEdit ? '。<a href="javascript:void(0)" onclick="asdEditStart(\'' + boxId + '\')" style="color:#8a5a00;font-weight:600">点这里设定</a>' : ''}</div>`}`;

  const th = 'style="text-align:center;font-size:10px;color:var(--text-3);font-weight:500;padding:4px 6px"';
  const periodHtml = plist.length ? plist.map(g => {
    const closed = S.closedPeriods[g.key] !== undefined ? S.closedPeriods[g.key] : (g.allNotStarted || g !== (plist.find(x => !x.allNotStarted) || plist[0]));   // 默认只展开最近的一期
    const rows = g.courses.map(c => {
      const open = !!S.openCourses[c.cid];
      if (c.notStarted) return `<tr style="border-top:1px solid var(--border-light)"><td style="padding:6px 10px;font-size:12px;font-weight:600">${asdEsc(c.name)}</td><td colspan="7" style="padding:6px;font-size:12px"><span style="background:#eee;color:#777;border-radius:3px;padding:1px 7px;font-size:11px">未开课</span> <span style="color:var(--text-3);font-size:11px">首课 ${asdEsc(c.firstAfter)}</span></td></tr>`;
      if (!c.st.held) return `<tr style="border-top:1px solid var(--border-light)"><td style="padding:6px 10px;font-size:12px;font-weight:600">${asdEsc(c.name)}</td><td colspan="7" style="padding:6px;font-size:12px;color:var(--text-3)">暂无已上课次</td></tr>`;
      const detail = open ? `<tr><td colspan="8" style="padding:4px 10px 10px;background:var(--bg)">${asdMarksHtml(c.st)}</td></tr>` : '';
      return `<tr onclick="asdToggleCourse('${boxId}','${asdEsc(c.cid)}')" style="cursor:pointer;border-top:1px solid var(--border-light)">
        <td style="padding:6px 10px;font-size:12px;font-weight:600">${open ? '▾' : '▸'} ${asdEsc(c.name)}</td>${asdStatRow(c.st)}</tr>${detail}`;
    }).join('');
    return `<div style="border:1px solid var(--border);border-radius:4px;margin-bottom:10px;overflow:hidden;background:var(--surface)">
      <div onclick="asdTogglePeriod('${boxId}','${asdEsc(g.key)}')" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:8px 12px;background:var(--bg);cursor:pointer">
        <span style="font-size:13px;font-weight:600">${closed ? '▸' : '▾'} ${asdEsc(g.key)}</span>
        ${g.allNotStarted ? '<span style="margin-left:auto;background:#eee;color:#777;border-radius:3px;padding:1px 7px;font-size:11px">未开课</span>' : `<span style="font-size:11px;color:var(--text-2)">应到 ${g.st.held} · 出席 ${g.st.present} · 迟到 ${g.st.late} · 缺席 ${g.st.absentRec} · 请假 ${g.st.leave} · 未记录 ${g.st.none}</span>
        <span style="font-size:12px;font-weight:600;margin-left:auto;color:${g.st.rate == null ? 'var(--text-3)' : g.st.rate >= 80 ? 'var(--ok)' : g.st.rate >= 60 ? 'var(--warn)' : 'var(--danger)'}">出席率 ${g.st.rate == null ? '—' : g.st.rate + '%'}</span>`}
      </div>
      ${closed ? '' : `<div class="table-scroll"><table style="width:100%;border-collapse:collapse;min-width:480px"><thead><tr><th style="text-align:left;font-size:10px;color:var(--text-3);font-weight:500;padding:4px 10px">课程</th><th ${th}>应到</th><th ${th}>出席</th><th ${th}>迟到</th><th ${th}>缺席</th><th ${th}>请假</th><th ${th}>未记录</th><th ${th}>出席率</th></tr></thead><tbody>${rows}</tbody></table></div>`}
    </div>`;
  }).join('') : '<div style="font-size:12px;color:var(--text-3);padding:8px 0">没有课程出席数据（统计从 ' + SMS_START + ' 起）</div>';

  box.innerHTML = `${head}
    <div style="font-size:10px;color:var(--text-3);letter-spacing:.05em;margin-bottom:6px">整体汇总（起算日到今天，全部必修课程合计）</div>
    ${total.held > 0 ? asdTotalCells(total) : `<div style="font-size:12px;color:var(--text-2);background:var(--bg);border:1px solid var(--border-light);border-radius:6px;padding:10px 12px">${startFuture ? `尚未开始上课（正式上课日 ${info.date}，还有 ${daysTo} 天）` : '已开始上课，暂无已上课次'}</div>`}
    ${total.untaken ? `<div style="font-size:10px;color:var(--text-3);margin-top:4px">另有 ${total.untaken} 回全班都没有记录（老师未点名），不计入应到</div>` : ''}
    <div style="font-size:10px;color:var(--text-3);letter-spacing:.05em;margin:16px 0 6px">按期分组（点期标题折叠，点课程行看每次课）</div>
    ${periodHtml}
    <div style="font-size:10px;color:var(--text-3);margin:-2px 0 0">出席率 = (出席 + 迟到) ÷ (应到 − 请假)；未记录算没出席；出席记录从 ${info.date && info.date > SMS_START ? info.date : SMS_START} 起统计；选修课不计入</div>
    <div style="display:flex;align-items:center;gap:10px;margin:18px 0 8px"><div style="font-size:10px;color:var(--text-3);letter-spacing:.05em">月度出席</div>
      <input type="month" id="${boxId}_ym" value="${asdMonthYm || localDateStr().slice(0, 7)}" onchange="asdMonthYm=this.value;asdDrawMonth('${boxId}')" style="font-size:12px;padding:3px 6px;border:1px solid var(--border);border-radius:4px"></div>
    <div id="${boxId}_month"></div>`;
  asdDrawMonth(boxId);
}

// 每次课明细：日期 + 状态 + 是否交作业
function asdMarksHtml(st) {
  const ms = st.marks.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!ms.length) return '<div style="font-size:11px;color:var(--text-3)">没有课次</div>';
  return `<table style="width:100%;border-collapse:collapse;font-size:11px">${ms.map(m => `<tr style="border-bottom:1px solid var(--border-light)">
    <td style="padding:3px 6px;width:90px">${asdEsc(m.date)}</td><td style="padding:3px 6px;width:50px;color:var(--text-3)">${m.no ? '第' + asdEsc(m.no) + '回' : ''}</td>
    <td style="padding:3px 6px;color:${asdColor[m.mark] || '#333'};font-weight:${m.mark === 'ok' || m.mark === 'late' || m.mark === 'absent' ? 600 : 400}">${asdLabel[m.mark] || m.mark}</td>
    <td style="padding:3px 6px;color:${m.hw === 'done' ? 'var(--ok)' : m.hw === 'todo' ? 'var(--warn)' : 'var(--text-3)'}">${m.hw === 'done' ? '已交作业' : m.hw === 'todo' ? '未交作业' : ''}</td></tr>`).join('')}</table>`;
}

// 月度出席：直接复用月度学习情况的统计块（mrStatCells / mrCoursesHtml），口径同一套
async function asdDrawMonth(boxId) {
  const S = ASD_STATE[boxId], el = document.getElementById(boxId + '_month'); if (!S || !el) return;
  const ym = (document.getElementById(boxId + '_ym') || {}).value || localDateStr().slice(0, 7);
  const sd = studentStartDate(S.stu);
  if (sd && ym < sd.slice(0, 7)) { el.innerHTML = '<div style="font-size:12px;color:var(--text-3);padding:6px 0">该月在正式上课日之前，无需记录</div>'; return; }
  el.innerHTML = '<div style="font-size:11px;color:var(--text-3)">加载中…</div>';
  try {
    const st = studentMonthStats(S.stu, await smsLoad(ym));
    el.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(90px,1fr));gap:8px;margin-bottom:12px">${mrStatCells(st, S.stu).filter(c => !/作业/.test(c[0]) && c[0] !== '交作业').map(([l, v]) => `<div style="background:var(--bg);border:1px solid var(--border-light);border-radius:6px;padding:8px 10px;text-align:center"><div style="font-size:15px;font-weight:700;color:var(--accent,#b8953a)">${v}</div><div style="font-size:10px;color:var(--text-3);margin-top:2px">${l}</div></div>`).join('')}</div>
      ${st.untaken ? `<div style="font-size:10px;color:var(--text-3);margin:-6px 0 8px">未点名 ${st.untaken} 回（没点名的课不算进出勤率）</div>` : ''}
      ${mrCoursesHtml(st, S.stu)}`;
  } catch (e) { el.innerHTML = `<div style="font-size:11px;color:var(--danger)">月度出席加载失败：${asdEsc((e && e.message) || e)}</div>`; }
}

function asdToggleCourse(boxId, cid) { const S = ASD_STATE[boxId]; if (!S) return; S.openCourses[cid] = !S.openCourses[cid]; asdDraw(boxId); }
function asdTogglePeriod(boxId, key) {
  const S = ASD_STATE[boxId]; if (!S) return;
  const cur = S.closedPeriods[key] !== undefined ? S.closedPeriods[key] : !asdIsFirstPeriod(boxId, key);   // 当前是不是折叠的
  S.closedPeriods[key] = !cur;
  asdDraw(boxId);
}
// 最近的一期（默认展开的那期）
function asdIsFirstPeriod(boxId, key) {
  const S = ASD_STATE[boxId];
  let best = '', bestFirst = '';
  smsStudentSessions(S.stu, S.ctx).forEach(se => { const c = S.ctx.courseById[String(se.course_id)]; const k = c ? periodKeyOf(c) : '未分期'; const f = (c && c.first_session_date) || se.session_date || ''; if (f > bestFirst) { bestFirst = f; best = k; } });
  return key === best;
}

// ── 编辑正式上课日 ──
function asdEditStart(boxId) {
  const S = ASD_STATE[boxId]; if (!S) return;
  const info = studentStartInfo(S.stu);
  let ov = document.getElementById('asdEditOv'); if (ov) ov.remove();
  ov = document.createElement('div'); ov.id = 'asdEditOv';
  ov.style.cssText = 'position:fixed;inset:0;z-index:1200;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center';
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  ov.innerHTML = `<div style="background:var(--surface);border-radius:6px;padding:18px 20px;width:340px;max-width:92vw">
    <div style="font-size:14px;font-weight:600;margin-bottom:4px">编辑上课日期 · ${asdEsc(S.stu.name)}</div>
    <div style="font-size:11px;color:var(--text-3);margin-bottom:10px">这天之前的课次不计入出席统计。优先级：手动设定 &gt; 报名日（签约日）。</div>
    <input type="date" id="asdEditDate" value="${asdEsc(S.stu.formal_start_date ? String(S.stu.formal_start_date).slice(0, 10) : info.date)}" style="width:100%;font-size:13px;padding:7px 8px;border:1px solid var(--border);border-radius:4px;box-sizing:border-box">
    <div id="asdEditErr" style="font-size:11px;color:var(--danger);margin-top:6px"></div>
    <div style="display:flex;gap:8px;margin-top:12px;justify-content:flex-end">
      <button class="btn btn-outline btn-sm" onclick="document.getElementById('asdEditOv').remove()">取消</button>
      <button class="btn btn-outline btn-sm" onclick="asdSaveStart('${boxId}',true)">恢复默认</button>
      <button class="btn btn-sm" style="background:var(--accent,#b8953a);color:#fff;border:none" onclick="asdSaveStart('${boxId}',false)">保存</button>
    </div></div>`;
  document.body.appendChild(ov);
}
async function asdSaveStart(boxId, reset) {
  const S = ASD_STATE[boxId]; if (!S) return;
  const err = document.getElementById('asdEditErr');
  const v = reset ? null : (document.getElementById('asdEditDate').value || '');
  if (!reset && !v) { err.textContent = '请选择日期，或点「恢复默认」'; return; }
  try {
    await sb(`/rest/v1/students?id=eq.${encodeURIComponent(S.stu.id)}`, 'PATCH', { formal_start_date: v });
  } catch (e) {
    err.textContent = '保存失败：' + ((e && e.message) || e) + (/formal_start_date/.test((e && e.message) || '') ? '（需要先执行 seed/students_formal_start_date.sql）' : '');
    return;
  }
  S.stu.formal_start_date = v;
  // 把别处缓存的学生同步，矩阵 / 月度等统计马上按新日期重算
  const sync = list => (list || []).forEach(x => { if (String(x.id) === String(S.stu.id)) x.formal_start_date = v; });
  try { if (typeof cachedStudents !== 'undefined') sync(cachedStudents); } catch (e) { /* 老师端没有 */ }
  try { if (typeof tmData !== 'undefined' && tmData) sync(tmData.students); } catch (e) { /* 没有就算了 */ }
  const ov = document.getElementById('asdEditOv'); if (ov) ov.remove();
  asdDraw(boxId);
  if (S.opts && typeof S.opts.onChange === 'function') S.opts.onChange();
}

// ── 弹窗入口：学生情报里的「出席汇总」 ──
function asdOpen(sid) {
  let ov = document.getElementById('asdOverlay'); if (ov) ov.remove();
  ov = document.createElement('div'); ov.id = 'asdOverlay';
  ov.style.cssText = 'position:fixed;inset:0;z-index:1100;background:rgba(0,0,0,.4);display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:24px';
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  ov.innerHTML = `<div style="background:var(--surface);border-radius:8px;padding:18px 22px;width:min(780px,96vw);margin:auto">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><div style="font-size:14px;font-weight:600">出席汇总</div><button class="btn btn-outline btn-sm" onclick="document.getElementById('asdOverlay').remove()">关闭</button></div>
    <div id="asdModalBox"></div></div>`;
  document.body.appendChild(ov);
  asdRender('asdModalBox', sid, { onChange: () => { if (typeof curPage !== 'undefined' && curPage === 'attendance' && typeof renderAttendancePage === 'function') renderAttendancePage(document.getElementById('mainContent')); } });
}
