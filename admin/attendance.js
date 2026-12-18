// attendance.js - 出席・作业管理
// Depends on: shared/supabase.js, shared/constants.js

const ATT_STATUS = [
  {value:'offline', label:'线下出席', color:'var(--ok)', icon:'●'},
  {value:'online',  label:'线上出席', color:'#2a6aad', icon:'◉'},
  {value:'replay',  label:'录播回看', color:'var(--warn)', icon:'▶'},
  {value:'leave',   label:'请假',     color:'var(--text-3)', icon:'△'},
];
function attStatusLabel(v){
  if(!v) return '缺席';
  return ATT_STATUS.find(x=>x.value===v)?.label||'缺席';
}
function attStatusColor(v){
  if(!v) return 'var(--danger)';
  return ATT_STATUS.find(x=>x.value===v)?.color||'var(--danger)';
}
function attPresent(v){return v==='offline'||v==='online'||v==='replay'||v==='offline_late'||v==='online_late';
}
function attIsLate(v){return v==='offline_late'||v==='online_late';}

// 课程成员（规则见 shared/constants.js 的 courseMemberIds）：纯 VIP 默认不算，指定名单课只算名单里的人
function attActiveStudents(){ return (cachedStudents||[]).filter(s=>(s.status==='active'||!s.status)&&sourceAllowed(s,mgrSources())); }   // 管理模式老师的来源限制
function attMembers(courseId, majors){
  const c=cachedCourses.find(x=>x.id===courseId)||{};
  const mj=(majors&&majors.length)?majors:(c.major||[]);
  const course=Object.assign({id:courseId},c,{major:mj});
  const act=attActiveStudents();
  const ids=courseRequiredIds(course, act, (typeof cachedCourseMembers!=='undefined'?cachedCourseMembers:[]));
  return act.filter(s=>ids.has(String(s.id)));
}
// 组内开放的课：专业不是课程本专业的学生（成员或同专业组）= 选修（只记来了的人）
function attElectives(courseId, majors){
  const c=cachedCourses.find(x=>x.id===courseId)||{};
  const mj=(majors&&majors.length)?majors:(c.major||[]);
  const course=Object.assign({id:courseId},c,{major:mj});
  const act=attActiveStudents();
  const ids=courseElectiveIds(course, act, (typeof cachedCourseMembers!=='undefined'?cachedCourseMembers:[]));
  return act.filter(s=>ids.has(String(s.id)));
}
// 已有出席记录但已不是成员的学生（不删记录，标「非成员」照常显示）；excludeIds：选修学生另外显示，不算非成员
function attNonMembersWithRecords(records, members, excludeIds){
  const memberIds=new Set(members.map(s=>String(s.id)));
  (excludeIds||[]).forEach(id=>memberIds.add(String(id)));
  const out=[];
  records.forEach(r=>{
    const stu=cachedStudents.find(x=>x.id===r.student_id)||cachedStudents.find(x=>x.name===r.student_name);
    if(stu&&!memberIds.has(String(stu.id))&&!out.some(x=>x.id===stu.id)) out.push(Object.assign({},stu,{_nonMember:true}));
  });
  return out;
}

let attPeriodFilter='';
let attTypeFilter='';
let attCampusFilter='';
const ATT_DMF={majorsOf:c=>(c.major||[]).filter(m=>MAJORS[m]),noSource:true};   // 出席页按课程筛选：领域 → 专业（共用 DMF）
let attAttFilter='';       // 出席属性筛选：'' 全部 / required / open / none
let attNoneOpen=false;     // 「不记出席的课」是否展开
let attElAllOpen={};     // 出席状况表：组内开放课「显示全部同组学生」展开的课程 id
let attElOpen=false;       // 记出席弹窗里「同组其他专业（选修）」是否展开
let sessionEdits={};

let attRange='week';   // week | month | all
let attView='list';    // list 课次列表 | status 出席状况
let attHwCount={};     // session_id → 新作业系统的提交人数
let attHwSubs={};      // session_id → Set(已交作业的学生姓名)

let attIcCount={};     // session_id → 随堂作业提交人数（inclass_submissions）
let attIcLoaded=false;
let attIcOpen={};      // session_id → 随堂名单是否展开
let attIcSubs={};      // session_id → 随堂提交（展开时才读完整内容）

function setAttRange(v){attRange=v;renderAttendancePage(document.getElementById('mainContent'))}
function setAttView(v){attView=v;renderAttendancePage(document.getElementById('mainContent'))}

// 载入新作业系统的提交统计（homework_submissions）
async function attLoadHwCounts(silent){
  try{
    const rows=await sb('/rest/v1/homework_submissions?select=session_id,student_name&limit=5000');
    attHwCount={}; attHwSubs={};
    (rows||[]).forEach(r=>{
      attHwCount[r.session_id]=(attHwCount[r.session_id]||0)+1;
      (attHwSubs[r.session_id]=attHwSubs[r.session_id]||new Set()).add(r.student_name);
    });
    if(silent) return;
    const el=document.getElementById('mainContent');
    if(el&&curPage==='attendance') renderAttendancePage(el);
  }catch(e){}
}

// 载入随堂作业提交人数（表还没建时静默忽略）
async function attLoadIcCounts(){
  attIcLoaded=true;
  try{
    const rows=await sbAll('/rest/v1/inclass_submissions?select=session_id');
    attIcCount={};
    (rows||[]).forEach(r=>{ attIcCount[r.session_id]=(attIcCount[r.session_id]||0)+1; });
    const el=document.getElementById('mainContent');
    if(el&&curPage==='attendance') renderAttendancePage(el);
  }catch(e){}
}
// 单回「随堂作业」开关：点一下打开，再点关闭，直接保存
async function toggleInclass(sessionId){
  const s=cachedSessions.find(x=>x.id===sessionId); if(!s) return;
  const v=!s.inclass_enabled;
  try{
    await sb(`/rest/v1/course_sessions?id=eq.${encodeURIComponent(sessionId)}`,'PATCH',{inclass_enabled:v});
    s.inclass_enabled=v;
    renderAttendancePage(document.getElementById('mainContent'));
  }catch(e){ alert('保存失败：'+e.message+(/inclass_enabled/.test(e.message)?'\n（需要先执行 seed/inclass_submissions.sql）':'')); }
}
// 点「随堂 n」展开名单：谁交了（缩略图、文字前几句），谁没交（只列必修学生）
async function toggleInclassPanel(sessionId){
  const row=document.getElementById(`admin_ic_panel_${sessionId}`); if(!row) return;
  const open=row.style.display==='none';
  row.style.display=open?'table-row':'none';
  if(!open) return;
  const wrap=document.getElementById(`admin_ic_content_${sessionId}`);
  wrap.innerHTML='<div style="font-size:11px;color:var(--text-3)">加载中…</div>';
  const s=cachedSessions.find(x=>x.id===sessionId)||{};
  let subs=[];
  try{ subs=await sb(`/rest/v1/inclass_submissions?session_id=eq.${encodeURIComponent(sessionId)}&select=*&order=submitted_at.asc`,'GET',null,{cache:'no-store'})||[]; }
  catch(e){ wrap.innerHTML=`<div style="font-size:11px;color:var(--danger)">加载失败：${admEsc(e.message)}</div>`; return; }
  attIcSubs[sessionId]=subs;
  attIcCount[sessionId]=subs.length;
  const done=new Set(subs.map(x=>String(x.student_id)));
  const missing=attMembers(s.course_id,s.major).filter(m=>sessionCountsFor(m,s.session_date)&&!done.has(String(m.id)));
  const thumb=im=>`<img src="${admEsc(im.thumb||im.url)}" style="width:44px;height:44px;object-fit:cover;border-radius:3px;border:1px solid var(--border-light)" loading="lazy">`;
  wrap.innerHTML=`<div style="font-size:11px;font-weight:600;margin-bottom:6px">随堂作业提交（${subs.length}）</div>
  ${subs.length?`<div style="display:flex;flex-direction:column;gap:4px">${subs.map(x=>{
    const imgs=Array.isArray(x.images)?x.images:[];
    const fb=hwFeedbacks(x).length;
    return `<div style="display:flex;align-items:center;gap:8px;padding:5px 10px;border:1px solid var(--border-light);border-radius:3px;background:var(--surface)">
      <span style="font-size:11px;font-weight:600;min-width:60px">${admEsc(x.student_name)}</span>
      <span style="display:flex;gap:3px">${imgs.slice(0,4).map(thumb).join('')}${imgs.length>4?`<span style="font-size:10px;color:var(--text-3);align-self:center">+${imgs.length-4}</span>`:''}</span>
      <span style="font-size:11px;color:var(--text-2);flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${admEsc(String(x.text||'').slice(0,60))}</span>
      <span style="font-size:9px;color:var(--text-3)">${fmtJst(x.submitted_at)}</span>
      ${fb?'<span style="font-size:9px;color:var(--ok)">已批改</span>':'<span style="font-size:9px;color:var(--warn,#b8860b)">待批改</span>'}
      <button onclick="admIcReview('${sessionId}','${x.id}')" style="font-size:10px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:2px;padding:2px 9px;cursor:pointer;font-family:inherit">${fb?'查看・批改':'批改'}</button>
    </div>`;}).join('')}</div>`:'<div style="font-size:11px;color:var(--text-3)">还没有人提交</div>'}
  ${missing.length?`<div style="font-size:11px;color:var(--warn,#b8860b);margin-top:8px">未交 ${missing.length} 人：${missing.map(m=>admEsc(m.name)).join('、')}</div>`:(subs.length?'<div style="font-size:11px;color:var(--ok);margin-top:8px">必修学生全部已交</div>':'')}`;
}

