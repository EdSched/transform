// ══════════════════════════════════
// admission-stats.js — 年度出愿 / 合格统计（按「出愿期」= 出愿年份 + 夏/冬季）+ 年度总结附加表
// 数据来源：student_school_plans（出愿日期 apply_date、状态）、admission_results（合格实绩，apply_term）、
//          students（专业、日语/英语成绩）、student_doc_versions（计划书批复）
// 口径（Sensis 2026-12-10）：
//   出愿期 = 出愿年份 + 季节，如 2025冬、2026夏。由标准化出愿日期推出：6–9 月 = 当年夏；11–12 月 = 当年冬；
//   次年 1 月 = 上一年冬（1 月出愿不是次年出愿）；其余月份 = 未归期（人工确认，不猜）。
//   合格挂在它所属的出愿期上（结果出在次年春天，仍属原出愿期）；合格实绩的「年度」栏与出愿期并存，不混用。
//   出愿 = 状态为「已出愿 / 合格 / 不合格」的志望校（只有志望、还没出愿的不算）；人数 = 去重学生，件数 = 条数
//   结果待出 = 状态仍为「已出愿」、且没有对应合格记录的志望校
// 依赖：shared/constants.js、shared/school-name.js、admin/results-admin.js（raFetchAllResults / raWriteChecked / raLoadLib）、admin/students.js（aeParseJlpt）
// 全局名字统一 ays / AYS 前缀
// ══════════════════════════════════
const AYS_APPLIED = ['applied', 'passed', 'failed_written', 'failed_interview', 'failed'];   // 算「已出愿」的志望校状态
const AYS_SUMMER = [6, 7, 8, 9];
const AYS_WINTER = [11, 12];     // 次年 1 月另算：归上一年冬
const AYS_FIRST = '2025冬';     // 只统计 2025 冬季及以后的出愿期；更早的不统计，以后也不会录
const AYS_PAST = '过往';        // 手动标记：早期合格、后来才补录的记录，不属于任何统计出愿期，不统计
const AYS_OTHER = 'other';       // 未归期
const AYS_PAGE = 30;
const AYS = { loaded: false, plans: [], students: [], results: [], docs: [], sel: null, dom: '大学院文科', open: '', list: null, lim: AYS_PAGE, otherOpen: false, guessOpen: false, colOk: true, busy: false, S: null };

function aysEsc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }
function aysDomOfMajor(k) { return !k ? '' : (isMajorGroup(k) ? groupDomain(k) : (MAJOR_DOMAIN[k] || '')); }
function aysMajorLabel(k) { return k ? majorLabel(k) : '未填专业'; }
// 出愿期：'2025冬' / '2026夏'；'2025冬' → '2025年冬季'
function aysTermName(t) { return t === AYS_OTHER ? '未归期' : /^\d{4}[夏冬]$/.test(t) ? t.slice(0, 4) + '年' + (t[4] === '夏' ? '夏季' : '冬季') : String(t || ''); }
function aysTermSaved(t) { return aysTermValid(t) || t === AYS_PAST; }   // 记录里已存了值（含「过往」）
function aysTermValid(t) { return /^\d{4}[夏冬]$/.test(String(t || '')); }
// 'YYYY-MM-DD' → 出愿期 '2025冬'；没有日期 = null；月份不在夏冬 = 'other'
function aysTermOfDate(d) {
  const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = +m[1], mo = +m[2];
  if (AYS_SUMMER.includes(mo)) return y + '夏';
  if (AYS_WINTER.includes(mo)) return y + '冬';
  if (mo === 1) return (y - 1) + '冬';
  return AYS_OTHER;
}
function aysTermKey(t) { return aysTermValid(t) ? t.slice(0, 4) + (t[4] === '夏' ? '1' : '2') : '9999'; }
// 出愿期下拉的 option：从 2025 年起、最多回溯 2 年（到了 2028 年就是 2026–2028），当前年份排最前；selected 不在范围内时补上
function aysTermOptionsHtml(selected) {
  const y = new Date().getFullYear(), lo = Math.max(2025, y - 2); const list = [];
  for (let k = y; k >= lo; k--) list.push(k + '冬', k + '夏');
  for (let i = list.length - 1; i >= 0; i--) if (!aysTermIn(list[i])) list.splice(i, 1);
  if (aysTermValid(selected) && !list.includes(selected)) list.push(selected);
  return list.map(t => `<option value="${t}"${t === selected ? ' selected' : ''}>${aysTermName(t)}</option>`).join('') + `<option value="${AYS_PAST}"${selected === AYS_PAST ? ' selected' : ''}>过往数据（不统计）</option>`;
}
function aysTermIn(t) { return t === AYS_OTHER || aysTermKey(t) >= aysTermKey(AYS_FIRST); }   // 在统计范围内（未归期也算）
function aysPersonKey(sid, name) { return sid ? 's:' + sid : 'n:' + String(name || '').trim(); }

// ── 读数据 ──
async function aysLoad(force) {
  if (AYS.loaded && !force) return;
  const [plans, students, results, docs] = await Promise.all([
    sbAll('/rest/v1/student_school_plans?select=id,student_id,student_name,major,school_name,faculty,department,status,apply_date,application_period,plan_role,created_at&order=id.asc'),
    sbAll('/rest/v1/students?select=*&order=name.asc'),
    raFetchAllResults(),
    sbAll('/rest/v1/student_doc_versions?doc_type=eq.plan&select=student_id,version_no,reviewed_at,review_file_url,review_note').catch(() => []),
  ]);
  AYS.plans = plans || []; AYS.students = students || []; AYS.results = results || []; AYS.docs = docs || [];
  AYS.colOk = !AYS.results.length || Object.prototype.hasOwnProperty.call(AYS.results[0], 'apply_term');
  AYS.loaded = true;
}

