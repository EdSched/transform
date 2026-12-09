// ══════════════════════════════════
// admission-stats.js — 年度出愿 / 合格统计（夏季·冬季）+ 年度总结附加表
// 数据来源：student_school_plans（出愿日期 apply_date、状态）、admission_results（合格实绩，apply_season）、
//          students（专业、日语/英语成绩）、student_doc_versions（计划书批复）
// 口径（默认值，Sensis 可改，改下面 AYS_* 常量即可）：
//   出愿季按「标准化出愿日期」的月份：6–9 月 = 夏季；11–次年 1 月 = 冬季；其余 = 其他（人工确认，不猜）
//   年度 Y = 入学年度：Y 年 2 月 ～ Y+1 年 1 月的出愿算 Y 年度（夏 + 冬 = 同一个年度）
//   出愿 = 状态为「已出愿 / 合格 / 不合格」的志望校（只有志望、还没出愿的不算）；人数 = 去重学生，件数 = 志望校条数
// 依赖：shared/constants.js、shared/school-name.js、admin/results-admin.js（raFetchAllResults / raWriteChecked / raLoadLib）、admin/students.js（aeParseJlpt）
// 全局名字统一 ays / AYS 前缀
// ══════════════════════════════════
const AYS_APPLIED = ['applied', 'passed', 'failed_written', 'failed_interview', 'failed'];   // 算「已出愿」的志望校状态
const AYS_SUMMER = [6, 7, 8, 9];
const AYS_WINTER = [11, 12, 1];
const AYS_SEASON_NAME = { summer: '夏季', winter: '冬季', other: '其他 / 未归季' };
const AYS_PAGE = 30;
const AYS = { loaded: false, plans: [], students: [], results: [], docs: [], year: 0, dom: '大学院文科', open: '', list: null, lim: AYS_PAGE, otherOpen: false, undatedOpen: false, colOk: true, busy: false };
const AYS_ERA_YEAR = { new: 2026 };   // 合格实绩「年度」字段只有 new（2026–2027）/ hist（2022–2025）；hist 不能拆到具体年份

function aysEsc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }
function aysDomOfMajor(k) { return !k ? '' : (isMajorGroup(k) ? groupDomain(k) : (MAJOR_DOMAIN[k] || '')); }
function aysMajorLabel(k) { return k ? majorLabel(k) : '未填专业'; }
function aysSeasonOfMonth(m) { return AYS_SUMMER.includes(m) ? 'summer' : AYS_WINTER.includes(m) ? 'winter' : 'other'; }
// 'YYYY-MM-DD' → { season, year }（year = 入学年度：2 月起算）；没有日期 = null
function aysDateInfo(d) {
  const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = +m[1], mo = +m[2];
  return { season: aysSeasonOfMonth(mo), year: mo >= 2 ? y : y - 1 };
}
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
  AYS.colOk = !AYS.results.length || Object.prototype.hasOwnProperty.call(AYS.results[0], 'apply_season');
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
// plans：某学生的全部志望校；row：{univ, dept}。优先有出愿日期的
function aysMatchPlan(plans, univ, dept) {
  const sk = schoolKey(univ), dk = deptKey(dept);
  const same = (plans || []).filter(p => schoolKey(p.school_name) === sk);
  if (!same.length) return null;
  const pool = same.filter(p => deptKey(p.faculty) === dk);
  const cands = pool.length ? pool : (!dk ? same : same.filter(p => !deptKey(p.faculty)));
  if (!cands.length) return null;
  return cands.find(p => p.apply_date && AYS_APPLIED.includes(p.status)) || cands.find(p => p.apply_date) || null;
}
// 合格记录的出愿季：{ season: 'summer'|'winter'|'other', src: 'saved'|'plan'|'none', plan }
function aysResultSeason(r) {
  if (r.apply_season === '夏季') return { season: 'summer', src: 'saved' };
  if (r.apply_season === '冬季') return { season: 'winter', src: 'saved' };
  const sid = aysResultStudentId(r);
  if (sid) {
    const p = aysMatchPlan(AYS.plans.filter(x => x.student_id === sid), r.univ, r.dept);
    const info = p && aysDateInfo(p.apply_date);
    if (info) return { season: info.season, src: 'plan', plan: p, year: info.year };
  }
  return { season: 'other', src: 'none' };
}
// 录入合格时自动带出出愿季（results-admin.js 的 raSubmitForm 调用）：匹配不到返回 ''
async function aysAutoSeason(row) {
  try {
    if (!row || !row.student || !row.univ) return '';
    if (typeof raArRealName === 'function' && !raArRealName(row.student)) return '';
    const probe = await sb('/rest/v1/admission_results?select=apply_season&limit=1').catch(() => null);
    if (!Array.isArray(probe)) return '';   // 还没执行 SQL（没有 apply_season 列）
    const stus = await sb('/rest/v1/students?name=eq.' + encodeURIComponent(row.student.trim()) + '&select=id', 'GET', null, { cache: 'no-store' });
    if (!Array.isArray(stus) || stus.length !== 1) return '';
    const plans = await sb('/rest/v1/student_school_plans?student_id=eq.' + encodeURIComponent(stus[0].id) + '&select=school_name,faculty,status,apply_date', 'GET', null, { cache: 'no-store' });
    const p = aysMatchPlan(plans, row.univ, row.dept);
    const info = p && aysDateInfo(p.apply_date);
    return info && info.season !== 'other' ? AYS_SEASON_NAME[info.season] : '';
  } catch (e) { return ''; }
}

