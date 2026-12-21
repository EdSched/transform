// 全站列表分页：一次显示条数 / 「加载更多」每次增加条数（只管页面显示，不管分批读写数据库）
const LIST_PAGE = 30;
// 本地日期 → 'YYYY-MM-DD'（不经过 UTC）
// 返回 ym('YYYY-MM') 的下个月 1 号，用于「小于下月1号」代替写死 -31
function ymNextFirst(ym){ const [y,m]=String(ym).split('-').map(Number); return m>=12 ? (y+1)+'-01-01' : y+'-'+String(m+1).padStart(2,'0')+'-01'; }
function localDateStr(d){ d = d || new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
// 学生开始算出席 / 作业的日期（YYYY-MM-DD），取档案「报名时间」signup_date（自由文本：2026-07-12 / 2026/7/12 / 2026年7月12日 / 2026年7月 / 2026.7）
// 只有年月 = 当月 1 日；空或解析不了 = ''（不限，所有课次照常算）
// 优先级：手动设定的正式上课日 formal_start_date > 报名日 signup_date（签约时间与报名时间共用这一栏）> 没有（= 所有课次照常算）
function studentStartDate(s) {
  const fs = String((s && s.formal_start_date) || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(fs)) return fs;
  return studentSignupDate(s);
}
// 起算日和来源：{ date, source: 'manual' | 'signup' | '' }
function studentStartInfo(s) {
  const fs = String((s && s.formal_start_date) || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(fs)) return { date: fs, source: 'manual' };
  const d = studentSignupDate(s);
  return d ? { date: d, source: 'signup' } : { date: '', source: '' };
}
function studentSignupDate(s) {
  const str = String((s && s.signup_date) || '');
  let m = /(\d{2,4})\s*年\s*(\d{1,2})\s*月\s*(?:(\d{1,2})\s*[日号])?/.exec(str);
  if (!m) m = /(\d{4})\s*[\-\/\.]\s*(\d{1,2})(?:\s*[\-\/\.]\s*(\d{1,2}))?/.exec(str);
  if (!m) return '';
  let y = +m[1]; if (y < 100) y += 2000;
  const mo = +m[2];
  let d = m[3] ? +m[3] : 1;
  if (mo < 1 || mo > 12) return '';
  if (d < 1 || d > 31) d = 1;
  return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}
// 这节课对该学生适用吗：没有开始日，或课次日期 ≥ 开始日
function sessionCountsFor(s, sessionDate) {
  const st = studentStartDate(s);
  return !st || String(sessionDate || '') >= st;
}
// 「x月x日报名」小字：有报名日且晚于这一期第一次课（firstDate）才返回，否则 ''
function signupNote(s, firstDate) {
  const st = studentStartDate(s);
  if (!st || !firstDate || st <= String(firstDate)) return '';
  return (+st.slice(5, 7)) + '月' + (+st.slice(8, 10)) + '日报名';
}

// ── 专业常量 ──
// MAJORS 初始包含5个核心专业（写死，保证数据库未加载完成前页面也能正常显示）
// 数据库 majors 表中的内容会在 loadMajorsFromDB() 后合并进来，不会覆盖/删除这5个核心专业
let MAJORS = {
  keiei: '経営学',
  keizai: '経済学',
  shakai: '社会学',
  shinpan: '新闻传播学',
  fukushi: '社会福祉学',
  shakai_group: '社会人文',
};
// ── 专业分组（领域 → 分组 → 专业）──
// 数据来自 DB：major_groups（分组本身）+ majors.group_key（专业挂在哪个分组）；loadMajorsFromDB() 读取后原地更新下面三个对象。
// 数据库读不到时保留这里写死的「社会人文」，页面照常工作。分组 key 也会被存进别的表（课程专业、课表发布对象、老师负责专业……），不能改。
//   MAJOR_GROUPS      ：分组 key → 组内专业 key 数组
//   MAJOR_GROUP_LABEL ：分组 key → 名称
//   MAJOR_GROUP_DOMAIN：分组 key → 所属领域
// SHAKAI_GROUP 是 MAJOR_GROUPS.shakai_group 的别名（同一个数组，兼容旧代码），新代码请用 groupMajors('shakai_group')。
const SHAKAI_GROUP = ['shakai', 'shinpan', 'fukushi'];
const MAJOR_GROUPS = { shakai_group: SHAKAI_GROUP };
const MAJOR_GROUP_LABEL = { shakai_group: '社会人文' };
const MAJOR_GROUP_DOMAIN = { shakai_group: '大学院文科' };
function isMajorGroup(key) { return !!key && Object.prototype.hasOwnProperty.call(MAJOR_GROUPS, key); }
// 分组 → 组内专业 key（不是分组返回 []）
function groupMajors(key) { return isMajorGroup(key) ? MAJOR_GROUPS[key] : []; }
// 专业 → 所属分组 key（不在任何分组返回 ''）
function groupOf(majorKey) { return Object.keys(MAJOR_GROUPS).find(g => MAJOR_GROUPS[g].includes(majorKey)) || ''; }
function groupLabel(key) { return MAJOR_GROUP_LABEL[key] || MAJORS[key] || key || ''; }
// 分组所属领域
function groupDomain(key) { return MAJOR_GROUP_DOMAIN[key] || ''; }
// 专业或分组所属领域（分组用 major_groups.domain）
function keyDomain(key) { return MAJOR_DOMAIN[key] || MAJOR_GROUP_DOMAIN[key] || ''; }
// 分组展开成真实专业 key；不是分组返回 [自身]
function expandGroupKey(key) { return isMajorGroup(key) ? MAJOR_GROUPS[key] : [key]; }
// 专业列表（可含分组 key）是否覆盖 key：key 是专业 → 列表里有它，或有它所在的分组；key 是分组 → 列表里有这个分组，或有组内任一专业
function majorListHas(list, key) {
  const l = Array.isArray(list) ? list : [];
  if (!key) return false;
  if (l.includes(key)) return true;
  if (isMajorGroup(key)) return MAJOR_GROUPS[key].some(m => l.includes(m));
  return l.some(g => isMajorGroup(g) && MAJOR_GROUPS[g].includes(key));
}
// 一组 key（可含分组）展开成真实专业 key，去重
function expandGroupKeys(keys) { const out = []; (keys || []).forEach(k => expandGroupKey(k).forEach(x => { if (x && !out.includes(x)) out.push(x); })); return out; }

// ── 领域（domain）对照 ──
// 领域中文 ↔ 罗马音代码。中枢台卡片、访问钥匙标识都从这里读，统一来源避免不一致。
// 领域不常变；如需增删领域，改这一处即可。
const DOMAINS = [
  { code: 'daigakuin_bunka',   label: '大学院文科' },
  { code: 'daigakuin_rika',    label: '大学院理科' },
  { code: 'daigakuin_bijutsu', label: '大学院美术' },
  { code: 'gakubu_bunka',      label: '学部文科' },
  { code: 'gakubu_rika',       label: '学部理科' },
  { code: 'gakubu_bijutsu',    label: '学部美术' },
  { code: 'gengo',             label: '语言' },
];
// 领域中文 → 代码
function domainCode(label){ const d=DOMAINS.find(x=>x.label===label); return d?d.code:''; }
// 代码 → 领域中文
function domainLabel(code){ const d=DOMAINS.find(x=>x.code===code); return d?d.label:''; }

// ── 领域（domain）视角 ──
// CURRENT_DOMAIN：当前登录视角所在的领域。''（空）或 'all' 表示总览（admin 看全部）。
// 领域负责人登录后会被锁定为某个具体领域（如「大学院理科」）。
let CURRENT_DOMAIN = '';
// CURRENT_MAJOR：专业锁。空=不锁（看整个领域）；有值=锁定到某专业（专业钥匙用户）。
// 与 CURRENT_DOMAIN 并列的全局锁，任何页面需要时按它过滤即可（先课程页，以后可扩展）。
let CURRENT_MAJOR = '';

// ── 访问范围 VIEW_SCOPE（访问链接可以组合：多个完整领域 + 单独专业 + 班级，三部分取并集）──
//  domains ：完整领域——这个领域的所有东西都能看到（含没有专业的东西）
//  majors  ：单独专业（可跨领域）——只看到这些专业的东西，没有专业的东西不显示
//  classIds：班级——只看到属于这些班级的东西（班级成员学生、按班级编入的课程）
// 三个都空 = 总览（管理员）。管理员自己在中枢切换视角时：选一个领域 → domains=[它]；总览 → 全空。
// 所有页面请调用下面的 scope* 函数，不要再各自比较 CURRENT_DOMAIN 字符串。
// CURRENT_DOMAIN / CURRENT_MAJOR 仍保留（兼容旧代码）：
//   范围正好是一个完整领域 → CURRENT_DOMAIN = 该领域；正好是一个专业 → CURRENT_DOMAIN = 该专业所属领域、CURRENT_MAJOR = 该专业；
//   总览 → 'all'；其他任何组合 → CURRENT_DOMAIN = 'multi'（这时凡是比较 CURRENT_DOMAIN 的地方都必须改用 scope* 函数）
let VIEW_SCOPE = { domains: [], majors: [], classIds: [] };
function setViewScope(sc) {
  const uniq = a => [...new Set((a || []).map(String).filter(Boolean))];
  VIEW_SCOPE = { domains: uniq(sc && sc.domains), majors: uniq(sc && sc.majors), classIds: uniq(sc && sc.classIds) };
  const { domains, majors, classIds } = VIEW_SCOPE;
  CURRENT_MAJOR = '';
  if (!domains.length && !majors.length && !classIds.length) CURRENT_DOMAIN = 'all';
  else if (domains.length === 1 && !majors.length && !classIds.length) CURRENT_DOMAIN = domains[0];
  else if (!domains.length && majors.length === 1 && !classIds.length) {
    CURRENT_MAJOR = majors[0];
    CURRENT_DOMAIN = MAJOR_DOMAIN[majors[0]] || (sc && sc.domainHint) || 'multi';   // 旧的专业链接：领域 = 该专业所属领域
  } else CURRENT_DOMAIN = 'multi';
  return VIEW_SCOPE;
}
// 当前是不是「正好一个领域」的视角：是则返回该领域名；总览 / 组合范围（'multi'）返回 ''。
// 原来写成 `CURRENT_DOMAIN && CURRENT_DOMAIN !== 'all' ? CURRENT_DOMAIN : ''` 的地方都改用它（'multi' 不是领域名）
function viewLockDomain() { return (CURRENT_DOMAIN && CURRENT_DOMAIN !== 'all' && CURRENT_DOMAIN !== 'multi') ? CURRENT_DOMAIN : ''; }
// 总览（没有范围限制）
function scopeAll() { return !VIEW_SCOPE.domains.length && !VIEW_SCOPE.majors.length && !VIEW_SCOPE.classIds.length; }
// 这个领域是不是「完整选中」
function scopeHasDomain(dom) { return !!dom && VIEW_SCOPE.domains.includes(dom); }
// 专业在范围内 = 所属领域完整选中，或这个专业被单独选中；分组代码（社会人文）按成员展开
function scopeMajor(key) {
  if (scopeAll()) return true;
  if (!key) return false;
  if (isMajorGroup(key)) return VIEW_SCOPE.majors.includes(key) || scopeHasDomain(groupDomain(key)) || MAJOR_GROUPS[key].some(scopeMajor);
  // 范围里选了分组 = 组内所有专业（以后组里新加的专业自动算在内）
  return scopeHasDomain(MAJOR_DOMAIN[key]) || VIEW_SCOPE.majors.includes(key) || VIEW_SCOPE.majors.some(m => isMajorGroup(m) && MAJOR_GROUPS[m].includes(key));
}
// 课程在范围内 = 领域完整选中；或任一专业在范围内；或 class_ids 和范围班级有交集
function scopeCourse(c) {
  if (scopeAll()) return true;
  if (!c) return false;
  if (c.domain && scopeHasDomain(c.domain)) return true;
  const ms = Array.isArray(c.major) ? c.major : (c.major ? [c.major] : []);
  if (ms.some(scopeMajor)) return true;
  return VIEW_SCOPE.classIds.length > 0 && courseClassIds(c).some(id => VIEW_SCOPE.classIds.includes(id));
}
// 学生来源（学生档案「来源」下拉 / 老师端来源筛选 / 老师的学生来源限制共用）
// 学生来源：写死值是兜底；loadAppOptions() 读 app_options 后原地覆盖（保持其他文件里的引用有效）。
// STUDENT_SOURCES = 只含启用的（选择用）；STUDENT_SOURCES_ALL = 含已停用的（筛选 / 显示已有数据用）
let STUDENT_SOURCES = ['唯新', '新世界', '校内塾', '杭州校'];
let STUDENT_SOURCES_ALL = STUDENT_SOURCES.slice();
// 来源是否允许：sources 为空 = 不限；否则学生来源必须在里面（没填来源的学生，有来源限制时看不到）
function sourceAllowed(student, sources) {
  if (!Array.isArray(sources) || !sources.length) return true;
  return !!student && sources.includes(student.source);
}
// 管理模式（老师身份进管理端）下当前老师的学生来源限制；管理员 / 访问链接 = 空（不限）
function mgrSources() {
  const a = typeof ACCESS_KEY !== 'undefined' ? ACCESS_KEY : null;
  return (a && a._asTeacher && Array.isArray(a._asTeacher.sources)) ? a._asTeacher.sources : [];
}
// 学生在范围内 = 主专业 / 附加专业任一在范围内；或学生班级和范围班级有交集；并且满足管理模式老师的来源限制
function scopeStudent(st) {
  if (st && !sourceAllowed(st, mgrSources())) return false;
  if (scopeAll()) return true;
  if (!st) return false;
  const ms = [st.major, ...(Array.isArray(st.extra_majors) ? st.extra_majors : [])].filter(Boolean);
  if (ms.some(scopeMajor)) return true;
  return VIEW_SCOPE.classIds.length > 0 && studentClassIds(st).some(id => VIEW_SCOPE.classIds.includes(id));
}
// 给「没有专业的东西」用（通用宣传、价目、班级列表、无专业课程等）：只有完整领域选中才算
function scopeDomainOnly(dom) { return scopeAll() || scopeHasDomain(dom); }
// 班级在范围内：所属领域完整选中，或班级被单独选中
function scopeClass(cls) {
  if (scopeAll()) return true;
  if (!cls) return false;
  return scopeHasDomain(cls.domain) || VIEW_SCOPE.classIds.includes(String(cls.id));
}
// 范围涉及的领域（完整领域 + 单独专业 / 班级所属的领域），按 DOMAINS 顺序；下拉框用
function scopeDomainList() {
  const order = DOMAINS.map(d => d.label);
  if (scopeAll()) return order.slice();
  const set = new Set(VIEW_SCOPE.domains);
  VIEW_SCOPE.majors.forEach(m => { const d = isMajorGroup(m) ? (groupDomain(m) || MAJOR_DOMAIN[MAJOR_GROUPS[m][0]]) : MAJOR_DOMAIN[m]; if (d) set.add(d); });
  VIEW_SCOPE.classIds.forEach(id => { const c = (typeof classById === 'function') ? classById(id) : null; if (c && c.domain) set.add(c.domain); });
  return [...set].sort((a, b) => { const ia = order.indexOf(a), ib = order.indexOf(b); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); });
}
// 某个领域下，范围内可选的专业：领域完整选中 = 该领域全部专业；否则只有被单独选中的专业
function scopeMajorsIn(dom) {
  const all = (typeof allMajorKeys === 'function' ? allMajorKeys() : Object.keys(MAJORS)).filter(k => MAJOR_DOMAIN[k] === dom);
  return scopeAll() || scopeHasDomain(dom) ? all : all.filter(k => VIEW_SCOPE.majors.includes(k) || VIEW_SCOPE.majors.some(m => isMajorGroup(m) && MAJOR_GROUPS[m].includes(k)));
}
// 当前视角是不是「只有学部美术」（课程页的期数按月、导出月课表用美术 logo 等）
function viewIsArt() { if (scopeAll()) return false; const ds = scopeDomainList(); return ds.length > 0 && ds.every(isGakubuArtDomain); }
// 范围摘要（顶栏 / 链接列表）：大学院美术 ＋ 表象文化 ＋ 班级：纯艺设计班
function scopeSummary(sc, opts) {
  sc = sc || VIEW_SCOPE;
  const parts = [];
  (sc.domains || []).forEach(d => parts.push(d));
  (sc.majors || []).forEach(m => parts.push(MAJORS[m] || m));
  (sc.classIds || []).forEach(id => { const c = (typeof classById === 'function') ? classById(id) : null; parts.push(c ? c.name : id); });
  if (!parts.length) return (opts && opts.emptyText) || '总览·全部领域';
  return parts.join(' ＋ ');
}
// MAJOR_DOMAIN：专业 key → 所属领域。
// 初始给 5 个写死的核心专业兜底 domain（都属大学院文科），保证 DB 未加载完/加载失败时领域也不错位；
// loadMajorsFromDB() 会用 DB majors.domain 覆盖/补充，日常修改一律走 DB，此处不锁死。
let MAJOR_DOMAIN = {
  keiei: '大学院文科',
  keizai: '大学院文科',
  shakai: '大学院文科',
  shinpan: '大学院文科',
  fukushi: '大学院文科',
};
// 判断某专业是否属于当前视角领域（总览时永远 true）
function majorInCurrentDomain(key) {
  return scopeMajor(key);   // 领域完整选中，或该专业被单独选中（总览时永远 true）
}
// 学部判定：专业所属领域标签以「学部」开头（MAJOR_DOMAIN 由 DB 加载），兜底看 major key 前缀 gakubu_
// 学部学生的「计划书」= 志望理由书（按志望校逐校写），与大学院的研究计划书区分
function isGakubuMajor(key) {
  const k = key || '';
  const dom = (typeof MAJOR_DOMAIN !== 'undefined' && MAJOR_DOMAIN[k]) || '';
  if (dom) return dom.indexOf('学部') === 0;
  return /^gakubu_/.test(k);
}
function isGakubuStudent(stu) {
  return !!stu && isGakubuMajor(stu.major);
}

