// 兜底：若 shared/constants.js 尚未更新到含 schoolLevelHtml，就地补一个，避免整页卡「加载中」
if (typeof window !== "undefined" && typeof window.schoolLevelHtml !== "function") {
  window.schoolLevelHtml = function (lv) { var m = ({1:{t:"冲刺",c:"#c0392b"},2:{t:"匹配",c:"#b8860b"},3:{t:"保底",c:"#2a7a3a"}})[lv]; return m ? "<span style=\"color:" + m.c + ";font-weight:600\">" + m.t + "</span>" : ""; };
}
// ══════════════════════════════════
// 学习记录独立页面 study.js
// ══════════════════════════════════

const STUDY_STORAGE_KEY = STUDENT_LOGIN_STORAGE_KEY;   // 与面谈预约页共用（定义在 shared/supabase.js）
const STUDY_DAYS = STUDENT_LOGIN_DAYS;

let studyStudent = null;
let studyTab = 'schools';
let studyPubMap = {};   // 老师真名 → 对外名称（学生看到的老师名一律走它）
let studyData = { timeline:[], schoolPlans:[], planDraft:null, sharedLists:[], sharedSchools:[], bookings:[], sessionRecs:[] };
let schoolSortBy = 'application_period'; // application_period | japanese_required | english_required
let studyProgressView = 'roadmap'; // roadmap（备考规划月份表） | timeline（进度时间线）
let studySchoolListOpen = null; // 参考学校列表展开状态：null=自动（未填志望校时展开）
let schoolFilterLang = 'all'; // all | no_english | no_japanese | no_both
let schoolSearch = '';
let schoolShown = LIST_PAGE;

const studyParams = new URLSearchParams(location.search);
const studyMajor = studyParams.get('major') || '';

// ── 初始化 ──
async function initStudy() {
  if (typeof loadMajorsFromDB === 'function') await loadMajorsFromDB();
  // ?tab=reserve 等：登录后直接打开指定标签（面谈预约链接登录后跳过来用）
  const _tab = studyParams.get('tab');
  if (_tab && ['schools','plan','materials','progress','records','reserve','homework','schedule'].includes(_tab)) studyTab = _tab;
  const wrap = document.getElementById('mainWrap');
  try {
    const raw = localStorage.getItem(STUDY_STORAGE_KEY);
    if (raw) {
      const info = JSON.parse(raw);
      if (Date.now() - info.ts < STUDY_DAYS * 86400000) {
        const say = t => { wrap.innerHTML = `<div style="text-align:center;padding:60px 20px;color:var(--text-muted);font-size:13px">⏳ ${t}</div>`; };
        const res = await studyLogin(info.name, info.code, true, say);
        if (res === true) return;
        renderStudyLogin(wrap);
        // 自动登录没完成：把姓名/查询码填回去，网络问题时提示再点一次，不误报查询码错误
        const n = document.getElementById('sl_name'), c = document.getElementById('sl_code'), e = document.getElementById('sl_error');
        if (n) n.value = info.name || ''; if (c) c.value = info.code || '';
        if (e && res === 'network') e.textContent = '网络连接不稳定，请点「查询」重试';
        return;
      }
    }
  } catch(e) {}
  renderStudyLogin(wrap);
}

function renderStudyLogin(wrap) {
  wrap.innerHTML = `
  <div style="max-width:360px;margin:40px auto;background:var(--surface);border:1px solid var(--border);border-radius:6px;padding:24px">
    <div style="font-size:15px;font-weight:600;margin-bottom:18px">学习记录查询</div>
    <div style="margin-bottom:12px">
      <label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">姓名</label>
      <input id="sl_name" placeholder="真实姓名" style="width:100%;font-size:13px;padding:8px;border:1px solid var(--border);border-radius:2px;background:var(--bg)">
    </div>
    <div style="margin-bottom:14px">
      <label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">查询码</label>
      <input id="sl_code" placeholder="查询码" style="width:100%;font-size:13px;padding:8px;border:1px solid var(--border);border-radius:2px;background:var(--bg);text-transform:uppercase" onkeydown="if(event.key==='Enter')studyLoginSubmit()">
    </div>
    <div id="sl_error" style="font-size:11px;color:var(--danger);min-height:16px;margin-bottom:10px"></div>
    <button onclick="studyLoginSubmit()" style="width:100%;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;padding:11px;font-size:13px;cursor:pointer;font-family:inherit">查询 →</button>
    <div style="font-size:10px;color:var(--text-muted);margin-top:10px;text-align:center">查询码由老师/管理员提供</div>
  </div>`;
}

async function studyLoginSubmit() {
  const name = document.getElementById('sl_name').value.trim();
  const code = document.getElementById('sl_code').value.trim().toUpperCase();
  const errEl = document.getElementById('sl_error');
  if (!name || !code) { errEl.style.color = 'var(--danger)'; errEl.textContent = '请填写姓名和查询码'; return; }
  const btn = document.querySelector('button[onclick="studyLoginSubmit()"]');
  if (btn) { btn.disabled = true; btn.style.opacity = '.6'; }
  errEl.style.color = 'var(--text-muted)';
  const res = await studyLogin(name, code, false, t => { errEl.style.color = 'var(--text-muted)'; errEl.textContent = '⏳ ' + t; });
  if (res === true) return;
  if (btn) { btn.disabled = false; btn.style.opacity = ''; }
  errEl.style.color = 'var(--danger)';
  errEl.textContent = res === 'not_found'
    ? '未找到匹配记录，请确认姓名和查询码是否正确'
    : '网络连接不稳定，账号验证未完成，请稍后再点一次「查询」（多次失败请联系老师）';
}

// 返回 true=登录成功 | 'not_found'=姓名或查询码不对 | 'network'=网络/验证未完成
async function studyLogin(name, code, silent, onStatus) {
  try {
    const r = await studentLogin(name, code, onStatus);
    if (!r.ok) return r.reason;
    studyStudent = r.student;
    try { localStorage.setItem(STUDY_STORAGE_KEY, JSON.stringify({ id: studyStudent.id, name, code, major: studyMajor, ts: Date.now() })); } catch (e) {}
    if (onStatus) onStatus('正在加载学习记录…');
    await loadStudyData();
    renderStudyMain();
    studyRemindersLoad();
    return true;
  } catch(e) { if (!silent) console.error(e); return 'network'; }
}

async function loadStudyData() {
  studyPubMap = await teacherNameMap();
  const id = studyStudent.id;
  const name = studyStudent.name;
  // 学习记录页内容绑定学生档案里的真实专业；URL 的 major 仅作后备
  // 兼容匹配：分享存的是 booking_major，学生页有 major/URL，可能是 key 或 label，
  // 因此用「学生专业 + 其romaji key + URL专业」一组候选去匹配，哪个对上都能读到（VIP 学生也能看到）。
  const _shareCands = new Set();
  [studyStudent.major, studyMajor].filter(Boolean).forEach(v => {
    _shareCands.add(v);
    if (typeof generateMajorKey === 'function') { try { const k = generateMajorKey(v); if (k) _shareCands.add(k); } catch (e) {} }
    if (typeof majorLabel === 'function') { try { const l = majorLabel(v); if (l) _shareCands.add(l); } catch (e) {} }
  });
  const _shareIn = [..._shareCands].map(m => `"${String(m).replace(/"/g, '')}"`).join(',') || '"__none__"';
  const [timeline, schoolPlans, planDraftArr, sharedLists, bookings, sessionRecs, planVersions] = await Promise.all([
    sb(`/rest/v1/student_progress_timeline?student_id=eq.${id}&select=*&order=created_at.desc`).catch(()=>[]),
    sb(`/rest/v1/student_school_plans?student_id=eq.${id}&select=*&order=level.asc`).catch(()=>[]),
    sb(`/rest/v1/student_plan_drafts?student_id=eq.${id}&select=*&order=updated_at.desc&limit=1`).catch(()=>[]),
    sb(`/rest/v1/teacher_school_shares?major=in.(${_shareIn})&select=*&order=created_at.desc&limit=3`).catch(()=>[]),
    sb(`/rest/v1/bookings?name=eq.${encodeURIComponent(name)}&status=in.("confirmed","completed")&select=*&order=slot_date.desc`).catch(()=>[]),
    sb(`/rest/v1/session_records?student_name=eq.${encodeURIComponent(name)}&select=*&order=session_date.desc`).catch(()=>[]),
    docvLoad(id, 'plan').catch(()=>[]),   // 计划书的全部版本（student_doc_versions）
  ]);
  let sharedSchools = [];
  if (sharedLists.length) {
    const allIds = sharedLists.flatMap(sl => sl.school_ids || []);
    if (allIds.length) {
      sharedSchools = await sb(`/rest/v1/admission_schools?id=in.(${allIds.map(id=>`"${id}"`).join(',')})&select=id,major,university,faculty,department,course,application_period,english_tests,japanese_tests,english_required,japanese_required,written_exam,oral_exam,result_date&order=application_period.asc`).catch(()=>[]);
    }
  }
  studyData = { timeline, schoolPlans, planDraft: planDraftArr[0]||null, sharedLists, sharedSchools, bookings, sessionRecs, planVersions };
  // 备考规划「材料准备」行用：自己的出愿材料清单与准备情况
  try {
    const mt = matTrackOf(studyStudent);
    const [mi, mr] = await Promise.all([matLoadItems(mt).catch(()=>[]), sb(`/rest/v1/student_materials?student_id=eq.${encodeURIComponent(id)}&select=*`).catch(()=>[])]);
    studyData.matItems = matItemsFor(mi || [], studyStudent); studyData.matRows = mr || [];
  } catch (e) { studyData.matItems = []; studyData.matRows = []; }
  // VIP：额外加载 VIP 预约数据与绑定的课程规划（纯VIP和大课+VIP）
  if (studyShowVip(studyStudent)) {
    if (typeof loadVipData === 'function') { vipStudent = studyStudent; await loadVipData(); }
    if (typeof loadStudentVipPlan === 'function') await loadStudentVipPlan();
  }
}

// 是否显示 VIP 标签：按学生的课程属性——纯VIP、大课+VIP 都显示；只有大课的学生不显示
function studyShowVip(s) {
  if (!s || typeof loadVipData !== 'function') return false;
  return s.is_vip_course === 'VIP' || s.is_vip_course === '大课+VIP';
}