// ── 志望校匹配（学生 + 大学 + 研究科）──
function aysStudentsByName(name) { const n = String(name || '').trim(); return n ? AYS.students.filter(s => s.name === n) : []; }
// 给一条合格记录找它的学生 id：student_id 优先；没有就按名字，只有「唯一同名」才算
function aysResultStudentId(r) {
  if (r.student_id) return r.student_id;
  const l = aysStudentsByName(r.student);
  return l.length === 1 ? l[0].id : '';
}
// plans：某学生的全部志望校；univ/dept：合格记录的大学 / 研究科。优先有出愿日期的
function aysMatchPlan(plans, univ, dept) {
  const sk = schoolKey(univ), dk = deptKey(dept);
  const same = (plans || []).filter(p => schoolKey(p.school_name) === sk);
  if (!same.length) return null;
  const pool = same.filter(p => deptKey(p.faculty) === dk);
  const cands = pool.length ? pool : (!dk ? same : same.filter(p => !deptKey(p.faculty)));
  if (!cands.length) return null;
  return cands.find(p => aysPlanDate(p) && AYS_APPLIED.includes(p.status)) || cands.find(p => aysPlanDate(p)) || null;
}
function aysPlanDate(p) {
  if (p.apply_date) return p.apply_date;   // 优先用已存的标准化出愿日期；老数据没有就从出愿期间原文临时推算（不写库）
  return (typeof spApplyDate === 'function' && p.application_period) ? (spApplyDate(p.application_period, p.created_at || new Date()) || '') : '';
}
// 合格记录的出愿期：{ term, src: 'saved'(已存) | 'plan'(志望校日期) | 'guess'(按录入日期推定) | 'none', plan }
function aysResultTerm(r) {
  if (r.apply_term === AYS_PAST) return { term: AYS_PAST, src: 'saved' };
  if (aysTermValid(r.apply_term)) return { term: r.apply_term, src: 'saved' };
  const sid = aysResultStudentId(r);
  if (sid) {
    const p = aysMatchPlan(AYS.plans.filter(x => x.student_id === sid), r.univ, r.dept);
    const t = p && aysTermOfDate(aysPlanDate(p));
    if (t && t !== AYS_OTHER) return { term: t, src: 'plan', plan: p };
    if (t === AYS_OTHER) return { term: AYS_OTHER, src: 'plan', plan: p };
  }
  // 志望校里查不到：按合格记录的录入日期推定——4–11 月 = 当年夏季；12 月–次年 3 月 = 冬季（1–3 月算上一年）。只是推定，页面里单独列出来供核对
  const d = new Date(r.created_at);
  if (!isNaN(d)) {
    const y = d.getFullYear(), mo = d.getMonth() + 1;
    return { term: mo >= 4 && mo <= 11 ? y + '夏' : (mo === 12 ? y : y - 1) + '冬', src: 'guess' };
  }
  return { term: AYS_OTHER, src: 'none' };
}
// 录入合格时自动带出出愿期（results-admin.js 的 raSubmitForm 调用）：匹配不到返回 ''
async function aysAutoTerm(row) {
  try {
    if (!row || !row.student || !row.univ) return '';
    if (typeof raArRealName === 'function' && !raArRealName(row.student)) return '';
    const probe = await sb('/rest/v1/admission_results?select=apply_term&limit=1').catch(() => null);
    if (!Array.isArray(probe)) return '';   // 还没执行 SQL（没有 apply_term 列）
    const stus = await sb('/rest/v1/students?name=eq.' + encodeURIComponent(row.student.trim()) + '&select=id', 'GET', null, { cache: 'no-store' });
    if (!Array.isArray(stus) || stus.length !== 1) return '';
    const plans = await sb('/rest/v1/student_school_plans?student_id=eq.' + encodeURIComponent(stus[0].id) + '&select=school_name,faculty,status,apply_date,application_period,created_at', 'GET', null, { cache: 'no-store' });
    const p = aysMatchPlan(plans, row.univ, row.dept);
    const t = p && aysTermOfDate(aysPlanDate(p));
    return aysTermValid(t) ? t : '';
  } catch (e) { return ''; }
}