// 出席状况：只看一个人（学生出席详情，组件在 shared/attendance-detail.js）
let attStuFilter='';   // 选中的学生 id，空 = 全部学生（班级矩阵）
function attOpenStudentDetail(id){ attKind='big'; attView='status'; attStuFilter=String(id); renderAttendancePage(document.getElementById('mainContent')); }
let attStuHi=0;        // 联想列表里高亮的那一条
function attStuName(){ const s=attStuFilter&&(cachedStudents||[]).find(x=>String(x.id)===attStuFilter); return s?s.name:''; }
function attSetStuFilter(v){ attStuFilter=v; renderAttendancePage(document.getElementById('mainContent')); }
// 联想：姓名子串匹配（学生数据里没有拼音 / 学生编号字段；查询码是登录密码，不拿来搜），最多 8 条
function attStuMatches(q){
  q=String(q||'').trim().toLowerCase(); if(!q) return [];
  return (cachedStudents||[]).filter(s=>(s.status==='active'||!s.status)&&scopeStudent(s)&&sourceAllowed(s,mgrSources())&&String(s.name||'').toLowerCase().includes(q))
    .sort((a,b)=>(a.name||'').localeCompare(b.name||'','zh')).slice(0,8);
}
function attStuSuggest(q){
  const box=document.getElementById('att_stu_list'); if(!box) return;
  if(!String(q||'').trim()){ box.style.display='none'; box.innerHTML=''; return; }
  const list=attStuMatches(q); attStuHi=0;
  box.style.display='block';
  box.innerHTML=list.length?list.map((s,i)=>`<div data-id="${s.id}" onmousedown="event.preventDefault();attSetStuFilter('${s.id}')" onmouseover="attStuHiSet(${i})" style="padding:6px 10px;font-size:12px;cursor:pointer;${i===0?'background:var(--bg)':''}">${admEsc(s.name)}${s.major?'（'+admEsc(MAJORS[s.major]||s.major)+'）':''}</div>`).join(''):'<div style="padding:6px 10px;font-size:12px;color:var(--text-3)">没有找到该学生</div>';
}
function attStuHiSet(i){ attStuHi=i; [...document.querySelectorAll('#att_stu_list [data-id]')].forEach((el,k)=>{ el.style.background=k===i?'var(--bg)':''; }); }
function attStuKey(e){
  const box=document.getElementById('att_stu_list'); if(!box) return;
  const items=[...box.querySelectorAll('[data-id]')];
  if(e.key==='Escape'){ box.style.display='none'; return; }
  if(!items.length) return;
  if(e.key==='ArrowDown'){ e.preventDefault(); box.style.display='block'; attStuHiSet((attStuHi+1)%items.length); }
  else if(e.key==='ArrowUp'){ e.preventDefault(); attStuHiSet((attStuHi-1+items.length)%items.length); }
  else if(e.key==='Enter'){ e.preventDefault(); const el=items[attStuHi]; if(el) attSetStuFilter(el.dataset.id); }
}
function attStuFilterBar(){
  return `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
    <span style="font-size:11px;color:var(--text-3)">只看一个人</span>
    <div style="position:relative;width:210px">
      <input type="text" id="att_stu_input" autocomplete="off" placeholder="输入姓名搜索" value="${admEsc(attStuName())}" ${attStuFilter?'readonly':''} oninput="attStuSuggest(this.value)" onkeydown="attStuKey(event)" onblur="setTimeout(()=>{const b=document.getElementById('att_stu_list');if(b)b.style.display='none'},150)" style="font-size:12px;padding:5px ${attStuFilter?'26px':'8px'} 5px 8px;border:1px solid var(--border);border-radius:4px;width:100%;box-sizing:border-box">
      ${attStuFilter?'<span onclick="attSetStuFilter(\'\')" title="清空，回到班级出席矩阵" style="position:absolute;right:7px;top:50%;transform:translateY(-50%);cursor:pointer;font-size:15px;line-height:1;color:var(--text-3)">×</span>':''}
      <div id="att_stu_list" style="display:none;position:absolute;left:0;right:0;top:100%;margin-top:2px;background:var(--surface);border:1px solid var(--border);border-radius:4px;box-shadow:0 4px 12px rgba(0,0,0,.12);z-index:20"></div>
    </div>
  </div>`;
}

let attKind='big';     // big 大课 | vip VIP 上课情况（shared/vip-lessons.js）
function setAttKind(k){attKind=k;renderAttendancePage(document.getElementById('mainContent'))}
function attKindChips(){
  return `<div style="display:flex;gap:5px">${[['big','大课'],['vip','VIP']].map(([k,l])=>`<div class="filter-chip${attKind===k?' active':''}" onclick="setAttKind('${k}')" style="padding:4px 14px">${l}</div>`).join('')}</div>`;
}
function renderAttendancePage(mc){
  if(attKind==='vip'){
    mc.innerHTML=`<div class="page-header"><div class="section-title">出席・作业・VIP</div><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">${attKindChips()}</div></div><div id="att_vip_box"></div>`;
    vlMount(document.getElementById('att_vip_box'),{
      requireStudent:true,
      students:()=>(cachedStudents||[]).filter(s=>scopeStudent(s)&&sourceAllowed(s,mgrSources()))   // 只看管理范围内的学生（含来源限制）
    });
    return;
  }
  // 先按视角（领域/专业）过滤出本视角的课，筛选项都基于这些课生成——因地制宜
  const viewCourses=cachedCourses.filter(c=>{
    if(!scopeCourse(c)) return false;
    return true;
  });
  // 期数：用季度(effectivePeriod)+年份，只列本视角课实际有的
  const periods=[...new Set(
    viewCourses.filter(c=>c.first_session_date).map(c=>periodKeyOf(c))
  )].sort();
  const types=['专业课','共通课','班课',...(viewCourses.some(c=>(c.course_type||'').includes('VIP'))?['VIP']:[])].filter(t=>viewCourses.some(c=>courseTypeMatch(c,t)));
  // 校区：只列本视角课实际有的
  const campuses=[...new Set(viewCourses.map(c=>campusNormalize(c.campus)||c.campus).filter(Boolean))];

  // courses matching current type+period filter
  let filteredCourses=cachedCourses;
  // 视角过滤（跟随链接）：非总览时只看当前领域/专业的课
  filteredCourses=filteredCourses.filter(c=>{
    if(!scopeCourse(c)) return false;
    return true;
  });
  if(attTypeFilter) filteredCourses=filteredCourses.filter(c=>courseTypeMatch(c,attTypeFilter));
  if(attCampusFilter) filteredCourses=filteredCourses.filter(c=>(campusNormalize(c.campus)||c.campus)===attCampusFilter);
  if(attPeriodFilter){
    filteredCourses=filteredCourses.filter(c=>periodKeyOf(c)===attPeriodFilter);
  }
  // 「必出席」= 所有有必修学生要点名的课 = 必出席 + 组内开放
  if(attAttFilter) filteredCourses=filteredCourses.filter(c=>attAttFilter==='required'?courseAttMode(c)!=='none':courseAttMode(c)===attAttFilter);
  const seen=new Set();
  filteredCourses=filteredCourses.filter(c=>{if(seen.has(c.id))return false;seen.add(c.id);return true});

  // majors available in filtered courses
  const dmfBar=attTypeFilter?domMajorFilterHtml(DMF,"renderAttendancePage(document.getElementById('mainContent'))",filteredCourses,ATT_DMF):'';

  mc.innerHTML=`
  <div class="page-header">
    <div class="section-title">出席・作业・VIP</div>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      ${attKindChips()}
      <div style="display:flex;gap:0;border:1px solid var(--border);border-radius:3px;overflow:hidden">
        ${[['week','本周'],['month','本月'],['all','全部']].map(([k,l])=>`<button onclick="setAttRange('${k}')" style="font-size:11px;padding:5px 14px;border:none;cursor:pointer;font-family:inherit;background:${attRange===k?'var(--accent)':'var(--surface)'};color:${attRange===k?'#fff':'var(--text-2)'}">${l}</button>`).join('')}
      </div>
      <div style="display:flex;gap:0;border:1px solid var(--border);border-radius:3px;overflow:hidden">
        ${[['list','课次列表'],['status','出席状况']].map(([k,l])=>`<button onclick="setAttView('${k}')" style="font-size:11px;padding:5px 14px;border:none;cursor:pointer;font-family:inherit;background:${attView===k?'var(--accent)':'var(--surface)'};color:${attView===k?'#fff':'var(--text-2)'}">${l}</button>`).join('')}
      </div>
    </div>
  </div>
  ${admAwBarHtml()}
  ${attView==='status'?attStuFilterBar():''}
  ${attView==='status'&&attStuFilter?'<div id="att_stu_detail" style="background:var(--surface);border:1px solid var(--border);border-radius:4px;padding:14px;margin-bottom:16px"></div>':''}
  <div style="${attView==='status'&&attStuFilter?'display:none;':''}background:var(--surface);border:1px solid var(--border);border-radius:4px;padding:14px;margin-bottom:16px">
    <div style="display:flex;gap:16px;flex-wrap:wrap">
      <div>
        <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:6px">课程属性</div>
        <div style="display:flex;gap:5px;flex-wrap:wrap">
          ${types.map(t=>`<div class="filter-chip${attTypeFilter===t?' active':''}" onclick="setAttType('${t}')">${t==='VIP'?'VIP（旧）':t}</div>`).join('')}
        </div>
      </div>
      <div>
        <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:6px">期数</div>
        <div style="display:flex;gap:5px;flex-wrap:wrap">
          ${chipFold(periods.map(p=>({on:attPeriodFilter===p,html:`<div class="filter-chip${attPeriodFilter===p?' active':''}" onclick="setAttPeriod('${p}')">${p}</div>`})))}
        </div>
      </div>
      <div>
        <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:6px">出席属性</div>
        <div style="display:flex;gap:5px;flex-wrap:wrap">
          <div class="filter-chip${attAttFilter===''?' active':''}" onclick="setAttAttFilter('')">全部</div>
          ${Object.keys(ATT_MODES).map(k=>`<div class="filter-chip${attAttFilter===k?' active':''}" onclick="setAttAttFilter('${k}')">${ATT_MODES[k]}</div>`).join('')}
        </div>
      </div>
      ${campuses.length>1?`<div>
        <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:6px">校区</div>
        <div style="display:flex;gap:5px;flex-wrap:wrap">
          ${campuses.map(cp=>`<div class="filter-chip${attCampusFilter===cp?' active':''}" onclick="setAttCampus('${cp}')">${campusLabel(cp)}</div>`).join('')}
        </div>
      </div>`:''}
      ${dmfBar?`<div style="flex-basis:100%">${dmfBar}</div>`:''}
    </div>
    ${!attTypeFilter&&!attPeriodFilter&&!attAttFilter?'<div style="font-size:11px;color:var(--text-3);margin-top:10px">请选择课程属性或期数查看课次</div>':''}
  </div>
  ${attView==='status'&&attStuFilter ? '' : (attTypeFilter||attPeriodFilter||attCampusFilter||attAttFilter ? renderSessionList(filteredCourses) : '')}`;
  if(attView==='status'&&attStuFilter) asdRender('att_stu_detail',attStuFilter,{onChange:()=>{}});
  if(!Object.keys(attHwCount).length) attLoadHwCounts();
  if(!attIcLoaded) attLoadIcCounts();
  if(admAwOpen) admAwMount();
}