// ══════════════════════════════════
// 主页面
// ══════════════════════════════════
function renderStudyMain() {
  const s = studyStudent;
  const latest = getLatestProgress(studyData.timeline);
  const tabs = [
    { id:'schools', label:`🏫 志望校 (${studyData.schoolPlans.length})` },
    { id:'plan', label: studyIsGakubu() ? '📄 志望理由书' : '📄 计划书' },
    { id:'materials', label:'📁 出愿材料' },
    { id:'progress', label:'📊 考学进度' },
    { id:'records', label:'📋 面谈记录' },
    { id:'homework', label:'📝 作业' },
    { id:'schedule', label:'🗓 课程表' },
  ];
  // 所有学生：在「面谈记录」后加「面谈预约」（内嵌本专业预约页，按登录身份自动带入姓名/专业，无需再填姓名）
  {
    const _ri = tabs.findIndex(t => t.id === 'records');
    tabs.splice(_ri >= 0 ? _ri + 1 : tabs.length, 0, { id:'reserve', label:'📅 面谈预约' });
  }
  // VIP 学生：「⭐ VIP预约」；「📋 VIP课程安排」只在有课程规划时显示（纯 VIP 一直显示）
  if (studyShowVip(s)) {
    tabs.push({ id:'vipbook', label:'⭐ VIP预约' });
    const hasPlan = (typeof vipStudentPlan !== 'undefined') && !!vipStudentPlan;
    if (hasPlan || s.is_vip_course === 'VIP') tabs.push({ id:'vipplan', label:'📋 VIP课程安排' });
  }

  // 进度概览 badges
  const badges = Object.entries(PROGRESS_LABELS).map(([k]) => {
    const val = latest[k] || (k==='japanese'&&s.japanese_score?'有成绩':k==='english'&&s.english_score?'有成绩':'');
    if (!val) return '';
    const score = k==='japanese'&&s.japanese_score?` · ${s.japanese_score}`:k==='english'&&s.english_score?` · ${s.english_score}`:'';
    const done = isProgressDone(k, latest[k]);
    return `<span style="font-size:11px;background:${done?'var(--ok-bg)':'var(--warn-bg)'};color:${done?'var(--ok)':'var(--warn)'};padding:2px 8px;border-radius:2px">${PROGRESS_ICONS[k]} ${latest[k]||''}${score}</span>`;
  }).filter(Boolean).join('');

  document.getElementById('mainWrap').innerHTML = `
  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
    <div>
      <span style="font-size:16px;font-weight:600">${s.name}</span>
      <span style="font-size:11px;color:var(--text-muted);margin-left:8px">${MAJORS[s.major]||s.major||''}${s.target_enrollment?` · 目标：${s.target_enrollment}`:''}</span>
    </div>
    <button onclick="studyLogout()" style="font-size:10px;background:none;border:1px solid var(--border);border-radius:2px;padding:3px 10px;cursor:pointer;font-family:inherit;color:var(--text-muted)">退出</button>
  </div>
  ${badges?`<div class="study-badgebar" style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:12px">${badges}</div>`:''}
  <div id="study_reminders">${studyRemindersHtml()}</div>
  <div class="study-tabbar" style="display:flex;gap:0;border-bottom:2px solid var(--border-light);margin-bottom:18px">
    ${tabs.map(t=>`<button onclick="switchStudyTab('${t.id}')" style="padding:7px 14px;font-size:12px;background:none;border:none;border-bottom:2px solid ${studyTab===t.id?'var(--accent)':'transparent'};margin-bottom:-2px;cursor:pointer;font-family:inherit;color:${studyTab===t.id?'var(--accent)':'var(--text-muted)'};font-weight:${studyTab===t.id?'600':'400'};white-space:nowrap">${t.label}</button>`).join('')}
  </div>
  <div id="studyTabContent"></div>`;
  renderStudyTab();
}

// ── 学习页顶部「提醒」：志望校未填 / 计划书·志望理由书未开始 / 本周作业未交；点一下跳到对应标签，完成后自动消失 ──
let studyRemState = { riyuStarted: null, loading: false };
function studyRemindersHtml() {
  if (!studyStudent) return '';
  const items = [];
  const sl = studyData.sharedLists || [];
  if (sl.length && !(studyData.schoolPlans || []).length)
    items.push({ t: `🏫 ${sl[0].title || '出愿学校列表'} · 待填写志望校`, go: "switchStudyTab('schools')" });
  if (studyIsGakubu()) {
    if (studyRemState.riyuStarted === false) items.push({ t: '📄 志望理由书 · 还没有开始', go: "switchStudyTab('plan')" });
  } else if (!studyData.planDraft) items.push({ t: '📄 计划书 · 还没有开始', go: "switchStudyTab('plan')" });
  const ivr = (typeof ivsReminderItem === 'function') ? ivsReminderItem() : null;   // 面试稿没写完（有模拟面试预约或考试在 60 天内时才提醒）
  if (ivr) items.push(ivr);
  if (hwLoaded) {
    const wk = weekRange();
    const todo = hwSessions.filter(x => hwIsCur(x, wk) && !hwSubs[x.id])
      .sort((x, y) => String(x.session_date || '').localeCompare(String(y.session_date || '')));
    if (todo.length) items.push({ t: `📝 有 ${todo.length} 份作业未交`, go: `${todo.length === 1 ? `hwOpenId='${todo[0].id}';` : ''}switchStudyTab('homework')` });
  }
  if (!items.length) return '';
  return `<div style="background:#eef3fb;border:1px solid #2c4a7c;border-radius:3px;padding:8px 12px;margin-bottom:12px">
    <div style="font-size:11px;font-weight:600;color:#2c4a7c;margin-bottom:4px">提醒</div>
    ${items.map(i => `<div onclick="${i.go}" style="font-size:12px;color:#2c4a7c;padding:3px 0;cursor:pointer;display:flex;align-items:center;gap:6px"><span>${i.t.replace(/</g, '&lt;')}</span><span style="margin-left:auto;font-size:11px;white-space:nowrap">去完成 →</span></div>`).join('')}
  </div>`;
}
function studyRemindersRender() {
  const el = document.getElementById('study_reminders');
  if (el) el.innerHTML = studyRemindersHtml();
}
// 读取提醒需要的数据（作业、志望理由书），读完只重绘提醒区块
async function studyRemindersLoad() {
  if (!studyStudent || studyRemState.loading) return;
  studyRemState.loading = true;
  try {
    await Promise.all([
      studyHwFetch().catch(() => {}),
      (typeof ivsReminderLoad === 'function') ? ivsReminderLoad().catch(() => {}) : null,
      studyIsGakubu()
        ? sb(`/rest/v1/riyu_submissions?student_id=eq.${encodeURIComponent(studyStudent.id)}&kind=eq.gakubu_riyu&select=id&limit=1`)
            .then(r => { studyRemState.riyuStarted = !!(r && r.length) || !!studyData.planDraft; }).catch(() => {})
        : null,
    ]);
  } finally { studyRemState.loading = false; }
  studyRemindersRender();
}

function switchStudyTab(tab) {
  studyTab = tab;
  renderStudyMain();
  if (studyIsGakubu() && studyRemState.riyuStarted === false) studyRemindersLoad();
}

function renderStudyTab() {
  const el = document.getElementById('studyTabContent');
  if (!el) return;
  if (studyTab === 'schools') el.innerHTML = renderSchoolsTab();
  else if (studyTab === 'plan') el.innerHTML = renderPlanTab();
  else if (studyTab === 'materials') { el.innerHTML = '<div id="study_mat_wrap"><div style="text-align:center;padding:36px;color:var(--text-muted);font-size:12px">加载中…</div></div>'; studyMatLoad(); }
  else if (studyTab === 'progress') el.innerHTML = renderProgressTab();
  else if (studyTab === 'records') el.innerHTML = renderRecordsTab();
  else if (studyTab === 'reserve') el.innerHTML = renderReserveTab();
  else if (studyTab === 'homework') { el.innerHTML = renderHomeworkTab(); setTimeout(() => loadStudyHwSessions(0), 50); studyIcLoad(); if (document.getElementById('aw_student_box')) awStudentMount('aw_student_box', studyStudent); }
  else if (studyTab === 'schedule') { el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-muted);font-size:12px">课程表加载中…</div>'; loadStudySchedule(); }
  else if (studyTab === 'vipbook') el.innerHTML = (typeof renderVipBookingSection === 'function') ? renderVipBookingSection() : '<div class="no-slots">VIP预约模块未加载</div>';
  else if (studyTab === 'vipplan') el.innerHTML = (typeof renderVipPlanSection === 'function') ? renderVipPlanSection() : '<div class="no-slots">VIP课程安排未加载</div>';
}

// ══════════════════════════════════
// 志望校 Tab
// ══════════════════════════════════
// 出愿学校列表：按「大学+研究科+専攻+コース」归并，只显示出愿期、日语/英语要不要
function studySchoolListHtml(sharedSchools) {
  const lang = (r, k) => r[k] === '不要' ? '不要' : r[k] === '必須' ? '必須' : '任意';
  const q = (schoolSearch || '').trim().toLowerCase();
  const okRow = r => schoolFilterLang === 'no_english' ? r.english_required === '不要'
    : schoolFilterLang === 'no_japanese' ? r.japanese_required === '不要'
    : schoolFilterLang === 'no_both' ? (r.english_required === '不要' && r.japanese_required === '不要') : true;
  let groups = adgBuildGroups(sharedSchools, {}, 'time').map(g => {
    const hit = g.rows.filter(okRow);
    return { g, hit };
  }).filter(x => x.hit.length);
  if (q) groups = groups.filter(x => [x.g.head.university, x.g.head.faculty, x.g.head.department, x.g.head.course].join(' ').toLowerCase().includes(q));
  const noFirst = (x, k) => x.g.rows.some(r => r[k] === '不要') ? 0 : 1;
  if (schoolSortBy === 'english_required') groups.sort((a, b) => noFirst(a, 'english_required') - noFirst(b, 'english_required') || a.g.sortKey - b.g.sortKey);
  else if (schoolSortBy === 'japanese_required') groups.sort((a, b) => noFirst(a, 'japanese_required') - noFirst(b, 'japanese_required') || a.g.sortKey - b.g.sortKey);
  const total = groups.length;
  const shown = groups.slice(0, schoolShown);
  const cell = (rows, k) => {
    const vals = [...new Set(rows.map(r => lang(r, k)))];
    if (vals.length > 1) return '<span style="color:#856404">部分不要</span>';
    const v = vals[0];
    return `<span style="color:${v==='不要'?'#27ae60':v==='必須'?'#c0392b':'#856404'}">${v}</span>`;
  };
  const esc = adgEsc;
  const rowsHtml = shown.map((x, i) => {
    const g = x.g, h = g.head, rs = g.rows;
    const earliest = rs.find(r => r.application_period) || rs[0];
    return `<tr style="border-bottom:1px solid #e8f0fb;background:${i%2===0?'#fff':'#f5f9ff'}">
      <td style="padding:6px 8px;font-weight:600;white-space:nowrap">${esc(h.university)}</td>
      <td style="padding:6px 8px;color:#444;font-size:10px">${esc([h.faculty,h.department,h.course].filter(Boolean).join(' · '))}</td>
      <td style="padding:6px 6px;text-align:center;color:var(--accent);white-space:nowrap;font-size:10px">${esc(earliest.application_period||'-')}${rs.length>1?`<div style="color:var(--text-3);font-size:9px">等 ${rs.length} 次</div>`:''}</td>
      <td style="padding:6px 4px;text-align:center;font-weight:600;font-size:10px">${cell(rs,'japanese_required')}</td>
      <td style="padding:6px 4px;text-align:center;font-weight:600;font-size:10px">${cell(rs,'english_required')}</td>
    </tr>`;
  }).join('');
  const th = 'padding:6px 8px;text-align:left;font-weight:600;color:#2c4a7c;border-bottom:1px solid #c5d9f0;white-space:nowrap';
  return `<div style="font-size:11px;color:var(--text-3);margin-bottom:4px">共 ${total} 所</div>
    <div style="border:1px solid #c5d9f0;border-radius:4px;overflow-y:auto;max-height:calc(100vh - 260px)">
      <table style="width:100%;border-collapse:collapse;font-size:11px">
        <thead style="position:sticky;top:0;z-index:1"><tr style="background:#ddeaf9">
          <th style="${th}">大学</th><th style="${th}">研究科/専攻</th><th style="${th};text-align:center">出愿</th><th style="${th};text-align:center">日</th><th style="${th};text-align:center">英</th>
        </tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="5" style="padding:14px;text-align:center;color:var(--text-3)">没有符合的学校</td></tr>'}</tbody>
      </table>
    </div>
    ${total > shown.length ? `<div style="text-align:center;margin-top:6px"><button class="btn btn-sm" onclick="schoolShown+=LIST_PAGE;studySchoolListRefresh()">加载更多（还有 ${total - shown.length} 所）</button></div>` : ''}`;
}
function studySchoolListRefresh() {
  const box = document.getElementById('school_list_box');
  if (box) box.innerHTML = studySchoolListHtml(studyData.sharedSchools);
}

function renderSchoolsTab() {
  const { schoolPlans, sharedLists, sharedSchools } = studyData;

  // 共享学校表格HTML
  const sharedTableHtml = sharedLists.length ? `
    <div style="margin-bottom:10px">
      <div style="font-size:12px;font-weight:600;color:#2c4a7c;margin-bottom:2px">📋 ${sharedLists[0].title}</div>
      ${sharedLists[0].notes?`<div style="font-size:11px;color:#2c4a7c;opacity:.8;margin-bottom:8px">${sharedLists[0].notes}</div>`:''}
      <input type="text" value="${String(schoolSearch).replace(/"/g,'&quot;')}" placeholder="搜索大学名、研究科名" oninput="schoolSearch=this.value;schoolShown=LIST_PAGE;studySchoolListRefresh()" style="width:100%;box-sizing:border-box;font-size:12px;padding:5px 8px;border:1px solid var(--border);border-radius:2px;margin-bottom:6px">
      <div style="display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap">
        ${[['no_english','不要英语'],['no_japanese','不要日语'],['no_both','均不要']].map(([k,l])=>`<span onclick="schoolFilterLang=(schoolFilterLang==='${k}'?'all':'${k}');schoolShown=LIST_PAGE;renderStudyTab()" style="font-size:11px;padding:2px 9px;border:1px solid ${schoolFilterLang===k?'var(--accent)':'var(--border)'};background:${schoolFilterLang===k?'var(--accent)':'var(--surface)'};color:${schoolFilterLang===k?'#fff':'var(--text-2)'};border-radius:10px;cursor:pointer">${l}</span>`).join('')}
        <span style="width:1px;background:var(--border);margin:0 2px"></span>
        ${[['application_period','按出愿期'],['english_required','英语不要优先'],['japanese_required','日语不要优先']].map(([k,l])=>`<span onclick="schoolSortBy='${k}';schoolShown=LIST_PAGE;renderStudyTab()" style="font-size:11px;padding:2px 9px;border:1px solid ${schoolSortBy===k?'var(--accent)':'var(--border)'};background:${schoolSortBy===k?'var(--accent)':'var(--surface)'};color:${schoolSortBy===k?'#fff':'var(--text-2)'};border-radius:10px;cursor:pointer">${l}</span>`).join('')}
      </div>
      <div id="school_list_box">${studySchoolListHtml(sharedSchools)}</div>
    </div>` : '';

  // 志望校编辑区（内联，不弹窗）：单所表单与老师端 / 管理端共用（shared/schoolplan.js）
  function buildRow(p={}, lv, idx) {
    return spFormHtml(p, { sharedSchools, gakubu: studyIsGakubu(), level: lv, idx });
  }

  // 先「目标校」、再「备选」；每组里面照旧选级别。单所表单带可点的 目标/备选 chip
  const spl = spSplit(schoolPlans);
  const formOf = (p, role) => spFormHtml(p, { sharedSchools, gakubu: studyIsGakubu(), level: p.level || 2, showLevel: true, role });
  const byRole = { target: spl.targets.map(p => formOf(p, 'target')), backup: spl.backups.map(p => formOf(p, 'backup')) };
  if (!schoolPlans.length) byRole.target.push(formOf({}, 'target'));   // 还没有志望校：给一个空白表单

  let editHtml = `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
    <div style="font-size:12px;font-weight:600">我的志望校</div>
    <div style="display:flex;align-items:center;gap:8px">
      <span id="ssp_save_msg" style="font-size:11px;color:var(--ok)"></span>
      <button onclick="saveStudySchoolPlans()" style="font-size:12px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;padding:6px 16px;cursor:pointer;font-family:inherit;font-weight:500">保存</button>
    </div>
  </div>
  <div style="font-size:11px;color:var(--text-muted);margin-bottom:10px">目标校最多 ${SP_TARGET_MAX} 所，更多的学校放在备选。点学校上的「目标 / 备选」可以切换。</div>
  ${spEditorHtml('studySchoolRows', byRole)}
  <button onclick="studyAddSchool()" style="font-size:11px;background:none;border:1px dashed var(--border);border-radius:2px;padding:5px 14px;cursor:pointer;color:var(--text-muted);font-family:inherit">＋ 添加学校</button>`;

  // 左右分栏（宽屏并排，手机横向滑动翻页），右栏独立上下滚动
  // 已填志望校后参考列表默认收起，主视图聚焦「我的志望校」的逐校推进；可手动展开查找
  const listOpen = studySchoolListOpen === null ? schoolPlans.length === 0 : studySchoolListOpen;
  if (!listOpen) {
    return `<div>
      <div onclick="studySchoolListOpen=true;switchStudyTab('schools')" style="font-size:11px;color:var(--text-secondary);background:var(--surface);border:1px dashed var(--border);border-radius:3px;padding:8px 12px;margin-bottom:10px;cursor:pointer;user-select:none">📋 参考学校列表（已收起）— 点击展开查找学校 ▸</div>
      ${editHtml}
    </div>`;
  }
  return `<div class="study-split">
    <div>
      <div onclick="studySchoolListOpen=false;switchStudyTab('schools')" style="font-size:10px;color:var(--text-muted);text-align:right;cursor:pointer;user-select:none;margin-bottom:4px">收起列表 ◂</div>
      ${sharedTableHtml || '<div style="font-size:11px;color:var(--text-muted)">暂无共享学校列表</div>'}
    </div>
    <div style="overflow-y:auto;max-height:calc(100vh - 160px);padding-right:4px">${editHtml}</div>
  </div>`;
}

function studyApplySharedSchool(sel) { spApplyShared(sel); }

// 添加一所：目标校不到 6 所加在目标校，满了自动加在备选
function studyAddSchool() {
  const box = document.getElementById('studySchoolRows'); if (!box) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = spFormHtml({}, { sharedSchools: studyData.sharedSchools, gakubu: studyIsGakubu(), level: 2, showLevel: true, role: 'target' });
  spEditorAdd(box, tmp.firstElementChild);
}


// 从出愿时间文本推导出愿季节（5〜9月=夏季，10〜1月=冬季，2〜4月=次年；
// 无法解析时按学生所选考试路线，再不行留空）
function studyExamSeason(period) {
  const t = String(period || '');
  let mo = null, m;
  if ((m = /(\d{4})[年\-\/\.](\d{1,2})/.exec(t))) mo = +m[2];
  else if ((m = /(?:^|[^\d])(\d{1,2})\s*月/.exec(t))) mo = +m[1];
  if (mo == null || mo < 1 || mo > 12) {
    const pm = studyStudent && studyStudent.prep_model;
    return pm === 'winter' ? 'winter' : pm === 'summer' ? 'summer' : '';
  }
  if (mo >= 5 && mo <= 9) return 'summer';
  if (mo >= 10 || mo === 1) return 'winter';
  return 'next_year';
}

async function saveStudySchoolPlans() {
  const msg = document.getElementById('ssp_save_msg');
  try {
    const rows = [...document.querySelectorAll('#studySchoolRows [data-role]')];
    if (!rows.length) { alert('页面加载中，请稍后再试'); return; }
    const plans = rows.map(row => spFormCollect(row)).filter(p => p.school_name);

    if (!plans.length) { alert('请至少填写一所学校的学校名'); return; }
    if (plans.filter(p => p.plan_role !== 'backup').length > SP_TARGET_MAX) { alert(`目标校最多 ${SP_TARGET_MAX} 所，请把多的改成备选`); return; }

    if (msg) msg.textContent = '保存中…';
    await sb(`/rest/v1/student_school_plans?student_id=eq.${studyStudent.id}`, 'DELETE');
    const oldPlanById = new Map((studyData.schoolPlans || []).map(o => [o.id, o]));   // 先全删再全插：created_at 带回去，没写年份的出愿日期才有稳定的参考日
    const toInsert = plans.map((p, i) => Object.assign({
      id: p.id || `ssp-${Date.now()}-${i}-${Math.random().toString(36).slice(2,6)}`,
      student_id: studyStudent.id, student_name: studyStudent.name, major: studyStudent.major,
      school_name:p.school_name, faculty:p.faculty, department:p.department,
      professor:p.professor, professor_url:p.professor_url,
      professor2:p.professor2, professor2_url:p.professor2_url,
      application_period:p.application_period, exam_date:p.exam_date,
      exam_season: studyExamSeason(p.application_period),
      plan_requirement:p.plan_requirement, research_theme:p.research_theme,
      documents_required:p.documents_required,
      level:p.level, status:p.status || 'preparing', plan_role:p.plan_role === 'backup' ? 'backup' : 'target',
      kakomon_started:!!p.kakomon_started, interview_draft_done:!!p.interview_draft_done,
    }, ((o) => (o && o.interview_variant != null ? { interview_variant: o.interview_variant } : {}))(oldPlanById.get(p.id)),   // 面试题库版本：先全删再全插，要带回去
    ((o) => Object.assign({ created_at: (o && o.created_at) || new Date().toISOString() }, spApplyFields(p, o && o.created_at)))(oldPlanById.get(p.id))));
    await sb('/rest/v1/student_school_plans', 'POST', toInsert);
    // 新增 / 修改 / 目标备选切换 / 删除（清空学校名）都在考学进度时间线里留记录
    await spSaveDiffLog(studyStudent, studyData.schoolPlans || [], toInsert, 'student', studyStudent.name);
    studyData.schoolPlans = toInsert;
    switchStudyTab('schools');
    const m2 = document.getElementById('ssp_save_msg');
    if (m2) { m2.textContent = '✓ 已保存'; setTimeout(()=>{ if (m2.textContent === '✓ 已保存') m2.textContent = ''; }, 2500); }
  } catch(e) { if (msg) msg.textContent = ''; alert('保存失败：' + e.message); }
}

// ══════════════════════════════════
// 计划书编辑器（先行研究+草稿两部分）
// ══════════════════════════════════
function openStudyPlanEditor() {
  const d = studyData.planDraft || {};
  const modal = document.createElement('div');
  modal.id = 'studyPlanModal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:12px;overflow-y:auto';
  modal.innerHTML = `
  <div style="background:var(--surface,#fff);border-radius:6px;padding:20px;max-width:520px;width:100%;margin:auto">
    <div style="font-size:15px;font-weight:600;margin-bottom:14px">📄 计划书进度</div>

    <div style="font-size:11px;font-weight:600;color:var(--text-muted);letter-spacing:.06em;margin-bottom:10px;padding-bottom:6px;border-bottom:1px solid var(--border-light)">先行研究</div>
    <div style="margin-bottom:10px">
      <label style="font-size:10px;color:var(--text-muted);display:block;margin-bottom:3px">问题意识</label>
      <textarea id="spd_q" rows="3" style="width:100%;font-size:12px;padding:7px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit;resize:vertical">${d.research_question||''}</textarea>
    </div>
    <div style="margin-bottom:10px">
      <label style="font-size:10px;color:var(--text-muted);display:block;margin-bottom:3px">先行研究整理（已读过哪些文献？）</label>
      <textarea id="spd_p" rows="4" style="width:100%;font-size:12px;padding:7px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit;resize:vertical">${d.prior_research||''}</textarea>
    </div>
    <div style="margin-bottom:10px">
      <label style="font-size:10px;color:var(--text-muted);display:block;margin-bottom:3px">先行研究链接（文献URL或参考资料）</label>
      <input id="spd_pu" value="${d.prior_research_url||''}" placeholder="https://…" style="width:100%;font-size:12px;padding:7px;border:1px solid var(--border);border-radius:2px;background:var(--bg)">
    </div>
    <div style="margin-bottom:16px">
      <label style="font-size:10px;color:var(--text-muted);display:block;margin-bottom:3px">研究方法</label>
      <textarea id="spd_m" rows="2" style="width:100%;font-size:12px;padding:7px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit;resize:vertical">${d.methodology||''}</textarea>
    </div>

    <div style="font-size:11px;font-weight:600;color:var(--text-muted);letter-spacing:.06em;margin-bottom:10px;padding-bottom:6px;border-bottom:1px solid var(--border-light)">计划书草稿</div>
    <div style="margin-bottom:10px">
      <label style="font-size:10px;color:var(--text-muted);display:block;margin-bottom:3px">草稿说明（进展情况、遇到的问题等）</label>
      <textarea id="spd_dn" rows="3" style="width:100%;font-size:12px;padding:7px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit;resize:vertical">${d.draft_notes||''}</textarea>
    </div>
    <div style="margin-bottom:14px">
      <label style="font-size:10px;color:var(--text-muted);display:block;margin-bottom:3px">上传草稿文件（可选）</label>
      <input type="file" id="spd_file" accept=".doc,.docx,.pdf,.txt" style="font-size:11px">
      ${d.draft_file_url?`<div style="margin-top:5px"><a href="${d.draft_file_url}" target="_blank" style="font-size:11px;color:var(--accent)">📎 当前草稿</a></div>`:''}
    </div>

    ${typeof planRvStudentHtml==='function'?planRvStudentHtml(d):''}${d.teacher_comment?`<div style="background:var(--ok-bg);border-radius:3px;padding:10px;font-size:11px;color:var(--ok);margin-bottom:14px">💬 老师批注：${d.teacher_comment}</div>`:''}

    <div style="display:flex;gap:8px">
      <button onclick="saveStudyPlanDraft('${d.id||''}')" style="flex:1;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:4px;padding:11px;font-size:13px;cursor:pointer;font-family:inherit">保存</button>
      <button onclick="document.getElementById('studyPlanModal').remove()" style="background:none;border:1px solid var(--border);border-radius:4px;padding:11px 18px;font-size:12px;cursor:pointer;font-family:inherit">取消</button>
    </div>
  </div>`;
  document.body.appendChild(modal);
}

async function saveStudyPlanDraft(existingId) {
  const q = document.getElementById('spd_q').value.trim();
  const p = document.getElementById('spd_p').value.trim();
  const pu = document.getElementById('spd_pu').value.trim();
  const m = document.getElementById('spd_m').value.trim();
  const dn = document.getElementById('spd_dn').value.trim();
  if (!q && !p && !m && !dn) { alert('请至少填写一项内容'); return; }

  let fileUrl = '';
  const fileEl = document.getElementById('spd_file');
  if (fileEl?.files[0]) {
    const f = fileEl.files[0];
    const ext = f.name.split('.').pop().toLowerCase();
    fileUrl = await sbUpload('student-files', sbStudentPath(studyStudent.id, 'plan', f), f).catch(e => { alert('文件上传失败：'+e.message); return ''; });
    if (!fileUrl) return;
  }

  const data = {
    student_id: studyStudent.id, student_name: studyStudent.name, major: studyStudent.major,
    research_question: q, prior_research: p, prior_research_url: pu, methodology: m,
    draft_notes: dn, draft_file_url: fileUrl || undefined,
    status: 'drafting', updated_at: new Date().toISOString(),
  };
  try {
    if (existingId) { await sb(`/rest/v1/student_plan_drafts?id=eq.${existingId}`, 'PATCH', data); }
    else { data.id = `spd-${Date.now()}-${Math.random().toString(36).slice(2,4)}`; await sb('/rest/v1/student_plan_drafts', 'POST', data); }
    studyData.planDraft = { ...(studyData.planDraft||{}), ...data };
    document.getElementById('studyPlanModal').remove();
    switchStudyTab('plan');
  } catch(e) { alert('保存失败：' + e.message); }
}

function studyLogout() {
  localStorage.removeItem(STUDY_STORAGE_KEY);
  studyStudent = null;
  studyData = { timeline:[], schoolPlans:[], planDraft:null, sharedLists:[], sharedSchools:[], bookings:[], sessionRecs:[] };
  renderStudyLogin(document.getElementById('mainWrap'));
}

initStudy();

// ══════════════════════════════════
// 计划书：按专业区分的配置
// ══════════════════════════════════

// HTML 属性/文本转义
function escA(v) { return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;'); }

// 专业分类：优先用学生档案里的真实专业，其次页面 URL 的 major 参数
function studyPlanCat() {
  const m = (studyStudent && studyStudent.major) || studyMajor || '';
  if (m === 'keiei') return 'keiei';
  if (m === 'keizai') return 'keizai';
  if (m === 'shakai_group' || (typeof SHAKAI_GROUP !== 'undefined' && SHAKAI_GROUP.includes(m))) return 'shakai';
  return 'generic';
}

// 先行研究整理字段（经营/经济一套，社会人文一套，其余保持原有字段）
const STUDY_REF_FIELDS = {
  biz: [
    { k:'keyword',    label:'先行研究分類（キーワード）' },
    { k:'title',      label:'タイトル' },
    { k:'author',     label:'著者' },
    { k:'year',       label:'年' },
    { k:'data',       label:'研究対象／分析に使用するデータ' },
    { k:'method',     label:'研究方法／モデル／分析手法' },
    { k:'conclusion', label:'得られた結論' },
    { k:'note',       label:'備考（自分との研究の関連、この研究の問題点など）' },
  ],
  shakai: [
    { k:'keyword',    label:'研究分野（キーワード）' },
    { k:'title',      label:'テーマ' },
    { k:'author',     label:'著者' },
    { k:'year',       label:'年' },
    { k:'journal',    label:'刊行物' },
    { k:'summary',    label:'概要' },
    { k:'awareness',  label:'問題意識' },
    { k:'conclusion', label:'結論' },
    { k:'method',     label:'研究方法・データの収集' },
    { k:'citation',   label:'引用' },
    { k:'evaluation', label:'評価' },
  ],
  generic: [
    { k:'author',  label:'作者名' },
    { k:'year',    label:'发表年份' },
    { k:'title',   label:'文献题目' },
    { k:'journal', label:'期刊/出版社' },
    { k:'note',    label:'与研究的关联' },
  ],
};

function studyRefFields() {
  const cat = studyPlanCat();
  if (cat === 'keiei' || cat === 'keizai') return STUDY_REF_FIELDS.biz;
  if (cat === 'shakai') return STUDY_REF_FIELDS.shakai;
  return STUDY_REF_FIELDS.generic;
}

// 计划书草稿模板（按专业；generic 为 null 时沿用原有三个文本框）
const STUDY_DRAFT_FIELDS = {
  keizai: [
    { k:'theme',       label:'研究テーマ', type:'input' },
    { k:'field',       label:'志望分野（複数選択可，点击选中/取消）', type:'chips', options:['労働','教育','開発','都市','医療','環境','産業','公共','政治','国際'] },
    { k:'data_source', label:'データ出処', type:'input' },
    { k:'data_type',   label:'データ種類', type:'select', options:['横断面データ','パネルデータ'] },
    { k:'prior_lit',   label:'先行文献', type:'textarea', rows:2 },
    { k:'hypothesis',  label:'仮説', type:'textarea', rows:2 },
    { k:'difference',  label:'先行研究との違い', type:'textarea', rows:2 },
    { k:'var_y',       label:'被説明変数Y', type:'input' },
    { k:'var_x',       label:'説明変数X', type:'input' },
    { k:'var_ctrl',    label:'その他コントロール変数', type:'input' },
    { k:'model',       label:'モデル', type:'select', options:['固定効果モデル','RDモデル','重回帰モデル','操作変数法'] },
    { k:'model_other', label:'その他', type:'input' },
    { k:'regression',  label:'回帰式（添字までしっかり書くこと、添字の説明も）', type:'textarea', rows:2 },
  ],
  keiei: [
    { k:'theme',       label:'研究テーマ', type:'input' },
    { k:'field',       label:'志望分野', type:'select', options:['企業戦略','企業組織','マーケティング'] },
    { k:'data_source', label:'データ出処', type:'input' },
    { k:'prior_lit',   label:'先行文献', type:'textarea', rows:2 },
    { k:'hypothesis',  label:'仮説', type:'textarea', rows:2 },
    { k:'difference',  label:'先行研究との違い', type:'textarea', rows:2 },
    { k:'var_y',       label:'被説明変数Y', type:'input' },
    { k:'var_x',       label:'説明変数X', type:'input' },
    { k:'var_ctrl',    label:'その他コントロール変数', type:'input' },
    { k:'regression',  label:'回帰式（添字までしっかり書くこと、添字の説明も）', type:'textarea', rows:2 },
  ],
  shakai: [
    { k:'theme', label:'研究テーマ', type:'input' },
    { k:'background', label:'一、研究背景', type:'textarea', rows:4, hint:'１、現在、自分の研究対象の現状について、どのような変化があるか？\n２、特に、研究対象や背景について、何か特徴を持っているのか？\n３、問題提起（問題意識）：その現状について、あなたはどう思う？さらに、何を知りたく？明らかにしたいか？\n４、その問題提起は如何に重要なのか？' },
    { k:'prior', label:'二、先行研究', type:'textarea', rows:3, hint:'１、現時点で、他の研究者はあなたが関心をもつ問題について、何を中心に研究を行ったか？\n２、他の研究者の研究の欠点とあなたの疑問点。（また分からないところは何か？）' },
    { k:'purpose', label:'三、研究目的', type:'textarea', rows:3, hint:'１、先行研究を踏まえて、一体何を明らかにしたい？\n２、もしそのことを明らかにすれば、何が分かるか？' },
    { k:'method', label:'四、研究方法', type:'textarea', rows:4, hint:'１、なぜその地域を選んだのか？\n２、どのような調査を行いたい？\n３、具体的な方法は何か？（調査対象／手順／準備調査／調査実行）\n４、予想できる困難があるか？' },
    { k:'significance', label:'五、研究意義', type:'textarea', rows:3, hint:'１、自分の研究はどうのように位置づけられる？\n２、自分の研究はどのような価値がある？（個人的、社会的、学術的を分けて述べてみよう）' },
  ],
};

// 单个草稿字段渲染
function studyDraftFieldHtml(f, df) {
  const v = df[f.k];
  const base = 'width:100%;font-size:12px;padding:7px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit';
  let ctrl = '';
  if (f.type === 'chips') {
    const sel = Array.isArray(v) ? v : (v ? [v] : []);
    ctrl = `<div id="spd_f_${f.k}" style="display:flex;flex-wrap:wrap;gap:5px">` + f.options.map((o, i) => {
      const on = sel.includes(o);
      return `<span onclick="studyToggleChip(this)" data-val="${escA(o)}" data-on="${on?1:0}" style="font-size:11px;padding:3px 10px;border-radius:2px;cursor:pointer;user-select:none;border:1px solid ${on?'var(--accent)':'var(--border)'};background:${on?'var(--accent)':'var(--surface)'};color:${on?'#fff':'var(--text-secondary)'}">${i+1}. ${o}</span>`;
    }).join('') + `</div>`;
  } else if (f.type === 'select') {
    ctrl = `<select id="spd_f_${f.k}" style="${base}"><option value="">— 選択 —</option>${f.options.map(o => `<option value="${escA(o)}" ${v===o?'selected':''}>${o}</option>`).join('')}</select>`;
  } else if (f.type === 'textarea') {
    ctrl = `<textarea id="spd_f_${f.k}" rows="${f.rows||2}" style="${base};resize:vertical">${escA(v||'')}</textarea>`;
  } else {
    ctrl = `<input id="spd_f_${f.k}" value="${escA(v||'')}" style="${base}">`;
  }
  return `<div class="${(f.type==='textarea'||f.type==='chips')?'sc-full':''}" style="margin-bottom:10px">
    <label style="font-size:10px;color:var(--text-secondary);font-weight:600;display:block;margin-bottom:3px">${f.label}</label>
    ${f.hint?`<div style="font-size:10px;color:var(--text-secondary);white-space:pre-line;line-height:1.7;margin-bottom:4px">${f.hint}</div>`:''}
    ${ctrl}
  </div>`;
}

function studyToggleChip(el) {
  const on = el.dataset.on === '1';
  el.dataset.on = on ? '0' : '1';
  el.style.border = '1px solid ' + (on ? 'var(--border)' : 'var(--accent)');
  el.style.background = on ? 'var(--surface)' : 'var(--accent)';
  el.style.color = on ? 'var(--text-secondary)' : '#fff';
}

// ══════════════════════════════════
// 学部 · 志望理由书 Tab（按志望校逐校填写）
// ══════════════════════════════════

// 学部判定：优先按 major 所属领域（MAJOR_DOMAIN 标签以「学部」开头），兜底看 major key 前缀 gakubu_
function studyIsGakubu() {
  const m = (studyStudent && studyStudent.major) || studyMajor || '';
  const dom = (typeof MAJOR_DOMAIN !== 'undefined' && MAJOR_DOMAIN[m]) || '';
  if (dom) return dom.indexOf('学部') === 0;
  return /^gakubu_/.test(m);
}

// 新版志望理由书（riyu_submissions + writing_guides，见 shared/riyu.js）：按志望校逐校撰写 → 提交给老师 → 老师上传批复版
// 学部用 gakubu_riyu；大学院（出愿材料里）用 grad_riyu，共用同一个组件
// 旧版 draft_fields.riyu（動機/意志/展望）不删除，只在还没有新记录的学校上方作为「旧版草稿（参考）」只读显示
let rsState = { kind: '', wrapId: '', guide: null, subs: [], vers: [], drafts: {}, metaDrafts: {}, blanks: [], flash: {}, err: '' };   // vers：面试稿的上传版本（student_doc_versions, interview）

function renderRiyuTab() { return riyuStudentShell('gakubu_riyu'); }

function riyuStudentShell(kind) {
  if (kind === RIYU_INTERVIEW_KIND && typeof ivsShell === 'function') return ivsShell();   // 面试准备：按专业题库作答（student/interview-prep.js）
  const wrapId = 'rsWrap_' + kind;
  setTimeout(() => riyuStudentLoad(kind, wrapId), 0);
  return `<div id="${wrapId}"><div style="text-align:center;padding:36px;color:var(--text-muted);font-size:12px">加载中…</div></div>`;
}
async function riyuStudentLoad(kind, wrapId) {
  let subs = [], err = '', vers = [];
  const [g] = await Promise.all([
    riyuLoadGuideFor(kind, studyStudent),
    kind === RIYU_INTERVIEW_KIND ? docvLoad(studyStudent.id, 'interview').then(r => { vers = r || []; }).catch(() => {}) : null,
    sb(`/rest/v1/riyu_submissions?student_id=eq.${encodeURIComponent(studyStudent.id)}&kind=eq.${kind}&select=*`)
      .then(r => { subs = r || []; }).catch(e => { err = e.message; }),
  ]);
  const same = rsState.kind === kind;
  rsState = { kind, wrapId, guide: g, subs, vers, drafts: same ? rsState.drafts : {}, metaDrafts: same ? rsState.metaDrafts : {}, blanks: same ? rsState.blanks : [], flash: {}, err };
  riyuStudentRender();
}
function riyuStudentPlans() { return (studyData.schoolPlans || []).slice().sort((a, b) => (a.level || 2) - (b.level || 2)); }
// 当前页要写的每一份：志望理由书 / 联系教授邮件 = 每所志望校一份（邮件里已删除的志望校保留，orphan）；问询邮件 = 已写的每一封 + 还没保存的空白封
function riyuStudentItems() {
  const kind = rsState.kind, plans = riyuStudentPlans();
  const subP = s => ({ school_name: s.school_name || '', faculty: s.faculty || '', department: s.department || '' });
  if (kind === 'grad_inquiry_mail') {
    const mine = rsState.subs.slice().sort((a, b) => String(a.created_at || a.updated_at || '').localeCompare(String(b.created_at || b.updated_at || '')));
    return mine.map(s => ({ key: s.school_key, sub: s, p: subP(s) }))
      .concat(rsState.blanks.map(k => ({ key: k, sub: null, p: {}, blank: true })));
  }
  const items = plans.map(p => ({ key: riyuKeyOf(p), sub: rsState.subs.find(x => x.school_key === riyuKeyOf(p)) || null, p }));
  if (kind === 'grad_prof_mail') {
    const keys = items.map(x => x.key);
    rsState.subs.filter(s => keys.indexOf(s.school_key) < 0).forEach(s => items.push({ key: s.school_key, sub: s, p: subP(s), orphan: true }));
  }
  return items;
}
const RS_META_FIELDS = ['prof_name', 'email', 'status', 'sent_date', 'reply', 'target', 'link'];
// 重绘前先记下各文本框里还没保存的内容，避免保存 A 校时把 B 校正在写的内容冲掉
function riyuStudentCollect() {
  const g = rsState.guide; if (!g) return;
  riyuStudentItems().forEach((it, idx) => {
    const key = it.key;
    g.sections.forEach(sec => {
      const el = document.getElementById(`rs_${idx}_${sec.key}`);
      if (el) { (rsState.drafts[key] = rsState.drafts[key] || {})[sec.key] = el.value; }
    });
    RS_META_FIELDS.forEach(f => {
      const el = document.getElementById(`rs_${idx}_m_${f}`);
      if (el) { (rsState.metaDrafts[key] = rsState.metaDrafts[key] || {})[f] = el.value; }
    });
  });
}
// 邮件的发送信息（教授姓名 / 邮箱 / 发送状态 / 发送日期 / 回复要点；问询：收件对象 / 关于哪所学校）
function riyuStudentMetaHtml(it, idx) {
  const kind = rsState.kind, plans = riyuStudentPlans();
  const m = Object.assign({}, riyuMeta(it.sub), rsState.metaDrafts[it.key] || {});
  const inp = 'width:100%;box-sizing:border-box;font-size:12px;padding:6px 8px;border:1px solid var(--border);border-radius:3px;background:var(--bg);font-family:inherit';
  const lab = t => `<div style="font-size:10px;color:var(--text-muted);margin-bottom:2px">${t}</div>`;
  const id = f => `rs_${idx}_m_${f}`;
  const stList = kind === 'grad_prof_mail' ? RIYU_PROF_STATUS : RIYU_INQ_STATUS;
  const statusSel = `<select id="${id('status')}" style="${inp}">${stList.map(([k, l]) => `<option value="${k}" ${(m.status || 'unsent') === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const reply = `<div style="margin-top:8px">${lab('回复要点（对方回复后，记下关键内容）')}<textarea id="${id('reply')}" rows="2" style="${inp};resize:vertical;line-height:1.7">${escA(m.reply || '')}</textarea></div>`;
  let body;
  if (kind === 'grad_prof_mail') {
    body = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px">
      <div>${lab('教授姓名')}<input id="${id('prof_name')}" value="${escA(m.prof_name || '')}" placeholder="例：山田 太郎" style="${inp}"></div>
      <div>${lab('教授邮箱')}<input id="${id('email')}" value="${escA(m.email || '')}" placeholder="xxx@xxx.ac.jp" style="${inp}"></div>
      <div>${lab('发送状态')}${statusSel}</div>
      <div>${lab('发送日期')}<input id="${id('sent_date')}" type="date" value="${escA(m.sent_date || '')}" style="${inp}"></div>
    </div>${reply}`;
  } else {
    const link = m.link != null ? m.link : (m.link_key || '');
    body = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px">
      <div>${lab('关于哪所志望校')}<select id="${id('link')}" style="${inp}"><option value="">不指定学校</option>${plans.map(p => { const k = riyuKeyOf(p); return `<option value="${escA(k)}" ${link === k ? 'selected' : ''}>${escA([p.school_name, p.faculty, p.department].filter(Boolean).join(' · ') || '（未命名学校）')}</option>`; }).join('')}</select></div>
      <div>${lab('收件对象')}<input id="${id('target')}" value="${escA(m.target || '')}" placeholder="例：○○研究科 入試係" style="${inp}"></div>
      <div>${lab('对方邮箱')}<input id="${id('email')}" value="${escA(m.email || '')}" placeholder="xxx@xxx.ac.jp" style="${inp}"></div>
      <div>${lab('发送状态')}${statusSel}</div>
    </div>${reply}`;
  }
  return `<div style="background:var(--bg);border:1px solid var(--border-light);border-radius:4px;padding:10px 12px;margin-bottom:12px">${body}</div>`;
}
function riyuStudentRender() {
  if (RIYU_PLAN_KINDS.indexOf(rsState.kind) >= 0 && document.getElementById('plan_doc_bar')) { studyPlanSubs[rsState.kind] = rsState.subs; studyPlanBarRender(); }   // 计划书 Tab 的 chip 进度跟着更新
  const wrap = document.getElementById(rsState.wrapId); if (!wrap) return;
  const kind = rsState.kind, isMail = riyuIsMail(kind), isInq = kind === 'grad_inquiry_mail';
  const docName = RIYU_DOC_NAME[kind] || '志望理由书';
  const g = rsState.guide || { title: docName, intro: '', sections: [] };
  const plans = riyuStudentPlans();
  const items = riyuStudentItems();
  const oldMap = (typeof riyuMap === 'function' && !isMail) ? riyuMap(studyData.planDraft) : {};
  const head = `<div style="background:var(--surface);border:1px solid var(--border-light);border-radius:4px;padding:12px 14px;margin-bottom:14px;font-size:11px;color:var(--text-secondary);line-height:1.9">
      <div style="font-weight:600;color:var(--text-primary);margin-bottom:4px">${isMail ? '✉' : '📄'} ${escA(g.title || docName)}</div>
      ${riyuMd(g.intro)}
      ${(g.ref_files || []).length ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border-light)"><div style="font-weight:600;color:var(--text-primary);margin-bottom:3px">📎 参考资料</div>${g.ref_files.map(f => `<div><a href="${escA(f.url)}" target="_blank" style="color:var(--accent)">${escA(f.name)} ⬇</a></div>`).join('')}</div>` : ''}
    </div>`;
  if (rsState.err) { wrap.innerHTML = head + `<div style="font-size:12px;color:var(--danger);padding:16px">读取失败：${escA(rsState.err)}（请刷新重试）</div>`; return; }
  if (!isInq && !items.length) { wrap.innerHTML = head + `<div style="text-align:center;padding:36px;color:var(--text-muted);font-size:12px">请先在「🏫 志望校」标签填写志望校，这里会为每所学校生成一份${docName}。</div>`; return; }
  const cards = items.map((it, idx) => {
    const p = it.p, key = it.key, sub = it.sub;
    const saved = riyuSecs(sub);
    const dr = rsState.drafts[key] || {};
    const st = riyuStatusInfo(sub && sub.status);
    const sch = [p.school_name, p.faculty, p.department].filter(Boolean).join(' · ');
    const nth = isInq ? items.indexOf(it) + 1 : 0;
    const title = isInq ? `问询邮件 ${nth}${sch ? ' · ' + sch : ' · 不指定学校'}` : (sch || '（未命名学校）');
    const lvLabel = p.level === 1 ? '冲刺' : p.level === 3 ? '保底' : '匹配';
    // 批复版本：当前（已批复时）+ 历史
    const reviews = riyuHistory(sub).filter(h => h.action === 'review' && h.file_url);
    const isCur = h => sub && sub.status === 'reviewed' && h.file_url === sub.reviewed_file_url;
    const past = reviews.filter(h => !isCur(h)).reverse();
    const curBlock = sub && sub.status === 'reviewed' && sub.reviewed_file_url ? `<div style="background:#e4f0e8;border:1px solid #b8d8bc;border-radius:4px;padding:9px 12px;margin-bottom:10px;font-size:12px;color:#1f5a36">
        <div style="font-weight:600;margin-bottom:3px">老师批复版本</div>
        <a href="${escA(sub.reviewed_file_url)}" target="_blank" style="color:#1f5a36;font-weight:600">⬇ 下载</a>
        <span style="font-size:11px">（${escA(sub.reviewed_file_name || '批复文件')} · ${escA(riyuFmtTime(sub.reviewed_at))}${sub.reviewed_by ? ' · ' + escA(stuName(sub.reviewed_by, studyPubMap)) : ''}）</span>
        ${sub.review_note ? `<div style="font-size:11px;margin-top:4px;white-space:pre-wrap">老师备注：${escA(sub.review_note)}</div>` : ''}
      </div>` : '';
    const pastBlock = past.length ? `<details style="margin-bottom:10px;font-size:11px"><summary style="cursor:pointer;color:var(--text-secondary)">历史批复（${past.length}）</summary>
        ${past.map(h => `<div style="padding:4px 0 4px 12px;border-left:2px solid var(--border-light);margin-top:4px"><a href="${escA(h.file_url)}" target="_blank" style="color:var(--accent)">⬇ ${escA(h.file_name || '批复文件')}</a> · ${escA(riyuFmtTime(h.at))}${h.by ? ' · ' + escA(stuName(h.by, studyPubMap)) : ''}${h.note ? `<div style="color:var(--text-secondary)">${escA(h.note)}</div>` : ''}</div>`).join('')}
      </details>` : '';
    const old = oldMap[key] || {};
    const oldHas = !isMail && !sub && typeof RIYU_SECTIONS !== 'undefined' && RIYU_SECTIONS.some(x => String(old[x.k] || '').trim());
    const oldBlock = oldHas ? `<details style="margin-bottom:10px;font-size:11px;background:var(--bg);border-radius:3px;padding:6px 10px"><summary style="cursor:pointer;color:var(--text-secondary)">旧版草稿（参考）</summary>
        ${RIYU_SECTIONS.map(x => String(old[x.k] || '').trim() ? `<div style="margin-top:6px"><div style="font-weight:600">${escA(x.label)}</div><div style="white-space:pre-wrap;line-height:1.8;color:var(--text-secondary)">${escA(old[x.k])}</div></div>` : '').join('')}
      </details>` : '';
    const secs = g.sections.map((sec, si) => {
      const val = dr[sec.key] != null ? dr[sec.key] : (saved[sec.key] || '');
      return `<div style="margin-bottom:12px">
        <div style="font-size:12px;font-weight:600;margin-bottom:2px">${si + 1}. ${escA(sec.title)}</div>
        ${sec.subtitle ? `<div style="font-size:11px;font-weight:600;color:var(--text-secondary);margin-bottom:4px">${escA(sec.subtitle)}</div>` : ''}
        ${sec.tips.length ? `<details ${String(val).trim() ? '' : 'open'} style="background:#faf6ec;border:1px solid #efe4c8;border-radius:3px;padding:5px 10px;margin-bottom:5px;font-size:11px;color:var(--text-secondary)">
          <summary style="cursor:pointer;color:#8a6a1b">写作要点（${sec.tips.length}）</summary>
          <ol style="margin:4px 0 2px 1.3em;line-height:1.8">${sec.tips.map(t => `<li>${escA(t)}</li>`).join('')}</ol>
        </details>` : ''}
        <textarea id="rs_${idx}_${escA(sec.key)}" rows="3" oninput="this.style.height='auto';this.style.height=this.scrollHeight+'px'" style="width:100%;box-sizing:border-box;font-size:12px;line-height:1.8;padding:8px;border:1px solid var(--border);border-radius:3px;background:var(--bg);font-family:inherit;resize:vertical;overflow:hidden">${escA(val)}</textarea>
      </div>`;
    }).join('');
    const flash = rsState.flash[key] || '';
    return `<div style="border:1px solid var(--border-light);border-radius:5px;padding:14px;margin-bottom:14px;background:var(--surface)">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
        <div style="font-size:13px;font-weight:600">${escA(title)}</div>
        ${!isInq && !it.orphan ? `<span style="font-size:10px;color:var(--text-muted);border:1px solid var(--border);border-radius:2px;padding:1px 7px">${lvLabel}</span>` : ''}
        ${it.orphan ? '<span style="font-size:10px;color:#b03a2e;border:1px solid #e8b8b0;border-radius:2px;padding:1px 7px">这所学校已不在志望校里</span>' : ''}
        <span style="font-size:10px;padding:1px 9px;border-radius:10px;background:${st.bg};color:${st.c};margin-left:auto">${sub ? st.t : '草稿'}</span>
      </div>
      ${isMail || kind === RIYU_INTERVIEW_KIND ? '<div style="height:6px"></div>' : `<div style="font-size:11px;color:var(--text-secondary);margin-bottom:10px">志望理由书要求：${p.plan_requirement ? `<span style="color:var(--accent)">${escA(p.plan_requirement)}</span>` : '<span style="color:var(--text-muted)">暂未填写要求</span>'}</div>`}
      ${curBlock}${pastBlock}${oldBlock}
      ${isMail ? riyuStudentMetaHtml(it, idx) : ''}
      ${g.sections.length ? secs : '<div style="font-size:11px;color:var(--text-muted);padding:8px 0">写作指导还没有设置，请联系老师</div>'}
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <button onclick="riyuStudentSave(${idx},false)" style="background:var(--surface);color:var(--accent);border:1px solid var(--accent);border-radius:4px;padding:8px 16px;font-size:12px;cursor:pointer;font-family:inherit">💾 保存草稿</button>
        <button onclick="riyuStudentSave(${idx},true)" style="background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:4px;padding:8px 16px;font-size:12px;cursor:pointer;font-family:inherit">📤 提交给老师</button>
        ${it.blank ? `<button onclick="riyuInqDrop(${idx})" style="background:none;color:var(--text-muted);border:1px solid var(--border);border-radius:4px;padding:8px 14px;font-size:12px;cursor:pointer;font-family:inherit">放弃这封</button>` : ''}
        <span id="rs_msg_${idx}" style="font-size:11px;color:var(--ok)">${escA(flash)}</span>
      </div>
      ${kind === RIYU_INTERVIEW_KIND && !it.orphan ? riyuInterviewUploadHtml(it, idx) : ''}
    </div>`;
  }).join('');
  const addBtn = isInq ? `<div style="margin-bottom:14px"><button onclick="riyuInqNew()" style="background:var(--surface);color:var(--accent);border:1px solid var(--accent);border-radius:4px;padding:8px 16px;font-size:12px;cursor:pointer;font-family:inherit">＋ 新建一封问询邮件</button></div>` : '';
  const empty = isInq && !items.length ? '<div style="text-align:center;padding:20px;color:var(--text-muted);font-size:12px">还没有问询邮件。需要向学校确认出愿资格 / 材料时，点上面的「新建」。</div>' : '';
  wrap.innerHTML = head + addBtn + empty + cards;
  wrap.querySelectorAll('textarea[id^="rs_"]').forEach(t => { t.style.height = 'auto'; t.style.height = Math.max(t.scrollHeight, 60) + 'px'; });
}
// 面试稿：上传自己写好的稿子（按志望校分版本，老师逐版批复）
function riyuInterviewUploadHtml(it, idx) {
  const mine = (rsState.vers || []).filter(v => (v.school_key || '') === it.key);
  const next = mine.reduce((m, v) => Math.max(m, v.version_no || 0), 0) + 1;
  return `<div style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--border-light)">
    <div style="font-size:12px;font-weight:600;margin-bottom:6px">上传面试稿文件（第 ${next} 版）</div>
    <div style="font-size:11px;color:var(--text-muted);margin-bottom:6px">已经在本地写好的面试稿可以直接上传（.doc / .docx / .pdf）；每次上传都是新的一版，以前的版本都会保留</div>
    <input type="file" id="rs_${idx}_ivfile" accept=".doc,.docx,.pdf" style="font-size:11px;margin-bottom:6px;display:block">
    <input id="rs_${idx}_ivnote" placeholder="这一版改了什么（可选）" style="width:100%;box-sizing:border-box;font-size:11px;padding:6px 8px;border:1px solid var(--border);border-radius:2px;background:var(--bg);margin-bottom:8px">
    <button onclick="riyuInterviewUpload(${idx})" style="font-size:12px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;padding:6px 16px;cursor:pointer;font-family:inherit">上传</button>
    <span id="rs_${idx}_ivmsg" style="font-size:11px;margin-left:8px;color:var(--ok)"></span>
    ${docvStudentListHtml(mine)}
  </div>`;
}
async function riyuInterviewUpload(idx) {
  const it = riyuStudentItems()[idx]; if (!it) return;
  const f = document.getElementById(`rs_${idx}_ivfile`)?.files?.[0];
  const msg = document.getElementById(`rs_${idx}_ivmsg`);
  if (!f) { if (msg) { msg.style.color = 'var(--danger)'; msg.textContent = '请先选择文件'; } return; }
  if (msg) { msg.style.color = 'var(--text-muted)'; msg.textContent = '上传中…'; }
  const note = document.getElementById(`rs_${idx}_ivnote`)?.value || '';
  try {
    const p = it.p || {};
    const v = await docvCreate({ student: studyStudent, docType: 'interview', schoolKey: it.key, schoolName: [p.school_name, p.faculty, p.department].filter(Boolean).join(' '), file: f, note, source: 'upload' });
    riyuStudentCollect();   // 其他学校还没保存的文字先记下
    rsState.vers = [v].concat((rsState.vers || []).filter(x => x.id !== v.id));
    rsState.flash = {}; rsState.flash[it.key] = `✓ 面试稿已上传（第 ${v.version_no} 版）`;
    riyuStudentRender();
  } catch (e) { if (msg) { msg.style.color = 'var(--danger)'; msg.textContent = '上传失败：' + e.message; } }
}
function riyuInqNew() {
  riyuStudentCollect();
  rsState.blanks.push('inq|' + Date.now() + '-' + Math.random().toString(36).slice(2, 7));
  riyuStudentRender();
}
function riyuInqDrop(idx) {
  const it = riyuStudentItems()[idx]; if (!it || !it.blank) return;
  if (!confirm('放弃这封还没保存的问询邮件？')) return;
  riyuStudentCollect();
  rsState.blanks = rsState.blanks.filter(k => k !== it.key);
  delete rsState.drafts[it.key]; delete rsState.metaDrafts[it.key];
  riyuStudentRender();
}
async function riyuStudentSave(idx, submit) {
  const g = rsState.guide; if (!g) return;
  const it = riyuStudentItems()[idx]; if (!it) return;
  const kind = rsState.kind, isMail = riyuIsMail(kind), isInq = kind === 'grad_inquiry_mail';
  const key = it.key, sub = it.sub;
  let p = it.p;
  const sections = Object.assign({}, riyuSecs(sub));
  g.sections.forEach(sec => {
    const el = document.getElementById(`rs_${idx}_${sec.key}`);
    if (el) { if (el.value.trim()) sections[sec.key] = el.value; else delete sections[sec.key]; }
  });
  if (submit && !Object.values(sections).some(v => String(v || '').trim())) { alert('还没有写任何内容，写完再提交吧'); return; }
  const msg = document.getElementById('rs_msg_' + idx);
  if (msg) { msg.style.color = 'var(--text-muted)'; msg.textContent = submit ? '提交中…' : '保存中…'; }
  const now = new Date().toISOString();
  const data = { sections, school_name: p.school_name || '', faculty: p.faculty || '', department: p.department || '', updated_at: now };
  if (!isMail) data.requirement = kind === RIYU_INTERVIEW_KIND ? null : (p.plan_requirement || null);
  if (isMail) {
    const meta = Object.assign({}, riyuMeta(sub));
    RS_META_FIELDS.forEach(f => {
      const el = document.getElementById(`rs_${idx}_m_${f}`);
      if (el) meta[f] = (el.value || '').trim();
    });
    if (isInq) {
      // 关于哪所志望校：选了就记下学校（也写进 school_name 等列，老师端直接显示）；「不指定学校」则清空
      const lp = riyuStudentPlans().find(x => riyuKeyOf(x) === (meta.link || ''));
      meta.link_key = lp ? riyuKeyOf(lp) : '';
      delete meta.link;
      Object.assign(data, { school_name: lp ? lp.school_name || '' : '', faculty: lp ? lp.faculty || '' : '', department: lp ? lp.department || '' : '' });
    }
    delete meta.link;
    data.mail_meta = meta;
  }
  if (submit) {
    data.status = 'submitted'; data.submitted_at = now;
    data.history = riyuHistory(sub).concat([{ at: now, by: studyStudent.name, action: 'submit' }]);
  }
  try {
    let row;
    if (sub) {
      const r = await sb(`/rest/v1/riyu_submissions?id=eq.${encodeURIComponent(sub.id)}`, 'PATCH', data);
      row = Object.assign(sub, data, (r || [])[0] || {});
    } else {
      const ins = Object.assign({ id: `rs-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, student_id: studyStudent.id, kind, school_key: key, status: 'draft', history: [] }, data);
      const r = await sb('/rest/v1/riyu_submissions', 'POST', ins);
      row = (r || [])[0] || ins;
      rsState.subs.push(row);
      if (it.blank) rsState.blanks = rsState.blanks.filter(k => k !== key);
    }
    riyuStudentCollect();
    delete rsState.metaDrafts[key];   // 已保存，之后以数据库里的为准
    rsState.flash = {};
    rsState.flash[key] = submit ? '已提交！老师会修改后给你批复，批复版本会出现在这里。' : '✓ 草稿已保存';
    riyuStudentRender();
  } catch (e) {
    if (msg) msg.textContent = '';
    alert((submit ? '提交' : '保存') + '失败：' + e.message);
  }
}