// ── 统计：不分所选出愿期，一次算全部；所选出愿期只决定显示哪几张卡 ──
function aysCompute() {
  const dom = AYS.dom;
  const stuMap = {}; AYS.students.forEach(s => { stuMap[s.id] = s; });
  const T = {};   // term → { apps: [], pass: [] }
  const slot = t => (T[t] = T[t] || { apps: [], pass: [] });
  const undated = [], noProfile = []; let past = 0;
  AYS.plans.forEach(p => {
    if (!AYS_APPLIED.includes(p.status)) return;
    const st = stuMap[p.student_id];
    if (!st || !scopeStudent(st) || aysDomOfMajor(st.major) !== dom) return;
    const date = aysPlanDate(p);
    const rec = { key: aysPersonKey(p.student_id), name: st.name || p.student_name, major: st.major || '', school: p.school_name, dept: p.faculty || '', date, period: p.application_period || '', status: p.status, planId: p.id };
    const t = aysTermOfDate(date);
    if (!t) { undated.push(rec); return; }
    if (!aysTermIn(t)) return;   // 2025 冬以前的出愿不统计
    slot(t).apps.push(rec);
  });
  AYS.results.forEach(r => {
    const rdom = (r.our_major && aysDomOfMajor(r.our_major)) || pstTrackDomain('grad', r.track) || '';
    if (rdom !== dom) return;
    const sid = aysResultStudentId(r);
    if (!sid || !stuMap[sid] || !scopeStudent(stuMap[sid])) { noProfile.push(r); return; }   // 学生档案里没有的合格记录不统计（多是早年的数据）
    const tt = aysResultTerm(r);
    if (tt.term === AYS_PAST) { past++; return; }   // 手动标为过往数据
    if (!aysTermIn(tt.term)) return;   // 2025 冬以前的合格不统计
    slot(tt.term).pass.push({ key: aysPersonKey(aysResultStudentId(r) || r.student_id, r.student), name: r.student || '（未填）', major: r.our_major || '', school: r.univ, dept: r.dept || '', date: tt.plan ? aysPlanDate(tt.plan) : '', src: tt.src, term: tt.term, id: r.id, status: 'passed' });
  });
  slot(AYS_OTHER);
  // 合格的前提是出愿过：合格记录对应的学校如果志望校里没算到出愿，按合格记录补一条出愿（同一出愿期）
  const sk = r => r.key + '|' + schoolKey(r.school) + '|' + deptKey(r.dept);
  const seen = new Set(), passKeys = new Set();
  Object.values(T).forEach(g => { g.apps.forEach(r => seen.add(sk(r))); g.pass.forEach(r => passKeys.add(sk(r))); });
  Object.keys(T).forEach(t => T[t].pass.forEach(r => {
    const key = sk(r);
    if (seen.has(key)) return;
    seen.add(key);
    T[t].apps.push({ key: r.key, name: r.name, major: r.major, school: r.school, dept: r.dept, date: r.date, period: '', status: 'passed', implied: true });
  }));
  // 结果待出：状态仍是「已出愿」、且没有对应合格记录
  Object.keys(T).forEach(t => { T[t].wait = T[t].apps.filter(r => r.status === 'applied' && !passKeys.has(sk(r))); });
  const stillUndated = undated.filter(u => !seen.has(sk(u)));
  const guess = [].concat(...Object.values(T).map(g => g.pass)).filter(r => r.src === 'guess').sort((a, b) => aysTermKey(a.term).localeCompare(aysTermKey(b.term)));
  return { T, undated: stillUndated, guess, noProfile, past };
}
function aysTerms(S) { return Object.keys(S.T).filter(t => t !== AYS_OTHER && (S.T[t].apps.length || S.T[t].pass.length)).sort((a, b) => aysTermKey(a).localeCompare(aysTermKey(b))); }
function aysPeople(list) { return new Set(list.map(x => x.key)).size; }
// 取名单：term = 具体出愿期 / 'other' / '*'（所选出愿期合计）；kind = apps / pass / wait
function aysRowsOf(S, term, kind) {
  if (term === '*') return [].concat(...AYS.sel.map(t => (S.T[t] ? S.T[t][kind] : [])));
  return S.T[term] ? S.T[term][kind] : [];
}
function aysDomains() { return scopeDomainList().filter(d => /^大学院/.test(d)); }

