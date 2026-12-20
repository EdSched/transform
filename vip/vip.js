// ── VIP 学生页面 ──
function locationLong(loc) {
  if (!loc || loc === 'online') return '';
  if (loc === 'offline_takadanobaba') return '线下 · 高田马场';
  if (loc === 'offline_ichigaya') return '线下 · 市谷';
  if (loc === 'both_takadanobaba') return '线上 / 线下均可 · 高田马场';
  if (loc === 'both_ichigaya') return '线上 / 线下均可 · 市谷';
  return '';
}
function locationColor(loc) {
  if (!loc || loc === 'online') return '#2a6aad';
  if (loc.startsWith('both')) return '#2a7a4a';
  return '#2a6aad';
}

const STORAGE_KEY_VIP = 'txe_vip_login';
const VIP_MSG_LIMIT = 30;
const STORAGE_DAYS_VIP = 30;

let vipStudent = null; // 登录后的学生档案 {id,name,student_code,vip_hours_total,vip_hours_used,vip_teachers,...}
let vipSlots = [];     // 该学生绑定的老师开放的VIP时间槽
let vipBookings = [];  // 该学生的VIP预约记录
let vipSelectedSlotId = null;
let vipPubMap = {};        // 老师真名 → 对外名称（只改显示，提交/存储仍用真名）
let vipHwSubs = {};        // booking_id → 该学生的结构化作业提交（复用大课 homework_submissions）
let vipHwOpenId = null;    // 当前展开作答的预约 id

// 一条 VIP 预约 → 伪课次对象（喂给 study.js 的作答引擎）
function vipHwSessionOf(b) {
  return {
    id: 'vipbk_' + b.id, _vipBookingId: b.id,
    homework_questions: b.vip_homework_questions, homework_note: b.vip_homework_note || '',
    course_name: (b.vip_content || b.name || 'VIP课'), session_number: null, session_date: b.slot_date || null,
  };
}
function vipHwToggle(bid) {
  const b = vipBookings.find(x => x.id === bid);
  if (!b) return;
  if (vipHwOpenId === bid) { vipHwOpenId = null; if (typeof hwCloseVip === 'function') hwCloseVip(); renderVipMain(); return; }
  vipHwOpenId = bid;
  if (typeof hwEnterVip === 'function') {
    hwEnterVip(vipHwSessionOf(b), vipHwSubs[bid] || null, {
      rerender: () => { const el = document.getElementById('vip_hw_panel'); if (el && typeof hwVipHtml === 'function') el.innerHTML = hwVipHtml(); },
      onSubmitted: (row) => { if (row) vipHwSubs[bid] = row; else delete vipHwSubs[bid]; renderVipMain(); },
    });
  }
  renderVipMain();
}

function saveVipLogin(name, code) {
  localStorage.setItem(STORAGE_KEY_VIP, JSON.stringify({ name, code, ts: Date.now() }));
}
function loadVipLogin() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_VIP);
    if (!raw) return null;
    const info = JSON.parse(raw);
    if (Date.now() - info.ts > STORAGE_DAYS_VIP * 24 * 60 * 60 * 1000) {
      localStorage.removeItem(STORAGE_KEY_VIP);
      return null;
    }
    return info;
  } catch { return null; }
}
function clearVipLogin() {
  localStorage.removeItem(STORAGE_KEY_VIP);
  vipStudent = null;
  renderVipLogin();
}

async function initVip() {
  if (typeof loadMajorsFromDB === 'function') await loadMajorsFromDB();
  const saved = loadVipLogin();
  if (saved) {
    const ok = await vipLogin(saved.name, saved.code, true);
    if (ok === true) return;
  }
  renderVipLogin();
}

function renderVipLogin() {
  document.getElementById('mainWrap').innerHTML = `
  <div class="card">
    <div class="card-title">VIP课程查询</div>
    <div class="form-group"><label class="form-label">姓名 <span class="required">*</span></label>
      <input type="text" id="vip_login_name" placeholder="请输入中文真实姓名"></div>
    <div class="form-group"><label class="form-label">查询码 <span class="required">*</span></label>
      <input type="text" id="vip_login_code" placeholder="请输入查询码" style="text-transform:uppercase"></div>
    <div id="vip_login_error" style="font-size:11px;color:var(--danger);margin-bottom:8px"></div>
    <button class="btn btn-primary btn-full" onclick="handleVipLoginClick()">登录查询 →</button>
    <div style="font-size:10px;color:var(--text-muted);margin-top:10px;line-height:1.6">查询码由老师/管理员提供，凭真实姓名+查询码登录。</div>
  </div>`;
}

async function handleVipLoginClick() {
  const name = document.getElementById('vip_login_name').value.trim();
  const code = document.getElementById('vip_login_code').value.trim().toUpperCase();
  const errEl = document.getElementById('vip_login_error');
  if (!name || !code) { errEl.style.color = 'var(--danger)'; errEl.textContent = '请填写姓名和查询码'; return; }
  const res = await vipLogin(name, code, false, t => { errEl.style.color = 'var(--text-muted)'; errEl.textContent = '⏳ ' + t; });
  if (res === true) return;
  errEl.style.color = 'var(--danger)';
  if (res === 'not_found') errEl.textContent = '未找到匹配的学生信息，请确认姓名和查询码是否正确';
  else if (res === 'network') errEl.textContent = '网络连接不稳定，账号验证未完成，请稍后再点一次登录（多次失败请联系老师）';
}

// 返回 true=成功 | 'not_found' | 'network' | 'not_vip'
async function vipLogin(name, code, silent, onStatus) {
  try {
    const r = await studentLogin(name, code, onStatus);
    if (!r.ok) return r.reason;
    const s = r.student;
    if (!(s.is_vip_course === 'VIP' || s.is_vip_course === '大课+VIP')) {
      if (!silent) document.getElementById('vip_login_error').textContent = '该学生档案未开通VIP课程';
      return 'not_vip';
    }
    vipStudent = s;
    saveVipLogin(name, code);
    await loadVipData();
    renderVipMain();
    return true;
  } catch (e) {
    if (!silent) document.getElementById('vip_login_error').textContent = '查询失败：' + e.message;
    return 'network';
  }
}

async function loadVipData() {
  const teachers = vipStudent.vip_teachers || [];
  _vipSchoolPlans = null; _vipPlanDraft = null;
  await loadVipSchoolData();
  vipPubMap = await teacherNameMap(teachers);
  if (!teachers.length) { vipSlots = []; vipBookings = []; return; }
  const today = new Date().toISOString().slice(0, 10);
  const teacherFilter = teachers.map(t => `"${t}"`).join(',');
  const [slots, bookings] = await Promise.all([
    sb(`/rest/v1/slots?teacher_name=in.(${teacherFilter})&type=cs.{vip}&date=gte.${today}&or=(locked.is.null,locked.is.false)&select=*&order=date.asc,time_range.asc`).catch(() => []),
    sb(`/rest/v1/bookings?name=eq.${encodeURIComponent(vipStudent.name)}&type=eq.vip&select=*&order=slot_date.desc`).catch(() => [])
  ]);
  // VIP 时间槽按学生类型两向区分：
  //   「仅VIP」槽 → 只给纯VIP学生（is_vip_course==='VIP'）
  //   普通VIP槽   → 只给大课+VIP学生（is_vip_course==='大课+VIP'）
  vipSlots = slots.filter(s => s.vip_exclusive
    ? vipStudent.is_vip_course === 'VIP'
    : vipStudent.is_vip_course === '大课+VIP');
  if (vipRemainHours() <= 0) vipSlots = [];   // 没有剩余 VIP 课时：看不到任何 VIP 时间槽
  vipBookings = bookings.filter(b => !(b.teacher_backfill && b.admin_review !== 'approved'));   // 老师补录：教务确认前学生看不到
  const extraT = [...new Set([...vipBookings.map(b => b.assigned_teacher), ...vipSlots.map(x => x.teacher_name)].filter(n => n && !teachers.includes(n)))];
  if (extraT.length) Object.assign(vipPubMap, await teacherNameMap(extraT));
  // 结构化 VIP 作业提交（booking_id 关联；与大课共用 homework_submissions 表）
  try {
    const subs = await sb(`/rest/v1/homework_submissions?student_name=eq.${encodeURIComponent(vipStudent.name)}&booking_id=not.is.null&select=*`).catch(() => []);
    vipHwSubs = {};
    (subs || []).forEach(x => { if (x.booking_id) vipHwSubs[x.booking_id] = x; });
  } catch (e) { vipHwSubs = {}; }
}


// ── 学生档案卡片 ──
function renderVipProfileCard() {
  const s = vipStudent;
  const missing = [];
  if (!s.japanese_score) missing.push('日语成绩');
  if (!s.english_score) missing.push('英语成绩');
  if (!s.university) missing.push('出身大学');

  const rows = [
    ['专业', MAJORS[s.major] || s.major || ''],
    ['日语成绩', s.japanese_score || ''],
    ['英语成绩', s.english_score || ''],
    ['出身大学', s.university || ''],
    ['学部/专业', s.faculty || ''],
    ['毕业时间', s.graduation_date || ''],
    ['入学目标', s.target_enrollment || ''],
  ].filter(([,v]) => v);

  return `<div class="card">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
      <div class="card-title" style="margin:0">📋 我的档案</div>
      <button onclick="openVipProfileEdit()" style="font-size:11px;background:none;border:1px solid var(--border);border-radius:3px;padding:3px 10px;cursor:pointer;font-family:inherit;color:var(--text-secondary)">编辑</button>
    </div>
    ${missing.length ? `<div style="font-size:11px;background:var(--warn-bg,#fff8e1);border:1px solid var(--warn,#e6a817);border-radius:3px;padding:8px 10px;margin-bottom:10px;color:var(--warn,#b45309)">⚠ 以下信息尚未填写：${missing.join('、')}，请点击「编辑」补充</div>` : ''}
    ${rows.length ? `<div style="display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-size:12px">
      ${rows.map(([l,v]) => `<div style="color:var(--text-muted);white-space:nowrap">${l}</div><div>${v}</div>`).join('')}
    </div>` : `<div style="font-size:12px;color:var(--text-muted)">暂无信息，请点击「编辑」填写</div>`}
  </div>`;
}

// ── 考学进度卡片 ──
function renderVipProgressCard() {
  const s = vipStudent;
  const p = s.progress || {};
  const progressItems = [
    ['目标学校', p.target_schools],
    ['计划书进展', p.plan_status],
    ['出愿进度', p.apply_status],
    ['面试准备', p.interview_status],
  ].filter(([,v]) => v);

  const missing = [];
  if (!p.target_schools) missing.push('目标学校');
  if (!p.plan_status) missing.push('计划书进展');

  return `<div class="card">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
      <div class="card-title" style="margin:0">📊 考学进度</div>
      <button onclick="openVipProgressEdit()" style="font-size:11px;background:none;border:1px solid var(--border);border-radius:3px;padding:3px 10px;cursor:pointer;font-family:inherit;color:var(--text-secondary)">更新</button>
    </div>
    ${missing.length ? `<div style="font-size:11px;background:var(--warn-bg,#fff8e1);border:1px solid var(--warn,#e6a817);border-radius:3px;padding:8px 10px;margin-bottom:10px;color:var(--warn,#b45309)">⚠ 建议填写：${missing.join('、')}</div>` : ''}
    ${progressItems.length ? `<div style="display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-size:12px">
      ${progressItems.map(([l,v]) => `<div style="color:var(--text-muted);white-space:nowrap">${l}</div><div>${v}</div>`).join('')}
    </div>` : `<div style="font-size:12px;color:var(--text-muted)">暂未填写考学进度，请点击「更新」</div>`}
  </div>`;
}