// ══════════════════════════════════
// 出愿材料 Tab（清单 material_items + 自己的准备情况 student_materials；见 shared/materials.js）
// ══════════════════════════════════
let smState = { track: '', items: [], rows: [], subs: [], err: '', openItem: null };
async function studyMatLoad() {
  const track = matTrackOf(studyStudent);
  let items = [], rows = [], subs = [], err = '';
  await Promise.all([
    matLoadItems(track).then(r => { items = r || []; }).catch(e => { err = e.message; }),
    sb(`/rest/v1/student_materials?student_id=eq.${encodeURIComponent(studyStudent.id)}&select=*`).then(r => { rows = r || []; }).catch(() => {}),
    sb(`/rest/v1/riyu_submissions?student_id=eq.${encodeURIComponent(studyStudent.id)}&kind=in.(${matDocKinds(track).join(',')})&select=*`).then(r => { subs = r || []; }).catch(() => {}),
  ]);
  items = matItemsFor(items, studyStudent);
  smState = { track, items, rows, subs, err, openItem: smState.openItem || null };
  if (!err) { studyData.matItems = items; studyData.matRows = rows; }
  studyMatRender();
}
// 出愿材料：默认只显示小方框；点一个方框，在网格下方展开「如何准备 / 参考例子 / 样本」和编辑项（一次只展开一项）
function studyMatRender() {
  const wrap = document.getElementById('study_mat_wrap'); if (!wrap) return;
  const { track, items, rows, subs } = smState;
  if (smState.err) { wrap.innerHTML = `<div style="font-size:12px;color:var(--danger);padding:16px">读取失败：${escA(smState.err)}（请刷新重试）</div>`; return; }
  if (!items.length) { wrap.innerHTML = `<div style="text-align:center;padding:36px;color:var(--text-muted);font-size:12px">${track === 'gakubu' ? '学部' : '大学院'}的出愿材料清单还没有发布，请等待老师通知</div>`; return; }
  const riyuC = matCounts(studyData.schoolPlans || [], subs, track);
  const pg = matProgress(items, rows, riyuC);
  const inp = 'font-size:12px;padding:6px 8px;border:1px solid var(--border);border-radius:3px;background:var(--bg);font-family:inherit';
  const it = items.find(x => x.id === smState.openItem);
  let edit = '';
  if (it) {
    const files = matFiles(it);
    const guide = `${(it.guide || '').trim() ? `<div style="line-height:1.8;margin-bottom:6px"><div style="font-weight:600;color:var(--text-primary);margin-bottom:2px">如何准备</div>${matMd(it.guide)}</div>` : ''}
      ${(it.example || '').trim() ? `<div style="line-height:1.8;margin-bottom:6px"><div style="font-weight:600;color:var(--text-primary);margin-bottom:2px">参考例子</div>${matMd(it.example)}</div>` : ''}
      ${files.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">${files.map(f => /\.pdf(\?|$)/i.test(f.url || f.name || '')
        ? `<a href="${escA(f.url)}" target="_blank" style="font-size:11px;color:var(--accent);border:1px solid var(--border);border-radius:3px;padding:4px 10px">📄 ${escA(f.name || '样本 PDF')}</a>`
        : `<a href="${escA(f.url)}" target="_blank" title="点开看大图"><img src="${escA(f.url)}" loading="lazy" style="width:96px;height:96px;object-fit:cover;border-radius:4px;border:1px solid var(--border)"></a>`).join('')}</div>` : ''}`;
    const guideBlock = guide.trim() ? `<div style="font-size:11px;color:var(--text-secondary);border-bottom:1px solid var(--border-light);padding-bottom:6px;margin-bottom:8px">${guide}</div>` : '';
    if (matIsDoc(it)) {
      // 问询邮件：没有学校要问时，可以标记「不需要」（记在 student_materials：status=ready + 备注「不需要」）
      const noneRow = it.kind === 'inquiry_mail' ? rows.find(x => x.item_id === it.id) : null;
      const isNone = !!(noneRow && noneRow.status === 'ready');
      const noneBar = it.kind === 'inquiry_mail' ? `<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;font-size:11px;color:var(--text-secondary)">
          <span onclick="studyMatInqNone('${escA(it.id)}',${isNone ? 'false' : 'true'})" class="filter-chip${isNone ? ' active' : ''}" style="cursor:pointer">没有要问学校的问题 · 不需要问询邮件${isNone ? ' ✓' : ''}</span>
          ${isNone ? '<span>已标记为不需要；如果之后需要问学校，再点一次取消，然后新建邮件</span>' : ''}</div>` : '';
      edit = `<div style="font-size:13px;font-weight:600;margin-bottom:6px">${escA(it.name)}</div>${guideBlock}${noneBar}${riyuStudentShell(matDocKind(it, track))}`;
    } else {
      const r = rows.find(x => x.item_id === it.id) || {};
      edit = `<div style="font-size:13px;font-weight:600;margin-bottom:6px">${escA(it.name)}</div>${guideBlock}
        ${matEditFieldsHtml('sm_ed', r, "matFieldsToggle('sm_ed')", inp)}
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px">
          <button onclick="studyMatOpen('')" style="font-size:12px;border:1px solid var(--border);background:none;border-radius:4px;padding:6px 14px;cursor:pointer;font-family:inherit">收起</button>
          <button id="sm_ed_btn" onclick="studyMatSave('${escA(it.id)}')" style="background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:4px;padding:6px 16px;font-size:12px;cursor:pointer;font-family:inherit">保存</button>
        </div>`;
    }
  }
  wrap.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
      <div style="font-size:12px;color:var(--text-secondary)">已准备 <b style="color:var(--accent)">${pg.ready} / ${pg.total}</b> 项</div>
      <div style="flex:1;min-width:120px;height:3px;background:var(--border-light);border-radius:2px;overflow:hidden"><div style="height:100%;width:${pg.total ? Math.round(pg.ready / pg.total * 100) : 0}%;background:var(--ok)"></div></div>
    </div>
    ${matBoxesHtml(items, rows, riyuC, smState.openItem, id => `studyMatOpen('${escA(id)}')`)}
    ${edit ? `<div style="border:1px solid var(--accent);border-radius:5px;padding:12px 14px;margin-top:10px;background:var(--surface)">${edit}</div>` : ''}`;
}
function studyMatOpen(id) {
  if (typeof riyuStudentCollect === 'function') riyuStudentCollect();   // 志望理由书还没保存的内容先记下
  smState.openItem = (!id || smState.openItem === id) ? null : id;
  studyMatRender();
}
async function studyMatInqNone(itemId, on) {
  if (typeof riyuStudentCollect === 'function') riyuStudentCollect();
  try {
    const saved = await matUpsert({ student_id: studyStudent.id, item_id: itemId, status: on ? 'ready' : 'todo', expected_date: null, issued_date: null, copies: null, note: on ? '不需要' : null });
    const i = smState.rows.findIndex(x => x.item_id === itemId);
    if (i >= 0) smState.rows[i] = saved; else smState.rows.push(saved);
    studyMatRender();
  } catch (e) { alert('保存失败：' + e.message); }
}
async function studyMatSave(itemId) {
  const it = smState.items.find(x => x.id === itemId); if (!it) return;
  const row = matFieldsRow('sm_ed', studyStudent.id, it.id);
  const btn = document.getElementById('sm_ed_btn'); if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
  try {
    const saved = await matUpsert(row);
    const i = smState.rows.findIndex(x => x.item_id === it.id);
    if (i >= 0) smState.rows[i] = saved; else smState.rows.push(saved);
    smState.openItem = null;
    studyMatRender();
  } catch (e) { if (btn) { btn.disabled = false; btn.textContent = '保存'; } alert('保存失败：' + e.message); }
}

// ══════════════════════════════════
// 计划书 Tab（三步骤）
// ══════════════════════════════════

// 大学院「计划书」Tab 顶部的文书切换：研究计划书 ｜ 联系教授邮件 ｜ 问询邮件
// 邮件 chip 只在管理端「文书指导」保存过对应指导（writing_guides 有该 kind）时出现，不依赖出愿材料清单里有没有条目
let studyPlanDoc = '';          // '' = 研究计划书；否则是 grad_prof_mail / grad_inquiry_mail / grad_interview
let studyPlanSubs = {};         // kind → 该生的提交记录（chip 上的进度用）
function renderPlanTab() {
  // 学部学生：本 tab 是「志望理由书」，按志望校逐校填写（大学院仍是研究计划书）
  if (studyIsGakubu()) return renderRiyuTab();
  setTimeout(studyPlanBarLoad, 0);
  const mail = studyPlanDoc;
  return `<div id="plan_doc_bar"></div>
    <div id="plan_doc_research" style="${mail ? 'display:none' : ''}">${renderPlanResearchHtml()}</div>
    <div id="plan_doc_mail">${mail ? riyuStudentShell(mail) : ''}</div>`;
}
async function studyPlanBarLoad() {
  const bar = document.getElementById('plan_doc_bar'); if (!bar) return;
  await riyuMailSavedLoad(true);
  if (typeof ivbForStudent === 'function') await ivbForStudent(studyStudent, ivbDefaultPlan(studyData.schoolPlans || [])).catch(() => {});   // 面试准备：该专业有已公开题库才显示
  const kinds = riyuPlanKindsFor(studyStudent);
  if (!kinds.length) {
    if (studyPlanDoc) { studyPlanDoc = ''; const r = document.getElementById('plan_doc_research'); if (r) r.style.display = ''; const m = document.getElementById('plan_doc_mail'); if (m) m.innerHTML = ''; }
    bar.innerHTML = ''; return;
  }
  try {
    const rows = await sb(`/rest/v1/riyu_submissions?student_id=eq.${encodeURIComponent(studyStudent.id)}&kind=in.(${RIYU_PLAN_KINDS.join(',')})&select=*`, 'GET', null, { cache: 'no-store' });
    studyPlanSubs = {};
    RIYU_PLAN_KINDS.forEach(k => { studyPlanSubs[k] = (rows || []).filter(x => x.kind === k); });
  } catch (e) { studyPlanSubs = studyPlanSubs || {}; }
  if (studyPlanDoc && kinds.indexOf(studyPlanDoc) < 0) studyPlanDoc = '';
  studyPlanBarRender();
}
function studyPlanBarRender() {
  const bar = document.getElementById('plan_doc_bar'); if (!bar) return;
  const kinds = riyuPlanKindsFor(studyStudent); if (!kinds.length) { bar.innerHTML = ''; return; }
  const plans = studyData.schoolPlans || [];
  const subsAll = [].concat(studyPlanSubs.grad_prof_mail || [], studyPlanSubs.grad_inquiry_mail || []);
  const c = matCounts(plans, subsAll, 'grad').byKind;
  const text = {
    grad_prof_mail: (!plans.length ? '请先选志望校' : `已提交 ${c.grad_prof_mail.submitted}/${c.grad_prof_mail.total} 校${c.grad_prof_mail.agreed ? ' · 同意 ' + c.grad_prof_mail.agreed : ''}`),
    grad_inquiry_mail: c.grad_inquiry_mail.total ? `已写 ${c.grad_inquiry_mail.total} 封` : '还没写',
    grad_interview: (typeof ivsChipText === 'function' ? ivsChipText(studyPlanSubs.grad_interview) : ''),
  };
  const chip = (k, name, sub) => `<span style="cursor:pointer;padding:5px 12px;border-radius:3px;font-size:12px;border:1px solid ${studyPlanDoc === k ? 'var(--accent)' : 'var(--border)'};background:${studyPlanDoc === k ? 'var(--btn-bg,#efe9e1)' : 'var(--surface)'};color:${studyPlanDoc === k ? 'var(--btn-fg,#3a2e24)' : 'var(--text-secondary)'};font-weight:${studyPlanDoc === k ? '600' : '400'}" onclick="studyPlanDocSwitch('${k}')">${name}${sub ? `<span style="font-size:10px;opacity:.8;margin-left:6px">${escA(sub)}</span>` : ''}</span>`;
  bar.innerHTML = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">${chip('', '研究计划书', '')}${kinds.map(k => chip(k, k === RIYU_INTERVIEW_KIND ? '面试准备' : RIYU_DOC_NAME[k], text[k])).join('')}</div>`;
}
function studyPlanDocSwitch(k) {
  if (typeof ivsFlush === 'function') ivsFlush();   // 面试准备里还没保存的内容先存
  if (studyPlanDoc && typeof riyuStudentCollect === 'function') riyuStudentCollect();   // 邮件里还没保存的内容先记下
  studyPlanDoc = k || '';
  const r = document.getElementById('plan_doc_research'), m = document.getElementById('plan_doc_mail');
  if (r) r.style.display = studyPlanDoc ? 'none' : '';
  if (m) m.innerHTML = studyPlanDoc ? riyuStudentShell(studyPlanDoc) : '';
  studyPlanBarRender();
}
function renderPlanResearchHtml() {
  const d = studyData.planDraft || {};
  let refs = [];
  try { refs = d.prior_research_list ? JSON.parse(d.prior_research_list) : []; } catch(e) {}
  const refFields = studyRefFields();
  const cat = studyPlanCat();
  let df = {};
  try { df = d.draft_fields ? JSON.parse(d.draft_fields) : {}; } catch(e) {}
  const draftDefs = STUDY_DRAFT_FIELDS[cat] || null;

  const hasDone = (studyData.planVersions || []).length > 0 || !!d.draft_file_url;
  return `<div>
    ${hasDone ? '<details style="margin-bottom:20px"><summary style="cursor:pointer;font-size:12px;font-weight:700;padding-bottom:8px;border-bottom:2px solid var(--border-light);margin-bottom:12px">草稿（已收起，点开查看）</summary>'
      : '<div style="font-size:11px;color:var(--text-2,#5a5650);background:var(--bg,#f7f5f0);border:1px dashed var(--border);border-radius:3px;padding:8px 12px;margin-bottom:14px">请先按草稿流程撰写（Step 1 → Step 2），老师确认后再上传完成稿</div>'}
    <!-- 步骤1：先行研究 -->
    <div style="margin-bottom:20px">
      <div style="font-size:12px;font-weight:700;margin-bottom:12px;padding-bottom:8px;border-bottom:2px solid var(--border-light)">
        Step 1 · 先行研究整理
      </div>

      <!-- 添加文献 -->
      <div style="background:var(--surface);border:1px solid var(--border-light);border-radius:4px;padding:14px;margin-bottom:12px">
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:10px">按以下格式添加已读文献：</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:6px;margin-bottom:8px">
          ${refFields.map(f => `<input id="ref_f_${f.k}" placeholder="${escA(f.label)}" style="font-size:11px;padding:6px 8px;border:1px solid var(--border);border-radius:2px;background:var(--bg)">`).join('')}
        </div>
        <button onclick="studyAddRef()" style="font-size:11px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;padding:6px 14px;cursor:pointer;font-family:inherit">＋ 添加</button>
      </div>

      <!-- 文献列表 -->
      <div id="study_ref_list">
        ${refs.length ? `
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <div style="font-size:11px;font-weight:600">已整理文献（${refs.length}条）</div>
          <select onchange="studySortRefs(this.value)" style="font-size:10px;padding:2px 6px;border:1px solid var(--border);border-radius:2px;background:var(--surface)">
            <option value="order">添加顺序</option>
            <option value="year">按年份</option>
            <option value="author">按作者</option>
          </select>
        </div>
        <div style="border:1px solid var(--border-light);border-radius:3px;overflow-x:auto">
          <table style="width:100%;border-collapse:collapse;font-size:11px">
            <thead><tr style="background:var(--bg)">
              ${refFields.map(f => `<th style="padding:6px 8px;text-align:left;font-weight:600;color:var(--text-muted);border-bottom:1px solid var(--border-light)">${f.label}</th>`).join('')}
              <th style="padding:4px;border-bottom:1px solid var(--border-light)"></th>
            </tr></thead>
            <tbody>
              ${refs.map((r,i) => {
                const note = studyRefNoteHtml(r, i);
                return `<tr style="border-bottom:${note?'none':'1px solid var(--border-light)'};background:${i%2===0?'var(--surface)':'var(--bg)'}">
                ${refFields.map(f => `<td style="padding:7px 8px;font-size:10px">${escA(r[f.k]||'')}</td>`).join('')}
                <td style="padding:4px 6px"><button onclick="studyDeleteRef(${i})" title="删除该条文献" style="font-size:10px;background:none;border:none;cursor:pointer;color:var(--danger)">✕</button></td>
              </tr>${note?`<tr style="border-bottom:1px solid var(--border-light);background:${i%2===0?'var(--surface)':'var(--bg)'}"><td colspan="${refFields.length+1}" style="padding:0 8px 7px">${note}</td></tr>`:''}`;
              }).join('')}
            </tbody>
          </table>
        </div>` : '<div style="text-align:center;padding:20px;color:var(--text-muted);font-size:11px;border:1px dashed var(--border);border-radius:3px">暂无文献，请在上方添加</div>'}
      </div>
    </div>

    <!-- 步骤2：草稿撰写 -->
    <div style="margin-bottom:20px">
      <div style="font-size:12px;font-weight:700;margin-bottom:12px;padding-bottom:8px;border-bottom:2px solid var(--border-light)">
        Step 2 · 计划书草稿
      </div>
      <div style="background:var(--surface);border:1px solid var(--border-light);border-radius:4px;padding:14px">
        <div class="study-cols2">
        ${draftDefs ? draftDefs.map(f => studyDraftFieldHtml(f, df)).join('') : `
        <div class="sc-full" style="margin-bottom:10px">
          <label style="font-size:10px;color:var(--text-muted);display:block;margin-bottom:3px">问题意识（你的研究问题是什么？）</label>
          <textarea id="spd_q" rows="3" style="width:100%;font-size:12px;padding:7px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit;resize:vertical">${escA(d.research_question||'')}</textarea>
        </div>
        <div class="sc-full" style="margin-bottom:10px">
          <label style="font-size:10px;color:var(--text-muted);display:block;margin-bottom:3px">研究方法</label>
          <textarea id="spd_m" rows="2" style="width:100%;font-size:12px;padding:7px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit;resize:vertical">${escA(d.methodology||'')}</textarea>
        </div>`}
        </div>
        <div style="margin-bottom:10px">
          <label style="font-size:10px;color:var(--text-muted);display:block;margin-bottom:3px">草稿进展说明（进展情况、遇到的问题等）</label>
          <textarea id="spd_dn" rows="2" style="width:100%;font-size:12px;padding:7px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit;resize:vertical">${escA(d.draft_notes||'')}</textarea>
        </div>
        <button onclick="studySaveDraft()" style="font-size:12px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;padding:7px 18px;cursor:pointer;font-family:inherit">保存草稿</button>
        <span id="spd_save_msg" style="font-size:11px;margin-left:10px"></span>
        ${typeof planRvStudentHtml==='function' && !(studyData.planVersions||[]).length ?planRvStudentHtml(d):''}${d.teacher_comment?`<div style="background:var(--ok-bg);border-radius:3px;padding:10px;margin-top:10px;font-size:11px;color:var(--ok)">💬 老师批注：${d.teacher_comment}</div>`:''}
      </div>
    </div>

    ${hasDone ? '</details>' : ''}
    <!-- 步骤3：完成稿上传（按版本） -->
    <div>
      <div style="font-size:12px;font-weight:700;margin-bottom:12px;padding-bottom:8px;border-bottom:2px solid var(--border-light)">
        Step 3 · 完成稿上传（按版本）
      </div>
      <div style="background:var(--surface);border:1px solid var(--border-light);border-radius:4px;padding:14px">
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:6px">用途</div>
        <div id="spd_purpose" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${studyPurposeChipsHtml()}</div>
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:6px">上传计划书文件（.doc / .docx / .pdf），每次上传都是新的一版，以前的版本都会保留</div>
        <input type="file" id="spd_file" accept=".doc,.docx,.pdf" style="font-size:11px;margin-bottom:8px;display:block">
        <input id="spd_vnote" placeholder="这一版改了什么（可选）" style="width:100%;box-sizing:border-box;font-size:11px;padding:6px 8px;border:1px solid var(--border);border-radius:2px;background:var(--bg);margin-bottom:10px">
        <button onclick="studyUploadDraft()" style="font-size:12px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;padding:7px 18px;cursor:pointer;font-family:inherit">上传</button>
        <span id="spd_upload_msg" style="font-size:11px;margin-left:10px"></span>
        <div style="font-size:12px;font-weight:600;margin-top:16px;padding-top:10px;border-top:1px solid var(--border-light)">已上传的版本</div>
        ${docvStudentListHtml(studyData.planVersions)}
      </div>
    </div>
  </div>`;
}