// ── 页面 ──
async function renderAdmissionStatsPage(mc) {
  mc.innerHTML = '<div class="loading">加载中…</div>';
  await aysLoad(true);
  const ds = aysDomains(); if (!ds.includes(AYS.dom)) AYS.dom = ds[0] || '';
  AYS.sel = null;
  aysRender();
}
const AYS_NUM = (n, t, kind, mj) => n ? `<a href="javascript:void(0)" onclick="event.stopPropagation();aysShowList('${t}','${kind}','${aysEsc(mj)}')" style="color:var(--accent);font-weight:600">${n}</a>` : '0';
function aysCardHtml(t, S, label, on) {
  const a = aysRowsOf(S, t, 'apps'), p = aysRowsOf(S, t, 'pass'), w = aysRowsOf(S, t, 'wait');
  const n = (list, kind) => `<b style="font-size:20px">${AYS_NUM(aysPeople(list), t, kind, '*')}</b>`;
  return `<div ${t === '*' ? '' : `onclick="aysOpen('${t}')"`} style="${t === '*' ? '' : 'cursor:pointer;'}flex:1;min-width:190px;padding:12px 14px;border:1px solid ${on ? 'var(--accent)' : 'var(--border)'};border-radius:8px;background:${on ? '#faf5e6' : t === '*' ? '#f7f5f0' : 'var(--surface,#fff)'}">
    <div style="font-size:12px;color:var(--text-3);margin-bottom:6px">${label}${t === '*' ? '' : on ? '（已展开）' : '（点击看专业明细）'}</div>
    <div style="font-size:13px">出愿 ${n(a, 'apps')} 人 <span style="color:var(--text-3);font-size:11px">${a.length} 件</span></div>
    <div style="font-size:13px;margin-top:2px">已合格 ${n(p, 'pass')} 人 <span style="color:var(--text-3);font-size:11px">${p.length} 件</span></div>
    <div style="font-size:13px;margin-top:2px">结果待出 ${n(w, 'wait')} 人 <span style="color:var(--text-3);font-size:11px">${w.length} 件</span></div>
    <div style="font-size:10px;color:var(--text-3);margin-top:4px">合格率 ${aysPeople(a) ? (aysPeople(p) / aysPeople(a) * 100).toFixed(1) + '%（合格 ' + aysPeople(p) + ' ÷ 出愿 ' + aysPeople(a) + '）' : '—'}</div></div>`;
}
function aysRender() {
  const mc = document.getElementById('mainContent'); if (!mc) return;
  const S = aysCompute(); AYS.S = S;
  const all = aysTerms(S);
  if (!AYS.sel) AYS.sel = all.slice(-3);   // 默认选最近 3 个出愿期
  AYS.sel = AYS.sel.filter(t => all.includes(t));
  const sel = 'padding:5px 8px;border:1px solid var(--border);border-radius:4px;font-size:12px';
  const chip = t => { const on = AYS.sel.includes(t); return `<span onclick="aysToggleTerm('${t}')" style="cursor:pointer;padding:3px 10px;border:1px solid ${on ? 'var(--accent)' : 'var(--border)'};background:${on ? '#faf5e6' : '#fff'};border-radius:12px;font-size:12px;${on ? 'font-weight:600' : ''}">${aysTermName(t)}</span>`; };
  // 对账：所有出愿期 + 未归期 的合格件数 = 该领域合格实绩总数
  const passAll = [].concat(...Object.values(S.T).map(g => g.pass)), passOther = S.T[AYS_OTHER].pass;
  let h = `<div style="max-width:1000px">
  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
    <b style="font-size:15px">年度出愿 / 合格统计</b>
    <select onchange="AYS.dom=this.value;AYS.sel=null;AYS.open='';AYS.list=null;aysRender()" style="${sel}">${aysDomains().map(d => `<option ${d === AYS.dom ? 'selected' : ''}>${aysEsc(d)}</option>`).join('')}</select>
    <span style="flex:1"></span>
    <button class="btn btn-secondary" onclick="aysBackfillPreview()">按志望校回填出愿期</button>
    <button class="btn btn-secondary" onclick="aysExport()">导出 Excel</button>
    <button class="btn btn-secondary" onclick="aysExportSummary()">导出年度总结附加表</button>
  </div>
  <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px"><span style="font-size:12px;color:var(--text-3)">出愿期（可多选）</span>${all.map(chip).join('') || '<span style="font-size:12px;color:var(--text-3)">没有可统计的出愿期</span>'}</div>
  <div style="font-size:11px;color:var(--text-3);line-height:1.6;margin-bottom:10px">
    口径：只统计 ${aysTermName(AYS_FIRST)}及以后的出愿期（更早的不统计）、且在学生档案里有的学生（合格记录按学生 id 或唯一同名匹配档案）。出愿期 = 出愿年份 + 季节，按志望校的「标准化出愿日期」：6–9 月 = 当年夏季，11–12 月 = 当年冬季，次年 1 月算上一年冬季，其余月份归「未归期」由人工确认。合格挂在它所属的出愿期上（结果出在次年春天也属原出愿期），与合格实绩的「入学年度」栏无关。
    出愿 = 志望校状态为已出愿 / 合格 / 不合格（只有志望、还没出愿的不算；没有标准化日期的用出愿期间原文临时推算；有合格记录但志望校里没算到的，按合格记录补记为出愿）。结果待出 = 状态仍为「已出愿」且没有对应合格记录。人数 = 去重学生，件数 = 志望校 / 合格记录条数；合格率 = 合格人数 ÷ 出愿人数。范围：${aysEsc(AYS.dom)}。
  </div>`;
  if (!AYS.colOk) h += `<div style="padding:8px 12px;background:#fdecea;border:1px solid #e8b4ae;border-radius:6px;font-size:12px;margin-bottom:8px">合格实绩表还没有 apply_term 列（需要先执行 seed/admission_apply_term.sql），目前出愿期只按志望校匹配推算，不能手动指定、不能回填。</div>`;
  const otherN = S.T[AYS_OTHER].apps.length + passOther.length;
  if (otherN || S.undated.length) h += `<div style="padding:8px 12px;background:#fff7e0;border:1px solid #e8d9a8;border-radius:6px;font-size:12px;margin-bottom:8px">有 ${passOther.length} 条合格记录和 ${S.T[AYS_OTHER].apps.length} 条出愿记录归不了出愿期（没匹配到志望校 / 出愿月份不在夏冬季）${S.undated.length ? `，另有 ${S.undated.length} 条已出愿的志望校没有出愿日期` : ''}，请在下面「未归期」里人工确认，可以直接指定出愿期。</div>`;
  h += `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:6px">${AYS.sel.map(t => aysCardHtml(t, S, aysTermName(t), AYS.open === t)).join('')}${AYS.sel.length > 1 ? aysCardHtml('*', S, '所选出愿期合计', false) : ''}</div>
    <div style="font-size:10px;color:var(--text-3);margin-bottom:10px">对账：${AYS.dom}学生档案里有的合格记录共 ${passAll.length} 件 = 各出愿期 ${passAll.length - passOther.length} 件 + 未归期 ${passOther.length} 件；另有 ${S.noProfile.length} 条合格记录在学生档案里找不到对应学生（没填名字 / 已不在档案 / 同名多人），不计入统计${S.past ? `；另有 ${S.past} 条手动标为「过往数据」，也不计入` : ''}。同一人跨出愿期出愿 / 合格，合计里只算 1 人，所以合计人数可能小于各期之和；件数一定相等。</div>`;
  if (AYS.open && AYS.open !== AYS_OTHER && AYS.sel.includes(AYS.open)) h += aysDetailHtml(AYS.open, S);
  if (AYS.list) h += aysListHtml(S);
  h += aysGuessHtml(S);
  h += aysOtherHtml(S);
  h += '</div>';
  mc.innerHTML = h;
}
function aysToggleTerm(t) { AYS.sel = AYS.sel.includes(t) ? AYS.sel.filter(x => x !== t) : AYS.sel.concat(t).sort((a, b) => aysTermKey(a).localeCompare(aysTermKey(b))); AYS.open = ''; AYS.list = null; aysRender(); }
function aysOpen(k) { AYS.open = AYS.open === k ? '' : k; AYS.list = null; AYS.lim = AYS_PAGE; aysRender(); }