// ── 统计 ──
function aysCompute() {
  const Y = AYS.year, dom = AYS.dom;
  const stuMap = {}; AYS.students.forEach(s => { stuMap[s.id] = s; });
  const out = { summer: { apps: [], pass: [] }, winter: { apps: [], pass: [] }, other: { apps: [], pass: [] }, undated: [] };
  AYS.plans.forEach(p => {
    if (!AYS_APPLIED.includes(p.status)) return;
    const st = stuMap[p.student_id];
    if (!st || !scopeStudent(st) || aysDomOfMajor(st.major) !== dom) return;
    const date = aysPlanDate(p);   // 优先用已存的标准化出愿日期；老数据没有就从出愿期间原文临时推算（不写库）
    const rec = { key: aysPersonKey(p.student_id), name: st.name || p.student_name, major: st.major || '', school: p.school_name, dept: p.faculty || '', date, period: p.application_period || '', planId: p.id };
    const info = aysDateInfo(date);
    if (!info) { out.undated.push(rec); return; }
    if (info.year !== Y) return;
    out[info.season].apps.push(rec);
  });
  AYS.results.forEach(r => {
    const rdom = (r.our_major && aysDomOfMajor(r.our_major)) || pstTrackDomain('grad', r.track) || '';
    if (rdom !== dom) return;
    if (AYS_ERA_YEAR[r.era] !== Y) return;
    const ss = aysResultSeason(r);
    out[ss.season].pass.push({ key: aysPersonKey(aysResultStudentId(r) || r.student_id, r.student), name: r.student || '（未填）', major: r.our_major || '', school: r.univ, dept: r.dept || '', date: ss.plan ? ss.plan.apply_date : '', src: ss.src, id: r.id, saved: r.apply_season || '' });
  });
  // 合格的前提是出愿过：合格记录对应的学校如果志望校里没算到出愿（志望校没填 / 没日期），按合格记录补一条出愿，季同合格记录
  const sk = r => r.key + '|' + schoolKey(r.school) + '|' + deptKey(r.dept);
  const seen = new Set(aysAllOf(out, 'apps').map(sk));
  ['summer', 'winter', 'other'].forEach(k => out[k].pass.forEach(r => {
    const key = sk(r);
    if (seen.has(key)) return;
    seen.add(key);
    out[k].apps.push({ key: r.key, name: r.name, major: r.major, school: r.school, dept: r.dept, date: r.date, period: '', implied: true });
  }));
  out.undated = out.undated.filter(u => !seen.has(sk(u)));
  return out;
}
function aysPlanDate(p) {
  if (p.apply_date) return p.apply_date;
  return (typeof spApplyDate === 'function' && p.application_period) ? (spApplyDate(p.application_period, p.created_at || new Date()) || '') : '';
}
function aysPeople(list) { return new Set(list.map(x => x.key)).size; }
function aysAllOf(S, kind) { return [].concat(S.summer[kind], S.winter[kind], S.other[kind]); }