// ── 编辑档案 modal ──
function openVipProfileEdit() {
  const s = vipStudent;
  const existing = document.getElementById('vipProfileEditModal');
  if (existing) existing.remove();
  const modal = document.createElement('div');
  modal.id = 'vipProfileEditModal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:16px;overflow-y:auto';
  modal.innerHTML = `
    <div style="background:var(--surface,#fff);border-radius:6px;padding:20px;max-width:400px;width:100%;margin:auto">
      <div style="font-size:14px;font-weight:600;margin-bottom:14px">编辑我的档案</div>
      <div class="form-group"><label class="form-label">日语成绩</label><input id="vpe_japanese" value="${s.japanese_score||''}" placeholder="例：N1 160 / EJU 290"></div>
      <div class="form-group"><label class="form-label">英语成绩</label><input id="vpe_english" value="${s.english_score||''}" placeholder="例：TOEFL 90 / IELTS 6.5"></div>
      <div class="form-group"><label class="form-label">出身大学</label><input id="vpe_university" value="${s.university||''}"></div>
      <div class="form-group"><label class="form-label">学部/专业</label><input id="vpe_faculty" value="${s.faculty||''}"></div>
      <div class="form-group"><label class="form-label">毕业时间</label><input id="vpe_graduation" value="${s.graduation_date||''}" placeholder="例：25年6月"></div>
      <div class="form-group"><label class="form-label">入学目标</label><input id="vpe_enrollment" value="${s.target_enrollment||''}" placeholder="例：27年4月"></div>
      <div style="display:flex;gap:8px;margin-top:14px">
        <button onclick="saveVipProfile()" style="flex:1;background:var(--accent,#3a2e24);color:#fff;border:none;border-radius:3px;padding:10px;font-size:12px;cursor:pointer;font-family:inherit">保存</button>
        <button onclick="document.getElementById('vipProfileEditModal').remove()" style="flex:1;background:none;border:1px solid var(--border);border-radius:3px;padding:10px;font-size:12px;cursor:pointer;font-family:inherit">取消</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

async function saveVipProfile() {
  const patch = {
    japanese_score: document.getElementById('vpe_japanese').value.trim(),
    english_score: document.getElementById('vpe_english').value.trim(),
    university: document.getElementById('vpe_university').value.trim(),
    faculty: document.getElementById('vpe_faculty').value.trim(),
    graduation_date: document.getElementById('vpe_graduation').value.trim(),
    target_enrollment: document.getElementById('vpe_enrollment').value.trim(),
  };
  try {
    await sb(`/rest/v1/students?id=eq.${vipStudent.id}`, 'PATCH', patch);
    Object.assign(vipStudent, patch);
    document.getElementById('vipProfileEditModal').remove();
    renderVipMain();
  } catch(e) { alert('保存失败：' + e.message); }
}

// ── 编辑考学进度 modal ──
function openVipProgressEdit() {
  const p = vipStudent.progress || {};
  const existing = document.getElementById('vipProgressEditModal');
  if (existing) existing.remove();
  const modal = document.createElement('div');
  modal.id = 'vipProgressEditModal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:16px;overflow-y:auto';
  modal.innerHTML = `
    <div style="background:var(--surface,#fff);border-radius:6px;padding:20px;max-width:400px;width:100%;margin:auto">
      <div style="font-size:14px;font-weight:600;margin-bottom:14px">更新考学进度</div>
      <div class="form-group"><label class="form-label">目标学校</label><textarea id="vpg_schools" rows="2" placeholder="例：东京大学社会学、一桥大学経済学">${p.target_schools||''}</textarea></div>
      <div class="form-group"><label class="form-label">计划书进展</label>
        <select id="vpg_plan">
          <option value="">请选择</option>
          ${['未开始','在收集材料','遇到困难','撰写中','待修改','已完成'].map(v=>`<option${p.plan_status===v?' selected':''}>${v}</option>`).join('')}
        </select></div>
      <div class="form-group"><label class="form-label">出愿进度</label>
        <select id="vpg_apply">
          <option value="">请选择</option>
          ${['未开始','准备材料中','出愿中','已出愿'].map(v=>`<option${p.apply_status===v?' selected':''}>${v}</option>`).join('')}
        </select></div>
      <div class="form-group"><label class="form-label">面试准备</label>
        <select id="vpg_interview">
          <option value="">请选择</option>
          ${['未开始','面试稿撰写中','模拟面试中','已完成面试稿'].map(v=>`<option${p.interview_status===v?' selected':''}>${v}</option>`).join('')}
        </select></div>
      <div class="form-group"><label class="form-label">联系教授情况</label>
        <select id="vpg_prof">
          <option value="">请选择</option>
          ${['未选定教授','写邮件中','已联系'].map(v=>`<option${p.contact_prof===v?' selected':''}>${v}</option>`).join('')}
        </select></div>
      <div style="display:flex;gap:8px;margin-top:14px">
        <button onclick="saveVipProgress()" style="flex:1;background:var(--accent,#3a2e24);color:#fff;border:none;border-radius:3px;padding:10px;font-size:12px;cursor:pointer;font-family:inherit">保存</button>
        <button onclick="document.getElementById('vipProgressEditModal').remove()" style="flex:1;background:none;border:1px solid var(--border);border-radius:3px;padding:10px;font-size:12px;cursor:pointer;font-family:inherit">取消</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

async function saveVipProgress() {
  const progress = {
    ...(vipStudent.progress || {}),
    target_schools: document.getElementById('vpg_schools').value.trim(),
    plan_status: document.getElementById('vpg_plan').value,
    apply_status: document.getElementById('vpg_apply').value,
    interview_status: document.getElementById('vpg_interview').value,
    contact_prof: document.getElementById('vpg_prof').value,
  };
  try {
    await sb(`/rest/v1/students?id=eq.${vipStudent.id}`, 'PATCH', { progress });
    vipStudent.progress = progress;

    // 追加进度时间线（学生只能追加不能修改）
    const entry = makeProgressEntry({
      studentId: vipStudent.id,
      studentName: vipStudent.name,
      major: vipStudent.major,
      source: 'student',
      sourceName: vipStudent.name,
      plan: progress.plan_status || '',
      apply: progress.apply_status || '',
      notes: progress.target_schools ? `目标学校：${progress.target_schools}` : '',
    });
    if (entry.plan || entry.apply || entry.notes) {
      sb('/rest/v1/student_progress_timeline', 'POST', entry).catch(()=>{});
    }

    document.getElementById('vipProgressEditModal').remove();
    renderVipMain();
  } catch(e) { alert('保存失败：' + e.message); }
}

function renderVipMain() {
  // VIP 学生页由 study.js 主体驱动：任何调用 renderVipMain 的操作都改为重渲染 study 主页
  if (window.__VIP_EMBED__ && typeof renderStudyMain === 'function' && typeof studyStudent !== 'undefined' && studyStudent) {
    renderStudyMain();
    return;
  }
  const totalH = vipStudent.vip_hours_total || 0;
  const usedH = vipStudent.vip_hours_used || 0;
  const remainH = Math.round((totalH - usedH) * 100) / 100;
  document.getElementById('mainWrap').innerHTML = `
  <div class="card">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
      <div style="font-family:'Noto Serif SC',serif;font-size:15px;font-weight:600">${vipStudent.name} 同学</div>
      <button onclick="clearVipLogin()" style="font-size:10px;color:var(--text-muted);background:none;border:1px solid var(--border);border-radius:2px;padding:2px 8px;cursor:pointer;font-family:inherit">退出</button>
    </div>
    <div style="font-size:11px;color:var(--text-muted)">${MAJORS[vipStudent.major] || vipStudent.major || ''}</div>
    <div style="display:flex;gap:18px;margin-top:14px;padding-top:14px;border-top:1px solid var(--border-light)">
      <div><div class="sub-label">总课时</div><div style="font-size:18px;font-weight:600;font-family:'DM Mono',monospace">${totalH}</div></div>
      <div><div class="sub-label">已用</div><div style="font-size:18px;font-weight:600;font-family:'DM Mono',monospace;color:var(--text-muted)">${usedH}</div></div>
      <div><div class="sub-label">剩余</div><div style="font-size:18px;font-weight:600;font-family:'DM Mono',monospace;color:var(--accent)">${remainH}</div></div>
    </div>
  </div>

  ${renderVipProfileCard()}
  ${renderVipProgressCard()}
  ${renderVipSchoolPlanCard()}
  ${renderVipPlanDraftCard()}

  ${renderVipBookingSection()}`;
}

// ── 志望校卡片（VIP） ──
let _vipSchoolPlans = null;
let _vipPlanDraft = null;

async function loadVipSchoolData() {
  if (_vipSchoolPlans !== null) return;
  [_vipSchoolPlans, _vipPlanDraft] = await Promise.all([
    sb(`/rest/v1/student_school_plans?student_id=eq.${vipStudent.id}&select=*&order=level.asc`).catch(()=>[]),
    sb(`/rest/v1/student_plan_drafts?student_id=eq.${vipStudent.id}&select=*&order=created_at.desc&limit=1`).catch(()=>[]),
  ]);
}

function renderVipSchoolPlanCard() {
  const plans = _vipSchoolPlans || [];
  const levelLabel = { 1:'🔴 冲刺', 2:'🟡 匹配', 3:'🟢 保底' };
  const spl = spSplit(plans);
  const groupHtml = (role, list) => {
    if (role === 'backup' && !list.length) return '';
    const head = spGroupHeadHtml(role, list.length);
    const inner = [1,2,3].map(lv => {
      const lvPlans = list.filter(p => (p.level || 2) === lv);
      if (!lvPlans.length) return '';
      return `<div style="font-size:10px;color:var(--text-muted);margin:6px 0 3px">${levelLabel[lv]}</div>` +
        lvPlans.map(p => `<div style="background:var(--bg);border:1px solid var(--border-light);border-radius:3px;padding:7px 9px;margin-bottom:5px;font-size:11px">
        <div style="font-weight:600">${spRoleChipHtml(p, '')} ${p.school_name}</div>
        <div style="color:var(--text-muted)">${[p.faculty,p.department].filter(Boolean).join(' · ')}</div>
        ${p.professor?`<div style="color:var(--text-secondary);margin-top:2px">👤 ${p.professor}</div>`:''}
        ${p.application_period?`<div style="color:var(--accent);margin-top:2px;font-size:10px">📅 ${p.application_period}</div>`:''}
      </div>`).join('');
    }).join('');
    return head + inner;
  };
  const planRows = plans.length ? groupHtml('target', spl.targets) + groupHtml('backup', spl.backups) : '<div style="font-size:11px;color:var(--text-muted)">暂未填写，请点击「编辑」完成志望校填写</div>';

  return `<div class="card">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
      <div class="card-title" style="margin:0">🏫 志望校列表</div>
      <button onclick="openVipSchoolPlanEditor()" style="font-size:11px;background:none;border:1px solid var(--border);border-radius:3px;padding:3px 10px;cursor:pointer;font-family:inherit;color:var(--text-secondary)">编辑</button>
    </div>
    ${planRows}
  </div>`;
}

function renderVipPlanDraftCard() {
  const d = (_vipPlanDraft || [])[0];
  return `<div class="card">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
      <div class="card-title" style="margin:0">📄 计划书进度</div>
      <button onclick="openVipPlanDraftEditor()" style="font-size:11px;background:none;border:1px solid var(--border);border-radius:3px;padding:3px 10px;cursor:pointer;font-family:inherit;color:var(--text-secondary)">${d?'更新':'开始填写'}</button>
    </div>
    ${d ? `
    <div style="font-size:12px;line-height:1.8">
      ${d.research_question?`<div><span style="color:var(--text-muted)">问题意识：</span>${d.research_question}</div>`:''}
      ${d.prior_research?`<div><span style="color:var(--text-muted)">先行研究：</span>${d.prior_research}</div>`:''}
      ${d.methodology?`<div><span style="color:var(--text-muted)">研究方法：</span>${d.methodology}</div>`:''}
      ${d.draft_file_url?`<a href="${d.draft_file_url}" target="_blank" style="font-size:11px;color:var(--accent)">📎 草稿文件</a>`:''}
      ${d.teacher_comment?`<div style="background:var(--ok-bg,#e4f5ee);border-radius:3px;padding:6px;font-size:11px;color:var(--ok,#2a9e6a);margin-top:8px">💬 老师批注：${d.teacher_comment}</div>`:''}
    </div>` : '<div style="font-size:11px;color:var(--text-muted)">请点击「开始填写」填写计划书进度</div>'}
  </div>`;
}

const VSP_LEVEL_LABEL = { 1:'🔴 冲刺（挑战）', 2:'🟡 匹配（目标）', 3:'🟢 保底' };
function vspRowHtml(s, role, id) {
  s = s || {};
  return `<div data-role="${role}" id="vsp_row_${id}" style="background:var(--bg);border:1px solid var(--border-light);border-radius:3px;padding:10px;margin-bottom:8px">
      <div style="display:flex;gap:8px;margin-bottom:8px;align-items:center">
        <span data-rolechip="1" onclick="spEditorRoleClick(this)" title="点击切换目标校 / 备选" style="display:inline-block;font-size:10px;line-height:1;padding:2px 6px;border-radius:8px;border:1px solid var(--accent);color:#fff;background:var(--accent);cursor:pointer">目标</span>
        <select style="font-size:11px;padding:3px 6px;font-family:inherit">
          ${[1,2,3].map(lv=>`<option value="${lv}" ${(s.level||2)===lv?'selected':''}>${VSP_LEVEL_LABEL[lv]}</option>`).join('')}
        </select>
        <button onclick="vspRemoveRow(this)" style="font-size:10px;background:none;border:1px solid var(--border);border-radius:2px;padding:2px 8px;cursor:pointer;color:var(--danger)">删除</button>
      </div>
      <input placeholder="学校名 *" value="${spEsc(s.school_name)}" style="font-size:11px;width:100%;margin-bottom:5px" data-field="school_name">
      <input placeholder="研究科" value="${spEsc(s.faculty)}" style="font-size:11px;width:100%;margin-bottom:5px" data-field="faculty">
      <input placeholder="専攻/コース" value="${spEsc(s.department)}" style="font-size:11px;width:100%;margin-bottom:5px" data-field="department">
      <input placeholder="志望教授名" value="${spEsc(s.professor)}" style="font-size:11px;width:100%;margin-bottom:5px" data-field="professor">
      <input placeholder="教授研究内容URL或说明" value="${spEsc(s.professor_url)}" style="font-size:11px;width:100%;margin-bottom:5px" data-field="professor_url">
      <input placeholder="出愿期间" value="${spEsc(s.application_period)}" style="font-size:11px;width:100%" data-field="application_period">
      <input type="hidden" value="${spEsc(s.id)}" data-field="id">
    </div>`;
}
function vspRemoveRow(btn) {
  const row = btn.closest('[data-role]'), box = btn.closest('[data-rolebox]');
  if (row) row.remove();
  if (box) spEditorRefresh(box);
}

function openVipSchoolPlanEditor() {
  const plans = _vipSchoolPlans || [];
  const modal = document.createElement('div');
  modal.id = 'vipSchoolModal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:16px;overflow-y:auto';
  const spl = spSplit(plans);
  const byRole = { target: spl.targets.map((s,i) => vspRowHtml(s, 'target', 't'+i)), backup: spl.backups.map((s,i) => vspRowHtml(s, 'backup', 'b'+i)) };
  if (!plans.length) byRole.target.push(vspRowHtml({}, 'target', 'n0'));

  modal.innerHTML = `
    <div style="background:var(--surface,#fff);border-radius:6px;padding:20px;max-width:460px;width:100%;margin:auto">
      <div style="font-size:14px;font-weight:600;margin-bottom:6px">🏫 志望校列表</div>
      <div style="font-size:11px;color:var(--text-muted);margin-bottom:14px">目标校最多 ${SP_TARGET_MAX} 所，更多的学校放在备选。点学校上的「目标 / 备选」可以切换。建议每校找2位教授。</div>
      ${spEditorHtml('vspContainer', byRole)}
      <button onclick="addVspRow()" style="width:100%;background:none;border:1px dashed var(--border);border-radius:3px;padding:8px;font-size:11px;cursor:pointer;font-family:inherit;color:var(--text-muted);margin-bottom:14px">＋ 添加学校</button>
      <div style="display:flex;gap:8px">
        <button onclick="saveVipSchoolPlans()" style="flex:1;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;padding:10px;font-size:12px;cursor:pointer;font-family:inherit">保存</button>
        <button onclick="document.getElementById('vipSchoolModal').remove()" style="background:none;border:1px solid var(--border);border-radius:3px;padding:10px 14px;font-size:12px;cursor:pointer;font-family:inherit">取消</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

// 添加一所：目标校不到 6 所加在目标校，满了自动加在备选
function addVspRow() {
  const box = document.getElementById('vspContainer'); if (!box) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = vspRowHtml({}, 'target', Date.now());
  spEditorAdd(box, tmp.firstElementChild);
}

async function saveVipSchoolPlans() {
  const rows = [...document.querySelectorAll('#vspContainer [data-role]')];
  const plans = rows.map(row => {
    const get = f => row.querySelector(`[data-field="${f}"]`)?.value?.trim()||'';
    return { id: get('id'), school_name: get('school_name'), faculty: get('faculty'), department: get('department'), professor: get('professor'), professor_url: get('professor_url'), application_period: get('application_period'), level: parseInt(row.querySelector('select')?.value||'2'), plan_role: row.dataset.role === 'backup' ? 'backup' : 'target' };
  }).filter(p => p.school_name);
  if (!plans.length) { alert('请至少填写一所学校'); return; }
  if (plans.filter(p => p.plan_role !== 'backup').length > SP_TARGET_MAX) { alert(`目标校最多 ${SP_TARGET_MAX} 所，请把多的改成备选`); return; }
  try {
    await sb(`/rest/v1/student_school_plans?student_id=eq.${vipStudent.id}`, 'DELETE');
    const oldById = new Map((_vipSchoolPlans || []).map(o => [o.id, o]));
    // 先全删再全插：已有的志望校把这页没有的字段（进度、教授2、过去问等）原样带回去，不然一保存全被清掉
    const toInsert = plans.map(p => Object.assign({}, oldById.get(p.id) || {}, {
      id: p.id || `ssp-${Date.now()}-${Math.random().toString(36).slice(2,4)}`,
      student_id: vipStudent.id, student_name: vipStudent.name, major: vipStudent.major,
      school_name: p.school_name, faculty: p.faculty, department: p.department,
      professor: p.professor, professor_url: p.professor_url,
      application_period: p.application_period, level: p.level, plan_role: p.plan_role,
    }, (oldById.get(p.id) ? {} : { status: 'preparing' }),
    // 标准出愿日期：手动改过的（旧数据里 apply_date_manual = true）保留，其余按文字重算；这页没有日期框
    ((o) => spApplyFields({ application_period: p.application_period, apply_date: o && o.apply_date, apply_date_manual: !!(o && o.apply_date_manual) }, o && o.created_at))(oldById.get(p.id))));
    await sb('/rest/v1/student_school_plans', 'POST', toInsert);
    // 新增 / 修改 / 目标备选切换 / 删除都在考学进度时间线里留记录（来源：学生）
    await spSaveDiffLog(vipStudent, _vipSchoolPlans || [], toInsert, 'student', vipStudent.name);
    _vipSchoolPlans = toInsert;
    document.getElementById('vipSchoolModal').remove();
    renderVipMain();
  } catch(e) { alert('保存失败：' + e.message); }
}

function openVipPlanDraftEditor() {
  const d = (_vipPlanDraft||[])[0] || {};
  const modal = document.createElement('div');
  modal.id = 'vipDraftModal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:16px;overflow-y:auto';
  modal.innerHTML = `
    <div style="background:var(--surface,#fff);border-radius:6px;padding:20px;max-width:460px;width:100%;margin:auto">
      <div style="font-size:14px;font-weight:600;margin-bottom:14px">📄 计划书进度</div>
      <div style="margin-bottom:10px"><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">问题意识</label>
        <textarea id="vpd_q" rows="3" placeholder="你的研究问题是什么？" style="width:100%;font-size:11px">${d.research_question||''}</textarea></div>
      <div style="margin-bottom:10px"><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">先行研究</label>
        <textarea id="vpd_p" rows="3" placeholder="已读过哪些相关文献？" style="width:100%;font-size:11px">${d.prior_research||''}</textarea></div>
      <div style="margin-bottom:10px"><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">先行研究链接</label>
        <input id="vpd_pu" value="${d.prior_research_url||''}" placeholder="相关文献链接" style="font-size:11px;width:100%"></div>
      <div style="margin-bottom:10px"><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">研究方法</label>
        <textarea id="vpd_m" rows="2" placeholder="打算用什么研究方法？" style="width:100%;font-size:11px">${d.methodology||''}</textarea></div>
      <div style="margin-bottom:14px"><label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px">草稿文件上传</label>
        <input type="file" id="vpd_file" accept=".doc,.docx,.pdf,.txt" style="font-size:11px">
        ${d.draft_file_url?`<a href="${d.draft_file_url}" target="_blank" style="font-size:10px;color:var(--accent);display:block;margin-top:4px">📎 当前草稿</a>`:''}</div>
      ${d.teacher_comment?`<div style="background:var(--ok-bg,#e4f5ee);border-radius:3px;padding:8px;font-size:11px;color:var(--ok,#2a9e6a);margin-bottom:14px">💬 老师批注：${d.teacher_comment}</div>`:''}
      <div style="display:flex;gap:8px">
        <button onclick="saveVipPlanDraft('${d.id||''}')" style="flex:1;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;padding:10px;font-size:12px;cursor:pointer;font-family:inherit">保存</button>
        <button onclick="document.getElementById('vipDraftModal').remove()" style="background:none;border:1px solid var(--border);border-radius:3px;padding:10px 14px;font-size:12px;cursor:pointer;font-family:inherit">取消</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

async function saveVipPlanDraft(existingId) {
  const q = document.getElementById('vpd_q').value.trim();
  const p = document.getElementById('vpd_p').value.trim();
  const pu = document.getElementById('vpd_pu').value.trim();
  const m = document.getElementById('vpd_m').value.trim();
  if (!q && !p && !m) { alert('请至少填写一项'); return; }

  let fileUrl = '';
  const fileEl = document.getElementById('vpd_file');
  if (fileEl?.files[0]) {
    const f = fileEl.files[0];
    const ext = f.name.split('.').pop().toLowerCase();
    fileUrl = await sbUpload('student-files', sbStudentPath(vipStudent.id, 'plan', f), f).catch(e => { alert('上传失败：'+e.message); return ''; });
    if (!fileUrl) return;
  }

  const data = {
    student_id: vipStudent.id, student_name: vipStudent.name, major: vipStudent.major,
    research_question: q, prior_research: p, prior_research_url: pu, methodology: m,
    draft_file_url: fileUrl || undefined, status: 'drafting', updated_at: new Date().toISOString(),
  };
  try {
    if (existingId) { await sb(`/rest/v1/student_plan_drafts?id=eq.${existingId}`, 'PATCH', data); }
    else { data.id = `spd-${Date.now()}-${Math.random().toString(36).slice(2,4)}`; await sb('/rest/v1/student_plan_drafts', 'POST', data); }
    _vipPlanDraft = [data];
    document.getElementById('vipDraftModal').remove();
    renderVipMain();
  } catch(e) { alert('保存失败：' + e.message); }
}


function renderVipActiveBooking(b) {
  const isPending = b.status === 'pending';
  const isConfirmed = b.status === 'confirmed';
  const isOffline = b.location && (b.location.startsWith('offline') || b.location.startsWith('both'));
  const messages = b.messages || [];

  // 上课信息块（确认后显示）
  const confirmedInfo = isConfirmed ? `
    <div style="background:var(--ok-bg,#e4f5ee);border:1px solid var(--ok,#2a9e6a);border-radius:4px;padding:10px 12px;margin:10px 0">
      <div style="font-size:12px;font-weight:600;color:var(--ok,#2a9e6a);margin-bottom:6px">${vipBookingState(b).k === 'established' && b.initiated_by === 'teacher' ? '✅ 这节课已成立，请按时上课' : (b.self_booked && b.admin_review === 'approved' ? '✅ 教务已审批，请按时上课' + (b.teacher_ok ? '（老师已确认）' : '') : '✅ 老师已确认，这节课已成立，请按时上课')}</div>
      <div style="font-size:12px;line-height:2">
        <div>📅 ${b.slot_date} ${b.slot_time_range || ''}${manualEntryTag(b)}</div>
        <div>👤 ${stuName(b.assigned_teacher || '', vipPubMap)} 老师</div>
        ${b.vip_room ? `<div>🏫 教室：<strong>${b.vip_room}</strong></div>` : ''}
        ${b.vip_meeting_url ? `<div>💻 腾讯会议：<a href="${b.vip_meeting_url}" target="_blank" style="color:var(--ok)">${b.vip_meeting_url}</a></div>` : (!isOffline ? '<div style="color:#856404">💻 老师将在上课前发送会议链接，请关注留言</div>' : '')}
      </div>
      <div style="font-size:10px;color:var(--text-muted,#888);margin-top:8px;padding-top:8px;border-top:1px solid rgba(0,0,0,.08);line-height:1.8">
        ⚠ 请准时进入课堂。如需调整请提前联系老师。<br>
        上课后30分钟内未联系且未上课，将自动扣除30分钟课时。
      </div>
    </div>` : (b.self_booked ? `
    <div style="background:var(--warn-bg,#fff8e1);border:1px solid var(--warn,#e6a817);border-radius:4px;padding:10px 12px;margin:10px 0">
      <div style="font-size:12px;font-weight:600;color:var(--warn,#b45309);margin-bottom:4px">自主预约 · ${b.teacher_ok ? '老师已确认，等教务确认成立' : '等待老师确认'}</div>
      <div style="font-size:11px;color:var(--text-muted);line-height:1.7">老师确认后这节课就成立了${isOffline ? '（教室由老师安排）' : ''}。如果老师还没回复，可以把下面的文字再发给老师。<br>如需调整请通过下方留言联系老师。</div>
      <button class="btn btn-outline btn-sm" style="margin-top:6px" onclick="vipShowTeacherRemind('${b.id}')">复制给老师的提醒文字</button>
    </div>` : `
    <div style="background:var(--warn-bg,#fff8e1);border:1px solid var(--warn,#e6a817);border-radius:4px;padding:10px 12px;margin:10px 0">
      <div style="font-size:12px;font-weight:600;color:var(--warn,#b45309);margin-bottom:4px">⏳ 等待老师确认</div>
      <div style="font-size:11px;color:var(--text-muted);line-height:1.7">
        老师确认后将显示${isOffline ? '教室号' : '腾讯会议链接'}。<br>
        如需调整请通过下方留言联系老师。
      </div>
    </div>`);

  return `<div class="card" style="border-color:${isConfirmed ? 'var(--ok,#2a9e6a)' : 'var(--accent)'}">
    <div class="card-title">当前预约</div>
    ${isPending ? `<div style="font-size:12px;line-height:1.8;margin-bottom:4px">
      <div>📅 ${b.slot_date} ${b.slot_time_range || ''}</div>
      <div>👤 老师：${b.assigned_teacher ? stuName(b.assigned_teacher, vipPubMap) : '确认中'}</div>
      ${b.location ? `<div>📍 ${locationLong(b.location) || '线上'}</div>` : ''}
    </div>` : ''}
    ${confirmedInfo}
    ${vipStuReqHtml(b)}
    <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border-light)">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px"><div style="font-size:11px;font-weight:600;color:var(--text-secondary)">💬 与老师留言</div><div style="font-size:10px;color:${messages.length >= VIP_MSG_LIMIT ? 'var(--danger)' : 'var(--text-muted)'}">${messages.length}/${VIP_MSG_LIMIT}</div></div>
      <div id="vip_messages_list_${b.id}" style="max-height:160px;overflow-y:auto;margin-bottom:8px">
        ${vipNoticeMerged(b).length ? vipNoticeMerged(b).map(m => {
          if (m.from === 'system') return `
            <div style="text-align:center;margin-bottom:8px">
              <span style="display:inline-block;background:#fff3cd;border:1px solid #e6a817;border-radius:4px;padding:5px 10px;font-size:10px;color:#856404;max-width:90%;text-align:left">${m.text}${vipNoticeCopyBtn(b, m)}</span>
            </div>`;
          return `
          <div style="font-size:11px;margin-bottom:6px;${m.from==='student'?'text-align:right':''}">
            <span style="display:inline-block;max-width:80%;background:${m.from==='student'?'var(--accent-light,#e8e0d0)':'var(--bg)'};border-radius:8px;padding:5px 10px;text-align:left">
              <div style="font-size:9px;color:var(--text-muted);margin-bottom:2px">${m.from==='student'?'我':(b.assigned_teacher ? stuName(b.assigned_teacher, vipPubMap) : '老师')}</div>
              ${m.text}
            </span>
          </div>`;
        }).join('') : '<div style="font-size:11px;color:var(--text-muted)">暂无留言</div>'}
      </div>
      <div style="display:flex;gap:6px">
        <input type="text" id="vip_message_input_${b.id}" placeholder="${messages.length >= VIP_MSG_LIMIT ? '留言已达上限（'+VIP_MSG_LIMIT+'条）' : '给老师留言…'}" ${messages.length >= VIP_MSG_LIMIT ? 'disabled style="flex:1;font-size:12px;opacity:.5"' : 'style="flex:1;font-size:12px"'}>
        <button class="btn btn-outline btn-sm" onclick="sendVipMessage('${b.id}')">发送</button>
      </div>
      <div style="margin-top:8px">${vipNoticeLogBtn(b)}</div>
    </div>
  </div>`;
}

// 学生发起 → 给老师的提醒文字（复制后发给老师）
function vipShowTeacherRemind(id, title) {
  const b = (vipBookings || []).find(x => x.id === id); if (!b) return;
  document.getElementById('vipRemindModal')?.remove();
  const m = document.createElement('div');
  m.id = 'vipRemindModal';
  m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  const text = vipNoticeText(b, 'student_created', {});
  m.innerHTML = `<div style="background:var(--surface);border-radius:6px;padding:20px;max-width:420px;width:100%">
    <div style="font-size:14px;font-weight:600;margin-bottom:6px">${vipStuEsc(title || '给老师的提醒文字')}</div>
    <div style="font-size:11px;color:var(--text-muted);margin-bottom:8px;line-height:1.7">老师确认后这节课就成立了。请把下面的文字复制发给老师：</div>
    <textarea id="vipRemindText" rows="4" readonly style="width:100%;box-sizing:border-box;font-size:12px;padding:8px;border:1px solid var(--border);border-radius:3px">${vipStuEsc(text)}</textarea>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="btn btn-primary btn-sm" onclick="vipCopyRemind()">复制</button><button class="btn btn-outline btn-sm" onclick="document.getElementById('vipRemindModal').remove()">关闭</button></div></div>`;
  document.body.appendChild(m);
}
function vipCopyRemind() {
  const ta = document.getElementById('vipRemindText'); if (!ta) return;
  const done = () => alert('已复制，去发给老师');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(done, () => { ta.select(); try { document.execCommand('copy'); done(); } catch (_) { alert('复制失败，请手动选中复制'); } });
  else { ta.select(); try { document.execCommand('copy'); done(); } catch (_) { alert('复制失败，请手动选中复制'); } }
}

// ── 老师为我约的课，等我确认（老师发起 → 学生确认 → 成立）──
function vipWaitMeHtml(list) {
  if (!list.length) return '';
  return `<div class="card" style="border-color:var(--warn,#e6a817)">
    <div class="card-title">老师为你约了课，请确认</div>
    ${list.map(b => {
      const off = b.location && b.location !== 'online';
      return `<div style="background:var(--warn-bg,#fff8e1);border:1px solid var(--warn,#e6a817);border-radius:4px;padding:10px 12px;margin-bottom:8px">
        <div style="font-size:12px;line-height:1.9">
          <div>📅 ${vipStuEsc(b.slot_date)} ${vipStuEsc(b.slot_time_range || '')}</div>
          <div>👤 ${vipStuEsc(stuName(b.assigned_teacher || '', vipPubMap))} 老师</div>
          <div>📍 ${vipStuEsc(locationLong(b.location) || '线上')}${off ? (b.vip_room ? ' · 教室 ' + vipStuEsc(b.vip_room) : ' · 教室待安排') : ''}</div>
          ${b.needs ? `<div>📝 ${vipStuEsc(b.needs)}</div>` : ''}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
          <button class="btn btn-primary btn-sm" onclick="vipStuOk('${b.id}')">确认上课</button>
          <button class="btn btn-outline btn-sm" onclick="vipStuAsk('${b.id}')">有问题，联系老师</button>
          <button class="btn btn-outline btn-sm" style="color:var(--danger);border-color:var(--danger)" onclick="vipStuCancelOwn('${b.id}')">不上这节课</button>
        </div>
      </div>`;
    }).join('')}
    <div style="font-size:10px;color:var(--text-muted);line-height:1.7">确认后这节课就成立了。如果不上了，请点「不上这节课」，教室会释放给别人。</div>
  </div>`;
}
async function vipStuOk(id) {
  const b0 = vipBookings.find(x => x.id === id);
  try {
    await sb('/rest/v1/rpc/student_vip_ok', 'POST', { p_id: id });
    await loadVipData(); renderVipMain();
    const b1 = vipBookings.find(x => x.id === id) || Object.assign({}, b0, { student_ok: true, status: 'confirmed' });
    vipNoticeModal(b1, 'student_ok', {}, '已确认，这节课成立了。请按时上课。');
  } catch (e) { alert(/PGRST202|Could not find the function/.test(e.message || '') ? '系统还没开通这个功能，请联系老师或管理员' : '确认失败：' + e.message); }
}
async function vipStuAsk(id) {
  const b = vipBookings.find(x => x.id === id); if (!b) return;
  const text = prompt('想对老师说什么？（例如：这个时间我不方便，能改到…）', '');
  if (text == null || !text.trim()) return;
  try {
    await vipPatchOwnBooking(id, { messages: [...(b.messages || []), { from: 'student', text: text.trim(), ts: Date.now() }] });
    b.messages = [...(b.messages || []), { from: 'student', text: text.trim(), ts: Date.now() }];
    alert('已发给老师');
  } catch (e) { alert('发送失败：' + e.message); }
}
async function vipStuCancelOwn(id) {
  const reason = prompt('不上这节课的原因：', '');
  if (reason == null) return;
  if (!confirm('确定不上这节课？取消后教室会释放。')) return;
  const b0 = vipBookings.find(x => x.id === id);
  try {
    await sb('/rest/v1/rpc/student_vip_cancel', 'POST', { p_id: id, p_reason: reason.trim() });
    await loadVipData(); renderVipMain();
    if (b0) vipNoticeModal(Object.assign({}, b0, { status: 'cancelled', cancelled_by: '学生本人', cancel_reason: reason.trim() }), 'cancelled', { by: '学生取消', reason: reason.trim() }, '已取消，教室会释放'); 
  } catch (e) { alert(/PGRST202|Could not find the function/.test(e.message || '') ? '系统还没开通这个功能，请通过留言联系老师' : '取消失败：' + e.message); }
}

// ── 学生申请取消 / 改期（bookings.change_request；老师在老师端处理）──
function vipStuReqOf(b) { let r = b && b.change_request; if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { r = null; } } return r && typeof r === 'object' ? r : null; }
function vipStuEsc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
function vipStuReqHtml(b) {
  const r = vipStuReqOf(b);
  const kind = r && r.type === 'cancel' ? '取消' : '改期';
  let box = '';
  if (r && r.status === 'pending') {
    box = `<div style="background:#fdf1e6;border:1px solid #e8c9a8;border-radius:4px;padding:8px 10px;margin:8px 0;font-size:12px">
      <div style="font-weight:600;color:#a0521a">已申请${kind}，等待老师处理</div>
      <div style="font-size:11px;color:var(--text-secondary);white-space:pre-wrap;margin-top:2px">原因：${vipStuEsc(r.reason || '—')}${r.type === 'change' && r.wish ? '\n希望时间：' + vipStuEsc(r.wish) : ''}</div>
    </div>`;
  } else if (r && r.status === 'rejected') {
    box = `<div style="background:var(--bg);border:1px solid var(--border);border-radius:4px;padding:8px 10px;margin:8px 0;font-size:12px">
      <div style="font-weight:600">${kind}申请未通过${r.handled_by ? '（' + vipStuEsc(r.handled_by) + '）' : ''}</div>
      ${r.reply ? `<div style="font-size:11px;color:var(--text-secondary);white-space:pre-wrap;margin-top:2px">老师回复：${vipStuEsc(r.reply)}</div>` : ''}
    </div>`;
  } else if (r && r.status === 'accepted' && r.type === 'change') {
    box = `<div style="background:var(--ok-bg,#e4f5ee);border:1px solid var(--ok,#2a9e6a);border-radius:4px;padding:8px 10px;margin:8px 0;font-size:12px;color:var(--ok,#2a9e6a)">改期申请已处理，上面是新的时间${r.handled_by ? '（' + vipStuEsc(r.handled_by) + '）' : ''}</div>`;
  }
  const canReq = !(r && r.status === 'pending') && !b.vip_session_notes && ['pending', 'confirmed'].includes(b.status);
  return box + (canReq ? `<div style="display:flex;gap:6px;margin:8px 0">
      <button class="btn btn-outline btn-sm" onclick="vipStuReqOpen('${b.id}','change')">申请改期</button>
      <button class="btn btn-outline btn-sm" style="color:var(--danger);border-color:var(--danger)" onclick="vipStuReqOpen('${b.id}','cancel')">申请取消</button>
    </div>` : '');
}
// 最近 30 天内被取消的预约：显示「已取消 · 原因」
function vipCancelledHtml() {
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const list = (vipBookings || []).filter(b => b.status === 'cancelled' && (b.slot_date || '') >= since);
  if (!list.length) return '';
  return `<div class="card"><div class="card-title">已取消的预约</div>${list.some(b => b.self_booked) ? '<div style="font-size:11px;color:var(--text-muted);margin-bottom:4px">被退回的自主预约，可以改好后重新填写</div>' : ''}
    ${list.map(b => `<div style="font-size:12px;padding:6px 0;border-bottom:1px dashed var(--border-light)">
      <span style="text-decoration:line-through;color:var(--text-muted)">${vipStuEsc(b.slot_date)} ${vipStuEsc(b.slot_time_range || '')}</span>
      <span style="color:var(--danger);margin-left:6px">${b.self_booked ? '已退回' : '已取消'}${b.cancel_reason ? ' · ' + vipStuEsc(b.cancel_reason) : ''}</span>
      ${b.cancelled_by ? `<span style="font-size:10px;color:var(--text-muted);margin-left:6px">${vipStuEsc(b.cancelled_by)}</span>` : ''}
    </div>`).join('')}</div>`;
}
function vipStuReqOpen(id, type) {
  document.getElementById('vipStuReqModal')?.remove();
  const m = document.createElement('div');
  m.id = 'vipStuReqModal';
  m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  const ta = 'width:100%;box-sizing:border-box;font-size:12px;padding:8px;border:1px solid var(--border);border-radius:3px;font-family:inherit;resize:vertical;margin-bottom:10px';
  m.innerHTML = `<div style="background:var(--surface,#fff);border-radius:6px;padding:18px 20px;max-width:400px;width:100%">
    <div style="font-size:14px;font-weight:600;margin-bottom:10px">${type === 'cancel' ? '申请取消这次课' : '申请改期'}</div>
    <div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px">原因（必填）</div>
    <textarea id="vsr_reason" rows="3" style="${ta}" placeholder="例：临时有考试 / 身体不舒服"></textarea>
    ${type === 'change' ? `<div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px">希望的日期 / 时间 / 上课方式（可以写多个候选）</div>
    <textarea id="vsr_wish" rows="3" style="${ta}" placeholder="例：10/5（周六）14:00 以后，线上；或 10/6 全天都可以"></textarea>` : ''}
    <div id="vsr_msg" style="font-size:11px;color:var(--danger);min-height:14px;margin-bottom:6px"></div>
    <div style="display:flex;gap:8px">
      <button id="vsr_btn" class="btn btn-primary btn-sm" style="flex:1" onclick="vipStuReqSubmit('${id}','${type}')">提交申请</button>
      <button class="btn btn-outline btn-sm" onclick="document.getElementById('vipStuReqModal').remove()">返回</button>
    </div>
  </div>`;
  document.body.appendChild(m);
}
async function vipStuReqSubmit(id, type) {
  const b = vipBookings.find(x => x.id === id); if (!b) return;
  const reason = ((document.getElementById('vsr_reason') || {}).value || '').trim();
  const wish = ((document.getElementById('vsr_wish') || {}).value || '').trim();
  const msg = document.getElementById('vsr_msg');
  if (!reason) { msg.textContent = '请填写原因'; return; }
  if (type === 'change' && !wish) { msg.textContent = '请写下希望的时间'; return; }
  const cr = { type, reason, wish: type === 'change' ? wish : '', at: new Date().toISOString(), status: 'pending' };
  const btn = document.getElementById('vsr_btn'); btn.disabled = true;
  try {
    await vipPatchOwnBooking(id, { change_request: cr });
    b.change_request = cr;
    document.getElementById('vipStuReqModal').remove();
    renderVipMain();
  } catch (e) {
    btn.disabled = false;
    msg.textContent = /change_request|field not allowed/.test(e.message || '') ? '系统还没开通这个功能，请先用留言联系老师' : '提交失败：' + e.message;
  }
}

// 学生修改自己的预约（留言 / 上传作业 / 确认上课 / 申请取消·改期）：走数据库函数 student_patch_booking，
// 只允许改这几个字段、只能改自己 student_id 的预约（bookings 上锁后学生不能直接 PATCH）。
// 函数还没建好时退回直接 PATCH（上锁前的旧方式）
async function vipPatchOwnBooking(bookingId, patch) {
  try {
    await sb('/rest/v1/rpc/student_patch_booking', 'POST', { p_id: bookingId, p_patch: patch });
  } catch (e) {
    if (!/PGRST202|Could not find the function|404|booking not found/.test(e.message || '')) throw e;
    const rows = await sb(`/rest/v1/bookings?id=eq.${bookingId}`, 'PATCH', patch);
    if (Array.isArray(rows) && !rows.length) throw new Error('没有修改成功，请刷新后重试');
  }
}

async function sendVipMessage(bookingId) {
  const input = document.getElementById('vip_message_input_' + bookingId);
  const text = input.value.trim();
  if (!text) return;
  const b = vipBookings.find(x => x.id === bookingId);
  if (!b) return;
  const newMessages = [...(b.messages || []), { from: 'student', text, ts: Date.now() }];
  try {
    await vipPatchOwnBooking(bookingId, { messages: newMessages });
    b.messages = newMessages;
    input.value = '';
    renderVipMain();
  } catch (e) { alert('发送失败：' + e.message); }
}

function renderVipHistory() {
  const done = vipBookings.filter(b => (isVipDone(b) || b.status === 'confirmed') && b.vip_session_notes);
  if (!done.length) return '<div class="no-slots">暂无已完成的课程记录</div>';
  return done.map(b => {
    // 作业区块
    const hwq = b.vip_homework_questions;
    const structured = hwq && Array.isArray(hwq.levels) && hwq.levels.length;
    const hasHomework = !!b.vip_homework;
    const hasSubmitted = !!b.vip_homework_file_url;
    const hasFeedback = !!b.vip_homework_feedback || !!b.vip_homework_feedback_file_url;
    // 结构化作业（复用大课作答引擎）：逐题作答 / 拍照上传 / 撤回重做，与大课体验一致
    const structuredBlock = structured ? (() => {
      const sub = vipHwSubs[b.id];
      const open = vipHwOpenId === b.id;
      const status = sub ? '<span style="font-size:10px;color:#856404;margin-left:6px">已提交，待批改</span>' : '<span style="font-size:10px;color:var(--danger);margin-left:6px">待作答</span>';
      return `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border-light)">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
          <div style="font-size:11px;font-weight:600;color:var(--text-secondary)">📝 作业${status}</div>
          <button onclick="vipHwToggle('${b.id}')" style="font-size:11px;background:${open ? 'none' : 'var(--accent)'};color:${open ? 'var(--text-secondary)' : '#fff'};border:1px solid ${open ? 'var(--border)' : 'var(--accent)'};border-radius:3px;padding:5px 12px;cursor:pointer;font-family:inherit">${open ? '收起' : (sub ? '查看作业' : '去作答')}</button>
        </div>
        ${open ? `<div id="vip_hw_panel" style="margin-top:8px">${typeof hwVipHtml === 'function' ? hwVipHtml() : '<div style="font-size:11px;color:var(--danger)">作答模块未加载</div>'}</div>` : ''}
      </div>`;
    })() : '';
    const homeworkBlock = structured ? structuredBlock : hasHomework ? `
      <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border-light)">
        <div style="font-size:11px;font-weight:600;color:var(--text-secondary);margin-bottom:6px">📝 作业</div>
        <div style="font-size:12px;color:var(--text);background:var(--bg);border-radius:3px;padding:8px 10px;margin-bottom:8px;white-space:pre-wrap">${b.vip_homework}</div>
        ${hasFeedback ? `
          <div style="font-size:11px;font-weight:600;color:var(--ok);margin-bottom:4px">✓ 老师已批改</div>
          ${b.vip_homework_feedback ? `<div style="font-size:12px;color:var(--text-2);margin-bottom:6px">${b.vip_homework_feedback}</div>` : ''}
          ${b.vip_homework_feedback_file_url ? `<a href="${b.vip_homework_feedback_file_url}" target="_blank" style="font-size:12px;color:var(--accent)">📎 下载批改文件</a>` : ''}
        ` : hasSubmitted ? `
          <div style="font-size:11px;color:#856404">⏳ 作业已提交，等待老师批改</div>
          <a href="${b.vip_homework_file_url}" target="_blank" style="font-size:11px;color:var(--accent)">📎 查看已提交文件</a>
        ` : `
          <div style="font-size:11px;color:var(--danger);margin-bottom:6px">⚠ 请提交作业</div>
          <div style="display:flex;flex-direction:column;gap:6px">
            <input type="file" id="hw_file_${b.id}" accept="image/*,.pdf,.doc,.docx" style="font-size:11px">
            <button onclick="submitVipHomework('${b.id}')" style="background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;padding:7px 14px;font-size:11px;cursor:pointer;font-family:inherit;align-self:flex-start">提交作业</button>
            <div id="hw_result_${b.id}" style="font-size:11px"></div>
          </div>
        `}
      </div>` : '';
    const needsConfirm = !b.student_confirmed;
    return `<div style="border:1px solid var(--border-light);border-radius:3px;padding:12px;margin-bottom:8px;background:${needsConfirm ? 'var(--accent-light)' : 'var(--surface)'}">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <span style="font-size:12px;font-weight:600">${b.slot_date} · ${stuName(b.assigned_teacher || '', vipPubMap)}${manualEntryTag(b)}</span>
        ${b.student_confirmed ? `<span style="font-size:10px;color:var(--ok)">✓ ${b.student_confirmed_by ? '已确认（教务代确认）' : '已确认'}</span>` : '<span style="font-size:10px;color:var(--accent)">待确认</span>'}
      </div>
      <div style="font-size:11px;color:var(--text-secondary);margin-bottom:4px">本次内容：${b.vip_content || ''}</div>
      <div style="font-size:11px;color:var(--text-secondary);white-space:pre-wrap;margin-bottom:8px">${b.vip_session_notes || ''}</div>
      ${needsConfirm || (b.student_confirmed_by && !b.student_rating) ? `
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
          <span style="font-size:11px;color:var(--text-muted)">${needsConfirm ? '评价：' : '教务已代您确认，可补一个评价：'}</span>
          <button class="btn btn-outline btn-sm" onclick="confirmVipSession('${b.id}','满意')">满意</button>
          <button class="btn btn-outline btn-sm" onclick="confirmVipSession('${b.id}','不满意')">不满意</button>
        </div>` : `<div style="font-size:11px;color:var(--text-muted)">您的评价：${b.student_rating || '—'}</div>`}
      ${homeworkBlock}
    </div>`;
  }).join('');
}

async function submitVipHomework(bookingId) {
  const fileEl = document.getElementById('hw_file_' + bookingId);
  const resultEl = document.getElementById('hw_result_' + bookingId);
  if (!fileEl?.files[0]) { if(resultEl) resultEl.innerHTML = '<span style="color:var(--danger)">请选择文件</span>'; return; }
  if (resultEl) resultEl.textContent = '上传中…';
  const file = fileEl.files[0];
  try {
    const ext = file.name.split('.').pop().toLowerCase();
    const path = `${vipStudent.major || 'vip'}/${Date.now()}_hw.${ext}`;
    const url = await sbUpload('student-files', path, file);
    await vipPatchOwnBooking(bookingId, { vip_homework_file_url: url });
    const b = vipBookings.find(x => x.id === bookingId);
    if (b) b.vip_homework_file_url = url;
    renderVipMain();
  } catch(e) {
    if (resultEl) resultEl.innerHTML = `<span style="color:var(--danger)">上传失败：${e.message}</span>`;
  }
}

function vipRenderLocationChoice(slotId) {
  document.querySelectorAll('[id^="vip_location_choice_"]').forEach(el => { el.style.display = 'none'; });
  const el = document.getElementById(`vip_location_choice_${slotId}`);
  if (el) el.style.display = 'block';
}

// 剩余 VIP 课时（总课时 − 已用）；≤0 时不能预约
function vipRemainHours() {
  const t = parseFloat(vipStudent && vipStudent.vip_hours_total) || 0;
  const u = parseFloat(vipStudent && vipStudent.vip_hours_used) || 0;
  return Math.round((t - u) * 100) / 100;
}

async function submitVipBooking() {
  if (!vipSelectedSlotId) { alert('请选择预约时间'); return; }
  const slot = vipSlots.find(s => s.id === vipSelectedSlotId);
  if (!slot) { alert('时间槽不存在，请刷新后重试'); return; }
  if (vipRemainHours() <= 0) { alert('您的VIP课时已用完，暂时不能预约。如需继续上课，请联系顾问老师续课'); return; }
  const _fresh = await vipFreshActive();
  const _err = vipBookCheck(slot.date, slot.time_range, _fresh);
  if (_err) { alert(_err); return; }

  // 若该时间槽是「线上/线下均可」，必须读取学生的选择并转换成确定的地点值
  let finalLocation = slot.location;
  const needsChoice = slot.location === 'both_takadanobaba' || slot.location === 'both_ichigaya';
  if (needsChoice) {
    const choice = document.querySelector(`input[name="vipLocationChoice"]:checked`)?.value;
    if (!choice) { alert('请选择线上还是线下上课'); return; }
    const campus = slot.location === 'both_takadanobaba' ? 'takadanobaba' : 'ichigaya';
    finalLocation = choice === 'online' ? 'online' : `offline_${campus}`;
  }

  // 若学生选择了上传文件，先上传（文件名用专业+时间戳拼接，避免中文文件名导致的存储路径问题）
  let studentFileUrl = null;
  const fileInput = document.getElementById('vipStudentFileUpload');
  const file = fileInput?.files[0];
  if (file) {
    try {
      const ext = file.name.split('.').pop().toLowerCase();
      studentFileUrl = await sbUpload('student-files', sbStudentPath(vipStudent.id, 'booking', file), file);
    } catch (e) {
      alert('文件上传失败：' + e.message + '\n您可以改为粘贴文字内容，或稍后重试');
      return;
    }
  }
  const studentContent = document.getElementById('vipStudentContent')?.value.trim() || null;

  try {
    const booking = {
      id: Date.now().toString(), name: vipStudent.name, major: vipStudent.major,
      type: 'vip', slot_id: vipSelectedSlotId, slot_date: slot.date, slot_time_range: slot.time_range,
      assigned_teacher: slot.teacher_name, location: finalLocation, duration: null, status: 'pending', needs: '',
      student_content: studentContent, student_file_url: studentFileUrl,
      student_id: vipStudent.id   // 按学生 id 关联（bookings 上锁后，学生只能新增/查看自己 id 的预约）
    };
    await sb('/rest/v1/bookings', 'POST', booking);
    vipSelectedSlotId = null;
    await loadVipData();
    renderVipMain();
    alert('预约申请已提交，请等待老师确认');
  } catch (e) { alert('提交失败：' + e.message); }
}

async function confirmVipSession(bookingId, rating) {
  try {
    await vipPatchOwnBooking(bookingId, { student_confirmed: true, student_rating: rating, status: 'completed' });
    const b = vipBookings.find(x => x.id === bookingId);
    if (b) { b.student_confirmed = true; b.student_rating = rating; b.status = 'completed'; }
    renderVipMain();
  } catch (e) { alert('提交失败：' + e.message); }
}

// 在 VIP 学生页由 study.js 作为主体驱动；此处仅在独立使用时自启动
// 学习页面（__VIP_EMBED__）由 study.js 负责登录，不启动 VIP 自己的登录流程
if (!window.__VIP_EMBED__) initVip();


// ════════════════════════════════════════════════════════════════
// 供 study.js 复用：VIP 预约区 + VIP 课程安排区（VIP 学生页两个新 tab）
// ════════════════════════════════════════════════════════════════
let vipStudentPlan = null;

async function loadStudentVipPlan() {
  vipStudentPlan = null;
  if (!vipStudent) return;
  let plans = await sb(`/rest/v1/vip_student_plans?student_id=eq.${vipStudent.id}&status=in.("signed","confirmed")&select=*&order=created_at.desc`).catch(() => []);
  if (!plans.length) plans = await sb(`/rest/v1/vip_student_plans?student_name=eq.${encodeURIComponent(vipStudent.name)}&status=in.("signed","confirmed")&select=*&order=created_at.desc`).catch(() => []);
  vipStudentPlan = plans[0] || null;
}

// ── VIP 时间槽：按月显示（和面谈预约一样：一个月一屏，点日期再展开当天的时间段）──
let vipSlotYM = '', vipOpenDate = null;
function vipAvailSlots() {
  const bookedSlotIds = new Set(vipBookings.filter(b => b.status !== 'cancelled').map(b => b.slot_id));
  const curMonth = new Date().toISOString().slice(0, 7);
  return vipSlots.filter(s => !bookedSlotIds.has(s.id) && (s.date || '').slice(0, 7) >= curMonth);
}
function vipSlotMonths() { return [...new Set(vipAvailSlots().map(s => (s.date || '').slice(0, 7)))].sort(); }
function vipSlotShift(d) {
  const ms = vipSlotMonths(), i = ms.indexOf(vipSlotYM);
  const j = i < 0 ? (d > 0 ? ms.findIndex(m => m > vipSlotYM) : ms.map(m => m < vipSlotYM).lastIndexOf(true)) : i + d;
  if (j < 0 || j >= ms.length) return;
  vipSlotYM = ms[j]; vipOpenDate = null; vipSelectedSlotId = null;
  const el = document.getElementById('vip_slot_area'); if (el) el.innerHTML = vipSlotAreaHtml();
}
function vipToggleDate(date) {
  vipOpenDate = vipOpenDate === date ? null : date; vipSelectedSlotId = null;
  const el = document.getElementById('vip_slot_area'); if (el) el.innerHTML = vipSlotAreaHtml();
}
// 样式与面谈预约（student/student.js 的 renderSlots）一致：只列有时间槽的日期，每个日期一个小方框（slot-grid），点开看当天时段
function vipSlotAreaHtml() {
  const ms = vipSlotMonths();
  const curMonth = new Date().toISOString().slice(0, 7);
  // 默认本月；本月已经没有可约时间槽时，跳到下一个有时间槽的月份
  if (!vipSlotYM || !ms.includes(vipSlotYM)) vipSlotYM = ms.includes(curMonth) ? curMonth : (ms[0] || curMonth);
  const i = ms.indexOf(vipSlotYM), hasPrev = i > 0, hasNext = i >= 0 && i < ms.length - 1;
  const [y, m] = vipSlotYM.split('-').map(Number);
  const canBook = vipCanBookHours();
  const btn = (on, d, t) => `<button onclick="vipSlotShift(${d})" ${on ? '' : 'disabled'} style="background:none;border:1px solid var(--border);border-radius:2px;width:24px;height:24px;cursor:${on ? 'pointer' : 'default'};font-size:12px;color:${on ? 'var(--text-primary)' : 'var(--border)'};display:flex;align-items:center;justify-content:center">${t}</button>`;
  const byDate = {};
  vipAvailSlots().filter(s => (s.date || '').startsWith(vipSlotYM)).forEach(s => { (byDate[s.date] = byDate[s.date] || []).push(s); });
  Object.values(byDate).forEach(l => l.sort((a, b) => String(a.time_range).localeCompare(String(b.time_range))));
  const dates = Object.keys(byDate).sort();
  const boxes = dates.map(date => {
    const d = new Date(date + 'T12:00:00'), dow = DAYS_CN[d.getDay()], isOpen = vipOpenDate === date;
    const dowColor = d.getDay() === 6 ? 'var(--sat)' : d.getDay() === 0 ? 'var(--sun)' : 'var(--text-secondary)';
    const slots = byDate[date];
    const slotItems = slots.map(s => {
      const slotHrs = vipRangeHours(s.time_range), slotOff = slotHrs > canBook ? '课时不够' : (vipOverlapWith(s.date, s.time_range) ? '你已有预约' : '');
      const needsLocationChoice = s.location === 'both_takadanobaba' || s.location === 'both_ichigaya';
      const campusLabel = s.location === 'both_takadanobaba' ? '高田马场' : s.location === 'both_ichigaya' ? '市谷' : '';
      return `<div class="slot-option" style="border:none;border-top:1px solid var(--border-light);border-radius:0;padding:10px 14px;${slotOff ? 'opacity:.45;pointer-events:none' : ''}">
        <input type="radio" name="vipSlotPick" id="vipslot-${s.id}" value="${s.id}" ${slotOff ? 'disabled' : ''} onchange="vipSelectedSlotId='${s.id}';vipRenderLocationChoice('${s.id}')">
        <label for="vipslot-${s.id}" style="display:flex;flex-direction:column;gap:3px">
          <div style="display:flex;align-items:center;gap:6px">
            <span style="font-size:13px;font-weight:600;font-family:'DM Mono',monospace">${s.time_range}</span>
            ${slotOff ? `<span style="font-size:10px;color:var(--danger)">${slotOff}</span>` : ''}
          </div>
          ${s.teacher_name ? `<div style="font-size:10px;color:var(--text-muted)">👤 ${stuName(s.teacher_name, vipPubMap)}</div>` : ''}
          ${needsLocationChoice
            ? `<div style="font-size:10px;color:var(--text-secondary)">📍 线上 / 线下均可・${campusLabel}（需选择）</div>`
            : `<div style="font-size:10px;color:${locationColor(s.location)}">📍 ${locationLong(s.location) || '线上'}</div>`}
          ${s.vip_content && s.vip_content.length ? `<div style="font-size:10px;color:var(--text-secondary)">可指导：${s.vip_content.join('・')}</div>` : ''}
        </label>
      </div>
      ${needsLocationChoice ? `
      <div id="vip_location_choice_${s.id}" style="display:none;padding:4px 14px 8px">
        <div class="radio-group">
          <div class="radio-option"><input type="radio" name="vipLocationChoice" id="vloc_online_${s.id}" value="online" checked><label for="vloc_online_${s.id}">线上</label></div>
          <div class="radio-option"><input type="radio" name="vipLocationChoice" id="vloc_offline_${s.id}" value="offline"><label for="vloc_offline_${s.id}">线下・${campusLabel}</label></div>
        </div>
      </div>` : ''}`;
    }).join('');
    return `<div style="border:1px solid ${isOpen ? 'var(--accent)' : 'var(--border)'};border-radius:4px;overflow:hidden;margin-bottom:6px">
      <div onclick="vipToggleDate('${date}')" style="display:flex;align-items:center;padding:11px 14px;cursor:pointer;background:${isOpen ? 'var(--accent-light)' : 'var(--surface)'}">
        <span style="font-size:15px;font-weight:600;font-family:'DM Mono',monospace;min-width:44px">${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}</span>
        <span style="font-size:12px;font-weight:600;color:${dowColor};margin-left:6px">${dow}</span>
        <span style="margin-left:10px;font-size:11px;color:var(--text-muted)">${slots.length}个时段</span>
        <span style="margin-left:auto;font-size:11px;color:var(--text-muted)">${isOpen ? '▾' : '›'}</span>
      </div>
      ${isOpen ? `<div style="background:var(--bg)">${slotItems}</div>` : ''}
    </div>`;
  });
  return `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
      <div style="font-size:11px;font-weight:600;letter-spacing:.04em">${y}年${m}月</div>
      <div style="display:flex;gap:4px">${btn(hasPrev, -1, '‹')}${btn(hasNext, 1, '›')}</div>
    </div>
    ${boxes.length ? `<div class="slot-grid">${boxes.join('')}</div>` : '<div class="no-slots">本月暂无可预约时间</div>'}`;
}

// ── VIP 预约的课时控制（不再限制「只能有一个进行中预约」，改成按剩余课时算）──
// 课时是老师填上课记录（预约变 completed）时才扣 vip_hours_used；pending / confirmed 的预约还没扣，占用的时长算「已预约未上」
function vipActiveBookings() {
  return (vipBookings || []).filter(b => b.status === 'pending' || b.status === 'confirmed')
    .sort((x, y) => String(x.slot_date).localeCompare(String(y.slot_date)) || String(x.slot_time_range).localeCompare(String(y.slot_time_range)));
}
function vipRangeParts(range) {
  const m = String(range || '').match(/(\d{1,2}):(\d{2})\s*[-–~～]\s*(\d{1,2}):(\d{2})/);
  return m ? [(+m[1]) * 60 + (+m[2]), (+m[3]) * 60 + (+m[4])] : null;
}
function vipRangeHours(range) { const p = vipRangeParts(range); return p && p[1] > p[0] ? (p[1] - p[0]) / 60 : 0; }
function vipBookedHours(list) {
  list = list || vipActiveBookings();
  return Math.round(list.filter(b => !(parseFloat(b.vip_hours_used) > 0) && !b.vip_session_notes)
    .reduce((t, b) => t + vipRangeHours(b.slot_time_range), 0) * 100) / 100;
}
function vipCanBookHours(list) { return Math.round((vipRemainHours() - vipBookedHours(list)) * 100) / 100; }
function vipOverlapWith(date, range, list) {
  const p = vipRangeParts(range); if (!p) return null;
  return (list || vipActiveBookings()).find(b => {
    if (b.slot_date !== date) return false;
    const q = vipRangeParts(b.slot_time_range);
    return q && p[0] < q[1] && q[0] < p[1];
  }) || null;
}
// 提交前的检查：课时够不够、时间是否和自己已有的预约重叠。返回错误文字，通过返回 ''
function vipBookCheck(date, range, list) {
  const hrs = vipRangeHours(range), z = vipCanBookHours(list);
  if (hrs > z) return `课时不够：还可以约 ${z} 小时，这次预约 ${hrs} 小时。请联系顾问老师续课`;
  if (vipOverlapWith(date, range, list)) return '这个时间你已经有预约了';
  return '';
}
// 以数据库里最新的进行中预约为准（页面数据可能过期）；读取失败时用页面上的
async function vipFreshActive() {
  const rows = await sb(`/rest/v1/bookings?student_id=eq.${vipStudent.id}&type=eq.vip&status=in.(pending,confirmed)&teacher_backfill=is.false&select=id,slot_date,slot_time_range,vip_hours_used,vip_session_notes,status`).catch(() => null);
  return Array.isArray(rows) ? rows : vipActiveBookings();
}
let vipActiveMoreOpen = false;
function vipToggleActiveMore() { vipActiveMoreOpen = !vipActiveMoreOpen; renderVipMain(); }

// VIP 预约区（进行中的预约 + 时间槽点选 / 自主填写 + 历史课程）
function renderVipBookingSection() {
  const actives = vipActiveBookings();
  const bookedSlotIds = new Set(vipBookings.filter(b => b.status !== 'cancelled').map(b => b.slot_id));
  const _curMonth = new Date().toISOString().slice(0, 7); // 显示本月及以后的所有未来时间槽（vipSlots 已按 date≥今天拉取），含下个月，避免临近月底看不到下月槽
  const availableSlots = vipSlots.filter(s => !bookedSlotIds.has(s.id) && (s.date || '').slice(0, 7) >= _curMonth);
  const byDate = {};
  availableSlots.forEach(s => { (byDate[s.date] = byDate[s.date] || []).push(s); });
  const dateKeys = Object.keys(byDate).sort();
  // 默认方式：有开放时间槽 → 选时间槽；一个都没有 → 自主填写
  if (!vipBookMode) vipBookMode = dateKeys.length ? 'slot' : 'self';
  const modeBtn = (m, t) => `<button onclick="vipSetBookMode('${m}')" style="flex:1;font-size:12px;padding:8px 6px;border:1px solid ${vipBookMode === m ? 'var(--accent)' : 'var(--border)'};background:${vipBookMode === m ? 'var(--accent)' : 'var(--surface)'};color:${vipBookMode === m ? '#fff' : 'var(--text-secondary)'};border-radius:3px;cursor:pointer;font-family:inherit">${t}</button>`;
  const remain = vipRemainHours(), booked = vipBookedHours(), canBook = vipCanBookHours();
  const waitMe = actives.filter(b => vipBookingState(b).k === 'wait_student');   // 老师为我约的、等我确认（单独放在最上面）
  const rest = actives.filter(b => vipBookingState(b).k !== 'wait_student');
  const shown = vipActiveMoreOpen ? rest : rest.slice(0, 3);
  const activeHtml = vipWaitMeHtml(waitMe) + shown.map(b => renderVipActiveBooking(b)).join('')
    + (rest.length > 3 ? `<div onclick="vipToggleActiveMore()" style="text-align:center;font-size:12px;color:var(--accent);cursor:pointer;padding:6px 0 12px">${vipActiveMoreOpen ? '收起 ▴' : `还有 ${rest.length - 3} 条预约 ▾`}</div>` : '');

  return `
  ${activeHtml}
  <div class="card">
    <div class="card-title">${actives.length ? '继续预约' : '预约VIP课程时间'}</div>
    ${!(vipStudent.vip_teachers || []).length
      ? '<div class="no-slots">尚未分配指导老师，请联系管理员</div>'
      : remain <= 0
      ? '<div class="no-slots">VIP 课时已用完，暂时不能预约<br><span style="font-size:11px">如需继续上课，请联系顾问老师续课</span></div>'
      : canBook <= 0
      ? `<div class="no-slots">已预约的课时已经用满，上完课后可以继续预约<br><span style="font-size:11px">剩余 ${remain} 小时，已预约未上 ${booked} 小时</span></div>`
      : `<div style="font-size:11px;color:var(--text-secondary);margin-bottom:10px">剩余 ${remain} 小时，已预约未上 ${booked} 小时，还可以约 <strong>${canBook}</strong> 小时</div>
      <div style="display:flex;gap:6px;margin-bottom:12px">${modeBtn('slot', '选老师开放的时间')}${modeBtn('self', '已和老师商量好，自己填写')}</div>
      ${vipBookMode === 'self' ? vipSelfFormHtml(!dateKeys.length) : (dateKeys.length ? `
        <div id="vip_slot_area">${vipSlotAreaHtml()}</div>
        <div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border-light)">
          <div class="sub-label" style="margin-bottom:6px">提交内容（可选，老师课前可参考）</div>
          <textarea id="vipStudentContent" rows="4" placeholder="计划书草稿、需要讨论的问题等文字内容…" style="margin-bottom:8px"></textarea>
          <div style="font-size:10px;color:var(--text-muted);margin-bottom:6px">或上传文件（Word / PDF / 图片，最大50MB）</div>
          <input type="file" id="vipStudentFileUpload" accept=".doc,.docx,.pdf,image/*">
        </div>
        <button class="btn btn-primary btn-full" style="margin-top:14px" onclick="submitVipBooking()">提交预约申请 →</button>
      ` : '<div class="no-slots">暂无可预约的时间，请稍后再来查看</div>')}`
    }
  </div>
  ${vipCancelledHtml()}
  <div class="card">
    <div class="card-title">历史课程</div>
    ${renderVipHistory()}
  </div>`;
}

// ── 自主填写预约：和老师口头商量好时间地点后，学生自己填；老师确认 + 教务审核，两边都通过才算成立 ──
let vipBookMode = null;                       // 'slot' | 'self'；null = 按有无开放时间槽自动选
let vipSelf = { teacher: '', loc: '' };
const VIP_SELF_LOCS = [['online', '线上'], ['offline_takadanobaba', '线下 · 高田马场'], ['offline_ichigaya', '线下 · 市谷']];
function vipSetBookMode(m) { vipBookMode = m; vipSelectedSlotId = null; renderVipMain(); }
function vipSelfChipHtml(key, val, label, on) {
  return `<div data-vsk="${key}" data-vsv="${vipStuEsc(val)}" onclick="vipSelfPick('${key}',this.dataset.vsv)" style="padding:6px 12px;border:1px solid ${on ? 'var(--accent)' : 'var(--border)'};background:${on ? 'var(--accent)' : 'var(--surface)'};color:${on ? '#fff' : 'var(--text-primary)'};border-radius:2px;font-size:12px;cursor:pointer">${vipStuEsc(label)}</div>`;
}
function vipSelfPick(key, val) {
  vipSelf[key] = val;
  document.querySelectorAll(`[data-vsk="${key}"]`).forEach(el => {
    const on = el.dataset.vsv === val;
    el.style.background = on ? 'var(--accent)' : 'var(--surface)';
    el.style.color = on ? '#fff' : 'var(--text-primary)';
    el.style.borderColor = on ? 'var(--accent)' : 'var(--border)';
  });
}
function vipSelfFormHtml(noSlots) {
  const ts = vipStudent.vip_teachers || [];
  if (ts.length === 1) vipSelf.teacher = ts[0];
  if (!ts.includes(vipSelf.teacher)) vipSelf.teacher = '';
  const today = new Date().toISOString().slice(0, 10);
  const lab = t => `<div class="sub-label" style="margin:12px 0 6px">${t}</div>`;
  const sel = 'width:100%;box-sizing:border-box;font-size:13px;padding:8px;border:1px solid var(--border);border-radius:3px;font-family:inherit;background:var(--surface)';
  return `
    ${noSlots ? '<div style="font-size:11px;color:var(--text-secondary);background:var(--bg);border:1px solid var(--border-light);border-radius:3px;padding:8px 10px;margin-bottom:4px">老师还没开放时间？如果已经和老师商量好，可以直接填写</div>' : ''}
    ${lab('指导老师')}
    <div style="display:flex;flex-wrap:wrap;gap:6px">${ts.map(t => vipSelfChipHtml('teacher', t, stuName(t, vipPubMap) + ' 老师', vipSelf.teacher === t)).join('')}</div>
    ${lab('日期')}
    <input type="date" id="vipSelfDate" min="${today}" style="${sel}">
    ${lab('时间')}
    <div style="display:grid;grid-template-columns:1fr 16px 1fr;gap:4px;align-items:center">
      ${timeInputHtml('vipSelfStart', '', '如 14:00', { style: sel, role: 'start', mate: 'vipSelfEnd', btn: 'vipSelfBtn' })}<div style="text-align:center;font-size:11px;color:var(--text-muted)">—</div>${timeInputHtml('vipSelfEnd', '', '如 16:00', { style: sel, role: 'end', mate: 'vipSelfStart', btn: 'vipSelfBtn' })}
    </div>
    ${lab('上课方式')}
    <div style="display:flex;flex-wrap:wrap;gap:6px">${VIP_SELF_LOCS.map(([k, l]) => vipSelfChipHtml('loc', k, l, vipSelf.loc === k)).join('')}</div>
    <div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border-light)">
      <div class="sub-label" style="margin-bottom:6px">提交内容（可选，老师课前可参考）</div>
      <textarea id="vipStudentContent" rows="4" placeholder="计划书草稿、需要讨论的问题等文字内容…" style="margin-bottom:8px"></textarea>
      <div style="font-size:10px;color:var(--text-muted);margin-bottom:6px">或上传文件（Word / PDF / 图片，最大50MB）</div>
      <input type="file" id="vipStudentFileUpload" accept=".doc,.docx,.pdf,image/*">
    </div>
    <div style="font-size:11px;color:var(--text-secondary);margin-top:12px">请先和老师商量好再填写。老师确认后这节课就成立；提交后会生成一段文字，请复制发给老师。</div>
    <button id="vipSelfBtn" class="btn btn-primary btn-full" style="margin-top:10px" onclick="submitVipSelfBooking()">提交预约 →</button>`;
}
async function submitVipSelfBooking() {
  const g = id => (document.getElementById(id) || {}).value || '';
  const date = g('vipSelfDate'), st = readTimeInput('vipSelfStart'), en = readTimeInput('vipSelfEnd');
  const today = new Date().toISOString().slice(0, 10);
  if (!vipSelf.teacher) { alert('请选择指导老师'); return; }
  if (!date) { alert('请选择日期'); return; }
  if (date < today) { alert('日期不能早于今天'); return; }
  if (!st || !en) { alert('请填写开始和结束时间（如 14:00）'); return; }
  if (st >= en) { alert('下课时间要晚于上课时间'); return; }
  if (!vipSelf.loc) { alert('请选择上课方式'); return; }
  if (vipRemainHours() <= 0) { alert('您的VIP课时已用完，暂时不能预约。如需继续上课，请联系顾问老师续课'); return; }
  const btn = document.getElementById('vipSelfBtn'); if (btn) btn.disabled = true;
  try {
    // 课时够不够 / 是否和已有预约重叠（以数据库里最新的为准）
    const err = vipBookCheck(date, `${st}\u2013${en}`, await vipFreshActive());
    if (err) { alert(err); if (btn) btn.disabled = false; return; }
    let studentFileUrl = null;
    const file = (document.getElementById('vipStudentFileUpload') || {}).files?.[0];
    if (file) {
      try {
        const ext = file.name.split('.').pop().toLowerCase();
        studentFileUrl = await sbUpload('student-files', sbStudentPath(vipStudent.id, 'booking', file), file);
      } catch (e) { alert('文件上传失败：' + e.message + '\n您可以改为粘贴文字内容，或稍后重试'); if (btn) btn.disabled = false; return; }
    }
    const booking = {
      id: Date.now().toString(), name: vipStudent.name, major: vipStudent.major,
      type: 'vip', slot_id: null, slot_date: date, slot_time_range: `${st}\u2013${en}`,
      assigned_teacher: vipSelf.teacher, location: vipSelf.loc, duration: null, status: 'pending', needs: '',
      student_content: document.getElementById('vipStudentContent')?.value.trim() || null, student_file_url: studentFileUrl,
      student_id: vipStudent.id,
      self_booked: true, initiated_by: 'student',   // 老师确认后就成立，不再需要教务审核
    };
    await sb('/rest/v1/bookings', 'POST', booking);
    vipSelf = { teacher: '', loc: '' }; vipBookMode = null;
    await loadVipData();
    renderVipMain();
    vipShowTeacherRemind(booking.id, '预约已提交，等老师确认');
  } catch (e) {
    if (btn) btn.disabled = false;
    alert(/self_booked|admin_review|teacher_ok/.test(e.message || '') ? '系统还没开通「自主填写预约」，请联系管理员' : '提交失败：' + e.message);
  }
}

// VIP 课程安排区（绑定的规划 + 课时进度）
function tspStudentMD(s){ if(!s) return ''; const p=s.split('-'); return p.length===3?(+p[1])+'/'+(+p[2]):s; }
function renderVipPlanSection() {
  const totalH = vipStudent.vip_hours_total || 0;
  const usedH = vipStudent.vip_hours_used || 0;
  const remainH = Math.round((totalH - usedH) * 100) / 100;
  const weeksLeft = remainH > 0 ? Math.ceil(remainH / 2) : 0;  // 按每周1回、每回2小时估算

  const hoursCard = `
  <div class="card">
    <div class="card-title">VIP课时</div>
    <div style="display:flex;gap:18px;margin-top:6px">
      <div><div class="sub-label">总课时</div><div style="font-size:18px;font-weight:600;font-family:'DM Mono',monospace">${totalH}</div></div>
      <div><div class="sub-label">已用</div><div style="font-size:18px;font-weight:600;font-family:'DM Mono',monospace;color:var(--text-muted)">${usedH}</div></div>
      <div><div class="sub-label">剩余</div><div style="font-size:18px;font-weight:600;font-family:'DM Mono',monospace;color:var(--accent)">${remainH}</div></div>
      <div><div class="sub-label">约可上（周）</div><div style="font-size:18px;font-weight:600;font-family:'DM Mono',monospace;color:var(--text-muted)">${weeksLeft}</div></div>
    </div>
    <div style="font-size:10px;color:var(--text-muted);margin-top:8px">按每周 1 回、每回 2 小时估算剩余周数</div>
  </div>`;

  if (!vipStudentPlan) {
    return hoursCard + '<div class="card"><div class="card-title">VIP课程安排</div><div class="no-slots">尚未绑定 VIP 课程规划，请联系顾问老师</div></div>';
  }

  const items = Array.isArray(vipStudentPlan.items) ? vipStudentPlan.items : [];
  // 已上完的课：按课程名匹配已完成的 VIP 预约，取最近日期
  const doneByName = {};
  (vipBookings || []).forEach(b => {
    if (b.status === 'completed' && b.vip_content) {
      const d = b.slot_date || '';
      if (!doneByName[b.vip_content] || d > doneByName[b.vip_content]) doneByName[b.vip_content] = d;
    }
  });
  const fmtMD = d => { if (!d) return ''; const p = d.split('-'); return p.length === 3 ? `${+p[1]}/${+p[2]}` : d; };
  const catColor = {
    found: { bg: '#f5f0e8', color: '#2a2820' }, base: { bg: '#ddeaf8', color: '#1a3a6a' },
    adv: { bg: '#e8e4f8', color: '#3a2a7a' }, method: { bg: '#ddf0e0', color: '#1a4a28' },
    ext: { bg: '#f0f4e8', color: '#3a4a18' }, past: { bg: '#f8e4dc', color: '#6a2818' },
    eng: { bg: '#ece8e0', color: '#3a3830' }, plan: { bg: '#faecd8', color: '#5a3010' },
    apply: { bg: '#fbeaf0', color: '#6a1a3a' }, inter: { bg: '#e1f0ea', color: '#0a4030' },
    ta: { bg: '#e8eaf8', color: '#1a2a6a' },
  };
  const VIP_PLAN_CAT_ORDER = ['found','base','adv','method','ext','past','eng','plan','apply','inter','ta'];
  const catRank = k => { const i = VIP_PLAN_CAT_ORDER.indexOf(k); return i < 0 ? 99 : i; };
  const catMap = {};
  items.forEach((it, i) => {
    const k = it.category || 'other';
    if (!catMap[k]) catMap[k] = { key: k, label: it.category_label || k, items: [], min: i };
    catMap[k].items.push(it);
  });
  const groups = Object.values(catMap).sort((a, b) => catRank(a.key) - catRank(b.key));
  const groupsHtml = groups.map(g => {
    const col = catColor[g.key] || { bg: '#eee', color: '#333' };
    const rows = g.items.map(it => { const done = doneByName[it.name]; const planned = it.planned_date && !done ? tspStudentMD(it.planned_date) : ''; return `<div style="display:grid;grid-template-columns:1fr auto;gap:8px;padding:7px 10px;border-top:1px solid var(--border-light);font-size:12px;${done ? 'background:#f2f8f3' : ''}"><div><div style="font-weight:500">${done ? '<span style="color:#1a7a3a">✓ </span>' : ''}${it.name || ''}${done ? ` <span style="font-size:10px;color:#1a7a3a">已上 · ${fmtMD(done)}</span>` : (planned ? ` <span style="font-size:10px;color:#5a7a9a">预计 · ${planned}</span>` : '')}</div>${it.content ? `<div style="font-size:11px;color:var(--text-muted);margin-top:1px">${it.content}</div>` : ''}</div><div style="color:var(--text-muted);white-space:nowrap">${it.hours != null ? it.hours + 'H' : ''}</div></div>`; }).join('');
    return `<div style="margin-bottom:12px"><div style="margin-bottom:4px"><span style="border-radius:3px;padding:2px 10px;font-size:11px;font-weight:500;background:${col.bg};color:${col.color}">${g.label}</span></div><div style="border:1px solid var(--border);border-radius:4px;overflow:hidden">${rows}</div></div>`;
  }).join('');

  const subj = (vipStudentPlan.subject_hours && vipStudentPlan.subject_hours > 0)
    ? `<div style="font-size:12px;color:#5a3010;background:#faf0dc;border:1px solid #e8d9b8;border-radius:4px;padding:8px 12px;margin-bottom:12px">📚 专业知识总课时：${vipStudentPlan.subject_hours} 课时（由老师按此安排具体专业课）</div>` : '';

  return hoursCard + `
  <div class="card">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
      <div class="card-title" style="margin:0">VIP课程安排</div>
      <span style="font-size:11px;color:var(--text-muted)">${vipStudentPlan.total_sessions || 0} 回 · ${vipStudentPlan.total_hours || 0} 课时</span>
    </div>
    ${subj}
    ${groupsHtml || '<div class="no-slots">此方案暂无课程</div>'}
  </div>`;
}