// 专业明细表：专业 × 出愿人数 × 合格人数 × 合格率
function aysByMajor(S, t) {
  const m = {}, g = S.T[t] || { apps: [], pass: [], wait: [] };
  g.apps.forEach(r => { (m[r.major] = m[r.major] || { a: [], p: [], w: [] }).a.push(r); });
  g.pass.forEach(r => { (m[r.major] = m[r.major] || { a: [], p: [], w: [] }).p.push(r); });
  g.wait.forEach(r => { (m[r.major] = m[r.major] || { a: [], p: [], w: [] }).w.push(r); });
  return m;
}
function aysDetailHtml(t, S) {
  const m = aysByMajor(S, t), ks = Object.keys(m).sort((a, b) => aysPeople(m[b].a) - aysPeople(m[a].a));
  const th = 'text-align:left;padding:5px 8px;border-bottom:1px solid var(--border);font-size:11px;color:var(--text-3)';
  const td = 'padding:5px 8px;border-bottom:1px solid var(--border-light,#eee);font-size:12px';
  const rate = (p, a) => `${a ? (p / a * 100).toFixed(1) + '%' : '—'} <span style="color:var(--text-3);font-size:10px">（合格 ${p} ÷ 出愿 ${a}）</span>`;
  let rows = ks.map(mj => {
    const a = aysPeople(m[mj].a), p = aysPeople(m[mj].p), w = aysPeople(m[mj].w);
    return `<tr><td style="${td}">${aysEsc(aysMajorLabel(mj))}</td><td style="${td}">${AYS_NUM(a, t, 'apps', mj)} 人</td><td style="${td}">${AYS_NUM(p, t, 'pass', mj)} 人</td><td style="${td}">${AYS_NUM(w, t, 'wait', mj)} 人</td><td style="${td}">${rate(p, a)}</td></tr>`;
  }).join('');
  const g = S.T[t], A = aysPeople(g.apps), P = aysPeople(g.pass), W = aysPeople(g.wait);
  rows += `<tr style="background:#f7f5f0;font-weight:600"><td style="${td}">合计</td><td style="${td}">${AYS_NUM(A, t, 'apps', '*')} 人</td><td style="${td}">${AYS_NUM(P, t, 'pass', '*')} 人</td><td style="${td}">${AYS_NUM(W, t, 'wait', '*')} 人</td><td style="${td}">${rate(P, A)}</td></tr>`;
  return `<div style="margin-bottom:12px"><div style="font-size:12px;font-weight:600;margin-bottom:4px">${aysTermName(t)}：按专业（专业取学生档案；合格取本校在籍专业）</div>
    <table style="border-collapse:collapse;width:100%"><tr><th style="${th}">专业</th><th style="${th}">出愿人数</th><th style="${th}">合格人数</th><th style="${th}">结果待出</th><th style="${th}">合格率</th></tr>${rows || `<tr><td colspan="5" style="${td};color:var(--text-3)">没有数据</td></tr>`}</table></div>`;
}

// 名单：最多 30 条，其余「加载更多」
function aysShowList(term, kind, major) { AYS.list = { term, kind, major }; AYS.lim = AYS_PAGE; aysRender(); const el = document.getElementById('ays-list'); if (el) el.scrollIntoView({ block: 'nearest' }); }
function aysListRows(S) {
  const L = AYS.list; if (!L) return [];
  return aysRowsOf(S, L.term, L.kind).filter(r => L.major === '*' || (r.major || '') === L.major);
}
const AYS_KIND_NAME = { apps: '出愿', pass: '合格', wait: '结果待出' };
function aysListHtml(S) {
  const L = AYS.list, rows = aysListRows(S);
  const th = 'text-align:left;padding:4px 8px;border-bottom:1px solid var(--border);font-size:11px;color:var(--text-3)';
  const td = 'padding:4px 8px;border-bottom:1px solid var(--border-light,#eee);font-size:12px';
  const shown = rows.slice(0, AYS.lim);
  const ppl = aysPeople(rows);
  return `<div id="ays-list" style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:12px;background:var(--surface,#fff)">
    <div style="display:flex;align-items:center;margin-bottom:6px"><b style="font-size:12px">${L.term === '*' ? '所选出愿期合计' : aysTermName(L.term)} · ${AYS_KIND_NAME[L.kind]}名单 · ${L.major === '*' ? '全部专业' : aysEsc(aysMajorLabel(L.major))}（${ppl} 人 / ${rows.length} 件）</b>
      <span style="flex:1"></span><a href="javascript:void(0)" onclick="AYS.list=null;aysRender()" style="font-size:12px">收起</a></div>
    <table style="border-collapse:collapse;width:100%"><tr><th style="${th}">学生</th><th style="${th}">学校</th><th style="${th}">研究科</th><th style="${th}">出愿日期</th></tr>
    ${shown.map(r => `<tr><td style="${td}">${aysEsc(r.name)}</td><td style="${td}">${aysEsc(r.school)}</td><td style="${td}">${aysEsc(r.dept)}</td><td style="${td}">${aysEsc(r.date || '—')}</td></tr>`).join('')}</table>
    ${rows.length > shown.length ? `<div style="text-align:center;margin-top:6px"><a href="javascript:void(0)" onclick="AYS.lim+=AYS_PAGE;aysRender()" style="font-size:12px">加载更多（还有 ${rows.length - shown.length} 条）</a></div>` : ''}</div>`;
}