// ── 页面 ──
async function renderAdmissionStatsPage(mc) {
  mc.innerHTML = '<div class="loading">加载中…</div>';
  await aysLoad(true);
  if (!AYS.year) {
    const ys = aysYears(); AYS.year = ys.includes(2026) ? 2026 : ys[0];
    const ds = aysDomains(); if (!ds.includes(AYS.dom)) AYS.dom = ds[0] || '';
  }
  aysRender();
}
function aysYears() {
  const s = new Set([2026]);
  AYS.plans.forEach(p => { if (AYS_APPLIED.includes(p.status)) { const i = aysDateInfo(p.apply_date); if (i) s.add(i.year); } });
  return [...s].sort((a, b) => b - a);
}
function aysDomains() { return scopeDomainList().filter(d => /^大学院/.test(d)); }

function aysCardHtml(key, S) {
  const a = S[key].apps, p = S[key].pass, on = AYS.open === key;
  const nm = AYS_SEASON_NAME[key];
  return `<div onclick="aysOpen('${key}')" style="cursor:pointer;flex:1;min-width:200px;padding:12px 14px;border:1px solid ${on ? 'var(--accent)' : 'var(--border)'};border-radius:8px;background:${on ? '#faf5e6' : 'var(--surface,#fff)'}">
    <div style="font-size:12px;color:var(--text-3);margin-bottom:6px">${nm}${on ? '（已展开）' : '（点击看专业明细）'}</div>
    <div style="font-size:13px">出愿 <b style="font-size:20px">${aysPeople(a)}</b> 人 <span style="color:var(--text-3);font-size:11px">${a.length} 件</span></div>
    <div style="font-size:13px;margin-top:2px">合格 <b style="font-size:20px">${aysPeople(p)}</b> 人 <span style="color:var(--text-3);font-size:11px">${p.length} 件</span></div></div>`;
}
function aysRender() {
  const mc = document.getElementById('mainContent'); if (!mc) return;
  const S = aysCompute(); AYS.S = S;
  const sel = 'padding:5px 8px;border:1px solid var(--border);border-radius:4px;font-size:12px';
  const allA = aysAllOf(S, 'apps'), allP = aysAllOf(S, 'pass');
  const otherN = S.other.apps.length + S.other.pass.length;
  const yearEra = Object.keys(AYS_ERA_YEAR).find(k => AYS_ERA_YEAR[k] === AYS.year);
  let h = `<div style="max-width:1000px">
  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
    <b style="font-size:15px">年度出愿 / 合格统计</b>
    <select onchange="AYS.year=+this.value;AYS.open='';AYS.list=null;aysRender()" style="${sel}">${aysYears().map(y => `<option value="${y}" ${y === AYS.year ? 'selected' : ''}>${y}–${y + 1} 年度</option>`).join('')}</select>
    <select onchange="AYS.dom=this.value;AYS.open='';AYS.list=null;aysRender()" style="${sel}">${aysDomains().map(d => `<option ${d === AYS.dom ? 'selected' : ''}>${aysEsc(d)}</option>`).join('')}</select>
    <span style="flex:1"></span>
    <button class="btn btn-secondary" onclick="aysBackfillPreview()">按志望校回填出愿季</button>
    <button class="btn btn-secondary" onclick="aysExport()">导出 Excel</button>
    <button class="btn btn-secondary" onclick="aysExportSummary()">导出年度总结附加表</button>
  </div>
  <div style="font-size:11px;color:var(--text-3);line-height:1.6;margin-bottom:10px">
    口径：${AYS.year} 年度 = ${AYS.year} 年 2 月至 ${AYS.year + 1} 年 1 月的出愿。夏季 = 6–9 月，冬季 = 11 月–次年 1 月（按志望校的「标准化出愿日期」），其余月份归「其他」由人工确认。
    出愿 = 志望校状态为已出愿 / 合格 / 不合格（只有志望、还没出愿的不算；志望校没有标准化日期的，用出愿期间原文临时推算；有合格记录但志望校里没算到的，按合格记录补记为已出愿），人数 = 去重学生，件数 = 志望校条数；合格来自合格实绩${yearEra ? '' : '（合格实绩的「年度」只分 2026–2027 和 2022–2025，这个年度没有合格数据）'}，出愿季优先用记录里已存的值，没有就按「学生 + 大学 + 研究科」匹配该生志望校的出愿日期。范围：${aysEsc(AYS.dom)}。
  </div>`;
  if (!AYS.colOk) h += `<div style="padding:8px 12px;background:#fdecea;border:1px solid #e8b4ae;border-radius:6px;font-size:12px;margin-bottom:8px">合格实绩表还没有 apply_season 列（需要先执行 seed/admission_apply_season.sql），目前出愿季只按志望校匹配推算，不能手动指定、不能回填。</div>`;
  if (otherN || S.undated.length) h += `<div style="padding:8px 12px;background:#fff7e0;border:1px solid #e8d9a8;border-radius:6px;font-size:12px;margin-bottom:8px">有 ${otherN} 条记录不在夏 / 冬季（或没匹配到志望校）${S.undated.length ? `，另有 ${S.undated.length} 条已出愿的志望校没有出愿日期（不在任何年度里）` : ''}，请在下面「其他 / 未归季」里人工确认。</div>`;
  h += `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">${aysCardHtml('summer', S)}${aysCardHtml('winter', S)}${aysCardHtml('other', S)}
    <div style="flex:1;min-width:200px;padding:12px 14px;border:1px solid var(--border);border-radius:8px;background:#f7f5f0">
      <div style="font-size:12px;color:var(--text-3);margin-bottom:6px">全年合计（夏 + 冬 + 其他）</div>
      <div style="font-size:13px">出愿 <b style="font-size:20px">${aysPeople(allA)}</b> 人 <span style="color:var(--text-3);font-size:11px">${allA.length} 件</span></div>
      <div style="font-size:13px;margin-top:2px">合格 <b style="font-size:20px">${aysPeople(allP)}</b> 人 <span style="color:var(--text-3);font-size:11px">${allP.length} 件</span></div>
      <div style="font-size:10px;color:var(--text-3);margin-top:4px">同一人夏冬都出愿 / 合格只算 1 人，所以人数合计可能小于各季之和；件数一定相等</div></div></div>`;
  if (AYS.open && AYS.open !== 'other') h += aysDetailHtml(AYS.open, S);
  if (AYS.list) h += aysListHtml(S);
  h += aysOtherHtml(S);
  h += '</div>';
  mc.innerHTML = h;
}
function aysOpen(k) { AYS.open = AYS.open === k ? '' : k; AYS.list = null; AYS.lim = AYS_PAGE; if (k === 'other') AYS.otherOpen = AYS.open === 'other'; aysRender(); }