// ── 学部 · 志望理由书：三部分框架 + 展示（学生填写页、老师端、admin 共用）──
const RIYU_SECTIONS = [
  { k:'motive', label:'入学を志望する動機', hint:'・「なぜこの学校・学部学科コースに入りたいのか」「入学を志望したきっかけ」を明確に伝えましょう。\n・高校までに取り組んだことや自分の考え、志向などをもとに、その根拠をしっかり示しましょう。' },
  { k:'will',   label:'入学を志望する意志', hint:'・「この学校・学部学科コースのどこが魅力なのか」「入学後にやりたいこと、身につけたいこと」を伝えましょう。\n・志望する分野や学問への理解度が深いことをアピールしましょう。' },
  { k:'vision', label:'卒業後の展望',       hint:'・「将来の夢や就きたい仕事・職業」「その仕事で実現したいこと」を伝えましょう。\n・進学先での学び・経験とつなげて伝えましょう。' },
];
// 每所志望校的稳定 key（不依赖会被重建的 ssp id）
function riyuKeyOf(p){ return [(p&&p.school_name)||'', (p&&p.faculty)||'', (p&&p.department)||''].join('|'); }
// 从 student_plan_drafts 记录里取 riyu 映射 {schoolKey:{motive,will,vision}}
function riyuMap(draft){ try { const df = draft && draft.draft_fields ? JSON.parse(draft.draft_fields) : {}; return (df&&df.riyu)||{}; } catch(e){ return {}; } }
// 已写志望理由书（至少填一段）的学校数
function riyuFilledCount(draft, plans){
  const m = riyuMap(draft);
  return (plans||[]).filter(p=>{ const v=m[riyuKeyOf(p)]||{}; return RIYU_SECTIONS.some(s=>String(v[s.k]||'').trim()); }).length;
}
// 只读展示：逐校志望理由书（老师端 / admin 查看用）
function renderRiyuView(draft, plans, esc){
  const e = esc || (v=>String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'));
  const m = riyuMap(draft);
  const list = (plans||[]).slice().sort((a,b)=>((a.level||2)-(b.level||2)));
  if(!list.length) return '<div style="font-size:11px;color:var(--text-3,#999)">尚无志望校，学生添加志望校后即可逐校填写志望理由书</div>';
  const one = p=>{
    const v = m[riyuKeyOf(p)] || {};
    const title = [p.school_name,p.faculty,p.department].filter(Boolean).join(' · ') || '（未命名学校）';
    const any = RIYU_SECTIONS.some(s=>String(v[s.k]||'').trim());
    return `<div style="border:1px solid var(--border-light,#ede9e2);border-radius:5px;padding:10px 12px;margin-bottom:8px;background:var(--surface,#fff)">
      <div style="font-size:12px;font-weight:600;margin-bottom:6px">${e(title)}${p.plan_requirement?`<span style="font-size:10px;font-weight:400;color:var(--accent,#b8953a);margin-left:8px">要求：${e(p.plan_requirement)}</span>`:''}</div>
      ${any ? RIYU_SECTIONS.map((s,i)=>{
        const txt = String(v[s.k]||'').trim();
        return `<div style="margin-bottom:6px"><div style="font-size:10px;font-weight:600;color:var(--text-2,#5a5650)">${i+1}. ${s.label}</div><div style="font-size:11px;line-height:1.7;color:var(--text-2,#5a5650);white-space:pre-wrap">${txt?e(txt):'<span style=\'color:#bbb\'>（未填写）</span>'}</div></div>`;
      }).join('') : '<div style="font-size:11px;color:#bbb">该校志望理由书尚未填写</div>'}
    </div>`;
  };
  // 先目标校（n / 6），再备选（n）；没加载 schoolplan.js 时不分组
  if(typeof spSplit!=='function') return list.map(one).join('');
  const sp = spSplit(list);
  return spGroupHeadHtml('target', sp.targets.length, 'margin-top:0') + sp.targets.map(one).join('') + (sp.backups.length ? spGroupHeadHtml('backup', sp.backups.length) + sp.backups.map(one).join('') : '');
}
// 学生可见性（叠加逻辑，仅用于学生管理/学生页）：
// 学生的完整专业 = major(主) + extra_majors(附加，如日语/英语)。
// 只要任一专业属于当前视角（领域或专业锁），学生就可见——支持跨领域学生在多个领域被看到。
function studentInCurrentView(student) {
  return scopeStudent(student);   // 主专业 / 附加专业任一在范围内（分组代码按成员展开），或学生班级在范围内
}

// 统一视角判断：某专业是否在「当前登录视角」内（跟随链接：领域链接=看整个领域；专业链接=只看该专业）
// 所有功能页（预约/时间槽/出勤等）都用它做数据过滤，标准一致。
// 空 major 的处理由调用方决定（如学部无专业课靠 domain 显示）。
function majorInCurrentView(major) {
  return scopeMajor(major);
}

// ── 专业派生工具（单一数据源；新增专业只需写入 DB majors 表，即可自动流通全站）──
// 核心专业的固定展示顺序；数据库新增的专业会自动追加到其后
const CORE_MAJOR_ORDER = ['keiei', 'keizai', 'shakai', 'shinpan', 'fukushi'];

// 面谈预约：学生能看到哪些专业 / 分组的时间槽
//   已登录学生（传学生档案）：主专业 + extra_majors，再加上包含这些专业的分组（shakai / shinpan / fukushi → shakai_group）
//   新同学（传链接的专业 key）：链接专业 + 包含它的分组；链接本身是分组时 = 分组 + 组内专业
function bookingMajorsFor(x) {
  const out = new Set();
  const isStu = x && typeof x === 'object';
  const base = isStu ? [x.major, ...(Array.isArray(x.extra_majors) ? x.extra_majors : [])] : [x];
  base.filter(Boolean).forEach(m => {
    out.add(m);
    if (!isStu && MAJOR_GROUPS[m]) MAJOR_GROUPS[m].forEach(k => out.add(k));   // 链接是分组：带上组内专业
    Object.entries(MAJOR_GROUPS).forEach(([g, ms]) => { if (ms.includes(m)) out.add(g); });
  });
  return [...out];
}

// 所有「真实」专业 key（核心在前，DB 新增在后），不含分组
function allMajorKeys() {
  const keys = [...CORE_MAJOR_ORDER];
  Object.keys(MAJORS).forEach(k => { if (!isMajorGroup(k) && !keys.includes(k)) keys.push(k); });
  return keys;
}

// 把一个筛选 key 展开成真实专业 key 数组：
//   'all' → 全部真实专业；分组 key（如 shakai_group）→ 其成员；其他 → [自身]
function expandMajorFilter(key) {
  if (key === 'all') return allMajorKeys();
  // 选组（如社会人文）：组内成员 + 组代码本身（社会人文大课 major=shakai_group 也显示）
  if (isMajorGroup(key)) return [key, ...MAJOR_GROUPS[key]];
  // 选单个专业（社会学）：只匹配自己，不带组代码——社会人文大课(共通课)不出现在单个专业里
  return [key];
}

// 表单里「专业」下拉的 option HTML：只列当前视角范围内的真实专业（不含分组）
//   非全部视角：没有已选值时，多个专业第一项为「请选择专业」，只有一个则自动选中
//   已选值不在范围内：保留该选项并标「范围外」，避免下拉显示成别的专业被误改
function majorSelectOptions(selected) {
  const keys = majorFilterKeys().filter(k => !isMajorGroup(k));
  const restricted = !scopeAll();
  const auto = restricted && !selected && keys.length === 1;
  let html = (restricted && !selected && keys.length > 1) ? '<option value="">请选择专业</option>' : '';
  html += keys.map(k => `<option value="${k}" ${(k === selected || auto) ? 'selected' : ''}>${majorLabel(k)}</option>`).join('');
  if (selected && !keys.includes(selected)) html += `<option value="${selected}" selected>${majorLabel(selected)}（范围外）</option>`;
  return html;
}

// 筛选栏 chip 顺序：经营 经济 [社会人文组] 社会 新传 福祉 …新增专业追加末尾
//   opts.includeAll=true 时在最前面加入 'all'
//   分组排在组内专业前面：遇到某分组的第一个成员时，先放分组、再放组内全部成员（其余成员不再重复）；没有分组的专业照旧。
function majorFilterKeys(opts = {}) {
  const base = allMajorKeys();
  let ordered = [];
  base.forEach(k => {
    if (ordered.includes(k)) return;
    const g = groupOf(k);
    if (g && !ordered.includes(g)) {
      ordered.push(g);
      MAJOR_GROUPS[g].forEach(m => { if (base.includes(m) && !ordered.includes(m)) ordered.push(m); });
    }
    if (!ordered.includes(k)) ordered.push(k);
  });
  // 范围过滤：非总览时，只保留范围内的专业（领域完整选中的全部专业 + 被单独选中的专业）；
  // 分组只在所属领域完整选中、或分组本身被选中时才保留（只单独选了某一个成员专业时不出现组）
  if (!scopeAll()) {
    ordered = ordered.filter(k => {
      if (isMajorGroup(k)) return scopeHasDomain(groupDomain(k)) || VIEW_SCOPE.majors.includes(k);
      return scopeMajor(k);
    });
  }
  return opts.includeAll ? ['all', ...ordered] : ordered;
}

// 筛选 chip 折叠：同一行超过 max（默认 12）个时，只显示前面的，其余收进「更多 ▾」；已选中的始终显示在外面。
//   items = [{ on: 是否选中, html: 该 chip 的完整 HTML }]；只改显示，不影响筛选结果
const CHIP_FOLD_MAX = 12;
function chipFold(items, max) {
  max = max || CHIP_FOLD_MAX;
  if (items.length <= max) return items.map(i => i.html).join('');
  const shown = [], hidden = [];
  items.forEach((it, idx) => { (idx < max || it.on ? shown : hidden).push(it.html); });
  if (!hidden.length) return shown.join('');
  return shown.join('') + `<span class="cf-more" style="display:none;gap:inherit;flex-wrap:wrap;align-items:center">${hidden.join('')}</span>`
    + `<div class="filter-chip cf-btn" data-n="${hidden.length}" onclick="chipFoldToggle(this)" style="padding:3px 10px;font-size:10px;color:var(--text-3)">更多 ▾ ${hidden.length}</div>`;
}
function chipFoldToggle(btn) {
  const w = btn.parentNode.querySelector('.cf-more'); if (!w) return;
  const open = w.style.display === 'none';
  w.style.display = open ? 'contents' : 'none';
  btn.textContent = open ? '收起 ▴' : '更多 ▾ ' + btn.dataset.n;
}

// ══ 老师的三个名字 ══
//   真名 teachers.name（管理员填）          内部系统：管理端、负责人 / 管理模式、老师端内部
//   对外名称 teachers.public_name（管理员填） 营业、宣传：宣传页、资料包、课程担当等
//   昵称 teachers.display_name（老师自己填）   学生端：预约时间槽、VIP 学生页、作业批改人、发给学生的文案
// 没填时：学生端 昵称 → 对外名称 → 真名（stuName）；营业 / 宣传 对外名称 → 真名（pubName）
//   teacherNameMap(names) → { 真名: { pub, nick } }（不传名单 = 读所有填了其中任一项的老师）
function teacherNameNrm(s) { return String(s || '').replace(/老师|先生|様|さん/g, '').trim(); }
async function teacherNameMap(names) {
  const map = {};
  const put = t => {
    const pub = String(t.public_name || '').trim(), nick = String(t.display_name || '').trim();
    if (!pub && !nick) return;
    map[t.name] = map[teacherNameNrm(t.name)] = { pub, nick };
  };
  try {
    if (names == null) {
      (await sb('/rest/v1/teachers?or=(public_name.not.is.null,display_name.not.is.null)&select=name,public_name,display_name') || []).forEach(put);
      return map;
    }
    const list = [...new Set(names.map(n => String(n || '').trim()).filter(Boolean))];
    for (let i = 0; i < list.length; i += 40) {
      const rows = await sb(`/rest/v1/teachers?name=in.(${list.slice(i, i + 40).map(n => `"${n.replace(/"/g, '')}"`).join(',')})&select=name,public_name,display_name`);
      (rows || []).forEach(put);
    }
  } catch (e) { /* 读不到就显示真名 */ }
  return map;
}
function teacherNameJoin(realName, map, pick) {
  return String(realName || '').split(/[\/、,，]/).map(x => x.trim()).filter(Boolean)
    .map(x => { const m = map && (map[x] || map[teacherNameNrm(x)]); return (m && pick(m)) || x; }).join(' / ');
}
function stuName(realName, map) { return teacherNameJoin(realName, map, m => m.nick || m.pub); }   // 学生端：昵称 → 对外名称 → 真名
function pubName(realName, map) { return teacherNameJoin(realName, map, m => m.pub); }             // 营业 / 宣传：对外名称 → 真名

// ══ 管理端学生类页面共用筛选：领域 → 专业 → 来源（学生档案 / 考学进度 / 月度学习情况 / 出席・作业共用同一份状态 DMF）══
// 领域一行：只列视角范围内、而且有学生的领域（带人数）；只有一个领域时不显示，直接显示专业
// 专业一行：只列已选领域里的专业（含分组）；领域选「全部」（且有多个领域）时隐藏
// 来源一行：只列当前可见学生里出现的来源；只有一个来源时不显示
// 每个 chip 的人数 = 其他条件已选、这一行不算
const DMF = { domain: '', major: '', source: '' };
function dmfDomainOfKey(k) { return isMajorGroup(k) ? (groupDomain(k) || MAJOR_DOMAIN[groupMajors(k)[0]] || '') : (MAJOR_DOMAIN[k] || ''); }
// 一个对象涉及的专业：opts.majorsOf(item) 优先（如课程的 major 数组）；否则主专业，opts.extra=true 时再加附加专业
function dmfMajors(item, opts) {
  if (opts && opts.majorsOf) return (opts.majorsOf(item) || []).filter(Boolean);
  const a = [item.major];
  if (opts && opts.extra && Array.isArray(item.extra_majors)) a.push(...item.extra_majors);
  return a.filter(Boolean);
}
// 是否符合 state 的领域 / 专业 / 来源；skip = 统计某一行人数时不算的那一项
function dmfMatch(item, state, opts, skip) {
  const ms = dmfMajors(item, opts);
  if (skip !== 'domain' && state.domain && !ms.some(m => dmfDomainOfKey(m) === state.domain)) return false;
  if (skip !== 'major' && state.major && !ms.some(m => matchesMajorFilter(m, state.major))) return false;
  if (skip !== 'source' && state.source && (item.source || '') !== state.source) return false;
  return true;
}
function dmfFilter(items, opts) { return (items || []).filter(i => dmfMatch(i, DMF, opts)); }
// items = 当前视角下可见的对象（学生 / 课程）；opts.also(item) = 页面自己的其他条件（状态等），只影响人数
function domMajorFilterHtml(state, onSet, items, opts) {
  opts = opts || {}; items = items || [];
  const also = opts.also || (() => true);
  const present = new Set();
  items.forEach(i => dmfMajors(i, opts).forEach(m => present.add(m)));
  // 领域：按 DOMAINS 顺序，范围内且有学生
  const scopeDoms = new Set(scopeDomainList());
  const doms = DOMAINS.map(d => d.label).filter(d => scopeDoms.has(d) && [...present].some(m => dmfDomainOfKey(m) === d));
  const eff = state.domain || (doms.length === 1 ? doms[0] : '');
  const keysIn = dom => {
    const ks = majorFilterKeys().filter(k => isMajorGroup(k) ? groupMajors(k).some(m => present.has(m)) : present.has(k));
    return ks.filter(k => dmfDomainOfKey(k) === dom);
  };
  const mkeys = eff ? keysIn(eff) : [];
  const sources = opts.noSource ? [] : [...new Set(items.map(i => i.source).filter(Boolean))]
    .sort((a, b) => { const o = STUDENT_SOURCES_ALL, ia = o.indexOf(a), ib = o.indexOf(b); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); });
  // 已选项不在当前可选范围里 → 清掉（页面之间切换时数据范围不同）
  if (state.domain && !doms.includes(state.domain)) state.domain = '';
  if (state.major && !(eff && mkeys.length > 1 && mkeys.includes(state.major))) state.major = '';
  if (state.source && !sources.includes(state.source)) state.source = '';
  const cnt = (skip, test) => items.filter(i => dmfMatch(i, state, opts, skip) && also(i) && test(i)).length;
  const chip = (on, label, n, k, v) => `<div class="filter-chip${on ? ' active' : ''}" onclick="dmfPick('${k}','${v}');${onSet}" style="${n === 0 && !on ? 'opacity:.45' : ''}">${label} ${n}</div>`;
  const row = (label, chips) => `<div class="filter-row"><span style="font-size:10px;color:var(--text-3);min-width:30px;align-self:center">${label}</span>${chips}</div>`;
  let h = '';
  if (doms.length > 1) h += row('领域', chipFold([{ on: !state.domain, html: chip(!state.domain, '全部', cnt('domain', () => true), 'domain', '') }]
    .concat(doms.map(d => ({ on: state.domain === d, html: chip(state.domain === d, d, cnt('domain', i => dmfMajors(i, opts).some(m => dmfDomainOfKey(m) === d)), 'domain', d) })))));
  if (mkeys.length > 1) h += row('专业', chipFold([{ on: !state.major, html: chip(!state.major, '全部', cnt('major', () => true), 'major', '') }]
    .concat(mkeys.map(k => ({ on: state.major === k, html: chip(state.major === k, majorLabel(k) + (isMajorGroup(k) ? '（全部）' : ''), cnt('major', i => dmfMajors(i, opts).some(m => matchesMajorFilter(m, k))), 'major', k) })))));
  if (sources.length > 1) h += row('来源', chipFold([{ on: !state.source, html: chip(!state.source, '全部', cnt('source', () => true), 'source', '') }]
    .concat(sources.map(x => ({ on: state.source === x, html: chip(state.source === x, x, cnt('source', i => (i.source || '') === x), 'source', x) })))));
  return h;
}
// 点 chip：写入 DMF；换领域时，不属于新领域的专业选择清掉
function dmfPick(k, v) {
  DMF[k] = v;
  if (k === 'domain' && DMF.major && v && dmfDomainOfKey(DMF.major) !== v) DMF.major = '';
  if (k === 'domain' && !v) DMF.major = '';
}

// ── 排课 / 资源权限（teachers.resource_perms 用；代号沿用 sched/common.js 的 PERM_DEFS）──
// [代号, 显示名]。整合后「资源管理」按这些代号放行；sched 旧口令链接仍读 sched_access_codes.perms，互不影响。
const RESOURCE_PERM_DEFS = [
  ['board', '教室看板'], ['timetable', '课程表'], ['course_view', '课程查询'], ['meeting_view', '腾讯会议账号占用'],
  ['entry_room', '教室占用录入（临时/租用）'], ['entry_room_full', '教室占用录入（全部用途）'],
  ['approve', '预约批准'], ['assign', '排教室'], ['meeting_arrange', '会议链接设定'], ['conflict', '冲突检查'],
  ['occupy', '教室占用管理'], ['room_manage', '教室管理'], ['account_manage', '会议账号管理'],
  ['course', '课程管理'], ['course_audit', '课程审查'], ['manage', '账号与权限管理（超级）'],
];
// 负责人管理范围（teachers.manage_scope）是否非空：{domains:[],majors:[],class_ids:[]}
function managerScopeNonEmpty(ms) {
  return !!ms && ['domains', 'majors', 'class_ids'].some(k => Array.isArray(ms[k]) && ms[k].length > 0);
}
// manage_scope（数据库格式 class_ids）→ setViewScope 用的格式（classIds）
function managerScopeToView(ms) {
  ms = ms || {};
  return { domains: ms.domains || [], majors: ms.majors || [], classIds: ms.class_ids || [] };
}

// 生成 <option> 列表（默认所有真实专业，不含 all/分组）
function majorOptionsHtml(selectedKey, opts = {}) {
  const keys = opts.keys || allMajorKeys();
  let html = opts.placeholder ? `<option value="">${opts.placeholder}</option>` : '';
  html += keys.map(k => `<option value="${k}"${k === selectedKey ? ' selected' : ''}>${majorLabel(k)}</option>`).join('');
  return html;
}

// 中文名/别名 → 专业 key（Excel 导入等场景用）：先精确反查 MAJORS，再退回内置别名正则
function majorKeyFromText(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  if (MAJORS[t]) return t;                                   // 本身就是 key
  const rev = Object.entries(MAJORS).find(([, v]) => v === t);
  if (rev) return rev[0];                                    // 精确匹配中文名
  const grpHit = Object.keys(MAJOR_GROUPS).find(g => MAJOR_GROUP_LABEL[g] && t.includes(MAJOR_GROUP_LABEL[g]));
  if (grpHit) return grpHit;
  if (/经营|経営/.test(t)) return 'keiei';
  if (/经济|経済/.test(t)) return 'keizai';
  if (/社会学/.test(t)) return 'shakai';
  if (/新闻|新传|新伝/.test(t)) return 'shinpan';
  if (/福祉/.test(t)) return 'fukushi';
  return '';
}

// 从数据库加载专业字典，合并进全局 MAJORS（不会清空/覆盖已有的核心专业）
// 各页面应在初始化阶段调用一次：await loadMajorsFromDB();
let majorsLoadedFromDB = false;
const MAJORS_JA = {};   // key → 日文专业名（人工填写，用于精确生成罗马音代号，也可用于对照日本大学院官方专业名）
async function loadMajorsFromDB() {
  let rows = null, groups = null;
  try {
    // 先带 group_key 读；库里还没有这一列（SQL 没执行）时退回不带的老查询
    try { rows = await sb('/rest/v1/majors?select=key,label,domain,label_ja,group_key'); }
    catch (e) { rows = await sb('/rest/v1/majors?select=key,label,domain,label_ja'); }
    (rows || []).forEach(r => {
      if (r.key && r.label) MAJORS[r.key] = r.label;
      if (r.key && r.domain) MAJOR_DOMAIN[r.key] = r.domain;
      if (r.key && r.label_ja) MAJORS_JA[r.key] = r.label_ja;
    });
    majorsLoadedFromDB = true;
  } catch (e) {
    // 加载失败不影响主流程，MAJORS 仍保留核心5个专业
  }
  try {
    groups = await sb('/rest/v1/major_groups?select=key,label,label_ja,domain,sort&order=sort.asc,key.asc');
  } catch (e) { groups = null; }   // 表还不存在 / 读取失败：保留写死的社会人文
  if (Array.isArray(groups) && Array.isArray(rows) && rows.some(r => 'group_key' in r)) applyMajorGroups(groups, rows);
}
// 把 major_groups + majors.group_key 写进 MAJOR_GROUPS / MAJOR_GROUP_LABEL / MAJOR_GROUP_DOMAIN（原地更新，保持引用和 SHAKAI_GROUP 别名有效）
function applyMajorGroups(groups, rows) {
  const keep = Object.keys(MAJOR_GROUPS);
  groups.forEach(g => {
    if (!g.key) return;
    const members = (rows || []).filter(r => r.group_key === g.key).map(r => r.key);
    if (MAJOR_GROUPS[g.key]) MAJOR_GROUPS[g.key].splice(0, MAJOR_GROUPS[g.key].length, ...members);   // 同一个数组原地改（SHAKAI_GROUP 别名）
    else MAJOR_GROUPS[g.key] = members;
    MAJOR_GROUP_LABEL[g.key] = g.label || g.key;
    if (g.domain) MAJOR_GROUP_DOMAIN[g.key] = g.domain;
    MAJORS[g.key] = g.label || g.key;
    if (g.label_ja) MAJORS_JA[g.key] = g.label_ja;
  });
  // 数据库里已删除的分组：从内存里去掉（写死的 shakai_group 不删）
  keep.forEach(k => { if (k !== 'shakai_group' && !groups.some(g => g.key === k)) { delete MAJOR_GROUPS[k]; delete MAJOR_GROUP_LABEL[k]; delete MAJOR_GROUP_DOMAIN[k]; delete MAJORS[k]; } });
}