// 「未归期」：需要人工确认的记录
function aysOtherHtml(S) {
  const o = S.T[AYS_OTHER], n = o.apps.length + o.pass.length;
  const th = 'text-align:left;padding:4px 8px;border-bottom:1px solid var(--border);font-size:11px;color:var(--text-3)';
  const td = 'padding:4px 8px;border-bottom:1px solid var(--border-light,#eee);font-size:12px';
  let h = `<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:12px">
    <div style="cursor:pointer;font-size:12px;font-weight:600" onclick="AYS.otherOpen=!AYS.otherOpen;aysRender()">未归期（${n} 条${S.undated.length ? `，另有 ${S.undated.length} 条无出愿日期` : ''}）${AYS.otherOpen ? ' ▾' : ' ▸'}</div>`;
  if (AYS.otherOpen) {
    const lim = AYS.lim;
    h += `<div style="font-size:11px;color:var(--text-3);margin:6px 0">合格记录没匹配到志望校 / 志望校出愿月份不在夏冬季时列在这里；选出愿期会写进该合格记录的 apply_term（不改志望校）。</div>`;
    h += `<div style="font-size:12px;font-weight:600;margin:6px 0 2px">合格记录（${o.pass.length}）</div><table style="border-collapse:collapse;width:100%"><tr><th style="${th}">学生</th><th style="${th}">学校</th><th style="${th}">研究科</th><th style="${th}">指定出愿期</th></tr>
      ${o.pass.slice(0, lim).map(r => `<tr><td style="${td}">${aysEsc(r.name)}</td><td style="${td}">${aysEsc(r.school)}</td><td style="${td}">${aysEsc(r.dept)}</td>
        <td style="${td}"><select onchange="aysSetTerm('${aysEsc(r.id)}',this.value,this)" style="font-size:11px;padding:2px 4px"><option value="">未指定</option>${aysTermOptionsHtml('')}</select></td></tr>`).join('')}</table>
      ${o.pass.length > lim ? `<div style="text-align:center;margin-top:4px"><a href="javascript:void(0)" onclick="AYS.lim+=AYS_PAGE;aysRender()" style="font-size:12px">加载更多（还有 ${o.pass.length - lim} 条）</a></div>` : ''}`;
    h += `<div style="font-size:12px;font-weight:600;margin:10px 0 2px">出愿志望校：月份不在夏冬季（${o.apps.length}）</div><table style="border-collapse:collapse;width:100%"><tr><th style="${th}">学生</th><th style="${th}">学校</th><th style="${th}">研究科</th><th style="${th}">出愿日期</th><th style="${th}">出愿期间原文</th></tr>
      ${o.apps.slice(0, lim).map(r => `<tr><td style="${td}">${aysEsc(r.name)}</td><td style="${td}">${aysEsc(r.school)}</td><td style="${td}">${aysEsc(r.dept)}</td><td style="${td}">${aysEsc(r.date)}</td><td style="${td}">${aysEsc(r.period)}</td></tr>`).join('')}</table>
      ${o.apps.length > lim ? `<div style="text-align:center;margin-top:4px"><a href="javascript:void(0)" onclick="AYS.lim+=AYS_PAGE;aysRender()" style="font-size:12px">加载更多（还有 ${o.apps.length - lim} 条）</a></div>` : ''}`;
    if (S.undated.length) h += `<div style="font-size:12px;font-weight:600;margin:10px 0 2px">已出愿但没有出愿日期（${S.undated.length}，到志望校里补出愿日期后才会归入出愿期）</div><table style="border-collapse:collapse;width:100%"><tr><th style="${th}">学生</th><th style="${th}">学校</th><th style="${th}">研究科</th><th style="${th}">出愿期间原文</th></tr>
      ${S.undated.slice(0, lim).map(r => `<tr><td style="${td}">${aysEsc(r.name)}</td><td style="${td}">${aysEsc(r.school)}</td><td style="${td}">${aysEsc(r.dept)}</td><td style="${td}">${aysEsc(r.period)}</td></tr>`).join('')}</table>
      ${S.undated.length > lim ? '<div style="font-size:11px;color:var(--text-3);margin-top:4px">只显示前 ' + lim + ' 条，导出 Excel 可看全部</div>' : ''}`;
  }
  return h + '</div>';
}
// 「按录入日期推定」：没有存出愿期、志望校也匹配不到的合格记录，先按录入日期归期；这里逐条核对，不对的直接改
function aysGuessHtml(S) {
  const g = S.guess; if (!g.length) return '';
  const th = 'text-align:left;padding:4px 8px;border-bottom:1px solid var(--border);font-size:11px;color:var(--text-3)';
  const td = 'padding:4px 8px;border-bottom:1px solid var(--border-light,#eee);font-size:12px';
  let h = `<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:12px">
    <div style="cursor:pointer;font-size:12px;font-weight:600" onclick="AYS.guessOpen=!AYS.guessOpen;aysRender()">按录入日期推定出愿期的合格记录（${g.length} 条，请核对）${AYS.guessOpen ? ' ▾' : ' ▸'}</div>`;
  if (AYS.guessOpen) {
    const r2 = AYS.results; const created = id => { const r = r2.find(x => String(x.id) === String(id)); return r && r.created_at ? String(r.created_at).slice(0, 10) : ''; };
    h += `<div style="font-size:11px;color:var(--text-3);margin:6px 0">这些记录没存出愿期、志望校里也匹配不到，所以按录入日期推定：4–11 月 = 当年夏季，12 月–次年 3 月 = 冬季。录入日期不一定等于出愿时间（批量导入的会不准），不对的在右边改；改好后会存进记录。
      <button class="btn btn-secondary" style="margin-left:6px" onclick="aysGuessSaveAll()">把全部推定值写入记录（确认无误后）</button></div>
      <table style="border-collapse:collapse;width:100%"><tr><th style="${th}">学生</th><th style="${th}">学校</th><th style="${th}">研究科</th><th style="${th}">录入日期</th><th style="${th}">出愿期</th></tr>
      ${g.slice(0, AYS.lim).map(r => `<tr><td style="${td}">${aysEsc(r.name)}</td><td style="${td}">${aysEsc(r.school)}</td><td style="${td}">${aysEsc(r.dept)}</td><td style="${td}">${aysEsc(created(r.id))}</td>
        <td style="${td}"><select onchange="aysSetTerm('${aysEsc(r.id)}',this.value,this)" style="font-size:11px;padding:2px 4px">${aysTermOptionsHtml(r.term)}</select></td></tr>`).join('')}</table>
      ${g.length > AYS.lim ? `<div style="text-align:center;margin-top:4px"><a href="javascript:void(0)" onclick="AYS.lim+=AYS_PAGE;aysRender()" style="font-size:12px">加载更多（还有 ${g.length - AYS.lim} 条）</a></div>` : ''}`;
  }
  return h + '</div>';
}
async function aysGuessSaveAll() {
  if (!AYS.colOk) { alert('请先执行 seed/admission_apply_term.sql'); return; }
  const g = AYS.S.guess.filter(r => r.id); if (!g.length || AYS.busy) return;
  if (!confirm(`把这 ${g.length} 条按录入日期推定的出愿期写入合格记录？（只写还没有出愿期的，不覆盖已有值）`)) return;
  AYS.busy = true; let ok = 0, fail = 0;
  for (const r of g) {
    try {
      const got = await aysPatchTerm(`id=eq.${encodeURIComponent(r.id)}&apply_term=is.null`, r.term);
      if (got.length) { ok++; const x = AYS.results.find(y => String(y.id) === String(r.id)); if (x) x.apply_term = r.term; } else fail++;
    } catch (e) { fail++; }
  }
  AYS.busy = false;
  alert(`写入 ${ok} 条${fail ? `，${fail} 条没写成（没有权限、已被填过或网络问题，可以再点一次）` : ''}`);
  AYS.sel = null; aysRender();
}
// 写 apply_term；网络瞬断（Failed to fetch）自动重试一次
async function aysPatchTerm(filter, term) {
  try { return await raWriteChecked('admission_results', filter, 'PATCH', { apply_term: term }); }
  catch (e) {
    if (!/Failed to fetch|NetworkError|Load failed/i.test(String(e && e.message))) throw e;
    await new Promise(r => setTimeout(r, 800));
    return await raWriteChecked('admission_results', filter, 'PATCH', { apply_term: term });
  }
}
async function aysSetTerm(id, val, el) {
  if (!val) return;
  if (!AYS.colOk) { alert('请先执行 seed/admission_apply_term.sql（给合格实绩表加 apply_term 列）'); el.value = ''; return; }
  try {
    const got = await aysPatchTerm(`id=eq.${encodeURIComponent(id)}`, val);
    if (!got.length) throw new Error('没有改到任何行（可能没有权限）');
    const r = AYS.results.find(x => String(x.id) === String(id)); if (r) r.apply_term = val;
    AYS.sel = null; aysRender();
  } catch (e) { const m = String((e && e.message) || e); alert('保存失败：' + (/Failed to fetch|NetworkError|Load failed/i.test(m) ? '网络请求没发出去（网络不稳或被拦截），请检查网络后再选一次' : m)); el.value = ''; }
}