// 专业明细表：专业 × 出愿人数 × 合格人数 × 合格率
function aysByMajor(S, key) {
  const m = {};
  S[key].apps.forEach(r => { (m[r.major] = m[r.major] || { a: [], p: [] }).a.push(r); });
  S[key].pass.forEach(r => { (m[r.major] = m[r.major] || { a: [], p: [] }).p.push(r); });
  return m;
}
function aysDetailHtml(key, S) {
  const m = aysByMajor(S, key), ks = Object.keys(m).sort((a, b) => aysPeople(m[b].a) - aysPeople(m[a].a));
  const th = 'text-align:left;padding:5px 8px;border-bottom:1px solid var(--border);font-size:11px;color:var(--text-3)';
  const td = 'padding:5px 8px;border-bottom:1px solid var(--border-light,#eee);font-size:12px';
  const num = (n, k, kind, mj) => n ? `<a href="javascript:void(0)" onclick="aysShowList('${k}','${kind}','${aysEsc(mj)}')" style="color:var(--accent);font-weight:600">${n}</a>` : '0';
  let rows = ks.map(mj => {
    const a = aysPeople(m[mj].a), p = aysPeople(m[mj].p);
    return `<tr><td style="${td}">${aysEsc(aysMajorLabel(mj))}</td><td style="${td}">${num(a, key, 'apps', mj)} 人</td><td style="${td}">${num(p, key, 'pass', mj)} 人</td>
      <td style="${td}">${a ? (p / a * 100).toFixed(1) + '%' : '—'} <span style="color:var(--text-3);font-size:10px">（合格 ${p} ÷ 出愿 ${a}）</span></td></tr>`;
  }).join('');
  const A = aysPeople(S[key].apps), P = aysPeople(S[key].pass);
  rows += `<tr style="background:#f7f5f0;font-weight:600"><td style="${td}">合计</td><td style="${td}">${num(A, key, 'apps', '*')} 人</td><td style="${td}">${num(P, key, 'pass', '*')} 人</td><td style="${td}">${A ? (P / A * 100).toFixed(1) + '%' : '—'} <span style="color:var(--text-3);font-size:10px">（${P} ÷ ${A}）</span></td></tr>`;
  return `<div style="margin-bottom:12px"><div style="font-size:12px;font-weight:600;margin-bottom:4px">${AYS_SEASON_NAME[key]}：按专业（专业取学生档案；合格取本校在籍专业）</div>
    <table style="border-collapse:collapse;width:100%"><tr><th style="${th}">专业</th><th style="${th}">出愿人数</th><th style="${th}">合格人数</th><th style="${th}">合格率</th></tr>${rows || `<tr><td colspan="4" style="${td};color:var(--text-3)">没有数据</td></tr>`}</table></div>`;
}