async function studyAddRef() {
  const fields = studyRefFields();
  const ref = {};
  fields.forEach(f => { const el = document.getElementById('ref_f_' + f.k); ref[f.k] = el ? el.value.trim() : ''; });
  if (!ref.author && !ref.title) { alert('请至少填写著者或题目'); return; }
  const d = studyData.planDraft || {};
  let refs = [];
  try { refs = d.prior_research_list ? JSON.parse(d.prior_research_list) : []; } catch(e) {}
  refs.push(ref);
  await studySavePlanField({ prior_research_list: JSON.stringify(refs) });
  switchStudyTab('plan');
}

async function studyDeleteRef(idx) {
  const d = studyData.planDraft || {};
  const refs = d.prior_research_list ? JSON.parse(d.prior_research_list) : [];
  const r = refs[idx];
  if (!r) return;
  // 防误删：确认后才删除
  const who = [r.author, r.year].filter(Boolean).join(' ');
  const what = r.title || r.keyword || '';
  const label = [who, what].filter(Boolean).join('《') + (what ? '》' : '');
  if (!confirm(`确定删除第 ${idx + 1} 条文献吗？\n\n${label || '（该条文献）'}\n\n删除后不可恢复。`)) return;
  refs.splice(idx, 1);
  await studySavePlanField({ prior_research_list: JSON.stringify(refs) });
  switchStudyTab('plan');
}

// 老师标注（只读）：teacher_ref_notes = { refKey: {tags:[],comment,rating,by,at} }
function studyRefKey(r, i) { return String(r && (r.title || r.keyword) || '') .trim() || ('#' + i); }
function studyTeacherRefNotes() {
  const d = studyData.planDraft || {};
  const v = d.teacher_ref_notes;
  if (!v) return {};
  try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return {}; }
}
function studyRefNoteHtml(r, i) {
  const n = studyTeacherRefNotes()[studyRefKey(r, i)];
  if (!n || (!(n.tags || []).length && !n.comment && !n.rating)) return '';
  return `<div style="margin-top:4px;font-size:10px;color:var(--text-2);background:var(--ok-bg,#eef7f0);border-left:2px solid var(--ok,#2e7d52);border-radius:2px;padding:4px 7px">
    <span style="color:var(--ok,#2e7d52);font-weight:600">老师标注</span>
    ${n.rating ? `<span style="margin-left:6px">${escA(n.rating)}</span>` : ''}
    ${(n.tags || []).map(t => `<span style="display:inline-block;background:var(--surface);border:1px solid var(--border-light);border-radius:2px;padding:0 5px;margin-left:4px">${escA(t)}</span>`).join('')}
    ${n.comment ? `<div style="margin-top:2px">${escA(n.comment)}</div>` : ''}
  </div>`;
}

function studySortRefs(by) {
  const d = studyData.planDraft || {};
  const refs = d.prior_research_list ? JSON.parse(d.prior_research_list) : [];
  if (by === 'year') refs.sort((a,b) => (a.year||'').localeCompare(b.year||''));
  else if (by === 'author') refs.sort((a,b) => (a.author||'').localeCompare(b.author||''));
  studyData.planDraft = { ...d, prior_research_list: JSON.stringify(refs) };
  switchStudyTab('plan');
}

async function studySaveDraft() {
  const dn = document.getElementById('spd_dn')?.value.trim() || '';
  const msg = document.getElementById('spd_save_msg');
  if (msg) msg.textContent = '保存中…';
  const cat = studyPlanCat();
  const defs = STUDY_DRAFT_FIELDS[cat] || null;
  const payload = { draft_notes: dn };
  if (defs) {
    const df = {};
    defs.forEach(f => {
      if (f.type === 'chips') {
        df[f.k] = [...document.querySelectorAll(`#spd_f_${f.k} [data-on="1"]`)].map(el => el.dataset.val);
      } else {
        const el = document.getElementById(`spd_f_${f.k}`);
        df[f.k] = el ? el.value.trim() : '';
      }
    });
    payload.draft_fields = JSON.stringify(df);
  } else {
    payload.research_question = document.getElementById('spd_q')?.value.trim() || '';
    payload.methodology = document.getElementById('spd_m')?.value.trim() || '';
  }
  await studySavePlanField(payload);
  if (msg) { msg.textContent = '✓ 已保存'; setTimeout(()=>{ if(msg) msg.textContent=''; }, 2000); }
}

// 完成稿「用途」：'' = 通用版，否则是志望校的 riyuKeyOf
let studyPurposeKey = '';
function studyPurposeChipsHtml() {
  const plans = studyData.schoolPlans || [];
  const chip = (k, label) => `<span onclick="studyPurposeSet(${JSON.stringify(k).replace(/"/g, '&quot;')})" style="cursor:pointer;padding:4px 11px;border-radius:3px;font-size:11px;border:1px solid ${studyPurposeKey === k ? 'var(--accent)' : 'var(--border)'};background:${studyPurposeKey === k ? 'var(--btn-bg,#efe9e1)' : 'var(--surface)'};font-weight:${studyPurposeKey === k ? '600' : '400'}">${escA(label)}</span>`;
  if (studyPurposeKey && !plans.some(p => riyuKeyOf(p) === studyPurposeKey)) studyPurposeKey = '';
  return chip('', '通用版') + plans.map(p => chip(riyuKeyOf(p), [p.school_name, p.faculty, p.department].filter(Boolean).join(' ') || '（未命名学校）')).join('');
}
function studyPurposeSet(k) {
  studyPurposeKey = k || '';
  const el = document.getElementById('spd_purpose'); if (el) el.innerHTML = studyPurposeChipsHtml();
}

async function studyUploadDraft() {
  const fileEl = document.getElementById('spd_file');
  const msg = document.getElementById('spd_upload_msg');
  if (!fileEl?.files[0]) { if(msg) msg.textContent = '请先选择文件'; return; }
  if (msg) msg.textContent = '上传中…';
  try {
    const plan = (studyData.schoolPlans || []).find(p => riyuKeyOf(p) === studyPurposeKey);
    const v = await docvCreate({
      student: studyStudent, docType: 'plan',
      schoolKey: plan ? studyPurposeKey : '',
      schoolName: plan ? [plan.school_name, plan.faculty, plan.department].filter(Boolean).join(' ') : '',
      file: fileEl.files[0], note: document.getElementById('spd_vnote')?.value || '', source: 'upload',
    });
    studyData.planVersions = [v].concat((studyData.planVersions || []).filter(x => x.id !== v.id));
    studyData.planDraft = { ...(studyData.planDraft || {}), draft_file_url: v.file_url };   // docvCreate 已把最新一版写回 student_plan_drafts.draft_file_url
    if (!studyData.planDraft.id) { try { studyData.planDraft = (await sb(`/rest/v1/student_plan_drafts?student_id=eq.${studyStudent.id}&select=*&limit=1`, 'GET', null, { cache: 'no-store' }))[0] || studyData.planDraft; } catch (e) {} }
    switchStudyTab('plan');
  } catch(e) { if(msg) msg.textContent = '上传失败：' + e.message; }
}

async function studySavePlanField(fields) {
  const d = studyData.planDraft;
  const data = { student_id: studyStudent.id, student_name: studyStudent.name, major: studyStudent.major, updated_at: new Date().toISOString(), ...fields };
  try {
    if (d?.id) {
      await sb(`/rest/v1/student_plan_drafts?id=eq.${d.id}`, 'PATCH', data);
      studyData.planDraft = { ...d, ...data };
    } else {
      data.id = `spd-${Date.now()}-${Math.random().toString(36).slice(2,4)}`;
      data.status = 'drafting';
      await sb('/rest/v1/student_plan_drafts', 'POST', data);
      studyData.planDraft = data;
    }
  } catch(e) { alert('保存失败：' + e.message); }
}


// ══════════════════════════════════
// 考学进度 Tab
// ══════════════════════════════════
// ── 备考规划：考试周期模型 ──
// 修士考试每年两轮：夏季（7月出愿・8月考试）、冬季（12月出愿・次年1月考试）。
// 各节点相对考试月 E 偏移固定：E-3 完成计划书草稿（最晚）、E-2 针对教授修改・参加说明会、
// E-1 出愿・过去问刷题、E 面试稿・考试、E+1〜E+2 等待结果・合格发表。
// 夏季对应 5/6/7/8 月，冬季对应 10/11/12/1 月，与通年进度安排一致。
const STUDY_PREP_MODELS = {
  summer: { label:'夏季考试路线（7月出愿・8月考试）', examMonth: 8 },
  winter: { label:'冬季考试路线（12月出愿・次年1月考试）', examMonth: 1 },
  next_summer: { label:'次年夏季路线（先打基础・次年7月出愿8月考试）', examMonth: 8, skipOne: true },
};

// 七个项目（与通年进度表一致）：月度节点（相对考试月E的偏移 → 内容）；red 中的偏移红底强调
// dl = 最晚节点偏移，dlName = 节点名称（用于倒计时文案）
const STUDY_ROADMAP_ROWS = [
  { key:'japanese', icon:'🈴', label:'日语', dl:-1, dlName:'成绩送分最晚',
    ms:{ '-2':'EJU 考试', '-1':'JLPT 考试・成绩送分', '0':'日语成绩确定' },
    ms2:{ '-9':'EJU 考试', '-8':'JLPT 考试（按冬季）', '-7':'日语成绩确定' }, dl2:-7, dlName2:'成绩确定最晚（按冬季要求）' },
  { key:'english', icon:'🔤', label:'英语', dl:-1, dlName:'成绩送分最晚',
    ms:{ '-3':'托福考试', '-2':'托业考试', '-1':'英语送分' },
    ms2:{ '-9':'托福考试', '-8':'托业考试（按冬季）', '-7':'英语成绩确定' }, dl2:-7, dlName2:'成绩确定最晚（按冬季要求）' },
  { key:'plan', icon:'📄', label:'研究计划书', dl:-3, dlName:'草稿完成最晚',
    ms:{ '-4':'问题意识・先行研究', '-3':'完成草稿（最晚）', '-2':'zemi 发表・针对教授修改', '-1':'针对出愿学校修改' },
    ms2:{ '-10':'问题意识・先行研究', '-8':'完成草稿（最晚12月）', '-6':'反复修改・zemi 发表', '-1':'针对出愿学校修改' }, dl2:-8, dlName2:'草稿完成最晚（提前至12月）' },
  { key:'school', icon:'🏫', label:'择校相关', dl:-2, dlName:'锁定教授最晚',
    ms:{ '-4':'完成初版出愿 list', '-3':'锁定教授', '-2':'针对教授修改计划书' },
    ms2:{ '-7':'完成初版出愿 list', '-3':'锁定教授', '-2':'针对教授修改计划书' }, dl2:-3 },
  { key:'materials', icon:'🗂', label:'材料准备', dl:-3, dlName:'证明备齐最晚', ms:{ '-4':'开具证明（3 个月内有效）', '-3':'证明备齐' } },
  { key:'apply', icon:'📮', label:'出愿相关', dl:-1, dlName:'出愿',
    ms:{ '-3':'联系教授', '-2':'参加说明会', '-1':'出愿' }, red:['-1'] },
  { key:'kakomon', icon:'✏️', label:'过去问备考', dl:0, dlName:'面试稿完成最晚',
    ms:{ '-3':'阅读教授论文', '-2':'笔试练习开始', '-1':'过去问刷题', '0':'面试稿・面试训练' } },
  { key:'exam', icon:'🎓', label:'大学院考试', dl:0, dlName:'考试',
    ms:{ '0':'考试期间', '1':'等待结果', '2':'合格发表' }, red:['0'] },
];

function studyPrepModelKey() {
  if (STUDY_PREP_MODELS[studyStudent && studyStudent.prep_model]) return studyStudent.prep_model;
  // 未手动选择时：按面谈预约里填写的出愿时期推导（夏季/冬季/次年）
  const bs = (studyData && studyData.bookings) || [];
  for (const b of bs) {
    if (b.exam_period === '次年出愿') return 'next_summer';
    if (b.exam_period === '冬季出愿') return 'winter';
    if (b.exam_period === '夏季出愿') return 'summer';
  }
  return 'summer';
}

async function studySetPrepModel(v) {
  if (!STUDY_PREP_MODELS[v]) return;
  studyStudent.prep_model = v;
  studyStudent.exam_plan = null;   // 以学生最后选的为准
  renderStudyTab();
  try { await sb(`/rest/v1/students?id=eq.${studyStudent.id}`, 'PATCH', { prep_model: v, exam_plan: null }); } catch(e) {}
}

// 解析 "26年4月" / "2026年4月" / "2026-04" → 月序号
function studyParseYm(str) {
  let m = /(\d{2,4})\s*年\s*(\d{1,2})\s*月/.exec(str || '');
  if (!m) m = /(\d{4})[\-\/\.](\d{1,2})/.exec(str || '');
  if (!m) return null;
  let y = +m[1]; if (y < 100) y += 2000;
  const mo = +m[2];
  return (mo >= 1 && mo <= 12) ? y * 12 + mo - 1 : null;
}

function buildStudyRoadmap() {
  const s = studyStudent;
  const latest = getLatestProgress(studyData.timeline);
  const plans = studyData.schoolPlans || [];
  const now = new Date();
  const nowIdx = now.getFullYear() * 12 + now.getMonth();
  const ymStr = i => `${Math.floor(i/12)}年${i%12+1}月`;

  // 在学期间：报名时间 signup_date（缺失时退回档案创建 created_at）〜到期 expiry_date
  // 到期缺失时按开始+11个月；两者都缺失时按本学年4月起显示12个月
  let ws = studyParseYm(s.signup_date);
  if (ws == null) ws = studyParseYm(s.contract_start);
  if (ws == null) ws = studyParseYm(s.created_at);
  let we = studyParseYm(s.expiry_date);
  if (we == null) we = studyParseYm(s.contract_end);
  const contractKnown = ws != null || we != null;
  if (ws == null && we != null) ws = we - 11;
  if (ws == null) { const y = now.getFullYear(), m = now.getMonth() + 1; ws = (m >= 4 ? y : y - 1) * 12 + 3; }
  if (we == null || we < ws) we = ws + 11;
  const signupIdx = studyParseYm(s.signup_date) != null ? studyParseYm(s.signup_date) : (contractKnown ? ws : null);
  let total = we - ws + 1;

  // 当前考试周期：管理员手动设的 exam_plan 优先（与考学进度卡片同一函数）；否则所选路线下一次考试月
  const ep = (typeof pgcExamPlan === 'function') ? pgcExamPlan(s) : null;
  const modelKey = ep ? ep.season : studyPrepModelKey();
  const model = STUDY_PREP_MODELS[modelKey];
  const nextExamIdx = examMonth => { let e = now.getFullYear() * 12 + (examMonth - 1); while (e < nowIdx) e += 12; return e; };
  let examIdx;
  if (ep) examIdx = ep.season === 'summer' ? ep.y * 12 + 7 : (ep.y + 1) * 12;
  else {
    examIdx = nextExamIdx(model.examMonth);
    if (model.skipOne) examIdx += 12; // 次年路线：跳过最近一轮
  }
  const examLabel = ep ? `${ep.y}年${ep.season === 'summer' ? '夏季' : '冬季'}考试` : '';

  // 显示窗口
  let dispS = ws, dispE = we;
  if (ep) {
    // 以目标考试为准：起点 = max(报名月, E+最早偏移)，终点 = E+最晚偏移
    let minOff = 0, maxOff = 0;
    STUDY_ROADMAP_ROWS.forEach(r0 => {
      const ms = (model.skipOne && r0.ms2) ? r0.ms2 : r0.ms;
      Object.keys(ms).forEach(k => { minOff = Math.min(minOff, +k); maxOff = Math.max(maxOff, +k); });
    });
    ws = signupIdx != null ? Math.max(signupIdx, examIdx + minOff) : examIdx + minOff;
    we = examIdx + maxOff;
    if (we < ws) ws = we;
    total = we - ws + 1;
    dispS = ws; dispE = we;
  }
  if (total > 14) { dispS = Math.max(ws, Math.min(nowIdx - 2, we - 13)); dispE = Math.min(we, dispS + 13); }
  const otherKey = modelKey === 'winter' ? 'summer' : 'winter';
  const altExamIdx = nextExamIdx(STUDY_PREP_MODELS[otherKey].examMonth);

  // 各项目状态与当前进度文字（来自进度记录/计划书/志望校/学生档案）
  const jp = latest.japanese || '', en = latest.english || '', plan = latest.plan || '', apply = latest.apply || '', exam = latest.exam || '';
  const isDone = (k, v) => typeof PROGRESS_DONE !== 'undefined' && (PROGRESS_DONE[k] || []).includes(v);
  let refsCount = 0;
  try { refsCount = studyData.planDraft && studyData.planDraft.prior_research_list ? JSON.parse(studyData.planDraft.prior_research_list).length : 0; } catch(e) {}
  // 逐校推进与计划书填写实况（与考学进度卡片同一套推导，保证两处一致）
  const dObj = studyData.planDraft || {};
  const draftUploaded = !!dObj.draft_file_url;
  let draftFilled = false;
  try {
    const df1 = dObj.draft_fields ? JSON.parse(dObj.draft_fields) : {};
    draftFilled = Object.values(df1).some(v => Array.isArray(v) ? v.length : String(v || '').trim());
  } catch(e) {}
  if (!draftFilled) draftFilled = ['research_question','methodology','draft_notes'].some(f => String(dObj[f] || '').trim());
  const profOkN = plans.filter(p => ['prof_ok','applied','passed'].includes(p.status)).length;
  const contactedN = plans.filter(p => p.status === 'contacted').length;
  const appliedN = plans.filter(p => ['applied','passed'].includes(p.status)).length;
  const passedN = plans.filter(p => p.status === 'passed').length;
  const kakomonN = plans.filter(p => p.kakomon_started).length;
  const interviewN = plans.filter(p => p.interview_draft_done).length;
  const stateOf = {
    japanese: { done: isDone('japanese', jp), active: !!jp, cur: [jp || '未填写', s.japanese_score || ''].filter(Boolean).join(' · ') },
    english:  { done: isDone('english', en), active: !!en, cur: [en || '未填写', s.english_score || ''].filter(Boolean).join(' · ') },
    plan:     { done: plan === '已完成' || draftUploaded,
                active: ['收集资料中','在收集材料','撰写中','修改中'].includes(plan) || draftFilled || refsCount > 0,
                cur: [plan || (draftUploaded ? '已完成' : draftFilled ? '撰写中' : refsCount ? '在收集材料' : '未填写'), refsCount ? `文献 ${refsCount} 条` : '', draftUploaded ? '📎 完成稿已上传' : ''].filter(Boolean).join(' · ') },
    school:   { done: profOkN > 0, active: plans.length > 0 || ['择校确认中','联系教授中'].includes(apply),
                cur: (plans.length ? `已选 ${plans.length}/6 校` : '未选校') + (contactedN ? ` · 已发邮件 ${contactedN} 校` : '') + (profOkN ? ` · 教授OK ${profOkN} 校` : '') },
    apply:    { done: appliedN > 0 || ['已出愿','已合格'].includes(apply), active: ['联系教授中','材料准备中'].includes(apply) || contactedN > 0,
                cur: appliedN ? `已出愿 ${appliedN} 校` : (apply || '未开始') },
    materials: (() => {
      const mi = (studyData.matItems || []).filter(it => !matIsDoc(it)), mr = studyData.matRows || [];
      const stOf = it => ((mr.find(x => x.item_id === it.id) || {}).status) || 'todo';
      const rd = mi.filter(it => stOf(it) === 'ready').length, ap = mi.filter(it => stOf(it) === 'applying').length;
      return { done: mi.length > 0 && rd === mi.length, active: rd + ap > 0,
               cur: mi.length ? `已准备 ${rd}/${mi.length} 项` + (ap ? ` · 申请中 ${ap} 项` : '') : '材料清单未录入' };
    })(),
    kakomon:  { done: isDone('exam', exam), active: !!exam || kakomonN > 0 || interviewN > 0,
                cur: [(kakomonN ? `过去问已开始 ${kakomonN} 校` : ''), (interviewN ? `面试稿完成 ${interviewN} 校` : ''), (typeof ivsTimelineText === 'function' ? ivsTimelineText() : ''), exam || ''].filter(Boolean).join(' · ') || '未开始' },
    exam:     { done: passedN > 0 || apply === '已合格', active: appliedN > 0 || apply === '已出愿',
                cur: passedN ? `合格 ${passedN} 校 🎉` : apply === '已合格' ? '已合格' : appliedN ? `已出愿 ${appliedN} 校・待考试` : '—' },
  };

  // 倒计时与判定：提前完成→鼓励；剩1个月/本月→紧急提醒；超期→红色标注
  const useAlt = !!model.skipOne;
  const rows = STUDY_ROADMAP_ROWS.map(r0 => {
    const r = Object.assign({}, r0, useAlt ? {
      ms: r0.ms2 || r0.ms,
      dl: (r0.dl2 != null ? r0.dl2 : r0.dl),
      dlName: r0.dlName2 || r0.dlName,
    } : {});
    const st = stateOf[r.key];
    const dlIdx = examIdx + r.dl;
    const left = dlIdx - nowIdx;
    let vt, vc;
    if (st.done) {
      vt = r.key === 'exam' ? '🎉 已合格，恭喜！' : left > 0 ? '✓ 已完成，进度领先，继续保持！' : '✓ 已完成';
      vc = 'var(--success)';
    }
    else if (left > 1)   { vt = `距${r.dlName}（${ymStr(dlIdx)}）还剩 ${left} 个月`; vc = st.active ? 'var(--success)' : 'var(--text-secondary)'; }
    else if (left === 1) { vt = `⚠ 距${r.dlName}仅剩 1 个月，请抓紧`; vc = 'var(--warning)'; }
    else if (left === 0) { vt = `⚠ ${r.dlName}就在本月！`; vc = 'var(--danger)'; }
    else                 { vt = `✗ 已超${r.dlName} ${-left} 个月`; vc = 'var(--danger)'; }
    return Object.assign({}, r, { dlIdx, left, status: st.done ? 'done' : st.active ? 'active' : 'todo', cur: st.cur, vt, vc });
  });

  // 面谈分布（每月次数）
  const meetDots = {};
  (studyData.bookings || []).filter(b => b.status !== 'cancelled' && b.slot_date).forEach(b => {
    const m2 = /^(\d{4})-(\d{2})/.exec(b.slot_date); if (!m2) return;
    const i = (+m2[1]) * 12 + (+m2[2]) - 1; if (i >= dispS && i <= dispE) meetDots[i] = (meetDots[i] || 0) + 1;
  });

  // 错过本轮时推荐更近的考试时间点
  let banner = '';
  if (altExamIdx < examIdx) {
    banner = `💡 距离所选路线的下一次考试（${ymStr(examIdx)}）还有 ${examIdx - nowIdx} 个月；更近的考试机会是${STUDY_PREP_MODELS[otherKey].label}——${ymStr(altExamIdx - 1)}出愿・${ymStr(altExamIdx)}考试。如需转换请在右上角切换路线。`;
  }

  return { ws, we, total, contractKnown, signupIdx, examLabel, dispS, dispE, nowIdx, examIdx, rows, meetDots, ymStr, modelKey, banner };
}