// ── 按志望校批量回填：先预览，确认后才写；不覆盖已有值 ──
function aysBackfillPlan() {
  const res = { write: [], noPlan: [], otherMonth: [], has: 0 };
  AYS.results.forEach(r => {
    if (aysTermSaved(r.apply_term)) { res.has++; return; }
    if (!r.id) return;
    const sid = aysResultStudentId(r), p = sid && aysMatchPlan(AYS.plans.filter(x => x.student_id === sid), r.univ, r.dept), t = p && aysTermOfDate(aysPlanDate(p));
    if (!t) res.noPlan.push(r); else if (t === AYS_OTHER) res.otherMonth.push(r); else if (!aysTermIn(t)) res.old = (res.old || 0) + 1; else res.write.push({ r, term: t });
  });
  return res;
}
function aysBackfillPreview() {
  if (!AYS.colOk) { alert('请先执行 seed/admission_apply_term.sql（给合格实绩表加 apply_term 列）'); return; }
  const b = aysBackfillPlan();
  const byTerm = {}; b.write.forEach(x => { byTerm[x.term] = (byTerm[x.term] || 0) + 1; });
  const detail = Object.keys(byTerm).sort((a, c) => aysTermKey(a).localeCompare(aysTermKey(c))).map(t => `${aysTermName(t)} ${byTerm[t]}`).join(' / ');
  let box = document.getElementById('ays-bf'); if (box) box.remove();
  box = document.createElement('div'); box.id = 'ays-bf';
  box.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center';
  box.innerHTML = `<div style="background:#fff;border-radius:8px;padding:18px 20px;max-width:440px;font-size:13px;line-height:1.8">
    <b>回填预览（合格实绩，全部记录）</b><br>
    匹配到志望校、可写入：<b>${b.write.length}</b> 条${detail ? `（${detail}）` : ''}<br>
    匹配不到志望校 / 志望校没有出愿日期：<b>${b.noPlan.length}</b> 条（留空，由人手选）<br>
    匹配到但出愿月份不在夏冬季：<b>${b.otherMonth.length}</b> 条（留空，人工确认）<br>
    早于 ${aysTermName(AYS_FIRST)}、不统计也不写入：<b>${b.old || 0}</b> 条<br>
    已有出愿期、不覆盖：<b>${b.has}</b> 条<br>
    <div style="margin-top:12px;text-align:right"><button class="btn btn-secondary" onclick="document.getElementById('ays-bf').remove()">取消</button>
    <button class="btn btn-primary" id="ays-bf-go" ${b.write.length ? '' : 'disabled'} onclick="aysBackfillRun()">确认写入 ${b.write.length} 条</button></div></div>`;
  document.body.appendChild(box);
}
async function aysBackfillRun() {
  const btn = document.getElementById('ays-bf-go'); if (!btn || AYS.busy) return;
  AYS.busy = true;
  const b = aysBackfillPlan(); let ok = 0, fail = 0;
  for (let i = 0; i < b.write.length; i++) {
    btn.textContent = `写入中 ${i + 1} / ${b.write.length}…`;
    const { r, term } = b.write[i];
    try {
      const got = await raWriteChecked('admission_results', `id=eq.${encodeURIComponent(r.id)}&apply_term=is.null`, 'PATCH', { apply_term: term });   // is.null：不覆盖已有值
      if (got.length) { ok++; r.apply_term = term; } else fail++;
    } catch (e) { fail++; }
  }
  AYS.busy = false;
  document.getElementById('ays-bf').remove();
  alert(`回填完成：写入 ${ok} 条${fail ? `，${fail} 条没写成（可能没有权限或已被别人填了）` : ''}`);
  AYS.sel = null; aysRender();
}