// 学部美术「作业收集」（shared/artworks.js，和老师端同一套）：替学生上传 / 加减照片 / 删除 / 写评语；署名「管理员」
// 打开页面时折叠，点开才读；学生范围 = 管理端视角内的在籍学生（再筛学部美术）
let admAwOpen=false;
function admAwToggle(){ admAwOpen=!admAwOpen; renderAttendancePage(document.getElementById('mainContent')); }
function admAwMount(){
  if(!document.getElementById('aw_admin_box')) return;
  awTeacherMount('aw_admin_box',(cachedStudents||[]).filter(s=>(s.status||'active')==='active'&&scopeStudent(s)&&studentInCurrentView(s)));
}
function admAwBarHtml(){
  return `<div style="margin-bottom:12px"><div class="filter-chip${admAwOpen?' active':''}" onclick="admAwToggle()" style="display:inline-block">学部美术 · 作业收集${admAwOpen?' ▲':' ▼'}</div>${admAwOpen?'<div id="aw_admin_box"></div>':''}</div>`;
}

// 课程标题栏里的出席属性 chip：点了立即保存
function attModeChips(cid){
  const c=cachedCourses.find(x=>x.id===cid)||{}, cur=courseAttMode(c);
  return `<span style="display:inline-flex;gap:3px">${Object.keys(ATT_MODES).map(k=>`<button onclick="event.stopPropagation();setCourseAttMode('${cid}','${k}')" style="font-size:10px;padding:2px 8px;border-radius:10px;cursor:pointer;font-family:inherit;border:1px solid rgba(255,255,255,.55);background:${cur===k?'rgba(255,255,255,.9)':'rgba(255,255,255,.15)'};color:${cur===k?'#333':'inherit'};font-weight:${cur===k?600:400}">${ATT_MODES[k]}</button>`).join('')}</span>`;
}
async function setCourseAttMode(cid, mode){
  if(!ATT_MODES[mode]) return;
  const c=cachedCourses.find(x=>x.id===cid); if(!c) return;
  if(courseAttMode(c)===mode) return;
  try{
    await sb(`/rest/v1/courses?id=eq.${encodeURIComponent(cid)}`,'PATCH',{attendance_mode:mode});
    c.attendance_mode=mode;
    renderAttendancePage(document.getElementById('mainContent'));
    if(mode==='open'&&!courseOwnMajors(c).length) alert('这门课没有设具体专业，组内学生都算必修；如需区分，请在课程编辑里给它设具体专业');
  }catch(e){ alert('保存失败：'+e.message); }
}
function attToggleElAll(cid){
  attElAllOpen[cid]=!attElAllOpen[cid];
  renderAttendancePage(document.getElementById('mainContent'));
}
function setAttAttFilter(v){
  attAttFilter=v;
  renderAttendancePage(document.getElementById('mainContent'));
}
// 课程人数文字：组内开放的课显示「必修 a 人 · 同组选修 b 人」
function attCountText(c, cid, majors){
  const a=attMembers(cid, majors).length;
  if(courseAttMode(c)!=='open') return `${a}人`;
  return `必修 ${a} 人 · 同组选修 ${attElectives(cid, majors).length} 人`;
}
// 「不记出席」的课：只给标题栏（可改回来），不显示出席 / 作业数据
function renderNoAttCourses(courses){
  if(!courses.length) return '';
  const open=attNoneOpen||attAttFilter==='none';
  return `<div style="margin-bottom:20px">
    <div onclick="attNoneOpen=!attNoneOpen;renderAttendancePage(document.getElementById('mainContent'))" style="font-size:12px;color:var(--text-2);cursor:pointer;padding:8px 2px">不记出席的课（${courses.length} 门）${open?'▾':'▸'}</div>
    ${open?courses.map(c=>{const color=courseColor(c.name);return `<div style="margin-bottom:6px;background:${color.bg};color:${color.text};border-radius:4px;padding:7px 14px;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px"><span>${c.name} <span style="font-size:10px;font-weight:400;opacity:.7">${c.time_range||''}</span></span>${attModeChips(c.id)}</div>`}).join(''):''}
  </div>`;
}