// 名单：最多 30 条，其余「加载更多」
function aysShowList(season, kind, major) { AYS.list = { season, kind, major }; AYS.lim = AYS_PAGE; aysRender(); const el = document.getElementById('ays-list'); if (el) el.scrollIntoView({ block: 'nearest' }); }
function aysListRows(S) {
  const L = AYS.list; if (!L) return [];
  return S[L.season][L.kind].filter(r => L.major === '*' || (r.major || '') === L.major);
}
function aysListHtml(S) {
  const L = AYS.list, rows = aysListRows(S);
  const th = 'text-align:left;padding:4px 8px;border-bottom:1px solid var(--border);font-size:11px;color:var(--text-3)';
  const td = 'padding:4px 8px;border-bottom:1px solid var(--border-light,#eee);font-size:12px';
  const shown = rows.slice(0, AYS.lim);
  const ppl = aysPeople(rows);
  return `<div id="ays-list" style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:12px;background:var(--surface,#fff)">
    <div style="display:flex;align-items:center;margin-bottom:6px"><b style="font-size:12px">${AYS_SEASON_NAME[L.season]} · ${L.kind === 'apps' ? '出愿' : '合格'}名单 · ${L.major === '*' ? '全部专业' : aysEsc(aysMajorLabel(L.major))}（${ppl} 人 / ${rows.length} 件）</b>
      <span style="flex:1"></span><a href="javascript:void(0)" onclick="AYS.list=null;aysRender()" style="font-size:12px">收起</a></div>
    <table style="border-collapse:collapse;width:100%"><tr><th style="${th}">学生</th><th style="${th}">学校</th><th style="${th}">研究科</th><th style="${th}">出愿日期</th></tr>
    ${shown.map(r => `<tr><td style="${td}">${aysEsc(r.name)}</td><td style="${td}">${aysEsc(r.school)}</td><td style="${td}">${aysEsc(r.dept)}</td><td style="${td}">${aysEsc(r.date || '—')}</td></tr>`).join('')}</table>
    ${rows.length > shown.length ? `<div style="text-align:center;margin-top:6px"><a href="javascript:void(0)" onclick="AYS.lim+=AYS_PAGE;aysRender()" style="font-size:12px">加载更多（还有 ${rows.length - shown.length} 条）</a></div>` : ''}</div>`;
}