function renderStudyRoadmap() {
  const R = buildStudyRoadmap();
  const months = []; for (let i = R.dispS; i <= R.dispE; i++) months.push(i);

  const headCells = months.map(i => {
    const y = Math.floor(i/12), m = i%12+1;
    const isNow = i === R.nowIdx;
    const yearMark = (i === R.dispS || m === 1) ? `<div style="font-size:8px;color:var(--text-muted)">'${String(y).slice(2)}</div>` : '<div style="font-size:8px">&nbsp;</div>';
    return `<th style="padding:4px 3px;text-align:center;font-weight:${isNow?'700':'600'};color:${isNow?'var(--accent)':'var(--text-secondary)'};border-bottom:1px solid var(--border-light);border-left:1px solid var(--border-light);${isNow?'background:var(--accent-light)':''}">${yearMark}${m}月${isNow?'<div style="font-size:8px">本月</div>':''}</th>`;
  }).join('');

  const bodyRows = R.rows.map(r => {
    const cells = months.map(i => {
      const isNow = i === R.nowIdx;
      const off = String(i - R.examIdx);
      const text = r.ms[off] || '';
      const isRed = text && (r.red || []).includes(off);
      const cell = text
        ? (isRed
          ? `<div style="margin:3px 2px;padding:4px 3px;border-radius:2px;background:var(--danger);color:#fff;font-weight:700;font-size:9px;text-align:center;line-height:1.4">${text}</div>`
          : `<div style="margin:3px 2px;padding:4px 3px;border-radius:2px;background:var(--bg);border:1px solid var(--border-light);font-size:9px;text-align:center;line-height:1.4;color:var(--text-primary)">${text}</div>`)
        : '';
      return `<td style="padding:0;vertical-align:middle;border-bottom:1px solid var(--border-light);border-left:1px solid var(--border-light);${isNow?'background:var(--accent-light)':''}">${cell}</td>`;
    }).join('');
    return `<tr>
      <td style="padding:6px 8px;white-space:nowrap;border-bottom:1px solid var(--border-light)">
        <div style="font-size:11px;color:var(--text-primary);font-weight:600">${r.icon} ${r.label}</div>
        <div style="font-size:9px;color:${r.vc};margin-top:1px">${r.vt}</div>
        <div style="font-size:9px;color:var(--text-secondary);margin-top:1px">当前：${r.cur}</div>
      </td>${cells}</tr>`;
  }).join('');

  const meetCells = months.map(i => {
    const n = R.meetDots[i] || 0;
    const isNow = i === R.nowIdx;
    return `<td style="padding:4px 0;text-align:center;font-size:10px;color:var(--accent);border-left:1px solid var(--border-light);${isNow?'background:var(--accent-light)':''}">${n ? '●' + (n>1?'×'+n:'') : ''}</td>`;
  }).join('');

  const bmRows = R.rows.map(r => `<tr>
    <td style="padding:6px 8px;white-space:nowrap;font-size:10px;border-bottom:1px solid var(--border-light)">${r.icon} ${r.label}</td>
    <td style="padding:6px 8px;white-space:nowrap;font-size:10px;color:var(--text-secondary);border-bottom:1px solid var(--border-light)">${r.dlName} · ${R.ymStr(r.dlIdx)}</td>
    <td style="padding:6px 8px;font-size:10px;border-bottom:1px solid var(--border-light)">${r.cur}</td>
    <td style="padding:6px 8px;font-size:10px;color:${r.vc};border-bottom:1px solid var(--border-light)">${r.vt}</td>
  </tr>`).join('');

  const stayed = R.examLabel
    ? (R.signupIdx != null ? Math.max(R.nowIdx - R.signupIdx + 1, 0) : 0)
    : Math.min(Math.max(R.nowIdx - R.ws + 1, 0), R.total);
  return `<div style="background:var(--surface);border:1px solid var(--border-light);border-radius:4px;padding:12px">
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:6px">
      <div style="font-size:11px;font-weight:600">📅 备考规划　<span style="font-weight:400;color:var(--text-secondary)">${R.examLabel
          ? `备考期间：${R.ymStr(R.ws)} 〜 ${R.ymStr(R.we)}（目标：${R.examLabel}）`
          : `在学期间：${R.ymStr(R.ws)} 〜 ${R.ymStr(R.we)}（共 ${R.total} 个月・已在学 ${stayed} 个月）`}</span>
        ${R.examLabel && R.signupIdx != null ? `<div style="font-size:9px;font-weight:400;color:var(--text-secondary);margin-top:2px">报名：${R.ymStr(R.signupIdx)}（已在学 ${stayed} 个月）</div>` : ''}</div>
      <label style="font-size:10px;color:var(--text-secondary)">考试路线：<select onchange="studySetPrepModel(this.value)" style="font-size:10px;padding:2px 6px;border:1px solid var(--border);border-radius:2px;background:var(--surface);width:auto">
        ${Object.entries(STUDY_PREP_MODELS).map(([k,m]) => `<option value="${k}" ${R.modelKey===k?'selected':''}>${m.label}</option>`).join('')}
      </select></label>
    </div>
    ${(R.contractKnown || R.examLabel) ? '' : '<div style="font-size:10px;color:var(--warning);margin-bottom:6px">⚠ 档案中未登记到期时间，暂按本学年（4月起）显示。请联系老师在学生档案中填写「到期时间」。</div>'}
    ${R.banner ? `<div style="font-size:10px;color:var(--text-primary);background:var(--accent-light);border:1px solid var(--border-light);border-radius:3px;padding:7px 10px;margin-bottom:8px">${R.banner}</div>` : ''}
    ${R.total > (R.dispE - R.dispS + 1) ? `<div style="font-size:9px;color:var(--text-secondary);margin-bottom:6px">合同期较长，当前显示 ${R.ymStr(R.dispS)} 〜 ${R.ymStr(R.dispE)}</div>` : ''}
    <div style="overflow-x:auto">
      <table style="border-collapse:collapse;width:100%;min-width:${160 + months.length * 62}px;font-size:10px">
        <thead><tr><th style="padding:4px 8px;text-align:left;font-weight:600;color:var(--text-secondary);border-bottom:1px solid var(--border-light);min-width:150px">项目</th>${headCells}</tr></thead>
        <tbody>${bodyRows}
          <tr><td style="padding:5px 8px;white-space:nowrap;font-size:11px;color:var(--text-primary)">💬 面谈记录</td>${meetCells}</tr>
        </tbody>
      </table>
    </div>
    <div style="font-size:11px;font-weight:600;margin:12px 0 6px">节点对标（${STUDY_PREP_MODELS[R.modelKey].label}）</div>
    <div style="overflow-x:auto;border:1px solid var(--border-light);border-radius:3px">
      <table style="border-collapse:collapse;width:100%;min-width:560px">
        <thead><tr style="background:var(--bg)">
          ${['项目','最晚节点','当前进度','判定'].map(h => `<th style="padding:5px 8px;text-align:left;font-size:10px;font-weight:600;color:var(--text-muted);border-bottom:1px solid var(--border-light)">${h}</th>`).join('')}
        </tr></thead>
        <tbody>${bmRows}</tbody>
      </table>
    </div>
    <div style="font-size:9px;color:var(--text-secondary);margin-top:6px">节点按所选考试路线自动排布（夏季：5月草稿・7月出愿・8月考试；冬季：10月草稿・12月出愿・1月考试；次年夏季：语言按冬季要求、12月完成草稿、次年7月出愿8月考试）。未手动选择时按面谈填写的出愿时期自动判断。红底为关键节点；各项目状态由进度记录、计划书、志望校与面谈数据自动汇总。</div>
  </div>`;
}
function renderProgressTab() {
  const { timeline } = studyData;
  const s = studyStudent;
  const latest = getLatestProgress(timeline);

  // 志望校流水线细节：填充进计划书/出愿/备考三张卡
  const plansL = studyData.schoolPlans || [];
  let refsN = 0, draftN = 0;
  try {
    const d0 = studyData.planDraft || {};
    refsN = d0.prior_research_list ? JSON.parse(d0.prior_research_list).length : 0;
    const df0 = d0.draft_fields ? JSON.parse(d0.draft_fields) : {};
    draftN = Object.values(df0).filter(v => Array.isArray(v) ? v.length : String(v || '').trim()).length;
  } catch(e) {}
  // 时间线没有记录时，从志望校推进/计划书数据自动推导徽章（避免明明已推进却显示「未填写」）
  const derived = {};
  if (plansL.some(p => p.status === 'passed')) derived.apply = '已合格';
  else if (plansL.some(p => ['applied'].includes(p.status))) derived.apply = '已出愿';
  else if (plansL.some(p => ['prof_ok','contacted'].includes(p.status))) derived.apply = '联系教授中';
  else if (plansL.length) derived.apply = '择校确认中';
  if (plansL.some(p => p.interview_draft_done)) derived.exam = '在准备面试稿';
  else if (plansL.some(p => p.kakomon_started)) derived.exam = '在写过去问';
  const d0f = studyData.planDraft || {};
  const legacyFilled = ['research_question','methodology','draft_notes'].some(f => String(d0f[f] || '').trim());
  if (d0f.draft_file_url) derived.plan = '已完成';
  else if (draftN > 0 || legacyFilled) derived.plan = '撰写中';
  else if (refsN > 0) derived.plan = '在收集材料';

  const cardDetail = k => {
    if (k === 'plan') {
      const parts = [];
      if (refsN) parts.push(`📚 先行研究已整理 ${refsN} 条`);
      if (draftN) parts.push(`草稿已填 ${draftN} 项`);
      if ((studyData.planDraft || {}).draft_file_url) parts.push('📎 完成稿已上传');
      return parts.length ? `<div style="font-size:10px;color:var(--text-secondary);margin-top:4px;line-height:1.7">${parts.join(' · ')}</div>` : '';
    }
    if (k === 'apply') {
      if (!plansL.length) return '';
      return `<div style="margin-top:4px">${plansL.map(p => {
        const st = schoolStatusLabel(p.status);
        return `<div style="font-size:10px;line-height:1.7"><span style="color:var(--text-secondary)">${escA(p.school_name)}${p.professor ? ' · ' + escA(p.professor) : ''}</span> — <span style="color:${st.c}">${st.t}</span></div>`;
      }).join('')}</div>`;
    }
    if (k === 'exam') {
      const rel = plansL.filter(p => ['prof_ok','applied','passed'].includes(p.status));
      if (!rel.length) return '';
      return `<div style="margin-top:4px">${rel.map(p =>
        `<div style="font-size:10px;line-height:1.7;color:var(--text-secondary)">${escA(p.school_name)}：过去问 ${p.kakomon_started ? '<span style="color:var(--success)">✓ 已开始</span>' : '—'} · 面试稿 ${p.interview_draft_done ? '<span style="color:var(--success)">✓ 已完成</span>' : '—'}</div>`
      ).join('')}</div>`;
    }
    return '';
  };

  let html = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin-bottom:16px">
    ${Object.entries(PROGRESS_LABELS).map(([k,label]) => {
      const val = latest[k];
      const score = k==='japanese'&&s.japanese_score?s.japanese_score:k==='english'&&s.english_score?s.english_score:'';
      return `<div style="background:var(--surface);border:1px solid var(--border-light);border-radius:3px;padding:10px">
        <div style="font-size:10px;color:var(--text-muted);margin-bottom:5px">${PROGRESS_ICONS[k]} ${label}</div>
        ${val?renderProgressBadge(k,val):derived[k]?renderProgressBadge(k,derived[k])+`<span style="font-size:9px;color:var(--text-muted);margin-left:4px">按填写自动判断</span>`:`<span style="font-size:11px;color:var(--text-muted)">未填写</span>`}
        ${score?`<div style="font-size:11px;color:var(--text-secondary);margin-top:4px">${score}</div>`:''}
        ${cardDetail(k)}
      </div>`;
    }).join('')}
  </div>`;

  // 视图切换：备考规划（月份表） / 进度时间线
  html += `<div style="display:flex;gap:6px;margin-bottom:12px">
    ${[['roadmap','📅 备考规划'],['timeline',`📜 进度时间线（${timeline.length}条）`]].map(([v,l]) =>
      `<button onclick="studyProgressView='${v}';renderStudyTab()" style="font-size:11px;padding:5px 14px;border-radius:3px;cursor:pointer;font-family:inherit;border:1px solid ${studyProgressView===v?'var(--accent)':'var(--border)'};background:${studyProgressView===v?'var(--accent)':'var(--surface)'};color:${studyProgressView===v?'#fff':'var(--text-secondary)'}">${l}</button>`
    ).join('')}
  </div>`;

  if (studyProgressView === 'roadmap') return html + renderStudyRoadmap();

  if (!timeline.length) return html + `<div style="text-align:center;padding:20px;color:var(--text-muted);font-size:12px">暂无进度记录</div>`;
  html += timeline.map(entry => {
    const src = PROGRESS_SOURCE_LABEL[entry.source] || PROGRESS_SOURCE_LABEL.admin;
    const dims = ['japanese','english','plan','apply','exam'].filter(k => entry[k]);
    return `<div style="padding:10px 0;border-bottom:1px solid var(--border-light);display:flex;gap:10px">
      <div style="min-width:56px;text-align:right">
        <span style="font-size:10px;background:${src.bg};color:${src.color};padding:1px 6px;border-radius:2px">${src.label}</span>
        ${entry.source_name?`<div style="font-size:9px;color:var(--text-muted);margin-top:2px">${entry.source_name}</div>`:''}
      </div>
      <div style="flex:1">
        <div style="font-size:10px;color:var(--text-muted);margin-bottom:4px">${entry.recorded_at||entry.created_at?.slice(0,10)||''}</div>
        <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:3px">
          ${dims.map(k=>`<span style="font-size:11px">${PROGRESS_ICONS[k]} ${PROGRESS_LABELS[k]}：${renderProgressBadge(k,entry[k])}</span>`).join('')}
        </div>
        ${entry.notes?`<div style="font-size:11px;color:var(--text-secondary)">💬 ${entry.notes}</div>`:''}
      </div>
    </div>`;
  }).join('');
  return html;
}

// ══════════════════════════════════
// 面谈 & 作业 Tab
// ══════════════════════════════════


// 面谈记录按「填写记录的日期」排（补填的排在填写那个时间点），并注明补填（同 shared/payroll-core.js 的 interviewLateNote；学生端不加载该文件，这里单独写）
const studyRecPay = b => b.record_done_at ? new Date(new Date(b.record_done_at).getTime() + 9 * 3600e3).toISOString().slice(0, 10) : (b.slot_date || '');
function studyRecLate(b) {
  const pay = b.record_done_at ? studyRecPay(b) : '', iv = (b.slot_date || '').slice(0, 10);
  if (!pay || !iv || pay === iv) return '';
  const md = d => +d.slice(5, 7) + '月' + +d.slice(8, 10) + '日';
  return md(iv) + '的面谈，' + md(pay) + '补填记录';
}
function renderRecordsTab() {
  const { bookings } = studyData;
  const validBookings = bookings.filter(b => b.daily_record && Object.values(b.daily_record).some(v=>v)).sort((x, y) => studyRecPay(y).localeCompare(studyRecPay(x)));
  if (!validBookings.length) return '<div style="text-align:center;padding:40px;color:var(--text-muted);font-size:12px">暂无面谈记录</div>';
  return `<div style="font-size:11px;font-weight:600;margin-bottom:10px">📋 面谈记录（${validBookings.length}条）</div>
  <div class="study-cols2" style="gap:12px 20px">
    ${validBookings.map(b => `<div style="background:var(--surface);border:1px solid var(--border-light);border-radius:3px;padding:12px;margin-bottom:8px">
      <div style="font-size:11px;color:var(--text-muted);margin-bottom:8px">${b.slot_date}${b.actual_duration?' · '+b.actual_duration+'min':''} ${b.assigned_teacher?'· '+escA(stuName(b.assigned_teacher, studyPubMap))+'老师':''}${manualEntryTag(b)}${studyRecLate(b)?' <span style="font-size:10px">（'+studyRecLate(b)+'）</span>':''}</div>
      <pre style="font-size:11px;line-height:1.8;white-space:pre-wrap;font-family:inherit;margin:0;color:var(--text-secondary)">${buildRecordText(b)}</pre>
    </div>`).join('')}
  </div>`;
}

// ── 面谈预约页：复用各专业已做好的预约页（student/?major=KEY），
//    学生已登录，自动带入本人专业与姓名，页面内嵌无需再填写姓名 ──
function studyMajorKey() {
  const m = studyStudent && studyStudent.major;
  // majorKeyFromText 兼容「本身是 key」「中文名」「别名」三种情况
  if (typeof majorKeyFromText === 'function') {
    const k = majorKeyFromText(m) || majorKeyFromText(studyMajor);
    if (k) return k;
  }
  if (m && typeof MAJORS !== 'undefined' && MAJORS[m]) return m;  // 本身就是 key
  return studyMajor || m || '';
}

function renderReserveTab() {
  const key = studyMajorKey();
  if (!key) {
    return `<div style="text-align:center;padding:40px;color:var(--text-muted);font-size:12px">
      未能识别你的专业，暂时无法自动预约，请联系老师获取本专业预约链接。</div>`;
  }
  // 内嵌页从本机登录信息读取身份（同源 localStorage），URL 不再带姓名
  const url = `../student/?major=${encodeURIComponent(key)}&embed=1`;
  return `<iframe id="study_reserve_frame" src="${url}" title="面谈预约" scrolling="no"
    style="display:block;width:100%;height:70vh;border:none;background:transparent;overflow:hidden"></iframe>`;
}
// 面谈预约 iframe 按内容自动调整高度（内嵌页通过 postMessage 报告高度）
window.addEventListener('message', e => {
  const d = e.data;
  const f = document.getElementById('study_reserve_frame');
  if (!d || !f || e.source !== f.contentWindow) return;
  if (d.type === 'bk-embed-height' && d.h > 0) f.style.height = Math.max(200, d.h) + 'px';
  else if (d.type === 'bk-embed-top') f.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// ── 作业页：左=资料/题目预览，右=作业列表与作答 ──
function renderHomeworkTab() {
  hwMode = 'course';
  const validHomework = (studyData.sessionRecs || []).filter(r => r.teacher_file_url);
  return `
  <div class="split-hint" id="study_hw_hint" style="display:none !important">← 左右滑动切换「资料」与「作答」 →</div>
  <div class="study-split" id="study_hw_split" style="display:block">
    <div style="min-width:0;display:none" id="study_hw_viewer_col">
      <div style="font-size:11px;font-weight:600;margin-bottom:6px">📄 资料 / 题目预览</div>
      <div id="study_hw_viewer" style="background:var(--surface);border:1px solid var(--border-light);border-radius:4px;min-height:420px;display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:11px;text-align:center;padding:20px">
        点击右侧作业中的「参考资料」或「查看题目」<br>即可在此预览，边看边作答
      </div>
    </div>
    <div style="min-width:0">
      <div id="study_ic_wrap"></div>
      ${(typeof awIsArtMajor === 'function' && awIsArtMajor(studyStudent.major)) ? '<div id="aw_student_box"></div>' : ''}
      <div style="background:var(--surface);border:1px solid var(--border-light);border-radius:4px;padding:14px;margin-bottom:14px">
        <div style="font-size:12px;font-weight:600;margin-bottom:10px">📝 作业</div>
        <div id="study_hw_sessions_wrap"><div style="font-size:11px;color:var(--text-muted)">加载中…</div></div>
        <div id="study_hw_err" style="font-size:10px;color:var(--danger);margin-top:6px"></div>
      </div>
      <div id="study_hw_archive"></div>
      ${validHomework.length?`<div style="font-size:11px;font-weight:600;margin:14px 0 8px">✅ 历史批改文件（${validHomework.length}条）</div>
      ${validHomework.map(r=>`<div style="background:var(--surface);border:1px solid var(--border-light);border-radius:3px;padding:10px 12px;margin-bottom:6px">
        <div style="font-size:10px;color:var(--text-muted);margin-bottom:3px">${r.session_date} · ${r.course_name||''}</div>
        ${r.feedback_knowledge?`<div style="font-size:11px;margin-bottom:3px">${escA(r.feedback_knowledge)}</div>`:''}
        ${r.feedback_suggestions?`<div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px">💡 ${escA(r.feedback_suggestions)}</div>`:''}
        <a href="${escA(r.teacher_file_url)}" target="_blank" style="font-size:11px;color:var(--accent)">📎 下载批改文件</a>
      </div>`).join('')}`:''}
    </div>
  </div>`;
}

// 作业里有参考资料或题目文件时才显示左边的「资料 / 题目预览」栏（如学部美术作业没有可预览的资料，就只显示作答区）
function hwHasPreview(s) { const N = hwNorm(s); return N.refs.length > 0 || N.levels.some(L => (L.blocks || []).some(b => b.file)); }
function hwUpdatePreviewPane() {
  const col = document.getElementById('study_hw_viewer_col'), split = document.getElementById('study_hw_split'), hint = document.getElementById('study_hw_hint');
  if (!col || !split) return;
  const show = (hwSessions || []).some(hwHasPreview);
  col.style.display = show ? '' : 'none';
  split.style.display = show ? '' : 'block';
  if (hint) hint.style.setProperty('display', show ? '' : 'none', show ? '' : 'important');
}

// 在左栏预览 PDF / 图片（同页边看边写）
function hwPreview(url, name) {
  const box = document.getElementById('study_hw_viewer');
  if (!box) { window.open(url, '_blank'); return; }
  const isPdf = /\.pdf(\?|$)/i.test(url);
  const narrow = window.innerWidth < 1200;   // 手机/窄屏：PDF 内嵌无法缩放，改为点击打开
  box.style.display = 'block';
  box.style.padding = '0';
  box.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;padding:7px 10px;border-bottom:1px solid var(--border-light)">
      <span style="font-size:10px;color:var(--text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escA(name||'资料')}</span>
      <a href="${escA(url)}" target="_blank" style="margin-left:auto;font-size:10px;color:var(--accent);white-space:nowrap">↗ 新窗口打开</a>
    </div>
    ${isPdf
      ? (narrow
        ? `<div style="padding:24px 18px;text-align:center">
             <div style="font-size:34px;margin-bottom:8px">📄</div>
             <div style="font-size:12px;color:var(--text-secondary);margin-bottom:4px">${escA(name||'资料')}</div>
             <div style="font-size:10px;color:var(--text-muted);margin-bottom:14px">手机上内嵌 PDF 无法缩放，请点击下方按钮打开（可放大、可保存）</div>
             <a href="${escA(url)}" target="_blank" style="display:inline-block;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);text-decoration:none;font-size:12px;padding:9px 24px;border-radius:3px">打开 PDF 查看题目</a>
           </div>`
        : `<iframe src="${escA(url)}" style="width:100%;height:72vh;border:none;display:block"></iframe>`)
      : `<div style="padding:8px">
           <img src="${escA(url)}" style="max-width:100%;display:block;cursor:zoom-in" onclick="window.open('${escA(url)}','_blank')">
           <div style="text-align:center;margin-top:8px">
             <a href="${escA(url)}" target="_blank" style="display:inline-block;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);text-decoration:none;font-size:11px;padding:7px 18px;border-radius:3px">🔍 全屏查看 / 放大</a>
           </div>
         </div>`}`;
  // 窄屏：预览在左屏，自动滑过去，否则点了看不到变化
  try {
    const split = box.closest('.study-split');
    if (split && window.innerWidth < 1200) split.scrollTo({ left: 0, behavior: 'smooth' });
    else box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (e) {}
}

// ── 作业状态 ──
let hwCourseMap = {};     // course_id → 课程（算作业发布日用）
let hwSessions = [];      // 有题目的课次
let hwSubs = {};          // session_id → 提交记录
let hwOpenId = null;      // 展开作答的课次
let hwDraft = {};         // { unitKey: { text, images:[{url,name}] } }
let hwLevelPick = {};     // session_id → 选中的级别索引
let hwWholeFile = null;   // 整份作业文件
let hwCalcExpand = {};    // 计算题「分问上传」展开状态
let hwPicked = {};        // 选做题：勾选要作答的题号
let hwLoaded = false;
// —— VIP 复用同一作答引擎（伪课次 = 一条 VIP 预约）——
let hwMode = 'course';      // 'course' | 'vip'
let hwVipSession = null;    // 伪课次对象（含 _vipBookingId）
let hwVipCb = null;         // { onSubmitted(row|null), rerender() }
function hwRerender() { return (hwMode === 'vip' && hwVipCb && hwVipCb.rerender) ? hwVipCb.rerender() : renderHwList(); }
function hwEnterVip(session, sub, cb) {   // vip.js 首次打开某条 VIP 作业作答时调用
  hwMode = 'vip'; hwVipSession = session; hwVipCb = cb || null;
  hwDraft = {}; hwWholeFile = null; hwPicked = {}; hwCalcExpand = {}; hwLevelPick = {};
  if (sub) hwSubs[session.id] = sub; else delete hwSubs[session.id];
}
function hwVipHtml() { if (!hwVipSession) return ''; hwMode = 'vip'; return hwDetailHtml(hwVipSession, hwSubs[hwVipSession.id] || null); }
function hwCloseVip() { hwMode = 'course'; hwVipSession = null; hwVipCb = null; }

// 自己的课程成员行（单独添加 / 移除 / 指定名单），读不到时按默认规则
let studyMyMembers = null;
async function studyLoadMyMembers() {
  if (studyMyMembers) return studyMyMembers;
  studyMyMembers = await sb(`/rest/v1/course_members?student_id=eq.${encodeURIComponent(studyStudent.id)}&select=course_id,student_id,kind`).catch(() => []) || [];
  return studyMyMembers;
}
function studyMe() { return Object.assign({}, studyStudent, { major: studyStudent.major || studyMajor }); }

// 读取当期作业和本人提交记录（作业标签和学习页顶部提醒共用，只读一次）
let _hwFetchP = null;
function studyHwFetch() {
  if (hwLoaded) return Promise.resolve();
  if (_hwFetchP) return _hwFetchP;
  _hwFetchP = (async () => {
    const myMajor = studyStudent.major || studyMajor;
    const acceptMajors = isMajorGroup(myMajor)
      ? [myMajor, ...groupMajors(myMajor)]
      : groupOf(myMajor) ? [myMajor, groupOf(myMajor)] : [myMajor];
    const today = new Date();
    // 只要「当期」：先取前后约 100 天，再按 inCurrentPeriod 精确过滤（下一期的作业不显示）
    const from = new Date(today); from.setDate(today.getDate() - 100);
    const to = new Date(today); to.setDate(today.getDate() + 100);
    const fmt = d => d.toISOString().slice(0, 10);
    const [sessions, subs, myMembers] = await Promise.all([
      sb(`/rest/v1/course_sessions?session_date=gte.${fmt(from)}&session_date=lte.${fmt(to)}&homework_enabled=is.true&select=*&order=session_date.desc`).catch(() => []),
      sb(`/rest/v1/homework_submissions?student_name=eq.${encodeURIComponent(studyStudent.name)}&select=*`).catch(() => []),
      studyLoadMyMembers(),
    ]);
    // 课程成员：只留自己是成员的课（纯 VIP 默认不在大课里；单独添加的外专业课也能看到）
    const cids = [...new Set((sessions || []).map(s => s.course_id).filter(Boolean))];
    const cMap = {};
    for (let i = 0; i < cids.length; i += 40) {
      const arr = await sb(`/rest/v1/courses?id=in.(${cids.slice(i, i + 40).map(x => `"${x}"`).join(',')})&select=*`).catch(() => []);
      (arr || []).forEach(c => cMap[c.id] = c);
    }
    const me = studyMe();
    hwCourseMap = cMap;
    hwSessions = (sessions || []).filter(s => {
      // 兼容新结构 {version:2,levels:[]} 与旧数组格式
      const q = s.homework_questions;
      const hasQ = Array.isArray(q) ? q.length > 0 : !!(q && Array.isArray(q.levels) && q.levels.length);
      if (!hasQ) return false;
      if (!inCurrentPeriod(s.session_date)) return false;
      const c = cMap[s.course_id];
      if (!hwIsReleased(s, c)) return false;   // 还没到发布日：不显示
      if (!sessionCountsFor(studyStudent, s.session_date) && !(subs || []).some(x => String(x.session_id) === String(s.id))) return false;   // 报名前的作业：不应交，不算未交（已交的照常显示）
      if (c) return studentInCourse(me, Object.assign({}, c, { major: (c.major && c.major.length) ? c.major : s.major }), myMembers);
      const sm = Array.isArray(s.major) ? s.major : [s.major || ''];
      return !myMajor || sm.some(m => acceptMajors.includes(m));
    });
    (subs || []).forEach(x => hwSubs[x.session_id] = x);
    hwLoaded = true;
  })();
  _hwFetchP.catch(() => {}).then(() => { _hwFetchP = null; });
  return _hwFetchP;
}

async function loadStudyHwSessions(retry) {
  const wrap = document.getElementById('study_hw_sessions_wrap');
  if (!wrap) { if ((retry || 0) < 8) setTimeout(() => loadStudyHwSessions((retry || 0) + 1), 120); return; }
  if (hwLoaded) { renderHwList(); return; }   // 已有数据直接重绘
  try {
    await studyHwFetch();
  } catch (e) {
    wrap.innerHTML = `<div style="font-size:11px;color:var(--danger)">加载失败：${e.message}</div>`;
    return;
  }
  try { renderHwList(); }
  catch (e) {
    wrap.innerHTML = `<div style="font-size:11px;color:var(--danger)">显示出错：${e.message}</div>`;
    const eb = document.getElementById('study_hw_err');
    if (eb) eb.textContent = String((e && e.stack) || e).slice(0, 300);
  }
}

// 时间统一按日本时间（JST）显示
function fmtJst(ts) {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    if (isNaN(d)) return String(ts).slice(0, 16).replace('T', ' ');
    return d.toLocaleString('sv-SE', { timeZone: 'Asia/Tokyo' }).slice(0, 16);
  } catch (e) { return String(ts).slice(0, 16).replace('T', ' '); }
}

function hwGraded(sub) { return hwFeedbacks(sub).length > 0; }

// 「当前作业」：有发布规则的 = 已发布且上课日期不早于本周起点；没规则的 = 上课在本周
function hwHasRule(s) { return hwHasReleaseRule(s, hwCourseMap[s.course_id]); }
function hwIsCur(s, wk) { return hwHasRule(s) ? s.session_date >= wk.start : (s.session_date >= wk.start && s.session_date <= wk.end); }
function hwDateTxt(d) { const p = String(d || '').split('-'); return p.length === 3 ? `${+p[1]}月${+p[2]}日` : ''; }