// ── 导出 Excel ──
async function aysXlsx() {
  await raLoadLib('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', () => typeof XLSX !== 'undefined');
  if (typeof XLSX === 'undefined') { alert('Excel 组件没加载成功，请刷新后重试'); return null; }
  return XLSX;
}
function aysSheet(X, wb, name, aoa, widths) {
  const ws = X.utils.aoa_to_sheet(aoa);
  if (widths) ws['!cols'] = widths.map(w => ({ wch: w }));
  X.utils.book_append_sheet(wb, ws, name);
}
async function aysExport() {
  const X = await aysXlsx(); if (!X) return;
  const S = aysCompute(), wb = X.utils.book_new();
  const sel = AYS.sel && AYS.sel.length ? AYS.sel : aysTerms(S);
  const rate = (p, a) => a ? Math.round(p / a * 1000) / 10 + '%' : '—';
  const sum = [[`出愿期 出愿 / 合格统计（${AYS.dom}）`], ['口径', '出愿期 = 出愿年份 + 季节（标准化出愿日期：6–9月夏季，11–12月冬季，次年1月算上一年冬季，其余未归期）；出愿 = 已出愿/合格/不合格的志望校；合格挂在所属出愿期；结果待出 = 状态仍为已出愿且无合格记录；人数去重学生'], [],
    ['出愿期', '出愿人数', '出愿件数', '合格人数', '合格件数', '结果待出人数', '结果待出件数', '合格率（合格人数÷出愿人数）']];
  const row = (name, g) => [name, aysPeople(g.apps), g.apps.length, aysPeople(g.pass), g.pass.length, aysPeople(g.wait), g.wait.length, rate(aysPeople(g.pass), aysPeople(g.apps))];
  sel.forEach(t => sum.push(row(aysTermName(t), S.T[t])));
  const tot = { apps: aysRowsOf(S, '*', 'apps'), pass: aysRowsOf(S, '*', 'pass'), wait: aysRowsOf(S, '*', 'wait') };
  if (sel.length > 1) sum.push(row('所选合计', tot));
  sum.push(row('未归期', S.T[AYS_OTHER]));
  sum.push([], ['另：已出愿但没有出愿日期（不在任何出愿期内）', S.undated.length]);
  aysSheet(X, wb, '汇总', sum, [30, 12, 12, 12, 12, 14, 14, 26]);
  sel.forEach(t => {
    const m = aysByMajor(S, t), aoa = [['专业', '出愿人数', '出愿件数', '合格人数', '合格件数', '结果待出人数', '合格率']];
    Object.keys(m).sort((a, b) => aysPeople(m[b].a) - aysPeople(m[a].a)).forEach(mj => aoa.push([aysMajorLabel(mj), aysPeople(m[mj].a), m[mj].a.length, aysPeople(m[mj].p), m[mj].p.length, aysPeople(m[mj].w), rate(aysPeople(m[mj].p), aysPeople(m[mj].a))]));
    aysSheet(X, wb, (t + '专业明细'), aoa, [24, 10, 10, 10, 10, 12, 10]);
  });
  const terms = sel.concat([AYS_OTHER]);
  const list = (kind) => { const aoa = [['出愿期', '学生', '专业', '学校', '研究科', '出愿日期', kind === 'pass' ? '出愿期来源' : '']]; terms.forEach(t => (S.T[t][kind] || []).forEach(r => aoa.push([aysTermName(t), r.name, aysMajorLabel(r.major), r.school, r.dept, r.date, kind === 'pass' ? ({ saved: '记录里已存', plan: '志望校推算', guess: '按录入日期推定', none: '未匹配' })[r.src] : '']))); return aoa; };
  aysSheet(X, wb, '名单-出愿', list('apps'), [12, 14, 16, 22, 22, 12, 4]);
  aysSheet(X, wb, '名单-合格', list('pass'), [12, 14, 16, 22, 22, 12, 12]);
  aysSheet(X, wb, '名单-结果待出', list('wait'), [12, 14, 16, 22, 22, 12, 4]);
  const oth = [['类型', '学生', '学校', '研究科', '出愿日期', '出愿期间原文']];
  S.T[AYS_OTHER].pass.forEach(r => oth.push(['合格·未归期', r.name, r.school, r.dept, '', '']));
  S.T[AYS_OTHER].apps.forEach(r => oth.push(['出愿·其他月份', r.name, r.school, r.dept, r.date, r.period]));
  S.undated.forEach(r => oth.push(['出愿·无日期', r.name, r.school, r.dept, '', r.period]));
  aysSheet(X, wb, '未归期', oth, [14, 14, 22, 22, 12, 30]);
  X.writeFile(wb, `出愿期统计_${AYS.dom}.xlsx`);
}
// 年度总结附加表：专业 × 在籍人数 / 日语 N1 / 英语有成绩 / 计划书完成并批改（与学生档案、文书指导同源）
async function aysExportSummary() {
  const X = await aysXlsx(); if (!X) return;
  const done = new Set(AYS.docs.filter(d => d.reviewed_at || d.review_file_url || d.review_note).map(d => d.student_id));   // 计划书「第 N 版有批复」= 完成并批改
  const m = {};
  AYS.students.forEach(s => {
    if ((s.status || 'active') !== 'active' || !scopeStudent(s) || aysDomOfMajor(s.major) !== AYS.dom) return;
    const g = m[s.major || ''] = m[s.major || ''] || { n: 0, n1: 0, en: 0, plan: 0 };
    g.n++;
    if (typeof aeParseJlpt === 'function' && aeParseJlpt(s.japanese_score || '').jlpt === 'N1') g.n1++;
    if (/\d/.test(String(s.english_score || ''))) g.en++;
    if (done.has(s.id)) g.plan++;
  });
  const aoa = [['专业', '在籍人数', '日语 N1 人数', '英语有成绩人数', '计划书完成并批改人数']], tot = { n: 0, n1: 0, en: 0, plan: 0 };
  Object.keys(m).sort((a, b) => m[b].n - m[a].n).forEach(k => { const g = m[k]; aoa.push([aysMajorLabel(k), g.n, g.n1, g.en, g.plan]); Object.keys(tot).forEach(x => { tot[x] += g[x]; }); });
  aoa.push(['合计', tot.n, tot.n1, tot.en, tot.plan]);
  aoa.push([], ['口径：在籍 = 学生档案状态为 active；N1 = 日语成绩栏识别出 N1；英语有成绩 = 英语成绩栏含数字；计划书完成并批改 = 至少有一版计划书带批复']);
  const wb = X.utils.book_new(); aysSheet(X, wb, '专业情况', aoa, [24, 12, 14, 16, 22]);
  X.writeFile(wb, `年度总结附加表_${AYS.dom}.xlsx`);
}