// 「其他 / 未归季」：需要人工确认的记录
function aysOtherHtml(S) {
  const o = S.other, n = o.apps.length + o.pass.length;
  const th = 'text-align:left;padding:4px 8px;border-bottom:1px solid var(--border);font-size:11px;color:var(--text-3)';
  const td = 'padding:4px 8px;border-bottom:1px solid var(--border-light,#eee);font-size:12px';
  let h = `<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:12px">
    <div style="cursor:pointer;font-size:12px;font-weight:600" onclick="AYS.otherOpen=!AYS.otherOpen;aysRender()">其他 / 未归季（${n} 条${S.undated.length ? `，另有 ${S.undated.length} 条无出愿日期` : ''}）${AYS.otherOpen ? ' ▾' : ' ▸'}</div>`;
  if (AYS.otherOpen) {
    const lim = AYS.lim;
    h += `<div style="font-size:11px;color:var(--text-3);margin:6px 0">合格记录没匹配到志望校 / 志望校出愿日期不在夏冬季时列在这里；选「夏季」或「冬季」会写进该合格记录的出愿季（不覆盖志望校）。</div>`;
    h += `<div style="font-size:12px;font-weight:600;margin:6px 0 2px">合格记录（${o.pass.length}）</div><table style="border-collapse:collapse;width:100%"><tr><th style="${th}">学生</th><th style="${th}">学校</th><th style="${th}">研究科</th><th style="${th}">指定出愿季</th></tr>
      ${o.pass.slice(0, lim).map(r => `<tr><td style="${td}">${aysEsc(r.name)}</td><td style="${td}">${aysEsc(r.school)}</td><td style="${td}">${aysEsc(r.dept)}</td>
        <td style="${td}"><select onchange="aysSetSeason('${aysEsc(r.id)}',this.value,this)" style="font-size:11px;padding:2px 4px"><option value="">未指定</option><option>夏季</option><option>冬季</option></select></td></tr>`).join('')}</table>
      ${o.pass.length > lim ? `<div style="text-align:center;margin-top:4px"><a href="javascript:void(0)" onclick="AYS.lim+=AYS_PAGE;aysRender()" style="font-size:12px">加载更多（还有 ${o.pass.length - lim} 条）</a></div>` : ''}`;
    h += `<div style="font-size:12px;font-weight:600;margin:10px 0 2px">出愿志望校：月份不在夏冬季（${o.apps.length}）</div><table style="border-collapse:collapse;width:100%"><tr><th style="${th}">学生</th><th style="${th}">学校</th><th style="${th}">研究科</th><th style="${th}">出愿日期</th><th style="${th}">出愿期间原文</th></tr>
      ${o.apps.slice(0, lim).map(r => `<tr><td style="${td}">${aysEsc(r.name)}</td><td style="${td}">${aysEsc(r.school)}</td><td style="${td}">${aysEsc(r.dept)}</td><td style="${td}">${aysEsc(r.date)}</td><td style="${td}">${aysEsc(r.period)}</td></tr>`).join('')}</table>
      ${o.apps.length > lim ? `<div style="text-align:center;margin-top:4px"><a href="javascript:void(0)" onclick="AYS.lim+=AYS_PAGE;aysRender()" style="font-size:12px">加载更多（还有 ${o.apps.length - lim} 条）</a></div>` : ''}`;
    if (S.undated.length) h += `<div style="font-size:12px;font-weight:600;margin:10px 0 2px">已出愿但没有出愿日期（${S.undated.length}，到志望校里补出愿日期后才会进年度）</div><table style="border-collapse:collapse;width:100%"><tr><th style="${th}">学生</th><th style="${th}">学校</th><th style="${th}">研究科</th><th style="${th}">出愿期间原文</th></tr>
      ${S.undated.slice(0, lim).map(r => `<tr><td style="${td}">${aysEsc(r.name)}</td><td style="${td}">${aysEsc(r.school)}</td><td style="${td}">${aysEsc(r.dept)}</td><td style="${td}">${aysEsc(r.period)}</td></tr>`).join('')}</table>
      ${S.undated.length > lim ? '<div style="font-size:11px;color:var(--text-3);margin-top:4px">只显示前 ' + lim + ' 条，导出 Excel 可看全部</div>' : ''}`;
  }
  return h + '</div>';
}
async function aysSetSeason(id, val, el) {
  if (!val) return;
  if (!AYS.colOk) { alert('请先执行 seed/admission_apply_season.sql（给合格实绩表加 apply_season 列）'); el.value = ''; return; }
  try {
    const got = await raWriteChecked('admission_results', `id=eq.${encodeURIComponent(id)}`, 'PATCH', { apply_season: val });
    if (!got.length) throw new Error('没有改到任何行（可能没有权限）');
    const r = AYS.results.find(x => String(x.id) === String(id)); if (r) r.apply_season = val;
    aysRender();
  } catch (e) { alert('保存失败：' + (e.message || e)); el.value = ''; }
}

