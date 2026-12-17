// ══════════════════════════════════
// shared/progress-card.js — 考学进度卡片（管理端 admin/students.js、老师端 teacher/teacher-students.js 共用）
// 从上到下：标题行 → 节点进度 → 当前进度明细 → 志望校 → 计划书/志望理由书 → 出愿材料 → 保录学校 → 老师评估记录 → 进度时间线
// 每块同一框体、同一标题样式、同一内边距；两端只在 opts 里给不同的操作函数名（管理端多出编辑按钮）。
// 全局名字一律以 pgc / PGC_ 开头。
// 依赖：shared/constants.js（PROGRESS_*、getLatestProgress、schoolStatusLabel…）、riyu.js、materials.js、schoolplan.js
// ══════════════════════════════════

function pgcEsc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
// 放进 onclick='...' 里的字符串参数：去掉引号和反斜杠
function pgcJs(v) { return pgcEsc(String(v == null ? '' : v).replace(/['"\\\n]/g, '')); }

function pgcParseYear(str) {
  if (!str) return null;
  const m = String(str).match(/(20\d{2}|\d{2})\s*年?/);
  if (!m) return null;
  let y = parseInt(m[1]); if (y < 100) y += 2000;
  return (y < 2020 || y > 2100) ? null : y;
}

// 节点计算：各项目的「现状」和「距最晚节点还剩几个月」。返回 { route, items:[{label,cur,txt,color}] }
// ctx.riyuSubsMap：学部志望理由书的提交记录
// 管理员手动设的考试路线：students.exam_plan = '2027-summer' | '2027-winter'（年份是出愿那一年）
function pgcExamPlan(s) {
  const m = /^(\d{4})-(summer|winter)$/.exec((s && s.exam_plan) || '');
  return m ? { y: +m[1], season: m[2] } : null;
}
function pgcNodes(s, latest, plans, draft, ctx) {
  const now = new Date();
  const nowIdx = now.getFullYear() * 12 + now.getMonth();
  const enrollY = pgcParseYear(s.target_enrollment);
  const manualRoute = s.prep_model === 'winter' ? 'winter' : s.prep_model === 'next_summer' ? 'next_summer' : (s.prep_model === 'summer' ? 'summer' : null);
  let route, examIdx;
  const ep = pgcExamPlan(s);
  if (ep) { route = ep.season; examIdx = ep.season === 'summer' ? ep.y * 12 + 7 : (ep.y + 1) * 12; }
  else if (enrollY) {
    const baseY = enrollY - 1;
    const summerIdx = baseY * 12 + 7, winterIdx = (baseY + 1) * 12, nextSummerIdx = (baseY + 1) * 12 + 7;
    if (manualRoute) { route = manualRoute; examIdx = route === 'winter' ? winterIdx : route === 'next_summer' ? nextSummerIdx : summerIdx; }
    else {
      if (winterIdx < nowIdx) { route = 'summer'; examIdx = nextSummerIdx; }
      else if (now.getMonth() + 1 < 8 && summerIdx >= nowIdx) { route = 'summer'; examIdx = summerIdx; }
      else { route = 'winter'; examIdx = winterIdx; }
    }
  } else {
    route = manualRoute || 'summer';
    examIdx = now.getFullYear() * 12 + ((route === 'winter' ? 1 : 8) - 1);
    while (examIdx < nowIdx) examIdx += 12;
    if (route === 'next_summer') examIdx += 12;
  }
  s._computedRoute = route; s._examIdx = examIdx;
  // 各项目最晚节点偏移（次年路线：语言按冬季要求、草稿提前到12月）
  const DL = route === 'next_summer'
    ? { japanese: -7, english: -7, plan: -8, school: -3, materials: -3, apply: -1, kakomon: 0, exam: 0 }
    : { japanese: -1, english: -1, plan: -3, school: -2, materials: -3, apply: -1, kakomon: 0, exam: 0 };
  const ymStr = i => `${Math.floor(i / 12)}年${i % 12 + 1}月`;
  let refs = 0;
  try { refs = draft && draft.prior_research_list ? JSON.parse(draft.prior_research_list).length : 0; } catch (e) {}
  const draftUploaded = !!(draft && draft.draft_file_url);
  let draftFilled = false;
  try {
    const df1 = draft && draft.draft_fields ? JSON.parse(draft.draft_fields) : {};
    draftFilled = Object.values(df1).some(v => Array.isArray(v) ? v.length : String(v || '').trim());
  } catch (e) {}
  if (!draftFilled && draft) draftFilled = ['research_question', 'methodology', 'draft_notes'].some(f => String(draft[f] || '').trim());
  const dn = (k, v) => typeof PROGRESS_DONE !== 'undefined' && (PROGRESS_DONE[k] || []).includes(v);
  const jp = latest.japanese || '', en = latest.english || '', plan = latest.plan || '', apply = latest.apply || '', exam = latest.exam || '';
  const profOkN = plans.filter(p => ['prof_ok', 'applied', 'passed'].includes(p.status)).length;
  const contactedN = plans.filter(p => p.status === 'contacted').length;
  const appliedN = plans.filter(p => ['applied', 'passed'].includes(p.status)).length;
  const passedN = plans.filter(p => p.status === 'passed').length;
  const kakomonN = plans.filter(p => p.kakomon_started).length;
  const interviewN = plans.filter(p => p.interview_draft_done).length;
  const dlSuffix = route === 'next_summer' ? '（次年路线）' : '';
  const gakubu = (typeof isGakubuStudent === 'function') && isGakubuStudent(s);   // 学部：计划书节点 = 志望理由书
  const riyuC = (typeof riyuCounts === 'function') ? riyuCounts(plans, ((ctx && ctx.riyuSubsMap) || {})[s.id], 'gakubu_riyu') : { total: plans.length, submitted: 0, reviewed: 0 };
  const planItem = gakubu
    ? { label: '志望理由书', cur: riyuCountText(riyuC), done: riyuC.total > 0 && riyuC.reviewed >= riyuC.total, dl: DL.plan, dlName: '完成最晚' + dlSuffix }
    : { label: '研究计划书', cur: [plan || (draftUploaded ? '已完成' : draftFilled ? '撰写中' : refs ? '在收集材料' : '未填写'), refs ? `文献 ${refs} 条` : '', draftUploaded ? '📎 完成稿已上传' : ''].filter(Boolean).join(' · '), done: plan === '已完成' || draftUploaded, dl: DL.plan, dlName: '草稿完成最晚' + dlSuffix };
  // 材料准备（证明类条目）+ 出愿行后面的文书进度
  let matCur = '材料清单未录入', matDone = false, docCur = '';
  if (typeof matItemsFor === 'function' && typeof matTrackOf === 'function') {
    const track = matTrackOf(s);
    const mItems = matItemsFor(((ctx && ctx.matItems) || []).filter(it => it.track === track), s);
    const mRows = ((ctx && ctx.matsMap) || {})[s.id] || [];
    const proofs = mItems.filter(it => !matIsDoc(it));
    if (proofs.length) {
      const st = it => ((mRows.find(r => r.item_id === it.id) || {}).status) || 'todo';
      const readyN = proofs.filter(it => st(it) === 'ready').length, applyingN = proofs.filter(it => st(it) === 'applying').length;
      matCur = `已准备 ${readyN}/${proofs.length} 项` + (applyingN ? ` · 申请中 ${applyingN} 项` : '');
      matDone = readyN === proofs.length;
    }
    if (typeof matCounts === 'function') {
      const mc = matCounts(plans, ((ctx && ctx.riyuSubsMap) || {})[s.id], track);
      const parts = [];
      if (!gakubu && mc.total > 0) parts.push(`志望理由书 已提交 ${mc.submitted}/${mc.total} 校`);
      const pm = mc.byKind && mc.byKind.grad_prof_mail;
      if (pm && pm.total > 0) parts.push(`联系教授邮件 已提交 ${pm.submitted}/${pm.total} 校`);
      docCur = parts.length ? ' · ' + parts.join(' · ') : '';
    }
  }
  const defs = [
    { label: '日语', cur: [jp || '未填写', s.japanese_score || ''].filter(Boolean).join(' · '), done: dn('japanese', jp), dl: DL.japanese, dlName: '成绩确定最晚' + dlSuffix },
    { label: '英语', cur: [en || '未填写', s.english_score || ''].filter(Boolean).join(' · '), done: dn('english', en), dl: DL.english, dlName: '成绩确定最晚' + dlSuffix },
    planItem,
    { label: '择校・联系教授', cur: (plans.length ? `已选 ${plans.length}/6 校` : '未选校') + (contactedN ? ` · 已发邮件 ${contactedN} 校` : '') + (profOkN ? ` · 教授OK ${profOkN} 校` : '') + (apply ? ' · ' + apply : ''), done: profOkN > 0, dl: DL.school, dlName: '锁定教授最晚' },
    { label: '材料准备', cur: matCur, done: matDone, dl: DL.materials, dlName: '证明备齐最晚' },
    { label: '出愿', cur: (appliedN ? `已出愿 ${appliedN} 校` : (apply || '未开始')) + docCur, done: appliedN > 0 || ['已出愿', '已合格'].includes(apply), dl: DL.apply, dlName: '出愿' },
    { label: '过去问・面试稿', cur: [(kakomonN ? `过去问已开始 ${kakomonN} 校` : ''), (interviewN ? `面试稿完成 ${interviewN} 校` : ''), (typeof ivmCardText === 'function' ? ivmCardText(s.id) : ''), exam || ''].filter(Boolean).join(' · ') || '未开始', done: dn('exam', exam), dl: DL.kakomon, dlName: '完成最晚' },
    { label: '大学院考试', cur: passedN ? `合格 ${passedN} 校` : apply === '已合格' ? '已合格' : appliedN ? `已出愿 ${appliedN} 校・待考试` : '—', done: passedN > 0 || apply === '已合格', dl: DL.exam, dlName: '考试' },
  ];
  const items = defs.map(it => {
    const dlIdx = examIdx + it.dl, left = dlIdx - nowIdx;
    let txt, color;
    if (it.done) { txt = it.label === '大学院考试' ? '已合格' : '✓ 已完成'; color = 'var(--ok,#2a9e6a)'; }
    else if (left > 1) { txt = `距${it.dlName}（${ymStr(dlIdx)}）还剩 ${left} 个月`; color = 'var(--text-2,#666)'; }
    else if (left === 1) { txt = `⚠ 距${it.dlName}仅剩 1 个月`; color = 'var(--warn,#b8860b)'; }
    else if (left === 0) { txt = `⚠ ${it.dlName}就在本月`; color = 'var(--danger,#b03a2e)'; }
    else { txt = `✗ 已超${it.dlName} ${-left} 个月`; color = 'var(--danger,#b03a2e)'; }
    return { label: it.label, cur: it.cur, txt, color };
  });
  return { route, items };
}

// 展开/收起整张卡片
function pgcToggle(id) {
  const el = document.getElementById('pgc_' + id);
  if (!el) return;
  const open = el.style.display === 'none';
  el.style.display = open ? 'block' : 'none';
  const hdr = el.previousElementSibling, arr = hdr && hdr.querySelector('.pgc-arr');
  if (arr) arr.textContent = open ? '▾' : '▸';
}
function pgcFold(btn, id) {
  const el = document.getElementById(id); if (!el) return;
  const open = el.style.display === 'none';
  el.style.display = open ? 'block' : 'none';
  const arr = btn.querySelector('.arr'); if (arr) arr.textContent = open ? '▾' : '▸';
}

function pgcEnsureCss() {
  if (document.getElementById('pgc_css')) return;
  const st = document.createElement('style'); st.id = 'pgc_css';
  st.textContent = `
.pgc-card{background:var(--surface);border:1px solid var(--border);border-radius:6px;overflow:hidden;box-shadow:0 1px 2px rgba(0,0,0,.03)}
.pgc-card.focus{border-color:var(--accent)}
.pgc-card.pgc-mark{background:#fbf6e6;border-color:var(--accent)}
.pgc-sec{scroll-margin-top:8px}
.pgc-sec.pgc-flash{background:#fbf3d9;transition:background .4s}
.pgc-head{display:flex;align-items:center;gap:10px;padding:10px 14px;cursor:pointer}
.pgc-head .who{flex:1;min-width:0;font-size:11px;color:var(--text-3)}
.pgc-head .who b{font-size:13px;color:var(--text)}
.pgc-head .who span{margin-left:8px}
.pgc-chips{display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;max-width:56%}
.pgc-chip{font-size:10px;padding:2px 9px;border-radius:10px;white-space:nowrap}
.pgc-body{border-top:1px solid var(--border-light);background:var(--bg)}
.pgc-stack{padding:14px;display:flex;flex-direction:column;gap:12px}
.pgc-sec{background:var(--surface);border:1px solid var(--border-light);border-radius:6px;padding:12px 14px;min-width:0}
.pgc-title{display:flex;align-items:center;gap:8px;min-height:24px;margin-bottom:10px;font-size:11px;font-weight:600;color:var(--text-2);letter-spacing:.02em}
.pgc-title .sub{font-weight:400;color:var(--text-3)}
.pgc-title .act{margin-left:auto;display:flex;gap:6px;align-items:center}
.pgc-fold{cursor:pointer;user-select:none}
.pgc-fold .arr{margin-left:4px;color:var(--text-3)}
.pgc-btn{font-size:10px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:4px;padding:4px 12px;cursor:pointer;font-family:inherit;white-space:nowrap}
.pgc-btn.ghost{background:none;color:var(--text-2);border:1px solid var(--border)}
.pgc-node{display:grid;grid-template-columns:112px minmax(0,1fr) 250px;gap:10px;align-items:baseline;padding:5px 0;border-bottom:1px solid var(--border-light);font-size:11px;line-height:1.6}
.pgc-node:last-child{border-bottom:none}
.pgc-node .nm{font-weight:600;white-space:nowrap}
.pgc-node .cur{color:var(--text-2);word-break:break-all}
.pgc-node .left{text-align:left}
.pgc-tbl-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
.pgc-tbl{width:100%;border-collapse:collapse;font-size:11px;table-layout:fixed}
.pgc-tbl th{padding:6px 8px;text-align:left;font-weight:600;color:var(--text-3);border-bottom:1px solid var(--border);background:var(--bg);white-space:nowrap}
.pgc-tbl td{padding:6px 8px;border-bottom:1px solid var(--border-light);vertical-align:middle;word-break:break-word;overflow-wrap:anywhere}
.pgc-tbl.fixh td{height:40px}
.pgc-clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.45}
.pgc-tl{display:grid;grid-template-columns:96px minmax(0,1fr) auto;gap:10px;padding:8px 0;border-bottom:1px solid var(--border-light);font-size:11px}
.pgc-tl:last-child{border-bottom:none}
.pgc-tl .d{font-size:10px;color:var(--text-3)}
.pgc-rm-mask{position:fixed;inset:0;z-index:100000;background:rgba(26,24,20,.45);display:flex;align-items:flex-start;justify-content:center;padding:3vh 10px;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
.pgc-rm-box{background:#faf7f2;border:1px solid #e8e0d4;border-radius:6px;width:min(1180px,100%);box-shadow:0 8px 30px rgba(0,0,0,.2);
  --bg:#faf7f2;--surface:#ffffff;--border:#e8e0d4;--border-light:#f0ebe2;--text-primary:#3a2e24;--text-secondary:#6b5c4e;--text-muted:#a8998a;--accent:#555555;--accent-light:#f2ede8;--success:#2a9e6a;--warning:#b87820;--danger:#b03030;color:#3a2e24;font-size:13px;line-height:1.5}
.pgc-rm-head{display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid #e8e0d4;font-size:12px;font-weight:600}
.pgc-rm-head .x{margin-left:auto;font-size:20px;line-height:1;cursor:pointer;color:#6b5c4e;padding:0 6px}
.pgc-rm-body{padding:12px 14px}
@media (max-width:640px){
  .pgc-head{flex-wrap:wrap}.pgc-chips{max-width:100%;justify-content:flex-start}
  .pgc-node{grid-template-columns:96px minmax(0,1fr)}.pgc-node .left{grid-column:1 / -1}
  .pgc-stack{padding:10px}
}
`;
  document.head.appendChild(st);
}

const PGC_SRC_LABEL = { student: '学生填写', teacher: '老师面谈', admin: 'admin录入', booking: '面谈记录' };

// 一张学生考学进度卡片
// ctx：{ timelineMap, plansMap, draftsMap, riyuSubsMap, matItems, matsMap, bkMap }
// o：{ mode:'admin'|'teacher', open:是否默认展开,
//      h:{ planSet, planFlag, schoolAdd, schoolEdit, schoolDel, roleSet }  志望校操作的全局函数名（roleSet：切换目标校/备选）
//      notesFn:'tpNotesToggle'|'spNotesToggle'（笔记容器 id 固定为 pgcnotes_<学生id>）
//      riyuChanged:(sub)=>void  志望理由书批复版上传后的回调
//      progressAdd:s=>js  timelineEdit:(entry,s)=>js  guaranteedEdit:true（保录学校可编辑）
//      passEntry:(p,s)=>html  合格志望校的额外按钮 }
// 这个学生的计划书草稿：看不了文书内容时数据库不会返回草稿行，用「已提交」状态凑一个只含完成稿标记的占位（不含任何内容）
function pgcDraftFor(s, ctx) {
  const hidden = typeof docCanView === 'function' && !docCanView(s.id);
  const st = hidden && typeof docStatusOf === 'function' ? docStatusOf(s.id) : null;
  return hidden ? (st && st.plan_version_no ? { draft_file_url: '#', updated_at: st.plan_submitted_at } : undefined) : ((ctx && ctx.draftsMap) || {})[s.id];
}

// ── 学生端进度表弹窗（只读：与学生端「备考规划」同一套 shared/study-roadmap.js，不写库）──
const PGC_RM = {};      // 学生id → { s, ctx, byName }，由 pgcCardHtml 登记
let pgcRmToken = 0;
function pgcRoadmapClose() { const m = document.getElementById('pgc_rm_mask'); if (m) m.remove(); pgcRmToken++; document.removeEventListener('keydown', pgcRoadmapKey); }
function pgcRoadmapKey(e) { if (e.key === 'Escape') pgcRoadmapClose(); }
// 面谈预约：与学生端同口径（已确认/已完成）；管理端另按姓名合并没绑定 id 的旧记录，老师端只按 id
async function pgcRoadmapBookings(s, byName) {
  const q = f => sb(`/rest/v1/bookings?${f}&status=in.("confirmed","completed")&select=*&order=slot_date.desc`, 'GET', null, { cache: 'no-store' }).catch(() => []);
  const [a, b] = await Promise.all([q('student_id=eq.' + encodeURIComponent(s.id)), byName && s.name ? q('student_id=is.null&name=eq.' + encodeURIComponent(s.name)) : Promise.resolve([])]);
  const seen = {}, out = [];
  (a || []).concat(b || []).forEach(x => { if (x && !seen[x.id]) { seen[x.id] = 1; out.push(x); } });
  return out.sort((x, y) => String(y.slot_date || '').localeCompare(String(x.slot_date || '')));
}
// 面试稿题数：与学生端 ivsReminderLoad 同口径（默认志望校的题库 + 必答完成度）；看不了文书内容时不算
async function pgcRoadmapInterviewText(s, plans, hidden) {
  if (hidden || typeof ivbForStudent !== 'function' || typeof ivbProgress !== 'function') return '';
  try {
    const bank = await ivbForStudent(s, ivbDefaultPlan(plans), '');
    if (!bank) return '';
    const [subs, extras] = await Promise.all([
      sb(`/rest/v1/riyu_submissions?student_id=eq.${encodeURIComponent(s.id)}&kind=eq.${RIYU_INTERVIEW_KIND}&select=*`, 'GET', null, { cache: 'no-store' }).catch(() => []),
      ivbExtrasLoad(s.id),
    ]);
    const pr = ivbProgress(bank, subs || [], ivbDefaultSchool(plans), null, extras);
    return pr.total ? `面试稿 ${pr.done}/${pr.total} 题` : '';
  } catch (e) { return ''; }
}
async function pgcRoadmapOpen(sid) {
  const reg = PGC_RM[sid]; if (!reg) return;
  pgcEnsureCss();
  pgcRoadmapClose();
  const my = ++pgcRmToken;
  const { s, ctx, byName } = reg;
  const m = document.createElement('div');
  m.id = 'pgc_rm_mask'; m.className = 'pgc-rm-mask';
  m.onclick = e => { if (e.target === m) pgcRoadmapClose(); };
  m.innerHTML = `<div class="pgc-rm-box"><div class="pgc-rm-head"><span>学生端进度表 · ${pgcEsc(s.name)}</span><span style="font-weight:400;color:#a8998a">只读</span><span class="x" onclick="pgcRoadmapClose()" title="关闭">×</span></div><div class="pgc-rm-body" id="pgc_rm_body"><div style="padding:30px;text-align:center;color:#a8998a">加载中…</div></div></div>`;
  document.body.appendChild(m);
  document.addEventListener('keydown', pgcRoadmapKey);
  const plans = (ctx.plansMap || {})[s.id] || [];
  const hidden = typeof docCanView === 'function' && !docCanView(s.id);
  const [bookings, interviewText] = await Promise.all([pgcRoadmapBookings(s, byName), pgcRoadmapInterviewText(s, plans, hidden)]);
  if (my !== pgcRmToken) return;   // 加载期间已关闭
  const track = typeof matTrackOf === 'function' ? matTrackOf(s) : '';
  const data = {
    timeline: (ctx.timelineMap || {})[s.id] || [],
    schoolPlans: plans,
    planDraft: pgcDraftFor(s, ctx) || null,
    bookings,
    matItems: typeof matItemsFor === 'function' ? matItemsFor((ctx.matItems || []).filter(it => it.track === track), s) : [],
    matRows: (ctx.matsMap || {})[s.id] || [],
    interviewText,
  };
  const body = document.getElementById('pgc_rm_body'); if (!body) return;
  try { body.innerHTML = renderStudyRoadmap(s, data, { readOnly: true }); }
  catch (e) { body.innerHTML = `<div style="padding:20px;color:#b03030">生成失败：${pgcEsc(e.message || e)}</div>`; }
}

function pgcCardHtml(s, ctx, o) {
  pgcEnsureCss();
  PGC_RM[s.id] = { s, ctx, byName: o.mode === 'admin' };
  const timeline = (ctx.timelineMap || {})[s.id] || [];
  const latest = getLatestProgress(timeline);
  const plans = (ctx.plansMap || {})[s.id] || [];
  const docHidden = typeof docCanView === 'function' && !docCanView(s.id);   // 看不了文书内容：只显示状态（seed/student_docs_scope.sql）
  const _dst = docHidden && typeof docStatusOf === 'function' ? docStatusOf(s.id) : null;
  // 看不了内容时数据库不会返回草稿行：用状态函数拿到的「已提交」凑一个只含完成稿标记的占位，让节点进度照常判断（不含任何内容）
  const draft = pgcDraftFor(s, ctx);
  const subs = ((ctx.riyuSubsMap = ctx.riyuSubsMap || {})[s.id] = (ctx.riyuSubsMap[s.id] || []));
  const gakubu = (typeof isGakubuStudent === 'function') && isGakubuStudent(s);
  const nodes = pgcNodes(s, latest, plans, draft, ctx);
  const h = o.h || {};
  const sname = pgcJs(s.name);

  // ── 1. 标题行 ──
  const ep = pgcExamPlan(s);
  const routeShort = ep ? `${ep.y}年${ep.season === 'winter' ? '冬季' : '夏季'}路线` : ((nodes.route === 'winter' ? '冬季路线' : nodes.route === 'next_summer' ? '次年夏季路线' : '夏季路线') + (!s.prep_model ? '（自动）' : ''));
  const anyPassed = plans.some(p => p.status === 'passed');
  const anyApplied = plans.some(p => ['applied', 'passed'].includes(p.status));
  const applyDisplay = anyPassed ? '已合格' : (latest.apply || (anyApplied ? '已出愿' : ''));
  const chip = (icon, text, done) => `<span class="pgc-chip" style="background:${done ? 'var(--ok-bg,#e8f4ea)' : 'var(--bg,#f7f5f0)'};color:${done ? 'var(--ok,#2a5a30)' : 'var(--text-2,#5a5650)'};border:1px solid ${done ? 'var(--ok,#b8d8bc)' : 'var(--border-light,#ede9e2)'}">${icon} ${pgcEsc(text)}</span>`;
  const chips = Object.keys(PROGRESS_LABELS).map(k => {
    let val, done;
    if (k === 'apply') { val = applyDisplay; done = anyPassed || latest.apply === '已合格'; }
    else if (k === 'japanese') { val = latest[k] || (s.japanese_score ? '有成绩' : ''); done = isProgressDone(k, latest[k]); }
    else if (k === 'english') { val = latest[k] || (s.english_score ? '有成绩' : ''); done = isProgressDone(k, latest[k]); }
    else { val = latest[k]; done = isProgressDone(k, latest[k]); }
    if (!val) return '';
    const hint = k === 'japanese' && s.japanese_score ? ' · ' + s.japanese_score : k === 'english' && s.english_score ? ' · ' + s.english_score : '';
    return chip(PROGRESS_ICONS[k], val + hint, done);
  }).join('');
  const head = `<div class="pgc-head" onclick="pgcToggle('${pgcJs(s.id)}')">
    <div class="who"><b>${pgcEsc(s.name)}</b><span>${pgcEsc((typeof MAJORS !== 'undefined' && MAJORS[s.major]) || s.major || '')}</span>${s.target_enrollment ? `<span>入学目标 ${pgcEsc(s.target_enrollment)}</span>` : ''}<span>${routeShort}</span>${s.source ? `<span style="border:1px solid var(--border-light);border-radius:3px;padding:0 6px;font-size:10px">${pgcEsc(s.source)}</span>` : ''}</div>
    <div class="pgc-chips">${chips || '<span style="font-size:10px;color:var(--text-3)">暂无进度</span>'}</div>
    ${o.solo ? `<span onclick="event.stopPropagation();${o.solo(s)}" style="font-size:10px;color:var(--accent);border:1px solid var(--accent);border-radius:3px;padding:1px 8px;cursor:pointer;flex-shrink:0;white-space:nowrap">只看此人</span>` : ''}
    <span class="pgc-arr" style="font-size:11px;color:var(--text-3);flex-shrink:0">${o.open ? '▾' : '▸'}</span>
  </div>`;

  // ── 2. 节点进度（项目名｜现状｜距最晚节点，三列对齐）──
  const secNodes = `<div class="pgc-sec"><div class="pgc-title">节点进度 <span class="sub">· ${routeShort}${ep ? (ep.season === 'winter' ? `・12月出愿・${ep.y + 1}年1月考试` : '・7月出愿8月考试') : nodes.route === 'winter' ? '・12月出愿1月考试' : nodes.route === 'next_summer' ? '・语言按冬季要求・次年7月出愿8月考试' : '・7月出愿8月考试'}<button onclick="event.stopPropagation();pgcRoadmapOpen('${pgcJs(s.id)}')" style="font-size:10px;padding:0 6px;margin-left:4px;border:1px solid var(--border-light);background:none;color:var(--text-2);border-radius:3px;cursor:pointer">📅 学生端进度表</button>${o.canEditRoute ? ` <button onclick="event.stopPropagation();pgExamOpen('${pgcJs(s.id)}')" style="font-size:10px;padding:0 6px;margin-left:4px;border:1px solid var(--border-light);background:none;color:var(--text-2);border-radius:3px;cursor:pointer">✎ 修改</button>` : ''}</span></div>
    ${o.canEditRoute ? `<div id="pgcroute_${pgcEsc(s.id)}" style="display:none"></div>` : ''}
    ${nodes.items.map(it => `<div class="pgc-node"><span class="nm">${pgcEsc(it.label)}</span><span class="cur">${pgcEsc(it.cur)}</span><span class="left" style="color:${it.color}">${pgcEsc(it.txt)}</span></div>`).join('')}</div>`;

  // ── 3. 当前进度明细（项目 | 现状 | 数据来源 | 更新时间 | 详情）──
  const sortedTl = [...timeline].sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
  const lastOf = k => { for (let i = sortedTl.length - 1; i >= 0; i--) if (sortedTl[i][k]) return sortedTl[i]; return null; };
  let refsN = 0, draftN = 0;
  try {
    refsN = draft && draft.prior_research_list ? JSON.parse(draft.prior_research_list).length : 0;
    const df0 = draft && draft.draft_fields ? JSON.parse(draft.draft_fields) : {};
    draftN = Object.entries(df0).filter(([k, v]) => k !== 'riyu' && (Array.isArray(v) ? v.length : String(v || '').trim())).length;
  } catch (e) {}
  const riyuC = riyuCounts(plans, subs, 'gakubu_riyu');
  const legacy = draft && ['research_question', 'methodology', 'draft_notes'].some(f => String(draft[f] || '').trim());
  // 时间线没有记录时，从志望校推进/计划书数据自动推导
  const derived = {};
  if (plans.some(p => p.status === 'passed')) derived.apply = '已合格';
  else if (plans.some(p => p.status === 'applied')) derived.apply = '已出愿';
  else if (plans.some(p => ['prof_ok', 'contacted'].includes(p.status))) derived.apply = '联系教授中';
  else if (plans.length) derived.apply = '择校确认中';
  if (plans.some(p => p.interview_draft_done)) derived.exam = '在准备面试稿';
  else if (plans.some(p => p.kakomon_started)) derived.exam = '在写过去问';
  if (docHidden && gakubu) { const g = (_dst && _dst.riyu && _dst.riyu.gakubu_riyu) || null; if (g && g.submitted > 0) derived.plan = plans.length && g.reviewed >= plans.length ? '已完成' : '撰写中'; }
  else if (gakubu) { if (riyuC.submitted > 0) derived.plan = riyuC.total && riyuC.reviewed >= riyuC.total ? '已完成' : '撰写中'; }
  else if (draft && draft.draft_file_url) derived.plan = '已完成';
  else if (draftN > 0 || legacy) derived.plan = '撰写中';
  else if (refsN > 0) derived.plan = '在收集材料';
  const detailOf = k => {
    if (k === 'plan') {
      if (docHidden) return docStatusText(s.id);
      const p = [];
      if (gakubu) { if (plans.length) p.push(riyuCountText(riyuC)); }
      else { if (refsN) p.push(`先行研究 ${refsN} 条`); if (draftN) p.push(`草稿已填 ${draftN} 项`); if (draft && draft.draft_file_url) p.push('完成稿已上传'); }
      return p.join(' · ');
    }
    if (k === 'apply') return plans.map(p => `${p.school_name || ''}${p.professor ? '・' + p.professor : ''}：${schoolStatusLabel(p.status).t}`).join('；');
    if (k === 'exam') return plans.filter(p => ['prof_ok', 'applied', 'passed'].includes(p.status)).map(p => `${p.school_name || ''}：过去问${p.kakomon_started ? '✓' : '—'} 面试稿${p.interview_draft_done ? '✓' : '—'}`).join('；');
    return '';
  };
  const detailRows = Object.keys(PROGRESS_LABELS).map(k => {
    const label = (gakubu && k === 'plan') ? '志望理由书' : PROGRESS_LABELS[k];
    const score = k === 'japanese' ? s.japanese_score : k === 'english' ? s.english_score : '';
    const le = lastOf(k);
    const src = latest[k] ? (PGC_SRC_LABEL[le && le.source] || (le && le.source) || '记录') : derived[k] ? '按填写推导' : '';
    const when = le ? (le.recorded_at || (le.created_at || '').slice(0, 10)) : '';
    const badge = latest[k] ? renderProgressBadge(k, latest[k]) : derived[k] ? renderProgressBadge(k, derived[k]) : '<span style="font-size:10px;color:var(--text-3)">未填写</span>';
    const det = [score, detailOf(k)].filter(Boolean).join(' · ');
    return `<tr><td style="font-weight:600;color:var(--text-2)">${PROGRESS_ICONS[k]} ${label}</td><td>${badge}</td><td style="font-size:10px;color:var(--text-3)">${src || '—'}</td><td style="font-size:10px;color:var(--text-3)">${pgcEsc(when) || '—'}</td><td><div class="pgc-clamp" title="${pgcEsc(det)}" style="color:var(--text-2)">${pgcEsc(det) || '—'}</div></td></tr>`;
  }).join('');
  const secDetail = `<div class="pgc-sec"><div class="pgc-title">当前进度明细${o.progressAdd ? `<span class="act"><button class="pgc-btn" onclick="event.stopPropagation();${o.progressAdd(s)}">＋ 更新进度</button></span>` : ''}</div>
    <div class="pgc-tbl-wrap"><table class="pgc-tbl fixh" style="min-width:560px"><colgroup><col style="width:104px"><col style="width:132px"><col style="width:84px"><col style="width:100px"><col></colgroup>
    <thead><tr><th>项目</th><th>现状</th><th>数据来源</th><th>更新时间</th><th>详情</th></tr></thead><tbody>${detailRows}</tbody></table></div></div>`;

  // ── 4. 志望校（No. | 级别 | 学校·研究科 | 教授 | 出愿期间 | 进度 | 过去问 | 面试稿 | 操作）──
  const flagBtn = (p, field, onTxt, offTxt) => {
    const on = !!p[field];
    return `<button onclick="event.stopPropagation();${h.planFlag}('${p.id}','${field}',this)" data-on="${on ? '1' : '0'}" style="font-size:10px;border-radius:3px;padding:3px 7px;cursor:pointer;font-family:inherit;white-space:nowrap;border:1px solid ${on ? 'var(--ok)' : 'var(--border)'};background:${on ? 'var(--ok-bg)' : 'var(--bg)'};color:${on ? 'var(--ok)' : 'var(--text-3)'}">${on ? onTxt : offTxt}</button>`;
  };
  const warn = (typeof spChosenWarnHtml === 'function') ? spChosenWarnHtml((ctx.bkMap || {})[s.id], plans.length, `${h.schoolAdd}('${pgcJs(s.id)}')`) : '';
  const schoolRow = (p, i) => {
    const st = schoolStatusLabel(p.status);
    return `<tr>
      <td style="color:var(--text-3)">${i + 1}</td>
      <td style="white-space:nowrap">${schoolLevelHtml(p.level)}</td>
      <td>${spRoleChipHtml(p, h.roleSet ? `${h.roleSet}('${p.id}')` : '')} <span style="font-weight:600">${pgcEsc(p.school_name)}</span>${p.faculty ? `<span style="color:var(--text-3);margin-left:4px;font-size:10px">${pgcEsc(p.faculty)}</span>` : ''}${!gakubu && typeof riyuProfTagHtml === 'function' ? ' ' + riyuProfTagHtml(p, subs) : ''}</td>
      <td>${pgcEsc(p.professor) || '—'}</td>
      <td style="font-size:10px;color:var(--accent)">${pgcEsc(p.application_period) || '—'}</td>
      <td><select onchange="event.stopPropagation();${h.planSet}('${p.id}','status',this.value,this)" onclick="event.stopPropagation()" style="width:100%;font-size:10px;padding:3px 2px;border:1px solid var(--border);border-radius:3px;background:var(--bg);font-family:inherit;color:${st.c};font-weight:600">
        ${Object.entries(SCHOOL_STATUS_LABELS).filter(([k]) => k !== 'failed' || p.status === 'failed').map(([k, v]) => `<option value="${k}" ${p.status === k ? 'selected' : ''}>${v.t}</option>`).join('')}</select></td>
      <td>${flagBtn(p, 'kakomon_started', '✓ 已开始', '未开始')}</td>
      <td>${flagBtn(p, 'interview_draft_done', '✓ 已完成', '未完成')}</td>
      <td style="white-space:nowrap"><span onclick="event.stopPropagation();${h.schoolEdit}('${p.id}')" style="font-size:10px;color:var(--accent);cursor:pointer;margin-right:6px">编辑</span><span onclick="event.stopPropagation();${h.schoolDel}('${p.id}')" style="font-size:10px;color:var(--danger);cursor:pointer">删除</span>${o.passEntry && p.status === 'passed' ? o.passEntry(p, s) : ''}</td>
    </tr>`;
  };
  // 先目标校（n / 6），再备选（n，没有就不显示）
  const spl = spSplit(plans);
  const groupRow = (role, n) => `<tr><td colspan="9" style="background:var(--bg);font-size:11px;font-weight:600;color:${role === 'backup' ? 'var(--text-3)' : 'var(--text-2)'}">${spGroupTitle(role, n)}</td></tr>`;
  const schoolRows = groupRow('target', spl.targets.length) + spl.targets.map(schoolRow).join('')
    + (spl.backups.length ? groupRow('backup', spl.backups.length) + spl.backups.map(schoolRow).join('') : '');
  const secSchools = `<div class="pgc-sec" id="pgc_${pgcEsc(s.id)}_schools"><div class="pgc-title">志望校 <span class="sub">（目标校 ${spl.targets.length} / ${SP_TARGET_MAX}${spl.backups.length ? `，备选 ${spl.backups.length}` : ''}）· 状态/过去问/面试稿可直接改，即时与学生端同步</span><span class="act"><button class="pgc-btn" onclick="event.stopPropagation();${h.schoolAdd}('${pgcJs(s.id)}')">＋ 添加志望校</button></span></div>
    ${typeof spTargetBoxHtml === 'function' ? spTargetBoxHtml(s, plans, h) : ''}${warn}${plans.length ? `<div class="pgc-tbl-wrap"><table class="pgc-tbl" style="min-width:820px"><colgroup><col style="width:36px"><col style="width:52px"><col><col style="width:90px"><col style="width:110px"><col style="width:150px"><col style="width:70px"><col style="width:70px"><col style="width:${o.passEntry ? 150 : 96}px"></colgroup>
    <thead><tr>${['No.', '级别', '学校 · 研究科', '教授', '出愿期间', '进度', '过去问', '面试稿', '操作'].map(t => `<th>${t}</th>`).join('')}</tr></thead><tbody>${schoolRows}</tbody></table></div>`
      : '<div style="font-size:11px;color:var(--text-3)">尚无志望校，点右上「＋ 添加志望校」录入</div>'}</div>`;

  // ── 5. 计划书 / 志望理由书 ──
  let planInner;
  if (docHidden) {
    planInner = docStatusHtml(s.id);
  } else if (gakubu) {
    planInner = riyuStaffListHtml(s, plans, subs, 'gakubu_riyu', o.riyuChanged || (() => {}))
      + (typeof openTeacherDraftComment === 'function' && draft ? `<button onclick="event.stopPropagation();openTeacherDraftComment('${pgcJs(s.id)}','${sname}')" class="pgc-btn ghost" style="margin-top:8px;display:block">整体评语・旧版草稿</button>` : '')
      + ((typeof riyuFilledCount === 'function' && riyuFilledCount(draft, plans)) && typeof openTeacherDraftComment !== 'function' ? `<details style="margin-top:6px;font-size:11px"><summary style="cursor:pointer;color:var(--text-3)">旧版草稿（参考）</summary>${renderRiyuView(draft, plans)}</details>` : '');
  } else if (draft) {
    planInner = (typeof tDraftSummaryHtml === 'function' ? tDraftSummaryHtml(draft)
      : `<div style="font-size:11px;color:var(--text-2)">先行研究：${refsN ? `已整理 ${refsN} 条` : '未整理'}；草稿已填 ${draftN} 项</div>`)
      + (draft.draft_file_url ? `<a href="${pgcEsc(draft.draft_file_url)}" target="_blank" style="font-size:10px;color:var(--accent);display:inline-block;margin-top:4px">📎 草稿文件</a>` : '')
      + (typeof planRvHistory === 'function' && planRvHistory(draft).length ? ` <a href="${pgcEsc(planRvHistory(draft).slice(-1)[0].file_url)}" target="_blank" style="font-size:10px;color:var(--accent);display:inline-block;margin-top:4px;margin-left:8px">批复版 ⬇</a>` : '')
      + (typeof openTeacherDraftComment === 'function' ? `<button onclick="event.stopPropagation();openTeacherDraftComment('${pgcJs(s.id)}','${sname}')" class="pgc-btn" style="margin-top:8px;display:block">查看・评估计划书/先行研究</button>` : '');
  } else planInner = '<div style="font-size:11px;color:var(--text-3)">学生尚未填写</div>';
  // 大学院：管理端「文书指导」保存过的联系教授邮件 / 问询邮件，逐校列在计划书下面（不依赖出愿材料清单里有没有条目）
  if (!docHidden && !gakubu && typeof riyuPlanKindsFor === 'function' && typeof riyuStaffListHtml === 'function') {
    riyuPlanKindsFor(s).forEach(k => {
      planInner += `<div style="font-size:11px;font-weight:600;margin:12px 0 4px;color:var(--text-2)">${pgcEsc(RIYU_DOC_NAME[k])}</div>`
        + riyuStaffListHtml(s, plans, subs, k, o.riyuChanged || (() => {}));
      // 面试稿：除了在线撰写，还有学生上传的稿子（分版本，逐版批复）
      if (k === RIYU_INTERVIEW_KIND && typeof docvMountHtml === 'function') planInner += `<div style="font-size:11px;font-weight:600;margin:10px 0 4px;color:var(--text-2)">面试稿文件（学生上传）</div>` + docvMountHtml(s.id, 'interview');
    });
  }
  const secPlan = `<div class="pgc-sec" id="pgc_${pgcEsc(s.id)}_plan"><div class="pgc-title">${gakubu ? '志望理由书' : '研究计划书'}${gakubu && !docHidden ? `<span class="sub">· ${pgcEsc(riyuCountText(riyuC))}</span>` : ''}</div>${planInner}</div>`;

  // ── 6. 出愿材料（卡片网格等宽，每行 4 张，窄屏 2 张）──
  const secMaterials = (typeof matStaffNodeHtml === 'function') ? (() => {
    const track = matTrackOf(s);
    const items = matItemsFor((ctx.matItems || []).filter(it => it.track === track), s);
    const mm = (ctx.matsMap = ctx.matsMap || {});
    return `<div class="pgc-sec" id="pgc_${pgcEsc(s.id)}_materials"><div class="pgc-title">出愿材料</div>${matStaffNodeHtml(s, items, (mm[s.id] = mm[s.id] || []), plans, subs)}</div>`;
  })() : '';

  // ── 7. 保录学校（仅保录学生）──
  const guar = (s.course_type || '').includes('保录');
  const secGuar = guar ? `<div class="pgc-sec"><div class="pgc-title" style="color:#8a5010">保录学校<span class="sub">${o.guaranteedEdit ? '保录方案专用名单，独立于志望校' : ''}</span>${o.guaranteedEdit ? `<span class="act"><button class="pgc-btn" style="background:#8a5010" onclick="event.stopPropagation();gsAdd('${pgcJs(s.id)}')">＋ 添加保录学校</button></span>` : ''}</div>
    ${o.guaranteedEdit ? `<div id="gs_list_${pgcEsc(s.id)}">${gsRenderList(s.id)}</div>`
      : ((Array.isArray(s.guaranteed_schools) && s.guaranteed_schools.length)
        ? `<div style="display:flex;flex-direction:column;gap:5px">${s.guaranteed_schools.map(g => `<div style="font-size:11px;padding:6px 10px;border:1px solid #e8d9b8;border-radius:4px;background:#fdfaf5"><span style="font-weight:600">${pgcEsc(g.university)}</span>${g.program ? ` <span style="color:var(--text-3)">· ${pgcEsc(g.program)}</span>` : ''}</div>`).join('')}</div>`
        : '<div style="font-size:11px;color:var(--text-3)">尚无保录学校（可在管理端录入）</div>')}</div>` : '';

  // ── 8. 老师评估记录（折叠）──
  const secNotes = `<div class="pgc-sec"><div class="pgc-title pgc-fold" style="margin-bottom:0" onclick="event.stopPropagation();${o.notesFn}('${pgcJs(s.id)}','${sname}',this)">老师评估记录 <span class="sub">（学生不可见，仅老师与 admin）</span><span class="arr">▸</span></div>
    <div id="pgcnotes_${pgcEsc(s.id)}" style="display:none;margin-top:10px"></div></div>`;

  // ── 9. 进度时间线（折叠；左：日期+来源标签固定宽度，右：内容）──
  const tlHtml = timeline.length ? [...timeline].reverse().map(e => {
    const src = PROGRESS_SOURCE_LABEL[e.source] || PROGRESS_SOURCE_LABEL.admin;
    const dims = ['japanese', 'english', 'plan', 'apply', 'exam'].filter(k => e[k]);
    const edit = o.timelineEdit ? o.timelineEdit(e, s) : '';
    return `<div class="pgc-tl">
      <div><div class="d">${pgcEsc(e.recorded_at || (e.created_at || '').slice(0, 10))}</div><span style="font-size:10px;background:${src.bg};color:${src.color};padding:1px 6px;border-radius:2px;display:inline-block;margin-top:3px">${src.label}</span>${e.source_name ? `<div style="font-size:9px;color:var(--text-3);margin-top:2px">${pgcEsc(e.source_name)}</div>` : ''}</div>
      <div><div style="display:flex;flex-wrap:wrap;gap:4px 10px">${dims.map(k => `<div>${PROGRESS_ICONS[k]} ${PROGRESS_LABELS[k]}：${renderProgressBadge(k, e[k])}</div>`).join('')}</div>${e.notes ? `<div style="color:var(--text-2);margin-top:4px">💬 ${pgcEsc(e.notes)}</div>` : ''}</div>
      <div>${edit ? `<button onclick="event.stopPropagation();${edit}" class="pgc-btn ghost" style="color:var(--text-3)">编辑</button>` : ''}</div>
    </div>`;
  }).join('') : '<div style="font-size:11px;color:var(--text-3)">暂无记录</div>';
  const secTimeline = `<div class="pgc-sec"><div class="pgc-title pgc-fold" style="margin-bottom:0" onclick="event.stopPropagation();pgcFold(this,'pgctl_${pgcEsc(s.id)}')">进度时间线 <span class="sub">（${timeline.length}条）</span><span class="arr">▸</span></div>
    <div id="pgctl_${pgcEsc(s.id)}" style="display:none;margin-top:10px">${tlHtml}</div></div>`;

  return `<div class="pgc-card${o.focus ? ' focus' : ''}">${head}<div class="pgc-body" id="pgc_${pgcEsc(s.id)}" style="display:${o.open ? 'block' : 'none'}"><div class="pgc-stack">${secNodes}${secDetail}${secSchools}${secPlan}${secMaterials}${secGuar}${secNotes}${secTimeline}</div></div></div>`;
}


// ══ 单人模式（从别处跳到考学进度时，只显示一个学生）══
// 状态：PGS.id = 当前单人模式的学生；PGS.back = { label, restore }，restore 由调用方提供（回到跳过来之前的样子）
const PGS = { id: null, back: null, pushed: false };
function pgsScrollEl(from) {
  let el = from || document.body;
  while (el && el !== document.body && el !== document.documentElement) {
    const oy = getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) return el;
    el = el.parentElement;
  }
  return document.scrollingElement || document.documentElement;
}
function pgsSnap(host) { const sc = pgsScrollEl(host); return { top: sc.scrollTop, win: window.scrollY, host }; }
function pgsRestore(snap) {
  if (!snap) return;
  const sc = pgsScrollEl(snap.host); sc.scrollTop = snap.top; window.scrollTo(0, snap.win);
}
// 在列表里把某个学生的卡片淡色标一下
function pgsMark(studentId) {
  const body = document.getElementById('pgc_' + studentId); if (!body) return;
  const card = body.closest('.pgc-card'); if (!card) return;
  card.classList.add('pgc-mark');
}
// 滚到某一块并高亮 2 秒（plan 计划书 / riyu 志望理由书・邮件 / materials 出愿材料 / schools 志望校）
function pgsGoto(studentId, section) {
  if (!section) return;
  const el = document.getElementById(`pgc_${studentId}_${section}`) || (section === 'riyu' ? document.getElementById(`pgc_${studentId}_plan`) : null);
  if (!el) return;
  el.scrollIntoView({ block: 'start' });
  el.classList.add('pgc-flash');
  setTimeout(() => el.classList.remove('pgc-flash'), 2000);
}
function pgsBarHtml(s, back) {
  const major = (typeof MAJORS !== 'undefined' && MAJORS[s.major]) || s.major || '';
  return `<div id="pgs_bar" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
    <button class="btn btn-outline btn-sm" onclick="pgsExit()">← ${pgcEsc((back && back.label) || '返回全部学生')}</button>
    <span style="font-size:13px;font-weight:600">${pgcEsc(s.name)}</span><span style="font-size:11px;color:var(--text-3)">${pgcEsc(major)}</span>
  </div>`;
}
// 进入单人模式：记下来源，压一条浏览器历史（手机「后退」= 返回按钮）
function pgsEnter(studentId, back) {
  PGS.back = back || (PGS.id === studentId ? PGS.back : null);
  PGS.id = studentId;
  if (!PGS.pushed) { try { history.pushState({ pgs: 1 }, ''); PGS.pushed = true; } catch (e) {} }
}
async function pgsExit() {
  if (PGS.pushed) { PGS.pushed = false; try { history.back(); return; } catch (e) {} }   // 走 popstate，统一在那里处理
  await pgsDoBack();
}
async function pgsDoBack() {
  const b = PGS.back; PGS.id = null; PGS.back = null;
  if (b && typeof b.restore === 'function') await b.restore();
}
window.addEventListener('popstate', () => {
  if (PGS.id && document.getElementById('pgs_bar')) { PGS.pushed = false; pgsDoBack(); }
  else if (PGS.id) { PGS.id = null; PGS.back = null; PGS.pushed = false; }   // 已经离开考学进度页
});