// 中文专业名 → 生成一个安全的英文 key（拼音首字母不可行时退回时间戳后缀，保证唯一）
function generateMajorKey(label) {
  // 常见专业汉字 → 日语罗马字读音（中/日两种写法都映射到同一个 key，风格与 keiei/shakai 一致）
  const kanji = {
    // 経済・経営・商
    '経':'kei','经':'kei','済':'zai','济':'zai','営':'ei','营':'ei','商':'shou',
    '会':'kai','計':'kei','计':'kei','金':'kin','融':'yuu','貿':'bou','贸':'bou','易':'eki',
    '産':'san','产':'san','業':'gyou','业':'gyou','労':'rou','劳':'rou','働':'dou','動':'dou',
    '財':'zai','财':'zai','税':'zei','銀':'gin','银':'gin','券':'ken','流':'ryuu','販':'han','贩':'han','売':'bai',
    // 社会・人文
    '社':'sha','福':'fuku','祉':'shi','人':'jin','類':'rui','类':'rui','民':'min','俗':'zoku','族':'zoku',
    '家':'ka','差':'sa','別':'betsu','别':'betsu','女':'jo','性':'sei','老':'rou','児':'ji','儿':'ji','障':'shou','碍':'gai','害':'gai',
    // 心理
    '心':'shin','理':'ri','臨':'rin','临':'rin','床':'shou','認':'nin','认':'nin','知':'chi',
    '発':'hatsu','发':'hatsu','達':'tatsu','达':'tatsu','精':'sei','神':'shin','脳':'nou','脑':'nou',
    // 教育
    '教':'kyou','育':'iku','員':'in','员':'in','職':'shoku','职':'shoku','幼':'you',
    // 法・政治
    '法':'hou','律':'ritsu','政':'sei','治':'ji','公':'kou','共':'kyou','権':'ken','权':'ken',
    '刑':'kei','訴':'so','诉':'so','訟':'shou','讼':'shou','憲':'ken','宪':'ken','行':'gyou',
    // 国際・地域
    '国':'koku','際':'sai','际':'sai','関':'kan','関':'kan','关':'kan','係':'kei','地':'chi','域':'iki',
    '比':'hi','較':'kaku','较':'kaku','東':'tou','东':'tou','亜':'a','亚':'a','洋':'you','欧':'ou','米':'bei',
    '係':'kei','系':'kei','媒':'bai','体':'tai','技':'gi',
    // 文化・言語・歴史
    '文':'bun','化':'ka','言':'gen','語':'go','语':'go','英':'ei','独':'doku','仏':'futsu','佛':'futsu',
    '中':'chuu','日':'nichi','韓':'kan','韩':'kan','露':'ro','漢':'kan','汉':'kan',
    '歴':'reki','歷':'reki','历':'reki','史':'shi','哲':'tetsu','宗':'shuu','倫':'rin','伦':'rin',
    '思':'shi','想':'sou','宇':'u','宙':'chuu','空':'kuu',
    // 芸術・デザイン・建築
    '芸':'gei','艺':'gei','術':'jutsu','术':'jutsu','美':'bi','建':'ken','築':'chiku','筑':'chiku',
    '都':'to','市':'shi','造':'zou','匠':'shou','図':'zu','图':'zu','画':'ga','絵':'e','绘':'e',
    '映':'ei','像':'zou','音':'on','楽':'gaku','乐':'gaku','演':'en','劇':'geki','剧':'geki','舞':'bu','踊':'you','写':'sha','真':'shin',
    // 情報・工学・理数
    '情':'jou','報':'hou','报':'hou','通':'tsuu','信':'shin','息':'soku','算':'san',
    '機':'ki','机':'ki','械':'kai','電':'den','电':'den','気':'ki','子':'shi','数':'suu','統':'tou','统':'tou',
    '量':'ryou','確':'kaku','率':'ritsu','工':'kou','材':'zai','料':'ryou','土':'do','木':'boku',
    '設':'setsu','设':'setsu','交':'kou','航':'kou','船':'sen','舶':'haku','資':'shi','资':'shi','源':'gen',
    // 理学・生命・医
    '物':'butsu','質':'shitsu','质':'shitsu','生':'sei','命':'mei','医':'i','薬':'yaku','药':'yaku',
    '看':'kan','護':'go','护':'go','保':'ho','健':'ken','栄':'ei','养':'you','養':'you','康':'kou',
    '化':'ka','学':'gaku','素':'so','分':'bun',
    // 農・環境
    '農':'nou','农':'nou','森':'shin','林':'rin','水':'sui','獣':'juu','兽':'juu','園':'en','园':'en',
    '環':'kan','环':'kan','境':'kyou','生態':'seitai',
    // 観光・メディア
    '観':'kan','观':'kan','光':'kou','旅':'ryo','放':'hou','送':'sou','新':'shin','聞':'bun','闻':'bun',
    '伝':'den','传':'den','播':'pa','編':'hen','编':'hen','集':'shuu',
  };
  // 假名（片/平）→ 罗马字：片假名先转平假名，逐音节转写，处理拗音(ゃゅょ)、促音(っ)、长音(ー)
  const kana = {
    'あ':'a','い':'i','う':'u','え':'e','お':'o',
    'か':'ka','き':'ki','く':'ku','け':'ke','こ':'ko','が':'ga','ぎ':'gi','ぐ':'gu','げ':'ge','ご':'go',
    'さ':'sa','し':'shi','す':'su','せ':'se','そ':'so','ざ':'za','じ':'ji','ず':'zu','ぜ':'ze','ぞ':'zo',
    'た':'ta','ち':'chi','つ':'tsu','て':'te','と':'to','だ':'da','ぢ':'ji','づ':'zu','で':'de','ど':'do',
    'な':'na','に':'ni','ぬ':'nu','ね':'ne','の':'no',
    'は':'ha','ひ':'hi','ふ':'fu','へ':'he','ほ':'ho','ば':'ba','び':'bi','ぶ':'bu','べ':'be','ぼ':'bo',
    'ぱ':'pa','ぴ':'pi','ぷ':'pu','ぺ':'pe','ぽ':'po',
    'ま':'ma','み':'mi','む':'mu','め':'me','も':'mo','や':'ya','ゆ':'yu','よ':'yo',
    'ら':'ra','り':'ri','る':'ru','れ':'re','ろ':'ro','わ':'wa','を':'o','ん':'n',
    'ぁ':'a','ぃ':'i','ぅ':'u','ぇ':'e','ぉ':'o','ゔ':'vu',
  };
  const smallY = { 'ゃ':'ya','ゅ':'yu','ょ':'yo' };          // 孤立小假名兜底
  const yoonV = { 'ゃ':'a','ゅ':'u','ょ':'o' };              // 拗音时只取元音（きゃ=ky+a）
  const yoonBase = { 'き':'ky','ぎ':'gy','し':'sh','じ':'j','ち':'ch','ぢ':'j','に':'ny','ひ':'hy','び':'by','ぴ':'py','み':'my','り':'ry' };
  const kataToHira = ch => { const c = ch.charCodeAt(0); return (c >= 0x30A1 && c <= 0x30F6) ? String.fromCharCode(c - 0x60) : ch; };
  const isKana = ch => { const c = ch.charCodeAt(0); return (c >= 0x3040 && c <= 0x30FF) || c === 0x30FC; };
  function romajiFromKana(str) {
    const arr = [...str].map(kataToHira);
    let out = '', sokuon = false;
    for (let i = 0; i < arr.length; i++) {
      const ch = arr[i], nxt = arr[i + 1];
      if (ch === 'ー' || ch === '・' || ch === '･') continue;   // 长音/中点忽略
      if (ch === 'っ') { sokuon = true; continue; }             // 促音
      let r = '';
      if (yoonBase[ch] && yoonV[nxt] != null) { r = yoonBase[ch] + yoonV[nxt]; i++; } // 拗音 きゃ=kya
      else if (smallY[ch]) { r = smallY[ch]; }
      else if (kana[ch] != null) { r = kana[ch]; }
      else continue;
      if (sokuon) { r = (r[0] || '') + r; sokuon = false; }     // 促音重复下一辅音
      out += r;
    }
    return out;
  }
  // 常见「多音字」复合词：整体读音固定，优先按词匹配，避免拆单字读错
  // （如「画」在「計画=keikaku」读 kaku，在「絵画=kaiga」读 ga；「省」在「反省=hansei」读 sei，在「省庁=shouchou」读 shou）
  const COMPOUND = {
    '計画':'keikaku','企画':'kikaku','絵画':'kaiga','区画':'kukaku','映画':'eiga',
    '銀行':'ginkou','行政':'gyousei','旅行':'ryokou','行動':'koudou','施行':'shikou',
    '反省':'hansei','省略':'shouryaku','文部科学省':'monbukagakushou',
    '陶芸':'tougei','陶磁器':'toujiki','陶器':'touki',
    '市場':'shijou','立場':'tachiba','工場':'koujou',
    '経済産業':'keizaisangyou','電子商取引':'denshishoutorihiki',
    '都市計画':'toshikeikaku','地域計画':'chiikikeikaku',
  };
  {
    const src = String(label);
    for (const w of Object.keys(COMPOUND).sort((a,b)=>b.length-a.length)) {
      if (src.includes(w)) return COMPOUND[w];
    }
  }
  // 去掉常见词尾（不影响区分度），再逐字/逐音节转写
  let s = String(label).replace(/[\s\u3000]+/g, '')
    .replace(/(大学院|研究科|学部|学科|専攻|専修|专攻|专修|专业|课程|コース|学|科|論|论)/g, '');
  let key = '';
  for (let i = 0; i < s.length;) {
    const ch = s[i];
    if (kanji[ch] != null) { key += kanji[ch]; i++; continue; }
    if (/[A-Za-z0-9]/.test(ch)) { key += ch.toLowerCase(); i++; continue; } // MBA / MOT / AI 等保留
    if (isKana(ch)) { let j = i; while (j < s.length && isKana(s[j])) j++; key += romajiFromKana(s.slice(i, j)); i = j; continue; }
    i++; // 其余字符（生僻字/符号）跳过
  }
  key = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (key && !/^[a-z]/.test(key)) key = 'm' + key;  // 必须字母开头
  // 识别不出任何有效汉字/假名 → 返回空字符串，交给调用方决定（不再静默生成乱码）
  return key;
}
// 新增一个专业到数据库，返回生成的 key（重名/已存在则直接返回已有 key，不重复创建）
// 新增专业。keyArg 可选：传入则用你指定的英文代号（如 kannkou），留空则按拼音自动生成
async function createMajor(label, keyArg, domainArg, labelJaArg, groupKeyArg) {
  label = String(label || '').trim();
  if (!label) return null;
  const labelJa = String(labelJaArg || '').trim();
  const existing = Object.entries(MAJORS).find(([k, v]) => v === label);
  if (existing) return existing[0];
  let key = String(keyArg || '').trim().toLowerCase();
  if (key) {
    if (!/^[a-z][a-z0-9_]*$/.test(key)) { alert('英文代号格式不对：只能用小写字母/数字/下划线，且以字母开头（如 kannkou）'); return null; }
    if (key === 'all' || isMajorGroup(key)) { alert(`「${key}」是系统保留字，请换一个`); return null; }
    if (MAJORS[key]) { alert(`英文代号「${key}」已被专业「${MAJORS[key]}」占用，请换一个`); return null; }
  } else {
    // 有日文专业名 → 按日文生成，准确得多（中文名常与日本大学院官方叫法不同，如「陶瓷」→「陶芸」）
    const guessed = generateMajorKey(labelJa || label);
    if (!guessed) {
      // 识别不出任何有效日语汉字/假名（常见原因：日文名那栏也填成了中文，或用了生僻字）
      const manual = prompt(
        `没能从「${labelJa || label}」识别出有效的日语读音，无法自动生成代号。\n\n`+
        `常见原因：日文专业名一栏填的还是中文（请填该专业在日语里的实际写法，如「陶瓷」应填「陶芸」），或用到了生僻汉字。\n\n`+
        `请直接输入一个代号（小写字母/数字/下划线，字母开头，如 tougei）：`, ''
      );
      const m = String(manual || '').trim().toLowerCase();
      if (!m || !/^[a-z][a-z0-9_]*$/.test(m)) { alert('未输入有效代号，已取消新建。'); return null; }
      key = m;
    } else {
      key = guessed;
    }
    if (MAJORS[key]) key = key + Date.now().toString(36).slice(-3);
  }
  const domain = String(domainArg || '').trim();
  try {
    const row = { key, label };
    if (domain) row.domain = domain;
    if (labelJa) row.label_ja = labelJa;
    if (groupKeyArg) row.group_key = groupKeyArg;
    await sb('/rest/v1/majors', 'POST', row);
    MAJORS[key] = label;
    if (domain) MAJOR_DOMAIN[key] = domain;
    if (labelJa) MAJORS_JA[key] = labelJa;
    return key;
  } catch (e) {
    alert('新增专业失败：' + e.message);
    return null;
  }
}

function majorLabel(m) {
  return isMajorGroup(m) ? groupLabel(m) : MAJORS[m] || m || '';
}
function matchesMajorFilter(major, filter) {
  if (filter === 'all') return true;
  if (isMajorGroup(filter)) return MAJOR_GROUPS[filter].includes(major);
  return major === filter;
}

// ── 上课时间段：同一单回可以有多个时间段，存在 time_range 文本里，用 / 分隔（例：14:00-17:00/18:00-21:00）──
// 输入时也接受全角「／」「、」「,」「，」；每段的起止支持 - – ~ 〜 ～
function parseTimeRanges(str) {
  return String(str == null ? '' : str).replace(/：/g, ':')
    .split(/[\/／、,，]/).map(x => x.trim()).filter(Boolean)
    .map(x => { const p = x.split(/\s*[-–—~〜～]\s*/); return { start: (p[0] || '').trim(), end: (p[1] || '').trim() }; });
}
function formatTimeRanges(list) {
  return (list || []).map(r => r.end ? `${r.start}-${r.end}` : r.start).filter(Boolean).join('/');
}
// 保存前统一格式：多段用 / 连接；只有一段时保持原样（不改动旧数据的写法）
function normalizeTimeRanges(str) {
  const list = parseTimeRanges(str);
  return list.length > 1 ? formatTimeRanges(list) : String(str == null ? '' : str).trim();
}
function _trMin(t) { const m = /^(\d{1,2})[:：](\d{2})/.exec(String(t || '').trim()); return m ? (+m[1]) * 60 + (+m[2]) : null; }
// 总小时数（各段相加）
function timeRangesHours(str) {
  let min = 0;
  parseTimeRanges(str).forEach(r => { const a = _trMin(r.start), b = _trMin(r.end); if (a != null && b != null && b > a) min += b - a; });
  return Math.round(min / 60 * 100) / 100;
}
// 排序用：第一段的开始时间（补零成 HH:MM）
function timeRangesSortKey(str) {
  const r = parseTimeRanges(str)[0]; const m = r && _trMin(r.start);
  return m == null ? '99:99' : String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}
// 最早开始 ~ 最晚结束（排课系统只有一组开始/结束时间时用）
function timeRangesSpan(str) {
  let s = null, e = null, ss = '', es = '';
  parseTimeRanges(str).forEach(r => { const a = _trMin(r.start), b = _trMin(r.end); if (a != null && (s == null || a < s)) { s = a; ss = r.start; } if (b != null && (e == null || b > e)) { e = b; es = r.end; } });
  return { start: ss, end: es };
}

// ── 期数工具 ──
function currentPeriodKey() {
  const m = new Date().getMonth() + 1;
  if (m >= 1 && m <= 3) return '1月期';
  if (m >= 4 && m <= 6) return '4月期';
  if (m >= 7 && m <= 9) return '7月期';
  return '10月期';
}
// ── 休讲/延期：与 sched 一致的单回日期算法 ──
// 全局假期（与 sched 共用 sched_holidays 表）
let HOLIDAYS = [];
async function loadHolidaysFromDB() {
  try { HOLIDAYS = await sb('/rest/v1/sched_holidays?select=*') || []; }
  catch (e) { HOLIDAYS = []; }
}
function dateInHoliday(d) {
  for (const h of HOLIDAYS) { const s = h.start_date, e = h.end_date || h.start_date; if (s && d >= s && d <= e) return true; }
  return false;
}
// 从 first 按 weekdays 排，遇全局假期(未豁免)或休讲(skip)跳过并顺延，排满 N 回。返回日期数组。
// c 需含：first_session_date, weekdays, skip_dates(可空), holiday_except(可空豁免)
function computeSessionDates(c, N) {
  const wdList = parseWeekdays(c.weekdays); // parseWeekdays 返回 getDay 体系(周日=0)
  if (!wdList.length || !c.first_session_date || !N) return [];
  const skip = new Set((c.skip_dates || '').split(',').map(s => s.trim()).filter(Boolean));
  const except = new Set((c.holiday_except || '').split(',').map(s => s.trim()).filter(Boolean));
  const out = []; let d = c.first_session_date, guard = 0;
  while (out.length < N && guard++ < 2000) {
    const wd = new Date(d + 'T12:00:00').getDay(); // 0=周日
    if (wdList.includes(wd)) {
      const blocked = (dateInHoliday(d) && !except.has(d)) || skip.has(d);
      if (!blocked) out.push(d);
    }
    if (out.length >= N) break;
    // 下一天
    const nx = new Date(d + 'T12:00:00'); nx.setDate(nx.getDate() + 1);
    d = nx.getFullYear() + '-' + String(nx.getMonth() + 1).padStart(2, '0') + '-' + String(nx.getDate()).padStart(2, '0');
  }
  return out;
}

function periodFromDate(dateStr) {
  if (!dateStr) return '未分期';
  const m = parseInt(dateStr.slice(5, 7));
  if (m >= 1 && m <= 3) return '1月期';
  if (m >= 4 && m <= 6) return '4月期';
  if (m >= 7 && m <= 9) return '7月期';
  return '10月期';
}

// ── 期数自动规则（新建 / 修改课程时用；已经建好的课不重算，除非勾了「自动排期」）──
// 按第一回日期定是哪一期，最后一回日期只用来判断这门课有多长：
//   ① 第一回和最后一回同年同月 → 「2026年11月」（学部美术就是这种）
//   ② 最后一回比第一回晚超过 3 个月 → 第一回在 1–7 月「2027春夏期」，8–12 月「2027秋冬期」（年份 = 第一回的年份）
//   ③ 其他（跨月、但不超过 3 个月）→ 落到 1 / 4 / 7 / 10 月期，加年份「2026年10月期」
function autoPeriodOf(firstDate, lastDate) {
  const f = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(firstDate || ''));
  if (!f) return '';
  const fy = +f[1], fm = +f[2], fd = +f[3];
  const l = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(lastDate || ''));
  if (l) {
    if (+l[1] === fy && +l[2] === fm) return `${fy}年${fm}月`;
    // 第一回 + 3 个月（日期超出当月天数时取月底）
    const t = new Date(fy, fm - 1 + 3, 1), dim = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    const lim = t.getFullYear() * 10000 + (t.getMonth() + 1) * 100 + Math.min(fd, dim);
    if (+l[1] * 10000 + +l[2] * 100 + +l[3] > lim) return fm <= 7 ? `${fy}春夏期` : `${fy}秋冬期`;
  }
  return `${fy}年${periodFromDate(firstDate)}`;
}