// 作业按周分三块：本周（展开）/ 以前的作业（折叠，可补交）/ 之后的作业（折叠，可提前完成）；每周自动轮换
let hwShowPast = false, hwShowFuture = false;
function renderHwList() {
  const wrap = document.getElementById('study_hw_sessions_wrap');
  if (!wrap) return;
  hwUpdatePreviewPane();
  if (!hwSessions.length) { wrap.innerHTML = '<div style="font-size:11px;color:var(--text-muted);padding:10px 0">当期暂无布置的作业</div>'; return; }
  const wk = weekRange();
  const byDate = (a, b) => String(a.session_date || '').localeCompare(String(b.session_date || ''));
  const cur = hwSessions.filter(s => hwIsCur(s, wk)).sort(byDate);
  const past = hwSessions.filter(s => s.session_date < wk.start).sort((a, b) => byDate(b, a));
  const future = hwSessions.filter(s => !hwHasRule(s) && s.session_date > wk.end).sort(byDate);
  if (hwOpenId && past.some(s => s.id === hwOpenId)) hwShowPast = true;
  if (hwOpenId && future.some(s => s.id === hwOpenId)) hwShowFuture = true;
  const missing = past.filter(s => !hwSubs[s.id]).length;
  const head = (label, on, fn, sub) => `<div onclick="${fn}" style="display:flex;align-items:center;gap:8px;cursor:pointer;padding:7px 2px;margin:8px 0 4px;border-bottom:1px solid var(--border-light)">
      <span style="font-size:12px;font-weight:600">${label}</span>${sub || ''}<span style="margin-left:auto;font-size:10px;color:var(--text-muted)">${on ? '▾ 收起' : '▸ 展开'}</span></div>`;
  wrap.innerHTML = `
    <div style="font-size:12px;font-weight:600;padding:2px 2px 6px">当前作业</div>
    ${cur.length ? cur.map(hwRowHtml).join('') : '<div style="font-size:11px;color:var(--text-muted);padding:4px 2px 8px">当前没有需要提交的作业</div>'}
    ${past.length ? head(`以前的作业`, hwShowPast, 'hwShowPast=!hwShowPast;renderHwList()', ` <span style="font-size:11px;color:${missing ? 'var(--danger)' : 'var(--text-muted)'}">· 未交 ${missing} 份</span>`) + (hwShowPast ? past.map(hwRowHtml).join('') : '') : ''}
    ${future.length ? head('之后的作业（可提前完成）', hwShowFuture, 'hwShowFuture=!hwShowFuture;renderHwList()', ` <span style="font-size:11px;color:var(--text-muted)">· ${future.length} 份</span>`) + (hwShowFuture ? future.map(hwRowHtml).join('') : '') : ''}`;
  renderHwArchive();
}
function hwRowHtml(s) {
    const sub = hwSubs[s.id];
    const open = hwOpenId === s.id;
    const graded = hwGraded(sub);
    const wk = weekRange();
    const late = !sub && s.session_date < wk.start;
    const statusTxt = graded ? '✓ 已批改' : sub ? '✓ 已提交' : late ? '补交' : '未提交';
    const statusSty = late ? 'color:#fff;background:var(--danger);border-radius:3px;padding:2px 9px' : `color:${graded?'var(--ok)':sub?'var(--accent)':'var(--text-muted)'}`;
    return `<div style="border:1px solid ${graded?'var(--ok)':sub?'var(--accent)':'var(--border)'};border-radius:4px;margin-bottom:6px;overflow:hidden;background:var(--surface)">
      <div onclick="hwToggle('${s.id}')" style="display:flex;align-items:center;gap:8px;padding:9px 12px;cursor:pointer;${open?'background:var(--bg)':''}">
        <div style="flex:1;min-width:0">
          <div style="font-size:12px;font-weight:600">${escA(s.course_name||'')}${s.session_number?` 第${s.session_number}回`:''}</div>
          <div style="font-size:10px;color:var(--text-muted)">${s.session_date||''}${s.session_date>wk.end?` · ${hwDateTxt(s.session_date)}上课`:''}${s.session_title?' · '+escA(s.session_title):''}${hwCountLabel(s)}</div>
        </div>
        <span style="font-size:10px;white-space:nowrap;${statusSty}">${statusTxt}${graded && hwGradedBy(sub).length ? ` <span style="color:var(--text-muted)">${escA(hwGradedBy(sub).join('、'))}</span>` : ''}</span>
        <span style="font-size:10px;color:var(--text-muted)">${open?'▾':'▸'}</span>
      </div>
      ${open?`<div style="border-top:1px solid var(--border-light);padding:12px 14px;background:var(--bg)">${hwDetailHtml(s, sub)}</div>`:''}
    </div>`;
}

function hwToggle(sid) {
  if (hwOpenId === sid) { hwOpenId = null; renderHwList(); return; }
  hwOpenId = sid;
  hwDraft = {}; hwWholeFile = null;
  renderHwList();
}

// 归一化题目结构（兼容旧的简单题目列表）
function hwNorm(s) {
  const q = s.homework_questions;
  if (q && !Array.isArray(q) && q.version === 2) return { levels: q.levels || [], refs: q.refs || [] };
  if (Array.isArray(q) && q.length) return { levels: [{ key:'', blocks:[{ type:'free', title:'', items:q.map(x=>({num:x.num,text:x.text})) }] }], refs: [] };
  return { levels: [], refs: [] };
}
// 生成某级别下所有作答单元：{ key, label, allowText, allowImg }
function hwUnits(level) {
  const out = [];
  (level.blocks || []).forEach((b, bi) => {
    const T = { choice:'选择题', calc:'计算题', term:'名词解释', essay:'论述题', free:'' }[b.type] || '';
    const head = b.title || T || `区块${bi+1}`;
    if (b.type === 'choice') {
      for (let i = 1; i <= (b.count || 0); i++) out.push({ key:`${bi}-${i}`, block:bi, head, label:`第${i}题`, mode:'answer' });
    } else if (b.type === 'calc') {
      // 默认整块拍照（blockImg，key=`${bi}-img`）；改为打字作答时逐题一个单元（key=`${bi}-${num}-all`，text）
      const qs = b.count ? Array.from({length:b.count}, (_,i)=>({num:i+1, subs:1})) : (b.questions || []);
      const lo = qs.length ? qs[0].num : 1, hi = qs.length ? qs[qs.length-1].num : 1;
      out.push({ key:`${bi}-img`, block:bi, head, label: lo === hi ? `第${lo}题（整块拍照）` : `第${lo}–${hi}题（整块拍照）`, mode:'img', blockImg:true, calcBlock:true });
      qs.forEach(q => {
        out.push({ key:`${bi}-${q.num}-all`, block:bi, head, label:`第${q.num}题`, mode:'text', calcWhole:true, qnum:q.num, subs:q.subs||1 });
      });
    } else if (b.type === 'term' || b.type === 'essay') {
      const unit = b.type === 'term' ? '问' : '题';
      const items = (b.items && b.items.length) ? b.items : Array.from({length:b.count||0}, (_,i)=>({num:i+1, text:''}));
      items.forEach(it => out.push({
        key:`${bi}-${it.num}`, block:bi, head,
        label: b.type === 'term' ? `问${it.num}` : `第${it.num}题`,
        text: it.text || '', mode: b.type === 'term' ? 'text' : 'both',
        pickable: (b.pick||0) > 0, unit,
      }));
      // 名词解释：整块一个图片上传（手写答案一张图即可）
      if (b.type === 'term') out.push({ key:`${bi}-img`, block:bi, head, label:'整题', mode:'img', blockImg:true });
    } else {
      // 自由题：默认整块统一作答（小问同属一个大题，一处作答/上传）
      if ((b.answerMode || 'whole') === 'whole') {
        out.push({ key:`${bi}-all`, block:bi, head, label:'作答', whole:true,
          text:(b.items||[]).map(it=>`${it.num}. ${it.text}`).join('\n'), mode:'both' });
      } else {
        (b.items || []).forEach(it => out.push({ key:`${bi}-${it.num}`, block:bi, head, label:`${it.num}.`, text:it.text, mode:'both' }));
      }
    }
  });
  return out;
}

function hwDetailHtml(s, sub) {
  const N = hwNorm(s);
  const locked = !!sub;
  // 级别选择
  const levels = N.levels;
  if (!levels.length) return '<div style="font-size:11px;color:var(--text-muted)">题目尚未设置</div>';
  let li = 0;
  if (locked && sub.level) { const idx = levels.findIndex(L => L.key === sub.level); if (idx >= 0) li = idx; }
  else if (hwLevelPick[s.id] != null) li = hwLevelPick[s.id];
  else { const my = (studyStudent.level || '').trim(); const idx = levels.findIndex(L => L.key && my.includes(L.key)); if (idx >= 0) li = idx; }
  const L = levels[li] || levels[0];
  const units = hwUnits(L);
  const ansOf = k => locked ? (((sub.answers || []).find(x => x.k === k)) || {}) : (hwDraft[k] || {});

  const hwM = locked ? '' : hwModeOf(units);
  const showWhole = locked || hwM === 'whole';
  const showItems = locked || hwM === 'items';
  hwWholeCtx = { sid: s.id, lk: L.key || '' };
  const modeChip = (v, t) => `<span onclick="hwModeSwitch('${v}')" style="font-size:12px;padding:6px 14px;border-radius:2px;cursor:pointer;border:1px solid ${hwM===v?'var(--accent)':'var(--border)'};background:${hwM===v?'var(--accent)':'var(--surface)'};color:${hwM===v?'#fff':'var(--text-secondary)'}">${hwM===v?'✓ ':''}${t}</span>`;
  const modeBar = locked ? '' : `<div style="margin-bottom:12px"><div style="display:flex;gap:8px;flex-wrap:wrap">${modeChip('whole','整份上传（拍照 / Word / PDF）')}${modeChip('items','逐题作答')}</div>${hwM?'':'<div style="font-size:11px;color:var(--text-muted);margin-top:6px">请先选择交作业的方式</div>'}</div>`;

  return `
  ${s.homework_note?`<div style="font-size:11px;color:var(--text-2);background:var(--surface);border-left:3px solid var(--accent);padding:8px 12px;margin-bottom:10px;white-space:pre-wrap">${escA(s.homework_note)}</div>`:''}
  ${N.refs.length?`<div style="font-size:11px;margin-bottom:10px">📚 参考资料：${N.refs.map(r=>`<span onclick="hwPreview('${escA(r.url)}','${escA(r.name||'资料')}')" style="color:var(--accent);margin-right:10px;cursor:pointer;text-decoration:underline">${escA(r.name||'资料')}</span>`).join('')}</div>`:''}
  ${hwGraded(sub)?`<div style="margin-bottom:10px"><div style="font-size:10px;color:var(--ok);font-weight:600;margin-bottom:4px">老师批改（${hwFeedbacks(sub).length}）</div>${hwFeedbackCardsHtml(sub, { pub: studyPubMap })}</div>`:''}
  ${levels.length>1?`<div style="display:flex;gap:6px;align-items:center;margin-bottom:10px;flex-wrap:wrap">
    <span style="font-size:10px;color:var(--text-muted)">作业级别：</span>
    ${levels.map((x,i)=>`<span onclick="${locked?'':`hwLevelPick['${s.id}']=${i};hwRerender()`}" style="font-size:10px;padding:3px 10px;border-radius:2px;cursor:${locked?'default':'pointer'};border:1px solid ${i===li?'var(--accent)':'var(--border)'};background:${i===li?'var(--accent)':'var(--surface)'};color:${i===li?'#fff':'var(--text-secondary)'}">${escA(x.key||'不分级别')}</span>`).join('')}
  </div>`:''}

  ${modeBar}
  ${showWhole ? hwWholeBoxHtml(sub, locked) : ''}

  ${!showItems ? '' : (L.blocks||[]).map((b, bi) => {
    const T = { choice:'选择题', calc:'计算题', term:'名词解释', essay:'论述题', free:'' }[b.type] || '';
    const bUnits = units.filter(u => u.block === bi);
    return `<div style="background:var(--surface);border:1px solid var(--border-light);border-radius:3px;padding:10px 12px;margin-bottom:8px">
      <div style="font-size:12px;font-weight:600;margin-bottom:6px">${T?`【${T}】`:''}${escA(b.title||'')}
        ${b.file?`<span onclick="hwPreview('${escA(b.file.url)}','${escA(b.file.name||'题目')}')" style="font-size:10px;color:var(--accent);margin-left:8px;font-weight:400;cursor:pointer;text-decoration:underline">📎 查看题目（${escA(b.file.name||'文件')}）</span>
          <a href="${escA(b.file.url)}" target="_blank" style="font-size:10px;color:var(--text-muted);margin-left:6px;font-weight:400">↗ 新窗口</a>`:''}
      </div>
      ${(b.pick||0)>0&&!locked?`<div style="font-size:10px;color:var(--warn,#b8860b);margin-bottom:6px">✍ 以上${b.type==='term'?'问':'题'}中任选 <b>${b.pick}</b> ${b.type==='term'?'问':'题'}作答，请先点左侧「选做」标记你要回答的${b.type==='term'?'问':'题'}号</div>`:''}
      ${b.type==='choice'
        ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:6px">
            ${bUnits.map(u=>`<div style="display:flex;align-items:center;gap:4px">
              <span style="font-size:10px;color:var(--text-muted);white-space:nowrap">${u.label}</span>
              ${locked?`<span style="font-size:11px;font-weight:600">${escA(ansOf(u.key).text||'—')}</span>`
                :`<input value="${escA(ansOf(u.key).text||'')}" oninput="hwSetAns('${u.key}',this.value)" placeholder="答案" style="width:100%;font-size:11px;padding:4px 6px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit">`}
            </div>`).join('')}
          </div>`
        : b.type==='term'
        ? (() => {
            const qUnits = bUnits.filter(u => !u.blockImg);
            const imgU = bUnits.find(u => u.blockImg);
            const ia = imgU ? ansOf(imgU.key) : {}; const iImgs = ia.images || [];
            return `${qUnits.map(u => {
              const a = ansOf(u.key);
              const picked = !locked && u.pickable ? !!hwPicked[u.key] : true;
              return `<div style="border-top:1px dashed var(--border-light);padding:7px 0;${(!locked&&u.pickable&&!picked)?'opacity:.55':''}">
                <div style="font-size:11px;font-weight:600;margin-bottom:4px;display:flex;gap:6px;align-items:flex-start">
                  ${(!locked&&u.pickable)?`<span onclick="hwTogglePick('${u.key}')" style="cursor:pointer;user-select:none;font-size:10px;border:1px solid ${picked?'var(--accent)':'var(--border)'};background:${picked?'var(--accent)':'transparent'};color:${picked?'#fff':'var(--text-muted)'};border-radius:2px;padding:1px 7px;white-space:nowrap;flex-shrink:0">${picked?'✓ 作答':'选做'}</span>`:''}
                  <span>${u.label}${u.text?` <span style="font-weight:400;white-space:pre-wrap">${escA(u.text)}</span>`:''}</span>
                </div>
                ${locked
                  ? (a.text?`<div style="font-size:11px;color:var(--text-2);line-height:1.9;white-space:pre-wrap;background:var(--bg);border-radius:2px;padding:6px 8px">${escA(a.text)}</div>`:'')
                  : (picked?`<textarea rows="2" placeholder="在此作答（也可用下方整题上传照片）" oninput="hwSetAns('${u.key}',this.value)" style="width:100%;font-size:12px;line-height:1.9;padding:7px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit;resize:vertical">${escA(a.text||'')}</textarea>`:'')}
              </div>`;
            }).join('')}
            <div style="border-top:1px dashed var(--border-light);padding:8px 0 2px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              ${locked
                ? (iImgs.length?`<span style="font-size:10px;color:var(--text-muted)">手写作答：</span>${iImgs.map((im,i)=>`<a href="${escA(im.url)}" target="_blank" style="font-size:10px;color:var(--accent);border:1px solid var(--border);border-radius:2px;padding:2px 8px">📷 图${i+1}</a>`).join('')}`:'')
                : `<label style="font-size:10px;color:var(--accent);cursor:pointer;border:1px solid var(--border);border-radius:2px;padding:3px 12px">📷 整题上传照片（可多张）
                     <input type="file" accept="image/*" multiple style="display:none" onchange="hwPickImages('${imgU.key}', this)"></label>
                   <span id="hwimg_${imgU.key}" style="font-size:10px;color:var(--text-muted)">${iImgs.length?iImgs.map((x,i)=>`图${i+1}`).join('・'):'尚未上传'}</span>
                   <span style="font-size:9px;color:var(--text-muted)">手写在纸上的话，整块拍一张即可</span>`}
            </div>`;
          })()
        : b.type==='calc'
        ? (() => {
            const qs = b.count ? Array.from({length:b.count},(_,i)=>({num:i+1,subs:1})) : (b.questions||[]);
            const imgU = bUnits.find(u => u.blockImg);
            const wUnits = bUnits.filter(u => u.calcWhole);
            const ia = ansOf(imgU.key); const iImgs = ia.images || [];
            const rangeTxt = qs.length > 1 ? `第 ${qs[0].num}–${qs[qs.length-1].num} 题` : `第 ${qs.length?qs[0].num:1} 题`;
            // 方式：提交过的按实际内容判断（有逐题内容且无整块照片=打字）；草稿按 hwDraft 记录，默认拍照
            const typed = locked ? (!iImgs.length && wUnits.some(u => (ansOf(u.key).text||'').trim())) : (hwDraft[`__calcMode_${bi}`] === 'type');
            const legacyImgs = wUnits.some(u => (ansOf(u.key).images||[]).length || bUnits.some(x => x.calcSub));
            if (locked) {
              // 兼容旧数据：逐题照片 / 分问照片照原样显示
              if (iImgs.length) return `<div style="border-top:1px dashed var(--border-light);padding:8px 0"><span style="font-size:11px;font-weight:600">${rangeTxt}（整块拍照）：</span>${iImgs.map((im,i)=>`<a href="${escA(im.url)}" target="_blank" style="font-size:10px;color:var(--accent);border:1px solid var(--border);border-radius:2px;padding:2px 8px;margin-right:4px">📷 图${i+1}</a>`).join('')}</div>`;
              return wUnits.map(u => {
                const wa = ansOf(u.key); const wImgs = wa.images || [];
                const subs = (u.subs||1) > 1 ? Array.from({length:u.subs}, (_,j)=>({ key:`${bi}-${u.qnum}-${j+1}`, n:j+1 })) : [];
                return `<div style="border-top:1px dashed var(--border-light);padding:8px 0">
                  <span style="font-size:11.5px;font-weight:600">第${u.qnum}题</span>
                  ${wa.text?`<div style="font-size:11px;color:var(--text-2);line-height:1.9;white-space:pre-wrap;background:var(--bg);border-radius:2px;padding:6px 8px;margin-top:4px">${escA(wa.text)}</div>`:''}
                  ${wImgs.length?`<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">${wImgs.map((im,i)=>`<a href="${escA(im.url)}" target="_blank" style="font-size:10px;color:var(--accent);border:1px solid var(--border);border-radius:2px;padding:2px 8px">📷 图${i+1}</a>`).join('')}</div>`:''}
                  ${subs.filter(x=>(ansOf(x.key).images||[]).length).map(x=>`<div style="margin-top:4px"><span style="font-size:10px;color:var(--text-muted)">问${x.n}：</span>${(ansOf(x.key).images||[]).map((im,i)=>`<a href="${escA(im.url)}" target="_blank" style="font-size:10px;color:var(--accent);border:1px solid var(--border);border-radius:2px;padding:2px 8px;margin-right:4px">📷 图${i+1}</a>`).join('')}</div>`).join('')}
                  ${!wa.text&&!wImgs.length&&!subs.some(x=>(ansOf(x.key).images||[]).length)?'<div style="font-size:10px;color:var(--text-muted)">未作答</div>':''}
                </div>`;
              }).join('');
            }
            const toggle = `<span onclick="hwCalcSwitch(${bi},'${typed?'photo':'type'}')" style="margin-left:auto;font-size:10px;color:var(--text-muted);cursor:pointer;text-decoration:underline">${typed?'改回整块拍照':'改为逐题打字作答'}</span>`;
            if (typed) {
              return `<div style="border-top:1px dashed var(--border-light);padding:8px 0">
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><span style="font-size:11.5px;font-weight:600">${rangeTxt} · 打字作答</span>${toggle}</div>
                ${wUnits.map(u => `<div style="margin-bottom:6px">
                  <div style="font-size:11px;font-weight:600;margin-bottom:3px">第${u.qnum}题</div>
                  <textarea rows="3" placeholder="在此作答" oninput="hwSetAns('${u.key}',this.value)" style="width:100%;font-size:12px;line-height:1.9;padding:7px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit;resize:vertical">${escA(ansOf(u.key).text||'')}</textarea>
                </div>`).join('')}
              </div>`;
            }
            return `<div style="border-top:1px dashed var(--border-light);padding:8px 0">
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px"><span style="font-size:11.5px;font-weight:600">${rangeTxt} · 手写作答拍照上传</span>${toggle}</div>
              <div style="font-size:10px;color:var(--text-muted);margin-bottom:6px">请在纸上写清楚题号，按题号顺序拍照，可多张</div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <label style="font-size:10px;color:var(--accent);cursor:pointer;border:1px solid var(--border);border-radius:2px;padding:3px 10px">📷 上传照片（可多张，按顺序）
                  <input type="file" accept="image/*" multiple style="display:none" onchange="hwPickImages('${imgU.key}', this)"></label>
                <span id="hwimg_${imgU.key}" style="font-size:10px;color:var(--text-muted)">${iImgs.length?iImgs.map((x,i)=>`图${i+1}`).join('・'):'尚未上传'}</span>
              </div>
            </div>`;
          })()
        : bUnits.map(u => {
            const a = ansOf(u.key); const imgs = a.images || [];
            const picked = !locked && u.pickable ? !!hwPicked[u.key] : true;
            return `<div style="border-top:1px dashed var(--border-light);padding:7px 0;${(!locked&&u.pickable&&!picked)?'opacity:.62':''}">
              ${u.whole
                ? `<div style="font-size:11.5px;line-height:1.9;white-space:pre-wrap;margin-bottom:6px">${escA(u.text||'')}</div>`
                : `<div style="font-size:11px;font-weight:600;margin-bottom:4px;display:flex;gap:6px;align-items:flex-start">
                     ${(!locked&&u.pickable)?`<span onclick="hwTogglePick('${u.key}')" style="cursor:pointer;user-select:none;font-size:10px;border:1px solid ${picked?'var(--accent)':'var(--border)'};background:${picked?'var(--accent)':'transparent'};color:${picked?'#fff':'var(--text-muted)'};border-radius:2px;padding:1px 7px;white-space:nowrap;flex-shrink:0">${picked?'✓ 作答':'选做'}</span>`:''}
                     <span>${u.label}${u.text?` <span style="font-weight:400;white-space:pre-wrap">${escA(u.text)}</span>`:''}</span>
                   </div>`}
              ${locked
                ? `${a.text?`<div style="font-size:11px;color:var(--text-2);line-height:1.9;white-space:pre-wrap;background:var(--bg);border-radius:2px;padding:6px 8px">${escA(a.text)}</div>`:''}
                   ${imgs.length?`<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">${imgs.map((im,i)=>`<a href="${escA(im.url)}" target="_blank" style="font-size:10px;color:var(--accent);border:1px solid var(--border);border-radius:2px;padding:2px 8px">${im.kind==='doc'?`📎 ${escA(im.name||'文件')}`:`📷 图${i+1}`}</a>`).join('')}</div>`:''}
                   ${!a.text&&!imgs.length?'<div style="font-size:10px;color:var(--text-muted)">未作答</div>':''}`
                : `${u.mode!=='img'?`<textarea rows="${u.mode==='both'?3:2}" placeholder="在此作答（也可只上传照片）" oninput="hwSetAns('${u.key}',this.value)" style="width:100%;font-size:12px;line-height:1.9;padding:7px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit;resize:vertical">${escA(a.text||'')}</textarea>`:''}
                   <div style="display:flex;align-items:center;gap:8px;margin-top:4px;flex-wrap:wrap">
                     <label style="font-size:10px;color:var(--accent);cursor:pointer;border:1px solid var(--border);border-radius:2px;padding:3px 10px">📷 ${u.whole?'上传作答照片（可多张）':`上传${u.label}照片`}
                       <input type="file" accept="image/*" multiple style="display:none" onchange="hwPickImages('${u.key}', this)"></label>
                     <span id="hwimg_${u.key}" style="font-size:10px;color:var(--text-muted)">${imgs.length?imgs.map((x,i)=>`图${i+1}`).join('・'):'尚未上传'}</span>
                   </div>`}
            </div>`;
          }).join('')}
    </div>`;
  }).join('')}

  ${!locked && hwM !== 'items' ? '' : locked
    ? `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
         <span style="font-size:10px;color:var(--text-muted)">已于 ${fmtJst(sub.submitted_at)} 提交${hwGraded(sub)?'':'，等待老师批改'}${sub.whole_file_url?` · <a href="${escA(sub.whole_file_url)}" target="_blank" style="color:var(--accent)">📎 整份作业文件</a>`:''}</span>
         ${!hwGraded(sub)?`<button onclick="hwWithdraw('${s.id}')" style="margin-left:auto;font-size:10px;background:none;border:1px solid var(--border);border-radius:2px;padding:3px 12px;cursor:pointer;font-family:inherit;color:var(--text-secondary)">↺ 撤回重做</button>`:''}
       </div>`
    : `<button onclick="hwSubmit('${s.id}','${escA(L.key||'')}')" style="font-size:12px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;padding:8px 22px;cursor:pointer;font-family:inherit">提交作业</button>`}`;
}

// 交作业方式：整份上传 / 逐题作答 二选一，记在草稿 hwDraft.__mode；全是打字题时默认逐题
let hwWholeCtx = { sid: '', lk: '' };
function hwModeOf(units) {
  if (hwDraft.__mode) return hwDraft.__mode;
  return (units && units.length && units.every(u => u.mode === 'text')) ? 'items' : '';
}
function hwModeSwitch(to) {
  const s = hwSessions.find(x => x.id === hwWholeCtx.sid) || (hwVipSession && hwVipSession.id === hwWholeCtx.sid ? hwVipSession : null);
  const L = s ? (hwNorm(s).levels.find(x => (x.key||'') === hwWholeCtx.lk) || hwNorm(s).levels[0]) : null;
  const cur = hwModeOf(L ? hwUnits(L) : []);
  if (cur === to) return;
  let has = false;
  if (cur === 'whole') has = !!(((hwDraft['whole-img'] || {}).images || []).length || hwWholeFile);
  else if (cur === 'items') has = Object.keys(hwDraft).some(k => k !== 'whole-img' && k.indexOf('__') !== 0 && hwDraft[k] && (((hwDraft[k].text || '').trim()) || (hwDraft[k].images || []).length));
  if (has && !confirm('切换后，已上传的照片 / 已填写的答案不会提交，确定切换吗？')) return;
  hwDraft.__mode = to;
  hwRerender();
}

// 计算题：整块拍照 / 逐题打字 二选一（每个大块各自记住，只在草稿里）
function hwCalcSwitch(bi, to) {
  const keys = Object.keys(hwDraft);
  const hasPhoto = !!(hwDraft[`${bi}-img`] && (hwDraft[`${bi}-img`].images||[]).length);
  const hasText = keys.some(k => k.startsWith(`${bi}-`) && k.endsWith('-all') && ((hwDraft[k].text||'').trim()));
  if ((to === 'type' && hasPhoto) || (to === 'photo' && hasText)) {
    if (!confirm('切换后，已上传的照片 / 已填写的答案不会提交，确定切换吗？')) return;
  }
  hwDraft[`__calcMode_${bi}`] = to;
  hwRerender();
}