function renderSessionList(filteredCourses){
  let allCourses=filteredCourses;
  if(attTypeFilter) allCourses=dmfFilter(allCourses,ATT_DMF);
  const noAttCourses=allCourses.filter(c=>courseAttMode(c)==='none');
  const courses=allCourses.filter(c=>courseAttMode(c)!=='none');
  const noAttHtml=renderNoAttCourses(noAttCourses);
  return renderSessionListMain(courses)+noAttHtml;
}
function renderSessionListMain(courses){

  let sessions=cachedSessions
    .filter(s=>courses.find(c=>c.id===s.course_id)&&s.confirmed)
    .sort((a,b)=>a.session_date.localeCompare(b.session_date));

  // 时间范围：默认只看本周，避免一进来就是几百行
  if(attRange!=='all'){
    const now=new Date();
    let from,to;
    if(attRange==='week'){
      const day=(now.getDay()+6)%7;               // 周一为起点
      from=new Date(now); from.setDate(now.getDate()-day);
      to=new Date(from); to.setDate(from.getDate()+6);
    }else{
      from=new Date(now.getFullYear(),now.getMonth(),1);
      to=new Date(now.getFullYear(),now.getMonth()+1,0);
    }
    const f=localDateStr;
    sessions=sessions.filter(s=>s.session_date>=f(from)&&s.session_date<=f(to));
  }

  if(!courses.length) return '';
  if(!sessions.length) return `<div class="empty" style="padding:36px">${attRange==='all'?'所选条件下暂无已发布的课次':`本${attRange==='week'?'周':'月'}没有课次，可切换到「全部」查看`}</div>`;

  if(attView==='status') return renderAttStatusView(sessions,courses);

  const byCourse={};
  sessions.forEach(s=>{
    if(!byCourse[s.course_id]) byCourse[s.course_id]=[];
    byCourse[s.course_id].push(s);
  });

  return Object.entries(byCourse).map(([cid,sess])=>{
    const course=courses.find(c=>c.id===cid)||{name:sess[0]?.course_name||''};
    const color=courseColor(course.name);
    const memList=attMembers(cid, sess[0]?.major);
    const totalStudents=memList.length;
    const isOpen=courseAttMode(course)==='open';
    const elStudents=isOpen?attElectives(cid, sess[0]?.major):[];
    const elIds=new Set(elStudents.map(x=>String(x.id)));

    return `<div style="margin-bottom:20px;background:var(--surface);border:1px solid var(--border);border-radius:4px;overflow:hidden">
      <div style="background:${color.bg};color:${color.text};padding:8px 14px;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px">
        <span>${course.name} <span style="font-size:10px;font-weight:400;opacity:.7">${course.time_range||''}</span></span>
        <div style="display:flex;align-items:center;gap:8px">
          ${attModeChips(cid)}
          <span style="font-size:10px;opacity:.7">${sess.filter(x=>!attIsCancelled(x)).length}回 · ${isOpen?attCountText(course, cid, sess[0]?.major):totalStudents+'人'}</span>
          ${sess.some(s=>s.homework_enabled)?`<button onclick="adminBatchDownloadCourse('${cid}')" style="font-size:10px;background:rgba(255,255,255,.2);border:1px solid rgba(255,255,255,.4);border-radius:3px;padding:3px 8px;cursor:pointer;color:inherit;font-family:inherit">📦 下载作业</button>`:''}
        </div>
      </div>
      <div class="table-scroll"><table class="student-table" style="margin:0;min-width:560px">
        <thead><tr>
          <th style="width:52px">回</th>
          <th style="width:86px">日期</th>
          <th>单回名称</th>
          <th style="width:130px">出席</th>
          <th style="width:70px">出席率</th>
          <th style="width:130px">交作业</th>
          <th style="width:120px"></th>
        </tr></thead>
        <tbody>
          ${sess.map(s=>{
            const allRecs=cachedSessionRecords.filter(r=>r.session_id===s.id);
            const recs=isOpen?allRecs.filter(r=>!elIds.has(String(r.student_id))):allRecs;   // 选修的记录另算，不进必修的出席率
            const elPresent=isOpen?allRecs.filter(r=>elIds.has(String(r.student_id))&&attPresent(r.attendance_status)).length:0;
            const present=recs.filter(r=>attPresent(r.attendance_status)).length;
            const lateN=recs.filter(r=>attIsLate(r.attendance_status)).length;
            // 交作业人数：新作业系统的实际提交（学生提交即自动计入，无需手动记录）
            let hwSubmit=(attHwCount[s.id]||0)||recs.filter(r=>r.homework_submitted||r.homework_file_url).length;
            let hwEl=0;
            if(isOpen&&attHwSubs[s.id]){   // 组内开放：交作业按必修 / 选修分开
              const elNames=new Set(elStudents.map(x=>x.name));
              attHwSubs[s.id].forEach(n=>{ if(elNames.has(n)) hwEl++; });
              hwSubmit=attHwSubs[s.id].size-hwEl;
            }
            const tot=memList.filter(m=>sessionCountsFor(m,s.session_date)).length;   // 分母只算这次课已报名的学生
            const rate=tot?Math.min(100,Math.round(present/tot*100)):0;
            const f=fmtSessionDate(s.session_date);
            const hasHw=!!s.homework_enabled;
            if(attIsCancelled(s)){
              const nRec=allRecs.length;
              return `<tr style="color:var(--text-3)">
              <td style="font-size:11px;color:var(--text-3)">${s.session_number}</td>
              <td style="font-size:12px;font-weight:600;color:var(--text-3)"><span style="display:inline-block;background:var(--border);color:var(--text-3);border-radius:4px;padding:2px 8px;font-size:11px;margin-right:6px">记录</span>${f.short} <span style="font-size:10px">${f.dow}</span></td>
              <td style="font-size:11px;color:var(--text-3)">${s.session_title||'休讲'}${nRec?`<div style="margin-top:3px;font-size:10px;color:var(--danger)">这一回是休讲，但有 ${nRec} 条出席记录 <button class="btn btn-outline btn-sm" style="font-size:10px;padding:1px 8px" onclick="attClearCancelledRecords('${s.id}')">清除这些记录</button></div>`:''}</td>
              <td style="font-size:11px">—</td><td style="font-size:11px">—</td><td style="font-size:11px">—</td>
              <td style="display:flex;gap:4px;align-items:center"><span style="font-size:11px;color:var(--text-3)">休讲 · 不记出席</span>
                <button class="btn btn-danger btn-sm" onclick="deleteSession('${s.id}')">删</button></td>
            </tr>`;
            }
            return `<tr>
              <td style="font-size:11px;color:var(--text-3)">${s.session_number}</td>
              <td style="font-size:12px;font-weight:600;cursor:pointer" onclick="openSessionModal('${s.id}')"><span style="display:inline-block;background:var(--accent,#b8953a);color:#fff;border-radius:4px;padding:2px 8px;font-size:11px;margin-right:6px">📝 记录</span>${f.short} <span style="font-size:10px;color:${f.dowColor}">${f.dow}</span></td>
              <td style="font-size:11px;color:var(--text-2)">${s.session_title||'—'}${hasHw?'<span style="font-size:9px;color:var(--accent);margin-left:5px">📝</span>':''}
                <div style="margin-top:3px;display:flex;gap:4px;align-items:center">
                  <span class="filter-chip${s.inclass_enabled?' active':''}" style="font-size:10px;padding:1px 9px" onclick="toggleInclass('${s.id}')">随堂作业</span>
                  ${(s.inclass_enabled||attIcCount[s.id])?`<span onclick="toggleInclassPanel('${s.id}')" style="font-size:10px;cursor:pointer;color:var(--accent);text-decoration:underline">随堂 ${attIcCount[s.id]||0}</span>`:''}
                </div></td>
              <td style="font-size:11px">${(recs.length||elPresent)?`${isOpen?'必修 ':''}${present}/${tot}${lateN?`<span style="font-size:9px;color:#b8860b">（迟到 ${lateN}）</span>`:''}${isOpen?`<span style="color:var(--text-3)"> · 选修 ${elPresent}</span>`:''}`:'<span style="color:var(--text-3)">—</span>'}</td>
              <td style="font-size:11px;color:${!recs.length?'var(--text-3)':rate>=80?'var(--ok)':rate>=60?'var(--warn)':'var(--danger)'}">${recs.length?rate+'%':'—'}</td>
              <td style="font-size:11px">${hasHw?((hwSubmit?`${isOpen?'必修 ':''}<span style="color:var(--ok);font-weight:600">${hwSubmit}</span>/${tot}`:`<span style="color:var(--text-3)">${isOpen?'必修 ':''}0/${tot}</span>`)+(isOpen?`<span style="color:var(--text-3)"> · 选修 ${hwEl}</span>`:'')):'<span style="color:var(--text-3)">—</span>'}</td>
              <td style="display:flex;gap:4px">
                <button class="btn btn-outline btn-sm" onclick="openSessionModal('${s.id}')">记出席</button>
                ${hasHw&&hwSubmit?`<button class="btn btn-outline btn-sm" onclick="toggleAdminHwPanel('${s.id}')">作业(${hwSubmit})</button>`:''}
                <button class="btn btn-danger btn-sm" onclick="deleteSession('${s.id}')">删</button>
              </td>
            </tr>
            <tr id="admin_ic_panel_${s.id}" style="display:none">
              <td colspan="7" style="padding:0;background:var(--bg)">
                <div id="admin_ic_content_${s.id}" style="padding:10px 14px"></div>
              </td>
            </tr>
            <tr id="admin_hw_panel_${s.id}" style="display:none">
              <td colspan="7" style="padding:0;background:var(--bg)">
                <div id="admin_hw_content_${s.id}" style="padding:10px 14px">加载中…</div>
              </td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>
    </div>`;
  }).join('');
}

async function toggleAdminHwPanel(sessionId) {
  const row = document.getElementById(`admin_hw_panel_${sessionId}`);
  if (!row) return;
  const isOpen = row.style.display !== 'none';
  row.style.display = isOpen ? 'none' : 'table-row';
  if (!isOpen) await loadAdminHwPanel(sessionId);
}

async function loadAdminHwPanel(sessionId) {
  const wrap = document.getElementById(`admin_hw_content_${sessionId}`);
  if (!wrap) return;
  wrap.innerHTML = '<div style="font-size:11px;color:var(--text-muted)">加载中…</div>';
  const s = cachedSessions.find(x => x.id === sessionId) || {};
  let subs = [];
  try {
    subs = await sb(`/rest/v1/homework_submissions?session_id=eq.${sessionId}&select=*&order=submitted_at.asc`);
  } catch (e) { wrap.innerHTML = `<div style="font-size:11px;color:var(--danger)">加载失败：${e.message}</div>`; return; }
  admHwSubs[sessionId] = subs || [];
  const hwCourse = cachedCourses.find(x => x.id === s.course_id) || {};
  const hwReleased = hwIsReleased(s, hwCourse);   // 还没到发布日的作业不算学生未交
  if (!subs.length) { wrap.innerHTML = `<div style="font-size:11px;color:var(--text-muted);padding:4px 0">${hwReleased ? '暂无提交作业' : `作业尚未发布（${hwReleaseDate(s, hwCourse)} 发布）`}</div>`; return; }

  const students = attMembers(s.course_id, s.major);
  const done = new Set(subs.map(x => x.student_name));
  const missing = hwReleased ? students.filter(x => !done.has(x.name)) : [];

  wrap.innerHTML = `
  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
    <span style="font-size:11px;font-weight:600">📝 作业提交（${subs.length}/${students.length}）</span>
    <button onclick="admHwPrint('${sessionId}')" style="font-size:10px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:2px;padding:3px 12px;cursor:pointer;font-family:inherit">🖨 全部打印 / 存 PDF</button>
    <button onclick="admHwWord('${sessionId}')" style="font-size:10px;background:none;border:1px solid var(--border);border-radius:2px;padding:3px 12px;cursor:pointer;font-family:inherit">⬇ 全部导出 Word</button>
    ${missing.length ? `<span style="font-size:10px;color:var(--warn,#b8860b);margin-left:auto">未交 ${missing.length} 人：${missing.slice(0,6).map(x=>x.name).join('、')}${missing.length>6?'…':''}</span>` : '<span style="font-size:10px;color:var(--ok);margin-left:auto">✓ 全员已交</span>'}
  </div>
  <div style="display:flex;flex-direction:column;gap:4px">
    ${subs.map(x => `<div style="display:flex;align-items:center;gap:8px;padding:5px 10px;border:1px solid var(--border-light);border-radius:3px;background:var(--surface)">
      <span style="font-size:11px;font-weight:600">${x.student_name}</span>
      <span style="font-size:9px;color:var(--text-3)">${fmtJst(x.submitted_at)}</span>
      ${x.level?`<span style="font-size:9px;color:var(--text-3)">【${x.level}】</span>`:''}
      <span style="font-size:9px;color:var(--text-3)">${(x.answers||[]).filter(a=>a.text||(a.images||[]).length).length} 处作答${x.whole_file_url?' · 📎附件':''}</span>
      ${hwFeedbacks(x).length?`<span style="font-size:9px;color:var(--ok)">✓ 已批改${hwGradedBy(x).length?`（${admEsc(hwGradedBy(x).join('、'))}）`:''}</span>`:'<span style="font-size:9px;color:var(--warn,#b8860b)">待批改</span>'}
      <span style="margin-left:auto;display:flex;gap:4px">
        <button onclick="admHwReview('${sessionId}','${x.id}')" style="font-size:10px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:2px;padding:2px 9px;cursor:pointer;font-family:inherit">${hwFeedbacks(x).length?'查看・批改':'批改'}</button>
        <button onclick="admHwPrint('${sessionId}','${x.id}')" style="font-size:10px;background:none;border:1px solid var(--border);border-radius:2px;padding:2px 9px;cursor:pointer;font-family:inherit">打印</button>
        <button onclick="admHwWord('${sessionId}','${x.id}')" style="font-size:10px;background:none;border:1px solid var(--border);border-radius:2px;padding:2px 9px;cursor:pointer;font-family:inherit">Word</button>
      </span>
    </div>`).join('')}
  </div>`;
}

// ══ admin 侧批改（弹窗和表单在 shared/homework-review.js，和老师端同一套；署名「管理员」，写进同一个 feedbacks[]） ══
function admHwReview(sessionId, subId) {
  const s = cachedSessions.find(x => x.id === sessionId) || {};
  const sub = (admHwSubs[sessionId] || []).find(x => x.id === subId); if (!sub) return;
  hwrOpenModal('hw', s, sub, () => loadAdminHwPanel(sessionId));
}
function admIcReview(sessionId, subId) {
  const s = cachedSessions.find(x => x.id === sessionId) || {};
  const sub = (attIcSubs[sessionId] || []).find(x => x.id === subId); if (!sub) return;
  hwrOpenModal('ic', s, sub, () => { const r = document.getElementById(`admin_ic_panel_${sessionId}`); if (r) r.style.display = 'none'; toggleInclassPanel(sessionId); });
}
// 批改表单里的「保存」按钮调用这两个名字（老师端在 teacher-homework.js 里有自己的）
function thwSaveFeedback() { return hwrModalSave(); }
function thwIcSave() { return hwrModalSave(); }

// ══ admin 侧作业整合与导出（与老师端同一套排版） ══
let admHwSubs = {};

// 时间统一按日本时间（JST）显示
function fmtJst(ts) {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    if (isNaN(d)) return String(ts).slice(0, 16).replace('T', ' ');
    return d.toLocaleString('sv-SE', { timeZone: 'Asia/Tokyo' }).slice(0, 16);
  } catch (e) { return String(ts).slice(0, 16).replace('T', ' '); }
}


function admEsc(v){return String(v==null?'':v).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');}

function admHwPaper(s, sub, forPrint) {
  // Word 认 width 属性；打印用 max-height 防止一张图占满整页
  const imgStyle = 'max-width:100%;max-height:16cm;width:auto;height:auto;display:block;margin:6px 0;border:1px solid #ddd';
  const imgAttr = 'width="440"';
  const groups = [];
  (sub.answers || []).forEach(a => {
    const label = a.label || a.k || '';
    const sp = label.indexOf(' ');
    const head = sp > 0 ? label.slice(0, sp) : '';
    let sub2 = sp > 0 ? label.slice(sp + 1) : label;
    if (sub2 === '作答') sub2 = '';
    if (sub2 === '整题') sub2 = '手写作答';
    let g = groups.find(x => x.head === head);
    if (!g) { g = { head, items: [] }; groups.push(g); }
    g.items.push({ ...a, sub: sub2 });
  });
  return `
  <div style="border-bottom:2px solid #5a3e28;padding-bottom:8px;margin-bottom:14px">
    <div style="font-size:16px;font-weight:700">${admEsc(sub.student_name)} — ${admEsc(s.course_name||'')} 第${s.session_number||''}回 作业${sub.level?`（${admEsc(sub.level)}级）`:''}</div>
    <div style="font-size:11px;color:#666;margin-top:3px">${s.session_date||''}${s.session_title?' · '+admEsc(s.session_title):''}　提交：${fmtJst(sub.submitted_at)}（JST）</div>
  </div>
  ${sub.whole_file_url?`<div style="font-size:11px;margin-bottom:10px">📎 整份作业：<a href="${admEsc(sub.whole_file_url)}">${admEsc(sub.whole_file_url)}</a></div>`:''}
  ${groups.map(g => `<div style="margin-bottom:16px">
    ${g.head?`<div style="font-size:13px;font-weight:700;margin-bottom:6px;padding-bottom:3px;border-bottom:1px solid #ccc">${admEsc(g.head)}</div>`:''}
    ${g.items.every(it => !(it.images||[]).length && !(it.q||'') && (it.text||'').length <= 8)
      ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(90px,1fr));gap:4px">
          ${g.items.map(it => `<div style="font-size:11px"><span style="color:#999">${admEsc(it.sub)}</span> <b>${admEsc(it.text||'—')}</b></div>`).join('')}
        </div>`
      : g.items.map(it => `<div style="margin-bottom:12px;page-break-inside:avoid">
          ${(it.sub||it.q)?`<div style="font-size:12px;font-weight:600;margin-bottom:3px">${admEsc(it.sub)}${it.q?` <span style="font-weight:400">${admEsc(it.q)}</span>`:''}</div>`:''}
          ${it.text?`<div style="font-size:12px;line-height:1.9;white-space:pre-wrap;padding:6px 8px;background:#fafafa;border-radius:2px">${admEsc(it.text)}</div>`:''}
          ${(it.images||[]).map((im,i)=> im.kind==='doc'
            ? `<div style="font-size:11px;margin-top:4px">📎 <a href="${admEsc(im.url)}">${admEsc(im.name||'附件')}</a></div>`
            : `<div><div style="font-size:9px;color:#999;margin-top:4px">${admEsc(it.sub)} · 图${i+1}</div><img src="${admEsc(im.url)}" ${imgAttr} style="${imgStyle}"></div>`).join('')}
          ${!it.text && !(it.images||[]).length?'<div style="font-size:11px;color:#aaa">（未作答）</div>':''}
        </div>`).join('')}
  </div>`).join('')}
  ${hwFeedbacks(sub).length?`
  <div style="margin-top:16px;border-top:1px solid #ccc;padding-top:8px">
    <div style="font-size:11px;font-weight:700;margin-bottom:4px">老师批改（${hwFeedbacks(sub).length}）</div>
    ${hwFeedbacks(sub).map(f=>`<div style="margin-bottom:8px;padding-left:8px;border-left:2px solid #b8d8bc">
      <div style="font-size:11px;font-weight:700">${admEsc(f.by||'老师')}${f.at?` · ${admEsc(fmtJst(f.at))}`:''}${f.score?` · ${admEsc(f.score)}`:''}</div>
      ${f.knowledge?`<div style="font-size:11px">知识掌握：${admEsc(f.knowledge)}</div>`:''}
      ${f.attitude?`<div style="font-size:11px">学习态度：${admEsc(f.attitude)}</div>`:''}
      ${f.suggestions?`<div style="font-size:11px">改进建议：${admEsc(f.suggestions)}</div>`:''}
      ${f.text?`<div style="font-size:11px;white-space:pre-wrap">${admEsc(f.text)}</div>`:''}
      ${f.file_url?`<div style="font-size:11px">批改文件：<a href="${admEsc(f.file_url)}">${admEsc(f.file_name||'下载')}</a></div>`:''}
    </div>`).join('')}
  </div>`:''}`;
}

function admHwTargets(sessionId, subId) {
  const s = cachedSessions.find(x => x.id === sessionId) || {};
  let subs = admHwSubs[sessionId] || [];
  if (subId) subs = subs.filter(x => x.id === subId);
  return { s, subs };
}

function admHwPrint(sessionId, subId) {
  const { s, subs } = admHwTargets(sessionId, subId);
  if (!subs.length) return;
  const w = window.open('', '_blank');
  if (!w) { alert('浏览器拦截了新窗口，请允许弹出后重试'); return; }
  w.document.write(`<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>${s.course_name||''}_第${s.session_number||''}回作业</title>
<style>body{font-family:'Noto Serif SC','Hiragino Sans GB',serif;background:#fff;margin:0;padding:24px;color:#1a1814}
@media print{.noprint{display:none!important}body{padding:0}}.paper{max-width:820px;margin:0 auto 40px}</style></head><body>
<div class="noprint" style="text-align:right;margin-bottom:12px"><button onclick="window.print()" style="font-size:13px;padding:8px 20px;cursor:pointer">🖨 打印 / 保存为 PDF</button></div>
${subs.map(sub => `<div class="paper" style="page-break-after:always">${admHwPaper(s, sub, true)}</div>`).join('')}
</body></html>`);
  w.document.close();
}

function admHwWord(sessionId, subId) {
  const { s, subs } = admHwTargets(sessionId, subId);
  if (!subs.length) return;
  const body = subs.map(sub => admHwPaper(s, sub, false) + '<br clear=all style="page-break-before:always">').join('');
  const html = `<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8">
<style>body{font-family:'Noto Serif SC',serif;font-size:12pt;line-height:1.8}img{max-width:520px}</style></head><body>${body}</body></html>`;
  const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${s.course_name||''}_第${s.session_number||''}回作业${subId?'_'+subs[0].student_name:''}.doc`;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function setAttPeriod(p){
  attPeriodFilter=attPeriodFilter===p?'':p;
  renderAttendancePage(document.getElementById('mainContent'));
}
function setAttType(t){
  attTypeFilter=attTypeFilter===t?'':t;
  renderAttendancePage(document.getElementById('mainContent'));
}
function setAttCampus(cp){
  attCampusFilter=attCampusFilter===cp?'':cp;
  renderAttendancePage(document.getElementById('mainContent'));
}

// ── Session modal ──
async function openSessionModal(sessionId){
  if(!Object.keys(attHwSubs).length) await attLoadHwCounts(true);
  const session=cachedSessions.find(s=>s.id===sessionId);
  if(!session) return;
  const course=cachedCourses.find(c=>c.id===session.course_id)||{};
  document.getElementById('sessionModalId').value=sessionId;
  document.getElementById('sessionModalTitle').textContent=`${session.course_name} 第${session.session_number}回`;
  document.getElementById('sessionModalSub').textContent=`${session.session_date} · ${session.time_range||''} · ${session.session_title||''}`;

  let existing=cachedSessionRecords.filter(r=>r.session_id===sessionId);
  if(!existing.length){
    try{existing=await sb(`/rest/v1/session_records?session_id=eq.${sessionId}&select=*`)}catch(e){}
    existing.forEach(r=>{if(!cachedSessionRecords.find(x=>x.id===r.id))cachedSessionRecords.push(r)});
  }
  const members=attMembers(session.course_id, session.major).sort((a,b)=>a.name.localeCompare(b.name,'zh'));
  const electives=(courseAttMode(course)==='open'?attElectives(session.course_id, session.major):[]).map(s=>Object.assign({},s,{_elective:true})).sort((a,b)=>a.name.localeCompare(b.name,'zh'));
  const preMembers=members.filter(s=>!sessionCountsFor(s,session.session_date));   // 报名前的课次：放进折叠的「未报名」分区
  const mainMembers=members.filter(s=>sessionCountsFor(s,session.session_date));
  const students=mainMembers.concat(attNonMembersWithRecords(existing, members, electives.map(s=>s.id)));
  _currentSessionPre = preMembers;
  attPreOpen=false;

  sessionEdits={};
  attElOpen=false;
  _currentSessionElectives = electives;
  _currentSessionStudents = students;
  _currentSessionRecords = existing;
  _currentSessionId = sessionId;
  const searchInput = document.getElementById('sessionStudentSearch');
  if (searchInput) searchInput.value = '';
  existing.forEach(r=>{ const stu=students.concat(electives,preMembers).find(x=>x.id===r.student_id||x.name===r.student_name); if(stu){ sessionEdits[stu.id]={attendance_status:r.attendance_status||'',student_mode:r.student_mode||'offline',homework_submitted:r.homework_submitted||false}; } });
  attState='present'; attMode='offline';
  if(typeof attPickState==='function'){ attPickState('present'); attPickMode('offline'); }
  renderStudentRows('');
  document.getElementById('sessionModal').classList.add('open');
}

let _currentSessionStudents = [];
let _currentSessionPre = [];         // 报名时间晚于这节课的学生
let attPreOpen = false;
let _currentSessionElectives = [];   // 组内开放的课：同组其他专业（选修）
let _currentSessionRecords = [];
let _currentSessionId = null;

// ── 签到状态切换（出席/迟到/请假 + 线上/线下）──
let attState = 'present';
let attMode  = 'offline';
function attPickState(st){
  attState = st;
  ['present','late','leave'].forEach(k=>{
    const b=document.getElementById('att_st_'+k);
    if(b){ const on=k===st; b.style.background=on?'var(--accent,#b8953a)':'var(--bg)'; b.style.color=on?'#fff':'var(--text-2)'; }
  });
  const mw=document.getElementById('att_mode_wrap');
  if(mw) mw.style.display=(st==='leave')?'none':'flex';
}
function attPickMode(md){
  attMode=md;
  ['offline','online'].forEach(k=>{
    const b=document.getElementById('att_md_'+k);
    if(b){ const on=k===md; b.style.background=on?'#2a6aad':'var(--bg)'; b.style.color=on?'#fff':'var(--text-2)'; }
  });
}
function attCurrentStatus(){
  if(attState==='leave') return 'leave';
  if(attState==='late')  return attMode==='online'?'online_late':'offline_late';
  return attMode==='online'?'online':'offline';
}
function attStatusFull(v){
  const map={online:{t:'线上出席',c:'#2a6aad'},offline:{t:'线下出席',c:'var(--ok,#2a9e6a)'},
    online_late:{t:'线上迟到',c:'#b8860b'},offline_late:{t:'线下迟到',c:'#b8860b'},
    leave:{t:'请假',c:'var(--text-3,#999)'},replay:{t:'录播回看',c:'var(--warn,#b8860b)'}};
  return map[v]||{t:v||'缺席',c:'var(--danger,#b03a2e)'};
}
// 汇总：弹出可截图对照的名单（按状态分组）
function attShowSummary(){
  const students=_currentSessionStudents;
  const title=document.getElementById('sessionModalTitle')?.textContent||'';
  const groups={present_off:[],present_on:[],late:[],leave:[],absent:[]};
  students.concat(_currentSessionElectives.filter(s=>(sessionEdits[s.id]||{}).attendance_status),_currentSessionPre.filter(s=>(sessionEdits[s.id]||{}).attendance_status)).forEach(s=>{
    const st=(sessionEdits[s.id]||{}).attendance_status||'';
    if(st==='offline') groups.present_off.push(s.name);
    else if(st==='online') groups.present_on.push(s.name);
    else if(st==='offline_late'||st==='online_late') groups.late.push(s.name+(st==='online_late'?'(线上)':''));
    else if(st==='leave') groups.leave.push(s.name);
    else groups.absent.push(s.name);
  });
  let ov=document.getElementById('attSummaryOverlay');
  if(!ov){ ov=document.createElement('div'); ov.id='attSummaryOverlay'; ov.onclick=function(e){ if(e.target===ov) ov.style.display='none'; }; ov.style.cssText='position:fixed;inset:0;z-index:1020;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:16px'; document.body.appendChild(ov); }
  ov.style.display='flex';
  ov.innerHTML=`<div style="background:#fff;border-radius:8px;padding:20px;max-width:520px;width:100%;max-height:82vh;overflow:auto">
    <div style="font-family:'Noto Serif SC',serif;font-size:15px;font-weight:600;margin-bottom:4px">${title}</div>
    <div style="font-size:11px;color:#999;margin-bottom:12px">📸 可截图对照记录</div>
    ${[['线下出席',groups.present_off,'#2a9e6a'],['线上出席',groups.present_on,'#2a6aad'],['迟到',groups.late,'#b8860b'],['请假',groups.leave,'#999'],['缺席',groups.absent,'#b03a2e']].map(([l,arr,c])=>`
      <div style="margin-bottom:10px"><div style="font-size:12px;font-weight:600;color:${c};margin-bottom:3px">${l}（${arr.length}人）</div><div style="font-size:13px;line-height:1.9;color:#333">${arr.join('、')||'—'}</div></div>`).join('')}
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">
      <button onclick="document.getElementById('attSummaryOverlay').style.display='none'" style="font-size:12px;padding:7px 14px;border:none;border-radius:5px;background:var(--accent,#b8953a);color:#fff;cursor:pointer;font-family:inherit">关闭</button>
    </div>
  </div>`;
}

function attMark(sid){
  const s=_currentSessionStudents.concat(_currentSessionElectives,_currentSessionPre).find(x=>x.id===sid); if(!s) return;
  if(!sessionEdits[sid]) sessionEdits[sid]={};
  sessionEdits[sid].attendance_status=attCurrentStatus();
  sessionEdits[sid].student_mode=(attState==='leave')?(sessionEdits[sid].student_mode||s.default_mode||'offline'):attMode;
  renderStudentRows(document.getElementById('sessionStudentSearch')?.value||'');
}
function attUnmark(sid){
  if(sessionEdits[sid]) sessionEdits[sid].attendance_status='';
  renderStudentRows(document.getElementById('sessionStudentSearch')?.value||'');
}

function renderStudentRows(filter='') {
  const students=_currentSessionStudents;
  const kw=(filter||'').trim().toLowerCase();
  const marked=students.concat(_currentSessionElectives,_currentSessionPre).filter(s=>sessionEdits[s.id]&&sessionEdits[s.id].attendance_status);
  const unmarked=students.filter(s=>!(sessionEdits[s.id]&&sessionEdits[s.id].attendance_status));
  const unmarkedShown=kw?unmarked.filter(s=>matchesStudentSearch(s,kw)):unmarked;
  const body=document.getElementById('sessionRecordBody');
  body.innerHTML=unmarkedShown.length?unmarkedShown.map(s=>`
    <button onclick="attMark('${s.id}')" style="font-family:'Noto Serif SC',serif;font-size:13px;font-weight:600;padding:11px 4px;border:1px solid var(--border);border-radius:8px;background:var(--surface);cursor:pointer;color:var(--text)">${s.name}${s._nonMember?'<span style="display:block;font-size:9px;font-weight:400;color:var(--text-3)">非成员</span>':''}</button>
  `).join(''):`<div style="grid-column:1/-1;font-size:12px;color:var(--text-3);padding:16px;text-align:center">${kw?'无匹配':'全部已点 ✓'}</div>`;
  const cnt=document.getElementById('att_unmarked_count'); if(cnt) cnt.textContent=`剩 ${unmarked.length} 人`;
  const elw=document.getElementById('att_el_wrap');
  if(elw){
    const els=_currentSessionElectives;
    let preHtml='';
    const pres=_currentSessionPre.filter(x=>!(sessionEdits[x.id]&&sessionEdits[x.id].attendance_status));
    if(pres.length){
      const popen=attPreOpen||!!kw;
      const pshown=kw?pres.filter(x=>matchesStudentSearch(x,kw)):pres;
      preHtml=`<div style="margin-bottom:12px"><div onclick="attPreOpen=!attPreOpen;renderStudentRows(document.getElementById('sessionStudentSearch')?.value||'')" style="font-size:12px;color:var(--text-2);cursor:pointer;padding:6px 0">未报名（这节课在报名之前）· ${pres.length} 人 ${popen?'▾':'▸'}</div>`+(popen?`<div style="font-size:10px;color:var(--text-3);margin-bottom:6px">不算缺席；来旁听的点一下即可记录</div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;max-height:28vh;overflow-y:auto">${pshown.length?pshown.map(x=>`<button onclick="attMark('${x.id}')" style="font-family:'Noto Serif SC',serif;font-size:13px;font-weight:600;padding:9px 4px;border:1px dashed var(--border);border-radius:8px;background:var(--surface);cursor:pointer;color:var(--text)">${x.name}<span style="display:block;font-size:9px;font-weight:400;color:var(--text-3)">${signupNote(x,'9999')||''}</span></button>`).join(''):`<div style="grid-column:1/-1;font-size:12px;color:var(--text-3);padding:10px;text-align:center">无匹配</div>`}</div>`:'')+`</div>`;
    }
    if(!els.length) elw.innerHTML=preHtml;
    else{
      const left=els.filter(s=>!(sessionEdits[s.id]&&sessionEdits[s.id].attendance_status));
      const shown=kw?left.filter(s=>matchesStudentSearch(s,kw)):left;
      const open=attElOpen||!!kw;
      elw.innerHTML=preHtml+`<div style="margin-bottom:12px"><div onclick="attElOpen=!attElOpen;renderStudentRows(document.getElementById('sessionStudentSearch')?.value||'')" style="font-size:12px;color:var(--text-2);cursor:pointer;padding:6px 0">同组其他专业（选修）· ${els.length} 人 ${open?'▾':'▸'}</div>`+
        (open?`<div style="font-size:10px;color:var(--text-3);margin-bottom:6px">只点来了的人，没来的不用点（不算缺席）</div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;max-height:28vh;overflow-y:auto">${shown.length?shown.map(s=>`<button onclick="attMark('${s.id}')" style="font-family:'Noto Serif SC',serif;font-size:13px;font-weight:600;padding:9px 4px;border:1px dashed var(--border);border-radius:8px;background:var(--surface);cursor:pointer;color:var(--text)">${s.name}<span style="display:block;font-size:9px;font-weight:400;color:var(--text-3)">${MAJORS[s.major]||s.major||''}</span></button>`).join(''):`<div style="grid-column:1/-1;font-size:12px;color:var(--text-3);padding:10px;text-align:center">${kw?'无匹配':'没有更多了'}</div>`}</div>`:'')+`</div>`;
    }
  }
  const area=document.getElementById('att_marked_area');
  if(area){
    const groups={};
    marked.forEach(s=>{const st=sessionEdits[s.id].attendance_status;(groups[st]=groups[st]||[]).push(s);});
    const order=['offline','online','offline_late','online_late','leave','replay'];
    const keys=Object.keys(groups).sort((a,b)=>order.indexOf(a)-order.indexOf(b));
    area.innerHTML=`<div style="font-size:11px;color:var(--text-3);margin-bottom:8px">已点 ${marked.length} · 未点 ${unmarked.length}（将记为缺席）</div>`+
      (keys.map(st=>{const info=attStatusFull(st);
        return `<div style="margin-bottom:8px"><span style="font-size:11px;font-weight:600;color:${info.c}">${info.t}（${groups[st].length}）</span>
          <span style="display:inline-flex;flex-wrap:wrap;gap:6px;margin-left:8px">${groups[st].map(s=>`
            <span onclick="attUnmark('${s.id}')" title="点击撤回" style="font-size:12px;padding:3px 10px;border-radius:12px;background:var(--bg);border:1px solid ${info.c};color:${info.c};cursor:pointer">${s.name}${s._nonMember?'（非成员）':''}${s._elective?'（选修）':''} ✕</span>`).join('')}</span></div>`;
      }).join('')||'<div style="font-size:11px;color:var(--text-3)">还没点名</div>');
  }
}

async function adminBatchDownloadCourse(courseId) {
  const sessions = cachedSessions.filter(s => s.course_id === courseId && s.homework_enabled)
    .sort((a, b) => String(a.session_date).localeCompare(String(b.session_date)));
  if (!sessions.length) { alert('该课程暂无布置作业的课次'); return; }
  try {
    const ids = sessions.map(s => `"${s.id}"`).join(',');
    const subs = await sb(`/rest/v1/homework_submissions?session_id=in.(${ids})&select=*&order=session_date.asc,student_name.asc`);
    if (!subs || !subs.length) { alert('该课程暂无学生提交的作业'); return; }
    const course = cachedCourses.find(c => c.id === courseId) || {};
    const w = window.open('', '_blank');
    if (!w) { alert('浏览器拦截了新窗口，请允许弹出后重试'); return; }
    const body = subs.map(sub => {
      const s = sessions.find(x => x.id === sub.session_id) || {};
      return `<div class="paper" style="page-break-after:always">${admHwPaper(s, sub, true)}</div>`;
    }).join('');
    w.document.write(`<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>${course.name || ''}_全部作业</title>
<style>body{font-family:'Noto Serif SC','Hiragino Sans GB',serif;background:#fff;margin:0;padding:24px;color:#1a1814}
@media print{.noprint{display:none!important}body{padding:0}}.paper{max-width:820px;margin:0 auto 40px}</style></head><body>
<div class="noprint" style="text-align:right;margin-bottom:12px">
  <span style="font-size:12px;color:#666;margin-right:10px">${course.name || ''}　共 ${subs.length} 份</span>
  <button onclick="window.print()" style="font-size:13px;padding:8px 20px;cursor:pointer">🖨 打印 / 保存为 PDF</button>
</div>${body}</body></html>`);
    w.document.close();
  } catch (e) { alert('导出失败：' + e.message); }
}


// 休讲的回次：不记出席（与 student/study.js 同一个判断）
const attIsCancelled = s => !!(s && (s.is_cancelled || s.session_title === '休讲'));
async function attClearCancelledRecords(sessionId) {
  const n = cachedSessionRecords.filter(r => r.session_id === sessionId).length;
  if (!n) return;
  if (!confirm(`这一回是休讲，确定清除这 ${n} 条出席记录？清除后不能恢复。`)) return;
  try {
    await sb(`/rest/v1/session_records?session_id=eq.${encodeURIComponent(sessionId)}`, 'DELETE');
    cachedSessionRecords = cachedSessionRecords.filter(r => r.session_id !== sessionId);
    renderAttendancePage(document.getElementById('mainContent'));
  } catch (e) { alert('清除失败：' + e.message); }
}

async function deleteSession(sessionId) {
  if (!confirm('确定删除这个课次？')) return;
  try {
    await sb(`/rest/v1/course_sessions?id=eq.${sessionId}`, 'DELETE');
    cachedSessions = cachedSessions.filter(s => s.id !== sessionId);
    renderAttendancePage(document.getElementById('mainContent'));
  } catch(e) { alert('删除失败：' + e.message); }
}


async function toggleCourseHomework(courseId, enable) {
  try {
    // 해당 코스의 모든 세션 일괄 업데이트
    await sb(`/rest/v1/course_sessions?course_id=eq.${courseId}`, 'PATCH', { homework_enabled: enable });
    // 课程表也同步
    await sb(`/rest/v1/courses?id=eq.${courseId}`, 'PATCH', { homework_enabled: enable }).catch(() => {});
    // 로컬 캐시 업데이트
    cachedSessions.forEach(s => { if (s.course_id === courseId) s.homework_enabled = enable; });
    renderAttendancePage(document.getElementById('mainContent'));
  } catch(e) { alert('操作失败：' + e.message); }
}


async function toggleHomeworkEnabled(sessionId, current) {
  const newVal = !current;
  try {
    await sb(`/rest/v1/course_sessions?id=eq.${sessionId}`, 'PATCH', { homework_enabled: newVal });
    const s = cachedSessions.find(x => x.id === sessionId);
    if (s) s.homework_enabled = newVal;
    renderAttendancePage(document.getElementById('mainContent'));
  } catch(e) { alert('操作失败：' + e.message); }
}


async function saveSessionRecords(){
  const sessionId=document.getElementById('sessionModalId').value;
  const session=cachedSessions.find(s=>s.id===sessionId);
  if(!session) return;
  const students=(_currentSessionId===sessionId)?_currentSessionStudents.concat(_currentSessionElectives,_currentSessionPre):attMembers(session.course_id, session.major);
  const btn=document.querySelector('#sessionModal .btn-primary');
  btn.textContent='保存中…';btn.disabled=true;
  try{
    for(const s of students){
      const edit=sessionEdits[s.id];
      if(!edit) continue;
      const existing=cachedSessionRecords.find(r=>r.session_id===sessionId&&r.student_id===s.id);
      if(s._elective&&!edit.attendance_status){   // 选修：没来的人不建记录；撤回已点的就删掉记录
        if(existing){
          await sb(`/rest/v1/session_records?id=eq.${existing.id}`,'DELETE');
          cachedSessionRecords=cachedSessionRecords.filter(r=>r.id!==existing.id);
        }
        continue;
      }
      const data={
        session_id:sessionId,
        course_name:session.course_name,
        session_date:session.session_date,
        student_id:s.id,
        student_name:s.name,
        major:s.major,
        student_mode:edit.student_mode||'offline',
        attendance_status:edit.attendance_status||'', // empty = absent
        homework_submitted:edit.homework_submitted||false,
      };
      if(existing){
        await sb(`/rest/v1/session_records?id=eq.${existing.id}`,'PATCH',data);
        Object.assign(existing,data);
      } else {
        data.id=`r-${Date.now()}-${Math.random().toString(36).slice(2,5)}`;
        const res=await sb('/rest/v1/session_records','POST',[data]);
        cachedSessionRecords.push(Array.isArray(res)?res[0]:data);
      }
    }
    btn.textContent='✓ 已保存';
    setTimeout(()=>{btn.textContent='保存全部';btn.disabled=false},1500);
    renderAttendancePage(document.getElementById('mainContent'));
  }catch(e){alert('保存失败：'+e.message);btn.textContent='保存全部';btn.disabled=false}
}

// ── Student detail ──
function openStudentAttModal(studentId){
  const s=cachedStudents.find(x=>x.id===studentId);
  if(!s) return;
  document.getElementById('studentAttTitle').textContent=s.name+' · 出席记录';
  document.getElementById('studentAttSub').textContent=`${MAJORS[s.major]||s.major||''}`;
  const allRecs=cachedSessionRecords.filter(r=>r.student_id===studentId).sort((a,b)=>a.session_date?.localeCompare(b.session_date));
  const recs=allRecs.filter(r=>sessionCountsFor(s,r.session_date)||attPresent(r.attendance_status));   // 报名前没出席的记录不显示、不算
  const need=allRecs.filter(r=>sessionCountsFor(s,r.session_date)).length;   // 分母只算报名后的课次
  const present=recs.filter(r=>attPresent(r.attendance_status)).length;
  const lateN=recs.filter(r=>attIsLate(r.attendance_status)).length;
  const hwSubmit=recs.filter(r=>r.homework_submitted).length;
  document.getElementById('studentAttBody').innerHTML=`
    <div style="display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap">
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:3px;padding:8px 14px;font-size:12px">出席 <strong style="color:var(--ok)">${present}/${need}</strong>${lateN?` <span style="font-size:11px;color:#b8860b">迟到 ${lateN}</span>`:''}</div>
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:3px;padding:8px 14px;font-size:12px">出席率 <strong style="color:${need&&present/need>=0.8?'var(--ok)':'var(--warn)'}">${need?Math.min(100,Math.round(present/need*100))+'%':'—'}</strong></div>
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:3px;padding:8px 14px;font-size:12px">作业提交 <strong>${hwSubmit}/${need}</strong></div>
    </div>
    ${recs.length?`<div class="table-scroll"><table class="student-table" style="min-width:600px">
      <thead><tr><th>课程</th><th>日期</th><th>单回</th><th>方式</th><th>出席状态</th><th>作业</th></tr></thead>
      <tbody>
        ${recs.map(r=>`<tr>
          <td style="font-size:11px;max-width:160px">${r.course_name||''}</td>
          <td style="font-size:11px">${r.session_date||''}</td>
          <td style="font-size:11px;color:var(--text-3)">${cachedSessions.find(s=>s.id===r.session_id)?.session_title||'—'}</td>
          <td style="font-size:11px">${r.student_mode==='online'?'线上':'线下'}</td>
          <td style="font-size:11px;color:${attStatusColor(r.attendance_status)}">${attStatusLabel(r.attendance_status)}</td>
          <td style="font-size:11px;color:${r.homework_submitted?'var(--ok)':'var(--text-3)'}">${r.homework_submitted?'✓ 已提交':'—'}</td>
        </tr>`).join('')}
      </tbody>
    </table></div>`:'<div class="empty">暂无记录</div>'}`;
  document.getElementById('studentAttModal').classList.add('open');
}

// ══ 出席状况视图：学生 × 课次 矩阵，一眼看谁缺席、谁没交作业 ══
function renderAttStatusView(sessions, courses){
  const byCourse={};
  sessions.forEach(s=>{ (byCourse[s.course_id]=byCourse[s.course_id]||[]).push(s) });
  return Object.entries(byCourse).map(([cid,sess])=>{
    const course=courses.find(c=>c.id===cid)||{name:sess[0]?.course_name||''};
    const color=courseColor(course.name);
    const members=attMembers(cid, sess[0]?.major).sort((a,b)=>(a.name||'').localeCompare(b.name||''));
    const sessIds=new Set(sess.map(s=>s.id));
    const elIds=courseAttMode(course)==='open'?attElectives(cid, sess[0]?.major).map(x=>x.id):[];
    const students=members.concat(attNonMembersWithRecords(cachedSessionRecords.filter(r=>sessIds.has(r.session_id)), members, elIds));
    if(!students.length&&courseAttMode(course)!=='open') return '';
    const hwSess=sess.filter(s=>s.homework_enabled&&!attIsCancelled(s));
    const isOpen=courseAttMode(course)==='open';
    // 每节课有没有人被点过名（全班都没记录 = 老师未点名，不进出席率分母）；记录按 课次|学生 建索引
    const attTaken={}, recIdx={};
    cachedSessionRecords.forEach(r=>{ if(!sessIds.has(r.session_id)) return; if(r.attendance_status!=null) attTaken[r.session_id]=true; if(r.student_id) recIdx[r.session_id+'|'+r.student_id]=r; recIdx[r.session_id+'|n:'+r.student_name]=recIdx[r.session_id+'|n:'+r.student_name]||r; });
    const head=`<thead><tr>
          <th style="width:110px;position:sticky;left:0;background:var(--bg);z-index:1">学生</th>
          ${sess.map(s=>{const f=fmtSessionDate(s.session_date);const untk=!attIsCancelled(s)&&s.session_date<jstToday()&&!attTaken[s.id];const fut=!attIsCancelled(s)&&attSessionFuture(s.session_date,!!attTaken[s.id]);return `<th style="width:56px;text-align:center;font-size:10px${fut?';color:var(--text-3);font-weight:400;background:var(--bg)':''}" title="第${s.session_number}回 ${s.session_title||''}${untk?'（全班都没有记录，老师未点名，不计入出席率）':''}${fut?'（未上课）':''}">${f.short}${fut?'<div style="font-size:8px;color:var(--text-3);font-weight:400">未上</div>':''}${untk?'<div style="font-size:8px;color:var(--text-3);font-weight:400">未点名</div>':''}${s.homework_enabled?'<div style="font-size:8px;color:var(--accent)">📝</div>':''}</th>`}).join('')}
          @@RATE@@
          ${hwSess.length?'<th style="width:64px;text-align:center;font-size:10px">交作业</th>':''}
        </tr></thead>`;
    // elective=true：选修学生，只显示来了的 ✓，不显示 ✗，最后一列「出席 x 回」
    const table=(list,elective)=>`<div class="table-scroll"><table class="student-table" style="margin:0">
        ${head.replace('@@RATE@@',`<th style="width:64px;text-align:center;font-size:10px">${elective?'出席':'出席率'}</th>`)}
        <tbody>
          ${list.map(stu=>{
            let att=0, hw=0, hwNeed=0;
            const startD=studentStartDate(stu);
            // 出席率口径只此一处：shared/monthly-report.js 的 attStatCalc（未记录算没出席、请假不进分母、报名前不计、没点名的课不计）
            const stat=attStatCalc(stu,sess.map(s=>({date:s.session_date,cancelled:attIsCancelled(s),rec:recIdx[s.id+'|'+stu.id]||recIdx[s.id+'|n:'+stu.name]||null,taken:!!attTaken[s.id]})));
            const cells=sess.map((s,i)=>{
              if(attIsCancelled(s)) return `<td style="text-align:center;font-size:10px;color:var(--text-3)" title="休讲 · 不记出席">休讲</td>`;
              const r=recIdx[s.id+'|'+stu.id]||recIdx[s.id+'|n:'+stu.name]||null;
              const submitted=!!(attHwSubs[s.id]&&attHwSubs[s.id].has(stu.name));
              const mk=stat.marks[i];
              const applies=elective||mk!=='pre';   // 起算日之前的课次对这个学生不适用
              if(applies&&s.homework_enabled) hwNeed++;
              if(r&&attPresent(r.attendance_status)) att++;
              if(submitted) hw++;
              if(!elective&&mk==='pre'){
                return `<td style="text-align:center;font-size:12px" title="报名前（${startD} 起算）${submitted?' · 已交作业':''}"><span style="color:#bbb">·</span>${submitted?'<span style="font-size:8px;color:var(--accent)">📝</span>':''}</td>`;
              }
              if(mk==='future'||(elective&&attSessionFuture(s.session_date,!!attTaken[s.id]))){
                return `<td style="text-align:center;font-size:12px;background:var(--bg)" title="未上课"><span style="color:#ccc">○</span></td>`;
              }
              const mark=elective?(!r||!attPresent(r.attendance_status)?'':attIsLate(r.attendance_status)?'<span style="color:#b8860b">迟</span>':'<span style="color:var(--ok)">✓</span>')
                : mk==='late'?'<span style="color:#b8860b">迟</span>'
                : mk==='ok'?'<span style="color:var(--ok)">✓</span>'
                : mk==='leave'?'<span style="color:var(--text-2)">假</span>'
                : mk==='absent'?'<span style="color:var(--danger)">✗</span>'
                : '<span style="color:var(--text-3)">—</span>';
              return `<td style="text-align:center;font-size:12px" title="${r&&r.attendance_status!=null?attStatusLabel(r.attendance_status):'未记录'}${submitted?' · 已交作业':''}">${mark}${submitted?'<span style="font-size:8px;color:var(--accent)">📝</span>':''}</td>`;
            }).join('');
            const rate=stat.rate;
            const rateTip=`应到 ${stat.should} · 出席 ${stat.present} · 迟到 ${stat.late} · 缺席 ${stat.absent} · 请假 ${stat.leave} · 未记录 ${stat.none}${stat.untaken?' · 未点名 '+stat.untaken+' 回':''}`;
            const sgn=elective?'':signupNote(stu,sess[0]&&sess[0].session_date);
            return `<tr>
              <td style="font-size:11px;font-weight:600;position:sticky;left:0;background:var(--surface)"><span onclick="attOpenStudentDetail('${stu.id}')" style="cursor:pointer;text-decoration:underline dotted;text-underline-offset:2px" title="点开看这个学生整期出席">${stu.name}</span>${sgn?`<span style="font-size:9px;font-weight:400;color:var(--text-3);margin-left:4px">${sgn}</span>`:''}${stu._nonMember?'<span style="font-size:9px;font-weight:400;color:var(--text-3);margin-left:4px">非成员</span>':''}${elective?`<span style="font-size:9px;font-weight:400;color:var(--text-3);margin-left:4px">${MAJORS[stu.major]||stu.major||''}</span>`:''}</td>
              ${cells}
              ${elective?`<td style="text-align:center;font-size:11px;color:${att?'var(--ok)':'var(--text-3)'}">${att?'出席 '+att+' 回':'—'}</td>`
                :`<td title="${rateTip}" style="text-align:center;font-size:11px;color:${rate==null?'var(--text-3)':rate>=80?'var(--ok)':rate>=60?'var(--warn)':'var(--danger)'}">${rate==null?'—':rate+'%'}</td>`}
              ${hwSess.length?`<td style="text-align:center;font-size:11px;color:${hw>=hwNeed?'var(--ok)':hw?'var(--warn)':'var(--text-3)'}">${Math.min(hw,hwNeed)}/${hwNeed}</td>`:''}
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>`;
    const sub=t=>`<div style="padding:7px 14px;font-size:11px;font-weight:600;color:var(--text-2);background:var(--bg);border-top:1px solid var(--border-light);border-bottom:1px solid var(--border-light)">${t}</div>`;
    let body;
    if(!isOpen) body=table(students,false);
    else{
      const elAll=attElectives(cid, sess[0]?.major).sort((a,b)=>(a.name||'').localeCompare(b.name||''));
      const came=new Set(cachedSessionRecords.filter(r=>sessIds.has(r.session_id)&&attPresent(r.attendance_status)).map(r=>String(r.student_id)));
      const elCame=elAll.filter(x=>came.has(String(x.id)));
      const showAll=!!attElAllOpen[cid];
      const elShown=showAll?elAll:elCame;
      body=sub(`必修学生（${students.length} 人）`)+(students.length?table(students,false):'<div style="padding:10px 14px;font-size:11px;color:var(--text-3)">没有必修学生</div>')
        +sub(`选修学生（${elCame.length} 人来过${showAll?`，共列 ${elAll.length} 人`:''}）`)
        +(elShown.length?table(elShown,true):'<div style="padding:10px 14px;font-size:11px;color:var(--text-3)">还没有选修学生来过</div>')
        +(elAll.length>elCame.length||showAll?`<div onclick="attToggleElAll('${cid}')" style="padding:8px 14px;font-size:11px;color:var(--accent);cursor:pointer">${showAll?'收起，只看来过的':`显示全部同组学生（${elAll.length} 人）`}</div>`:'');
    }
    return `<div style="margin-bottom:18px;background:var(--surface);border:1px solid var(--border);border-radius:4px;overflow:hidden">
      <div style="background:${color.bg};color:${color.text};padding:8px 14px;font-size:12px;font-weight:600;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px">
        <span>${course.name}</span>
        <span style="font-size:10px;opacity:.75">${sess.filter(x=>!attIsCancelled(x)).length}回 · ${isOpen?'必修 '+members.length+' 人':members.length+'人'}　✓出席 迟=迟到(算出席) 假=请假 ✗缺席 —未记录 ○=未上课 ·报名前 · 📝已交作业</span>
      </div>
      ${body}
    </div>`;
  }).join('')||'<div class="empty" style="padding:36px">该范围内没有可显示的学生</div>';
}