// ── 按「第一回日期 + 星期」往后排课次日期，遇全局假期（没豁免）或休讲日跳过 ──
// c: { first_session_date, weekdays, skip_dates, holiday_except }；o: { total, last }
//   只给 total → 排满 total 回；只给 last → 排到 last 为止（含）；两个都给 → 以 last 为界（超出的不排）
// 返回 { dates:[上课日期], hits:[{date,label,excepted}] }
//   hits = 这期间「正好落在全局假期里的上课日」，excepted=true 的是豁免了、照常上课的（也在 dates 里）
function holidayOn(d) {
  for (const h of HOLIDAYS) { const s = h.start_date, e = h.end_date || h.start_date; if (s && d >= s && d <= e) return h; }
  return null;
}
// 星期字符串 → getDay 体系（周日=0）。自己带一份，不用 parseWeekdays：排课页里 parseWeekdays 是 1–7（周日=7）的另一个版本
function courseWdList(str) {
  str = String(str == null ? '' : str);
  const cn = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 }, days = [];
  (str.match(/[周星期礼拜]+\s*([日天一二三四五六])/g) || []).forEach(m => { const ch = m.slice(-1); if (ch in cn) days.push(cn[ch]); });
  (str.match(/\d+/g) || []).forEach(n => { const v = parseInt(n, 10); if (v >= 0 && v <= 7) days.push(v === 7 ? 0 : v); });
  return [...new Set(days)];
}
function courseScan(c, o) {
  o = o || {};
  const wdList = courseWdList(c.weekdays);
  const total = parseInt(o.total) || 0, last = o.last || '';
  const out = { dates: [], hits: [] };
  if (!wdList.length || !c.first_session_date || (!total && !last)) return out;
  const skip = new Set((c.skip_dates || '').split(',').map(s => s.trim()).filter(Boolean));
  const except = new Set((c.holiday_except || '').split(',').map(s => s.trim()).filter(Boolean));
  const cur = new Date(c.first_session_date + 'T12:00:00');
  const pad = n => String(n).padStart(2, '0');
  for (let guard = 0; guard < 1100; guard++) {
    const d = cur.getFullYear() + '-' + pad(cur.getMonth() + 1) + '-' + pad(cur.getDate());
    if (last && d > last) break;
    if (wdList.includes(cur.getDay())) {
      const hol = holidayOn(d), ex = except.has(d);
      if (hol) out.hits.push({ date: d, label: hol.label || '假期', excepted: ex });
      if (!((hol && !ex) || skip.has(d))) {
        out.dates.push(d);
        if (!last && out.dates.length >= total) break;
      }
    }
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

// ── 课程属性筛选（专业课 / 共通课 / 班课；VIP 是旧写法，只用来筛已有的老课）──
function courseTypeMatch(c, t) {
  const ct = (c && c.course_type) || '';
  if (!t || t === 'all' || t === '全部') return true;
  if (t === '共通课') return ct.includes('共通');
  if (t === '班课') return ct.includes('班课') || ct.includes('大课');   // 旧写法「大课」按班课算
  if (t === 'VIP') return ct.includes('VIP');
  if (t === '专业课') return !!ct && !ct.includes('共通') && !ct.includes('VIP') && !ct.includes('班课') && !ct.includes('大课');
  return ct === t;
}

// ── 校区：存「高马 / 市谷 / 线上」三种（排课系统的教室、筛选都认这三个写法），界面上叫「高马校区 / 市谷校区 / 线上」──
const CAMPUS_OPTS = [
  { value: '高马', label: '高马校区', delivery: '线下＋线上' },
  { value: '市谷', label: '市谷校区', delivery: '线下＋线上' },
  { value: '线上', label: '线上', delivery: '线上' },
];
// 旧写法 → 现在的写法；对应不上返回 ''
function campusNormalize(raw) {
  const t = String(raw || '').trim();
  if (!t) return '';
  if (CAMPUS_OPTS.some(o => o.value === t)) return t;
  if (/腾讯|会议|线上|online|zoom/i.test(t)) return '线上';
  if (/市谷|ichigaya/i.test(t)) return '市谷';
  if (/高马|高田|takadanobaba|馬場|马场/i.test(t)) return '高马';
  return '';
}
function campusLabel(v) { const o = CAMPUS_OPTS.find(x => x.value === v); return o ? o.label : (v || ''); }

// ── 期数（可自定义的月份范围筛选器）──
// PERIODS：从 DB periods 表加载。每个期 = 名字 + 起始月 + 结束月（跨年时 end<start）。
// 期是筛选维度，不是给课贴的归属标签——点某个期=筛出开课月份落在该范围的课。
let PERIODS = [];
async function loadPeriodsFromDB() {
  try {
    const rows = await sb('/rest/v1/periods?select=*&order=sort_order.asc');
    PERIODS = rows || [];
  } catch (e) { PERIODS = []; }
}
// 某课的「有效期数」：手动指定(period_override)优先，否则按开课月份自动落入 PERIODS
function effectivePeriod(c) {
  if (c && c.period_override) return c.period_override;
  // 期数选了「暂定」= 存空，只是个标签，不按日期硬算
  if (c && 'period' in c && !c.period) return '暂定';
  // 学部美术不分期，按月份：首回日期所在的月（2026年9月）
  if (isGakubuArtCourse(c)) return monthPeriodOf(c && c.first_session_date);
  return periodFromDate(c && c.first_session_date);
}
// 'YYYY-MM-DD' → '2026年9月'
function monthPeriodOf(ds) {
  const m = /^(\d{4})-(\d{2})/.exec(String(ds || ''));
  return m ? `${m[1]}年${+m[2]}月` : '未分期';
}

// 写入 courses.period 前用：学部美术的月份「2026年9月」只存「9月」（年份由首回日期决定；数据库触发器会按 年份+年+period 拼出排课系统的期数）。其他值原样返回
function stripPeriodYear(p) { return String(p == null ? '' : p).replace(/^\d{4}年(?=\d{1,2}月$)/, ''); }
// 带年份的期数键：大学院等「2026年10月期」；学部美术本身就是「2026年9月」
function periodKeyOf(c) {
  const p = effectivePeriod(c);
  if (/^\d{4}年/.test(p) || /^\d{4}(春夏|秋冬)期$/.test(p) || p === '暂定') return p;
  return (c && c.first_session_date) ? `${c.first_session_date.slice(0, 4)}年${p}` : p;
}
// 课程是否属于「当前期」：学部美术=本月，其他=当前期（1/4/7/10月期）
function courseInCurrentPeriod(c) {
  const today = new Date().toISOString().slice(0, 10);
  if (isGakubuArtCourse(c)) return effectivePeriod(c) === monthPeriodOf(today);
  const p = effectivePeriod(c);
  if (p === currentPeriodKey()) return true;
  // 自动排期的名字：2026年10月期 / 2026年11月（按月）/ 2027春夏期、秋冬期（跨度超过 3 个月，看今天落没落在这门课的起止日期里）
  if (/^\d{4}年\d{1,2}月期$/.test(p)) return p === `${today.slice(0, 4)}年${currentPeriodKey()}`;
  if (/^\d{4}年\d{1,2}月$/.test(p)) return p === monthPeriodOf(today);
  if (/^\d{4}(春夏|秋冬)期$/.test(p)) {
    const f = c.first_session_date || '', e = c.end_date || '';
    return !!f && f <= today && (e ? today <= e : today.slice(0, 4) === p.slice(0, 4));
  }
  return false;
}
// 「年份+1/4/7/10月期」这种季度键（和 currentPeriodKey 的下一期 / 当期比较用）：自动排期的春夏期、秋冬期、按月的非美术课，按第一回日期落到哪个季度算
function periodQuarterKeyOf(c) {
  const p = effectivePeriod(c);
  if (!isGakubuArtCourse(c) && c && c.first_session_date && (/^\d{4}(春夏|秋冬)期$/.test(p) || /^\d{4}年\d{1,2}月$/.test(p)))
    return `${c.first_session_date.slice(0, 4)}年${periodFromDate(c.first_session_date)}`;
  return periodKeyOf(c);
}

// ── 学部美术：按月建课、有班级（领域名以「学部」开头且含「美术」；领域来自 MAJOR_DOMAIN / courses.domain）──
function isGakubuArtDomain(dom) { return /^学部/.test(String(dom || '')) && /美术|美術/.test(String(dom || '')); }
function isGakubuArtMajor(key) {
  if (!key) return false;
  const dom = (typeof MAJOR_DOMAIN !== 'undefined' && MAJOR_DOMAIN[key]) || '';
  if (dom) return isGakubuArtDomain(dom);
  return /^gakubu_/.test(key) && /bijutsu|art|design/i.test(key);
}
// 课程是不是学部美术：领域是学部美术；或者课程的专业全部属于学部美术
function isGakubuArtCourse(c) {
  if (!c) return false;
  if (c.domain) return isGakubuArtDomain(c.domain);
  const ms = Array.isArray(c.major) ? c.major : (c.major ? [c.major] : []);
  return ms.length > 0 && ms.every(isGakubuArtMajor);
}

// 某月份 m(1-12) 是否落在期 p 的范围内（支持跨年：end<start 表示跨年，如 9→1 = 9,10,11,12,1）
function monthInPeriod(m, p) {
  if (!p) return false;
  const s = p.start_month, e = p.end_month;
  if (s <= e) return m >= s && m <= e;      // 普通范围
  return m >= s || m <= e;                    // 跨年范围
}
// 某开课日期落在哪个期（返回期对象；用于分组/显示）。可能匹配多个，取第一个。
function periodOfDate(dateStr) {
  if (!dateStr) return null;
  const m = parseInt(dateStr.slice(5, 7));
  return PERIODS.find(p => monthInPeriod(m, p)) || null;
}

// ── 课程颜色 ──
function courseColor(name) {
  const n = name || '';
  if (/宏观/.test(n)) return { bg: '#ddeaf8', text: '#1a3a6a' };
  if (/微观/.test(n)) return { bg: '#ddf0e0', text: '#1a4a28' };
  if (/数学/.test(n)) return { bg: '#e8e4f8', text: '#3a2a7a' };
  if (/习题/.test(n)) return { bg: '#faecd8', text: '#5a3010' };
  if (/計量|计量|方法論|方法论/.test(n)) return { bg: '#d8f0ea', text: '#0a4038' };
  if (/共通/.test(n)) return { bg: '#ece8e0', text: '#3a3830' };
  if (/過去問|过去问|備考|备考/.test(n)) return { bg: '#f8e4dc', text: '#6a2818' };
  if (/経営|经营/.test(n)) return { bg: '#ddeaf8', text: '#1a3a6a' };
  if (/社会学|社会人文/.test(n)) return { bg: '#ddf0e0', text: '#1a4a28' };
  if (/新闻|新伝/.test(n)) return { bg: '#e8e4f8', text: '#3a2a7a' };
  if (/福祉/.test(n)) return { bg: '#faecd8', text: '#5a3010' };
  return { bg: '#ece8e0', text: '#3a3830' };
}

// ── 日期工具 ──
const DAYS_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const DAYS = DAYS_CN; // alias for backward compatibility
const DOW_COLOR = { 6: '#1a4a8a', 0: '#8a1a2c' };

function fmtSessionDate(dateStr) {
  if (!dateStr) return { short: '', dow: '', dowColor: 'var(--text-2)' };
  const d = new Date(dateStr + 'T12:00:00');
  const dow = DAYS_CN[d.getDay()];
  const dowColor = DOW_COLOR[d.getDay()] || 'var(--text-2)';
  return { short: `${d.getMonth() + 1}/${d.getDate()}`, dow, dowColor };
}

// ── 課次日期生成 ──
function parseWeekdays(str) {
  if (str === null || str === undefined || str === '') return [];
  str = String(str);
  const days = [];
  // ① 中文：周X/星期X/礼拜X 及单字 一二三…日/天
  const cnMap = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 };
  const cnMatches = str.match(/[周星期礼拜]+\s*([日天一二三四五六])/g);
  if (cnMatches) { cnMatches.forEach(m => { const ch = m.slice(-1); if (ch in cnMap) days.push(cnMap[ch]); }); }
  // ② 数字：1-7（ISO：周一=1…周日=7），转 JS getDay()（周日=0）；7→0，1-6 原样
  const numMatches = str.match(/\d+/g);
  if (numMatches) { numMatches.forEach(n => { let v = parseInt(n, 10); if (v === 0 || v === 7) days.push(0); else if (v >= 1 && v <= 6) days.push(v); }); }  // 0 和 7 都=周日
  return [...new Set(days)];
}
function generateSessionDatesFromFirst(firstDate, weekdays, totalSessions) {
  if (!firstDate || !weekdays.length || !totalSessions) return [];
  const dates = [];
  const cur = new Date(firstDate);
  const limit = new Date(firstDate);
  limit.setFullYear(limit.getFullYear() + 2);
  while (dates.length < totalSessions && cur <= limit) {
    if (weekdays.includes(cur.getDay())) dates.push(cur.toISOString().slice(0, 10));
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}

// ── 面谈记录工具（admin 和 teacher 共用）──
function buildRecordText(b) {
  const r = b.daily_record || {};
  // 优先使用实际面谈时间+时长；没有则只显示预约日期，不显示时间槽范围
  let atStr = '';
  if (b.actual_time) {
    atStr = b.actual_time.replace('T', ' ');
    if (b.actual_duration) atStr += `（${b.actual_duration}min）`;
  } else {
    atStr = b.slot_date || '';
  }
  const lines = [`【面谈记录】${b.name}`, `日期：${atStr}`, `专业：${MAJORS[b.major] || b.major || ''}`, ``];
  [['📚 知识学习进展', 'study'], ['📝 计划书完成情况', 'plan'], ['🎓 出愿情况', 'apply'], ['📖 备考情况', 'exam']].forEach(([title, k]) => {
    const st = r[`${k}_status`], ad = r[`${k}_advice`], dl = r[`${k}_deadline`];
    if (st || ad || dl) { lines.push(title); if (st) lines.push(`状态：${st}`); if (ad) lines.push(`建议：${ad}`); if (dl) lines.push(`期限：${dl}`); lines.push(''); }
  });
  if (r.issue || r.issue_advice) { lines.push('❓ 目前困惑 / 问题'); if (r.issue) lines.push(`问题：${r.issue}`); if (r.issue_advice) lines.push(`建议：${r.issue_advice}`); if (r.issue_deadline) lines.push(`期限：${r.issue_deadline}`); lines.push(''); }
  if (r.extra) { lines.push('📌 补充'); lines.push(r.extra); lines.push(''); }
  if (typeof ivmText === 'function') { const mt = ivmText(b); if (mt) { lines.push(mt); lines.push(''); } }   // 模拟面试记录（shared/mock-interview.js）
  return lines.join('\n');
}

function renderRecordForm(id, r) {
  r = r || {};
  const sec = (title, fields) => `<div style="margin-bottom:10px;padding:10px;background:var(--bg);border-radius:3px;border:1px solid var(--border-light)"><div style="font-size:10px;font-weight:600;color:var(--text-2);margin-bottom:8px">${title}</div>${fields}</div>`;
  const sel = (k, opts) => `<div class="form-group" style="margin-bottom:6px"><label class="form-label">状态</label><select id="rf_${k}_status_${id}" style="font-size:11px"><option value="">请选择</option>${opts.map(o => `<option ${r[`${k}_status`] === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`;
  const ta = (k, ph, label) => `<div class="form-group" style="margin-bottom:6px"><label class="form-label">${label || '建议'}</label><textarea id="rf_${k}_advice_${id}" rows="2" placeholder="${ph}" style="font-size:11px">${r[`${k}_advice`] || ''}</textarea></div>`;
  const dl = (k) => {
    const val = r[`${k}_deadline`] || '';
    const m = val.match(/^(\d{4})年(\d{1,2})月(上旬|中旬|下旬)$/);
    const yr = m ? m[1] : (val ? '' : new Date().getFullYear());
    const mo = m ? m[2] : '';
    const xun = m ? m[3] : '';
    return `<div class="form-group" style="margin-bottom:0"><label class="form-label">期限</label>
      <div style="display:flex;align-items:center;gap:4px">
        <input type="text" inputmode="numeric" maxlength="4" id="rf_${k}_deadline_y_${id}" value="${yr}" placeholder="年" style="font-size:11px;width:56px;text-align:center">
        <span style="font-size:11px;color:var(--text-2)">年</span>
        <input type="text" inputmode="numeric" maxlength="2" id="rf_${k}_deadline_m_${id}" value="${mo}" placeholder="月" style="font-size:11px;width:48px;text-align:center">
        <span style="font-size:11px;color:var(--text-2)">月</span>
        <select id="rf_${k}_deadline_x_${id}" style="font-size:11px;width:60px">
          <option value="">旬</option>
          <option ${xun==='上旬'?'selected':''}>上旬</option>
          <option ${xun==='中旬'?'selected':''}>中旬</option>
          <option ${xun==='下旬'?'selected':''}>下旬</option>
        </select>
      </div>
    </div>`;
  };
  return `
    ${sec('📚 知识学习进展', sel('study', ['进展顺利并能掌握', '能够稳定跟上', '需要更多时间', '没有很好跟上进度', '遇到困难']) + ta('study', '例：建议定期复习…') + dl('study'))}
    ${sec('📝 计划书完成情况', sel('plan', ['未开始', '在收集材料', '遇到困难', '撰写中', '已完成']) + ta('plan', '例：参考先行研究…') + dl('plan'))}
    ${sec('🎓 出愿情况', sel('apply', ['未开始', '完成择校', '已联系教授', '准备中', '已出愿']) + ta('apply', '') + dl('apply'))}
    ${sec('📖 备考情况', sel('exam', ['未开始', '在写过去问', '过去问已提交', '在准备面试稿', '模拟面试阶段']) + ta('exam', '') + dl('exam'))}
    ${sec('❓ 目前困惑 / 问题', `
      <div class="form-group" style="margin-bottom:6px"><label class="form-label">困惑内容</label><textarea id="rf_issue_content_${id}" rows="2" style="font-size:11px">${r.issue || ''}</textarea></div>
      <div class="form-group" style="margin-bottom:6px"><label class="form-label">解决建议</label><textarea id="rf_issue_advice_${id}" rows="2" style="font-size:11px">${r.issue_advice || ''}</textarea></div>
      <div class="form-group" style="margin-bottom:0"><label class="form-label">期限</label>
      <div style="display:flex;align-items:center;gap:4px">
        ${(() => { const val=r.issue_deadline||''; const m=val.match(/^(\d{4})年(\d{1,2})月(上旬|中旬|下旬)$/); const yr=m?m[1]:(val?'':new Date().getFullYear()); const mo=m?m[2]:''; const xun=m?m[3]:''; return `<input type="text" inputmode="numeric" maxlength="4" id="rf_issue_deadline_y_${id}" value="${yr}" placeholder="年" style="font-size:11px;width:56px;text-align:center"><span style="font-size:11px;color:var(--text-2)">年</span><input type="text" inputmode="numeric" maxlength="2" id="rf_issue_deadline_m_${id}" value="${mo}" placeholder="月" style="font-size:11px;width:48px;text-align:center"><span style="font-size:11px;color:var(--text-2)">月</span><select id="rf_issue_deadline_x_${id}" style="font-size:11px;width:60px"><option value="">旬</option><option ${xun==='上旬'?'selected':''}>上旬</option><option ${xun==='中旬'?'selected':''}>中旬</option><option ${xun==='下旬'?'selected':''}>下旬</option></select>`; })()}
      </div></div>
    `)}
    <div style="padding:10px;background:var(--bg);border-radius:3px;border:1px solid var(--border-light)">
      <div style="font-size:10px;font-weight:600;color:var(--text-2);margin-bottom:6px">📌 补充</div>
      <textarea id="rf_extra_${id}" rows="2" placeholder="语学成绩、学生诉求、评价等…" style="font-size:11px">${r.extra || ''}</textarea>
    </div>`;
}

function getRecordFromForm(id) {
  const v = (k) => document.getElementById(`rf_${k}_${id}`)?.value || '';
  const dl = (k) => {
    const y = document.getElementById(`rf_${k}_deadline_y_${id}`)?.value || '';
    const m = document.getElementById(`rf_${k}_deadline_m_${id}`)?.value || '';
    const x = document.getElementById(`rf_${k}_deadline_x_${id}`)?.value || '';
    return (y && m) ? `${y}年${m}月${x||'上旬'}` : '';
  };
  return {
    study_status: v('study_status'), study_advice: v('study_advice'), study_deadline: dl('study'),
    plan_status: v('plan_status'), plan_advice: v('plan_advice'), plan_deadline: dl('plan'),
    apply_status: v('apply_status'), apply_advice: v('apply_advice'), apply_deadline: dl('apply'),
    exam_status: v('exam_status'), exam_advice: v('exam_advice'), exam_deadline: dl('exam'),
    issue: v('issue_content'), issue_advice: v('issue_advice'),
    issue_deadline: (() => {
      const y = document.getElementById(`rf_issue_deadline_y_${id}`)?.value || '';
      const m = document.getElementById(`rf_issue_deadline_m_${id}`)?.value || '';
      const x = document.getElementById(`rf_issue_deadline_x_${id}`)?.value || '';
      return (y && m) ? `${y}年${m}月${x||'上旬'}` : '';
    })(),
    extra: v('extra'),
  };
}
function typeLabel(t) { return t === 'daily' ? '日常学习面谈' : t === 'plan' ? '计划书相关' : t === 'vip' ? 'VIP预约' : '模拟面试'; }
function typeTag(t) { return t === 'daily' ? 'tag-daily' : t === 'plan' ? 'tag-plan' : t === 'vip' ? 'tag-vip' : 'tag-mock'; }
// 教务补录的预约：永久带灰色标签（点开 / 悬停看补录原因）；三端的预约卡片共用
function manualEntryTag(b) {
  if (!b || !b.manual_entry) return '';
  const tip = ('教务补录' + (b.manual_reason ? '：' + b.manual_reason : '')).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<span title="${tip}" onclick="event.stopPropagation();alert(this.title)" style="font-size:10px;color:#6b6b6b;background:#ececec;border:1px solid #d6d6d6;border-radius:2px;padding:0 5px;margin-left:6px;font-weight:400;cursor:pointer;white-space:nowrap">教务补录</span>`;
}
function slotCap(tr) {
  const [a, b] = (tr || '').split('–');
  if (!a || !b) return 4;
  const [ah, am] = a.split(':').map(Number);
  const [bh, bm] = b.split(':').map(Number);
  return Math.max(1, Math.floor(((bh * 60 + bm) - (ah * 60 + am)) / 15));
}

// ── 文件相关 ──
// 把一段纯文本下载为 .doc 文件（Word 兼容，无需额外库）
function downloadAsWord(filename, title, content) {
  const escaped = String(content || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>');
  const html = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head><meta charset="utf-8"><title>${title||''}</title>
<style>body{font-family:'Microsoft YaHei',sans-serif;font-size:14px;line-height:1.8}h1{font-size:18px}</style>
</head>
<body>${title?`<h1>${title}</h1>`:''}<div>${escaped}</div></body></html>`;
  const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename.endsWith('.doc')?filename:filename+'.doc';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
}

// 生成提取码（避免易混淆字符 0/O/1/I）
function generateRetrievalCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// ── 学生搜索 ──
// 拼音首字母字典与匹配规则已搬到 shared/search.js（searchMatch / matchesPinyin）；这里保留函数名，旧调用不用改
// 搜：姓名（汉字 / 拼音首字母）、专业（中文名 / key）、学校、备注；空格分隔多个关键词需全部满足
function matchesStudentSearch(student, query) {
  return searchMatch(query, studentSearchFields(student));
}

// ── 预约状态统一工具函数 ──

/**
 * 返回预约状态的中文标签
 * @param {object} booking - booking 对象，需要 status 和 student_confirmed 字段
 * @param {boolean} showStudentConfirmed - 是否区分显示「学生已确认」（admin端用）
 */
function bookingStatusLabel(booking, showStudentConfirmed = false) {
  const s = booking.status;
  if (s === 'pending') return '待确认';
  if (s === 'completed') return '已完成';
  if (s === 'cancelled') return '已取消';
  if (s === 'confirmed') {
    if (showStudentConfirmed && booking.student_confirmed) return '学生已确认';
    return '已确认';
  }
  return s || '未知';
}

/**
 * 返回状态对应的前景色（CSS 变量或颜色值）
 */
function bookingStatusColor(booking) {
  const s = booking.status;
  if (s === 'cancelled') return 'var(--danger)';
  if (s === 'completed') return 'var(--ok)';
  if (s === 'confirmed') {
    if (booking.student_confirmed) return 'var(--ok)';
    return '#1a6a9a';
  }
  return '#856404'; // pending
}

/**
 * 返回状态对应的背景色
 */
function bookingStatusBg(booking) {
  const s = booking.status;
  if (s === 'cancelled') return '#fdecea';
  if (s === 'completed') return 'var(--ok-bg)';
  if (s === 'confirmed') {
    if (booking.student_confirmed) return 'var(--ok-bg)';
    return '#e8f4fd';
  }
  return '#fff3cd'; // pending
}

/**
 * 返回状态对应的左边框色（老师端卡片用）
 */
function bookingStatusBorderColor(booking) {
  const s = booking.status;
  if (s === 'pending') return 'var(--warn)';
  return 'var(--ok)';
}

/**
 * 渲染状态 badge HTML
 */
function bookingStatusBadge(booking, showStudentConfirmed = false) {
  const label = bookingStatusLabel(booking, showStudentConfirmed);
  const color = bookingStatusColor(booking);
  const bg = bookingStatusBg(booking);
  return `<span style="font-size:10px;background:${bg};color:${color};padding:2px 7px;border-radius:2px;white-space:nowrap">${label}</span>`;
}

/**
 * VIP预约是否已完成（老师填记录 OR 学生已确认）
 */
function isVipDone(booking) {
  return booking.status === 'completed' || booking.student_confirmed;
}

// ── 语言成绩文本 → 进度状态映射 ──
function mapJapaneseScore(scoreText) {
  if (!scoreText) return '';
  const t = scoreText.toString();
  if (/^暂无(成绩|计划)(；暂无(成绩|计划))?$/.test(t)) return '';
  // 明确写出合格
  if (t.includes('N1合格')) return 'N1合格';
  if (t.includes('N2合格')) return 'N2合格';
  if (t.includes('EJU完成')) return 'EJU完成';
  // 有分数数字且没有「待考/备考」→ 已合格
  if (/\d{2,3}/.test(t) && !t.includes('待考') && !t.includes('备考')) {
    if (t.includes('N1')) return 'N1合格';
    if (t.includes('N2')) return 'N2合格';
    if (t.includes('EJU')) return 'EJU完成';
    return '成绩待出';
  }
  // 待考/备考/报名 → 区分N几
  if (t.includes('待考') || t.includes('备考') || t.includes('报名')) {
    if (t.includes('N1')) return '已报名(N1)';
    if (t.includes('N2')) return '已报名(N2)';
    if (t.includes('EJU')) return '已报名(EJU)';
    return '已报名';
  }
  if (t.includes('EJU')) return 'EJU完成';
  return '备考中';
}

function mapEnglishScore(scoreText) {
  if (!scoreText) return '';
  const t = scoreText.toString();
  if (/^暂无(成绩|计划)(；暂无(成绩|计划))?$/.test(t)) return '';
  if (t === '不需要' || t === '无') return '不需要';
  // 待考/备考/报名 → 区分考试类型
  if (t.includes('待考') || t.includes('备考') || t.includes('报名')) {
    if (t.includes('TOEFL')) return '已报名(TOEFL)';
    if (t.includes('IELTS')) return '已报名(IELTS)';
    if (t.includes('TOEIC')) return '已报名(TOEIC)';
    if (t.includes('GRE')) return '已报名(GRE)';
    if (t.includes('GMAT')) return '已报名(GMAT)';
    return '已报名';
  }
  // 有分数 → 显示考试类型
  if (/\d/.test(t) && !t.includes('待考') && !t.includes('备考')) {
    if (t.includes('TOEFL')) return 'TOEFL完成';
    if (t.includes('IELTS')) return 'IELTS完成';
    if (t.includes('TOEIC')) return 'TOEIC完成';
    if (t.includes('GRE')) return 'GRE完成';
    if (t.includes('GMAT')) return 'GMAT完成';
    return '已完成';
  }
  return '备考中';
}

// ── 出願数据库 HTML 导出（共享） ──
// filtered: 已筛选的学校列表
// opts: { majorLabel, filterLine, showMajor, majorMap }
function exportAdmissionHtmlShared(filtered, opts) {
  if (!filtered.length) { alert('没有可导出的数据'); return; }
  const { majorLabel, filterLine, showMajor, majorMap } = opts;
  const today = new Date().toLocaleDateString('zh-CN', {year:'numeric',month:'2-digit',day:'2-digit'});

  const colDefs = [
    ...(showMajor ? [['专业','56px','school']] : []),
    ['大学名','108px','school'],
    ['設置主体','40px','school'],
    ['研究科名','136px','school'],
    ['専攻名','96px','school'],
    ['コース名','88px','school'],
    ['出願類型','68px','time'],
    ['資格審査','68px','time'],
    ['出願期間','68px','time'],
    ['筆記試験','68px','time'],
    ['口述試験','68px','time'],
    ['合格発表','68px','time'],
    ['英語','42px','lang'],
    ['日語','42px','lang'],
    ['英語明細','120px','lang'],
    ['日語明細','120px','lang'],
  ];

  const thColors = {
    school: { bg:'#2c4a7c', border:'#1e3560' },
    time:   { bg:'#3d6b4f', border:'#2a4d38' },
    lang:   { bg:'#7c4a2c', border:'#5e3520' },
  };
  const engColor = v => v==='必須'?'#1a56a0':v==='任意'?'#b45309':'#888';

  const rows = filtered.map((s,i) => `<tr class="${i%2===1?'even':''}">
    ${showMajor ? `<td>${(majorMap&&majorMap[s.major])||s.major}</td>` : ''}
    <td class="bold">${s.university||''}</td>
    <td class="center">${s.type||''}</td>
    <td>${s.faculty||''}</td>
    <td>${s.department||''}</td>
    <td>${s.course||''}</td>
    <td>${s.admission_type||''}</td>
    <td>${s.doc_review_period||''}</td>
    <td>${s.application_period||''}</td>
    <td>${s.written_exam||''}</td>
    <td>${s.oral_exam||''}</td>
    <td>${s.result_date||''}</td>
    <td class="center" style="color:${engColor(s.english_required)};font-weight:700">${s.english_required||'-'}</td>
    <td class="center" style="color:${engColor(s.japanese_required)};font-weight:700">${s.japanese_required||'-'}</td>
    <td>${typeof adgTestsText==='function'?adgTestsText(s,'en'):''}</td>
    <td>${typeof adgTestsText==='function'?adgTestsText(s,'jp'):''}</td>
  </tr>`).join('');

  const theadCells = colDefs.map(([l,,g]) =>
    `<th style="background:${thColors[g].bg};border-color:${thColors[g].border}">${l}</th>`
  ).join('');

  const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">
<title>${majorLabel} 出願学校名单 ${today}</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:'Hiragino Sans','Noto Sans JP','Yu Gothic','MS Gothic',sans-serif;font-size:11px;color:#222;background:#fff;padding:20px}
  .title-block{margin-bottom:14px;border-left:4px solid #2c4a7c;padding-left:10px}
  h1{font-size:16px;font-weight:700;margin-bottom:4px}
  .meta{font-size:11px;color:#555;margin-bottom:3px}
  .filters{font-size:11px;color:#2c4a7c;background:#eef3fb;border-radius:3px;padding:4px 8px;display:inline-block;margin-top:4px}
  table{border-collapse:collapse;width:100%;table-layout:fixed;margin-top:12px}
  th{padding:6px 4px;text-align:left;font-size:10px;font-weight:700;color:#fff;border:1px solid #ccc;white-space:nowrap}
  td{padding:5px 4px;border:1px solid #ddd;vertical-align:top;word-break:break-all;line-height:1.5;font-size:11px}
  tr.even td{background:#f4f7fb}
  .bold{font-weight:700}.center{text-align:center}
  ${colDefs.map(([,w],i)=>`col:nth-child(${i+1}){width:${w}}`).join('')}
  #wm{position:fixed;top:0;left:0;right:0;bottom:0;pointer-events:none;z-index:9999;overflow:hidden}
  #wm span{position:absolute;font-size:16px;font-weight:700;color:rgba(0,0,0,0.15);white-space:nowrap;transform:rotate(-35deg);letter-spacing:3px;font-family:sans-serif}
  @page{size:A3 landscape;margin:12mm}
  @media print{body{padding:0;font-size:10px}td{font-size:10px;padding:4px 3px}th{font-size:9px;padding:5px 3px}.title-block{margin-bottom:10px}#wm{position:fixed}}
</style></head><body>
<div class="title-block">
  <h1>${majorLabel} 可出願学校名单</h1>
  <div class="meta">唯新教育 · ${today} · 共 ${filtered.length} 条</div>
  <div class="filters">筛选条件：${filterLine}</div>
</div>
<table>
  <colgroup>${colDefs.map(([,w])=>`<col style="width:${w}">`).join('')}</colgroup>
  <thead><tr>${theadCells}</tr></thead>
  <tbody>${rows}</tbody>
</table>
<div style="margin-top:20px;padding:12px 14px;border:1px solid #ddd;border-radius:4px;background:#fafafa;font-size:10px;color:#666;line-height:1.9">
  <div style="font-weight:700;color:#444;margin-bottom:6px">📌 使用说明</div>
  <div>・<strong>旬的参考时间</strong>：上旬约为1日～10日，中旬约为11日～20日，下旬约为21日～月末。实际截止日期以各校官方募集要项为准。</div>
  <div>・<strong>出愿信息每年均有变化</strong>，本表格仅供参考，具体出愿期间、考试日程、募集人数等信息请务必确认当年度各校最新出愿要项。</div>
  <div>・<strong>语言成绩要求</strong>：各校对语言考试类型（JLPT / EJU / TOEFL / IELTS 等）及分数要求不同，部分学校另有内部要求，请以官方要项为准。</div>
  <div>・如有疑问请联系唯新教育老师确认。</div>
</div>
<div id="wm"></div>
<script>
(function(){
  var wm=document.getElementById('wm');
  var text='唯新教育  TRANSFORM EDUCATION';
  for(var y=-100;y<1000;y+=100){for(var x=-200;x<1600;x+=320){var s=document.createElement('span');s.textContent=text;s.style.left=x+'px';s.style.top=y+'px';wm.appendChild(s);}}
})();
</script>
</body></html>`;

  const blob = new Blob([html], {type:'text/html;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `出願名单_${majorLabel}_${today.replace(/\//g,'-')}.html`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 构建筛选条件描述文字（共享）
function buildAdmissionFilterDesc(opts) {
  const { english, japanese, search, monthFrom, monthTo, filtered, engTests, jpTests } = opts;
  const desc = [];
  if (english && english !== 'all') desc.push(`英语：${english==='必須'?'必须':english==='任意'?'任意':'不要'}`);
  if (japanese && japanese !== 'all') desc.push(`日语：${japanese==='必須'?'必须':japanese==='任意'?'任意':'不要'}`);
  if (engTests && engTests.size) desc.push(`接受英语考试：${[...engTests].join('/')}`);
  if (jpTests && jpTests.size) desc.push(`接受日语考试：${[...jpTests].map(k => k.replace(/^JLPT-/, '')).join('/')}`);
  if (search && search.trim()) desc.push(`关键词：${search.trim()}`);
  if (monthFrom || monthTo) {
    desc.push(`出願：${monthFrom?monthFrom+'月':'不限'}～${(monthFrom&&monthTo&&+monthFrom>+monthTo)?'次年':''}${monthTo?monthTo+'月':'不限'}`);
  }
  return desc.length ? desc.join('　|　') : '全部';
}

// ══════════════════════════════════
// 考学进度时间线 共享常量和工具函数
// ══════════════════════════════════

const PROGRESS_OPTIONS = {
  japanese: ['不需要','备考中','已报名(N2)','已报名(N1)','已报名(EJU)','成绩待出','N2合格','N1合格','EJU完成'],
  english:  ['不需要','备考中','已报名(TOEFL)','已报名(IELTS)','已报名(TOEIC)','已报名(GRE)','已报名(GMAT)','成绩待出','TOEFL完成','IELTS完成','TOEIC完成','GRE完成','GMAT完成','已完成'],
  plan:     ['未开始','收集资料中','撰写中','修改中','已完成'],
  apply:    ['择校确认中','联系教授中','材料准备中','已出愿','合格发表中','已合格'],
  exam:     ['不需要','笔试练习中','面试准备中','已完成'],
};

const PROGRESS_LABELS = {
  japanese: '日语成绩',
  english:  '英语成绩',
  plan:     '计划书',
  apply:    '出愿',
  exam:     '备考',
};

const PROGRESS_ICONS = {
  japanese: '🗣',
  english:  '📝',
  plan:     '📄',
  apply:    '🏫',
  exam:     '✏️',
};

// 每个维度的"完成"状态
const PROGRESS_DONE = {
  japanese: ['不需要','N2合格','N1合格','EJU完成'],
  english:  ['不需要','已完成'],
  plan:     ['已完成'],
  apply:    ['已合格'],
  exam:     ['不需要','已完成'],
};

// 来源标签
const PROGRESS_SOURCE_LABEL = {
  student: { label: '学生', color: '#1a6a9a', bg: '#e8f4fd' },
  teacher: { label: '老师', color: '#2a7a4a', bg: '#e4f5ee' },
  admin:   { label: 'Admin', color: '#7a3a8a', bg: '#f3e8fa' },
  booking: { label: '面谈记录', color: '#856404', bg: '#fff3cd' },
};

/**
 * 判断某个状态是否已完成
 */
function isProgressDone(dimension, value) {
  return value && (PROGRESS_DONE[dimension] || []).includes(value);
}

/**
 * 从时间线数组中提取每个维度的最新状态
 * @param {Array} timeline - student_progress_timeline 记录数组（按时间正序）
 */
function getLatestProgress(timeline) {
  const latest = { japanese: '', english: '', plan: '', apply: '', exam: '', notes: '' };
  if (!timeline || !timeline.length) return latest;
  // 按 created_at 正序，后面的覆盖前面的
  const sorted = [...timeline].sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
  sorted.forEach(entry => {
    Object.keys(latest).forEach(k => {
      if (entry[k]) latest[k] = entry[k];
    });
  });
  return latest;
}

/**
 * 生成一条进度时间线记录（插入前调用）
 */
function makeProgressEntry({ studentId, studentName, major, source, sourceName, bookingId, recordedAt, japanese, english, plan, apply, exam, notes }) {
  return {
    id: `spt-${Date.now()}-${Math.random().toString(36).slice(2,5)}`,
    student_id: studentId,
    student_name: studentName,
    major: major || '',
    japanese: japanese || '',
    english: english || '',
    plan: plan || '',
    apply: apply || '',
    exam: exam || '',
    notes: notes || '',
    source: source || 'admin',
    source_name: sourceName || '',
    booking_id: bookingId || '',
    recorded_at: recordedAt || '',
  };
}

/**
 * 渲染进度状态 badge
 */
function renderProgressBadge(dimension, value) {
  if (!value) return '<span style="font-size:10px;color:var(--text-3)">未填写</span>';
  const done = isProgressDone(dimension, value);
  const color = done ? 'var(--ok)' : value === '未开始' || value === '不需要' ? 'var(--text-3)' : 'var(--warn)';
  const bg = done ? 'var(--ok-bg)' : value === '未开始' || value === '不需要' ? 'var(--bg)' : 'var(--warn-bg)';
  return `<span style="font-size:10px;background:${bg};color:${color};padding:2px 8px;border-radius:3px;font-weight:600;white-space:nowrap">${value}</span>`;
}

/**
 * 渲染单条时间线记录
 */
function renderProgressTimelineEntry(entry, canEdit = false, onEdit = '') {
  const src = PROGRESS_SOURCE_LABEL[entry.source] || PROGRESS_SOURCE_LABEL.admin;
  const dims = ['japanese','english','plan','apply','exam'].filter(k => entry[k]);
  return `<div style="display:flex;gap:10px;padding:8px 0;border-bottom:1px solid var(--border-light)">
    <div style="min-width:60px;text-align:right">
      <span style="font-size:10px;background:${src.bg};color:${src.color};padding:1px 6px;border-radius:2px">${src.label}</span>
      ${entry.source_name ? `<div style="font-size:9px;color:var(--text-3);margin-top:2px">${entry.source_name}</div>` : ''}
    </div>
    <div style="flex:1">
      <div style="font-size:10px;color:var(--text-3);margin-bottom:4px">${entry.recorded_at || entry.created_at?.slice(0,10) || ''}</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:4px">
        ${dims.map(k => `<div style="font-size:11px">${PROGRESS_ICONS[k]} ${PROGRESS_LABELS[k]}：${renderProgressBadge(k, entry[k])}</div>`).join('')}
      </div>
      ${entry.notes ? `<div style="font-size:11px;color:var(--text-2);margin-top:4px">💬 ${entry.notes}</div>` : ''}
    </div>
    ${canEdit ? `<button onclick="${onEdit}" style="font-size:10px;background:none;border:1px solid var(--border);border-radius:2px;padding:2px 8px;cursor:pointer;color:var(--text-3);white-space:nowrap;align-self:flex-start">编辑</button>` : ''}
  </div>`;
}

// ── 志望校推进状态（学生/老师/admin 共用） ──
const SCHOOL_STATUS_LABELS = {
  preparing: { t:'已选定・未联系教授', c:'#8a7a68' },
  contacted: { t:'已发邮件・待教授回复', c:'#b8860b' },
  prof_ok:   { t:'教授回复可报考', c:'#2a9e6a' },
  prof_ng:   { t:'教授婉拒・需换校', c:'#b03a2e' },
  applied:   { t:'已出愿', c:'#2a6aad' },
  passed:    { t:'合格 🎉', c:'#2a9e6a' },
  // 日本考试笔试/面试常分开进行，细分记录不合格发生在哪个阶段（旧数据的 failed 仍兼容显示）
  failed_written:   { t:'笔试不合格', c:'#b03a2e' },
  failed_interview: { t:'笔试合格・面试不合格', c:'#b03a2e' },
  failed:    { t:'不合格（未注明阶段）', c:'#b03a2e' },
};
const SCHOOL_FAILED_STATUSES = ['failed_written', 'failed_interview', 'failed'];
function schoolStatusLabel(v) { return SCHOOL_STATUS_LABELS[v] || SCHOOL_STATUS_LABELS.preparing; }
// 志望校级别：只用颜色区分，不用红黄绿圆圈
// 出愿数据库专业清单（唯一数据源：以后新增出愿专业只改这里，老师权限/出愿库/老师端出愿查询都会自动跟上）
const ADMISSION_MAJORS = {
  shakai:'社会学', keiei:'経営学', keizai:'経済学', shinpan:'新闻传播学',
  fukushi:'社会福祉学', jpjiaoyu:'日本语教育', hyosho:'表象文化・文学・哲学',
  seiji:'政治学', toyo:'東洋史', bunka:'文化人类学', mot:'MOT', tokei:'統計・計量',
  kyoiku:'教育学',
};
// 出愿专业改由数据库表 admission_majors 维护（有则以表为准，可在出愿数据库页面「＋新增出愿专业」增删）；
// 表为空/加载失败时退回上面的内置清单。各页面 init 里调用一次即可。
let admissionMajorsLoaded = false;
// 出愿专业 → 领域（来自 admission_majors.domain；没填的退回 MAJOR_DOMAIN，都没有就不属于任何领域）
const ADMISSION_MAJOR_DOMAIN = {};
function admissionMajorDomain(key) { return ADMISSION_MAJOR_DOMAIN[key] || MAJOR_DOMAIN[key] || ''; }
// 出愿专业 → 归属的本校专业（admission_majors.home_majors，可多个）。只用于老师可见性匹配，不改显示名、不改 admission_schools.major；
// 没设置 = 用自身 key（和以前一样）
const ADMISSION_MAJOR_HOME = {};
function admissionMajorHomes(key) { const h = ADMISSION_MAJOR_HOME[key]; return h && h.length ? h : [key]; }
// 老师"所在领域"：归谁管(managed_by)；没设就用负责专业(majors)所属领域
function teacherAdmDomains(t) {
  const mb = (t && t.managed_by) || [];
  if (mb.length) return [...new Set(mb)];
  return [...new Set(((t && t.majors) || []).map(m => MAJOR_DOMAIN[m]).filter(Boolean))];
}
// 管理职位（teachers.position，只有正社员）和执行角色（teachers.roles，可多个）；默认功能存在 role_templates 表
// 条目 = [key, 名称, 是否启用, 是否内置]；TEACHER_POSITIONS / TEACHER_ROLES 含已停用的（显示、筛选用），选择时用 teacherPositionsActive() / teacherRolesActive()
// 写死值是兜底；loadAppOptions() 读 app_options 后原地覆盖。自定义项（key 以 c_ 开头）只是名称标签，不带任何权限
let TEACHER_POSITIONS = [['lead', '负责人', true, true], ['sales', '营业', true, true], ['liaison', '对接', true, true], ['soumu', '总务', true, true], ['soumu_asst', '总务助理', true, true]];
let TEACHER_ROLES = [['senmon', '专业课老师', true, true], ['ta', 'TA', true, true], ['homeroom', '班主任', true, true]];
function teacherPositionsActive() { return TEACHER_POSITIONS.filter(x => x[2] !== false); }
function teacherRolesActive() { return TEACHER_ROLES.filter(x => x[2] !== false); }
function teacherPositionLabel(k) { const r = TEACHER_POSITIONS.find(x => x[0] === k); return r ? r[1] : ''; }
function teacherRoleLabel(k) { const r = TEACHER_ROLES.find(x => x[0] === k); return r ? r[1] : ''; }
// 读 app_options，按 sort 覆盖上面三个列表；表还没建 / 没权限读 / 某类没有数据时，保留写死值
let appOptionsLoaded = false;
async function loadAppOptions() {
  let rows = null;
  try { rows = await sb('/rest/v1/app_options?select=kind,key,label,sort,builtin,active&order=sort.asc,key.asc', 'GET', null, { cache: 'no-store' }); }
  catch (e) { return false; }
  if (!Array.isArray(rows)) return false;
  const of = k => rows.filter(r => r.kind === k && r.key);
  const pos = of('teacher_position'), rol = of('teacher_role'), src = of('student_source');
  const toArr = r => [r.key, r.label || r.key, r.active !== false, !!r.builtin];
  if (pos.length) TEACHER_POSITIONS.splice(0, TEACHER_POSITIONS.length, ...pos.map(toArr));
  if (rol.length) TEACHER_ROLES.splice(0, TEACHER_ROLES.length, ...rol.map(toArr));
  if (src.length) {
    STUDENT_SOURCES_ALL.splice(0, STUDENT_SOURCES_ALL.length, ...src.map(r => r.label || r.key));
    STUDENT_SOURCES.splice(0, STUDENT_SOURCES.length, ...src.filter(r => r.active !== false).map(r => r.label || r.key));
  }
  appOptionsLoaded = true;
  return true;
}
// ── 营业功能的范围（宣传 / 进度规划 / 价目 / 讲师信息 / VIP 规划 / 合格案例 / 宣传资料整合共用） ──
//  1. 职位是营业（兼容：标签「营业老师」）：设了营业范围（role_scope.sales.domains）= 只管这些领域；没设 = 全部领域（现有营业不变）
//  2. 职位是对接：全部领域
//  3. 其他人（负责人、没有职位的专业课老师 / TA 等）勾了营业功能：范围 = 自己负责范围里的领域
//     （负责人的管理范围领域 + 管理范围专业所属领域 + 负责领域（空时退回隶属领域）+ 负责专业所属领域）；什么范围都没设 = 空，不退回全部
// salesScopeUnlimited(t)：不限（全部领域）；salesScopeDomains(t)：限定时的领域列表（限定且为空 = 什么都不能看，见 salesScopeEmpty）
function salesIsSalesRole(t) { return !!t && (t.position === 'sales' || (Array.isArray(t.tags) && t.tags.includes('营业老师'))); }
function _salesOwnDomains(t) {   // 营业职位自己设的营业范围
  const d = t && t.position === 'sales' && t.role_scope && t.role_scope.sales && t.role_scope.sales.domains;
  return Array.isArray(d) ? d.filter(Boolean) : [];
}
function _salesDomOfMajor(k) { return isMajorGroup(k) ? (groupDomain(k) || MAJOR_DOMAIN[MAJOR_GROUPS[k][0]] || '') : (MAJOR_DOMAIN[k] || ''); }
function salesScopeUnlimited(t) {
  if (!t) return true;
  if (t.position === 'liaison') return true;
  if (salesIsSalesRole(t)) return !_salesOwnDomains(t).length;
  return false;
}
function salesScopeDomains(t) {
  if (salesScopeUnlimited(t)) return [];
  if (salesIsSalesRole(t)) return _salesOwnDomains(t);
  const set = new Set();
  if (t.position === 'lead' && managerScopeNonEmpty(t.manage_scope)) {
    (t.manage_scope.domains || []).forEach(d => set.add(d));
    (t.manage_scope.majors || []).forEach(m => { const d = _salesDomOfMajor(m); if (d) set.add(d); });
  }
  ((t.domains || []).length ? t.domains : (t.managed_by || [])).forEach(d => { if (d) set.add(d); });
  (t.majors || []).forEach(m => { const d = _salesDomOfMajor(m); if (d) set.add(d); });
  return [...set];
}
// 限定范围但一个领域都没有（什么范围都没设）：营业功能要提示「还没有设置负责范围」
function salesScopeEmpty(t) { return !!t && !salesScopeUnlimited(t) && !salesScopeDomains(t).length; }
function salesScopeEmptyMe() { return typeof teacherData !== 'undefined' && !!teacherData && salesScopeEmpty(teacherData); }
const SALES_SCOPE_EMPTY_MSG = '还没有设置负责范围，请联系管理员';
// 这位老师的营业范围里有没有这个领域（不限 = 都有；限定时没有领域的内容不算在内）
function salesDomOk(t, dom) { return salesScopeUnlimited(t) || (!!dom && salesScopeDomains(t).includes(dom)); }
// 老师端当前登录的老师（teacherData）的营业范围判断；非老师端 = 不限
function salesDomOkMe(dom) { return typeof teacherData === 'undefined' || !teacherData || salesDomOk(teacherData, dom); }
function salesMajorOkMe(key) { return typeof teacherData === 'undefined' || !teacherData || salesMajorOk(teacherData, key); }
// 老师（有 managed_by / domains / majors 的行）是否在当前老师的营业范围内：隶属 / 负责领域，或负责专业所属领域，有一个在范围里就算
function salesTeacherOkMe(row) {
  if (typeof teacherData === 'undefined' || !teacherData) return true;
  if (salesScopeUnlimited(teacherData)) return true;
  const sd = salesScopeDomains(teacherData);
  const doms = new Set([...(row.managed_by || []), ...(row.domains || [])]);
  (row.majors || []).forEach(m => { const d = MAJOR_DOMAIN[m]; if (d) doms.add(d); });
  return sd.some(d => doms.has(d));
}
// 专业（含分组）是否在营业范围内
function salesMajorOk(t, key) {
  if (salesScopeUnlimited(t)) return true;
  return !!key && salesScopeDomains(t).includes(_salesDomOfMajor(key));
}
// 范围规则由角色模板里的开关决定（role_templates.defaults.see_all_students / see_all_admission，在中枢「角色模板」里设置）：
//   老师的职位或任一执行角色开了 → 看全部；营业如果另外指定了营业范围，就只看营业范围。
//   模板读不到（没读到 / 这些角色都没有这个开关）→ 退回原来写死的规则：看全部学生 = 对接、没指定范围的营业；看全部出愿 = 没指定范围的营业
let ROLE_FLAG_TPL = null;   // 老师端 / 学生端等没有 admin.js 的页面：loadRoleFlagTemplates() 读到的模板
async function loadRoleFlagTemplates() {
  try {
    const rows = await sb('/rest/v1/role_templates?select=key,defaults', 'GET', null, { cache: 'no-store' });
    if (Array.isArray(rows) && rows.length) { const o = {}; rows.forEach(r => { o[r.key] = r; }); ROLE_FLAG_TPL = o; }
  } catch (e) { /* 读不到就用写死规则 */ }
  return !!ROLE_FLAG_TPL;
}
// 返回 true / false；模板里没有任何相关角色带这个开关 → null（调用方退回写死规则）
function _roleFlagOf(t, flag) {
  const tpl = (typeof _roleTpl !== 'undefined' && _roleTpl) || ROLE_FLAG_TPL;
  if (!tpl || !t) return null;
  const keys = [t.position].concat(t.roles || []).filter(Boolean);
  if (salesIsSalesRole(t) && !keys.includes('sales')) keys.push('sales');
  let known = false, on = false;
  keys.forEach(k => { const d = tpl[k] && tpl[k].defaults; if (d && typeof d[flag] === 'boolean') { known = true; if (d[flag]) on = true; } });
  return known ? on : null;
}
function canSeeAllStudents(t) {
  if (!t) return false;
  const f = _roleFlagOf(t, 'see_all_students');
  if (f === null) return t.position === 'liaison' || (salesIsSalesRole(t) && !_salesOwnDomains(t).length);
  return f && !(salesIsSalesRole(t) && _salesOwnDomains(t).length);
}
function canSeeAllAdmission(t) {
  if (!t) return false;
  const f = _roleFlagOf(t, 'see_all_admission');
  if (f === null) return salesIsSalesRole(t) && !_salesOwnDomains(t).length;
  return f && !(salesIsSalesRole(t) && _salesOwnDomains(t).length);
}
// ── 老师可见范围（学生管理 / 出願数据共用）：由「职位 + 角色 + 负责范围」算出，不再手选「可见的专业」 ──
// kind: 'student'（学生管理）| 'admission'（出願数据）
// 返回 { all, majors:Set, classIds:Set, domains:Set, rangeMajors:Set, sources:[], excluded:Set }
//   all=true → 看全部（student：营业/对接；admission：营业）；
//   majors = 范围内专业（已减去 permissions.exclude_majors）；rangeMajors = 减去之前；
//   classIds = 班主任负责班级（只用于学生，按学生的 class_ids 判断）；
//   domains = 负责的整个领域（不管这个领域下现在有没有专业：以后新增的专业 / 学生自动算在范围内）；
//   all=false 且 majors、classIds 都空 → 一个都看不到（不再有"没设就当全部"）。
function _scopeDomainMajors(dom) {
  const keys = new Set(typeof allMajorKeys === 'function' ? allMajorKeys() : Object.keys(MAJORS));
  Object.keys(MAJOR_DOMAIN).forEach(k => keys.add(k));
  Object.keys(ADMISSION_MAJORS).forEach(k => keys.add(k));
  return [...keys].filter(k => !isMajorGroup(k) && MAJOR_DOMAIN[k] === dom);
}
function teacherScope(t, kind) {
  kind = kind === 'admission' ? 'admission' : 'student';
  const sc = { kind, all: false, majors: new Set(), classIds: new Set(), domains: new Set(), rangeMajors: new Set(), mgrMajors: new Set(), mgrDomains: new Set(), ownerName: '', sources: [], excluded: new Set(), vipName: '', vipOnly: false, studentSources: [] };
  if (!t) return sc;
  sc.studentSources = Array.isArray(t.student_sources) ? t.student_sources : [];
  if (kind === 'student') sc.vipName = sc.ownerName = String(t.name || '').trim();   // 学生档案的 VIP 老师里有我 → 我能看到这个学生
  sc.vipOnly = kind === 'student' && !!(t.permissions && t.permissions.vip_only);   // 勾了「仅可见自己指导的 VIP 学生」：不按负责专业 / 领域算
  if (kind === 'admission' ? canSeeAllAdmission(t) : canSeeAllStudents(t)) { sc.all = true; return sc; }
  let mgr = false;   // 当前加的是不是「管理者范围」（负责人管理范围 / 班主任范围）：纯 VIP 学生只认这一份
  const add = (arr, src) => {
    let hit = false;
    (arr || []).forEach(m => {
      const ks = expandGroupKey(m);
      ks.forEach(k => { if (k) { sc.rangeMajors.add(k); if (mgr) sc.mgrMajors.add(k); hit = true; } });
    });
    if (hit && !sc.sources.includes(src)) sc.sources.push(src);
  };
  const addDom = (arr, src) => {
    let hit = false;
    (arr || []).forEach(d => { if (d) { sc.domains.add(d); if (mgr) sc.mgrDomains.add(d); hit = true; } });
    if (hit && !sc.sources.includes(src)) sc.sources.push(src);
  };
  const own = Array.isArray(t.majors) ? t.majors : [];
  if (!sc.vipOnly) add(own, '负责专业');
  if (!sc.vipOnly && !own.length) {
    // 负责领域（teachers.domains）= 老师自己页面能看到的领域；老数据只填了隶属领域（managed_by）时退回它
    const doms = (t.domains || []).length ? t.domains : (t.managed_by || []);
    add([].concat(...doms.map(_scopeDomainMajors)), (t.domains || []).length ? '负责领域' : '隶属领域');
    addDom(doms, (t.domains || []).length ? '负责领域' : '隶属领域');
  }
  if (t.position === 'lead' && managerScopeNonEmpty(t.manage_scope)) {
    const ms = t.manage_scope;
    mgr = true;
    add([].concat(...(ms.domains || []).map(_scopeDomainMajors)).concat(ms.majors || []), '负责人管理范围');
    addDom(ms.domains, '负责人管理范围');
    mgr = false;
  }
  const sdoms = salesIsSalesRole(t) ? salesScopeDomains(t) : [];   // 只有营业职位自己设的营业范围算进学生 / 出願数据范围（负责人等的营业范围不扩大学生范围）
  if (sdoms.length) {   // 营业指定了领域：这些领域的学生 / 出願数据都能看
    add([].concat(...sdoms.map(_scopeDomainMajors)), '营业范围');
    addDom(sdoms, '营业范围');
  }
  const hr = t.role_scope && t.role_scope.homeroom;
  if (Array.isArray(t.roles) && t.roles.includes('homeroom') && hr && kind === 'student') {
    mgr = true;
    const cls = (hr.class_ids || []).map(String);
    if (cls.length) { cls.forEach(c => sc.classIds.add(c)); sc.sources.push('班主任班级'); }
    add([].concat(...(hr.domains || []).map(_scopeDomainMajors)).concat(hr.majors || []), '班主任范围');
    addDom(hr.domains, '班主任范围');
    mgr = false;
  }
  if (kind === 'admission') {   // 范围里只留「出愿专业本身」或「某个出愿专业归属的本校专业」
    const homeSet = new Set([].concat(...Object.keys(ADMISSION_MAJOR_HOME).filter(k => ADMISSION_MAJORS[k]).map(k => ADMISSION_MAJOR_HOME[k])));
    [...sc.rangeMajors].forEach(k => { if (!ADMISSION_MAJORS[k] && !homeSet.has(k)) sc.rangeMajors.delete(k); });
  }
  const ex = (t.permissions && t.permissions.exclude_majors) || [];
  ex.forEach(m => expandGroupKey(m).forEach(k => sc.excluded.add(k)));
  sc.rangeMajors.forEach(k => { if (!sc.excluded.has(k)) sc.majors.add(k); });
  return sc;
}
function teacherScopeEmpty(sc) { return !sc || (!sc.all && !sc.vipOnly && !sc.majors.size && !sc.classIds.size && !sc.domains.size); }
// 某个学生行在不在范围内（专业命中、学生所属领域在负责领域里、或在班主任负责的班级里；不看的专业除外）
function teacherScopeHasStudent(sc, s) {
  if (!sc || !s) return false;
  if (!sourceAllowed(s, sc.studentSources)) return false;   // 来源限制：liaison / all 也要过这一关
  if (sc.all) return true;
  if (sc.vipName && Array.isArray(s.vip_teachers) && s.vip_teachers.includes(sc.vipName)) return true;   // 我是这个学生的 VIP 老师（即使专业在「排除的专业」里也能看）
  if (sc.kind === 'student' && s.is_vip_course === 'VIP') {
    // 纯 VIP 学生：只给他的 VIP 老师（上面已判断）、负责老师、班主任班级、负责人管理范围；负责专业 / 领域 / 营业范围命中不算
    if (sc.ownerName && Array.isArray(s.owner_teachers) && s.owner_teachers.includes(sc.ownerName)) return true;
    if (sc.classIds.size > 0 && studentClassIds(s).some(c => sc.classIds.has(String(c)))) return true;
    if (sc.excluded.has(s.major)) return false;
    return sc.mgrMajors.has(s.major) || (sc.mgrDomains.size > 0 && sc.mgrDomains.has(MAJOR_DOMAIN[s.major]));
  }
  if (sc.majors.has(s.major)) return true;
  if (sc.domains.size && !sc.excluded.has(s.major) && sc.domains.has(MAJOR_DOMAIN[s.major])) return true;   // 整个领域（领域下专业 / 学生以后新增也算）
  return sc.classIds.size > 0 && studentClassIds(s).some(c => sc.classIds.has(String(c)));
}
const TEACHER_SCOPE_EMPTY_MSG = '还没有设置负责专业 / 负责范围，请联系管理员';
// 出愿数据：老师能查看的出愿专业 key 列表
// 出愿专业 k 的「本校专业集合」（归属设置；没设 = 自身）与老师范围取交集：命中即可看
function teacherAdmAllowed(t) {
  const sc = teacherScope(t, 'admission');
  if (sc.all) return Object.keys(ADMISSION_MAJORS);
  const out = new Set();
  Object.keys(ADMISSION_MAJORS).forEach(k => {
    const homes = admissionMajorHomes(k);
    if (homes.some(h => sc.majors.has(h))) { out.add(k); return; }
    // 负责整个领域：按出愿专业所属领域、或归属本校专业所属领域算（领域下以后新增的专业自动算在内）
    if (sc.domains.size && homes.some(h => !sc.excluded.has(h) && (sc.domains.has(MAJOR_DOMAIN[h]) || (h === k && sc.domains.has(admissionMajorDomain(k)))))) out.add(k);
  });
  return [...out];
}
async function loadAdmissionMajorsFromDB() {
  try {
    let rows;
    try { rows = await sb('/rest/v1/admission_majors?select=key,label,domain,home_majors&order=sort_order.asc,label.asc', 'GET', null, { cache: 'no-store' }); }
    catch (e) { rows = await sb('/rest/v1/admission_majors?select=key,label,domain&order=sort_order.asc,label.asc'); }   // home_majors 列还没建
    if (rows && rows.length) {
      Object.keys(ADMISSION_MAJORS).forEach(k => delete ADMISSION_MAJORS[k]);
      Object.keys(ADMISSION_MAJOR_HOME).forEach(k => delete ADMISSION_MAJOR_HOME[k]);
      rows.forEach(r => { if (r.key && Array.isArray(r.home_majors) && r.home_majors.length) ADMISSION_MAJOR_HOME[r.key] = r.home_majors.slice(); });
      Object.keys(ADMISSION_MAJOR_DOMAIN).forEach(k => delete ADMISSION_MAJOR_DOMAIN[k]);
      // 正式专业表来的领域不被出愿专业表覆盖：MAJOR_DOMAIN 只在还没有领域时才写
      rows.forEach(r => { if (r.key && r.label) { ADMISSION_MAJORS[r.key] = r.label; if (r.domain) { if (!MAJOR_DOMAIN[r.key]) MAJOR_DOMAIN[r.key] = r.domain; ADMISSION_MAJOR_DOMAIN[r.key] = r.domain; } } });
    }
    admissionMajorsLoaded = true;
  } catch (e) { /* 加载失败保留内置清单 */ }
}
const SCHOOL_LEVEL_META = { 1:{t:'冲刺',c:'#c0392b'}, 2:{t:'匹配',c:'#b8860b'}, 3:{t:'保底',c:'#2a7a3a'} };
// 老师是否属于当前领域视角（统一给"老师管理/VIP池/候选老师/各下拉"用）
// 规则：中枢台(all)显示全部；领域视角下 = 归该领域管(managed_by) 或 负责该领域专业(majors)。
// 没设 managed_by 的老师 → 只在中枢台出现，不进任何领域视角（符合"归谁管没选就只在中枢显示"）。
function teacherInView(t){
  if(scopeAll()) return true;                                                       // 中枢台：显示全部老师
  // 完整领域：严格只认「归谁管」(managed_by)。没设 managed_by 的老师 → 不在任何领域视角出现，只在中枢台。
  if((t.managed_by||[]).some(scopeHasDomain)) return true;
  // 单独专业：负责该专业的老师
  return (t.majors||[]).some(m => VIEW_SCOPE.majors.includes(m));
}
function schoolLevelHtml(lv){ const m=SCHOOL_LEVEL_META[lv]; return m ? `<span style="color:${m.c};font-weight:600">${m.t}</span>` : ''; }
function isSchoolFailed(v) { return SCHOOL_FAILED_STATUSES.includes(v); }

// ══════════════════════════════════
// 发给学生的文字：查询码通知（文案 A）/ 面谈提醒（文案 B）
// 管理端学生管理、老师端学生管理、老师端面谈提醒共用。文字里只放该学生本人的查询码；群发文字不能带查询码。
// ══════════════════════════════════
const STUDENT_PORTAL_ROOT = 'https://edsched.github.io/transform/';
// 所有学生统一给学习页（VIP 标签按课程属性自动显示）。不带专业。opts.tab：直接打开某个标签（如 'reserve'）
function studentPortalLink(student, opts) {
  const tab = opts && opts.tab;
  return STUDENT_PORTAL_ROOT + 'student/study.html' + (tab ? `?tab=${encodeURIComponent(tab)}` : '');
}
const STUDENT_CODE_MISSING = '（未生成，请联系老师）';
// 文案 A：查询码通知
function studentCodeNoticeText(student, code) {
  const name = student.name;
  const vip = isPureVipStudent(student);
  return `${name}同学，你好！
以后你的${vip ? 'VIP 预约和课程安排' : '学习记录和面谈预约'}都统一在这个链接里：
${studentPortalLink(student)}
第一次打开时，请输入你的姓名和查询码登录。
查询码：${code || STUDENT_CODE_MISSING}
（在同一台手机上登录一次后，再打开就会自动进入。）
⚠ 查询码相当于你的个人账号密码，请妥善保存，不要告诉他人。
${vip ? 'VIP 预约、课程安排、作业、面谈记录、志望校和计划书' : '学习记录、作业、面谈记录、志望校和计划书'}都可以在这里查看和更新，请好好利用～`;
}
// 文案 B：面谈提醒（逐人，含查询码）
function bookingReminderText(student, code) {
  const name = student.name;
  return `${name}同学，你最近都一直没有预约面谈，学习上有什么问题吗？麻烦预约一下面谈噢。
预约链接：${studentPortalLink(student, { tab: 'reserve' })}
登录时请输入你的姓名和查询码：${code || STUDENT_CODE_MISSING}
⚠ 查询码请妥善保存，不要告诉他人。`;
}

// 确保学生有查询码：已有就直接用（绝不重新生成，否则学生手上的码会失效）；
// 没有才调用 rpc/issue_student_code 生成（服务端同时写入 student_login，触发器自动建登录账号）。
// student 对象会被就地更新 student_code。返回 { code, error }
async function ensureStudentCode(student) {
  if (!student) return { code: '', error: '找不到该学生' };
  if (student.student_code) return { code: student.student_code, error: '' };
  if (student.status === 'graduated') return { code: '', error: '已合格学生不需要查询码' };
  try {
    const r = await sb('/rest/v1/rpc/issue_student_code', 'POST', { p_student_id: student.id });
    let code = Array.isArray(r) ? (r[0] || '') : (r || '');
    if (code && typeof code === 'object') code = code.issue_student_code || '';
    if (!code) return { code: '', error: '生成查询码失败（没有返回查询码）' };
    student.student_code = code;
    return { code, error: '' };
  } catch (e) { return { code: '', error: '生成查询码失败：' + (e.message || '').slice(0, 120) }; }
}

function stTextEsc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }
// 逐人文字块：每人一段 + 「📋 复制」，复制后标「✓ 已复制」（一直保留，方便记住发到哪了）
// entries: [{ name, sub, text, error, copyName }]；copyName=true 时多一个「📋 姓名」按钮（只复制姓名），复制按钮改叫「📋 复制文字」
// STUDENT_TEXT_HOOKS[prefix] = fn(i)：该前缀下点「复制文字」后额外执行（如自动记「已联系·等回复」）
const STUDENT_TEXT_HOOKS = {};
function studentTextBlocksHtml(entries, prefix) {
  return entries.map((e, i) => `<div id="${prefix}_blk_${i}" style="border:1px solid var(--border-light,#ede9e2);border-radius:4px;padding:10px 12px;margin-bottom:8px">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap">
      <span id="${prefix}_nm_${i}" style="font-size:12px;font-weight:600">${stTextEsc(e.name)}</span>
      ${e.sub ? `<span style="font-size:10px;color:var(--text-3,#9a9590)">${stTextEsc(e.sub)}</span>` : ''}
      <span id="${prefix}_done_${i}" style="font-size:10px;color:var(--ok,#2a9e6a);display:none">✓ 已复制</span>
      ${e.copyName ? `<button onclick="studentNameCopy('${prefix}',${i},this)" style="margin-left:auto;font-size:11px;background:none;border:1px solid var(--border,#e2ded6);border-radius:3px;padding:3px 10px;cursor:pointer;font-family:inherit">📋 姓名</button>` : ''}
      <button onclick="studentTextCopy('${prefix}',${i})" style="${e.copyName ? '' : 'margin-left:auto;'}font-size:11px;background:none;border:1px solid var(--border,#e2ded6);border-radius:3px;padding:3px 12px;cursor:pointer;font-family:inherit">${e.copyName ? '📋 复制文字' : '📋 复制'}</button>
    </div>
    ${e.error ? `<div style="font-size:11px;color:var(--danger,#b03030);margin-bottom:6px">${stTextEsc(e.error)}</div>` : ''}
    <textarea id="${prefix}_txt_${i}" rows="${Math.min(9, String(e.text).split('\n').length + 1)}" style="width:100%;font-size:12px;line-height:1.7;padding:8px;border:1px solid var(--border,#e2ded6);border-radius:3px;background:var(--bg,#f7f5f0);font-family:inherit;resize:vertical">${stTextEsc(e.text)}</textarea>
  </div>`).join('');
}
function studentTextCopy(prefix, i) {
  const ta = document.getElementById(`${prefix}_txt_${i}`);
  if (!ta) return;
  const mark = () => {
    const d = document.getElementById(`${prefix}_done_${i}`); if (d) d.style.display = 'inline';
    const b = document.getElementById(`${prefix}_blk_${i}`); if (b) b.style.borderColor = 'var(--ok,#2a9e6a)';
    const hk = STUDENT_TEXT_HOOKS[prefix]; if (hk) { try { hk(i); } catch (e) { console.error(e); } }
  };
  try { navigator.clipboard.writeText(ta.value).then(mark, () => { ta.select(); document.execCommand('copy'); mark(); }); }
  catch (e) { ta.select(); document.execCommand('copy'); mark(); }
}
// 只复制姓名（方便先在微信里搜人）；按钮短暂显示「已复制」
function studentNameCopy(prefix, i, btn) {
  const el = document.getElementById(`${prefix}_nm_${i}`);
  if (el) copyNameText(el.textContent, btn);
}
function copyNameText(name, btn) {
  const done = () => { if (!btn) return; const o = btn.dataset.o || btn.textContent; btn.dataset.o = o; btn.textContent = '已复制'; clearTimeout(btn._t); btn._t = setTimeout(() => { btn.textContent = o; }, 1500); };
  const fb = () => { const ta = document.createElement('textarea'); ta.value = name; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) {} ta.remove(); done(); };
  try { navigator.clipboard.writeText(name).then(done, fb); } catch (e) { fb(); }
}
// 通用弹窗：title + 自定义 body HTML；返回 body 容器，方便后续更新内容
function studentTextModal(id, title, bodyHtml) {
  document.getElementById(id)?.remove();
  const modal = document.createElement('div');
  modal.id = id;
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML = `<div style="background:var(--surface,#fff);border-radius:6px;padding:18px 20px;max-width:580px;width:100%;max-height:88vh;display:flex;flex-direction:column">
    <div style="font-size:13px;font-weight:600;margin-bottom:10px">${title}</div>
    <div id="${id}_body" style="overflow-y:auto;flex:1">${bodyHtml}</div>
    <div style="display:flex;justify-content:flex-end;margin-top:10px">
      <button onclick="document.getElementById('${id}').remove()" style="font-size:12px;background:var(--accent,#5a3e28);color:#fff;border:none;border-radius:3px;padding:7px 18px;cursor:pointer;font-family:inherit">关闭</button>
    </div>
  </div>`;
  modal.onclick = e => { if (e.target === modal) modal.remove(); };
  document.body.appendChild(modal);
  return document.getElementById(id + '_body');
}

// 单人查询码通知（文案 A）：没有码先生成 → 弹窗显示并自动复制
async function openStudentCodeNotice(student, onCodeIssued) {
  const body = studentTextModal('stNoticeModal', `✉ 查询码通知 · ${stTextEsc(student && student.name)}`, '<div style="font-size:12px;color:var(--text-3,#9a9590);padding:12px">正在准备…</div>');
  const had = !!(student && student.student_code);
  const r = await ensureStudentCode(student);
  if (!had && r.code && typeof onCodeIssued === 'function') onCodeIssued(student);
  const text = studentCodeNoticeText(student, r.code);
  body.innerHTML = studentTextBlocksHtml([{ name: student.name, sub: (!had && r.code) ? '已自动生成查询码' : '', text, error: r.error }], 'stn');
  if (!r.error) studentTextCopy('stn', 0);
}

// 批量逐人文字：对每个学生（没有码的先生成）生成一段；kind='notice' 用文案 A，'reminder' 用文案 B
async function studentTextBatch(students, kind, bodyEl, prefix, onCodeIssued, opts_copyName) {
  const need = students.filter(s => !s.student_code).length;
  let done = 0, issued = false;
  const entries = [];
  for (const s of students) {
    let r = { code: s.student_code || '', error: '' };
    if (!s.student_code) {
      if (bodyEl) bodyEl.innerHTML = `<div style="font-size:12px;color:var(--text-3,#9a9590);padding:12px">正在为没有查询码的学生生成查询码… ${++done}/${need}</div>`;
      r = await ensureStudentCode(s);
      if (r.code) issued = true;
    }
    const text = kind === 'reminder' ? bookingReminderText(s, r.code) : studentCodeNoticeText(s, r.code);
    const majorLbl = (typeof MAJORS !== 'undefined' && MAJORS[s.major]) || s.major || '';
    entries.push({ id: s.id, name: s.name, sub: majorLbl, text, error: r.error, copyName: !!opts_copyName });
  }
  if (issued && typeof onCodeIssued === 'function') onCodeIssued();
  if (bodyEl) bodyEl.innerHTML = studentTextBlocksHtml(entries, prefix);
  return entries;
}

// ══════════════════════════════════
// 课程学生成员（courses.member_mode + course_members 表）
// 课程表、作业、管理端签到、老师端签到四处统一用这里判断，不要在别处另写一套。
//   major（按专业，默认）：同专业在读学生（分组展开成组内成员专业）排除纯 VIP，
//                        再加上 include、去掉 exclude；同专业新生自动成为成员
//   class（按班级）     ：所属班级（students.class_ids）和课程班级（courses.class_ids）有交集的在读学生，
//                        再加上 include、去掉 exclude；学生被编入班级后自动成为成员
//   list（指定名单）    ：只有 include 的人
// 纯 VIP = is_vip_course === 'VIP'（「大课+VIP」不算纯 VIP）
// ══════════════════════════════════
function isPureVipStudent(s) { return !!s && s.is_vip_course === 'VIP'; }
function courseMemberMode(course) {
  const m = course && course.member_mode;
  return m === 'list' ? 'list' : m === 'class' ? 'class' : 'major';
}
function _arrOf(v) { if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = v.replace(/^\{|\}$/g, '').split(',').filter(Boolean); } } return Array.isArray(v) ? v.map(String) : []; }
function courseClassIds(course) { return _arrOf(course && course.class_ids); }
function studentClassIds(student) { return _arrOf(student && student.class_ids); }
// 课程涉及的真实专业（含分组展开，分组代码本身也保留）
function courseMajorSet(course) {
  const raw = course && course.major;
  const ms = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  const set = new Set();
  ms.forEach(m => {
    set.add(m);
    if (isMajorGroup(m)) MAJOR_GROUPS[m].forEach(x => set.add(x));
  });
  return set;
}
// 按专业模式下的「默认成员」：同专业、不是纯 VIP（是否在读由调用方传入的学生列表决定）
function courseDefaultMember(student, course) {
  if (!student) return false;
  if (courseMemberMode(course) === 'class') {
    const cls = new Set(courseClassIds(course));
    return studentClassIds(student).some(id => cls.has(id));
  }
  return courseMajorSet(course).has(student.major) && !isPureVipStudent(student);
}
// 这门课的成员学生 id 集合。students：在读学生列表；members：这门课在 course_members 里的行
function courseMemberIds(course, students, members) {
  const rows = (members || []).filter(r => !course || r.course_id == null || String(r.course_id) === String(course.id));
  const inc = rows.filter(r => r.kind === 'include').map(r => String(r.student_id));
  if (courseMemberMode(course) === 'list') return new Set(inc);
  const exc = new Set(rows.filter(r => r.kind === 'exclude').map(r => String(r.student_id)));
  const ids = new Set((students || []).filter(s => courseDefaultMember(s, course)).map(s => String(s.id)));
  inc.forEach(id => ids.add(id));
  exc.forEach(id => ids.delete(id));
  return ids;
}
// 学生端：「我」是不是这门课的成员。myMembers：这个学生自己在 course_members 里的行（可含多门课）
function studentInCourse(student, course, myMembers) {
  if (!student || !course) return false;
  const row = (myMembers || []).find(r => String(r.course_id) === String(course.id) && String(r.student_id) === String(student.id));
  if (courseMemberMode(course) === 'list') return !!row && row.kind === 'include';
  if (row && row.kind === 'exclude') return false;
  if (row && row.kind === 'include') return true;
  return courseDefaultMember(student, course);
}

// ── 作业：统一的时间概念（学生端 / 老师端 / 管理端共用）──
// 日本时间的今天 'YYYY-MM-DD'
function jstToday() { return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Tokyo' }).slice(0, 10); }
// VIP 补录的月末 / 跨月提示（老师补录弹窗和管理端审核共用；只提示，不挡提交）。classDate = 上课日期 'YYYY-MM-DD'，可为空
function bfMonthNoticeHtml(classDate) {
  const today = jstToday(), y = +today.slice(0, 4), m = +today.slice(5, 7), d = +today.slice(8, 10);
  const lastDay = new Date(y, m, 0).getDate(), out = [];
  const box = (bg, bd, c, t) => `<div style="font-size:11px;line-height:1.6;background:${bg};border:1px solid ${bd};color:${c};border-radius:3px;padding:6px 10px;margin-top:6px">${t}</div>`;
  if (classDate && String(classDate).slice(0, 7) < today.slice(0, 7)) out.push(box('var(--danger-bg,#fceaea)', '#e8b4b4', 'var(--danger,#b03030)', '这是上个月的课，确认会在本月完成，将按本月（次月）工资计算。'));
  if (d > lastDay - 7) out.push(box('var(--warn-bg,#fdf2dc)', '#e8d29a', 'var(--warn,#b87820)', '月底提交的补录，需要教务审批和学生确认，可能拖到下个月才完成。确认如果在下个月完成，这节课按次月工资计算。'));
  return out.join('');
}
// 本周 = 日本时间的周一到周日：weekRange(date?) → {start, end, label:'9/22（一）– 9/28（日）'}
// ── 作业发布日：单回 hw_release_date 优先；否则 = 上课日期 − 课程 hw_release_days 天（空/0 = 上课当天，且视为「没设定」）──
function hwHasReleaseRule(session, course) {
  return !!(session && session.hw_release_date) || (parseInt(course && course.hw_release_days) || 0) > 0;
}
function hwReleaseDate(session, course) {
  if (session && session.hw_release_date) return String(session.hw_release_date).slice(0, 10);
  const sd = String((session && session.session_date) || '').slice(0, 10);
  const n = parseInt(course && course.hw_release_days) || 0;
  if (!sd || !n) return sd;
  const [y, m, d] = sd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}
// 已发布？没设定发布规则的作业一律算已发布（保持原来的行为）
function hwIsReleased(session, course) {
  return !hwHasReleaseRule(session, course) || hwReleaseDate(session, course) <= jstToday();
}

function weekRange(date) {
  let ds;
  if (!date) ds = jstToday();
  else if (typeof date === 'string') ds = date.slice(0, 10);
  else ds = date.toLocaleString('sv-SE', { timeZone: 'Asia/Tokyo' }).slice(0, 10);
  const [y, m, d] = ds.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  const dow = (base.getUTCDay() + 6) % 7;   // 0=周一
  const add = n => { const t = new Date(base); t.setUTCDate(t.getUTCDate() + n); return t; };
  const s = add(-dow), e = add(6 - dow);
  const iso = t => t.toISOString().slice(0, 10);
  const lab = (t, w) => `${t.getUTCMonth() + 1}/${t.getUTCDate()}（${w}）`;
  return { start: iso(s), end: iso(e), label: `${lab(s, '一')} – ${lab(e, '日')}` };
}
// 某日期是否在「当期」（currentPeriodKey + 同一年）；下一期及以后都算 false
function inCurrentPeriod(ds) {
  if (!ds) return false;
  const today = jstToday();
  return periodFromDate(ds) === periodFromDate(today) && String(ds).slice(0, 4) === today.slice(0, 4);
}

// ── 作业：多位老师的批改（homework_submissions.feedbacks / art_works.feedbacks）──
// 每条 {id, by, at, knowledge, attitude, suggestions, score, file_url, file_name, text?}
// feedbacks 为空时，把旧的单条批改字段（feedback_* / teacher_feedback / graded_by …）当作一条
function hwFeedbacks(sub) {
  if (!sub) return [];
  let fb = sub.feedbacks;
  if (typeof fb === 'string') { try { fb = JSON.parse(fb); } catch (e) { fb = []; } }
  if (Array.isArray(fb) && fb.length) return fb.slice().sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  if (!(sub.teacher_feedback || sub.feedback_knowledge || sub.feedback_attitude || sub.feedback_suggestions)) return [];
  return [{
    id: 'legacy', by: sub.graded_by || '', at: sub.graded_at || '',
    knowledge: sub.feedback_knowledge || '', attitude: sub.feedback_attitude || '', suggestions: sub.feedback_suggestions || '',
    text: (!sub.feedback_knowledge && !sub.feedback_attitude && !sub.feedback_suggestions) ? (sub.teacher_feedback || '') : '',
    score: sub.score || '', file_url: sub.teacher_file_url || '', file_name: '',
  }];
}
function hwGradedBy(sub) { return [...new Set(hwFeedbacks(sub).map(f => f.by).filter(Boolean))]; }
// 批改卡片（按时间顺序叠加，每位老师一张）
function hwFeedbackCardsHtml(sub, opts) {
  const list = Array.isArray(sub) ? sub : hwFeedbacks(sub);
  if (!list.length) return '';
  const e = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const t = ts => { if (!ts) return ''; try { return new Date(ts).toLocaleString('sv-SE', { timeZone: 'Asia/Tokyo' }).slice(0, 16); } catch (x) { return String(ts).slice(0, 16); } };
  const row = (k, v) => v ? `<div style="font-size:11px;color:#5a5650;line-height:1.9;white-space:pre-wrap"><span style="color:#9a9590">${k}：</span>${e(v)}</div>` : '';
  return list.map(f => `<div style="background:#eef6f0;border:1px solid #b8d8bc;border-radius:4px;padding:8px 11px;margin-bottom:6px">
    <div style="font-size:10px;color:#2a7a4a;font-weight:600;margin-bottom:3px">✓ ${e(f.by ? (opts && opts.pub ? stuName(f.by, opts.pub) : f.by) : '老师')}${f.at ? ` · ${e(t(f.at))}` : ''}${f.score ? ` · <span style="background:#fff;border-radius:2px;padding:0 6px">${e(f.score)}</span>` : ''}${opts && opts.mine && f.by === opts.mine ? ' <span style="color:#9a9590;font-weight:400">（我的）</span>' : ''}</div>
    ${row('知识掌握', f.knowledge)}${row('学习态度', f.attitude)}${row('改进建议', f.suggestions)}
    ${f.text ? `<div style="font-size:11px;color:#5a5650;line-height:1.9;white-space:pre-wrap">${e(f.text)}</div>` : ''}
    ${f.file_url ? `<a href="${e(f.file_url)}" target="_blank" style="font-size:10px;color:#b8953a;display:inline-block;margin-top:4px">📎 下载批改文件${f.file_name ? '（' + e(f.file_name) + '）' : ''}</a>` : ''}
  </div>`).join('');
}

// ══════════ 讲师介绍（teacher_profiles）共用判断 ══════════
// 一位老师每个负责专业一行介绍，subject 存专业中文名；name 与 teachers.name 对应
const PROFILE_REQUIRED = [['school', '毕业或所属研究科'], ['keywords', '专攻方向'], ['feature', '授课特色'], ['courses', '担当课程']];   // 特色亮点(highlights)不必填
function profileComplete(p) { return !!p && PROFILE_REQUIRED.every(([k]) => String(p[k] || '').trim()); }
function profileMissing(p) { return PROFILE_REQUIRED.filter(([k]) => !p || !String(p[k] || '').trim()).map(([, l]) => l); }
// 执行角色含「专业课老师」的老师需要填写讲师介绍（兼容：标签含「专业课」）
function isSenmonTeacher(t) { return !!t && ((t.roles || []).includes('senmon') || (t.tags || []).some(g => String(g).includes('专业课'))); }
// 专业中文名 → 专业 key（对不上返回 ''）
function subjectToMajorKey(subject) {
  const s = String(subject || '').trim(); if (!s) return '';
  return Object.keys(MAJORS).find(k => !isMajorGroup(k) && MAJORS[k] === s) || '';
}
// 介绍行所属领域：用 domain，为空时按 subject 对应专业所属领域补（只用于显示，不写库）
function profileDomain(p) { return (p && p.domain) || MAJOR_DOMAIN[subjectToMajorKey(p && p.subject)] || ''; }
// 老师需要填介绍的专业 key 列表（teachers.majors；社会人文组展开成成员专业，去重）
// 全部负责专业（社会人文组展开成成员专业），不排除「不需要」的
function teacherProfileMajorsAll(t) {
  const out = [];
  ((t && t.majors) || []).forEach(m => { expandGroupKey(m).forEach(k => { if (k && !out.includes(k)) out.push(k); }); });
  return out;
}
// 管理员 / 负责人在任务明细里设为「不需要」的专业（teachers.permissions.profile_skip_majors）：不要求这位老师填这些专业的讲师介绍
function teacherProfileSkipped(t) {
  const a = t && t.permissions && t.permissions.profile_skip_majors;
  return Array.isArray(a) ? a : [];
}
// 要求填写讲师介绍的专业（提醒、待处理、「讲师介绍完善」任务、老师列表都用这个；只影响要不要求填，不影响看学生的权限）
function teacherProfileMajors(t) {
  const skip = teacherProfileSkipped(t);
  return teacherProfileMajorsAll(t).filter(k => !skip.includes(k));
}
// 有负责专业，但全部被设为「不需要」：提醒和任务都不出现（和「还没有设置负责专业」区分开）
function teacherProfileAllSkipped(t) {
  return teacherProfileMajorsAll(t).length > 0 && teacherProfileMajors(t).length === 0;
}
// 逐个专业的完成情况：[{key,label,row,missing:[字段名],done}]；rows = 这位老师的全部介绍行
function teacherProfileStatus(t, rows) {
  return teacherProfileMajors(t).map(key => {
    const label = MAJORS[key] || key;
    const row = (rows || []).find(r => String(r.subject || '').trim() === label) || null;
    return { key, label, row, missing: row ? profileMissing(row) : PROFILE_REQUIRED.map(([, l]) => l), done: profileComplete(row) };
  });
}

// 课程出席属性（courses.attendance_mode）：required 必出席（默认）/ open 组内开放（同专业组的非成员算选修）/ none 不记出席（占教室、展示用）
const ATT_MODES = { required: '必出席', open: '组内开放', none: '不记出席' };
function courseAttMode(c) { const m = c && c.attendance_mode; return m === 'open' || m === 'none' ? m : 'required'; }
// 这门课的专业所属的专业组 key 集合（课程专业直接写组 key 的也算）
function courseAttGroups(c) {
  const out = new Set();
  const mj = c && c.major;
  (Array.isArray(mj) ? mj : (mj ? [mj] : [])).forEach(m => { const g = isMajorGroup(m) ? m : groupOf(m); if (g) out.add(g); });
  return out;
}
// 课程本专业：课程 major 里的真实专业（不含分组 key）。只写了分组（如社会人文大课）时为空 = 共通课，没有本专业之分
function courseOwnMajors(c) {
  const mj = c && c.major;
  return (Array.isArray(mj) ? mj : (mj ? [mj] : [])).filter(m => m && !isMajorGroup(m));
}
// 这个学生对这门课的出席身份：'required' 必修 / 'elective' 选修 / null 不统计
// myMembers：这个学生在 course_members 里的行（同 studentInCourse）
// 必出席：成员 = 必修。组内开放：专业是课程本专业的成员 = 必修；成员但专业不是本专业、或同专业组的非成员 = 选修
// （只写了分组、没有具体专业的课：成员全部必修）。不记出席：不统计
function studentAttRole(student, course, myMembers) {
  if (!student || !course || courseAttMode(course) === 'none') return null;
  const member = studentInCourse(student, course, myMembers);
  if (courseAttMode(course) !== 'open') return member ? 'required' : null;
  const own = courseOwnMajors(course);
  if (!own.length) return member ? 'required' : null;
  const row = (myMembers || []).find(r => String(r.course_id) === String(course.id) && String(r.student_id) === String(student.id));
  if (row && row.kind === 'exclude') return null;   // 被明确移除的学生不算
  if (own.includes(student.major)) return member ? 'required' : null;
  if (member) return 'elective';
  if (isPureVipStudent(student)) return null;
  const g = isMajorGroup(student.major) ? student.major : groupOf(student.major);
  return g && courseAttGroups(course).has(g) ? 'elective' : null;
}
// 管理端 / 老师端：这门课的必修学生 id 集合（成员里去掉组内开放课的选修者）
function courseRequiredIds(course, students, members) {
  const ids = courseMemberIds(course, students, members);
  if (courseAttMode(course) !== 'open') return ids;
  const byStu = {};
  (members || []).filter(r => String(r.course_id) === String(course.id)).forEach(r => { (byStu[String(r.student_id)] = byStu[String(r.student_id)] || []).push(r); });
  const out = new Set();
  (students || []).forEach(st => { if (ids.has(String(st.id)) && studentAttRole(st, course, byStu[String(st.id)] || []) !== 'elective') out.add(String(st.id)); });
  return out;
}
// 管理端：这门课的选修学生 id 集合（组内开放的课，同专业组、不是成员的在读学生）
function courseElectiveIds(course, students, members) {
  const out = new Set();
  if (courseAttMode(course) !== 'open') return out;
  const mine = (members || []).filter(r => String(r.course_id) === String(course.id));
  const byStu = {};
  mine.forEach(r => { (byStu[String(r.student_id)] = byStu[String(r.student_id)] || []).push(r); });
  (students || []).forEach(st => { if (studentAttRole(st, course, byStu[String(st.id)] || []) === 'elective') out.add(String(st.id)); });
  return out;
}

// ── 手动输入的时间框（VIP 补录 / 新建 VIP 课 / 确认 VIP 预约 / 学生自主填写 / 修改弹窗共用）──
// parseTimeInput：认得 14:00 / 14：00 / 1400 / 14 / 14.30 / 9:5，整理成 HH:MM；空返回 ''；认不出返回 null
function parseTimeInput(str) {
  const s = String(str == null ? '' : str).normalize('NFKC').replace(/[\s　]/g, '');
  if (!s) return '';
  let h, m, r;
  if ((r = s.match(/^(\d{1,2})[:.](\d{1,2})$/))) { h = +r[1]; m = +r[2]; }
  else if ((r = s.match(/^(\d{1,2})$/))) { h = +r[1]; m = 0; }
  else if ((r = s.match(/^(\d{1,2})(\d{2})$/))) { h = +r[1]; m = +r[2]; }
  else return null;
  if (h > 23 || m > 59) return null;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}
// opts: { style: 追加样式, onch: 整理完后执行的代码（this = 输入框）, role: 'start'|'end', mate: 另一个框的 id, btn: 出错时要禁用的提交按钮 id }
function timeInputHtml(id, value, placeholder, opts) {
  opts = opts || {};
  if (typeof document !== 'undefined' && document.body && !document.getElementById('time_half_list')) {
    let o = ''; for (let m = 7 * 60; m <= 23 * 60 + 30; m += 30) o += `<option value="${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}">`;
    const dl = document.createElement('datalist'); dl.id = 'time_half_list'; dl.innerHTML = o; document.body.appendChild(dl);
  }
  const a = (k, v) => v ? ` data-${k}="${String(v).replace(/"/g, '&quot;')}"` : '';
  return `<div style="min-width:0"><input type="text" id="${id}" value="${String(value || '').replace(/"/g, '&quot;')}" placeholder="${placeholder || ''}" inputmode="numeric" autocomplete="off" list="time_half_list" maxlength="8" style="width:100%;min-width:0;box-sizing:border-box;text-align:center;${opts.style || ''}"${a('onch', opts.onch)}${a('role', opts.role)}${a('mate', opts.mate)}${a('btn', opts.btn)} onfocus="this.select()" oninput="timeInputLive(this)" onchange="timeInputCommit(this)"><div id="${id}_err" style="font-size:10px;color:var(--danger,#c0392b);line-height:1.4;margin-top:2px"></div>${opts.role === 'end' ? `<div style="display:flex;align-items:center;gap:4px;margin-top:3px;font-size:10px;color:var(--text-3,#888)">时长<input type="text" id="${id}_dur" inputmode="decimal" autocomplete="off" maxlength="5" placeholder="1.5" title="填课时长度（小时），如 1、1.5、2，结束时间自动算" style="width:44px;min-width:0;box-sizing:border-box;text-align:center;font-size:11px;padding:3px 4px" onfocus="this.select()" onchange="timeDurCommit('${id}')">小时</div>` : ''}</div>`;
}
function readTimeInput(id) { const el = document.getElementById(id); return el ? (parseTimeInput(el.value) || '') : ''; }
function setTimeInput(id, v) { const el = document.getElementById(id); if (el) { el.value = v || ''; el.dataset.fmt = ''; timeInputPaint(el); timeInputPair(el); } }
function timeInputPaint(el, pairMsg) {
  const err = document.getElementById(el.id + '_err'), fmt = el.dataset.fmt === '1';
  el.style.borderColor = (fmt || pairMsg) ? 'var(--danger,#c0392b)' : '';
  if (err) err.textContent = fmt ? '请输入如 14:00' : (pairMsg || '');
}
// 开始 / 结束一对的检查：结束不晚于开始 → 两个框变红、提交按钮不能点
function timePairCheck(startId, endId, btnId) {
  const s = document.getElementById(startId), e = document.getElementById(endId);
  if (!s || !e) return true;
  if (!s.dataset.mate) { s.dataset.role = 'start'; s.dataset.mate = endId; if (btnId) s.dataset.btn = btnId; }
  if (!e.dataset.mate) { e.dataset.role = 'end'; e.dataset.mate = startId; if (btnId) e.dataset.btn = btnId; }
  const a = parseTimeInput(s.value), b = parseTimeInput(e.value);
  const order = !!a && !!b && b <= a, fmt = s.dataset.fmt === '1' || e.dataset.fmt === '1';
  s.dataset.pairbad = e.dataset.pairbad = order ? '1' : '';
  timeInputPaint(s, order ? ' ' : ''); timeInputPaint(e, order ? '下课时间要晚于上课时间' : '');
  const btn = document.getElementById(btnId || s.dataset.btn || e.dataset.btn || '');
  if (btn) btn.disabled = order || fmt;
  timeDurSync(e);
  return !(order || fmt);
}
function timeInputPair(el) {
  const mate = el.dataset.mate; if (!mate) return;
  const s = el.dataset.role === 'start' ? el.id : mate, e = el.dataset.role === 'start' ? mate : el.id;
  timePairCheck(s, e);
}
function timeInputLive(el) {
  if (el.dataset.mate) timeInputPair(el);
  else if (el.dataset.fmt === '1') { el.dataset.fmt = ''; timeInputPaint(el); }
}
// 离开输入框：整理成 HH:MM；认不出来就变红；开始填完而结束是空的 → 自动带入「开始 + 2 小时」
function timeInputCommit(el, noFill) {
  const v = parseTimeInput(el.value);
  if (v === null) el.dataset.fmt = '1'; else { el.dataset.fmt = ''; el.value = v; }
  timeInputPaint(el);
  if (el.dataset.role === 'start' && v && !noFill) {
    const e = document.getElementById(el.dataset.mate);
    if (e && !e.value.trim()) {
      const m = Math.min((+v.slice(0, 2)) * 60 + (+v.slice(3)) + 120, 23 * 60 + 59);
      e.value = String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
      e.dataset.fmt = ''; timeInputPaint(e);
      timeInputPair(el);
      if (e.dataset.onch) { try { new Function(e.dataset.onch).call(e); } catch (_) {} }
      setTimeout(() => { if (document.activeElement === e) e.select(); }, 0);
    }
  }
  timeInputPair(el);
  if (el.dataset.onch) { try { new Function(el.dataset.onch).call(el); } catch (_) {} }
}

// 时长（小时）：结束时间不用填，写 1 / 1.5 / 2 就按「开始 + 时长」自动算；改结束时间时这里同步显示
function timeDurSync(e) {
  const d = document.getElementById(e.id + '_dur'); if (!d || document.activeElement === d) return;
  const sEl = document.getElementById(e.dataset.mate), a = sEl && parseTimeInput(sEl.value), b = parseTimeInput(e.value);
  const x = (a && b && b > a) ? ((+b.slice(0, 2)) * 60 + (+b.slice(3)) - (+a.slice(0, 2)) * 60 - (+a.slice(3))) / 60 : '';
  d.value = x === '' ? '' : String(Math.round(x * 100) / 100);
}
function timeDurCommit(endId) {
  const e = document.getElementById(endId), d = document.getElementById(endId + '_dur'); if (!e || !d) return;
  const sEl = document.getElementById(e.dataset.mate), a = sEl && parseTimeInput(sEl.value), err = document.getElementById(endId + '_err');
  const h = parseFloat(String(d.value).normalize('NFKC').replace(/。/g, '.').replace(/[^0-9.]/g, ''));
  if (!d.value.trim()) return;
  if (!a) { if (err) err.textContent = '请先填上课时间'; d.value = ''; return; }
  if (!(h > 0)) { if (err) err.textContent = '时长请填如 1、1.5、2'; d.value = ''; return; }
  const m = (+a.slice(0, 2)) * 60 + (+a.slice(3)) + Math.round(h * 60);
  if (m > 23 * 60 + 59) { if (err) err.textContent = '超出当天，请直接填结束时间'; return; }
  e.value = String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  e.dataset.fmt = '';
  d.value = String(Math.round(h * 100) / 100);
  timeInputPaint(e); timeInputPair(e);
  if (e.dataset.onch) { try { new Function(e.dataset.onch).call(e); } catch (_) {} }
}

// 学校名 / 研究科名 归一（SCHOOL_CHAR_MAP / schoolNameNorm / schoolKey / deptKey / schoolCanonical）已搬到 shared/school-name.js，各页面要在本文件之前加载它

// 「同一条合格实绩」判定（录入防重 / 疑似重复共用）：同一个学生（student_id 相同，没有就是归一后的姓名相同；缩写名不算）
//   + schoolKey 相同 + deptKey 相同（其中一边研究科为空也算）
function resultPersonSame(a, b) {
  if (a.student_id && b.student_id) return String(a.student_id) === String(b.student_id);
  const na = resultPersonName(a.student), nb = resultPersonName(b.student);
  return !!na && na === nb;
}
function resultPersonName(n) {
  n = String(n == null ? '' : n).normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  if (!n || /^[a-z.]{1,2}$/.test(n) || /^[a-z]{1,2}(同学|同學|さん|サン|君|氏|桑)$/.test(n) || /^(某|匿名|不明|未知)/.test(n)) return '';
  return n;
}
function resultSame(a, b) {
  if (!resultPersonSame(a, b)) return false;
  const sa = schoolKey(a.univ), sb2 = schoolKey(b.univ);
  if (!sa || sa !== sb2) return false;
  const da = deptKey(a.dept), db = deptKey(b.dept);
  return !da || !db || da === db;
}

// ── 学生文书可见范围（计划书 / 志望理由书 / 面试稿 / 联系教授・问询邮件）──
// 真正的拦截在数据库（seed/student_docs_scope.sql 的 can_view_student_docs）；这里只负责问「这批学生我能不能看内容」
// 和「看不了的拿状态」，页面据此决定显示正文还是只显示状态行。没跑 SQL 之前（函数不存在）一律当作能看，页面行为不变。
const DOC_SCOPE = { ready: false, view: new Set(), status: {}, asked: new Set() };
const DOC_SCOPE_HINT = '文书内容只有指导老师可以查看';
async function docScopeLoad(sids) {
  const need = [...new Set((sids || []).filter(Boolean))].filter(id => !DOC_SCOPE.asked.has(id));
  if (!need.length) return;
  for (let i = 0; i < need.length; i += 300) {
    const part = need.slice(i, i + 300);
    try {
      const [vis, st] = await Promise.all([
        sb('/rest/v1/rpc/student_docs_viewable', 'POST', { sids: part }),
        sb('/rest/v1/rpc/student_doc_status', 'POST', { sids: part }),
      ]);
      DOC_SCOPE.ready = true;
      (vis || []).forEach(x => DOC_SCOPE.view.add(typeof x === 'string' ? x : Object.values(x)[0]));
      (st || []).forEach(r => { DOC_SCOPE.status[r.student_id] = r; });
      part.forEach(id => DOC_SCOPE.asked.add(id));
    } catch (e) { DOC_SCOPE.ready = false; return; }   // 函数还没建：当作都能看
  }
}
// 能看文书内容吗（没加载过 / 函数不存在 = 能看）
function docCanView(sid) { return !DOC_SCOPE.ready || !DOC_SCOPE.asked.has(sid) || DOC_SCOPE.view.has(sid); }
function docStatusOf(sid) { return DOC_SCOPE.status[sid] || null; }
// 状态文字：「计划书：已提交第 2 版 · 已批复」「志望理由书：2 校已提交」
function docStatusText(sid, opts) {
  const st = docStatusOf(sid); if (!st) return '';
  const o = opts || {};
  const out = [];
  if (o.plan !== false) out.push('计划书：' + (st.plan_version_no ? `已提交第 ${st.plan_version_no} 版 · ${st.plan_reviewed ? '已批复' : '未批复'}` : '未提交'));
  const names = (typeof RIYU_DOC_NAME === 'object' && RIYU_DOC_NAME) || {};
  Object.entries(st.riyu || {}).forEach(([k, v]) => {
    if (!v || !v.submitted) return;
    out.push(`${names[k] || k}：已提交 ${v.submitted} 份${v.reviewed ? `，已批复 ${v.reviewed} 份` : ''}`);
  });
  return out.join('；');
}
function docStatusHtml(sid) {
  const t = docStatusText(sid);
  return `<div style="font-size:11px;color:var(--text-2)">${(typeof esc === 'function' ? esc : x => x)(t || '暂无文书提交')} <span style="color:var(--text-3);font-size:10px;margin-left:6px">${DOC_SCOPE_HINT}</span></div>`;
}

// 公共：复制文字并弹轻提示（约 1.5 秒消失，不挡列表）。其他列表可复用：copyTextToast('陈佳源')
// 返回 Promise<boolean>；先用 navigator.clipboard，失败回退 textarea + execCommand('copy')
function copyTextToast(text, label) {
  text = String(text == null ? '' : text);
  const showT = (msg, bad) => {
    let el = document.getElementById('copyToastLight');
    if (!el) {
      el = document.createElement('div'); el.id = 'copyToastLight';
      el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:99999;padding:6px 16px;border-radius:16px;font-size:12px;color:#fff;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.2);transition:opacity .2s';
      document.body.appendChild(el);
    }
    el.style.background = bad ? '#b03a2e' : '#1a1814'; el.textContent = msg; el.style.opacity = '1';
    clearTimeout(el._t); el._t = setTimeout(() => { el.style.opacity = '0'; }, 1500);
  };
  const fallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok;
    } catch (e) { return false; }
  };
  const done = ok => { showT(ok ? '已复制：' + (label || text) : '复制失败，请手动选中', !ok); return ok; };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(() => done(true), () => done(fallback()));
  }
  return Promise.resolve(done(fallback()));
}

// ── 日期输入校验：年份只允许 2000–2099（浏览器的 date 控件可以敲出 6 位年份，如 20206-11-29）──
const DATE_YEAR_MIN = 2000, DATE_YEAR_MAX = 2099;
// 「2026-11-29」「2026-11-29T13:00」「2026年11月29日 13:00」都认；空串算合法（由调用处决定能不能为空）
function dateYearOk(s) {
  s = String(s == null ? '' : s).trim();
  if (!s) return true;
  const m = s.match(/^(\d+)[-年]/);
  if (!m) return false;
  const y = +m[1];
  return m[1].length === 4 && y >= DATE_YEAR_MIN && y <= DATE_YEAR_MAX && !isNaN(new Date(s.replace(/年|月/g, '-').replace(/日.*/, '').replace(/-$/, '')));
}
// 给页面上所有 date / datetime-local 输入补上 min / max（含之后动态生成的）
function applyDateLimits(root) {
  (root || document).querySelectorAll('input[type="date"],input[type="datetime-local"]').forEach(el => {
    const dt = el.type === 'datetime-local';
    if (!el.min) el.min = DATE_YEAR_MIN + (dt ? '-01-01T00:00' : '-01-01');
    if (!el.max) el.max = DATE_YEAR_MAX + (dt ? '-12-31T23:59' : '-12-31');
  });
}
if (typeof document !== 'undefined') {
  const _adlGo = () => { applyDateLimits(); let t = 0; new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => applyDateLimits(), 100); }).observe(document.body, { childList: true, subtree: true }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _adlGo); else _adlGo();
}