// ── 整份作业上传（置顶）：多张照片存进 answers 的 whole-img 单元，Word / PDF 仍用 whole_file_url ──
function hwWholeBoxHtml(sub, locked) {
  if (locked) {
    const wi = ((sub.answers || []).find(x => x.k === 'whole-img') || {}).images || [];
    if (!wi.length) return '';
    return `<div style="border:1px solid var(--border-light);border-radius:3px;padding:8px 12px;margin-bottom:10px;background:var(--surface)">
      <span style="font-size:11px;font-weight:600">整份作业上传：</span>${wi.map((im,i)=>`<a href="${escA(im.url)}" target="_blank" style="font-size:10px;color:var(--accent);border:1px solid var(--border);border-radius:2px;padding:2px 8px;margin-right:4px">📷 图${i+1}</a>`).join('')}</div>`;
  }
  const imgs = (hwDraft['whole-img'] && hwDraft['whole-img'].images) || [];
  const used = imgs.length || hwWholeFile;
  const btn = 'font-size:10px;background:none;border:1px solid var(--border);border-radius:2px;padding:1px 6px;cursor:pointer;font-family:inherit;color:var(--text-secondary)';
  const ok = !!hwDraft.__wholeOk;
  const canSubmit = !!(used && ok);
  const missing = !used ? '请先上传照片或 Word / PDF' : (!ok ? '请点上方「我已写清题号并按顺序上传」' : '');
  const submitBtn = `<div style="margin-top:12px"><button ${canSubmit?'':'disabled'} onclick="hwSubmit('${escA(hwWholeCtx.sid)}','${escA(hwWholeCtx.lk)}')" style="font-size:12px;background:${canSubmit?'var(--accent)':'#ccc'};color:#fff;border:none;border-radius:3px;padding:8px 22px;cursor:${canSubmit?'pointer':'not-allowed'};font-family:inherit">提交作业</button>${canSubmit?'':`<span style="font-size:11px;color:var(--text-muted);margin-left:8px">${missing}</span>`}</div>`;
  return `<div id="hw_whole_box" style="background:#fff8e1;border:1px solid #e6c96b;border-radius:3px;padding:10px 12px;margin-bottom:12px">
    <div style="font-size:13px;font-weight:600;margin-bottom:6px">📄 整份作业上传（手写拍照 / Word / PDF）</div>
    <div style="font-size:12px;line-height:1.9;margin-bottom:8px;color:#5a4400">整份上传请注意：<br>① 每道题前写清题号（最好把题目也抄一遍）；<br>② 按题号顺序拍照、上传；<br>③ 照片要拍正、拍清楚。</div>
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <label style="font-size:11px;color:var(--accent);cursor:pointer;border:1px solid var(--border);border-radius:2px;padding:4px 12px;background:var(--surface)">📷 上传照片（可多张，可追加）
        <input type="file" accept="image/*" multiple style="display:none" onchange="hwPickImages('whole-img', this)"></label>
      <label style="font-size:11px;color:var(--accent);cursor:pointer;border:1px solid var(--border);border-radius:2px;padding:4px 12px;background:var(--surface)">📎 上传 Word / PDF
        <input type="file" accept=".doc,.docx,.pdf" style="display:none" onchange="hwPickWhole(this)"></label>
      <span id="hwimg_whole-img" style="font-size:10px;color:var(--text-muted)">${imgs.length?'':'尚未上传照片'}</span>
    </div>
    ${imgs.length?`<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">${imgs.map((im,i)=>`<span style="display:inline-flex;align-items:center;gap:3px;font-size:11px;border:1px solid var(--border);border-radius:2px;padding:2px 6px;background:var(--surface)">
      <a href="${escA(im.url)}" target="_blank" style="color:var(--accent)">图${i+1}</a>
      <span onclick="hwWholeMove(${i},-1)" style="cursor:pointer;color:var(--text-muted)${i===0?';opacity:.3':''}">←</span>
      <span onclick="hwWholeMove(${i},1)" style="cursor:pointer;color:var(--text-muted)${i===imgs.length-1?';opacity:.3':''}">→</span>
      <span onclick="hwWholeDel(${i})" style="cursor:pointer;color:var(--danger)">删除</span></span>`).join('')}</div>`:''}
    ${hwWholeFile?`<div style="font-size:11px;margin-top:8px">📎 ${escA(hwWholeFile.name)} <span onclick="hwWholeDelFile()" style="cursor:pointer;color:var(--danger);margin-left:6px">删除</span></div>`:''}
    <span id="hw_whole_tip" style="display:none"></span>
    ${used?`<div style="margin-top:10px"><span onclick="hwDraft.__wholeOk=!hwDraft.__wholeOk;hwWholeRefresh()" style="cursor:pointer;user-select:none;font-size:11px;border:1px solid ${ok?'var(--accent)':'var(--border)'};background:${ok?'var(--accent)':'var(--surface)'};color:${ok?'#fff':'var(--text-secondary)'};border-radius:2px;padding:4px 12px">${ok?'✓ ':''}我已写清题号并按顺序上传</span></div>`:''}
    ${submitBtn}
  </div>`;
}
function hwWholeRefresh() {
  const el = document.getElementById('hw_whole_box');
  if (!el) return hwRerender();
  const tmp = document.createElement('div'); tmp.innerHTML = hwWholeBoxHtml(null, false);
  el.replaceWith(tmp.firstElementChild);
}
function hwWholeMove(i, d) {
  const a = hwDraft['whole-img'] && hwDraft['whole-img'].images; if (!a || i + d < 0 || i + d >= a.length) return;
  [a[i], a[i + d]] = [a[i + d], a[i]]; hwWholeRefresh();
}
function hwWholeDel(i) { const a = hwDraft['whole-img'] && hwDraft['whole-img'].images; if (a) { a.splice(i, 1); hwWholeRefresh(); } }
function hwWholeDelFile() { hwWholeFile = null; hwWholeRefresh(); }

function hwSetAns(key, text) {
  hwDraft[key] = hwDraft[key] || { images: [] };
  hwDraft[key].text = text;
}

async function hwPickWhole(input) {
  const f = input.files[0];
  if (!f) return;
  const tip = document.getElementById('hw_whole_tip');
  if (tip) tip.textContent = '上传中…';
  try {
    const packed = await hwCompressImage(f, 2000, 0.85);
    const ext = (packed.name.split('.').pop()||'pdf').toLowerCase();
    const url = await sbUpload('homework', `${studyStudent.id}/whole-${Date.now()}.${ext}`, packed);
    hwWholeFile = { url, name: f.name };
    hwWholeRefresh();
  } catch (e) { if (tip) { tip.style.display = ''; tip.textContent = '上传失败：' + e.message; } }
  input.value = '';
}

// 上传前压缩：手机直出照片常有 3-8MB，压到长边 1600px / JPEG 82% 后通常 200-500KB
// 非图片（Word/PDF）与体积已很小的图片原样上传
async function hwCompressImage(file, maxSide, quality) {
  if (!/^image\//.test(file.type) || /heic|heif/i.test(file.type)) {
    // HEIC 等浏览器无法解码的格式：原样上传（Safari 上传时通常已自动转 JPEG）
    if (!/^image\//.test(file.type)) return file;
  }
  if (file.size <= 400 * 1024) return file;   // 已经很小，不必处理
  try {
    // imageOrientation:'from-image' 让 iPhone 竖拍照片按 EXIF 正确旋转后再绘制
    let bitmap;
    try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { bitmap = await createImageBitmap(file); }
    const scale = Math.min(1, (maxSide || 1600) / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, w, h);
    if (bitmap.close) bitmap.close();
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', quality || 0.82));
    if (!blob || blob.size >= file.size) return file;   // 压不小就用原图
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch (e) {
    return file;   // 任何解码失败都退回原文件，保证能交上作业
  }
}

// 缩略图：长边 360px、JPEG 70%（约 20-40KB），给月度学习情况等「展示列表」用；失败返回 null（不影响交作业）
async function hwMakeThumb(file) {
  if (!/^image\//.test(file.type)) return null;
  try {
    let bitmap;
    try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { bitmap = await createImageBitmap(file); }
    const scale = Math.min(1, 360 / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale)), h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
    if (bitmap.close) bitmap.close();
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.7));
    return blob ? new File([blob], 'thumb.jpg', { type: 'image/jpeg' }) : null;
  } catch (e) { return null; }
}

function hwSizeLabel(n) { return n > 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + 'MB' : Math.round(n / 1024) + 'KB'; }

async function hwPickImages(key, input) {
  const files = [...(input.files||[])];
  if (!files.length) return;
  const tip = document.getElementById('hwimg_' + key);
  if (tip) tip.textContent = '上传中…';
  hwDraft[key] = hwDraft[key] || { text:'', images:[] };
  hwDraft[key].images = hwDraft[key].images || [];
  try {
    let saved = 0;
    for (let i = 0; i < files.length; i++) {
      const raw = files[i];
      if (tip) tip.textContent = `处理中 ${i+1}/${files.length}…`;
      const f = await hwCompressImage(raw, 1600, 0.82);
      saved += Math.max(0, raw.size - f.size);
      if (tip) tip.textContent = `上传中 ${i+1}/${files.length}（${hwSizeLabel(f.size)}）…`;
      const ext = (f.name.split('.').pop()||'jpg').toLowerCase();
      const path = `${studyStudent.id}/${Date.now()}-${key}-${hwDraft[key].images.length+1}.${ext}`;
      const url = await sbUpload('homework', path, f);
      const item = { url, name: raw.name, kind: /\.(jpe?g|png|gif|webp|heic)$/i.test(raw.name) ? 'img' : 'doc' };
      // 同目录再传一张缩略图（文件名加 _thumb）；失败就不带 thumb，展示时退回原图
      if (item.kind === 'img') {
        try {
          const t = await hwMakeThumb(raw);
          if (t) item.thumb = await sbUpload('homework', path.replace(/\.[^./]+$/, '') + '_thumb.jpg', t);
        } catch (e) {}
      }
      hwDraft[key].images.push(item);
    }
    if (key === 'whole-img') hwWholeRefresh();
    else if (tip) tip.textContent = hwDraft[key].images.map((x,i)=> x.kind === 'doc' ? (x.name||'文件') : `图${i+1}`).join('・')
      + (saved > 200*1024 ? `（已压缩，省 ${hwSizeLabel(saved)}）` : '');
  } catch (e) {
    if (tip) tip.textContent = '上传失败：' + e.message;
  }
  input.value = '';
}

async function hwSubmit(sid, levelKey) {
  const s = hwSessions.find(x => x.id === sid) || (hwVipSession && hwVipSession.id === sid ? hwVipSession : null);
  if (!s) return;
  const N = hwNorm(s);
  const L = (N.levels.find(x => (x.key||'') === (levelKey||'')) || N.levels[0] || { blocks: [] });
  const units = hwUnits(L);
  // 计算题只保存当前方式的内容：整块拍照只取 `${bi}-img`，打字只取逐题文字
  const calcTyped = bi => hwDraft[`__calcMode_${bi}`] === 'type';
  const unitOn = u => !u.calcBlock && !u.calcWhole ? true : (u.calcBlock ? !calcTyped(u.block) : calcTyped(u.block));
  const answersAll = units.filter(unitOn).map(u => ({
    k: u.key, label: `${u.head?u.head+' ':''}${u.label}`,
    q: u.text || '',                       // 题干随答案一并保存，便于老师对照批改
    picked: u.pickable ? !!hwPicked[u.key] : undefined,
    text: (hwDraft[u.key] && hwDraft[u.key].text || '').trim(),
    images: (hwDraft[u.key] && hwDraft[u.key].images) || [],
  }));
  // 只保留有内容的作答单元（计算题的整题/分问二选一，空的不入库）
  const mode = hwModeOf(units);
  if (!mode) { alert('请先选择交作业的方式'); return; }
  const wholeMode = mode === 'whole';
  const answers = wholeMode ? [] : answersAll.filter(a => a.text || a.images.length);
  const answered = answers.length;
  // 整份上传：照片（whole-img，排在最前）或 Word/PDF，任一即算用了整份上传
  const wholeImgs = wholeMode ? ((hwDraft['whole-img'] && hwDraft['whole-img'].images) || []) : [];
  const wholeFile = wholeMode ? hwWholeFile : null;
  const wholeUsed = !!(wholeImgs.length || wholeFile);
  if (wholeImgs.length) answers.unshift({ k:'whole-img', label:'整份作业（学生整体上传）', q:'', text:'', images: wholeImgs });
  // 必答数：选做区块按 pick 计，其余按单元数；计算题分问不计
  let totalNeed = 0;
  (L.blocks || []).forEach((b, bi) => {
    if ((b.pick || 0) > 0) { totalNeed += b.pick; return; }
    if (b.type === 'calc') {
      // 整块拍照：至少一张照片即算整块都已作答；打字：按逐题计数
      const wu = units.filter(u => u.block === bi && u.calcWhole);
      totalNeed += calcTyped(bi) ? wu.length : 1;
      return;
    }
    totalNeed += units.filter(u => u.block === bi && !u.calcSub && !u.blockImg).length;
  });
  if (!answered && !wholeUsed) { alert(wholeMode ? '请先上传整份作业' : '请至少作答一题'); return; }
  if (wholeUsed && !hwDraft.__wholeOk) { alert('请确认已写清题号并按顺序上传'); return; }
  if (answered < totalNeed && !wholeUsed && !confirm(`还有 ${totalNeed-answered} 处未作答，确认提交？提交后不可修改。`)) return;
  if ((answered >= totalNeed || wholeUsed) && !confirm('确认提交作业？提交后不可修改。')) return;
  try {
    const _vipBk = s._vipBookingId || null;
    const row = {
      id: `hws-${Date.now()}-${Math.random().toString(36).slice(2,5)}`,
      session_id: _vipBk ? null : sid, booking_id: _vipBk,
      course_name: s.course_name || '', session_number: s.session_number || null,
      session_date: s.session_date || null, level: levelKey || null,
      student_id: studyStudent.id, student_name: studyStudent.name, major: studyStudent.major || studyMajor || '',
      answers, whole_file_url: wholeFile ? wholeFile.url : null,
    };
    await sb('/rest/v1/homework_submissions', 'POST', row);
    row.submitted_at = new Date().toISOString();
    hwSubs[sid] = row;
    studyRemindersRender();
    hwDraft = {}; hwWholeFile = null;
    if (_vipBk && hwVipCb && hwVipCb.onSubmitted) hwVipCb.onSubmitted(row);
    hwRerender();
    alert('作业已提交');
  } catch (e) { alert('提交失败：' + e.message); }
}
// ══════════════════════════════════
// 课程表（admin 在课程安排里挑选发布；按学生专业取最新一份）
// UI 仿 Econschedule：图例色点 + 日历视图（周网格）/ 课程汇总 切换
// ══════════════════════════════════
let studySchedData = null;
let studySchedView = 'cal';

const SSCHED_COLORS = [
  ['#8a5a2b','#f5ead9'], ['#2a6aad','#e4eef8'], ['#2a9e6a','#e2f3ea'], ['#b03a2e','#f8e4dc'],
  ['#7a4a8a','#efe4f4'], ['#b8860b','#f8f0d8'], ['#3a7a7a','#e0f0f0'], ['#6b5c4e','#eee8e0'],
];

async function loadStudySchedule() {
  const el = document.getElementById('studyTabContent');
  if (!el) return;
  if (studySchedData) { el.innerHTML = renderScheduleTab(); return; }
  try {
    const myMajor = studyStudent.major || '';
    const keys = [myMajor];
    if (groupOf(myMajor)) keys.push(groupOf(myMajor));
    const [shares, myMembers] = await Promise.all([
      sb(`/rest/v1/course_schedule_shares?major=in.(${keys.map(k=>`"${k}"`).join(',')})&select=*&order=created_at.desc&limit=1`),
      studyLoadMyMembers(),
    ]);
    const share0 = (shares || [])[0];
    // 按班级编入的课（学部美术一般没有按专业发布的课表，也能看到自己班级的课）
    const myCls = studentClassIds(studyStudent);
    const clsIds = myCls.length ? ((await sb(`/rest/v1/courses?member_mode=eq.class&class_ids=ov.${encodeURIComponent('{' + myCls.map(x => '"' + String(x).replace(/"/g, '') + '"').join(',') + '}')}&select=id`).catch(() => [])) || []).map(c => String(c.id)) : [];
    // 课表里的课 + 单独把自己加进去的课（如外专业课 / 指定名单课）+ 班级的课
    const incIds = myMembers.filter(r => r.kind === 'include').map(r => String(r.course_id));
    const candIds = [...new Set([...((share0 && share0.course_ids) || []).map(String), ...incIds, ...clsIds])];
    if (!candIds.length) { studySchedData = { share: share0 || null, sessions: [], courses: [] }; el.innerHTML = renderScheduleTab(); return; }
    // 课程详情（上课链接/校区/形式 + 成员判断用的专业/模式）
    let courseInfoArr = [];
    for (let i = 0; i < candIds.length; i += 40) {
      const arr = await sb(`/rest/v1/courses?id=in.(${candIds.slice(i,i+40).map(x=>`"${x}"`).join(',')})&select=*`).catch(() => []);
      courseInfoArr = courseInfoArr.concat(arr || []);
    }
    const me = studyMe();
    const courseInfoMap = {};
    (courseInfoArr || []).forEach(c => courseInfoMap[c.id] = c);
    const inShare = new Set([...((share0 && share0.course_ids) || []).map(String), ...clsIds]);
    const memberIds = new Set(), electiveIds = new Set(), pubIds = new Set(((share0 && share0.course_ids) || []).map(String));
    const ids = candIds.filter(id => {
      const c = courseInfoMap[id]; if (!c) return false;
      // 课程没填专业时，已发布在本专业课表里的课按本专业算
      const mj = (c.major && c.major.length) ? c.major : (inShare.has(id) ? [me.major] : []);
      const member = studentInCourse(me, Object.assign({}, c, { major: mj }), myMembers);
      // 组内开放的课：专业不是课程本专业的 = 选修（不管是不是成员）；其余成员 = 本专业
      if (studentAttRole(me, Object.assign({}, c, { major: mj }), myMembers) === 'elective') electiveIds.add(id);
      else if (member) memberIds.add(id);
      // 发布给专业 / 专业组的课表：里面的课对发布对象全部可见（非成员的课标「其他专业」）；自己被明确移除的课除外
      if (pubIds.has(id) && !myMembers.some(r => String(r.course_id) === id && r.kind === 'exclude')) return true;
      return member;   // 单独加入的课 / 班级的课：照成员规则
    });
    let sessions = [];
    for (let i = 0; i < ids.length; i += 40) {
      const batch = await sb(`/rest/v1/course_sessions?course_id=in.(${ids.slice(i,i+40).map(x=>`"${x}"`).join(',')})&select=*&order=session_date.asc`).catch(() => []);
      sessions = sessions.concat(batch || []);
    }
    // 过期的课表不显示：课表（本专业最新一份）里还有今天及以后的课次、或最后一节课在 7 天以内才显示；
    // 单独加入的课 / 班级的课同样按「每门课」判断
    const todayS = jstToday(), wk = new Date(todayS + 'T00:00:00Z'); wk.setUTCDate(wk.getUTCDate() - 7);
    const weekAgo = wk.toISOString().slice(0, 10);
    const lastBy = {};
    sessions.forEach(x => { if (!x.is_cancelled && x.session_date && x.session_date > (lastBy[String(x.course_id)] || '')) lastBy[String(x.course_id)] = x.session_date; });
    const shareIds = new Set(((share0 && share0.course_ids) || []).map(String));
    const shareAlive = [...shareIds].some(id => (lastBy[id] || '') >= weekAgo);
    sessions = sessions.filter(x => { const cid = String(x.course_id); return (shareAlive && shareIds.has(cid)) || (lastBy[cid] || '') >= weekAgo; });
    const expired = !!share0 && !shareAlive && !sessions.length;
    const share = (share0 && shareAlive) ? share0 : (sessions.length ? { title: '课程表' } : null);
    if (clsIds.length && !share0) studySchedView = 'month';   // 按班级上课的学生默认看月历
    // 课程顺序按首回日期，分配颜色
    const byCourse = {};
    sessions.forEach(s => { if (!byCourse[s.course_id]) byCourse[s.course_id] = []; byCourse[s.course_id].push(s); });
    const courses = Object.entries(byCourse)
      .map(([id, list]) => ({ id, name: list[0].course_name || '', first: list[0].session_date || '' }))
      .sort((a, b) => a.first.localeCompare(b.first))
      .map((c, i) => Object.assign(c, { color: SSCHED_COLORS[i % SSCHED_COLORS.length], info: courseInfoMap[c.id] || {} }));
    // 自己的出席记录（只读自己的）：有记录 = 这节课点过名
    const rec = {};
    const doneIds = new Set(sessions.filter(x => x.session_date && x.session_date <= todayS).map(x => String(x.id)));
    if (doneIds.size) {
      const rows = await sbAll(`/rest/v1/session_records?or=${encodeURIComponent(`(student_id.eq.${studyStudent.id},and(student_id.is.null,student_name.eq."${String(studyStudent.name || '').replace(/"/g, '')}"))`)}&select=session_id,attendance_status,created_at&order=created_at.asc`).catch(() => []);
      (rows || []).forEach(r => { const k = String(r.session_id); if (doneIds.has(k) && !rec[k] && r.attendance_status != null) rec[k] = r; });
    }
    await studyHwFetch().catch(() => {});
    studySchedData = { share, sessions, courses, expired, rec, memberIds, electiveIds };
  } catch (e) {
    studySchedData = { share: null, sessions: [], courses: [], error: e.message };
  }
  el.innerHTML = renderScheduleTab();
}

// 出席小标记：只给已点名的课次；「不记出席」的课不加
const SSCHED_MARK = { ok: ['✓', '#2a9e6a', '出席'], late: ['迟', '#b8860b', '迟到'], leave: ['假', '#6b5c4e', '请假'], absent: ['✗', '#b03a2e', '缺席'] };
function sschedMarkOf(r) {
  const v = (r && r.attendance_status) || '';
  if (['offline', 'online', 'replay'].includes(v)) return 'ok';
  if (v === 'offline_late' || v === 'online_late') return 'late';
  if (v === 'leave') return 'leave';
  return 'absent';
}
// 是不是自己的课（成员规则）；不是的是课表里「其他专业」的课，不进出席 / 作业 / 提醒
function sschedIsMember(courseId) { return !!(studySchedData.memberIds && studySchedData.memberIds.has(String(courseId))); }
function sschedIsElective(courseId) { return !!(studySchedData.electiveIds && studySchedData.electiveIds.has(String(courseId))); }
// 出席身份：'required' 必修 / 'elective' 选修 / null 不统计（不记出席的课、其他专业的课）
function sschedAttRole(courseId) {
  if (courseAttMode(sschedCourseInfo(courseId)) === 'none') return null;
  return sschedIsMember(courseId) ? 'required' : (sschedIsElective(courseId) ? 'elective' : null);
}
// 其他专业（选修）课名后面的小字：课程所属专业
function sschedOtherTag(courseId) {
  if (sschedIsMember(courseId)) return '';
  const inf = sschedCourseInfo(courseId) || {}, mj = (Array.isArray(inf.major) ? inf.major : (inf.major ? [inf.major] : [])).map(m => majorLabel(m)).filter(Boolean).join('・');
  return mj ? `<span style="margin-left:5px;font-size:9px;color:var(--text-muted);font-weight:400">${escA(mj)}</span>` : '';
}
// 课程分两组：本专业（自己是成员的课）在前，其他专业（选修）在后
function sschedGroups() {
  const all = (studySchedData && studySchedData.courses) || [];
  return { mine: all.filter(c => sschedIsMember(c.id)), other: all.filter(c => !sschedIsMember(c.id)) };
}
function sschedGroupTitle(t) { return `<div style="width:100%;font-size:10px;font-weight:600;color:var(--text-muted);letter-spacing:.05em">${t}</div>`; }
function sschedCourseInfo(courseId) {
  const c = (studySchedData.courses || []).find(x => x.id === String(courseId));
  return c ? c.info : null;
}
function sschedMarkHtml(s) {
  const r = (studySchedData.rec || {})[String(s.id)];
  if (!r || s.is_cancelled || s.session_title === '休讲' || !sschedAttRole(s.course_id)) return '';
  const mk = sschedMarkOf(r);
  if (!sessionCountsFor(studyStudent, s.session_date) && mk !== 'ok' && mk !== 'late') return '';   // 报名前的课次：不显示缺席 / 请假，来旁听的照常显示
  const d = SSCHED_MARK[mk];
  return `<span title="${d[2]}" style="display:inline-block;margin-left:3px;padding:0 3px;border-radius:2px;border:1px solid ${d[1]};color:${d[1]};background:#fff;font-size:9px;line-height:1.3;font-weight:600">${d[0]}</span>`;
}
// 课程表页顶部「我的出席」：下次上课 / 本期出席 / 作业
function sschedMeCardHtml() {
  const D = studySchedData, today = jstToday(), wd = '日一二三四五六';
  const live = (D.sessions || []).filter(x => x.session_date && !x.is_cancelled && x.session_title !== '休讲' && (sschedIsMember(x.course_id) || sschedIsElective(x.course_id)));   // 自己是成员的课 + 选修的课
  const nowHM = new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 16);
  const ended = x => {
    if (x.session_date !== today) return false;
    const rs = parseTimeRanges(x.time_range); if (!rs.length) return false;
    const last = rs[rs.length - 1]; return (last.end || last.start) < nowHM;
  };
  const next = live.filter(x => sschedIsMember(x.course_id) && x.session_date >= today && !ended(x)).sort((a, b) => a.session_date.localeCompare(b.session_date) || timeRangesSortKey(a.time_range).localeCompare(timeRangesSortKey(b.time_range)))[0];
  let nextHtml = '<div style="font-size:12px;color:var(--text-muted)">下次上课：暂无后续课次</div>';
  if (next) {
    const inf = sschedCourseInfo(next.course_id) || {}, d = new Date(next.session_date + 'T00:00:00');
    const linkLater = next.delivery_set && next.delivery === '线上' && next.meeting_url === '';   // 这一回改成线上、链接还没填
    const url = linkLater ? '' : (next.meeting_url || inf.meeting_url || '');
    const place = next.delivery_set && next.delivery === '线上' ? '线上（这一回改成线上）' : [inf.delivery === '线下＋线上' ? '线上线下同步' : inf.delivery, inf.campus].filter(Boolean).join(' · ');
    nextHtml = `${next.session_date === today ? `<div style="font-size:13px;font-weight:700;color:var(--accent);margin-bottom:3px">今天${next.time_range ? ' ' + escA(parseTimeRanges(next.time_range)[0].start) : ''} 有课</div>` : ''}
      <div style="font-size:12px;line-height:1.7"><span style="color:var(--text-muted)">下次上课</span> ${next.session_date.slice(5).replace('-', '/')}（周${wd[d.getDay()]}）${next.time_range ? ' · ' + escA(next.time_range) : ''} · <b>${escA(next.course_name || '')}</b>${next.session_number ? ' · 第' + next.session_number + '回' : ''}${place ? ' · ' + escA(place) : ''}
      ${url ? `<a href="${escA(url)}" target="_blank" style="display:inline-block;margin-left:6px;padding:2px 10px;border-radius:3px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);font-size:11px;text-decoration:none">进入课堂</a>` : (linkLater ? '<span style="margin-left:6px;font-size:11px;color:var(--text-muted)">链接稍后通知</span>' : '')}</div>`;
  }
  // 出席：只算必出席的课（出席 + 迟到 ÷ 已点名的课次，口径同老师端）；选修单独一行；不记出席的课不统计
  const calc = mode => {
    const list = live.filter(x => sschedAttRole(x.course_id) === mode);
    const st = { total: list.filter(x => sessionCountsFor(studyStudent, x.session_date)).length, held: 0, actual: 0, absent: 0, leave: 0 };
    list.forEach(x => { const r = D.rec[String(x.id)]; if (!r) return;
      if (!sessionCountsFor(studyStudent, x.session_date)) { const pm = sschedMarkOf(r); if (pm === 'ok' || pm === 'late') st.actual++; return; }   // 报名前的课次：不进分母，来旁听的算出席
      st.held++; const m = sschedMarkOf(r); if (m === 'ok' || m === 'late') st.actual++; else if (m === 'absent') st.absent++; else st.leave++; });
    return st;
  };
  const req = calc('required'), el = calc('elective');
  const attHtml = req.total ? `<div style="font-size:12px;line-height:1.7"><span style="color:var(--text-muted)">本期出席</span> 出席 ${req.actual} / 已上 ${req.held} 回（共 ${req.total} 回）${req.held ? ` · 出勤率 ${Math.min(100, Math.round(req.actual / req.held * 100))}%` : ''} · 缺席 ${req.absent} 次${req.leave ? ` · 请假 ${req.leave} 次` : ''}</div>` : '';
  const elHtml = el.total ? `<div style="font-size:12px;line-height:1.7;color:var(--text-secondary)">选修：出席 ${el.actual} / 已上 ${el.held} 回（共 ${el.total} 回）</div>` : '';
  // 作业：必出席的课里已发布的作业
  const hwList = live.filter(x => x.homework_enabled && sschedAttRole(x.course_id) === 'required' && hwIsReleased(x, sschedCourseInfo(x.course_id)) && (sessionCountsFor(studyStudent, x.session_date) || hwSubs[x.id]));
  const hwDone = hwList.filter(x => hwSubs[x.id]).length, todo = hwList.length - hwDone;
  const hwHtml = hwList.length ? `<div style="font-size:12px;line-height:1.7"><span style="color:var(--text-muted)">作业</span> 已交 ${hwDone} / 已布置 ${hwList.length}${todo > 0 ? ` · <a onclick="switchStudyTab('homework')" style="color:var(--danger,#b03a2e);font-weight:600;cursor:pointer">还有 ${todo} 份作业未交 ›</a>` : ''}</div>` : '';
  return `<div style="background:var(--surface);border:1px solid var(--border-light);border-radius:4px;padding:10px 14px;margin-bottom:12px">
    <div style="font-size:11px;font-weight:600;margin-bottom:4px">我的出席</div>${nextHtml}${attHtml}${elHtml}${hwHtml}</div>`;
}

function sschedColor(courseId) {
  const c = (studySchedData.courses || []).find(x => x.id === courseId);
  return c ? c.color : SSCHED_COLORS[7];
}

function renderScheduleTab() {
  const D = studySchedData || {};
  if (D.error) return `<div style="text-align:center;padding:40px;color:var(--text-muted);font-size:12px">课程表加载失败：${D.error}</div>`;
  if (D.expired) return '<div style="text-align:center;padding:40px;color:var(--text-muted);font-size:12px">本期课程表尚未发布，请等待教务发布</div>';
  if (!D.share) return '<div style="text-align:center;padding:40px;color:var(--text-muted);font-size:12px">暂无发布的课程表，请等待教务发布</div>';
  if (!(D.courses || []).length) return '<div style="text-align:center;padding:40px;color:var(--text-muted);font-size:12px">暂无你参加的课程</div>';

  const G = sschedGroups();
  const legendItem = c => `<span style="display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--text-secondary)"><span style="width:10px;height:10px;border-radius:2px;background:${c.color[1]};border:1px ${sschedIsMember(c.id) ? 'solid' : 'dashed'} ${c.color[0]};display:inline-block"></span>${escA(c.name)}${sschedOtherTag(c.id)}</span>`;
  const legendGroup = (title, list) => `<div style="display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center">${sschedGroupTitle(title)}${list.map(legendItem).join('')}</div>`;
  const legend = `<div style="display:flex;flex-direction:column;gap:8px;background:var(--surface);border:1px solid var(--border-light);border-radius:4px;padding:10px 14px;margin-bottom:12px">
    ${G.other.length ? legendGroup('本专业', G.mine) + legendGroup('其他专业（选修）', G.other) : legendGroup('本专业', G.mine)}
  </div>`;

  const dvL = v => v === '线下＋线上' ? '线上线下同步' : (v || '');
  const infoBar = `<div style="background:var(--surface);border:1px solid var(--border-light);border-radius:4px;padding:8px 14px;margin-bottom:12px">
    ${G.mine.concat(G.other).map(c => {
      const inf = c.info || {};
      return `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:10px;padding:4px 0;border-bottom:1px dashed var(--border-light)">
        <span style="display:inline-flex;align-items:center;gap:5px;color:var(--text-secondary);min-width:120px"><span style="width:8px;height:8px;border-radius:2px;background:${c.color[1]};border:1px solid ${c.color[0]};display:inline-block"></span>${escA(c.name)}${sschedOtherTag(c.id)}</span>
        ${inf.delivery?`<span style="color:var(--text-secondary)">${dvL(inf.delivery)}</span>`:''}
        ${inf.campus?`<span style="color:var(--text-muted)">📍 ${escA(inf.campus)}</span>`:''}
        ${inf.meeting_url?`<a href="${escA(inf.meeting_url)}" target="_blank" style="color:var(--accent)">🔗 上课链接</a>`:''}
      </div>`;
    }).join('')}
  </div>`;
  const toggle = `<div style="display:flex;gap:0;margin-bottom:12px;border:1px solid var(--border);border-radius:3px;overflow:hidden;width:fit-content">
    ${[['month','月历'],['cal','周视图'],['sum','课程汇总']].map(([k,l]) => `<button onclick="studySchedView='${k}';document.getElementById('studyTabContent').innerHTML=renderScheduleTab()" style="font-size:11px;padding:6px 16px;border:none;cursor:pointer;font-family:inherit;background:${studySchedView===k?'var(--accent)':'var(--surface)'};color:${studySchedView===k?'#fff':'var(--text-secondary)'}">${l}</button>`).join('')}
  </div>`;

  return `<div>
    <div style="font-size:13px;font-weight:600;margin-bottom:8px">🗓 ${escA(D.share.title || '课程表')}</div>
    ${sschedMeCardHtml()}${legend}${infoBar}${toggle}
    ${studySchedView === 'month' ? sschedMonthHtml() : studySchedView === 'cal' ? sschedCalHtml() : sschedSumHtml()}
  </div>`;
}

// 月历：一个月一屏（周一开头），每格列出当天的课和时间（多个时间段每段一行）
let studySchedYM = '';
function sschedMonthShift(n) {
  const [y, m] = studySchedYM.split('-').map(Number); const d = new Date(y, m - 1 + n, 1);
  studySchedYM = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  document.getElementById('studyTabContent').innerHTML = renderScheduleTab();
}
function sschedMonthHtml() {
  const sessions = (studySchedData.sessions || []).filter(s => s.session_date);
  if (!studySchedYM) studySchedYM = jstToday().slice(0, 7);
  const [y, m] = studySchedYM.split('-').map(Number);
  const days = new Date(y, m, 0).getDate(), lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const byDate = {};
  sessions.filter(s => s.session_date.startsWith(studySchedYM)).forEach(s => { (byDate[s.session_date] = byDate[s.session_date] || []).push(s); });
  const today = jstToday();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<div style="background:var(--bg)"></div>');
  for (let d = 1; d <= days; d++) {
    const ds = `${studySchedYM}-${String(d).padStart(2, '0')}`, wd = (lead + d - 1) % 7;
    const list = (byDate[ds] || []).slice().sort((a, b) => timeRangesSortKey(a.time_range).localeCompare(timeRangesSortKey(b.time_range)));
    cells.push(`<div style="min-height:64px;padding:3px;min-width:0;background:${ds === today ? 'var(--accent-light)' : 'var(--surface)'}">
      <div style="font-size:10px;font-weight:600;text-align:right;color:${wd === 5 ? 'var(--sat,#2a5a9a)' : wd === 6 ? 'var(--sun,#9a2a3c)' : 'var(--text-muted)'}">${d}</div>
      ${list.map(s => {
        const off = s.is_cancelled || s.session_title === '休讲';
        const col = sschedColor(s.course_id);
        return `<div style="border-radius:3px;padding:2px 3px;margin-top:2px;font-size:9px;line-height:1.35;overflow-wrap:anywhere;${off ? 'background:var(--bg);color:var(--text-muted);text-decoration:line-through' : `background:${col[1]};color:${col[0]}${sschedIsMember(s.course_id) ? '' : ';border:1px dashed ' + col[0]}`}">
          <div style="font-weight:600">${escA((s.session_title && !off ? s.session_title : s.course_name) || '')}${off ? ' 休讲' : ''}${sschedMarkHtml(s)}</div>
          ${off ? '' : parseTimeRanges(s.time_range).map(r => `<div>${escA(r.end ? r.start + '-' + r.end : r.start)}</div>`).join('')}
        </div>`;
      }).join('')}
    </div>`);
  }
  while (cells.length % 7) cells.push('<div style="background:var(--bg)"></div>');
  const btn = (n, t) => `<button onclick="sschedMonthShift(${n})" style="background:none;border:1px solid var(--border);border-radius:2px;width:26px;height:24px;cursor:pointer;font-size:12px">${t}</button>`;
  return `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
      <div style="font-size:12px;font-weight:600">${y}年${m}月</div>
      <div style="display:flex;gap:4px">${btn(-1, '‹')}${btn(1, '›')}</div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:1px;background:var(--border-light);border:1px solid var(--border-light)">
      ${['一', '二', '三', '四', '五', '六', '日'].map((t, i) => `<div style="background:var(--bg);text-align:center;font-size:10px;padding:3px 0;color:${i === 5 ? 'var(--sat,#2a5a9a)' : i === 6 ? 'var(--sun,#9a2a3c)' : 'var(--text-muted)'}">${t}</div>`).join('')}
      ${cells.join('')}
    </div>`;
}

// 日历视图：按周分块，列=当周有课的日期，行=时间段
function sschedCalHtml() {
  const sessions = studySchedData.sessions.filter(s => s.session_date);
  if (!sessions.length) return '<div style="text-align:center;padding:30px;color:var(--text-muted);font-size:12px">暂无课次</div>';
  const monday = ds => { const d = new Date(ds + 'T00:00:00'); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return d.toISOString().slice(0,10); };
  const weeks = {};
  sessions.forEach(s => { const m = monday(s.session_date); if (!weeks[m]) weeks[m] = []; weeks[m].push(s); });
  const wd = ['日','一','二','三','四','五','六'];

  return Object.keys(weeks).sort().map((mon, wi) => {
    const list = weeks[mon];
    const dates = [...new Set(list.map(s => s.session_date))].sort();
    const times = [...new Set(list.map(s => s.time_range || ''))].sort((a, b) => timeRangesSortKey(a).localeCompare(timeRangesSortKey(b)) || a.localeCompare(b));
    const cols = `78px repeat(${dates.length}, minmax(0,1fr))`;
    let h = `<div style="margin-bottom:20px">
      <div style="font-size:10px;color:var(--text-muted);letter-spacing:.08em;margin-bottom:5px">第 ${wi+1} 周</div>
      <div style="display:grid;grid-template-columns:${cols};border:1px solid var(--border);border-radius:4px;overflow:hidden;background:var(--surface)">`;
    // 表头
    h += `<div style="background:var(--bg);padding:6px 8px;border-bottom:1px solid var(--border)"></div>`;
    dates.forEach(ds => {
      const d = new Date(ds + 'T00:00:00');
      const isWk = d.getDay() === 0 || d.getDay() === 6;
      h += `<div style="background:var(--bg);padding:6px 4px;border-bottom:1px solid var(--border);border-left:1px solid var(--border-light);text-align:center">
        <div style="font-size:11px;font-weight:600;color:${isWk?'var(--accent)':'var(--text-secondary)'}">${d.getMonth()+1}/${d.getDate()}</div>
        <div style="font-size:9px;color:var(--text-muted)">周${wd[d.getDay()]}</div>
      </div>`;
    });
    // 每个时间段一行
    times.forEach(t => {
      h += `<div style="padding:8px;border-bottom:1px solid var(--border-light);font-size:9px;color:var(--text-muted);font-family:'DM Mono',monospace;display:flex;align-items:center">${t}</div>`;
      dates.forEach(ds => {
        const evs = list.filter(s => s.session_date === ds && (s.time_range || '') === t);
        h += `<div style="padding:4px 3px;border-bottom:1px solid var(--border-light);border-left:1px solid var(--border-light);display:flex;flex-direction:column;gap:3px;justify-content:center">`;
        evs.forEach(s => {
          const cancelled = s.session_title === '休讲';
          const col = sschedColor(s.course_id);
          h += cancelled
            ? `<div style="font-size:9px;text-align:center;padding:4px 2px;border-radius:2px;background:var(--bg);color:var(--text-muted);border:1px dashed var(--border)">${escA(s.course_name||'')} 休讲</div>`
            : `<div style="font-size:9px;text-align:center;padding:4px 2px;border-radius:2px;background:${col[1]};color:${col[0]};border:1px ${sschedIsMember(s.course_id) ? 'solid' : 'dashed'} ${col[0]};line-height:1.4">${escA(s.course_name||'')}${sschedMarkHtml(s)}${s.session_number?`<div style="font-size:8px;opacity:.75">第${s.session_number}回${s.session_title?' '+escA(s.session_title):''}</div>`:''}</div>`;
        });
        h += `</div>`;
      });
    });
    h += `</div></div>`;
    return h;
  }).join('');
}

// 课程汇总视图：每门课一张卡，逐回列出
function sschedSumHtml() {
  const G = sschedGroups();
  const grid = courses => `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">
    ${courses.map(c => {
      const list = studySchedData.sessions.filter(s => s.course_id === c.id);
      return `<div style="background:var(--surface);border:1px solid var(--border-light);border-radius:4px;overflow:hidden">
        <div style="padding:9px 12px;border-bottom:1px solid var(--border-light)">
          <div style="display:flex;align-items:center;gap:8px">
            <span style="font-size:11px;padding:2px 10px;border-radius:2px;background:${c.color[1]};color:${c.color[0]};border:1px solid ${c.color[0]};font-weight:600">${escA(c.name)}</span>${sschedOtherTag(c.id)}
            <span style="font-size:10px;color:var(--text-muted);margin-left:auto">${list.filter(s=>s.session_title!=='休讲').length} 课次</span>
          </div>
          ${(c.info&&(c.info.delivery||c.info.campus||c.info.meeting_url))?`<div style="font-size:10px;color:var(--text-muted);margin-top:4px;display:flex;flex-wrap:wrap;gap:8px">
            ${c.info.delivery?`<span>${c.info.delivery==='线下＋线上'?'线上线下同步':c.info.delivery}</span>`:''}
            ${c.info.campus?`<span>📍 ${escA(c.info.campus)}</span>`:''}
            ${c.info.meeting_url?`<a href="${escA(c.info.meeting_url)}" target="_blank" style="color:var(--accent)">🔗 上课链接</a>`:''}
          </div>`:''}
        </div>
        <div style="padding:6px 12px;max-height:260px;overflow-y:auto">
          ${list.map(s => {
            const d = new Date(s.session_date + 'T00:00:00');
            const cancelled = s.session_title === '休讲';
            return `<div style="display:flex;gap:8px;font-size:10px;padding:4px 0;border-bottom:1px dashed var(--border-light);${cancelled?'opacity:.5':''}">
              <span style="font-family:'DM Mono',monospace;color:var(--text-muted);white-space:nowrap">${s.session_date.slice(5)}(${['日','一','二','三','四','五','六'][d.getDay()]}) ${s.time_range||''}</span>
              <span style="color:var(--text-secondary)">${cancelled?'休讲':`${s.session_number?`第${s.session_number}回`:''}${s.session_title?' '+escA(s.session_title):''}`}${sschedMarkHtml(s)}</span>
            </div>`;
          }).join('')}
        </div>
      </div>`;
    }).join('')}
  </div>`;
  const title = (t, mt) => `<div style="font-size:11px;font-weight:600;color:var(--text-muted);margin:${mt}px 0 8px">${t}</div>`;
  if (!G.other.length) return grid(G.mine);
  return (G.mine.length ? title('本专业', 2) + grid(G.mine) : '') + title('其他专业（选修）', G.mine.length ? 16 : 2) + grid(G.other);
}

// ── 作业档案（成长回顾）：按课程分组的历史作业与老师反馈 ──
function renderHwArchive() {
  const box = document.getElementById('study_hw_archive');
  if (!box) return;
  const done = Object.values(hwSubs).filter(x => hwGraded(x));
  if (!done.length) { box.innerHTML = ''; return; }
  const byCourse = {};
  done.forEach(x => { (byCourse[x.course_name || '其他'] = byCourse[x.course_name || '其他'] || []).push(x); });
  box.innerHTML = `<div style="margin-top:14px">
    <div style="font-size:12px;font-weight:600;margin-bottom:8px">📚 作业档案（已批改 ${done.length} 次）</div>
    ${Object.entries(byCourse).map(([cname, list]) => `
    <div style="background:var(--surface);border:1px solid var(--border-light);border-radius:4px;padding:10px 12px;margin-bottom:6px">
      <div style="font-size:11px;font-weight:600;margin-bottom:6px">${escA(cname)}<span style="font-size:9px;color:var(--text-muted);font-weight:400;margin-left:6px">${list.length} 次</span></div>
      ${list.sort((a,b)=>String(a.session_date).localeCompare(String(b.session_date))).map(x => `
      <div style="font-size:10px;line-height:1.9;padding:5px 0;border-top:1px dashed var(--border-light)">
        <span style="color:var(--text-muted)">${x.session_date||''}${x.session_number?` 第${x.session_number}回`:''}</span>
        ${hwFeedbacks(x).map(f => `<div style="color:var(--text-secondary);white-space:pre-wrap;margin-top:2px"><span style="color:var(--ok)">${escA(f.by ? stuName(f.by, studyPubMap) : '老师')}</span>${f.score?`<span style="background:var(--ok-bg);color:var(--ok);border-radius:2px;padding:0 6px;margin-left:6px;font-weight:600">${escA(f.score)}</span>`:''}：${escA(f.knowledge||f.text||'')}${f.suggestions?`\n💡 ${escA(f.suggestions)}`:''}</div>`).join('')}
      </div>`).join('')}
    </div>`).join('')}
  </div>`;
}

// 作答单元数量标签（新旧结构通用）
function hwCountLabel(s) {
  const N = hwNorm(s);
  if (!N.levels.length) return '';
  if (N.levels.length > 1) return ` · ${N.levels.length}个级别`;
  const n = hwUnits(N.levels[0]).filter(u => !u.calcBlock).length;
  return n ? ` · ${n}题` : '';
}

// 撤回重做（老师尚未批改时可用；删除提交记录后重新作答）
async function hwWithdraw(sid) {
  const sub = hwSubs[sid];
  if (!sub) return;
  if (hwGraded(sub)) { alert('老师已批改，如需重做请联系老师'); return; }
  if (!confirm('撤回这次提交并重新作答？已上传的内容将被清除。')) return;
  try {
    await sb(`/rest/v1/homework_submissions?id=eq.${sub.id}`, 'DELETE');
    delete hwSubs[sid];
    hwDraft = {}; hwWholeFile = null;
    if (hwMode === 'vip' && hwVipCb && hwVipCb.onSubmitted) hwVipCb.onSubmitted(null);
    hwRerender();
  } catch (e) { alert('撤回失败：' + e.message); }
}


// ══════════════════════════════════
// 随堂作业：老师在出席・作业页的单回上打开开关，学生交文字 / 图片（表 inclass_submissions，不算进作业统计）
// ══════════════════════════════════
let icOpenList = [];     // 现在开着开关、且属于我的课次（按日期倒序）
let icSubs = {};         // session_id → 我的提交
let icDraft = {};        // session_id → { text, images:[{url,thumb,name}] }
let icOpenId = null;     // 展开填写的课次
let icBusy = false;
async function studyIcLoad() {
  const wrap = document.getElementById('study_ic_wrap');
  if (!wrap) return;
  try {
    const myMajor = studyStudent.major || studyMajor;
    const acceptMajors = isMajorGroup(myMajor)
      ? [myMajor, ...groupMajors(myMajor)]
      : groupOf(myMajor) ? [myMajor, groupOf(myMajor)] : [myMajor];
    const d0 = new Date(); d0.setDate(d0.getDate() - 100);
    const d1 = new Date(); d1.setDate(d1.getDate() + 100);
    const fmt = d => d.toISOString().slice(0, 10);
    const [sessions, subs, myMembers] = await Promise.all([
      sb(`/rest/v1/course_sessions?inclass_enabled=is.true&session_date=gte.${fmt(d0)}&session_date=lte.${fmt(d1)}&select=*&order=session_date.desc`, 'GET', null, { cache: 'no-store' }),
      sb(`/rest/v1/inclass_submissions?student_id=eq.${encodeURIComponent(studyStudent.id)}&select=*&order=submitted_at.desc`, 'GET', null, { cache: 'no-store' }),
      studyLoadMyMembers(),
    ]);
    icSubs = {};
    (subs || []).forEach(x => { icSubs[x.session_id] = x; });
    const cids = [...new Set((sessions || []).map(s => s.course_id).filter(Boolean))];
    const cMap = {};
    for (let i = 0; i < cids.length; i += 40) {
      const arr = await sb(`/rest/v1/courses?id=in.(${cids.slice(i, i + 40).map(x => `"${x}"`).join(',')})&select=*`).catch(() => []);
      (arr || []).forEach(c => cMap[c.id] = c);
    }
    const me = studyMe();
    icOpenList = (sessions || []).filter(s => {
      if (!sessionCountsFor(studyStudent, s.session_date)) return false;
      const c = cMap[s.course_id];
      if (c) return studentInCourse(me, Object.assign({}, c, { major: (c.major && c.major.length) ? c.major : s.major }), myMembers);
      const sm = Array.isArray(s.major) ? s.major : [s.major || ''];
      return !myMajor || sm.some(m => acceptMajors.includes(m));
    });
    icRender();
  } catch (e) {
    // 表 / 字段还没建（SQL 未执行）：整块不显示，不影响作业
    wrap.innerHTML = '';
  }
}
function icRender() {
  const wrap = document.getElementById('study_ic_wrap');
  if (!wrap) return;
  const cut = Date.now() - 30 * 86400000;
  const todo = icOpenList.filter(s => !icSubs[s.id]);
  const done = Object.values(icSubs).filter(x => new Date(x.submitted_at).getTime() >= cut)
    .sort((a, b) => String(b.submitted_at).localeCompare(String(a.submitted_at)));
  if (!todo.length && !done.length) { wrap.innerHTML = ''; return; }
  const head = t => `<div style="font-size:11px;font-weight:600;color:var(--text-secondary);margin:8px 0 6px">${t}</div>`;
  wrap.innerHTML = `<div style="background:var(--surface);border:1px solid var(--border-light);border-radius:4px;padding:14px;margin-bottom:14px">
    <div style="font-size:12px;font-weight:600">随堂作业</div>
    ${todo.length ? head('可以提交') + todo.map(icTodoHtml).join('') : ''}
    ${done.length ? head('我交过的（最近 30 天）') + done.map(icDoneHtml).join('') : ''}
  </div>`;
}
function icCardHead(name, num, date) {
  return `${escA(name || '')}${num ? ` 第${num}回` : ''} <span style="font-weight:400;color:var(--text-muted);font-size:10px">${escA(date || '')}</span>`;
}
function icTodoHtml(s) {
  const open = icOpenId === s.id;
  const d = icDraft[s.id] || { text: '', images: [] };
  return `<div style="border:1px solid ${open ? 'var(--accent)' : 'var(--border)'};border-radius:4px;margin-bottom:6px;background:var(--surface)">
    <div onclick="icToggle('${s.id}')" style="cursor:pointer;padding:9px 12px;display:flex;align-items:center;gap:8px">
      <span style="font-size:12px;font-weight:600">${icCardHead(s.course_name, s.session_number, s.session_date)}</span>
      <span style="margin-left:auto;font-size:10px;color:var(--text-muted)">${open ? '▾ 收起' : '▸ 填写'}</span>
    </div>
    ${open ? `<div style="padding:0 12px 12px">
      <textarea id="ic_text_${s.id}" oninput="icSetText('${s.id}',this.value)" placeholder="写下你的回答（可以不填）" style="width:100%;min-height:90px;font-size:12px;font-family:inherit;padding:8px;border:1px solid var(--border);border-radius:3px;box-sizing:border-box;resize:vertical">${escA(d.text || '')}</textarea>
      <div style="display:flex;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap">
        <label style="font-size:11px;border:1px solid var(--border);border-radius:3px;padding:5px 14px;cursor:pointer;background:var(--surface)">上传图片
          <input type="file" accept="image/*" multiple style="display:none" onchange="icPickImages('${s.id}',this)"></label>
        <span id="ic_tip_${s.id}" style="font-size:10px;color:var(--text-muted)"></span>
      </div>
      <div id="ic_imgs_${s.id}" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${icThumbsHtml(s.id, true)}</div>
      <button onclick="icSubmit('${s.id}')" style="margin-top:10px;font-size:12px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;padding:7px 26px;cursor:pointer;font-family:inherit">提交</button>
    </div>` : ''}
  </div>`;
}
function icThumbsHtml(sid, removable) {
  const list = removable ? ((icDraft[sid] || {}).images || []) : [];
  return list.map((im, i) => `<div style="position:relative"><img src="${escA(im.thumb || im.url)}" style="width:64px;height:64px;object-fit:cover;border-radius:3px;border:1px solid var(--border-light)">
    <span onclick="icRemoveImage('${sid}',${i})" style="position:absolute;top:-6px;right:-6px;background:rgba(0,0,0,.65);color:#fff;border-radius:50%;width:18px;height:18px;line-height:18px;text-align:center;font-size:12px;cursor:pointer">×</span></div>`).join('');
}
function icDoneHtml(x) {
  const fbs = hwFeedbacks(x), graded = fbs.length > 0;
  const imgs = Array.isArray(x.images) ? x.images : [];
  return `<div style="border:1px solid ${graded ? 'var(--ok)' : 'var(--accent)'};border-radius:4px;margin-bottom:6px;padding:9px 12px;background:var(--surface)">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <span style="font-size:12px;font-weight:600">${icCardHead(x.course_name, x.session_number, x.session_date)}</span>
      <span style="font-size:10px;color:${graded ? 'var(--ok)' : 'var(--accent)'}">${graded ? '✓ 已批改' : '已提交'} · ${fmtJst(x.submitted_at)}</span>
      ${!graded ? `<button onclick="icWithdraw('${x.session_id}')" style="margin-left:auto;font-size:10px;background:none;border:1px solid var(--border);border-radius:2px;padding:3px 12px;cursor:pointer;font-family:inherit;color:var(--text-secondary)">↺ 撤回重交</button>` : ''}
    </div>
    ${x.text ? `<div style="font-size:11px;line-height:1.8;white-space:pre-wrap;margin-top:6px;color:var(--text-secondary)">${escA(x.text)}</div>` : ''}
    ${imgs.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${imgs.map(im => `<a href="${escA(im.url)}" target="_blank"><img src="${escA(im.thumb || im.url)}" style="width:64px;height:64px;object-fit:cover;border-radius:3px;border:1px solid var(--border-light)"></a>`).join('')}</div>` : ''}
    ${graded ? `<div style="margin-top:8px">${hwFeedbackCardsHtml(x, { pub: studyPubMap })}</div>` : ''}
  </div>`;
}
function icToggle(sid) { icOpenId = icOpenId === sid ? null : sid; icRender(); }
function icSetText(sid, v) { icDraft[sid] = icDraft[sid] || { text: '', images: [] }; icDraft[sid].text = v; }
function icRemoveImage(sid, i) {
  if (!icDraft[sid]) return;
  icDraft[sid].images.splice(i, 1);
  const box = document.getElementById('ic_imgs_' + sid);
  if (box) box.innerHTML = icThumbsHtml(sid, true);
}
async function icPickImages(sid, input) {
  const files = [...(input.files || [])];
  if (!files.length) return;
  const tip = document.getElementById('ic_tip_' + sid);
  icDraft[sid] = icDraft[sid] || { text: '', images: [] };
  try {
    for (let i = 0; i < files.length; i++) {
      const raw = files[i];
      if (tip) tip.textContent = `上传中 ${i + 1}/${files.length}…`;
      const f = await hwCompressImage(raw, 1600, 0.82);
      const ext = (f.name.split('.').pop() || 'jpg').toLowerCase();
      const path = `${studyStudent.id}/inclass-${Date.now()}-${icDraft[sid].images.length + 1}.${ext}`;
      const item = { url: await sbUpload('homework', path, f), name: raw.name };
      try {
        const t = await hwMakeThumb(raw);
        if (t) item.thumb = await sbUpload('homework', path.replace(/\.[^./]+$/, '') + '_thumb.jpg', t);
      } catch (e) {}
      icDraft[sid].images.push(item);
    }
    if (tip) tip.textContent = '';
    const box = document.getElementById('ic_imgs_' + sid);
    if (box) box.innerHTML = icThumbsHtml(sid, true);
  } catch (e) { if (tip) tip.textContent = '上传失败：' + e.message; }
  input.value = '';
}
async function icSubmit(sid) {
  if (icBusy) return;
  const s = icOpenList.find(x => x.id === sid);
  if (!s) { alert('老师已关闭这次随堂作业'); return icRender(); }
  const d = icDraft[sid] || { text: '', images: [] };
  const text = (d.text || '').trim();
  if (!text && !d.images.length) { alert('请写点文字或上传图片'); return; }
  if (!confirm('确认提交？')) return;
  icBusy = true;
  try {
    const row = {
      id: `ics-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      session_id: sid, course_name: s.course_name || '', session_number: s.session_number || null,
      session_date: s.session_date || null,
      student_id: studyStudent.id, student_name: studyStudent.name, major: studyStudent.major || studyMajor || '',
      text: text || null, images: d.images,
    };
    await sb('/rest/v1/inclass_submissions', 'POST', row);
    row.submitted_at = new Date().toISOString(); row.feedbacks = [];
    icSubs[sid] = row;
    delete icDraft[sid]; icOpenId = null;
    icRender();
    alert('已提交');
  } catch (e) { alert('提交失败：' + e.message); }
  icBusy = false;
}
async function icWithdraw(sid) {
  const sub = icSubs[sid];
  if (!sub) return;
  try {   // 以数据库为准：别的设备上老师刚批改过也不能撤回
    const cur = await sb(`/rest/v1/inclass_submissions?id=eq.${encodeURIComponent(sub.id)}&select=feedbacks`, 'GET', null, { cache: 'no-store' });
    if (cur && cur[0] && hwFeedbacks(cur[0]).length) { sub.feedbacks = cur[0].feedbacks; alert('老师已批改，如需重做请联系老师'); return icRender(); }
  } catch (e) {}
  if (!confirm('撤回这次提交并重新作答？已上传的内容将被清除。')) return;
  try {
    await sb(`/rest/v1/inclass_submissions?id=eq.${encodeURIComponent(sub.id)}`, 'DELETE');
    delete icSubs[sid];
    icDraft[sid] = { text: sub.text || '', images: Array.isArray(sub.images) ? sub.images : [] };
    icOpenId = icOpenList.some(x => x.id === sid) ? sid : null;
    icRender();
  } catch (e) { alert('撤回失败：' + e.message); }
}

// 选做题勾选
function hwTogglePick(key) {
  hwPicked[key] = !hwPicked[key];
  hwRerender();
}

// 按「后退」时浏览器可能直接拿缓存页面（不重新读数据）：恢复出来的旧页面一律重新载入
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