// ── 按志望校批量回填：先预览，确认后才写；不覆盖已有值 ──
function aysBackfillPlan() {
  const res = { write: [], noPlan: [], otherMonth: [], has: 0 };
  AYS.results.forEach(r => {
    if (r.apply_season) { res.has++; return; }
    const sid = aysResultStudentId(r), p = sid && aysMatchPlan(AYS.plans.filter(x => x.student_id === sid), r.univ, r.dept), info = p && aysDateInfo(p.apply_date);
    if (!info) res.noPlan.push(r); else if (info.season === 'other') res.otherMonth.push(r); else res.write.push({ r, season: AYS_SEASON_NAME[info.season] });
  });
  return res;
}
function aysBackfillPreview() {
  if (!AYS.colOk) { alert('请先执行 seed/admission_apply_season.sql（给合格实绩表加 apply_season 列）'); return; }
  const b = aysBackfillPlan();
  let box = document.getElementById('ays-bf'); if (box) box.remove();
  box = document.createElement('div'); box.id = 'ays-bf';
  box.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center';
  box.innerHTML = `<div style="background:#fff;border-radius:8px;padding:18px 20px;max-width:420px;font-size:13px;line-height:1.8">
    <b>回填预览（合格实绩，全部年度）</b><br>
    匹配到志望校、可写入：<b>${b.write.length}</b> 条（夏季 ${b.write.filter(x => x.season === '夏季').length} / 冬季 ${b.write.filter(x => x.season === '冬季').length}）<br>
    匹配不到志望校 / 志望校没有出愿日期：<b>${b.noPlan.length}</b> 条（留空，由人手选）<br>
    匹配到但出愿月份不在夏冬季：<b>${b.otherMonth.length}</b> 条（留空，人工确认）<br>
    已有出愿季、不覆盖：<b>${b.has}</b> 条<br>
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
    const { r, season } = b.write[i];
    try {
      const got = await raWriteChecked('admission_results', `id=eq.${encodeURIComponent(r.id)}&apply_season=is.null`, 'PATCH', { apply_season: season });   // is.null：不覆盖已有值
      if (got.length) { ok++; r.apply_season = season; } else fail++;
    } catch (e) { fail++; }
  }
  AYS.busy = false;
  document.getElementById('ays-bf').remove();
  alert(`回填完成：写入 ${ok} 条${fail ? `，${fail} 条没写成（可能没有权限或已被别人填了）` : ''}`);
  aysRender();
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
  const S = aysCompute(), wb = X.utils.book_new(), Y = AYS.year;
  const rate = (p, a) => a ? Math.round(p / a * 1000) / 10 + '%' : '—';
  const sum = [[`${Y}–${Y + 1} 年度 出愿 / 合格统计（${AYS.dom}）`], ['口径', '出愿季按标准化出愿日期：6–9月夏季，11–次年1月冬季，其余为其他；出愿 = 已出愿/合格/不合格的志望校；人数去重学生'], [],
    ['', '出愿人数', '出愿件数', '合格人数', '合格件数', '合格率（合格人数÷出愿人数）']];
  ['summer', 'winter', 'other'].forEach(k => { const a = S[k].apps, p = S[k].pass; sum.push([AYS_SEASON_NAME[k], aysPeople(a), a.length, aysPeople(p), p.length, rate(aysPeople(p), aysPeople(a))]); });
  const A = aysAllOf(S, 'apps'), P = aysAllOf(S, 'pass');
  sum.push(['全年合计', aysPeople(A), A.length, aysPeople(P), P.length, rate(aysPeople(P), aysPeople(A))]);
  sum.push([], ['另：已出愿但没有出愿日期（不在任何年度内）', S.undated.length]);
  aysSheet(X, wb, '汇总', sum, [30, 12, 12, 12, 12, 26]);
  ['summer', 'winter', 'other'].forEach(k => {
    const m = aysByMajor(S, k), aoa = [['专业', '出愿人数', '出愿件数', '合格人数', '合格件数', '合格率']];
    Object.keys(m).sort((a, b) => aysPeople(m[b].a) - aysPeople(m[a].a)).forEach(mj => aoa.push([aysMajorLabel(mj), aysPeople(m[mj].a), m[mj].a.length, aysPeople(m[mj].p), m[mj].p.length, rate(aysPeople(m[mj].p), aysPeople(m[mj].a))]));
    aysSheet(X, wb, AYS_SEASON_NAME[k].slice(0, 2) + '专业明细', aoa, [24, 10, 10, 10, 10, 10]);
  });
  const list = (kind) => { const aoa = [['季', '学生', '专业', '学校', '研究科', '出愿日期', kind === 'pass' ? '出愿季来源' : '']]; ['summer', 'winter', 'other'].forEach(k => S[k][kind].forEach(r => aoa.push([AYS_SEASON_NAME[k], r.name, aysMajorLabel(r.major), r.school, r.dept, r.date, kind === 'pass' ? ({ saved: '记录里已存', plan: '志望校推算', none: '未匹配' })[r.src] : '']))); return aoa; };
  aysSheet(X, wb, '名单-出愿', list('apps'), [8, 14, 16, 22, 22, 12, 4]);
  aysSheet(X, wb, '名单-合格', list('pass'), [8, 14, 16, 22, 22, 12, 12]);
  const oth = [['类型', '学生', '学校', '研究科', '出愿日期', '出愿期间原文']];
  S.other.pass.forEach(r => oth.push(['合格·未归季', r.name, r.school, r.dept, '', '']));
  S.other.apps.forEach(r => oth.push(['出愿·其他月份', r.name, r.school, r.dept, r.date, r.period]));
  S.undated.forEach(r => oth.push(['出愿·无日期', r.name, r.school, r.dept, '', r.period]));
  aysSheet(X, wb, '其他-未归季', oth, [14, 14, 22, 22, 12, 30]);
  X.writeFile(wb, `年度出愿合格统计_${Y}_${AYS.dom}.xlsx`);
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
