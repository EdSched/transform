// ══════════════════════════════════
// BOOKING PAGE
// ══════════════════════════════════
let bkSection='regular'; // 'regular' | 'vip'
let slotFilterTeacher=''; // 时间槽按填写人筛选
let slotFilterPurpose=''; // 时间槽按用途筛选(''/attendance/interview)

// 预约 → 学生档案：有 student_id 按 id 找；专业以档案为准，没有 student_id 时才用 bookings.major
function bkStudentOf(b){ return (b&&b.student_id)?((cachedStudents||[]).find(s=>s.id===b.student_id)||null):null; }
function bkRealMajor(b){ const s=bkStudentOf(b); return (s&&s.major)||(b&&b.major)||''; }
// 视角判断：还没认领、major 仍是分组代码（shakai_group）的预约，组内任一成员在视角内就显示
function bkMajorInView(m){
  if(isMajorGroup(m)) return majorInCurrentView(m)||groupMajors(m).some(x=>majorInCurrentView(x));
  return majorInCurrentView(m);
}
// 专业筛选：选分组（如「社会人文」）时，组内成员 + 分组代码本身（未认领的社会人文链接预约）都能筛出来
function bkMajorMatch(m,f){ return f==='all'||expandMajorFilter(f).includes(m); }
function bkIsAdmin(){ return typeof ACCESS_KEY==='undefined'||!ACCESS_KEY||!!ACCESS_KEY.is_admin; }

// 待填写面谈记录：没完成面谈，或已完成但没填记录（规则统一在 shared/payroll-core.js）
function bkIvTeacher(b){ const slot=cachedSlots.find(s=>s.id===b.slot_id); return b.assigned_teacher||slot?.teacher_name||''; }
function bkIvPendOf(b){ return buildInterviewPending([b],bkIvTeacher(b),cachedSlots,cachedStudents,{noScope:true})[0]||null; }
function bkIvCopyOne(id){
  const b=cachedBookings.find(x=>x.id===id); const p=b&&bkIvPendOf(b); if(!p) return;
  interviewRemindCopy(interviewRemindText(bkIvTeacher(b),[p]));
}
function bkIvBatch(ids){
  const by={};
  ids.forEach(id=>{ const b=cachedBookings.find(x=>x.id===id); const p=b&&bkIvPendOf(b); if(p){ const t=bkIvTeacher(b)||'（未分配老师）'; (by[t]=by[t]||[]).push(p); } });
  interviewRemindDialog(Object.keys(by).map(t=>({teacher:t,list:by[t].sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time))})));
}
function renderBookingPage(mc){
  if(bkSection==='vip'){ renderVipBookingPage(mc); return; }
  if(bkSection==='unlinked'){ if(bkIsAdmin()){ renderUnlinkedBookingPage(mc); return; } bkSection='regular'; }
  const ym=`${bkYear}-${String(bkMonth+1).padStart(2,'0')}`;
  // 视角过滤（跟随链接）：非总览时，按学生真实专业判断是否属于当前领域/专业
  const base=cachedBookings.filter(b=>b.slot_date&&interviewListYm(b)===ym&&b.type!=='vip'&&bkMajorInView(bkRealMajor(b)));
  const total=base.length; // 当月·本视角预约总数（不受下方筛选影响）
  const cnt={}; base.forEach(b=>{ const k=interviewState(b); cnt[k]=(cnt[k]||0)+1; });
  if(bkStat===null) bkStat=cnt.pending?'pending':cnt.need_record?'need_record':'';
  const teachers=[...new Set(base.map(bkIvTeacher).filter(Boolean))].sort();
  if(bkTeacher&&!teachers.includes(bkTeacher)) bkTeacher='';
  bkBase=base;
  mc.innerHTML=`
  <div class="page-header">
    <div class="section-title">预约管理</div>
    <div style="display:flex;align-items:center;gap:12px">
      ${bkmBtnHtml('daily')}
      <div class="month-nav">
        <button onclick="bkMonthShift(-1)">‹</button>
        <div class="month-display">${bkYear}·${String(bkMonth+1).padStart(2,'0')}</div>
        <button onclick="bkMonthShift(1)">›</button>
      </div>
    </div>
  </div>
  <div class="btn-group" style="margin-bottom:10px">
    <button class="${bkSection==='regular'?'active':''}" onclick="setBkSection('regular')">面谈预约</button>
    <button class="${bkSection==='vip'?'active':''}" onclick="setBkSection('vip')">VIP预约</button>
    ${bkIsAdmin()?`<button class="${bkSection==='unlinked'?'active':''}" onclick="setBkSection('unlinked')">未关联记录</button>`:''}
  </div>
  ${bkVipFlowHtml()}${bkProxyAllHtml()}${bkBfReviewHtml()}
  <div class="export-bar">
    <div style="font-size:12px;color:var(--text-3)">当月 <strong style="color:var(--text)">${total}</strong> 条预约</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn btn-outline btn-sm" onclick="toggleStudentLinks()">🔗 学生链接</button>
      <button class="btn btn-outline btn-sm" onclick="exportAllFiles()">📦 批量导出全部文件</button>
      <button class="btn btn-danger btn-sm" onclick="clearCancelledBookings()">清空已取消</button>
      <button class="btn btn-outline btn-sm" onclick="exportExcel()">↓ 导出 Excel</button>
    </div>
  </div>
  <div id="studentLinksPanel" style="display:none;background:var(--bg);border:1px solid var(--border);border-radius:3px;padding:12px 14px;margin-bottom:10px">
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
      <button class="btn btn-outline btn-sm" onclick="bkCopyLink('https://edsched.github.io/transform/student/study.html','已复制学习页面链接')">📋 复制学习页面链接（已有查询码的学生通用）</button>
      <span style="font-size:10px;color:var(--text-3)">专业链接只给第一次面谈的新同学用</span>
    </div>
    <div style="font-size:11px;font-weight:600;color:var(--text-2);margin-bottom:6px">新同学预约链接（点专业复制）</div>
    ${bkLinkGroups().map(g=>`<div style="display:flex;align-items:baseline;gap:8px;margin-bottom:6px">
      <span style="font-size:10px;color:var(--text-3);white-space:nowrap;min-width:64px">${g.domain}</span>
      <div style="display:flex;flex-wrap:wrap;gap:5px">${chipFold(g.keys.map(k=>({on:false,html:`<div class="filter-chip" style="margin:0" onclick="bkCopyLink('https://edsched.github.io/transform/student/?major=${k}','已复制「${majorLabel(k)}」预约链接')">${majorLabel(k)}</div>`})))}</div>
    </div>`).join('')}
  </div>
  <input id="bkSearch" value="${bkSelfEsc(bkQ)}" placeholder="搜索学生、老师" oninput="bkSetQ(this.value)" style="width:100%;box-sizing:border-box;font-size:12px;padding:7px 10px;border:1px solid var(--border);border-radius:3px;font-family:inherit;margin-bottom:10px">
  <div class="filter-row">
    ${BK_STATS.map(([k,l])=>`<div class="filter-chip${bkStat===k?' active':''}" ${k==='need_record'&&cnt.need_record&&bkStat!==k?'style="background:#fff3cd;border-color:#d9a400;color:#7a5b00"':''} onclick="setBkStat('${k}')">${l} ${k==='all'?total:(cnt[k]||0)}</div>`).join('')}
  </div>
  <div class="filter-row" id="majorFilterRow">
    ${chipFold(majorFilterKeys({includeAll:true}).map((m,i)=>({on:bkMajor===m,html:`<div class="filter-chip${bkMajor===m?' active':''}" onclick="setBkMajor('${m}')">${i===0?'全部专业':majorLabel(m)}</div>`})))}
  </div>
  <div class="filter-row">
    ${['all','daily','plan','mock'].map((t,i)=>`<div class="filter-chip${bkType===t?' active':''}" onclick="setBkType('${t}')">${['所有类型','日常学习','计划书','模拟面试'][i]}</div>`).join('')}
  </div>
  ${teachers.length?`<div class="filter-row">${chipFold([{on:!bkTeacher,html:`<div class="filter-chip${!bkTeacher?' active':''}" onclick="setBkTeacher('')">所有老师</div>`}].concat(teachers.map(t=>({on:bkTeacher===t,html:`<div class="filter-chip${bkTeacher===t?' active':''}" onclick="setBkTeacher('${encodeURIComponent(t)}')">${bkSelfEsc(t)}</div>`}))))}</div>`:''}
  <div id="bkList">${bkListHtml()}</div>`;
}

// ── 面谈预约列表：一行一条，点一行展开详情 ──
const BK_STATS=[['all','全部'],['pending','待确认'],['confirmed','已确认'],['need_record','待补记录'],['done','已完成'],['cancelled','已取消']];
let bkStat=null, bkTeacher='', bkQ='', bkShown=LIST_PAGE, bkBase=[];
const bkOpen={};
function bkWd(d){ const x=new Date(d+'T12:00:00'); return isNaN(x)?'':'周'+'日一二三四五六'[x.getDay()]; }
function bkMatch(b){
  if(bkStat&&bkStat!=='all'&&interviewState(b)!==bkStat) return false;
  if(bkType!=='all'&&b.type!==bkType) return false;
  if(bkMajor!=='all'&&!bkMajorMatch(bkRealMajor(b),bkMajor)) return false;
  if(bkTeacher&&bkIvTeacher(b)!==bkTeacher) return false;
  const q=bkQ.trim().toLowerCase();
  if(q&&!((b.name||'')+' '+bkIvTeacher(b)).toLowerCase().includes(q)) return false;
  return true;
}
function bkListHtml(){
  if(!bkStat&&bkType==='all'&&bkMajor==='all'&&!bkTeacher&&!bkQ.trim()) return '<div class="empty" style="color:var(--text-3)">点上面的状态、筛选，或者搜索，查看记录</div>';
  const list=bkBase.filter(bkMatch);
  const asc=['need_record','pending','confirmed'].includes(bkStat);   // 待处理的最久 / 最近的在上面；已完成、已取消、全部最新在上面
  const key=b=>(b.slot_date||'')+' '+String(b.slot_time_range||'').split(/[–\-~～]/)[0].trim();
  list.sort((x,y)=>asc?key(x).localeCompare(key(y)):key(y).localeCompare(key(x)));
  const shown=list.slice(0,bkShown);
  return `${bkStat==='need_record'&&list.length?`<div style="margin-bottom:10px"><button class="btn btn-outline btn-sm" onclick='bkIvBatch(${JSON.stringify(list.map(b=>b.id)).replace(/'/g,"&#39;")})'>批量生成提醒文字</button><span style="font-size:10px;color:var(--text-3);margin-left:8px">当前筛选下 ${list.length} 条，按老师分组</span></div>`:''}
  <div class="bkl">${shown.length?shown.map(bkRowHtml).join(''):'<div class="empty">暂无预约记录</div>'}</div>
  ${list.length>bkShown?`<div onclick="bkMore()" style="text-align:center;font-size:11px;color:var(--accent);cursor:pointer;padding:10px">加载更多（还有 ${list.length-bkShown} 条）</div>`:''}`;
}
function bkRowHtml(b){
  const st=interviewState(b), open=!!bkOpen[b.id], hasRec=payrollHasRecord(b);
  const tn=bkIvTeacher(b), dm=MAJORS[bkRealMajor(b)]||bkRealMajor(b)||'';
  const id=b.id, stop='event.stopPropagation();';
  const tagColor={pending:'#b8860b',confirmed:'var(--ok,#2e7d4f)',need_record:'#7a5b00',done:'var(--accent)',cancelled:'var(--text-3)',old:'var(--text-3)'}[st];
  const tagBg=st==='need_record'?'background:#fff3cd;':'';
  const tag=`<span style="${tagBg}color:${tagColor};font-size:10px;padding:1px 6px;border-radius:2px;border:1px solid ${tagColor};white-space:nowrap">${INTERVIEW_STATE_LABEL[st]}</span>${st==='need_record'?`<div style="font-size:10px;color:#7a5b00;margin-top:2px">${interviewNeedReason(b)}</div>`:''}`;
  let act='';
  if(st==='pending') act=`<button class="btn btn-success btn-sm" onclick="${stop}confirmBooking('${id}')">✓ 确认</button>`;
  else if((st==='confirmed'||st==='need_record')&&interviewCanFinish(b)) act=`<button class="btn btn-success btn-sm" onclick="${stop}openRecord('${id}')">完成・填记录</button>`;
  else if(st==='done') act=`<button class="btn btn-outline btn-sm" onclick="${stop}openRecord('${id}')">查看记录</button>`;
  if(st==='need_record') act+=`<button class="btn btn-outline btn-sm" style="font-size:10px;padding:1px 7px;margin-left:6px" onclick="${stop}bkIvCopyOne('${id}')">复制提醒</button>`;
  const dt=b.slot_date||'';
  return `<div class="bkl-item">
    <div class="bkl-row${st==='need_record'?' need':''}${st==='cancelled'||st==='old'?' dim':''}" onclick="bkToggle('${id}')">
      <div class="bkl-d"><b>${dt.slice(5).replace('-','/')}</b> ${bkWd(dt)}<div style="color:var(--text-3);font-size:11px">${bkSelfEsc(b.slot_time_range||'')}</div>${interviewLateNote(b)?`<div style="color:var(--text-3);font-size:10px">${bkSelfEsc(interviewLateNote(b))}</div>`:''}</div>
      <div class="bkl-s"><b>${bkSelfEsc(b.name||'')}</b> <span style="font-size:11px;color:var(--text-3)">${bkSelfEsc(dm)}</span>${!b.student_id?'<span style="font-size:10px;color:var(--warn);border:1px solid var(--warn);border-radius:2px;padding:0 5px;margin-left:6px">未建档</span>':''}</div>
      <div class="bkl-ty"><span class="tag ${typeTag(b.type)}">${typeLabel(b.type)}</span></div>
      <div class="bkl-te">${tn?bkSelfEsc(tn):'<span style="color:var(--danger)">未关联老师</span>'}</div>
      <div class="bkl-st">${tag}</div>
      <div class="bkl-ac">${act}</div>
    </div>
    ${open?`<div class="bkl-detail">${renderBookingDetail(b,hasRec)}</div>`:''}
  </div>`;
}
function bkDrawList(){ const el=document.getElementById('bkList'); if(el) el.innerHTML=bkListHtml(); }
function bkToggle(id){ if(bkOpen[id]) delete bkOpen[id]; else bkOpen[id]=true; bkDrawList(); }
function bkMore(){ bkShown+=LIST_PAGE; bkDrawList(); }
function bkSetQ(v){ bkQ=v; bkShown=LIST_PAGE; bkDrawList(); }
function bkRedraw(){ bkShown=LIST_PAGE; renderBookingPage(document.getElementById('mainContent')); }
function setBkStat(k){ bkStat=(bkStat===k&&k!=='all')?'':k; bkRedraw(); }
function setBkTeacher(t){ bkTeacher=t?decodeURIComponent(t):''; bkRedraw(); }

// ── VIP 预约（老师 / 学生谁发起都行，另一方确认就成立）：教务只是知情和兜底 ──
// 1) 新成立的课：只看（默认近 7 天），不需要任何操作；2) 待确认：还没成立的，按「已经等了多久」排序，可以代确认 / 取消 / 调整 / 复制提醒文字
// 教务代确认时写 ok_by_admin，并在 messages 里留一条记录；教务代约教室同样走总务批准（排课「预约批准」）
let bkFlowPendOpen=false, bkFlowNewOpen=false, bkFlowDays=7;
function bkSelfInScope(b){
  const st=bkStudentOf(b);
  if(st&&typeof scopeStudent==='function') return scopeStudent(st);
  return bkMajorInView(bkRealMajor(b));
}
function bkSelfWho(){ return (typeof ADMIN_EMAIL!=='undefined'&&ADMIN_EMAIL)||(ACCESS_KEY&&ACCESS_KEY._asTeacher&&ACCESS_KEY._asTeacher.name)||'教务'; }
function bkSelfEsc(v){ return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
// 老师 / 学生发起的 VIP 预约（时间槽预约、老师补录不在这里）
function bkFlowAll(){ return (cachedBookings||[]).filter(b=>b.type==='vip'&&!b.teacher_backfill&&['teacher','student'].includes(vipInitiator(b))&&bkSelfInScope(b)); }
function bkFlowCreatedAt(b){ return /^\d{10,}$/.test(String(b.id))?+b.id:(b.created_at?Date.parse(b.created_at):0); }
function bkFlowEstAt(b){
  const t=vipInitiator(b)==='teacher'?(b.student_ok_at||b.teacher_ok_at):(b.teacher_ok_at||b.admin_review_at);
  return t?Date.parse(t):bkFlowCreatedAt(b);
}
function bkFlowAgo(ms){ if(!ms) return '—'; const h=Math.max(0,Math.floor((Date.now()-ms)/36e5)); return h<1?'不到 1 小时':h<24?h+' 小时':Math.floor(h/24)+' 天'; }
const bkFlowBy=b=>vipInitiator(b)==='teacher'?'老师发起':'学生发起';
function bkFlowSince(b){ return bkFlowCreatedAt(b); }
function bkSelfPending(){ return bkFlowAll().filter(b=>['wait_student','wait_teacher','legacy_admin'].includes(vipBookingState(b).k)); }   // 管理端红点 / 待办用
function bkFlowRoom(b){ return (b.location||'').startsWith('offline')?(b.vip_room||'教室待安排'):'线上'; }
function bkVipFlowHtml(){
  const all=bkFlowAll();
  const pend=bkSelfPending().sort((a,b)=>bkFlowSince(a)-bkFlowSince(b));   // 等得最久的排最前
  const cutoff=Date.now()-bkFlowDays*864e5;
  const fresh=all.filter(b=>vipBookingState(b).k==='established'&&bkFlowEstAt(b)>=cutoff).sort((a,b)=>bkFlowEstAt(b)-bkFlowEstAt(a));
  if(!pend.length&&!fresh.length) return '';
  const rowCss='background:var(--surface);border:1px solid var(--border);border-radius:3px;padding:8px 10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap';
  const pendRows=bkFlowPendOpen?`<div style="margin-top:8px;display:flex;flex-direction:column;gap:6px">${pend.map(b=>{
    const stt=vipBookingState(b);
    const main=stt.k==='wait_student'?`<button class="btn btn-primary btn-sm" onclick="bkProxyStudent('${b.id}')">代学生确认</button>`
      :stt.k==='legacy_admin'?`<button class="btn btn-primary btn-sm" onclick="bkFlowConfirmLegacy('${b.id}')">确认成立</button>`
      :`<button class="btn btn-primary btn-sm" onclick="bkSelfApprove('${b.id}')">${(b.location||'').startsWith('offline')?'代老师确认并约教室':'代老师确认'}</button>`;
    return `<div style="${rowCss}">
      <div style="flex:1;min-width:220px;font-size:12px;line-height:1.7">
        <div><strong>${bkSelfEsc(b.name)}</strong> · 老师：${bkSelfEsc(b.assigned_teacher||'—')} · <span style="font-size:10px;color:var(--text-3)">${bkFlowBy(b)}</span> · <span style="color:var(--warn)">${stt.label}</span></div>
        <div>${bkSelfEsc(b.slot_date)} ${bkSelfEsc(b.slot_time_range||'')} · ${bkSelfEsc(locationLong(b.location)||'线上')}</div>
        <div style="font-size:10px;color:var(--text-3)">已经等了 ${bkFlowAgo(bkFlowSince(b))}</div>
      </div>
      ${main}
      <button class="btn btn-outline btn-sm" onclick="bkFlowCopy('${b.id}')">复制提醒文字</button>
      ${vipNoticeLogBtn(b)}
      <button class="btn btn-outline btn-sm" onclick="openAdminVipReschedule('${b.id}')">调整</button>
      <button class="btn btn-outline btn-sm" style="color:var(--danger);border-color:var(--danger)" onclick="bkSelfReject('${b.id}')">取消</button>
    </div>`;}).join('')}</div>`:'';
  const freshRows=bkFlowNewOpen?`<div style="margin-top:8px;display:flex;flex-direction:column;gap:6px">
    <div style="font-size:10px;color:var(--text-3)">只看，不需要操作。${[7,30].map(d=>`<span onclick="bkFlowDays=${d};renderBookingPage(document.getElementById('mainContent'))" style="cursor:pointer;margin-left:8px;${bkFlowDays===d?'color:var(--accent);font-weight:600':''}">近 ${d} 天</span>`).join('')}</div>
    ${fresh.length?fresh.map(b=>`<div style="${rowCss}"><div style="flex:1;min-width:220px;font-size:12px;line-height:1.7">
      <div><strong>${bkSelfEsc(b.name)}</strong> · 老师：${bkSelfEsc(b.assigned_teacher||'—')} · <span style="font-size:10px;color:var(--text-3)">${bkFlowBy(b)}</span></div>
      <div>${bkSelfEsc(b.slot_date)} ${bkSelfEsc(b.slot_time_range||'')} · ${bkSelfEsc(bkFlowRoom(b))}</div>
      <div style="font-size:10px;color:var(--text-3)">成立于 ${new Date(bkFlowEstAt(b)).toLocaleString('zh-CN',{hour12:false}).slice(0,16)}</div></div>${vipNoticeLogBtn(b)}</div>`).join(''):'<div style="font-size:11px;color:var(--text-3)">这段时间没有新成立的课</div>'}</div>`:'';
  return `${pend.length?`<div style="background:#fff8e1;border:1px solid #e6a817;border-radius:3px;padding:9px 12px;margin-bottom:10px">
    <div onclick="bkFlowPendOpen=!bkFlowPendOpen;renderBookingPage(document.getElementById('mainContent'))" style="cursor:pointer;font-size:12px;font-weight:600;color:#856404">VIP 预约待确认：${pend.length} 条（一方还没确认，可以代确认 / 取消 / 调整） ${bkFlowPendOpen?'▾':'→'}</div>${pendRows}</div>`:''}
  <div style="background:var(--bg);border:1px solid var(--border);border-radius:3px;padding:9px 12px;margin-bottom:10px">
    <div onclick="bkFlowNewOpen=!bkFlowNewOpen;renderBookingPage(document.getElementById('mainContent'))" style="cursor:pointer;font-size:12px;font-weight:600;color:var(--text-2)">新成立的 VIP 课：近 ${bkFlowDays} 天 ${fresh.length} 节 ${bkFlowNewOpen?'▾':'→'}</div>${freshRows}</div>`;
}
// 复制提醒文字：还在等学生 → 给学生的；还在等老师 → 给老师的
function bkFlowCopy(id){
  const b=cachedBookings.find(x=>x.id===id); if(!b) return;
  const t=vipBookingState(b).k==='wait_student'?vipStudentRemindText(b):vipTeacherRemindText(b,b.assigned_teacher);
  bkSelfCopyText(t);
}
// 代学生确认「要上这节课」（老师发起的）
async function bkProxyStudent(id){
  const b=cachedBookings.find(x=>x.id===id); if(!b) return;
  if(!confirm(`代 ${b.name} 确认这节课？\n${b.slot_date} ${b.slot_time_range||''}\n确认后这节课成立。`)) return;
  const who=bkSelfWho();
  const patch={student_ok:true,status:'confirmed',ok_by_admin:who,messages:[...(b.messages||[]),vipNoticeMsg(b,`【教务代确认】教务（${who}）已代学生确认 ${b.slot_date} ${b.slot_time_range||''} 的VIP课，这节课已成立，请按时上课。`,'admin_ok',{who:'学生',admin:who})]};
  try{
    const rows=await sb(`/rest/v1/bookings?id=eq.${encodeURIComponent(id)}`,'PATCH',patch);
    if(Array.isArray(rows)&&!rows.length) throw new Error('数据库没有允许修改这条预约（0 行被更新）');
    Object.assign(b,patch); renderBookingPage(document.getElementById('mainContent'));
    vipNoticeModal(b,'admin_ok',{who:'学生',admin:who},'已代学生确认，这节课成立了');
  }catch(e){ alert('操作失败：'+(/student_ok|ok_by_admin/.test(e.message||'')?'系统还没开通「VIP 自助预约」，请先执行 vip_self_booking_v2.sql':e.message)); }
}
// 旧的自主预约（老师已确认、当时要教务审批）：直接确认成立
async function bkFlowConfirmLegacy(id){
  const b=cachedBookings.find(x=>x.id===id); if(!b) return;
  if(!confirm(`确认 ${b.name} 的这节课成立？\n${b.slot_date} ${b.slot_time_range||''}`)) return;
  const who=bkSelfWho(), now=new Date().toISOString();
  const patch={status:'confirmed',admin_review:'approved',admin_review_by:who,admin_review_at:now,ok_by_admin:who,messages:[...(b.messages||[]),vipNoticeMsg(b,`【预约成立】教务（${who}）已确认 ${b.slot_date} ${b.slot_time_range||''} 的VIP课成立，请按时上课。`,'admin_ok',{who:'',admin:who})]};
  try{
    const rows=await sb(`/rest/v1/bookings?id=eq.${encodeURIComponent(id)}`,'PATCH',patch);
    if(Array.isArray(rows)&&!rows.length) throw new Error('数据库没有允许修改这条预约（0 行被更新）');
    Object.assign(b,patch); renderBookingPage(document.getElementById('mainContent'));
    vipNoticeModal(b,'admin_ok',{who:'',admin:who},'已确认，这节课成立了');
  }catch(e){ alert('操作失败：'+e.message); }
}

// ── 老师补录（课已上完）的教务确认：确认时才扣学生课时；不碰排课系统 ──
// 提交时 teacher_backfill=true、admin_review='pending'、status='pending'；确认 → approved + completed；退回 → rejected（status 仍 pending，老师改完重新提交）
let bkBfOpen=false;
const bkBfRating={};   // 待审核行里选的评价（chip）：bookingId → '满意'/'不满意'/''
function bkBfPending(){ return (cachedBookings||[]).filter(b=>b.teacher_backfill&&b.admin_review==='pending'&&bkSelfInScope(b)); }
function bkBfModeText(b){ return b.location==='online'?'线上':'线下'+(b.backfill_room_note?'・'+bkSelfEsc(b.backfill_room_note):''); }
function bkBfRemain(b){ const s=bkStudentOf(b)||(cachedStudents||[]).find(x=>x.name===b.name); return s?{total:parseFloat(s.vip_hours_total)||0,used:parseFloat(s.vip_hours_used)||0,has:true}:{total:0,used:0,has:false}; }
function bkBfRatingChips(id){
  return ['满意','不满意'].map(r=>`<span onclick="bkBfRating['${id}']=(bkBfRating['${id}']===this.dataset.r?'':this.dataset.r);renderBookingPage(document.getElementById('mainContent'))" data-r="${r}" style="cursor:pointer;font-size:11px;border-radius:12px;padding:2px 10px;border:1px solid ${bkBfRating[id]===r?'#5a3a9a':'var(--border)'};background:${bkBfRating[id]===r?'#5a3a9a':'transparent'};color:${bkBfRating[id]===r?'#fff':'var(--text-2)'}">${r}</span>`).join(' ');
}
function bkBfReviewHtml(){
  const list=bkBfPending();
  if(!list.length) return '';
  const rows=bkBfOpen?`<div style="margin-top:8px;display:flex;flex-direction:column;gap:6px">${list.sort((a,b)=>String(a.slot_date).localeCompare(String(b.slot_date))).map(b=>{
    const r=bkBfRemain(b), hrs=parseFloat(b.vip_hours_used)||0, over=r.has&&hrs>r.total-r.used;
    const hw=[b.vip_homework,(b.vip_homework_questions&&Array.isArray(b.vip_homework_questions.levels)&&b.vip_homework_questions.levels.length)?'（另有结构化作业）':''].filter(Boolean).join(' ');
    return `<div style="background:var(--surface);border:1px solid #c8bfe8;border-radius:3px;padding:8px 10px">
      <div style="font-size:12px;line-height:1.7">
        <div><span style="font-size:10px;color:#5a3a9a;background:#ede7f8;border:1px solid #c8bfe8;border-radius:2px;padding:0 5px">老师补录 · 已上课</span> <strong>${bkSelfEsc(b.name)}</strong> · 老师：${bkSelfEsc(b.assigned_teacher||'—')}</div>
        <div>${bkSelfEsc(b.slot_date)} ${bkSelfEsc(b.slot_time_range||'')} · ${bkBfModeText(b)}</div>
        ${typeof bfMonthNoticeHtml==='function'?bfMonthNoticeHtml(b.slot_date):''}
        <div>课时：<strong>${hrs}</strong>　学生剩余：${r.has?`<strong style="color:${over?'var(--danger)':'var(--accent)'}">${r.total-r.used}</strong>（已用 ${r.used} / 总 ${r.total}）${over?' <span style="color:var(--danger)">超过剩余课时</span>':''}`:'<span style="color:var(--text-3)">（找不到学生档案）</span>'}</div>
        <div>上课内容：${bkSelfEsc(b.vip_content||'—')}${b.vip_offplan_reason?` <span style="color:var(--danger)">（未按规划：${bkSelfEsc(b.vip_offplan_reason)}）</span>`:''}</div>
        <div style="white-space:pre-wrap;color:var(--text-2)">${bkSelfEsc(b.vip_session_notes||'')}</div>
        <div>学生状态：${bkSelfEsc(b.vip_student_status||'—')}</div>
        <div>作业：${bkSelfEsc(hw||'—')}</div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:6px">
        <button class="btn btn-primary btn-sm" onclick="bkBfApprove('${b.id}',false)">确认</button>
        <button class="btn btn-outline btn-sm" onclick="bkBfApprove('${b.id}',true)">确认并代学生确认</button>
        <span style="font-size:10px;color:var(--text-3)">代确认时的评价（可不选）：</span>${bkBfRatingChips(b.id)}
        <button class="btn btn-outline btn-sm" style="color:var(--danger);border-color:var(--danger);margin-left:auto" onclick="bkBfReject('${b.id}')">退回</button>
      </div>
    </div>`;}).join('')}</div>`:'';
  return `<div style="background:#f0edf8;border:1px solid #c8bfe8;border-radius:3px;padding:9px 12px;margin-bottom:10px">
    <div onclick="bkBfOpen=!bkBfOpen;renderBookingPage(document.getElementById('mainContent'))" style="cursor:pointer;font-size:12px;font-weight:600;color:#5a3a9a">老师补录 · 已上课，待确认：${list.length} 条（确认后才扣学生课时） ${bkBfOpen?'▾':'→'}</div>${rows}
  </div>`;
}
async function bkBfApprove(id,proxy){
  const b=cachedBookings.find(x=>x.id===id); if(!b) return;
  const hrs=parseFloat(b.vip_hours_used)||0, r=bkBfRemain(b);
  if(!(hrs>0)){ alert('这条补录没有课时，请退回让老师补上'); return; }
  const stu=bkStudentOf(b)||(cachedStudents||[]).find(s=>s.name===b.name);
  if(!stu){ alert('找不到这位学生的档案，无法扣课时'); return; }
  const rating=proxy?(bkBfRating[id]||''):'';
  if(!confirm(`确认 ${b.name} ${b.slot_date} 的补录课？\n将扣除 ${hrs} 课时（剩余 ${r.total-r.used} → ${r.total-r.used-hrs}）。${proxy?'\n同时代学生确认'+(rating?'，评价：'+rating:'（不评价）')+'。':''}`)) return;
  const now=new Date().toISOString(), who=bkSelfWho(), f=String(b.slot_date||'').split('-');
  const patch={admin_review:'approved',admin_review_by:who,admin_review_at:now,status:'completed',
    messages:[...(b.messages||[]),{from:'system',text:`【上课记录】老师已记录 ${f.length===3?(+f[1])+'月'+(+f[2])+'日':b.slot_date}的课，请确认`,ts:Date.now()}]};
  if(proxy){ patch.student_confirmed=true; patch.student_confirmed_by=who; patch.student_confirmed_at=now; if(rating) patch.student_rating=rating; }
  try{
    // 只改还在待确认的那一条（防止两个人同时点出现重复扣课时）
    const rows=await sb(`/rest/v1/bookings?id=eq.${encodeURIComponent(id)}&admin_review=eq.pending`,'PATCH',patch);
    if(Array.isArray(rows)&&!rows.length) throw new Error('这条补录已经被处理过了，请刷新页面');
    try{
      const cur=await sb(`/rest/v1/students?id=eq.${encodeURIComponent(stu.id)}&select=vip_hours_used`,'GET',null,{cache:'no-store'});
      const used=(cur&&cur[0]&&parseFloat(cur[0].vip_hours_used))||0;
      await sb(`/rest/v1/students?id=eq.${encodeURIComponent(stu.id)}`,'PATCH',{vip_hours_used:used+hrs});
      stu.vip_hours_used=used+hrs;
    }catch(e2){
      // 扣课时没成功：把预约退回待确认，免得“已确认但没扣”
      try{ await sb(`/rest/v1/bookings?id=eq.${encodeURIComponent(id)}`,'PATCH',{admin_review:'pending',admin_review_by:null,admin_review_at:null,status:'pending',student_confirmed:false,student_confirmed_at:null,student_confirmed_by:null,student_rating:null,messages:b.messages||[]}); }catch(_){}
      throw new Error('扣课时失败，已保持待确认：'+e2.message);
    }
    Object.assign(b,patch); delete bkBfRating[id];
    renderBookingPage(document.getElementById('mainContent'));
  }catch(e){ alert('操作失败：'+e.message); }
}
async function bkBfReject(id){
  const b=cachedBookings.find(x=>x.id===id); if(!b) return;
  const note=prompt('退回的原因（老师可以看到，必填）：','');
  if(note==null) return;
  if(!note.trim()){ alert('请填写退回原因'); return; }
  const patch={admin_review:'rejected',admin_review_by:bkSelfWho(),admin_review_at:new Date().toISOString(),admin_review_note:note.trim()};   // 不扣课时；status 保持 pending
  try{
    const rows=await sb(`/rest/v1/bookings?id=eq.${encodeURIComponent(id)}&admin_review=eq.pending`,'PATCH',patch);
    if(Array.isArray(rows)&&!rows.length) throw new Error('这条补录已经被处理过了，请刷新页面');
    Object.assign(b,patch); renderBookingPage(document.getElementById('mainContent'));
  }catch(e){ alert('操作失败：'+e.message); }
}
// 上完课、学生还没确认的 VIP 课（含已通过教务确认的老师补录）：教务代学生确认（VIP 预约列表按钮 / 顶部集中入口 / 工资页「待学生确认」共用）
window.__bkProxyExtra=window.__bkProxyExtra||{}; window.__bkProxyAfter=null;
let bkPcOpen=false; const bkPcSel={};
function bkProxyFind(id){ return (cachedBookings||[]).find(x=>String(x.id)===String(id))||window.__bkProxyExtra[id]||null; }
function bkProxyEligible(b){ return !!b&&b.type==='vip'&&b.status==='completed'&&b.student_confirmed!==true&&(!b.teacher_backfill||b.admin_review==='approved'); }
function bkJstToday(){ return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo'}).format(new Date()); }
function bkJstTodayCn(){ const f=bkJstToday().split('-'); return (+f[1])+'月'+(+f[2])+'日'; }
function bkProxyDays(b){ const t=Date.parse(String(b.slot_date||'')+'T12:00:00Z'), n=Date.parse(bkJstToday()+'T12:00:00Z'); return isFinite(t)?Math.max(0,Math.round((n-t)/864e5)):0; }
function bkProxyList(){ return (cachedBookings||[]).filter(b=>bkProxyEligible(b)&&bkSelfInScope(b)).sort((a,b)=>String(a.slot_date).localeCompare(String(b.slot_date))||String(a.slot_time_range||'').localeCompare(String(b.slot_time_range||''))); }
function bkProxyPatch(b,rating){
  const who=bkSelfWho(), now=new Date().toISOString();
  const text=`【教务代确认】教务（${who}）已代学生确认 ${b.slot_date} ${b.slot_time_range||''} 的上课记录${rating?'，评价：'+rating:''}。`;
  const patch={student_confirmed:true,student_confirmed_by:who,student_confirmed_at:now,messages:[...(b.messages||[]),vipNoticeMsg(b,text,'proxy_confirmed',{text:`教务（${who}）已代学生确认上课记录${rating?'，评价：'+rating:''}`})]};
  if(rating) patch.student_rating=rating;
  return patch;
}
async function bkProxyPatchOne(b,patch){
  const rows=await sb(`/rest/v1/bookings?id=eq.${encodeURIComponent(b.id)}&type=eq.vip&status=eq.completed&or=(student_confirmed.is.null,student_confirmed.is.false)`,'PATCH',patch);
  if(Array.isArray(rows)&&!rows.length) throw new Error('这节课已经被确认过，或数据库没有允许修改（0 行被更新）');
  Object.assign(b,patch);
}
function bkBfProxyOpen(id,after){
  const b=bkProxyFind(id); if(!b) return;
  window.__bkProxyAfter=typeof after==='function'?after:null;
  document.getElementById('bkBfProxyModal')?.remove();
  const m=document.createElement('div'); m.id='bkBfProxyModal';
  m.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML=`<div style="background:var(--surface);border-radius:6px;padding:20px;max-width:360px;width:100%">
    <div style="font-size:13px;font-weight:600;margin-bottom:8px">代 ${bkSelfEsc(b.name)} 确认 ${bkSelfEsc(b.slot_date)} 的课</div>
    <div style="font-size:11px;color:var(--text-3);margin-bottom:8px">评价可不选；学生之后也可以自己补一个评价。</div>
    <div id="bkBfProxyChips" style="display:flex;gap:6px;margin-bottom:10px"></div>
    <div style="font-size:11px;color:#856404;background:#fff8e1;border:1px solid #e6a817;border-radius:3px;padding:6px 8px;margin-bottom:12px">代确认的日期就是算工资的日期（今天：${bkJstTodayCn()}）</div>
    <div style="display:flex;gap:8px"><button class="btn btn-primary btn-sm" onclick="bkBfProxyDo('${bkSelfEsc(String(b.id))}')">代学生确认</button><button class="btn btn-outline btn-sm" onclick="document.getElementById('bkBfProxyModal').remove()">取消</button></div></div>`;
  document.body.appendChild(m); window.__bkBfProxyRating=''; bkBfProxyChips();
}
function bkBfProxyChips(){
  const box=document.getElementById('bkBfProxyChips'); if(!box) return;
  box.innerHTML=['满意','不满意'].map(r=>{ const on=window.__bkBfProxyRating===r; return `<span onclick="window.__bkBfProxyRating=(window.__bkBfProxyRating==='${r}'?'':'${r}');bkBfProxyChips()" style="cursor:pointer;font-size:12px;border-radius:14px;padding:3px 14px;border:1px solid ${on?'#5a3a9a':'var(--border)'};background:${on?'#5a3a9a':'transparent'};color:${on?'#fff':'var(--text-2)'}">${r}</span>`; }).join('');
}
async function bkBfProxyDo(id){
  const b=bkProxyFind(id); if(!b) return;
  if(!bkProxyEligible(b)){ alert('这节课现在不能代确认（已确认或补录还没通过教务确认）'); return; }
  const rating=window.__bkBfProxyRating||'';
  try{
    await bkProxyPatchOne(b,bkProxyPatch(b,rating));
    document.getElementById('bkBfProxyModal')?.remove();
    if(typeof window.__bkProxyAfter==='function') window.__bkProxyAfter(); else renderBookingPage(document.getElementById('mainContent'));
    vipNoticeModal(b,'proxy_confirmed',{text:`教务（${bkSelfWho()}）已代学生确认上课记录${rating?'，评价：'+rating:''}`},'已代学生确认');
  }catch(e){ alert('操作失败：'+e.message); }
}
// 提醒进度：remind_confirm 留言（存在 messages 里，不需要新列）
function bkRemindInfo(b){
  let ts=0; (b.messages||[]).forEach(m=>{ if(m&&m.ev==='remind_confirm'&&(m.ts||0)>ts) ts=m.ts; });
  return ts?{ts,days:Math.max(0,Math.floor((Date.now()-ts)/864e5))}:null;
}
function bkRemindTagHtml(b){   // 单节课的小标签（工资页用）
  const r=bkRemindInfo(b);
  return r?`<span style="font-size:10px;border-radius:10px;padding:0 7px;background:#fff3cd;color:#856404;border:1px solid #e6a817">已提醒 · ${r.days} 天前</span>`:`<span style="font-size:10px;border-radius:10px;padding:0 7px;background:#eee;color:#777">未提醒</span>`;
}
// 按学生分组
let bkPcFilter='all'; const bkPcExp={};
function bkPcGroups(){
  const idx={}, gs=[];
  bkProxyList().forEach(b=>{ const k=String(b.student_id||b.name); if(!(k in idx)){ idx[k]=gs.length; gs.push({key:k,name:b.name,list:[]}); } gs[idx[k]].list.push(b); });
  gs.forEach(g=>{
    g.minDays=Math.max(...g.list.map(bkProxyDays));
    const rem=g.list.filter(b=>bkRemindInfo(b));
    g.newCnt=g.list.length-rem.length;
    g.reminded=g.newCnt===0;
    g.partial=rem.length>0&&g.newCnt>0;
    g.remindDays=g.reminded?Math.min(...rem.map(b=>bkRemindInfo(b).days)):0;
  });
  return gs.sort((x,y)=>y.minDays-x.minDays);
}
function bkPcGroup(key){ return bkPcGroups().find(g=>g.key===String(key))||null; }
function bkPcRender(){ renderBookingPage(document.getElementById('mainContent')); }
async function bkRemindSave(b){
  const patch={messages:[...(b.messages||[]),vipNoticeMsg(b,'已提醒同学确认上课记录并评价','remind_confirm',{})]};
  await sb(`/rest/v1/bookings?id=eq.${encodeURIComponent(b.id)}`,'PATCH',patch);
  Object.assign(b,patch);
}
// 一组文字弹窗：items=[{name,text}]，每段可单独复制，也可复制全部
function bkTextsModal(headline,sub,items){
  window.__bkTexts=items.map(x=>x.text);
  document.getElementById('vipNoticeModal')?.remove();
  const m=document.createElement('div'); m.id='vipNoticeModal';
  m.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML=`<div style="background:var(--surface,#fff);border-radius:6px;padding:20px;max-width:520px;width:100%;max-height:90vh;overflow-y:auto">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px"><div style="font-size:13px;font-weight:600">${bkSelfEsc(headline)}</div>
    <div style="display:flex;gap:8px">${items.length>1?`<button type="button" class="btn btn-primary btn-sm" onclick="bkSelfCopyText(window.__bkTexts.join('\\n\\n'))">复制全部</button>`:''}<button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('vipNoticeModal').remove()">关闭</button></div></div>
    <div style="font-size:11px;color:var(--text-3);margin-bottom:8px">${bkSelfEsc(sub)}</div>
    ${items.map((g,i)=>`<div style="border:1px solid var(--border,#ddd);border-radius:4px;padding:8px 10px;margin-bottom:8px"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><strong style="font-size:12px">${bkSelfEsc(g.name)}</strong><button type="button" class="btn btn-outline btn-sm" onclick="bkSelfCopyText(window.__bkTexts[${i}])">复制</button></div><div style="font-size:11px;line-height:1.7;white-space:pre-wrap;color:var(--text-2)">${bkSelfEsc(g.text)}</div></div>`).join('')}</div>`;
  document.body.appendChild(m);
}
// 提醒 keys 对应的学生：给他们当前所有没确认的课记留言，弹出文字
async function bkRemindKeys(keys){
  await vipNoticeLoadMap();
  const items=[], fail=[]; let n=0;
  for(const k of keys){
    const g=bkPcGroup(k); if(!g) continue;
    let ok=0;
    for(const b of g.list){ try{ await bkRemindSave(b); ok++; }catch(e){ fail.push(`${b.name} ${b.slot_date}：${e.message}`); } }
    if(ok){ n+=ok; items.push({name:g.name,text:vipGroupRemindText(g.name,g.list)}); delete bkPcSel[k]; }
  }
  bkPcRender();
  if(fail.length) alert(`有 ${fail.length} 节记录失败：\n${fail.join('\n')}`);
  if(items.length) bkTextsModal(`已记录提醒 ${n} 节 · ${items.length} 位学生`,'复制文字发给学生：',items);
}
function bkRemindGroup(key){ bkRemindKeys([key]); }
// 代确认 keys 对应的学生的全部未确认课（不评价）
async function bkProxyKeys(keys){
  await vipNoticeLoadMap();
  const items=[], fail=[]; let n=0; const who=bkSelfWho();
  for(const k of keys){
    const g=bkPcGroup(k); if(!g) continue;
    const done=[];
    for(const b of g.list){ try{ await bkProxyPatchOne(b,bkProxyPatch(b,'')); done.push(b); }catch(e){ fail.push(`${b.name} ${b.slot_date}：${e.message}`); } }
    if(done.length){ n+=done.length; items.push({name:g.name,text:vipGroupProxyText(g.name,done,who)}); delete bkPcSel[k]; }
  }
  bkPcRender();
  if(fail.length) alert(`成功 ${n} 节，失败 ${fail.length} 节：\n${fail.join('\n')}`);
  if(items.length) bkTextsModal(`已代确认 ${n} 节 · ${items.length} 位学生`,'复制文字告诉学生（确认日期按今天算工资）：',items);
}
function bkProxyGroup(key){
  const g=bkPcGroup(key); if(!g) return;
  if(!confirm(`代 ${g.name} 确认 ${g.list.length} 节课（不评价）？${g.reminded?'':'\n这位学生还没提醒过。'}\n确认日期按今天（${bkJstTodayCn()}）算工资。`)) return;
  bkProxyKeys([key]);
}
// 顶部集中入口：上完课、学生还没确认（一个学生一行）
function bkProxyAllHtml(){
  const all=bkPcGroups(); if(!all.length) return '';
  const total=all.reduce((t,g)=>t+g.list.length,0);
  const nYes=all.filter(g=>g.reminded).length, nNo=all.length-nYes;
  const rows=all.filter(g=>bkPcFilter==='no'?!g.reminded:bkPcFilter==='yes'?g.reminded:true);
  const chip=(k,t,n)=>{ const on=bkPcFilter===k; return `<span onclick="bkPcFilter='${k}';bkPcRender()" style="cursor:pointer;font-size:11px;border-radius:12px;padding:2px 10px;border:1px solid ${on?'var(--accent)':'var(--border)'};background:${on?'var(--accent)':'transparent'};color:${on?'#fff':'var(--text-2)'}">${t} ${n}</span>`; };
  const q=s=>bkSelfEsc(s).replace(/'/g,'&#39;');
  const body=bkPcOpen?`<div style="margin-top:8px;display:flex;flex-direction:column;gap:6px">
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">${chip('all','全部',all.length)}${chip('no','未提醒',nNo)}${chip('yes','已提醒',nYes)}</div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:11px;color:var(--text-3)">
      <button class="btn btn-outline btn-sm" onclick="bkPcAll(true)">全选当前筛选</button><button class="btn btn-outline btn-sm" onclick="bkPcAll(false)">全不选</button>
      <button class="btn btn-primary btn-sm" onclick="bkPcRemindBatch()">批量提醒</button>
      <button class="btn btn-outline btn-sm" onclick="bkPcBatch()">批量代确认（不评价）</button>
      <span>代确认的日期就是算工资的日期（今天：${bkJstTodayCn()}）</span></div>
    ${rows.map(g=>{
      const on=!!bkPcSel[g.key], ex=!!bkPcExp[g.key], k=q(g.key), d=g.minDays;
      const tag=g.reminded?`<span style="font-size:11px;border-radius:10px;padding:1px 8px;background:#fff3cd;color:#856404;border:1px solid #e6a817">已提醒 · ${g.remindDays} 天前</span>`:`<span style="font-size:11px;border-radius:10px;padding:1px 8px;background:#eee;color:#777">${g.partial?`有 ${g.newCnt} 节新课未提醒`:'未提醒'}</span>`;
      const main=g.reminded?`<button class="btn btn-primary btn-sm" onclick="event.stopPropagation();bkProxyGroup('${k}')">代确认这 ${g.list.length} 节</button>`:`<button class="btn btn-primary btn-sm" onclick="event.stopPropagation();bkRemindGroup('${k}')">提醒学生</button>`;
      const link=g.reminded?`<a href="javascript:void(0)" onclick="event.stopPropagation();bkRemindGroup('${k}')" style="font-size:11px;color:var(--text-3)">再提醒</a>`:`<a href="javascript:void(0)" onclick="event.stopPropagation();bkProxyGroup('${k}')" style="font-size:11px;color:var(--text-3)">直接代确认</a>`;
      const detail=ex?`<div style="width:100%;border-top:1px dashed var(--border);margin-top:4px;padding-top:4px">${g.list.map(b=>`<div style="font-size:11px;padding:3px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span>${bkSelfEsc(b.slot_date)} ${bkSelfEsc(b.slot_time_range||'')} · ${bkSelfEsc(b.assigned_teacher||'—')} · ${parseFloat(b.vip_hours_used)||0}h · 上完课 ${bkProxyDays(b)} 天</span><button class="btn btn-outline btn-sm" onclick="event.stopPropagation();bkBfProxyOpen('${bkSelfEsc(String(b.id))}')">代确认</button></div>`).join('')}</div>`:'';
      return `<div style="background:var(--surface);border:1px solid ${on?'var(--accent)':'var(--border)'};border-radius:3px;padding:8px 10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;cursor:pointer" onclick="bkPcExp['${k}']=!bkPcExp['${k}'];bkPcRender()">
      <span onclick="event.stopPropagation();bkPcToggle('${k}')" style="cursor:pointer;font-size:11px;border-radius:12px;padding:2px 10px;border:1px solid ${on?'var(--accent)':'var(--border)'};background:${on?'var(--accent)':'transparent'};color:${on?'#fff':'var(--text-2)'}">${on?'已选':'选择'}</span>
      <div style="flex:1;min-width:200px;font-size:12px;line-height:1.7"><strong>${bkSelfEsc(g.name)}</strong> · ${g.list.length} 节没确认 · <span style="color:${d>=7?'var(--danger)':'var(--warn)'}">最早的上完课 ${d} 天</span> <span style="color:var(--text-3)">${ex?'▾':'▸'}</span></div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">${tag}${main}${link}</div>${detail}</div>`; }).join('')}</div>`:'';
  return `<div style="background:#fff8e1;border:1px solid #e6a817;border-radius:3px;padding:9px 12px;margin-bottom:10px">
    <div onclick="bkPcOpen=!bkPcOpen;bkPcRender()" style="cursor:pointer;font-size:12px;font-weight:600;color:#856404">上完课、学生还没确认：${all.length} 位学生 · ${total} 节（不计入工资，可以先提醒学生，再代学生确认） ${bkPcOpen?'▾':'→'}</div>${body}</div>`;
}
function bkPcToggle(k){ if(bkPcSel[k]) delete bkPcSel[k]; else bkPcSel[k]=true; bkPcRender(); }
function bkPcAll(on){
  Object.keys(bkPcSel).forEach(k=>delete bkPcSel[k]);
  if(on) bkPcGroups().filter(g=>bkPcFilter==='no'?!g.reminded:bkPcFilter==='yes'?g.reminded:true).forEach(g=>{ bkPcSel[g.key]=true; });
  bkPcRender();
}
function bkPcSelKeys(){ const gs=bkPcGroups(); return Object.keys(bkPcSel).filter(k=>bkPcSel[k]&&gs.some(g=>g.key===k)); }
function bkPcRemindBatch(){
  const keys=bkPcSelKeys(); if(!keys.length){ alert('请先选择要提醒的学生'); return; }
  bkRemindKeys(keys);
}
function bkPcBatch(){
  const keys=bkPcSelKeys(); if(!keys.length){ alert('请先勾选要代确认的学生'); return; }
  const gs=bkPcGroups().filter(g=>keys.includes(g.key));
  const nStu=gs.filter(g=>!g.reminded).length, nBk=gs.reduce((t,g)=>t+g.list.length,0);
  if(!confirm(`批量代确认 ${gs.length} 位学生共 ${nBk} 节课（不评价）？${nStu?`\n其中 ${nStu} 位学生还没提醒过。`:''}\n确认日期按今天（${bkJstTodayCn()}）算工资。`)) return;
  bkProxyKeys(keys);
}
function bkSelfCopyText(t){
  const fb=()=>{ const ta=document.createElement('textarea'); ta.value=t; document.body.appendChild(ta); ta.select(); try{ document.execCommand('copy'); alert('已复制'); }catch(_){ alert('复制失败，请手动选中复制'); } ta.remove(); };
  if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(()=>alert('已复制'),fb); else fb();
}
// 教务通过 = 预约成立（status 直接变「已确认」，学生可正常上课），不等老师确认；线下的在这里安排教室（写入排课系统，和老师端 VIP 预约同一套）
function bkvWeekday(d){ const w=new Date(d+'T12:00:00').getDay(); return w===0?7:w; }
function bkvTimeParts(r){ const m=String(r||'').match(/(\d{1,2}:\d{2})\s*[-–~～]\s*(\d{1,2}:\d{2})/); if(!m) return null; const pad=t=>t.length===4?'0'+t:t; return [pad(m[1]),pad(m[2])]; }
function bkvCampus(loc){ if(!loc) return ''; if(loc.endsWith('ichigaya')) return '市谷'; if(loc.endsWith('takadanobaba')) return '高马'; return ''; }
function bkvErr(e){ try{ const j=JSON.parse(e.message); if(j.message) return j.message; }catch(_){} return e.message; }
function bkvAddDays(d,n){ const x=new Date(d+'T12:00:00Z'); x.setUTCDate(x.getUTCDate()+n); return x.toISOString().slice(0,10); }
function bkvOnDate(x,date){
  if(x.recurrence==='weekly'){ const w=Number(x.weekday); if((w===0?7:w)!==bkvWeekday(date)) return false; if(x.start_date&&date<x.start_date) return false; if(x.end_date&&date>x.end_date) return false; return true; }
  return x.booking_date===date;
}
// 休讲日的周循环课不占教室
async function bkvSkipMap(hits){
  const cids=[...new Set(hits.filter(x=>x.recurrence==='weekly'&&x.course_id).map(x=>x.course_id))];
  const map={};
  if(cids.length){ try{
    const cs=await sb(`/rest/v1/courses?id=in.(${cids.map(i=>'"'+i+'"').join(',')})&select=id,skip_dates`);
    (cs||[]).forEach(c=>{ map[String(c.id)]=new Set(String(c.skip_dates||'').split(',').map(t=>t.trim()).filter(Boolean)); });
  }catch(_){} }
  return map;
}
function bkvBusy(bks,skip,roomId,date,s,e,excludeId){
  return bks.some(x=>String(x.room_id)===String(roomId)&&!(excludeId&&String(x.id)===String(excludeId))&&x.status!=='rejected'
    &&bkvOnDate(x,date)&&s<x.end_time&&x.start_time<e
    &&!(x.recurrence==='weekly'&&x.course_id&&skip[String(x.course_id)]&&skip[String(x.course_id)].has(date)));
}
// 返回 {vip:[…], big:[…]}；每个教室带 conf（该时段的冲突占用）。excludeSchedId：这条预约自己已占的排课记录，不算冲突
async function bkvLoadRooms(campus,date,start,end,excludeSchedId){
  const all=await sb(`/rest/v1/sched_rooms?campus=eq.${encodeURIComponent(campus)}&type=in.(VIP,${encodeURIComponent('大课')})&select=id,name,campus,type,capacity,active,sort&order=sort`);
  const vip=(all||[]).filter(r=>r.type==='VIP'&&r.active!==false&&!/コスモ|cosmo|外借/i.test(r.name||''));
  const big=(all||[]).filter(r=>r.type==='大课'&&r.active!==false&&!/コスモ|cosmo|外借|租/i.test((r.name||'')+(r.campus||'')));
  const rooms=[...vip,...big];
  if(!rooms.length) return {vip:[],big:[]};
  let bks=await sb(`/rest/v1/sched_bookings?room_id=in.(${rooms.map(r=>r.id).join(',')})&status=neq.rejected&or=(booking_date.eq.${date},recurrence.eq.weekly)&select=id,room_id,course_id,recurrence,booking_date,weekday,start_date,end_date,start_time,end_time,status,title,kind`);
  bks=await crvSessionAwareBks(bks||[],[date]);   // 课程占用按单回算（每周占用里的星期 / 时间会过时）
  let hits=(bks||[]).filter(x=>!(excludeSchedId&&String(x.id)===String(excludeSchedId))&&start<x.end_time&&x.start_time<end&&bkvOnDate(x,date));
  const skip=await bkvSkipMap(hits);
  hits=hits.filter(x=>!(x.recurrence==='weekly'&&x.course_id&&skip[String(x.course_id)]&&skip[String(x.course_id)].has(date)));
  const mk=r=>({...r,conf:hits.filter(x=>String(x.room_id)===String(r.id))});
  return {vip:vip.map(mk),big:big.map(mk)};
}
async function bkSelfApprove(id){
  const b=cachedBookings.find(x=>x.id===id); if(!b) return;
  if(!(b.location||'').startsWith('offline')){
    if(!confirm(`代老师确认 ${b.name} 的这节课？\n${b.slot_date} ${b.slot_time_range||''}\n确认后这节课成立（学生发起的，老师确认就成立）。`)) return;
    await bkSelfApproveDo(id,null); return;
  }
  const tp=bkvTimeParts(b.slot_time_range), campus=bkvCampus(b.location);
  if(!tp||!campus){ alert('时间段或校区格式无法识别，无法安排教室。可先点「调整时间」改成形如 14:00–16:00 的格式'); return; }
  document.getElementById('bkSelfRoomModal')?.remove();
  const m=document.createElement('div'); m.id='bkSelfRoomModal';
  m.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML=`<div style="background:var(--surface);border-radius:6px;padding:20px;max-width:420px;width:100%;max-height:88vh;overflow-y:auto">
    <div style="font-size:13px;font-weight:600;margin-bottom:4px">代老师确认并约教室 · ${b.name}</div>
    <div style="font-size:11px;color:var(--text-3);margin-bottom:12px">${b.slot_date} ${b.slot_time_range||''} · ${locationLong(b.location)} · 老师：${b.assigned_teacher||'—'}</div>
    <div id="bkSelfRoomBody"><div style="font-size:12px;color:var(--text-3)">加载中…</div></div>
    <div style="display:flex;gap:8px;margin-top:14px">
      <button id="bkSelfRoomOk" class="btn btn-primary btn-sm" disabled>确认</button>
      <button class="btn btn-outline btn-sm" onclick="document.getElementById('bkSelfRoomModal').remove()">取消</button>
    </div></div>`;
  document.body.appendChild(m);
  const body=document.getElementById('bkSelfRoomBody'), ok=document.getElementById('bkSelfRoomOk');
  try{
    const rs=await bkvLoadRooms(campus,b.slot_date,tp[0],tp[1],b.sched_booking_id);
    window.__bkSelfRooms=[...rs.vip,...rs.big];
    const vipFree=rs.vip.some(r=>!r.conf.length), bigFree=rs.big.filter(r=>!r.conf.length);
    if(vipFree){
      body.innerHTML=`<div class="form-group"><label class="form-label">教室（必选，会写入排课系统）</label><select id="bkSelfRoom"><option value="">请选择教室</option>${rs.vip.map(r=>{const busy=r.conf.length>0;const tag=busy?'占用：'+r.conf.map(c=>(c.title||c.kind||'')+(c.status==='pending'?'·待审批':'')).join('、'):'空闲';return `<option value="${r.id}"${busy?' disabled':''}>${r.name}（${tag}）</option>`;}).join('')}</select>
        <div style="font-size:10px;color:var(--text-3);margin-top:4px">灰色为该时段已占用（含待审批预约）</div></div>`;
      ok.disabled=false; ok.textContent='确认'; ok.onclick=()=>bkSelfApproveRoom(id);
    }else if(bigFree.length){
      body.innerHTML=`<div style="font-size:12px;color:#a0521a;background:#fdf1e6;border:1px solid #e8c9a8;border-radius:3px;padding:6px 8px;margin-bottom:8px">VIP 教室已满，可申请大教室（和 VIP 教室一样，提交后由总务在排课「预约批准」里批）</div>
        <div class="form-group"><label class="form-label">大教室（必选，会写入排课系统）</label><select id="bkSelfRoom"><option value="">请选择教室</option>${bigFree.map(r=>`<option value="${r.id}">${r.name}${r.capacity?'（'+r.capacity+'人）':''}</option>`).join('')}</select></div>`;
      ok.disabled=false; ok.textContent='确认'; ok.onclick=()=>bkSelfApproveRoom(id);
    }else{
      body.innerHTML=`<div style="font-size:12px;color:var(--danger)">VIP 教室和大教室都已排满</div>`;
      ok.disabled=false; ok.textContent='生成调整通知'; ok.onclick=()=>bkSelfNotice(id);
    }
  }catch(e){ body.innerHTML='<div style="font-size:12px;color:var(--danger)">教室加载失败：'+bkSelfEsc(bkvErr(e))+'</div>'; }
}
async function bkSelfApproveRoom(id){
  const sel=document.getElementById('bkSelfRoom'); const roomId=sel&&sel.value;
  if(!roomId){ alert('请选择教室'); return; }
  const r=(window.__bkSelfRooms||[]).find(x=>String(x.id)===String(roomId));
  const btn=document.getElementById('bkSelfRoomOk'); if(btn) btn.disabled=true;
  const ok=await bkSelfApproveDo(id,{id:roomId,name:r?r.name:''});
  if(ok) document.getElementById('bkSelfRoomModal')?.remove(); else if(btn) btn.disabled=false;
}
// 都满了：生成通知文字（当天空档 + 前后 5 天同时段 + 另一校区），VIP 教室和大教室都算
async function bkSelfNotice(id){
  const b=cachedBookings.find(x=>x.id===id); if(!b) return;
  const tp=bkvTimeParts(b.slot_time_range), campus=bkvCampus(b.location); if(!tp||!campus) return;
  const btn=document.getElementById('bkSelfRoomOk'); if(btn){ btn.disabled=true; btn.textContent='生成中…'; }
  try{
    const rooms=window.__bkSelfRooms||[];
    const d0=bkvAddDays(b.slot_date,-5), d1=bkvAddDays(b.slot_date,5);
    let bks=rooms.length?(await sb(`/rest/v1/sched_bookings?room_id=in.(${rooms.map(r=>r.id).join(',')})&status=neq.rejected&or=(recurrence.eq.weekly,and(booking_date.gte.${d0},booking_date.lte.${d1}))&select=id,room_id,course_id,recurrence,booking_date,weekday,start_date,end_date,start_time,end_time,status,kind`))||[]:[];
    bks=await crvSessionAwareBks(bks,Array.from({length:11},(_,i)=>bkvAddDays(b.slot_date,i-5)));   // 课程占用按单回算
    const skip=await bkvSkipMap(bks);
    const free=(date,s,e)=>rooms.some(r=>!bkvBusy(bks,skip,r.id,date,s,e,b.sched_booking_id));
    const mins=t=>{ const [h,m]=t.split(':').map(Number); return h*60+m; };
    const hhmm=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
    const dur=mins(tp[1])-mins(tp[0]);
    const sameDay=[];
    for(let st=8*60;st+dur<=22*60&&sameDay.length<6;st+=30){
      if(hhmm(st)===tp[0]) continue;
      if(free(b.slot_date,hhmm(st),hhmm(st+dur))) sameDay.push(hhmm(st)+'-'+hhmm(st+dur));
    }
    const near=[];
    for(let off=1;off<=5;off++) for(const d of [bkvAddDays(b.slot_date,-off),bkvAddDays(b.slot_date,off)]) if(free(d,tp[0],tp[1])) near.push(d);
    const md=d=>`${+d.slice(5,7)}/${+d.slice(8,10)}`;
    const wd='周'+'一二三四五六日'[bkvWeekday(b.slot_date)-1];
    const other=campus==='市谷'?'高马':'市谷';
    let t=`${b.assigned_teacher||''}老师您好：学生 ${b.name} 的 VIP 课 ${md(b.slot_date)}（${wd}）${tp[0]}-${tp[1]} 在 ${campus} 的 VIP 教室和大教室都已排满，需要调整上课时间。`;
    if(sameDay.length) t+=`当天可改约时段：${sameDay.join('、')}。`;
    if(near.length) t+=`同时段就近可约日期：${near.slice(0,6).map(md).join('、')}。`;
    t+=`也可以改到 ${other}。请和学生确认新的时间后告诉我，谢谢！`;
    document.getElementById('bkSelfRoomBody').innerHTML=`<div style="font-size:12px;color:var(--danger);margin-bottom:6px">VIP 教室和大教室都已排满</div>
      <label class="form-label">通知文字（可编辑，复制后发给上课老师）</label>
      <textarea id="bkSelfNoticeText" rows="7" style="width:100%;font-size:12px">${bkSelfEsc(t)}</textarea>
      <button class="btn btn-outline btn-sm" style="margin-top:4px" onclick="bkSelfCopyText(document.getElementById('bkSelfNoticeText').value)">复制文字</button>
      <div style="font-size:10px;color:var(--text-3);margin-top:6px">和老师 / 学生商量好新时间后，在预约上点「调整」改时间。</div>`;
    if(btn) btn.style.display='none';   // 都满了：只给文字，教务复制后联系老师 / 学生，用「调整」改时间
  }catch(e){ alert('生成失败：'+bkvErr(e)); if(btn){ btn.disabled=false; btn.textContent='生成调整通知'; } }
}
// 代老师确认 = 这节课成立（status=confirmed、teacher_ok=true、ok_by_admin 写教务名字）；线下的在这里约教室：写入排课系统 pending，由总务批准（和老师端同一套）
async function bkSelfApproveDo(id,room){
  const b=cachedBookings.find(x=>x.id===id); if(!b) return false;
  const now=new Date().toISOString(), who=bkSelfWho();
  let schedId=null, createdNew=false;
  if(room){
    const tp=bkvTimeParts(b.slot_time_range);
    const rec={
      room_id:room.id,kind:'vip',title:'VIP·'+((typeof majorLabel==='function'&&majorLabel(bkRealMajor(b)))||b.name),
      user_name:b.assigned_teacher||'',student_name:b.name,major:(typeof majorLabel==='function'&&majorLabel(bkRealMajor(b)))||null,recurrence:'once',weekday:bkvWeekday(b.slot_date),booking_date:b.slot_date,
      start_time:tp[0],end_time:tp[1],uses_meeting:false,meeting_account_id:null,show_title:false,
      status:'pending',created_by:who,note:'学生发起·教务代约教室'};
    try{
      // 已经占过教室（旧数据）：改写那一条（新教室 / 新时间），改写失败（已被删）再新建
      if(b.sched_booking_id){
        const upd=Object.assign({},rec); delete upd.created_by;
        let rows=null;
        try{ rows=await sb(`/rest/v1/sched_bookings?id=eq.${b.sched_booking_id}`,'PATCH',upd); }catch(_){ rows=null; }
        if(Array.isArray(rows)&&rows.length) schedId=b.sched_booking_id;
      }
      if(!schedId){ const ins=await sb('/rest/v1/sched_bookings','POST',rec); schedId=ins[0].id; createdNew=true; }
    }catch(e){ alert('教室预约失败，未确认：'+bkvErr(e)); return false; }
  }
  const legacy=b.admin_review==='pending'||b.admin_review==='room_wait';
  const patch={status:'confirmed',teacher_ok:true,ok_by_admin:who,
    vip_room:room?room.name:(b.vip_room||''),sched_booking_id:schedId||b.sched_booking_id||null,
    messages:[...(b.messages||[]),vipNoticeMsg(Object.assign({},b,{vip_room:room?room.name:(b.vip_room||'')}),`【预约确认】教务（${who}）已代老师确认 ${b.slot_date} ${b.slot_time_range||''} 的VIP课，这节课已成立${room&&room.name?'，教室 '+room.name:''}，请按时上课。`,'admin_ok',{who:'老师',admin:who,room:room?room.name:(b.vip_room||''),approval:room?'pending':''})]};
  if(legacy){ patch.admin_review='approved'; patch.admin_review_by=who; patch.admin_review_at=now; }
  try{
    const rows=await sb(`/rest/v1/bookings?id=eq.${encodeURIComponent(id)}`,'PATCH',patch);
    if(Array.isArray(rows)&&!rows.length) throw new Error('数据库没有允许修改这条预约（0 行被更新）');
    Object.assign(b,patch); renderBookingPage(document.getElementById('mainContent'));
    vipNoticeModal(b,'admin_ok',{who:'老师',admin:who,room:room?room.name:(b.vip_room||''),approval:room?'pending':''},'已代老师确认，这节课成立了'); return true;
  }catch(e){
    if(schedId&&createdNew){ try{ await sb(`/rest/v1/sched_bookings?id=eq.${schedId}`,'DELETE'); }catch(_){} }   // 预约没改成功，释放刚占的教室
    alert('操作失败：'+e.message); return false;
  }
}
// 取消（教务）：写原因，教室释放（数据库触发器 + 这里再删一次）
async function bkSelfReject(id){
  const b=cachedBookings.find(x=>x.id===id); if(!b) return;
  const note=prompt('取消的原因（老师和学生可以看到，必填）：','');
  if(note==null) return;
  if(!note.trim()){ alert('请填写取消原因'); return; }
  const who=bkSelfWho(), now=new Date().toISOString();
  const patch={status:'cancelled',cancel_reason:note.trim(),cancelled_by:'教务取消（'+who+'）',cancelled_at:now,sched_booking_id:null,
    messages:[...(b.messages||[]),vipNoticeMsg(b,`【取消通知】教务取消了 ${b.slot_date} ${b.slot_time_range||''} 的VIP预约。原因：${note.trim()}`,'cancelled',{by:'教务取消',reason:note.trim()})]};
  if(vipReqPending(b)) patch.change_request=vipReqHandled(b,'accepted');   // 学生申请取消：同意
  try{
    const rows=await sb(`/rest/v1/bookings?id=eq.${encodeURIComponent(id)}`,'PATCH',patch);
    if(Array.isArray(rows)&&!rows.length) throw new Error('数据库没有允许修改这条预约（0 行被更新）');
    if(b.sched_booking_id){ try{ await sb(`/rest/v1/sched_bookings?id=eq.${b.sched_booking_id}`,'DELETE'); }catch(_){} }   // 占的教室一并释放
    Object.assign(b,patch); renderBookingPage(document.getElementById('mainContent'));
    vipNoticeModal(b,'cancelled',{by:'教务取消',reason:note.trim()},'已取消，教室已释放');
  }catch(e){ alert('操作失败：'+e.message); }
}

function setBkSection(s){ bkSection=s; if(s==='regular') bkStat=null; if(s==='vip') bkvlStat=null; renderBookingPage(document.getElementById('mainContent')); }

// ── VIP 预约页面 ──
// 老师端 / 管理员在排课系统里指派大教室或驳回后，把实际教室名同步到预约（学生看的是 vip_room）
let bkVipSynced=false;
async function bkVipSyncRooms(){
  if(bkVipSynced) return; bkVipSynced=true;
  try{
    const vips=(cachedBookings||[]).filter(b=>b.type==='vip'&&b.sched_booking_id&&b.status!=='cancelled'&&b.status!=='completed');
    if(!vips.length) return;
    const ids=[...new Set(vips.map(b=>b.sched_booking_id))];
    const rows=(await sb(`/rest/v1/sched_bookings?id=in.(${ids.join(',')})&select=id,status,room_id,req_other`))||[];
    const rids=[...new Set(rows.map(r=>r.room_id).filter(x=>x!=null))];
    const rooms=rids.length?((await sb(`/rest/v1/sched_rooms?id=in.(${rids.join(',')})&select=id,name`).catch(()=>[]))||[]):[];
    const rname={}; rooms.forEach(r=>{rname[String(r.id)]=r.name;});
    const rmap={}; rows.forEach(r=>{rmap[String(r.id)]=r;});
    let changed=false;
    for(const b of vips){
      const sc=rmap[String(b.sched_booking_id)]; if(!sc) continue;
      let want=null;
      if(sc.status==='rejected'||(sc.req_other&&!sc.room_id)) want='';
      else if(sc.status==='confirmed'&&sc.room_id!=null&&rname[String(sc.room_id)]) want=rname[String(sc.room_id)];
      if(want!==null&&(b.vip_room||'')!==want){
        try{ const r=await sb(`/rest/v1/bookings?id=eq.${encodeURIComponent(b.id)}`,'PATCH',{vip_room:want}); if(Array.isArray(r)&&!r.length) continue; b.vip_room=want; changed=true; }catch(_){}
      }
    }
    if(changed&&bkSection==='vip') renderBookingPage(document.getElementById('mainContent'));
  }catch(_){}
}
function renderVipBookingPage(mc){
  bkVipSyncRooms();
  const ym=`${bkYear}-${String(bkMonth+1).padStart(2,'0')}`;
  let filtered=cachedBookings.filter(b=>b.type==='vip'&&b.slot_date&&b.slot_date.startsWith(ym));
  // 视角过滤（跟随链接）：按学生真实专业判断领域/专业归属
  filtered=filtered.filter(b=>bkMajorInView(bkRealMajor(b)));
  const total=filtered.length; // 当月·本视角VIP预约总数（不受下方筛选影响）
  const cnt={}; filtered.forEach(b=>{ cnt[b.status]=(cnt[b.status]||0)+1; if(vipReqPending(b)) cnt.req=(cnt.req||0)+1; });
  if(bkvlStat===null) bkvlStat=cnt.req?'req':cnt.pending?'pending':'';
  const teachers=[...new Set(filtered.map(bkIvTeacher).filter(Boolean))].sort();
  if(bkvlTeacher&&!teachers.includes(bkvlTeacher)) bkvlTeacher='';
  bkvlBase=filtered;

  mc.innerHTML=`
  <div class="page-header">
    <div class="section-title">预约管理</div>
    <div style="display:flex;align-items:center;gap:12px">
      ${bkmBtnHtml('vip')}
      <div class="month-nav">
        <button onclick="bkMonthShift(-1)">‹</button>
        <div class="month-display">${bkYear}·${String(bkMonth+1).padStart(2,'0')}</div>
        <button onclick="bkMonthShift(1)">›</button>
      </div>
    </div>
  </div>
  <div class="btn-group" style="margin-bottom:10px">
    <button class="${bkSection==='regular'?'active':''}" onclick="setBkSection('regular')">面谈预约</button>
    <button class="${bkSection==='vip'?'active':''}" onclick="setBkSection('vip')">VIP预约</button>
    ${bkIsAdmin()?`<button class="${bkSection==='unlinked'?'active':''}" onclick="setBkSection('unlinked')">未关联记录</button>`:''}
  </div>
  ${bkVipFlowHtml()}${bkProxyAllHtml()}${bkBfReviewHtml()}
  <div class="export-bar">
    <div style="font-size:12px;color:var(--text-3)">当月 <strong style="color:var(--text)">${total}</strong> 条VIP预约</div>
  </div>
  <input id="bkvlSearch" value="${bkSelfEsc(bkvlQ)}" placeholder="搜索学生、老师" oninput="bkvlSetQ(this.value)" style="width:100%;box-sizing:border-box;font-size:12px;padding:7px 10px;border:1px solid var(--border);border-radius:3px;font-family:inherit;margin-bottom:10px">
  <div class="filter-row">
    ${BKVL_STATS.map(([k,l])=>`<div class="filter-chip${bkvlStat===k?' active':''}" onclick="bkvlSetStat('${k}')">${l} ${k==='all'?total:(cnt[k]||0)}</div>`).join('')}
  </div>
  ${teachers.length?`<div class="filter-row">${chipFold([{on:!bkvlTeacher,html:`<div class="filter-chip${!bkvlTeacher?' active':''}" onclick="bkvlSetTeacher('')">所有老师</div>`}].concat(teachers.map(t=>({on:bkvlTeacher===t,html:`<div class="filter-chip${bkvlTeacher===t?' active':''}" onclick="bkvlSetTeacher('${encodeURIComponent(t)}')">${bkSelfEsc(t)}</div>`}))))}</div>`:''}
  <div id="bkvlList">${bkvlListHtml()}</div>`;
}

// ── VIP 预约列表：一行一条，点一行展开详情（样式同面谈预约列表）──
const BKVL_STATS=[['all','全部'],['pending','待确认'],['req','学生申请'],['confirmed','已确认'],['completed','已完成'],['cancelled','已取消']];
let bkvlStat=null, bkvlTeacher='', bkvlQ='', bkvlShown=LIST_PAGE, bkvlBase=[];
const bkvlOpen={};
function bkvlMatch(b){
  if(bkvlStat==='req'){ if(!vipReqPending(b)) return false; }   // 学生申请取消 / 改期，还没处理
  else if(bkvlStat&&bkvlStat!=='all'&&b.status!==bkvlStat) return false;
  if(bkvlTeacher&&bkIvTeacher(b)!==bkvlTeacher) return false;
  const q=bkvlQ.trim().toLowerCase();
  return !q||((b.name||'')+' '+bkIvTeacher(b)).toLowerCase().includes(q);
}
function bkvlListHtml(){
  if(!bkvlStat&&!bkvlTeacher&&!bkvlQ.trim()) return '<div class="empty" style="color:var(--text-3)">点上面的状态、筛选，或者搜索，查看记录</div>';
  const list=bkvlBase.filter(bkvlMatch);
  const asc=bkvlStat==='pending'||bkvlStat==='confirmed';
  const key=b=>(b.slot_date||'')+' '+String(b.slot_time_range||'').split(/[–\-~～]/)[0].trim();
  list.sort((x,y)=>asc?key(x).localeCompare(key(y)):key(y).localeCompare(key(x)));
  const shown=list.slice(0,bkvlShown);
  return `<div class="bkl">${shown.length?shown.map(bkvlRowHtml).join(''):'<div class="empty">暂无VIP预约记录</div>'}</div>
  ${list.length>bkvlShown?`<div onclick="bkvlMore()" style="text-align:center;font-size:11px;color:var(--accent);cursor:pointer;padding:10px">加载更多（还有 ${list.length-bkvlShown} 条）</div>`:''}`;
}
function bkvlRowHtml(b){
  const id=b.id, stop='event.stopPropagation();', tn=bkIvTeacher(b), dt=b.slot_date||'';
  const color=bookingStatusColor(b), bg=bookingStatusBg(b);
  let act='';
  if(b.status==='pending'&&!b.self_booked&&!b.teacher_backfill&&b.initiated_by!=='teacher') act=`<button class="btn btn-success btn-sm" onclick="${stop}confirmBooking('${id}')">✓ 确认</button>`;
  else if(bkProxyEligible(b)) act=`<button class="btn btn-outline btn-sm" onclick="${stop}bkBfProxyOpen('${id}')">代学生确认</button>`;
  const vtag='<span class="tag tag-vip">VIP</span>'+(b.teacher_backfill?' <span style="font-size:10px;color:#5a3a9a;background:#ede7f8;border:1px solid #c8bfe8;border-radius:2px;padding:0 5px">老师补录</span>':'');
  return `<div class="bkl-item">
    <div class="bkl-row${b.status==='cancelled'?' dim':''}" onclick="bkvlToggle('${id}')">
      <div class="bkl-d"><b>${dt.slice(5).replace('-','/')}</b> ${bkWd(dt)}<div style="color:var(--text-3);font-size:11px">${bkSelfEsc(b.slot_time_range||'')}</div></div>
      <div class="bkl-s"><b>${bkSelfEsc(b.name||'')}</b></div>
      <div class="bkl-ty">${vtag}</div>
      <div class="bkl-te">${tn?bkSelfEsc(tn):'<span style="color:var(--danger)">未关联老师</span>'}</div>
      <div class="bkl-st"><span class="status-badge" style="background:${bg};color:${color}">${bookingStatusLabel(b,true)}</span></div>
      <div class="bkl-ac">${act}</div>
    </div>
    ${bkvlOpen[id]?`<div class="bkl-detail">${renderVipBookingCard(b)}</div>`:''}
  </div>`;
}
function bkvlDraw(){ const el=document.getElementById('bkvlList'); if(el) el.innerHTML=bkvlListHtml(); }
function bkvlToggle(id){ if(bkvlOpen[id]) delete bkvlOpen[id]; else bkvlOpen[id]=true; bkvlDraw(); }
function bkvlMore(){ bkvlShown+=LIST_PAGE; bkvlDraw(); }
function bkvlSetQ(v){ bkvlQ=v; bkvlShown=LIST_PAGE; bkvlDraw(); }
function bkvlSetStat(k){ bkvlStat=(bkvlStat===k&&k!=='all')?'':k; bkvlShown=LIST_PAGE; renderBookingPage(document.getElementById('mainContent')); }
function bkvlSetTeacher(t){ bkvlTeacher=t?decodeURIComponent(t):''; bkvlShown=LIST_PAGE; renderBookingPage(document.getElementById('mainContent')); }

// ── 学生的取消 / 改期申请：横幅在 shared/vip-record.js（和老师端同一个），这两个是横幅按钮在管理端的处理 ──
function openVipCancel(id){ bkSelfReject(id); }          // 同意取消：沿用教务取消（写原因、释放教室），并把申请标成已同意
function openVipModify(id){ openAdminVipReschedule(id); }  // 处理改期：沿用调整时间，保存后把申请标成已同意

// ── Admin 调整VIP预约时间 ──
function openAdminVipReschedule(bookingId) {
  const b = cachedBookings.find(x => x.id === bookingId);
  if (!b) return;
  const existing = document.getElementById('adminVipRescheduleModal');
  if (existing) existing.remove();
  const modal = document.createElement('div');
  modal.id = 'adminVipRescheduleModal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML = `
    <div style="background:var(--surface);border-radius:6px;padding:20px;max-width:400px;width:100%;max-height:90vh;overflow-y:auto">
      <div style="font-size:13px;font-weight:600;margin-bottom:4px">调整 ${b.name} 的VIP课程时间 / 校区</div>
      <div style="font-size:11px;color:var(--text-3);margin-bottom:14px">原来：${b.slot_date} ${b.slot_time_range || ''} · ${locationLong(b.location) || '线上'}${b.vip_room ? ' · ' + b.vip_room : ''}</div>
      <div class="form-group"><label class="form-label">新日期</label><input type="date" id="avr_date" value="${b.slot_date}" onchange="bkAvrLoadRooms('${bookingId}')"></div>
      <div class="form-group"><label class="form-label">新时间段</label>
        <div style="display:grid;grid-template-columns:1fr 16px 1fr;gap:4px;align-items:center">
          <input type="time" id="avr_start" value="${(b.slot_time_range||'').split(/[–\-]/)[0]?.trim()||''}" onchange="bkAvrLoadRooms('${bookingId}')">
          <div style="text-align:center;font-size:11px;color:var(--text-3)">—</div>
          <input type="time" id="avr_end" value="${(b.slot_time_range||'').split(/[–\-]/)[1]?.trim()||''}" onchange="bkAvrLoadRooms('${bookingId}')">
        </div>
      </div>
      <div class="form-group"><label class="form-label">上课方式与校区</label>
        <select id="avr_loc" onchange="bkAvrLoadRooms('${bookingId}')">${BK_LOC_OPTS.map(([k,l])=>`<option value="${k}"${(b.location||'online')===k?' selected':''}>${l}</option>`).join('')}</select></div>
      <div class="form-group" id="avr_meet_wrap" style="display:none"><label class="form-label">会议链接（线上课，建议填写；不填则由老师在老师端补）</label>
        <input id="avr_meeting" value="${bkSelfEsc(b.vip_meeting_url || '')}" placeholder="https://meeting.tencent.com/…">
        <div id="avr_meet_tip" style="font-size:10px;color:var(--text-3);margin-top:4px"></div></div>
      <div class="form-group" id="avr_room_wrap" style="display:none"><label class="form-label">教室（已保留教室的预约，换校区 / 时间后需重新选，会同步排课系统）</label>
        <div id="avr_room_box"></div></div>
      <div class="form-group"><label class="form-label">调整原因（必填）</label>
        <select id="avr_reason_select" onchange="document.getElementById('avr_reason_other').style.display=this.value==='其他'?'block':'none'">
          <option value="">请选择</option>
          <option>教室已满</option>
          <option>学生迟到</option>
          <option>学生请假</option>
          <option>学生生病</option>
          <option>老师临时有事</option>
          <option>其他</option>
        </select>
        <input id="avr_reason_other" placeholder="请说明具体原因" style="display:none;margin-top:6px">
      </div>
      <div style="display:flex;gap:8px;margin-top:14px">
        <button class="btn btn-primary btn-sm" onclick="saveAdminVipReschedule('${bookingId}')">保存</button>
        <button class="btn btn-outline btn-sm" onclick="document.getElementById('adminVipRescheduleModal').remove()">取消</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  if (b.admin_review === 'room_wait') document.getElementById('avr_reason_select').value = '教室已满';
  bkAvrLoadRooms(bookingId);
}
const BK_LOC_OPTS = [['online','线上'],['offline_takadanobaba','线下 · 高田马场'],['offline_ichigaya','线下 · 市谷'],['both_takadanobaba','线上线下均可 · 高田马场'],['both_ichigaya','线上线下均可 · 市谷']];
function bkAvrOffline(loc){ return !!loc && (loc.startsWith('offline') || loc.startsWith('both')); }
// 已保留教室的预约（有排课记录）：按新校区 / 日期 / 时间列出空的 VIP 教室和大教室，必须重新选
async function bkAvrLoadRooms(id){
  const b = cachedBookings.find(x => x.id === id); if (!b) return;
  const wrap = document.getElementById('avr_room_wrap'), box = document.getElementById('avr_room_box'); if (!wrap || !box) return;
  const loc = document.getElementById('avr_loc').value;
  const holds = !!b.sched_booking_id && b.admin_review !== 'room_wait';
  const online = loc === 'online' || loc.startsWith('both');
  document.getElementById('avr_meet_wrap').style.display = online ? '' : 'none';
  document.getElementById('avr_meet_tip').textContent = (online && holds && !bkAvrOffline(loc)) ? '改成线上后，原来保留的教室会自动释放' : '';
  wrap.style.display = (holds && bkAvrOffline(loc)) ? '' : 'none';
  if (wrap.style.display === 'none') return;
  const date = document.getElementById('avr_date').value, st = document.getElementById('avr_start').value, en = document.getElementById('avr_end').value;
  if (!date || !st || !en || st >= en) { box.innerHTML = '<div style="font-size:11px;color:var(--text-3)">请先填好日期和时间</div>'; return; }
  const tok = window.__avrTok = (window.__avrTok || 0) + 1;
  box.innerHTML = '<div style="font-size:11px;color:var(--text-3)">查询教室中…</div>';
  try{
    const rs = await bkvLoadRooms(bkvCampus(loc), date, st, en, b.sched_booking_id);
    if (tok !== window.__avrTok) return;
    window.__avrRooms = [...rs.vip, ...rs.big];
    const fv = rs.vip.filter(r => !r.conf.length), fb = rs.big.filter(r => !r.conf.length);
    if (!fv.length && !fb.length) { box.innerHTML = '<div style="font-size:12px;color:var(--danger)">该时段 VIP 教室和大教室都已排满，请换时间或校区</div><select id="avr_room" style="display:none"><option value=""></option></select>'; return; }
    const keep = bkvCampus(loc) === bkvCampus(b.location) ? [...fv, ...fb].find(r => r.name === b.vip_room) : null;
    const def = keep || fv[0] || null;
    const opt = r => `<option value="${r.id}"${def && String(def.id) === String(r.id) ? ' selected' : ''}>${bkSelfEsc(r.name)}${r.capacity ? '（' + r.capacity + '人）' : ''}</option>`;
    box.innerHTML = `<select id="avr_room"><option value="">请选择教室</option>${fv.length ? '<optgroup label="VIP 教室">' + fv.map(opt).join('') + '</optgroup>' : ''}${fb.length ? '<optgroup label="大教室' + (fv.length ? '' : '（VIP 已满）') + '">' + fb.map(opt).join('') + '</optgroup>' : ''}</select>`;
  }catch(e){ if (tok === window.__avrTok) box.innerHTML = '<div style="font-size:12px;color:var(--danger)">教室查询失败：' + bkSelfEsc(bkvErr(e)) + '</div>'; }
}

async function saveAdminVipReschedule(bookingId) {
  const b = cachedBookings.find(x => x.id === bookingId);
  if (!b) return;
  const date = document.getElementById('avr_date').value;
  const start = document.getElementById('avr_start').value;
  const end = document.getElementById('avr_end').value;
  const reasonSel = document.getElementById('avr_reason_select').value;
  const reasonOther = document.getElementById('avr_reason_other').value.trim();
  const reason = reasonSel === '其他' ? reasonOther : reasonSel;
  if (!date || !start || !end) { alert('请填写完整的新日期和时间'); return; }
  if (!reason) { alert('请填写调整原因'); return; }
  const timeRange = `${start}\u2013${end}`;
  const loc = document.getElementById('avr_loc').value;
  const off = bkAvrOffline(loc);
  const holds = !!b.sched_booking_id && b.admin_review !== 'room_wait';
  const roomId = holds && off ? ((document.getElementById('avr_room') || {}).value || '') : '';
  if (holds && off && !roomId) { alert('这条预约已保留教室，请选择新的教室（换校区 / 时间后原教室不再适用）'); return; }
  const room = roomId ? (window.__avrRooms || []).find(r => String(r.id) === String(roomId)) : null;
  const btn = document.querySelector('#adminVipRescheduleModal .btn-primary'); if (btn) btn.disabled = true;
  try {
    const patch = { slot_date: date, slot_time_range: timeRange, location: loc, reschedule_reason: reason, reschedule_by: 'admin' };
    patch.vip_meeting_url = (loc === 'online' || loc.startsWith('both')) ? ((document.getElementById('avr_meeting') || {}).value || '').trim() : '';
    // 教室已满待调整：老师之前占的旧时间教室一并释放（通过时按新时间重新占）
    if (b.admin_review === 'room_wait' && b.sched_booking_id) {
      try { await sb(`/rest/v1/sched_bookings?id=eq.${b.sched_booking_id}`, 'DELETE'); }
      catch (e0) { alert('释放原教室失败，未保存：' + bkvErr(e0)); if (btn) btn.disabled = false; return; }
      patch.sched_booking_id = null;
    } else if (holds && !off) {
      // 改成线上：释放教室
      try { await sb(`/rest/v1/sched_bookings?id=eq.${b.sched_booking_id}`, 'DELETE'); }
      catch (e0) { alert('释放原教室失败，未保存：' + bkvErr(e0)); if (btn) btn.disabled = false; return; }
      patch.sched_booking_id = null; patch.vip_room = '';
    } else if (holds && room) {
      // 保留教室的预约：排课记录改到新教室 / 新日期 / 新时间（冲突由数据库触发器拦下，拦下就不保存）
      const moved = { room_id: room.id, booking_date: date, start_time: start, end_time: end, weekday: bkvWeekday(date), status: 'confirmed', reviewed_at: new Date().toISOString() };
      let rows = null;
      try { rows = await sb(`/rest/v1/sched_bookings?id=eq.${b.sched_booking_id}`, 'PATCH', moved); }
      catch (e0) {
        if (!/42501|row-level security/i.test(e0.message || '')) { alert('教室预约失败，未保存：' + bkvErr(e0)); if (btn) btn.disabled = false; return; }
        try { rows = await sb(`/rest/v1/sched_bookings?id=eq.${b.sched_booking_id}`, 'PATCH', Object.assign({}, moved, { status: 'pending', reviewed_at: null })); }
        catch (e1) { alert('教室预约失败，未保存：' + bkvErr(e1)); if (btn) btn.disabled = false; return; }
      }
      if (!(Array.isArray(rows) && rows.length)) {
        // 排课记录已不存在：按这条预约重建
        const rec = { room_id: room.id, kind: 'vip', title: 'VIP·' + ((typeof majorLabel === 'function' && majorLabel(bkRealMajor(b))) || b.name),
          user_name: b.assigned_teacher || '', student_name: b.name, recurrence: 'once', weekday: bkvWeekday(date), booking_date: date,
          start_time: start, end_time: end, uses_meeting: false, meeting_account_id: null, show_title: false,
          status: 'confirmed', reviewed_at: new Date().toISOString(), created_by: bkSelfWho(), note: '教务调整' };
        try {
          let ins;
          try { ins = await sb('/rest/v1/sched_bookings', 'POST', rec); }
          catch (e2) { if (!/42501|row-level security/i.test(e2.message || '')) throw e2; ins = await sb('/rest/v1/sched_bookings', 'POST', Object.assign({}, rec, { status: 'pending', reviewed_at: null })); }
          patch.sched_booking_id = ins[0].id;
        } catch (e3) { alert('教室预约失败，未保存：' + bkvErr(e3)); if (btn) btn.disabled = false; return; }
      }
      patch.vip_room = room.name;
    }
    const descBefore = vipNoticeDesc(b), sameSlot = b.slot_date === date && String(b.slot_time_range || '') === timeRange && (b.location || 'online') === loc;
    if (vipReqPending(b)) patch.change_request = vipReqHandled(b, 'accepted');   // 学生申请改期：同意
    await sb(`/rest/v1/bookings?id=eq.${bookingId}`, 'PATCH', patch);
    Object.assign(b, patch);
    document.getElementById('adminVipRescheduleModal').remove();
    renderBookingPage(document.getElementById('mainContent'));
    if (sameSlot && room) vipNoticeModal(b, 'room_changed', { by: '教务安排' }, '教室已调整');
    else vipNoticeModal(b, 'changed', { from: descBefore, to: vipNoticeDesc(b), reason }, '已调整');
  } catch (e) { alert('保存失败：' + e.message); if (btn) btn.disabled = false; }
}

// ══════════════════════════════════
// 教务补录预约（面谈 / VIP）——不到万不得已不要用
// 只建预约本身（时间、老师、学生、类型、地点）；不代填老师的记录、不代替学生确认。
// 补录的预约永久带「教务补录」标签（manual_entry），必须填补录原因；VIP 不扣课时（老师填上课记录时才扣）。
// ══════════════════════════════════
let bkmKind='daily', bkmStu=null;
function bkmCan(){ return bkIsAdmin()||!!(typeof ACCESS_KEY!=='undefined'&&ACCESS_KEY&&ACCESS_KEY._asTeacher&&ACCESS_KEY._asTeacher.position==='lead'); }
function bkmBtnHtml(kind){ return bkmCan()?`<button class="btn btn-outline btn-sm" style="font-size:10px;color:var(--text-3);border-color:var(--border-light)" onclick="openManualBooking('${kind}')">补录预约</button><button class="btn btn-outline btn-sm" style="font-size:10px;color:var(--text-3);border-color:var(--border-light)" onclick="openBatchBooking()">批量补录</button>`:''; }
function bkmOffline(loc){ return !!loc&&loc.startsWith('offline'); }
function openManualBooking(kind){
  if(!bkmCan()) return;
  if(!confirm('补录只用于老师和学生都确实无法自己预约的情况。补录的预约会永久标记「教务补录」。确定继续？')) return;
  bkmKind=kind==='vip'?'vip':'daily'; bkmStu=null;
  const old=document.getElementById('bkmModal'); if(old) old.remove();
  const e=bkSelfEsc;
  const kinds=[['daily','日常学习'],['plan','计划书'],['mock','模拟面试'],['vip','VIP']];
  const m=document.createElement('div');
  m.id='bkmModal';
  m.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML=`<div style="background:var(--surface);border-radius:6px;padding:20px;max-width:440px;width:100%;max-height:90vh;overflow-y:auto">
    <div style="font-size:13px;font-weight:600;margin-bottom:4px">补录预约</div>
    <div style="font-size:11px;color:var(--text-3);margin-bottom:14px">只建预约本身，老师的记录仍由老师填写；补录后永久标记「教务补录」。</div>
    <div class="form-group"><label class="form-label">类型</label>
      <div id="bkm_kinds" style="display:flex;flex-wrap:wrap;gap:6px">${kinds.map(([k,l])=>`<div class="filter-chip${bkmKind===k?' active':''}" data-k="${k}" onclick="bkmSetKind('${k}')" style="padding:3px 10px">${l}</div>`).join('')}</div></div>
    <div class="form-group"><label class="form-label">学生（在籍，必选）</label>
      <input id="bkm_q" placeholder="搜索姓名（汉字 / 拼音首字母）/ 专业…" oninput="searchBox(this,bkmSearch)" autocomplete="off">
      <div id="bkm_res" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px"></div>
      <div id="bkm_sel" style="font-size:12px;margin-top:6px;color:var(--text-3)">还没有选择学生</div></div>
    <div class="form-group"><label class="form-label">老师（必选）</label>
      <input id="bkm_tq" placeholder="搜索老师（汉字 / 拼音首字母）" oninput="bkmRenderTeachers()" autocomplete="off" style="margin-bottom:4px">
      <div id="bkm_thint" style="font-size:10px;color:var(--text-3);margin-bottom:6px"></div>
      <select id="bkm_teacher"><option value="">加载中…</option></select></div>
    <div class="form-group"><label class="form-label">日期</label><input type="date" id="bkm_date" onchange="bkmLoadRooms()"></div>
    <div class="form-group"><label class="form-label">时间段</label>
      <div style="display:grid;grid-template-columns:1fr 16px 1fr;gap:4px;align-items:center">
        <input type="time" id="bkm_start" onchange="bkmLoadRooms()"><div style="text-align:center;font-size:11px;color:var(--text-3)">—</div><input type="time" id="bkm_end" onchange="bkmLoadRooms()">
      </div></div>
    <div class="form-group"><label class="form-label">上课方式与校区</label>
      <select id="bkm_loc" onchange="bkmLoadRooms()">${BK_LOC_OPTS.slice(0,3).map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select></div>
    <div class="form-group" id="bkm_room_wrap" style="display:none"><label class="form-label">教室（VIP 线下，会同步排课系统）</label><div id="bkm_room_box"></div></div>
    <div class="form-group" id="bkm_meet_wrap" style="display:none"><label class="form-label">会议链接（VIP 线上，可选；不填由老师在老师端补）</label><input id="bkm_meeting" placeholder="https://meeting.tencent.com/…"></div>
    <div class="form-group"><label class="form-label">补录原因（必填）</label><textarea id="bkm_reason" rows="2" placeholder="为什么老师和学生都无法自己预约"></textarea></div>
    <div style="display:flex;gap:8px;margin-top:14px">
      <button class="btn btn-primary btn-sm" id="bkm_save" onclick="saveManualBooking()">保存</button>
      <button class="btn btn-outline btn-sm" onclick="document.getElementById('bkmModal').remove()">取消</button>
    </div></div>`;
  document.body.appendChild(m);
  bkmSetKind(bkmKind);
  bkmEnsureTeachers();
}
// 加载老师名单（单条 / 批量补录共用）：已有就不重复加载，失败抛错
async function bkmLoadTeachers(){
  if(cachedTeachers&&cachedTeachers.length) return;
  cachedTeachers=await sb('/rest/v1/teachers?select=id,name,managed_by,domains,majors,tags,position,roles&order=name.asc');
}
async function bkmEnsureTeachers(){
  try{ await bkmLoadTeachers(); }
  catch(e){ const sel=document.getElementById('bkm_teacher'); if(sel) sel.innerHTML='<option value="">老师加载失败，请关闭后重试</option>'; return; }
  bkmRenderTeachers();
}
// 候选老师：视角内（隶属领域 / 负责领域 / 负责专业任一）＋ 所选学生的 VIP 老师 / 负责老师；管理员全部视角 = 全部
function bkmTeacherPool(stu){
  if(stu===undefined) stu=bkmStu;
  const rel=stu?new Set([...(stu.vip_teachers||[]),...(stu.owner_teachers||[])]):new Set();
  const isDomainAccount=typeof ACCESS_KEY!=='undefined'&&ACCESS_KEY&&!ACCESS_KEY.invalid&&!ACCESS_KEY.is_admin;
  return (cachedTeachers||[]).filter(t=>{
    if(rel.has(t.name)) return true;
    if(isDomainAccount){ const tags=t.tags||[]; if(tags.includes('营业老师')||tags.includes('保录老师')) return false; }
    if(scopeAll()) return true;
    return (t.managed_by||[]).some(scopeHasDomain)||(t.domains||[]).some(scopeHasDomain)||(t.majors||[]).some(scopeMajor);
  });
}
// 按专业挑老师（重新分配 / 补录共用）：负责该专业、且不是营业 / 保录老师
function teachersOfMajor(teachers, major){
  if(!major) return [];
  return (teachers||[]).filter(t=>{ const g=t.tags||[]; return !(g.includes('营业老师')||g.includes('保录老师'))&&(t.majors||[]).includes(major); });
}
function teacherMajorHint(major, hasOwn, where){
  if(!major) return '这位学生没有专业信息，请在'+where+'搜索';
  const lbl=typeof majorLabel==='function'?majorLabel(major):(MAJORS[major]||major);
  return hasOwn?`显示「${lbl}」专业的老师；要安排其他老师请在${where}搜索`:`没有「${lbl}」专业的老师，请在${where}搜索`;
}
function bkmRenderTeachers(){
  const sel=document.getElementById('bkm_teacher'); if(!sel) return;
  const e=bkSelfEsc, cur=sel.value, q=(document.getElementById('bkm_tq')||{}).value||'';
  const vipT=new Set(bkmStu?(bkmStu.vip_teachers||[]):[]), ownT=new Set(bkmStu?(bkmStu.owner_teachers||[]):[]);
  const rank=t=>(bkmKind==='vip'&&vipT.has(t.name))?0:ownT.has(t.name)?1:(vipT.has(t.name)?2:3);
  const label=t=>t.name+((bkmKind==='vip'&&vipT.has(t.name))||(vipT.has(t.name)&&!ownT.has(t.name))?'（该生VIP老师）':ownT.has(t.name)?'（该生负责老师）':'');
  const pool=bkmTeacherPool(), qt=q.trim();
  const majorSet=new Set(bkmStu?teachersOfMajor(pool,bkmStu.major).map(t=>t.name):[]);
  const list=pool.filter(t=>qt?searchMatch(q,[t.name]):(rank(t)<3||majorSet.has(t.name))).sort((a,b)=>rank(a)-rank(b));
  const hintEl=document.getElementById('bkm_thint');
  if(hintEl) hintEl.textContent=bkmStu?(qt?'':teacherMajorHint(bkmStu.major,majorSet.size>0,'上面')):'先选学生，再显示其专业的老师';
  const top=list.filter(t=>rank(t)<3);
  sel.innerHTML='<option value="">请选择老师</option>'+list.map(t=>`<option value="${e(t.name)}">${e(label(t))}</option>`).join('');
  if(cur&&list.some(t=>t.name===cur)) sel.value=cur;
  else if(!cur&&top.length===1&&!q) sel.value=top[0].name;
}
function bkmSetKind(k){
  bkmKind=k;
  document.querySelectorAll('#bkm_kinds .filter-chip').forEach(c=>c.classList.toggle('active',c.dataset.k===k));
  if(bkmStu) bkmRenderTeachers();
  bkmLoadRooms();
}
function bkmSearch(){
  const q=(document.getElementById('bkm_q').value||'').trim(), box=document.getElementById('bkm_res'); if(!box) return;
  if(!q){ box.innerHTML=''; return; }
  const list=bkClaimStudents().filter(s=>(s.status==='active'||!s.status)&&matchesStudentSearch(s,q)).slice(0,8);
  box.innerHTML=list.length?list.map(s=>`<div class="filter-chip" style="padding:3px 10px" onclick="bkmPickStu('${s.id}')">${bkSelfEsc(s.name)}<span style="color:var(--text-3);margin-left:4px">${bkSelfEsc(MAJORS[s.major]||s.major||'')}</span></div>`).join(''):'<span style="font-size:11px;color:var(--text-3)">没有找到在籍学生</span>';
}
function bkmPickStu(id){
  const s=(cachedStudents||[]).find(x=>x.id===id); if(!s) return;
  bkmStu=s;
  document.getElementById('bkm_sel').innerHTML=`已选：<strong style="color:var(--text)">${bkSelfEsc(s.name)}</strong> · ${bkSelfEsc(MAJORS[s.major]||s.major||'')}`;
  document.getElementById('bkm_res').innerHTML=''; document.getElementById('bkm_q').value='';
  const sel=document.getElementById('bkm_teacher'); if(sel) sel.value='';
  bkmRenderTeachers();
}
async function bkmLoadRooms(){
  const loc=document.getElementById('bkm_loc'); if(!loc) return;
  const vip=bkmKind==='vip', off=bkmOffline(loc.value);
  document.getElementById('bkm_meet_wrap').style.display=(vip&&loc.value==='online')?'':'none';
  const wrap=document.getElementById('bkm_room_wrap'), box=document.getElementById('bkm_room_box');
  wrap.style.display=(vip&&off)?'':'none';
  if(!(vip&&off)) return;
  const date=document.getElementById('bkm_date').value, st=document.getElementById('bkm_start').value, en=document.getElementById('bkm_end').value;
  if(!date||!st||!en||st>=en){ box.innerHTML='<div style="font-size:11px;color:var(--text-3)">请先填好日期和时间</div>'; return; }
  const tok=window.__bkmTok=(window.__bkmTok||0)+1;
  box.innerHTML='<div style="font-size:11px;color:var(--text-3)">查询教室中…</div>';
  try{
    const rs=await bkvLoadRooms(bkvCampus(loc.value),date,st,en);
    if(tok!==window.__bkmTok) return;
    window.__bkmRooms=[...rs.vip,...rs.big];
    const fv=rs.vip.filter(r=>!r.conf.length), fb=rs.big.filter(r=>!r.conf.length);
    if(!fv.length&&!fb.length){ box.innerHTML='<div style="font-size:12px;color:var(--danger)">该时段 VIP 教室和大教室都已排满，请换时间或校区</div>'; return; }
    const opt=r=>`<option value="${r.id}">${bkSelfEsc(r.name)}${r.capacity?'（'+r.capacity+'人）':''}</option>`;
    box.innerHTML=`<select id="bkm_room"><option value="">请选择教室</option>${fv.length?'<optgroup label="VIP 教室">'+fv.map(opt).join('')+'</optgroup>':''}${fb.length?'<optgroup label="大教室'+(fv.length?'':'（VIP 已满）')+'">'+fb.map(opt).join('')+'</optgroup>':''}</select>`;
  }catch(e){ if(tok===window.__bkmTok) box.innerHTML='<div style="font-size:12px;color:var(--danger)">教室查询失败：'+bkSelfEsc(bkvErr(e))+'</div>'; }
}
async function saveManualBooking(){
  const g=id=>(document.getElementById(id)||{}).value||'';
  const stu=bkmStu, teacher=g('bkm_teacher'), date=g('bkm_date'), st=g('bkm_start'), en=g('bkm_end'), loc=g('bkm_loc'), reason=g('bkm_reason').trim();
  if(!stu){ alert('请选择学生'); return; }
  if(!teacher){ alert('请选择老师'); return; }
  if(!date||!st||!en){ alert('请填写日期和时间段'); return; }
  if(st>=en){ alert('结束时间必须晚于开始时间'); return; }
  if(!reason){ alert('请填写补录原因'); return; }
  const vip=bkmKind==='vip', off=bkmOffline(loc);
  const roomId=(vip&&off)?g('bkm_room'):'';
  if(vip&&off&&!roomId){ alert('VIP 线下课请选择教室'); return; }
  const room=roomId?(window.__bkmRooms||[]).find(r=>String(r.id)===String(roomId)):null;
  const btn=document.getElementById('bkm_save'); if(btn) btn.disabled=true;
  try{
    await bkmInsert({stu,teacher,kind:bkmKind,date,st,en,loc,reason,room,meeting:g('bkm_meeting').trim()});
    document.getElementById('bkmModal').remove();
    bkSection=vip?'vip':'regular';
    renderBookingPage(document.getElementById('mainContent'));
  }catch(e){ alert('补录失败：'+bkvErr(e)); if(btn) btn.disabled=false; }
}
// 单条 / 批量补录共用：建预约本身（VIP 线下有教室时同时写排课系统，预约没建成就回滚教室）
function bkmNewId(){ let n=Date.now(); const used=new Set((cachedBookings||[]).map(b=>String(b.id))); while(used.has(String(n))) n++; return String(n); }
async function bkmInsert(p){
  const {stu,teacher,kind,date,st,en,loc,reason,room,meeting}=p;
  const vip=kind==='vip';
  const who=bkSelfWho(), now=new Date().toISOString();
  let schedId=null;
  {
    if(room){
      const rec={room_id:room.id,kind:'vip',title:'VIP·'+((typeof majorLabel==='function'&&majorLabel(stu.major))||stu.name),
        user_name:teacher,student_name:stu.name,recurrence:'once',weekday:bkvWeekday(date),booking_date:date,
        start_time:st,end_time:en,uses_meeting:false,meeting_account_id:null,show_title:false,
        status:'confirmed',reviewed_at:now,created_by:who,note:'教务补录'};
      let ins;
      try{ ins=await sb('/rest/v1/sched_bookings','POST',rec); }
      catch(e1){
        if(!/42501|row-level security/i.test(e1.message||'')) throw e1;
        ins=await sb('/rest/v1/sched_bookings','POST',Object.assign({},rec,{status:'pending',reviewed_at:null}));
      }
      schedId=ins[0].id;
    }
    const mins=(Number(en.slice(0,2))*60+Number(en.slice(3,5)))-(Number(st.slice(0,2))*60+Number(st.slice(3,5)));
    const row={
      id:bkmNewId(), name:stu.name, major:stu.major||'', student_id:stu.id,
      type:kind, slot_id:null, slot_date:date, slot_time_range:`${st}–${en}`,
      assigned_teacher:teacher, location:loc, status:'confirmed', needs:'',
      manual_entry:true, manual_reason:reason, manual_by:who
    };
    if(vip){
      row.duration=null;
      if(room){ row.vip_room=room.name; row.sched_booking_id=schedId; }
      if(loc==='online'&&meeting) row.vip_meeting_url=meeting;
    }else{
      row.duration=mins; row.urgency='low'; row.actual_time=`${date}T${st}`;   // 面谈时间（和老师确认预约时填的一样），工作记录按它计算
    }
    try{ await sb('/rest/v1/bookings','POST',row); }
    catch(e2){
      if(schedId){ try{ await sb(`/rest/v1/sched_bookings?id=eq.${schedId}`,'DELETE'); }catch(_){} }   // 预约没建成，释放刚占的教室
      throw e2;
    }
    cachedBookings.push(row);
    return row;
  }
}

// ══════════════════════════════════
// 批量补录：复制表头到 Excel 填写 → 整块粘贴回来 → 预览校验 → 保存（每行保存逻辑同单条补录 bkmInsert）
// ══════════════════════════════════
const BKB_COLS=[
  ['type','类型',['类型','种类','预约类型']],
  ['stu','学生姓名',['学生姓名','学生','姓名','名前']],
  ['teacher','老师',['老师','教师','担当']],
  ['date','日期',['日期','日','预约日期']],
  ['start','开始',['开始','开始时间','起始']],
  ['end','结束',['结束','结束时间','终了']],
  ['loc','上课方式',['上课方式','方式','校区','上课方式与校区']],
  ['room','教室',['教室']],
  ['reason','补录原因',['补录原因','原因','补录理由']]
];
const BKB_KIND_LABEL={daily:'日常学习',plan:'计划书',mock:'模拟面试',vip:'VIP'};
const BKB_LOC_LABEL={online:'线上',offline_takadanobaba:'线下·高马',offline_ichigaya:'线下·市谷'};
let bkb={rows:[],common:'',tok:0,roomCache:{},done:null};
function bkbTsv(rows){ return rows.map(r=>r.map(c=>String(c==null?'':c).replace(/[\t\r\n]+/g,' ')).join('\t')).join('\n'); }
function bkbHeaderTsv(){ return BKB_COLS.map(c=>c[1]).join('\t'); }
function bkbCopy(t){
  const fb=()=>{ const ta=document.createElement('textarea'); ta.value=t; document.body.appendChild(ta); ta.select(); try{ document.execCommand('copy'); alert('已复制'); }catch(_){ alert('复制失败，请手动选中复制'); } ta.remove(); };
  if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(()=>alert('已复制'),fb); else fb();
}
function bkbCopyHeader(){ bkbCopy(bkbHeaderTsv()); }
function bkbTemplate(){
  if(typeof XLSX==='undefined'){ alert('Excel 组件未加载，请刷新页面'); return; }
  const wb=XLSX.utils.book_new();
  const ws=XLSX.utils.aoa_to_sheet([BKB_COLS.map(c=>c[1]),
    ['日常学习','张三','李老师','2026/10/1','14:00','15:00','线上','','老师和学生都无法自己预约'],
    ['VIP','李四','王老师','2026/10/2','14:00','16:00','线下·高马','','']]);
  ws['!cols']=[10,12,12,12,8,8,12,10,28].map(w=>({wch:w}));
  XLSX.utils.book_append_sheet(wb,ws,'补录预约');
  const ins=XLSX.utils.aoa_to_sheet([['列','必填','写法'],
    ['类型','必填','日常学习 / 计划书 / 模拟面试 / VIP'],
    ['学生姓名','必填','和学生档案一致'],
    ['老师','必填','和老师名单一致'],
    ['日期','必填','2026/10/1、2026-10-01、10/1（默认今年）都可以'],
    ['开始','必填','14:00（也可以在这一格写 14:00-16:00，结束留空）'],
    ['结束','必填','16:00'],
    ['上课方式','必填','线上 / 线下·高马 / 线下·市谷'],
    ['教室','','VIP 线下才需要；可留空，系统自动安排'],
    ['补录原因','','每行单独的原因；空着就用弹窗里统一填的原因']]);
  ins['!cols']=[{wch:10},{wch:8},{wch:60}];
  XLSX.utils.book_append_sheet(wb,ins,'填写说明');
  XLSX.writeFile(wb,'批量补录预约模板.xlsx');
}
// ── 解析 ──
function bkbN(v){ return String(v==null?'':v).normalize('NFKC').trim(); }
function bkbIso(y,m,d){ const dt=new Date(Date.UTC(y,m-1,d)); if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==m-1||dt.getUTCDate()!==d) return ''; return dt.toISOString().slice(0,10); }
function bkbToday(){ const d=new Date(); return bkbIso(d.getFullYear(),d.getMonth()+1,d.getDate()); }
function bkbParseDate(v){
  const t=bkbN(v); if(!t) return '';
  let m;
  if(/^\d{5}(\.\d+)?$/.test(t)){ const dt=new Date(Date.UTC(1899,11,30)+Math.floor(Number(t))*86400000); return dt.toISOString().slice(0,10); }   // Excel 序列号
  if((m=t.match(/^(\d{4})[-\/.年](\d{1,2})[-\/.月](\d{1,2})日?$/))) return bkbIso(+m[1],+m[2],+m[3]);
  if((m=t.match(/^(\d{1,2})[-\/.月](\d{1,2})日?$/))) return bkbIso(new Date().getFullYear(),+m[1],+m[2]);
  return '';
}
function bkbParseTime(v){
  const t=bkbN(v); if(!t) return '';
  let m;
  if(/^0?\.\d+$/.test(t)||/^0\.\d+$/.test(t)){ const mins=Math.round(Number(t)*1440); return String(Math.floor(mins/60)%24).padStart(2,'0')+':'+String(mins%60).padStart(2,'0'); }   // Excel 时间小数
  if((m=t.match(/^(\d{1,2})[:：时点](\d{2})?分?(?::\d{2})?$/))){ const h=+m[1], mi=m[2]?+m[2]:0; if(h>23||mi>59) return ''; return String(h).padStart(2,'0')+':'+String(mi).padStart(2,'0'); }
  if((m=t.match(/^(\d{2})(\d{2})$/))){ const h=+m[1], mi=+m[2]; if(h>23||mi>59) return ''; return m[1]+':'+m[2]; }
  return '';
}
function bkbKind(v){
  const t=bkbN(v).toLowerCase();
  if(!t) return '';
  if(t==='vip'||t.startsWith('vip')) return 'vip';
  if(/日常|面谈|daily/.test(t)) return 'daily';
  if(/计划书|plan/.test(t)) return 'plan';
  if(/模拟|mock/.test(t)) return 'mock';
  return '';
}
function bkbLoc(v){
  const t=bkbN(v).replace(/\s+/g,'');
  if(!t) return '';
  if(/^(线上|online|网课|远程)$/i.test(t)) return 'online';
  if(/offline_(takadanobaba|ichigaya)/.test(t)) return t.match(/offline_(takadanobaba|ichigaya)/)[0];
  if(/线下|到校|面对面/.test(t)){
    if(/高马|高田|takadanobaba/i.test(t)) return 'offline_takadanobaba';
    if(/市谷|ichigaya/i.test(t)) return 'offline_ichigaya';
  }
  return '';
}
function bkbParseText(text){
  const lines=String(text||'').replace(/\r/g,'').split('\n').map(l=>l.split('\t'));
  let rows=lines.filter(l=>l.some(c=>bkbN(c)));
  if(!rows.length) return [];
  let map=BKB_COLS.map((_,i)=>i);   // 没有表头就按固定顺序
  const first=rows[0].map(c=>bkbN(c));
  const hits=first.map(c=>BKB_COLS.findIndex(col=>col[2].some(a=>bkbN(a)===c)));
  if(hits.filter(h=>h>=0).length>=3){
    map=BKB_COLS.map((col,i)=>hits.indexOf(i));   // map[i] = 该字段所在的列号（-1 = 没这列）
    rows=rows.slice(1);
  }
  return rows.map(r=>{
    const o={}; BKB_COLS.forEach((col,i)=>{ o[col[0]]=map[i]>=0?bkbN(r[map[i]]):''; });
    o.stuId=''; o.skip=false; return o;
  });
}
function bkbOnPaste(){ bkb.done=null; bkb.rows=bkbParseText(document.getElementById('bkb_text').value); bkbValidate(); }
function bkbOnFile(inp){
  const f=inp.files&&inp.files[0]; if(!f) return;
  if(typeof XLSX==='undefined'){ alert('Excel 组件未加载，请刷新页面'); return; }
  const rd=new FileReader();
  rd.onload=()=>{
    try{
      const wb=XLSX.read(rd.result,{type:'array'}), ws=wb.Sheets[wb.SheetNames[0]];
      const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:''});
      document.getElementById('bkb_text').value=bkbTsv(aoa);
      bkbOnPaste();
    }catch(e){ alert('读取 Excel 失败：'+e.message); }
    inp.value='';
  };
  rd.readAsArrayBuffer(f);
}
// ── 校验 ──
function bkbActiveStudents(){ return (cachedStudents||[]).filter(s=>s.status==='active'||!s.status); }
function bkbTimeRange(b){ const tp=bkvTimeParts(b.slot_time_range); return tp; }
async function bkbRooms(campus,date,st,en){
  const k=[campus,date,st,en].join('|');
  if(!bkb.roomCache[k]) bkb.roomCache[k]=bkvLoadRooms(campus,date,st,en);
  return bkb.roomCache[k];
}
async function bkbValidate(){
  const tok=++bkb.tok;
  bkbRender();
  if(!(cachedTeachers&&cachedTeachers.length)){   // 老师名单还没加载：先加载再校验，不要全部报「找不到老师」
    try{ await bkmLoadTeachers(); }
    catch(e){ if(tok===bkb.tok){ const box=document.getElementById('bkb_preview'); if(box) box.innerHTML='<div style="font-size:12px;color:var(--danger)">老师名单加载失败，请关闭后重试</div>'; } return; }
    if(tok!==bkb.tok) return;
  }
  const today=bkbToday(), view=bkClaimStudents(), act=bkbActiveStudents();
  const seen=[];          // 这次粘贴里已确定可保存的行：{stuId,date,st,en,n}
  const taken=[];         // 这次粘贴里已自动/指定的教室：{roomId,date,st,en}
  for(let i=0;i<bkb.rows.length;i++){
    const r=bkb.rows[i], errs=[], warns=[], x={};
    r._=x; x.errs=errs; x.warns=warns; x.cands=[];
    if(r.skip){ continue; }
    x.kind=bkbKind(r.type); if(!x.kind) errs.push('类型认不出（日常学习 / 计划书 / 模拟面试 / VIP）');
    // 学生
    const nm=bkbN(r.stu);
    if(!nm) errs.push('缺少学生姓名');
    else{
      const inView=view.filter(s=>s.name===nm&&(s.status==='active'||!s.status));
      x.cands=inView;
      if(r.stuId){ x.stu=inView.find(s=>s.id===r.stuId); }
      else if(inView.length===1) x.stu=inView[0];
      if(!x.stu){
        if(inView.length>1) errs.push('同名学生有 '+inView.length+' 位，请在行内选择');
        else if(act.some(s=>s.name===nm)) errs.push('该学生不在当前视角范围内');
        else errs.push('找不到在籍学生「'+nm+'」');
      }
    }
    // 老师
    const tn=bkbN(r.teacher);
    if(!tn) errs.push('缺少老师');
    else if(!bkmTeacherPool(x.stu||null).some(t=>t.name===tn)) errs.push('找不到老师「'+tn+'」（需在当前视角内，或是该生的 VIP / 负责老师）');
    // 日期时间
    x.date=bkbParseDate(r.date); if(!x.date) errs.push(bkbN(r.date)?'日期格式认不出':'缺少日期');
    let sRaw=r.start, eRaw=r.end;
    if(!bkbN(eRaw)){ const m=bkbN(sRaw).match(/^(.+?)\s*[-–—~～]\s*(.+)$/); if(m){ sRaw=m[1]; eRaw=m[2]; } }
    x.st=bkbParseTime(sRaw); x.en=bkbParseTime(eRaw);
    if(!x.st) errs.push(bkbN(sRaw)?'开始时间认不出':'缺少开始时间');
    if(!x.en) errs.push(bkbN(eRaw)?'结束时间认不出':'缺少结束时间');
    if(x.st&&x.en&&x.st>=x.en) errs.push('结束必须晚于开始');
    x.loc=bkbLoc(r.loc); if(!x.loc) errs.push(bkbN(r.loc)?'上课方式认不出（线上 / 线下·高马 / 线下·市谷）':'缺少上课方式');
    x.reason=bkbN(r.reason)||bkbN(bkb.common); if(!x.reason) errs.push('缺少补录原因（行内填或填统一原因）');
    // 重复
    const okTime=x.date&&x.st&&x.en&&x.st<x.en;
    if(x.stu&&okTime){
      const sys=(cachedBookings||[]).find(b=>b.student_id===x.stu.id&&b.status!=='cancelled'&&b.slot_date===x.date&&(()=>{ const tp=bkvTimeParts(b.slot_time_range); return tp&&x.st<tp[1]&&tp[0]<x.en; })());
      if(sys) errs.push('已有预约：'+(BKB_KIND_LABEL[sys.type]||sys.type||'')+' '+(sys.slot_time_range||'')+(sys.assigned_teacher?' · '+sys.assigned_teacher:''));
      else{
        const dup=seen.find(o=>o.stuId===x.stu.id&&o.date===x.date&&x.st<o.en&&o.st<x.en);
        if(dup) errs.push('已有预约：本次粘贴第 '+dup.n+' 行（同一学生时间重叠）');
      }
    }
    // 教室：VIP · 线下 · 今天及以后
    x.room=null;
    if(x.kind==='vip'&&bkmOffline(x.loc)&&okTime){
      if(x.date<today){ if(bkbN(r.room)) warns.push('过去的日期不占教室，教室已忽略'); }
      else{
        try{
          const rs=await bkbRooms(bkvCampus(x.loc),x.date,x.st,x.en);
          if(tok!==bkb.tok) return;
          const free=rr=>!rr.conf.length&&!taken.some(t=>String(t.roomId)===String(rr.id)&&t.date===x.date&&x.st<t.en&&t.st<x.en);
          const want=bkbN(r.room);
          if(want){
            const hit=[...rs.vip,...rs.big].find(rr=>rr.name===want)||[...rs.vip,...rs.big].find(rr=>rr.name.includes(want));
            if(!hit) errs.push('找不到教室「'+want+'」（'+bkvCampus(x.loc)+'校区）');
            else if(!free(hit)) errs.push('教室「'+hit.name+'」该时段已被占用');
            else x.room=hit;
          }else{
            x.room=rs.vip.find(free)||rs.big.find(free)||null;
            if(!x.room) warns.push('没有空教室，保存后不占教室，请老师在老师端预约教室');
          }
        }catch(e){ if(tok!==bkb.tok) return; errs.push('教室查询失败：'+bkvErr(e)); }
      }
    }
    if(!errs.length&&x.stu){
      seen.push({stuId:x.stu.id,date:x.date,st:x.st,en:x.en,n:i+1});
      if(x.room) taken.push({roomId:x.room.id,date:x.date,st:x.st,en:x.en});
    }
  }
  if(tok!==bkb.tok) return;
  bkbRender();
}
// ── 界面 ──
function bkbSet(i,f,v){ const r=bkb.rows[i]; if(!r) return; r[f]=v; if(f==='stu') r.stuId=''; if(f==='stu'||f==='teacher'||f==='date'||f==='start'||f==='end'||f==='loc'||f==='type'||f==='room'||f==='reason') bkbValidate(); }
function bkbPickStu(i,id){ bkb.rows[i].stuId=id; bkbValidate(); }
function bkbSkip(i){ const r=bkb.rows[i]; r.skip=!r.skip; if(!r.skip) r._=null; bkbValidate(); }
function bkbCommon(v){ bkb.common=v; bkbValidate(); }
function bkbStat(r){
  if(r.skip) return 'skip';
  if(!r._) return 'wait';
  return r._.errs.length?'err':(r._.warns.length?'warn':'ok');
}
function bkbSummary(){
  const c={ok:0,warn:0,err:0,skip:0}; bkb.rows.forEach(r=>{ const s=bkbStat(r); if(c[s]!=null) c[s]++; });
  return c;
}
function bkbRender(){
  const box=document.getElementById('bkb_preview'); if(!box) return;
  if(bkb.done){
    const d=bkb.done;
    box.innerHTML=`<div style="font-size:13px;margin-bottom:8px">已保存 <strong>${d.saved}</strong> 条${d.left.length?`；以下 <strong style="color:var(--danger)">${d.left.length}</strong> 条未保存`:''}</div>`
      +(d.left.length?`<div style="margin-bottom:8px"><button class="btn btn-outline btn-sm" onclick="bkbCopyLeft()">复制未保存的行</button></div>
      <div style="overflow-x:auto"><table class="data-table" style="font-size:11px;width:100%"><tbody>${d.left.map(l=>`<tr><td style="white-space:nowrap">${bkSelfEsc(l.row.stu)}</td><td style="white-space:nowrap">${bkSelfEsc(l.row.date)} ${bkSelfEsc(l.row.start)}</td><td style="color:var(--danger)">${bkSelfEsc(l.why)}</td></tr>`).join('')}</tbody></table></div>`:'');
    const sv=document.getElementById('bkb_save'); if(sv) sv.style.display='none';
    return;
  }
  const rows=bkb.rows;
  if(!rows.length){ box.innerHTML='<div style="font-size:11px;color:var(--text-3)">还没有数据</div>'; const sv=document.getElementById('bkb_save'); if(sv){ sv.disabled=true; sv.textContent='保存'; } return; }
  const e=bkSelfEsc, c=bkbSummary(), ok=c.ok+c.warn;
  const busy=rows.some(r=>!r.skip&&!r._);
  const stBadge=r=>{ const s=bkbStat(r); return s==='ok'?'<span style="color:#2a7a3a;font-weight:600">✓ 可保存</span>':s==='warn'?'<span style="color:#a0521a;font-weight:600">⚠ 需确认</span>':s==='err'?'<span style="color:var(--danger);font-weight:600">✗ 有错误</span>':s==='skip'?'<span style="color:var(--text-3)">已跳过</span>':'<span style="color:var(--text-3)">校验中…</span>'; };
  const inp=(i,f,v,w,type)=>`<input ${type?`type="${type}" `:''}value="${e(v)}" style="width:${w}px;font-size:11px;padding:2px 4px" onchange="bkbSet(${i},'${f}',this.value)">`;
  const sel=(i,f,opts,cur,w)=>`<select style="width:${w}px;font-size:11px;padding:2px" onchange="bkbSet(${i},'${f}',this.value)">${opts.map(([k,l])=>`<option value="${e(k)}"${k===cur?' selected':''}>${e(l)}</option>`).join('')}</select>`;
  box.innerHTML=`<div style="font-size:12px;margin-bottom:6px">共 ${rows.length} 行：可保存 <strong>${c.ok}</strong> · 需确认 <strong>${c.warn}</strong> · 有错误 <strong style="color:var(--danger)">${c.err}</strong>${c.skip?` · 已跳过 ${c.skip}`:''}</div>
  <div style="overflow-x:auto;max-height:46vh;overflow-y:auto;border:1px solid var(--border-light)"><table class="data-table" style="font-size:11px;min-width:980px;width:100%"><thead><tr><th>#</th><th>状态</th><th>类型</th><th>学生</th><th>老师</th><th>日期</th><th>开始</th><th>结束</th><th>上课方式</th><th>教室</th><th>原因</th><th></th></tr></thead><tbody>
  ${rows.map((r,i)=>{
    const x=r._||{errs:[],warns:[],cands:[]}, s=bkbStat(r);
    const kindK=x.kind||bkbKind(r.type), locK=x.loc||bkbLoc(r.loc);
    const stuCell=(x.cands&&x.cands.length>1)
      ? `<select style="width:130px;font-size:11px;padding:2px" onchange="bkbPickStu(${i},this.value)"><option value="">请选择…</option>${x.cands.map(t=>`<option value="${e(t.id)}"${r.stuId===t.id?' selected':''}>${e(t.name+' · '+(MAJORS[t.major]||t.major||'')+(t.student_code?'':''))}</option>`).join('')}</select>`
      : inp(i,'stu',r.stu,90);
    const pool=bkmTeacherPool(x.stu||null).map(t=>t.name);
    const tn=bkbN(r.teacher);
    const tOpts=[['',tn&&!pool.includes(tn)?'（'+tn+' 未找到）':'请选择'],...pool.map(n=>[n,n])];
    const msg=[...x.errs.map(m=>`<div style="color:var(--danger)">${e(m)}</div>`),...x.warns.map(m=>`<div style="color:#a0521a">${e(m)}</div>`)].join('')
      +(x.room?`<div style="color:var(--text-3)">教室：${e(x.room.name)}</div>`:'');
    return `<tr style="${s==='err'?'background:#fdecec':s==='skip'?'opacity:.5':''}">
      <td>${i+1}</td><td style="white-space:nowrap">${stBadge(r)}</td>
      <td>${sel(i,'type',[['',kindK?'':(bkbN(r.type)?'（'+bkbN(r.type)+'）':'请选择')],...Object.entries(BKB_KIND_LABEL)].filter((o,j)=>j>0||!kindK),kindK,84)}</td>
      <td>${stuCell}</td>
      <td>${sel(i,'teacher',tOpts,pool.includes(tn)?tn:'',110)}</td>
      <td>${inp(i,'date',x.date||r.date,104,x.date?'date':'')}</td>
      <td>${inp(i,'start',x.st||r.start,62)}</td><td>${inp(i,'end',x.en||r.end,62)}</td>
      <td>${sel(i,'loc',[['',locK?'':(bkbN(r.loc)?'（'+bkbN(r.loc)+'）':'请选择')],...Object.entries(BKB_LOC_LABEL)].filter((o,j)=>j>0||!locK),locK,96)}</td>
      <td>${inp(i,'room',r.room,70)}</td>
      <td>${inp(i,'reason',r.reason,110)}</td>
      <td><span style="cursor:pointer;color:var(--text-3);white-space:nowrap" onclick="bkbSkip(${i})">${r.skip?'恢复':'跳过'}</span></td>
    </tr>${msg?`<tr style="${s==='err'?'background:#fdecec':''}"><td></td><td colspan="11" style="font-size:11px;padding-top:0">${msg}</td></tr>`:''}`;
  }).join('')}
  </tbody></table></div>`;
  const sv=document.getElementById('bkb_save');
  if(sv){ sv.style.display=''; sv.disabled=busy||!ok; sv.textContent=ok?`保存 ${ok} 条`:'保存'; }
}
function bkbRowTsv(r){ return BKB_COLS.map(c=>r[c[0]]); }
function bkbCopyLeft(){
  const d=bkb.done; if(!d||!d.left.length) return;
  bkbCopy(bkbTsv([BKB_COLS.map(c=>c[1]),...d.left.map(l=>bkbRowTsv(l.row))]));
}
async function openBatchBooking(){
  if(!bkmCan()) return;
  if(!confirm('补录只用于老师和学生都确实无法自己预约的情况。补录的预约会永久标记「教务补录」。确定继续？')) return;
  bkb={rows:[],common:'',tok:0,roomCache:{},done:null};
  document.getElementById('bkbModal')?.remove();
  const m=document.createElement('div');
  m.id='bkbModal';
  m.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML=`<div style="background:var(--surface);border-radius:6px;padding:20px;max-width:1100px;width:100%;max-height:92vh;overflow-y:auto">
    <div style="font-size:13px;font-weight:600;margin-bottom:4px">批量补录预约</div>
    <div style="font-size:11px;color:var(--text-3);margin-bottom:8px">点「复制表头」，粘到 Excel 第一行，一行填一条预约；填完整块选中（含表头）复制，粘到下面的框里。</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <button class="btn btn-outline btn-sm" onclick="bkbCopyHeader()">复制表头</button>
      <button class="btn btn-outline btn-sm" onclick="bkbTemplate()">下载 Excel 模板</button>
      <label class="btn btn-outline btn-sm" style="cursor:pointer">上传 Excel 文件<input type="file" accept=".xlsx,.xls" style="display:none" onchange="bkbOnFile(this)"></label>
    </div>
    <div style="font-size:10px;color:var(--text-3);margin-bottom:4px">列顺序：${BKB_COLS.map(c=>c[1]).join(' · ')}</div>
    <textarea id="bkb_text" rows="5" placeholder="把 Excel 里填好的内容整块粘贴到这里" style="width:100%;font-size:11px;white-space:pre;overflow:auto" oninput="clearTimeout(window.__bkbT);window.__bkbT=setTimeout(bkbOnPaste,250)"></textarea>
    <div class="form-group" style="margin-top:8px"><label class="form-label">统一补录原因（必填，除非每行都填了原因）</label><input id="bkb_common" placeholder="为什么老师和学生都无法自己预约" onchange="bkbCommon(this.value.trim())"></div>
    <div id="bkb_preview" style="margin-top:8px"><div style="font-size:11px;color:var(--text-3)">还没有数据</div></div>
    <div style="display:flex;gap:8px;margin-top:14px">
      <button class="btn btn-primary btn-sm" id="bkb_save" onclick="bkbSave()" disabled>保存</button>
      <button class="btn btn-outline btn-sm" onclick="document.getElementById('bkbModal').remove()">关闭</button>
    </div></div>`;
  document.body.appendChild(m);
  if(!(cachedTeachers&&cachedTeachers.length)){
    const box=document.getElementById('bkb_preview'); if(box) box.innerHTML='<div style="font-size:11px;color:var(--text-3)">老师名单加载中…</div>';
    try{ await bkmLoadTeachers(); }
    catch(e){ const b2=document.getElementById('bkb_preview'); if(b2) b2.innerHTML='<div style="font-size:12px;color:var(--danger)">老师名单加载失败，请关闭后重试</div>'; return; }
    if(!document.getElementById('bkbModal')) return;
    if(bkb.rows.length) bkbValidate(); else bkbRender();   // 加载期间已经粘贴了内容就重新校验
  }
}
async function bkbSave(){
  const sv=document.getElementById('bkb_save'); if(sv) sv.disabled=true;
  bkb.roomCache={};                 // 保存前重新查教室占用，避免用旧结果
  await bkbValidate();
  const left=[]; let saved=0;
  for(const r of bkb.rows){
    if(r.skip){ left.push({row:r,why:'已跳过'}); continue; }
    const x=r._;
    if(!x||x.errs.length){ left.push({row:r,why:x?x.errs.join('；'):'未校验'}); continue; }
    try{
      await bkmInsert({stu:x.stu,teacher:bkbN(r.teacher),kind:x.kind,date:x.date,st:x.st,en:x.en,loc:x.loc,reason:x.reason,room:x.room,meeting:''});
      saved++;
    }catch(e){ left.push({row:r,why:'保存失败：'+bkvErr(e)}); }
  }
  bkb.roomCache={};
  bkb.done={saved,left};
  bkbRender();
  if(saved) renderBookingPage(document.getElementById('mainContent'));
}

function renderVipBookingCard(b){
  const slot=cachedSlots.find(s=>s.id===b.slot_id);
  const teacherName=b.assigned_teacher||slot?.teacher_name||'';
  const studentRecord=bkStudentOf(b)||cachedStudents?.find(s=>s.name===b.name);
  const totalH=studentRecord?.vip_hours_total||0;
  const usedH=studentRecord?.vip_hours_used||0;
  const remainH=totalH-usedH;
  // 上课前显示该时间槽老师勾选的全部可选内容（参考）；老师填完上课记录后显示实际内容
  const contentDisplay = b.vip_content ? b.vip_content : (slot?.vip_content?.join('・')||'未设置');
  const statusLabel = bookingStatusLabel(b, true);
  const statusColor = bookingStatusColor(b);
  const statusBg = bookingStatusBg(b);
  const code=studentRecord?.student_code;
  return `<div class="booking-card status-${b.status}">
    <div class="booking-header">
      <div>
        <div class="booking-name">${b.name} <span style="font-size:11px;color:var(--text-3);font-weight:400">VIP</span>${manualEntryTag(b)}${b.teacher_backfill?` <span style="font-size:10px;color:#5a3a9a;background:#ede7f8;border:1px solid #c8bfe8;border-radius:2px;padding:0 5px;font-weight:400">老师补录${b.admin_review==='pending'?' · 待教务确认':b.admin_review==='rejected'?' · 已退回':''}</span>`:''}${b.self_booked?` <span style="font-size:10px;color:#a0521a;background:#fdf1e6;border:1px solid #e8c9a8;border-radius:2px;padding:0 5px;font-weight:400">自主填写 · ${b.admin_review==='approved'?'教务已通过':b.admin_review==='rejected'?'教务已退回':b.admin_review==='room_wait'?'教室已满·待调整':'待教务审核'} · ${b.teacher_ok?'老师已确认':'老师未确认'}</span>`:''}</div>
        <div class="booking-meta">${b.slot_date} ${b.slot_time_range||''} · ${b.duration||''}min</div>
        ${teacherName?`<div style="font-size:11px;color:var(--text-2);margin-top:2px">👤 ${teacherName} <button class="btn btn-outline btn-sm" style="font-size:10px;padding:1px 7px;margin-left:6px" onclick="openReassignTeacher('${b.id}','${b.slot_id}')">重新分配</button></div>`:`<div style="font-size:11px;color:var(--danger);margin-top:2px">⚠ 未关联老师 <button class="btn btn-outline btn-sm" style="font-size:10px;padding:1px 7px;margin-left:6px" onclick="openReassignTeacher('${b.id}','${b.slot_id}')">分配老师</button></div>`}
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">
        <span class="status-badge" style="background:${statusBg};color:${statusColor}">${statusLabel}</span>
      </div>
    </div>
    <div class="booking-body">
      <div><div class="bf-label">查询码</div><div class="bf-value" style="${code?'font-weight:600;letter-spacing:1px;color:var(--accent)':'color:var(--text-3);font-size:11px'}">${code||'学生档案尚未生成'}</div></div>
      <div><div class="bf-label">本次VIP内容</div><div class="bf-value">${contentDisplay}</div></div>
      <div><div class="bf-label">课时余额</div><div class="bf-value">剩余 <strong style="color:var(--accent)">${remainH}</strong> / 总 ${totalH}（已用${usedH}）</div></div>
      ${b.teacher_backfill?`<div><div class="bf-label">上课地点</div><div class="bf-value">${bkBfModeText(b)}</div></div>`:b.location?`<div><div class="bf-label">上课地点</div><div class="bf-value">${locationLong(b.location)||'线上'}</div></div>`:''}
      ${b.student_content?`<div style="grid-column:1/-1"><div class="bf-label">学生提交内容</div><div class="bf-value" style="white-space:pre-wrap">${b.student_content}</div></div>`:''}
      ${b.student_file_url?`<div style="grid-column:1/-1"><a href="${b.student_file_url}" target="_blank" style="font-size:11px;color:var(--accent)">📎 学生上传文件下载</a></div>`:''}
      ${b.reschedule_reason?`<div style="grid-column:1/-1"><div class="bf-label">时间调整记录</div><div class="bf-value">由${b.reschedule_by||'未知'}调整・原因：${b.reschedule_reason}</div></div>`:''}
      ${b.vip_session_notes?`<div style="grid-column:1/-1"><div class="bf-label">上课记录</div><div class="bf-value" style="white-space:pre-wrap">${b.vip_session_notes}</div></div>`:''}
      ${b.student_rating?`<div><div class="bf-label">学生评价</div><div class="bf-value">${b.student_rating}</div></div>`:''}
      ${b.student_confirmed_by?`<div><div class="bf-label">学生确认</div><div class="bf-value">教务（${bkSelfEsc(b.student_confirmed_by)}）代确认</div></div>`:''}
    </div>
    ${vipReqBannerHtml(b, !!b.vip_session_notes)}
    <div style="display:flex;gap:6px;padding:0 14px 12px;flex-wrap:wrap">
      ${b.status==='pending'&&!b.self_booked&&!b.teacher_backfill&&b.initiated_by!=='teacher'?`<button class="btn btn-primary btn-sm" onclick="confirmBooking('${b.id}')">确认</button>`:''}
      ${b.status!=='cancelled'?`<button class="btn btn-outline btn-sm" onclick="openVipSessionRecord('${b.id}')">${b.student_confirmed?'查看上课记录':b.vip_session_notes?'修改上课记录':'填写上课记录'}</button>`:''}
      ${b.status!=='cancelled'?`<button class="btn btn-outline btn-sm" onclick="openVipMessages('${b.id}')">留言</button>`:''}
      ${bkProxyEligible(b)?`<button class="btn btn-outline btn-sm" onclick="bkBfProxyOpen('${b.id}')">代学生确认</button>`:''}
      ${b.status!=='cancelled'&&!b.vip_session_notes?`<button class="btn btn-outline btn-sm" onclick="openAdminVipReschedule('${b.id}')">🔄 调整时间</button>`:''}
      ${b.status==='completed'?`<button class="btn btn-outline btn-sm" style="color:var(--text-3);font-size:10px" onclick="revertVipToConfirmed('${b.id}')">撤销完成</button>`:''}
      ${b.status!=='cancelled'?`<button class="btn btn-outline btn-sm" onclick="cancelBooking('${b.id}')">取消</button>`:''}
      ${vipNoticeLogBtn(b)}
      <button class="btn btn-danger btn-sm" onclick="deleteVipBooking('${b.id}')">删除</button>
    </div>
  </div>`;
}

async function revertVipToConfirmed(id) {
  if (!confirm('确定撤销「已完成」状态，改回「已确认」？')) return;
  try {
    await sb(`/rest/v1/bookings?id=eq.${id}`, 'PATCH', { status: 'confirmed' });
    const b = cachedBookings.find(x => x.id === id);
    if (b) b.status = 'confirmed';
    renderBookingPage(document.getElementById('mainContent'));
  } catch(e) { alert('操作失败：' + e.message); }
}

async function deleteVipBooking(id) {
  if (!confirm('确定彻底删除这条VIP预约记录？此操作不可恢复。')) return;
  try {
    await sb(`/rest/v1/bookings?id=eq.${id}`, 'DELETE');
    cachedBookings = cachedBookings.filter(x => x.id !== id);
    renderBookingPage(document.getElementById('mainContent'));
  } catch(e) { alert('删除失败：' + e.message); }
}

function renderBookingDetail(b,hasRecord){
  const slot=cachedSlots.find(s=>s.id===b.slot_id);
  const teacherName=b.assigned_teacher||slot?.teacher_name||'';
  return `<div>
    <div class="booking-meta" style="margin-bottom:6px">${b.slot_date} ${b.slot_time_range||''} · ${b.duration}min · ${urgLabel(b.urgency)}${manualEntryTag(b)}${(!b.student_id&&b.type!=='vip')?`<span style="font-size:10px;color:var(--warn);border:1px solid var(--warn);border-radius:2px;padding:0 5px;margin-left:6px">未关联档案</span><button class="btn btn-outline btn-sm" style="font-size:10px;padding:1px 7px;margin-left:6px" onclick="bkLinkStudent('${b.id}')">关联到学生</button>`:''}${b.name_conflict?'<span style="font-size:10px;color:var(--danger);border:1px solid var(--danger);border-radius:2px;padding:0 5px;margin-left:6px">⚠ 与在籍学生同名，请确认</span>':''}${hasRecord?'<span class="record-done" style="margin-left:6px">已记录</span>':''}</div>
    ${teacherName
      ? `<div style="font-size:11px;color:var(--text-2);margin-bottom:6px">👤 ${teacherName} <button class="btn btn-outline btn-sm" style="font-size:10px;padding:1px 7px;margin-left:6px" onclick="openReassignTeacher('${b.id}','${b.slot_id}')">重新分配</button></div>`
      : `<div style="font-size:11px;color:var(--danger);margin-bottom:6px">⚠ 未关联老师 <button class="btn btn-outline btn-sm" style="font-size:10px;padding:1px 7px;margin-left:6px" onclick="openReassignTeacher('${b.id}','${b.slot_id}')">分配老师</button></div>`}
    <div class="booking-body">
      <div><div class="bf-label">出愿期间</div><div class="bf-value">${b.exam_period||''}</div></div>
      <div><div class="bf-label">研究计划书</div><div class="bf-value">${b.plan_status||''}</div></div>
      <div><div class="bf-label">面试准备</div><div class="bf-value">${b.interview_status||''}</div></div>
    </div>
    <div class="progress-pills">${renderPills(b)}</div>
    ${b.needs?`<div class="booking-needs">💬 ${b.needs}</div>`:''}
    ${b.actual_time?`<div class="note-field"><div class="note-label">实际面谈时间</div><div class="actual-time">✓ ${b.actual_time.replace('T',' ')}${b.actual_duration?` · ${b.actual_duration}min`:''}</div></div>`:''}
    ${(b.location||cachedSlots.find(s=>s.id===b.slot_id)?.location)?`<div class="note-field"><div class="note-label">面谈地点</div><div class="note-content" style="color:${locationColor(b.location||cachedSlots.find(s=>s.id===b.slot_id)?.location)}">${locationLong(b.location||cachedSlots.find(s=>s.id===b.slot_id)?.location)||'线上'}</div></div>`:''}
    ${b.file_url?`<div class="note-field"><div class="note-label">提交文件</div><a href="${b.file_url}" target="_blank" style="font-size:11px;color:var(--accent)">📎 查看文件</a></div>`:''}
    ${b.plan_version_id&&typeof docvBookingLinkHtml==='function'?`<div class="note-field">${docvBookingLinkHtml(b)}</div>`:''}
    ${b.student_content?`<div class="note-field"><div class="note-label">计划书 / 面试稿件</div><div class="note-content" style="max-height:80px;overflow-y:auto;white-space:pre-wrap">${b.student_content}</div></div>`:''}
    ${b.status==='confirmed'?`<div class="note-field">
      <div class="note-label" style="margin-bottom:6px">学生查询码</div>
      ${b.teacher_file_url?`<a href="${b.teacher_file_url}" target="_blank" style="font-size:11px;color:var(--accent);display:block;margin-bottom:6px">📎 查看老师修改文件</a>`:''}
      ${(()=>{
        const studentRecord=bkStudentOf(b);
        const code=studentRecord?.student_code;
        return code
          ? `<span style="font-size:13px;font-weight:600;letter-spacing:2px;color:var(--accent)">${code}</span>`
          : studentRecord
            ? `<span style="font-size:11px;color:var(--text-3)">该学生档案尚未生成查询码，请前往「学生档案」生成</span>`
            : `<span style="font-size:11px;color:var(--text-3)">这条预约还没有关联学生档案（可在「未关联记录」里合并或建档）</span>`;
      })()}
      <div style="font-size:10px;color:var(--text-muted);margin-top:4px">凭学生姓名＋此查询码可查看面谈记录及作业反馈</div>
    </div>`:''}
    ${b.note?`<div class="note-field"><div class="note-label">备注</div><div class="note-content">${b.note}</div></div>`:''}
    ${(b.english_score||b.japanese_score)?`<div class="note-field"><div class="note-label">语言能力</div>
      ${b.english_score?`<div class="note-content">英语：${b.english_score}</div>`:''}
      ${b.japanese_score?`<div class="note-content">日语：${b.japanese_score}</div>`:''}
      <button class="btn btn-outline btn-sm" style="margin-top:6px" onclick="syncLangScore('${b.id}')">↻ 同步到学生档案</button>
    </div>`:''}
    <div class="booking-actions">
      ${b.status==='pending'?`<button class="btn btn-success btn-sm" onclick="confirmBooking('${b.id}')">✓ 确认</button>`:''}
      <button class="btn btn-outline btn-sm" onclick="openEdit('${b.id}')">编辑</button>
      ${(b.status==='confirmed'||b.status==='completed')?`<button class="btn btn-sm" style="background:var(--accent-light);color:var(--accent);border-color:var(--border)" onclick="openRecord('${b.id}')">${hasRecord?'查看记录':'填写记录'}</button>`:''}
      ${(b.status!=='cancelled'&&b.status!=='completed')?`<button class="btn btn-danger btn-sm" onclick="cancelBooking('${b.id}')">取消预约</button>`:''}
      ${b.status==='completed'?`<button class="btn btn-outline btn-sm" style="color:var(--text-3);font-size:10px" onclick="revertToConfirmed('${b.id}')">撤销完成</button>`:''}
    </div>
  </div>`;
}
function renderPills(b){
  return [['target_school','目标学校'],['contact_prof','联系教授'],['plan_status','计划书'],['application_status','出愿进度'],['written_exam','笔试'],['interview_status','面试准备'],['specialty_status','专业知识']]
    .filter(([k])=>b[k]).map(([k,l])=>`<span class="progress-pill">${l}·${b[k]}</span>`).join('');
}
function bkMonthShift(d){bkShown=LIST_PAGE;bkvlShown=LIST_PAGE;bkMonth+=d;bkStat=null;bkvlStat=null;if(bkMonth>11){bkMonth=0;bkYear++}if(bkMonth<0){bkMonth=11;bkYear--}renderPage()}
function setBkType(t){bkType=t;bkRedraw()}
function setBkTab(t,el){bkTab=t;document.querySelectorAll('.btn-group button').forEach(b=>b.classList.remove('active'));el.classList.add('active');renderBookingPage(document.getElementById('mainContent'))}
function toggleStudentLinks(){
  const p=document.getElementById('studentLinksPanel');
  if(p) p.style.display=p.style.display==='none'?'block':'none';
}
function setBkMajor(m){bkMajor=m;bkRedraw()}
// 认领后同步本地缓存
function bkApplyClaim(ids,r){
  if(!r) return;
  if(r.created&&r.student&&!(cachedStudents||[]).some(s=>s.id===r.student_id)) cachedStudents.push(r.student);
  (cachedBookings||[]).forEach(x=>{ if(ids.includes(x.id)){ x.student_id=r.student_id; x.name=r.name; } });
}
function bkClaimStudents(){ return (cachedStudents||[]).filter(s=>typeof studentInCurrentView!=='function'||studentInCurrentView(s)); }
// 预约卡片上的「关联到学生」：只搜索、选中已有学生，写入 student_id（不建档）
async function bkLinkStudent(id){
  const _b=cachedBookings.find(x=>x.id===id);
  if(!_b) return;
  const r=await openBookingClaim(_b,{students:bkClaimStudents(),searchAll:true,linkOnly:true,title:'关联到学生'});
  if(!r) return;
  bkApplyClaim([id],r);
  renderBookingPage(document.getElementById('mainContent'));
}
async function confirmBooking(id){
  // 没有绑定学生的预约：确认前先认领（挂到已有学生，或建档发查询码）
  const _b=cachedBookings.find(x=>x.id===id);
  if(_b&&!_b.student_id&&_b.type!=='vip'){
    const r=await openBookingClaim(_b,{students:bkClaimStudents()});
    if(!r) return;
    bkApplyClaim([id],r);
  }
  try{const _rows=await sb(`/rest/v1/bookings?id=eq.${id}`,'PATCH',{status:'confirmed'});if(Array.isArray(_rows)&&!_rows.length)throw new Error('数据库没有允许修改这条预约（0 行被更新）');const b=cachedBookings.find(x=>x.id===id);if(b)b.status='confirmed';renderBookingPage(document.getElementById('mainContent'))}catch(e){alert('操作失败：'+e.message)}
}
async function cancelBooking(id){
  if(!confirm('确定取消？'))return;
  try{await sb(`/rest/v1/bookings?id=eq.${id}`,'PATCH',{status:'cancelled'});const b=cachedBookings.find(x=>x.id===id);
    if(b&&b.sched_booking_id){ try{ await sb(`/rest/v1/sched_bookings?id=eq.${b.sched_booking_id}`,'DELETE'); }catch(_){} b.sched_booking_id=null; }   // 释放教室（数据库触发器也会释放，重复删除无害）
    if(b)b.status='cancelled';renderBookingPage(document.getElementById('mainContent'));
    if(b&&b.type==='vip') vipNoticeModal(b,'cancelled',{by:'教务取消',reason:''},'已取消');}catch(e){alert('操作失败：'+e.message)}
}
async function clearCancelledBookings(){
  const ym=`${bkYear}-${String(bkMonth+1).padStart(2,'0')}`;
  const count=cachedBookings.filter(b=>b.status==='cancelled'&&b.slot_date&&b.slot_date.startsWith(ym)).length;
  if(!count){alert('当月没有已取消的预约');return}
  if(!confirm(`确定删除当月 ${count} 条已取消记录？`))return;
  try{await sb(`/rest/v1/bookings?status=eq.cancelled&slot_date=like.${ym}*`,'DELETE');cachedBookings=cachedBookings.filter(b=>!(b.status==='cancelled'&&b.slot_date&&b.slot_date.startsWith(ym)));renderBookingPage(document.getElementById('mainContent'))}catch(e){alert('操作失败：'+e.message)}
}
async function openReassignTeacher(bookingId, slotId) {
  const b = cachedBookings.find(x => x.id === bookingId);
  // 学生档案里的真实专业（与预约入口标记 booking.major 无关）
  const realMajor = bkRealMajor(b);

  // 需要 majors/domains/tags 字段做筛选；cachedTeachers 缺这些字段时重新拉
  let teachers = (cachedTeachers && cachedTeachers.length && ('majors' in cachedTeachers[0])) ? cachedTeachers : [];
  if (!teachers.length) {
    try { teachers = await sb('/rest/v1/teachers?select=name,majors,domains,tags&order=name.asc'); } catch(e) { teachers = []; }
  }

  // 营业/保录：仅后台，不作为授课老师分配
  const pool = teachers.filter(t => { const g = t.tags || []; return !(g.includes('营业老师') || g.includes('保录老师')); });
  const own = teachersOfMajor(pool, realMajor);
  const cur = (b && b.assigned_teacher) || '';
  window._rsState = { pool, own, query: '', selected: cur };

  const hint = teacherMajorHint(realMajor, own.length > 0, '下面');

  const modal = document.createElement('div');
  modal.id = 'reassignModal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center';
  modal.innerHTML = `
    <div style="background:var(--surface);border-radius:6px;padding:20px;min-width:280px;max-width:360px;width:90%">
      <div style="font-size:13px;font-weight:600;margin-bottom:14px">重新分配老师</div>
      <div class="form-group">
        <label class="form-label">选择老师</label>
        <div style="font-size:10px;color:var(--text-3);margin-bottom:6px">${hint}</div>
        <div id="reassignOwn" style="display:flex;flex-wrap:wrap;gap:6px"></div>
      </div>
      <div class="form-group">
        <input id="reassignSearch" type="text" placeholder="搜索其他老师（姓名 / 拼音首字母）" autocomplete="off">
        <div id="reassignFound" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px"></div>
      </div>
      <div style="display:flex;gap:8px;margin-top:14px">
        <button id="reassignOk" class="btn btn-primary btn-sm" onclick="confirmReassignTeacher('${bookingId}','${slotId}')">确认</button>
        <button class="btn btn-outline btn-sm" onclick="document.getElementById('reassignModal').remove()">取消</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  bindSearch(document.getElementById('reassignSearch'), q => { _rsState.query = q; rsRenderChips(); });
  rsRenderChips();
}
function rsChip(t) {
  const on = _rsState.selected === t.name;
  const st = on ? 'background:var(--accent,#b8953a);color:#fff;border-color:var(--accent,#b8953a)' : 'background:var(--surface);color:var(--text-2)';
  return `<span data-name="${escTM(t.name)}" onclick="rsPick(this.dataset.name)" style="cursor:pointer;font-size:12px;padding:3px 10px;border:1px solid var(--border);border-radius:12px;${st}">${escTM(t.name)}</span>`;
}
function rsPick(name) { _rsState.selected = name; rsRenderChips(); }
function rsRenderChips() {
  const S = _rsState;
  document.getElementById('reassignOwn').innerHTML = S.own.map(rsChip).join('');
  const q = (S.query || '').trim();
  const found = q ? S.pool.filter(t => searchMatch(q, [t.name])).slice(0, 20) : [];
  document.getElementById('reassignFound').innerHTML = q && !found.length
    ? '<span style="font-size:11px;color:var(--text-3)">没有匹配的老师</span>' : found.map(rsChip).join('');
  document.getElementById('reassignOk').disabled = !S.selected;
}

async function confirmReassignTeacher(bookingId, slotId) {
  const name = window._rsState && _rsState.selected;
  if (!name) return;
  try {
    // 只更新这一条预约自己的老师归属，不动 slots 表（避免影响同一时间槽下的其他学生）
    await sb(`/rest/v1/bookings?id=eq.${bookingId}`, 'PATCH', { assigned_teacher: name });
    const b = cachedBookings.find(x => x.id === bookingId);
    if (b) b.assigned_teacher = name;
    document.getElementById('reassignModal').remove();
    renderBookingPage(document.getElementById('mainContent'));
  } catch(e) { alert('操作失败：' + e.message); }
}

async function syncLangScore(id){
  const b=cachedBookings.find(x=>x.id===id);if(!b)return;
  const btn=document.querySelector(`[onclick="syncLangScore('${id}')"]`);
  if(btn){btn.textContent='同步中…';btn.disabled=true}
  try{
    // 按姓名匹配学生档案（不限定专业，因为面谈记录的专业可能是社会人文分组标记，与学生真实专业不同）
    const matches=b.student_id
      ? await sb(`/rest/v1/students?id=eq.${encodeURIComponent(b.student_id)}&select=id,name,major`)
      : await sb(`/rest/v1/students?name=eq.${encodeURIComponent(b.name)}&select=id,name,major`);
    if(!matches.length){
      alert(`未在学生档案中找到「${b.name}」，未同步。`);
      if(btn){btn.textContent='↻ 同步到学生档案';btn.disabled=false}
      return;
    }
    const patch={};
    if(b.english_score) patch.english_score=b.english_score;
    if(b.japanese_score) patch.japanese_score=b.japanese_score;
    await sb(`/rest/v1/students?id=eq.${matches[0].id}`,'PATCH',patch);
    if(btn){btn.textContent='✓ 已同步';setTimeout(()=>{btn.textContent='↻ 同步到学生档案';btn.disabled=false},1500)}
  }catch(e){alert('同步失败：'+e.message);if(btn){btn.textContent='↻ 同步到学生档案';btn.disabled=false}}
}
function openEdit(id){
  const b=cachedBookings.find(x=>x.id===id);if(!b)return;
  document.getElementById('editId').value=id;
  document.getElementById('editModalSub').textContent=`${b.name} · ${b.slot_date} ${b.slot_time_range||''}`;
  document.getElementById('editStatus').value=b.status;
  const at=b.actual_time||'';
  document.getElementById('editActualDate').value=at.slice(0,10)||'';
  document.getElementById('editActualTime').value=at.slice(11,16)||'';
  document.getElementById('editActualDuration').value=b.actual_duration||'';
  document.getElementById('editNote').value=b.note||'';
  // 地点：优先用 booking 自身记录的，没有就查对应 slot
  const slot=cachedSlots.find(s=>s.id===b.slot_id);
  document.getElementById('editLocation').value=b.location||slot?.location||'online';
  document.getElementById('editModal').classList.add('open');
}
async function saveEdit(){
  const id=document.getElementById('editId').value;
  const d=document.getElementById('editActualDate').value;
  const t=document.getElementById('editActualTime').value;
  const actual_time=(d&&t)?`${d}T${t}`:(d||'');
  if(!dateYearOk(actual_time)){alert('实际面谈日期的年份不合法（只能是 2000–2099 年的 4 位年份），请检查后再保存');return}
  const durVal=document.getElementById('editActualDuration').value;
  const patch={status:document.getElementById('editStatus').value,actual_time,actual_duration:durVal?parseInt(durVal):null,note:document.getElementById('editNote').value,location:document.getElementById('editLocation').value};
  try{await sb(`/rest/v1/bookings?id=eq.${id}`,'PATCH',patch);const b=cachedBookings.find(x=>x.id===id);if(b)Object.assign(b,patch);closeModal('editModal');renderBookingPage(document.getElementById('mainContent'))}catch(e){alert('保存失败：'+e.message)}
}
function openRecord(id){
  const b=cachedBookings.find(x=>x.id===id);if(!b)return;
  document.getElementById('recordId').value=id;
  document.getElementById('recordModalSub').textContent=`${b.name} · ${b.slot_date} ${b.slot_time_range||''}`;
  document.getElementById('copyBox').style.display='none';
  document.getElementById('copyRecordBtn').style.display='none';
  const warn=document.getElementById('recordWarn');
  const slotDt=new Date((b.slot_date||'')+'T'+((b.slot_time_range||'').split('\u2013')[0]||'00:00'));
  if(slotDt>new Date()){warn.style.display='block';warn.textContent=`⚠ 面谈还未开始（${b.slot_date} ${b.slot_time_range||''}），提前记录请准确填写实际面谈时间。`}
  else warn.style.display='none';
  const r=b.daily_record||{};
  const isMock=b.type==='mock'&&typeof ivmMount==='function';   // 模拟面试：标准面谈字段换成逐题记录表单
  document.getElementById('recStdFields').style.display=isMock?'none':'';
  const recBox=document.querySelector('#recordModal .modal'); if(recBox) recBox.style.width=isMock?'1000px':'';   // 模拟面试：弹窗加宽，选题和记录左右并排（窄屏自动变成左右滑动）
  document.getElementById('ivmAdminBox').innerHTML=isMock?`<div id="ivm_form_${id}"></div>`:'';
  if(isMock) ivmMount(b);
  const at=b.actual_time||'';
  document.getElementById('recActualDate').value=at.slice(0,10)||'';
  document.getElementById('recActualTime').value=at.slice(11,16)||'';
  const setDeadline = (prefix, val) => {
    const m = (val||'').match(/^(\d{4})年(\d{1,2})月(上旬|中旬|下旬)$/);
    document.getElementById(`${prefix}_y`).value = m ? m[1] : '';
    document.getElementById(`${prefix}_m`).value = m ? m[2] : '';
    document.getElementById(`${prefix}_x`).value = m ? m[3] : '';
  };
  ['study','plan','apply','exam'].forEach(k=>{
    document.getElementById(`rec_${k}_status`).value=r[`${k}_status`]||'';
    document.getElementById(`rec_${k}_advice`).value=r[`${k}_advice`]||'';
    setDeadline(`rec_${k}_deadline`, r[`${k}_deadline`]||'');
  });
  document.getElementById('rec_issue').value=r.issue||'';
  document.getElementById('rec_issue_advice').value=r.issue_advice||'';
  setDeadline('rec_issue_deadline', r.issue_deadline||'');
  document.getElementById('rec_extra').value=r.extra||'';
  if(b.daily_record && Object.values(b.daily_record).some(v=>v)){
    setRecordMode('view',b);
  } else {
    setRecordMode('edit',b);
  }
  document.getElementById('recordModal').classList.add('open');
}

function setRecordMode(mode,b){
  if(!b){const id=document.getElementById('recordId').value;b=cachedBookings.find(x=>x.id===id);if(!b)return;}
  const editArea=document.getElementById('recordEditArea');
  const viewArea=document.getElementById('recordViewArea');
  const saveBtn=document.getElementById('recordSaveBtn');
  const editBtn=document.getElementById('recordEditBtn');
  if(mode==='view'){
    if(editArea) editArea.style.display='none';
    if(viewArea){
      viewArea.style.display='block';
      const text=buildRecordText(b);
      viewArea.innerHTML=`<pre style="font-size:11px;line-height:1.8;white-space:pre-wrap;font-family:'DM Mono',monospace;color:var(--text-2);background:var(--bg);border:1px solid var(--border-light);border-radius:3px;padding:12px;margin:0">${text}</pre>`;
    }
    if(saveBtn) saveBtn.style.display='none';
    if(editBtn) editBtn.style.display='inline-flex';
  } else {
    if(editArea) editArea.style.display='block';
    if(viewArea) viewArea.style.display='none';
    if(saveBtn) saveBtn.style.display='inline-flex';
    if(editBtn) editBtn.style.display='none';
  }
}

async function saveRecord(){
  const id=document.getElementById('recordId').value;
  const b=cachedBookings.find(x=>x.id===id);if(!b)return;
  const readDeadline = (prefix) => {
    const y = document.getElementById(`${prefix}_y`)?.value || '';
    const m = document.getElementById(`${prefix}_m`)?.value || '';
    const x = document.getElementById(`${prefix}_x`)?.value || '';
    return (y && m && x) ? `${y}年${m}月${x}` : '';
  };
  const daily_record=(b.type==='mock'&&typeof ivmMergeRecord==='function')?ivmMergeRecord(b,id):{
    study_status:document.getElementById('rec_study_status').value,study_advice:document.getElementById('rec_study_advice').value,study_deadline:readDeadline('rec_study_deadline'),
    plan_status:document.getElementById('rec_plan_status').value,plan_advice:document.getElementById('rec_plan_advice').value,plan_deadline:readDeadline('rec_plan_deadline'),
    apply_status:document.getElementById('rec_apply_status').value,apply_advice:document.getElementById('rec_apply_advice').value,apply_deadline:readDeadline('rec_apply_deadline'),
    exam_status:document.getElementById('rec_exam_status').value,exam_advice:document.getElementById('rec_exam_advice').value,exam_deadline:readDeadline('rec_exam_deadline'),
    issue:document.getElementById('rec_issue').value,issue_advice:document.getElementById('rec_issue_advice').value,issue_deadline:readDeadline('rec_issue_deadline'),
    extra:document.getElementById('rec_extra').value
  };
  const d=document.getElementById('recActualDate').value;
  const t=document.getElementById('recActualTime').value;
  // 如果没填实际时间，默认用预约日期（不附时间段，避免显示时间槽范围）
  const actual_time=(d&&t)?`${d}T${t}`:d||b.slot_date||'';
  if(!dateYearOk(actual_time)){alert('实际面谈日期的年份不合法（只能是 2000–2099 年的 4 位年份），请检查后再保存');return}
  try{
    const patch={actual_time,daily_record,status:'completed'};
    // 第一次填好记录的日期：面谈工资按它算月份；已有就不改（之后再编辑记录不会挪月）
    if(payrollHasRecord({daily_record})&&!b.record_done_at) patch.record_done_at=new Date().toISOString();
    await sb(`/rest/v1/bookings?id=eq.${id}`,'PATCH',patch);
    b.actual_time=actual_time;b.daily_record=daily_record;b.status='completed';if(patch.record_done_at) b.record_done_at=patch.record_done_at;

    // 自动追加进度时间线（从面谈记录映射）
    const stu = b.student_id ? bkStudentOf(b) : cachedStudents?.find(s=>s.name===b.name);
    if (stu) {
      const entry = makeProgressEntry({
        studentId: stu.id,
        studentName: b.name,
        major: b.major || stu.major,
        source: 'booking',
        sourceName: '面谈记录',
        bookingId: id,
        recorded_at: actual_time ? actual_time.slice(0,7).replace('-','年') + '月' : '',
        plan: daily_record.plan_status || '',
        apply: daily_record.apply_status || '',
        exam: daily_record.exam_status || '',
        notes: daily_record.extra || '',
      });
      if (entry.plan || entry.apply || entry.exam || entry.notes) {
        sb('/rest/v1/student_progress_timeline','POST',entry).catch(()=>{});
      }
    }

    setRecordMode('view',b);
    document.getElementById('copyRecordBtn').style.display='inline-flex';
    renderBookingPage(document.getElementById('mainContent'));
  }catch(e){alert('保存失败：'+e.message)}
}
function copyRecord(){
  const id=document.getElementById('recordId').value;
  const b=cachedBookings.find(x=>x.id===id);
  const text=b?buildRecordText(b):'';
  navigator.clipboard.writeText(text).then(()=>{const btn=document.getElementById('copyRecordBtn');btn.textContent='✓ 已复制';setTimeout(()=>btn.textContent='📋 复制记录',2000)}).catch(()=>alert('请手动选中文本复制'));
}

async function exportAllFiles(){
  const withFiles=cachedBookings.filter(b=>b.teacher_file_url);
  if(!withFiles.length){alert('暂无可导出的文件');return}
  const btn=document.querySelector('[onclick="exportAllFiles()"]');
  if(btn){btn.textContent='打包中…';btn.disabled=true}
  try{
    const zip=new JSZip();
    for(const b of withFiles){
      try{
        const res=await fetch(b.teacher_file_url);
        const blob=await res.blob();
        const ext=(b.teacher_file_url.split('.').pop()||'file').split('?')[0];
        const major=MAJORS[b.major]||b.major||'';
        zip.file(`${major}/${b.name}_${b.slot_date}.${ext}`,blob);
      }catch(e){}
    }
    const content=await zip.generateAsync({type:'blob'});
    const url=URL.createObjectURL(content);
    const a=document.createElement('a');
    a.href=url;a.download=`全部面谈文件_${new Date().toISOString().slice(0,10)}.zip`;
    document.body.appendChild(a);a.click();document.body.removeChild(a);
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){alert('打包失败：'+e.message)}
  finally{if(btn){btn.textContent='📦 批量导出全部文件';btn.disabled=false}}
}
function exportExcel(){
  const ym=`${bkYear}-${String(bkMonth+1).padStart(2,'0')}`;
  const data=cachedBookings.filter(b=>b.slot_date&&b.slot_date.startsWith(ym));
  if(!data.length){alert('当月暂无预约数据');return}
  const rows=data.map(b=>{const r=b.daily_record||{};return{
    '姓名':b.name,'专业':MAJORS[b.major]||b.major||'','预约日期':b.slot_date,'时间段':b.slot_time_range||'','时长(分钟)':b.duration,
    '面谈类型':typeLabel(b.type),'紧急程度':b.urgency==='high'?'紧急':b.urgency==='mid'?'适中':'一般',
    '出愿期间':b.exam_period||'','研究计划书':b.plan_status||'','面试准备':b.interview_status||'','具体需求':b.needs||'',
    '状态':bookingStatusLabel(b),'实际面谈时间':b.actual_time||'','实际面谈时长':b.actual_duration||'','备注':b.note||'',
    '知识进展':r.study_status||'','知识建议':r.study_advice||'','知识期限':r.study_deadline||'',
    '计划书状态':r.plan_status||'','计划书建议':r.plan_advice||'','计划书期限':r.plan_deadline||'',
    '出愿状态':r.apply_status||'','出愿建议':r.apply_advice||'','出愿期限':r.apply_deadline||'',
    '备考状态':r.exam_status||'','备考建议':r.exam_advice||'','备考期限':r.exam_deadline||'',
    '困惑问题':r.issue||'','困惑建议':r.issue_advice||'','补充':r.extra||''
  }});
  const ws=XLSX.utils.json_to_sheet(rows),wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'预约记录');
  XLSX.writeFile(wb,`面谈预约_${bkYear}年${bkMonth+1}月.xlsx`);
}

// ══════════════════════════════════
// SLOTS PAGE
// ══════════════════════════════════
function renderSlotsPage(mc){
  const ym=`${bkYear}-${String(bkMonth+1).padStart(2,'0')}`;
  let monthSlots=cachedSlots.filter(s=>s.date.startsWith(ym)&&majorInCurrentView(s.major)).sort((a,b)=>a.date.localeCompare(b.date)||a.time_range.localeCompare(b.time_range));
  // 填写人 + 用途 筛选
  if(slotFilterTeacher) monthSlots=monthSlots.filter(s=>(s.teacher_name||'')===slotFilterTeacher);
  if(slotFilterPurpose==='attendance') monthSlots=monthSlots.filter(s=>s.purpose==='attendance');
  else if(slotFilterPurpose==='interview') monthSlots=monthSlots.filter(s=>s.purpose!=='attendance');
  // 本月所有填写人（供下拉）
  const fillers=[...new Set(cachedSlots.filter(s=>s.date.startsWith(ym)&&s.teacher_name).map(s=>s.teacher_name))].sort();
  const slotBookedCount={};
  cachedBookings.filter(b=>b.status!=='cancelled').forEach(b=>{slotBookedCount[b.slot_id]=(slotBookedCount[b.slot_id]||0)+1});

  mc.innerHTML=`
  <div class="page-header">
    <div class="section-title">时间槽设定</div>
    <div class="month-nav">
      <button onclick="bkMonthShift(-1)">‹</button>
      <div class="month-display">${bkYear}·${String(bkMonth+1).padStart(2,'0')}</div>
      <button onclick="bkMonthShift(1)">›</button>
    </div>
  </div>
  <div class="swipe-row" style="grid-template-columns:300px 1fr">
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:4px;padding:18px">
      <div style="font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--text-3);margin-bottom:12px">新增时间槽</div>
      <div class="mode-tabs">
        <button class="mode-tab active" id="modeTabSingle" onclick="setSlotMode('single')">单次指定</button>
        <button class="mode-tab" id="modeTabRepeat" onclick="setSlotMode('repeat')">按星期循环</button>
      </div>
      <div id="panelSingle">
        <div class="form-group"><label class="form-label">日期</label><input type="date" id="slotDate"></div>
      </div>
      <div id="panelRepeat" style="display:none">
        <div class="form-group"><label class="form-label">适用星期（可多选）</label>
          <div class="weekday-grid" id="weekdayGrid">
            <button class="wd-btn" data-wd="1" onclick="toggleWd(this)">周一</button>
            <button class="wd-btn" data-wd="2" onclick="toggleWd(this)">周二</button>
            <button class="wd-btn" data-wd="3" onclick="toggleWd(this)">周三</button>
            <button class="wd-btn" data-wd="4" onclick="toggleWd(this)">周四</button>
            <button class="wd-btn" data-wd="5" onclick="toggleWd(this)">周五</button>
            <button class="wd-btn sat" data-wd="6" onclick="toggleWd(this)">周六</button>
            <button class="wd-btn sun" data-wd="0" onclick="toggleWd(this)">周日</button>
          </div>
        </div>
        <div class="form-group"><label class="form-label">日期范围</label>
          <div class="date-range-row"><input type="date" id="repeatStart"><input type="date" id="repeatEnd"></div>
        </div>
      </div>
      <div class="form-group"><label class="form-label">时间段</label>
        <div class="time-range-row">
          <input type="time" id="slotTimeStart" value="10:00">
          <div class="time-sep">—</div>
          <input type="time" id="slotTimeEnd" value="12:00">
        </div>
      </div>
      <div class="form-group"><label class="form-label">用途</label>
        <div style="display:flex;gap:6px" id="slotPurposeGroup">
          <div class="filter-chip active" data-value="interview" onclick="selectSlotPurpose(this)" style="padding:5px 16px;cursor:pointer">面谈</div>
          <div class="filter-chip" data-value="attendance" onclick="selectSlotPurpose(this)" style="padding:5px 16px;cursor:pointer">出勤</div>
        </div>
      </div>
      <div class="form-group" id="slotShiftWrap" style="display:none">
        <label class="form-label">班次（点选自动填时间，可再手动改）</label>
        <div style="display:flex;flex-wrap:wrap;gap:6px" id="slotShiftGroup">
          <div class="filter-chip" data-shift="早" data-start="09:30" data-end="18:30" onclick="selectShift(this)" style="padding:4px 12px;cursor:pointer">早 9:30-18:30</div>
          <div class="filter-chip" data-shift="中" data-start="11:00" data-end="20:00" onclick="selectShift(this)" style="padding:4px 12px;cursor:pointer">中 11:00-20:00</div>
          <div class="filter-chip" data-shift="晚" data-start="13:00" data-end="22:00" onclick="selectShift(this)" style="padding:4px 12px;cursor:pointer">晚 13:00-22:00</div>
          <div class="filter-chip" data-shift="半" data-start="09:30" data-end="14:00" onclick="selectShift(this)" style="padding:4px 12px;cursor:pointer">半天（时间自定）</div>
          <div class="filter-chip" data-shift="出差" data-start="09:30" data-end="18:30" onclick="selectShift(this)" style="padding:4px 12px;cursor:pointer">出差</div>
        </div>
      </div>
      <div class="form-group" id="slotAlsoInterviewWrap" style="display:none"></div>
      <div class="form-group"><label class="form-label">专业</label>
        <select id="slotMajor">
          ${majorSelectOptions('')}
        </select>
      </div>
      <div class="form-group" id="slotTypeWrap"><label class="form-label">面谈类型（可多选）</label>
        <div style="display:flex;flex-direction:column;gap:6px" id="slotTypeGroup">
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer"><input type="checkbox" value="daily" style="accent-color:var(--accent);width:16px;height:16px;flex-shrink:0">日常学习面谈（TA老师）</label>
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer"><input type="checkbox" value="plan" style="accent-color:var(--accent);width:16px;height:16px;flex-shrink:0">计划书相关（专业课老师）</label>
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer"><input type="checkbox" value="mock" style="accent-color:var(--accent);width:16px;height:16px;flex-shrink:0">模拟面试（按情况安排）</label>
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer"><input type="checkbox" value="vip" style="accent-color:var(--accent);width:16px;height:16px;flex-shrink:0">VIP预约（单独通道）</label>
        </div>
      </div>
      <div class="form-group"><label class="form-label">面谈地点（可选）</label>
        <select id="slotLocation">
          <option value="online">线上</option>
          <option value="offline_takadanobaba">线下 · 高田马场</option>
          <option value="offline_ichigaya">线下 · 市谷</option>
          <option value="both_takadanobaba">线上 · 线下均可（高田马场）</option>
          <option value="both_ichigaya">线上 · 线下均可（市谷）</option>
        </select>
      </div>
      <button class="btn btn-primary btn-full" onclick="addSlot()">＋ 添加时间槽</button>
    </div>
    <div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
        <div style="font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--text-3)">本月时间槽 <span class="badge-count">${monthSlots.length}</span></div>
        <div style="display:flex;gap:6px;align-items:center">
          <select onchange="slotFilterTeacher=this.value;renderSlotsPage(document.getElementById('mainContent'))" style="font-size:11px;padding:3px 6px;border:1px solid var(--border);border-radius:3px">
            <option value="">全部填写人</option>
            ${fillers.map(f=>`<option value="${f}" ${slotFilterTeacher===f?'selected':''}>👤${f}</option>`).join('')}
          </select>
          <select onchange="slotFilterPurpose=this.value;renderSlotsPage(document.getElementById('mainContent'))" style="font-size:11px;padding:3px 6px;border:1px solid var(--border);border-radius:3px">
            <option value="" ${!slotFilterPurpose?'selected':''}>全部用途</option>
            <option value="attendance" ${slotFilterPurpose==='attendance'?'selected':''}>仅出勤</option>
            <option value="interview" ${slotFilterPurpose==='interview'?'selected':''}>仅面谈</option>
          </select>
          <button class="btn-ghost" style="color:var(--danger)" onclick="clearMonthSlots()">清空本月</button>
          <button class="btn-ghost" onclick="clearAllSlots()">清空全部</button>
        </div>
      </div>
      ${(sleSetVisible(monthSlots.map(s=>s.id)),sleBar())}
      <div class="slot-list">
        ${monthSlots.length?monthSlots.map(s=>{
          const d=new Date(s.date),dow=DAYS[d.getDay()];
          const dc=d.getDay()===6?'var(--sat)':d.getDay()===0?'var(--sun)':'var(--text-2)';
          const cap=slotCap(s.time_range),booked=slotBookedCount[s.id]||0;
          const isLocked=s.locked||false;
          return `<div class="slot-item" style="${isLocked?'background:var(--danger-bg);border-color:var(--danger)':''}">
            <div class="slot-item-left">
              ${sleRowCheck(s.id)}
              ${s.purpose==='attendance'?`<span class="tag" style="background:#e8f0e4;color:#2a5a1a">出勤${s.shift?'·'+s.shift:''}</span>`:''}
              ${s.purpose!=='attendance'&&(Array.isArray(s.type)?s.type.length:s.type)?`<span class="tag ${typeTag(Array.isArray(s.type)?s.type[0]:s.type)}">${(Array.isArray(s.type)?s.type:[s.type]).filter(Boolean).map(t=>t==='daily'?'日常':t==='plan'?'计划书':t==='vip'?'VIP':'模拟').join('・')}</span>`:''}
              <span style="font-size:10px;color:var(--text-3)">${MAJORS[s.major]||s.major}</span>
              <span style="font-weight:500">${s.date.slice(5)}</span>
              <span style="font-size:10px;color:${dc}">${dow}</span>
              <span style="color:var(--text-2);font-size:10px">${s.time_range}</span>
              ${s.teacher_name?`<span style="font-size:10px;color:var(--accent,#8b5cf6)">👤${s.teacher_name}</span>`:'<span style="font-size:10px;color:var(--text-3)">👤未标记</span>'}
              ${locationShort(s.location)?`<span style="font-size:10px;color:${locationColor(s.location)}">${locationShort(s.location)}</span>`:''}
              <span style="font-size:10px;color:${isLocked?'var(--danger)':booked>=cap?'var(--danger)':'var(--ok)'}">${isLocked?'🔒 已锁定':booked+'/'+cap}</span>
            </div>
            <div style="display:flex;gap:4px">
              ${sleEditBtn(s.id)}
              <button onclick="lockSlot('${s.id}',${!isLocked})" style="font-size:10px;background:${isLocked?'var(--ok-bg)':'var(--danger-bg)'};color:${isLocked?'var(--ok)':'var(--danger)'};border:1px solid ${isLocked?'var(--ok)':'var(--danger)'};border-radius:2px;padding:1px 7px;cursor:pointer;font-family:inherit">${isLocked?'解锁':'锁定'}</button>
              <button class="btn-ghost" onclick="deleteSlot('${s.id}')">✕</button>
            </div>
          </div>`;
        }).join(''):'<div class="empty">本月暂无时间槽</div>'}
      </div>
    </div>
  </div>
  <div class="swipe-hint">← 左右滑动切换：新增表单 / 时间槽列表 →</div>`;

  // restore date defaults
  const today=new Date();
  document.getElementById('slotDate').valueAsDate=today;
  const y=today.getFullYear(),m=String(today.getMonth()+1).padStart(2,'0');
  document.getElementById('repeatStart').value=`${y}-${m}-01`;
  document.getElementById('repeatEnd').value=localDateStr(today);
}
// 时间槽编辑/批量修改（shared/slot-edit.js）的环境
function bkSleCtx(){
  return {
    slots:()=>cachedSlots,
    apply:(id,row)=>{const i=cachedSlots.findIndex(x=>x.id===id);if(i>=0)cachedSlots[i]={...cachedSlots[i],...row}},
    rerender:()=>renderSlotsPage(document.getElementById('mainContent')),
    majorOptions:cur=>majorSelectOptions(cur),
    allowedTypes:null,
    vipContent:[],
    vipPanel:false,
    fallbackBookings:()=>cachedBookings,
    canEdit:()=>true
  };
}
sleRegister(bkSleCtx);
function setSlotMode(m){
  slotMode=m;
  document.getElementById('modeTabSingle').classList.toggle('active',m==='single');
  document.getElementById('modeTabRepeat').classList.toggle('active',m==='repeat');
  document.getElementById('panelSingle').style.display=m==='single'?'':'none';
  document.getElementById('panelRepeat').style.display=m==='repeat'?'':'none';
}
function toggleWd(btn){btn.classList.toggle('selected')}
function datesForWeekdays(wds,s,e){const start=new Date(s),end=new Date(e);if(isNaN(start)||isNaN(end)||start>end)return[];const dates=[],cur=new Date(start);while(cur<=end){if(wds.includes(cur.getDay()))dates.push(cur.toISOString().slice(0,10));cur.setDate(cur.getDate()+1)}return dates}
// 时间槽用途切换：出勤→只显示班次；面谈→显示面谈类型。两者时间各填各的，不再兼容
function selectSlotPurpose(el){
  document.querySelectorAll('#slotPurposeGroup .filter-chip').forEach(c=>c.classList.remove('active'));
  el.classList.add('active');
  const isAttend = el.dataset.value==='attendance';
  const typeWrap=document.getElementById('slotTypeWrap');
  const shiftWrap=document.getElementById('slotShiftWrap');
  if(shiftWrap) shiftWrap.style.display = isAttend?'block':'none';
  // 出勤：隐藏面谈类型（面谈请单独填）；面谈：显示面谈类型
  if(typeWrap) typeWrap.style.display = isAttend?'none':'block';
}
// 出勤班次：点选自动填标准时间（可再手动改），记录班次名
function selectShift(el){
  document.querySelectorAll('#slotShiftGroup .filter-chip').forEach(c=>c.classList.remove('active'));
  el.classList.add('active');
  const s=el.dataset.start, e=el.dataset.end;
  if(s) document.getElementById('slotTimeStart').value=s;
  if(e) document.getElementById('slotTimeEnd').value=e;
}
async function addSlot(){
  const ts=document.getElementById('slotTimeStart').value,te=document.getElementById('slotTimeEnd').value;
  const purpose=document.querySelector('#slotPurposeGroup .filter-chip.active')?.dataset.value||'interview';
  const shift=purpose==='attendance'?(document.querySelector('#slotShiftGroup .filter-chip.active')?.dataset.shift||''):'';
  const alsoInterview=false;
  const types=[...document.querySelectorAll('#slotTypeGroup input:checked')].map(c=>c.value);
  const major=document.getElementById('slotMajor').value;
  if(!major){alert('请选择专业');return}
  const location=document.getElementById('slotLocation').value||'online';
  if(!ts||!te){alert('请填写时间段');return}
  if(ts>=te){alert('结束时间需晚于开始时间');return}
  // 只有面谈用途需要选面谈类型；出勤不需要
  const needTypes = purpose==='interview';
  if(needTypes && !types.length){alert('请至少选择一个面谈类型');return}
  const timeRange=`${ts}–${te}`;
  let dates=[];
  if(slotMode==='single'){const d=document.getElementById('slotDate').value;if(!d){alert('请选择日期');return}dates=[d]}
  else{const wds=[...document.querySelectorAll('#weekdayGrid .wd-btn.selected')].map(b=>parseInt(b.dataset.wd));if(!wds.length){alert('请选择至少一个星期');return}const rs=document.getElementById('repeatStart').value,re=document.getElementById('repeatEnd').value;if(!rs||!re){alert('请填写日期范围');return}dates=datesForWeekdays(wds,rs,re);if(!dates.length){alert('所选范围内没有符合的日期');return}}
  const existing=new Set(cachedSlots.map(s=>`${s.date}|${s.time_range}|${(Array.isArray(s.type)?s.type:[s.type]).join(',')}|${s.major}|${s.purpose||'interview'}`));
  const toInsert=[];
  const typeKey=types.join(',');
  for(const date of dates){
    const key=`${date}|${timeRange}|${typeKey}|${major}|${purpose}`;
    if(existing.has(key)) continue;
    if(purpose==='attendance'){
      // 纯出勤（给管理者看，无面谈类型）。面谈请单独填面谈时间槽
      toInsert.push({id:`${Date.now()}-${Math.random().toString(36).slice(2,6)}`,date,time_range:timeRange,type:[],major,location,purpose:'attendance',shift,also_interview:false});
    } else {
      toInsert.push({id:`${Date.now()}-${Math.random().toString(36).slice(2,6)}`,date,time_range:timeRange,type:types,major,location,purpose:'interview',shift:'',also_interview:false});
    }
    existing.add(key);
  }
  if(!toInsert.length){alert('所选日期的时间槽已存在');return}
  try{const res=await sb('/rest/v1/slots','POST',toInsert);cachedSlots=[...cachedSlots,...(Array.isArray(res)?res:toInsert)];renderSlotsPage(document.getElementById('mainContent'));if(toInsert.length>1)alert(`已添加 ${toInsert.length} 个时间槽`)}
  catch(e){alert('添加失败：'+e.message)}
}
async function lockSlot(id, lock){
  try{
    await sb(`/rest/v1/slots?id=eq.${id}`,'PATCH',{locked:lock});
    const s=cachedSlots.find(x=>x.id===id);
    if(s) s.locked=lock;
    renderSlotsPage(document.getElementById('mainContent'));
  }catch(e){alert('操作失败：'+e.message)}
}

async function deleteSlot(id){
  if(!confirm('确定删除这个时间槽？'))return;
  try{await sb(`/rest/v1/slots?id=eq.${id}`,'DELETE');cachedSlots=cachedSlots.filter(s=>s.id!==id);renderSlotsPage(document.getElementById('mainContent'))}catch(e){alert('删除失败：'+e.message)}
}
async function clearMonthSlots(){
  const ym=`${bkYear}-${String(bkMonth+1).padStart(2,'0')}`;
  if(!confirm(`确定清空 ${bkYear}年${bkMonth+1}月 的所有时间槽？`))return;
  try{await sb(`/rest/v1/slots?date=like.${ym}*`,'DELETE');cachedSlots=cachedSlots.filter(s=>!s.date.startsWith(ym));renderSlotsPage(document.getElementById('mainContent'))}catch(e){alert('操作失败：'+e.message)}
}
async function clearAllSlots(){
  if(!confirm('确定清空全部时间槽？此操作不可恢复。'))return;
  try{await sb('/rest/v1/slots?id=neq.null','DELETE');cachedSlots=[];renderSlotsPage(document.getElementById('mainContent'))}catch(e){alert('操作失败：'+e.message)}
}

async function revertToConfirmed(id){
  if(!confirm('确定撤销「已完成」状态，改回「已确认」？'))return;
  try{
    await sb(`/rest/v1/bookings?id=eq.${id}`,'PATCH',{status:'confirmed'});
    const b=cachedBookings.find(x=>x.id===id);
    if(b) b.status='confirmed';
    renderBookingPage(document.getElementById('mainContent'));
  }catch(e){alert('操作失败：'+e.message)}
}

// ══════════════════════════════════
// 未关联记录（仅管理员）：student_id 为空的预约，按姓名分组；可合并到已有学生，或建档
// ══════════════════════════════════
let bkUnlinkedOpen=null; // 展开的姓名
function bkUnlinkedGroups(){
  const groups={};
  (cachedBookings||[]).filter(b=>!b.student_id).forEach(b=>{
    const k=b.name||'（未填姓名）';
    (groups[k]=groups[k]||{name:k,list:[]}).list.push(b);
  });
  return Object.values(groups).map(g=>{
    g.list.sort((a,b)=>(b.slot_date||'').localeCompare(a.slot_date||''));
    g.majors=[...new Set(g.list.map(b=>b.major).filter(Boolean))];
    g.sameName=(cachedStudents||[]).filter(s=>s.name===g.name).length;
    return g;
  }).sort((a,b)=>(b.list[0].slot_date||'').localeCompare(a.list[0].slot_date||''));
}
function renderUnlinkedBookingPage(mc){
  const groups=bkUnlinkedGroups();
  const total=groups.reduce((n,g)=>n+g.list.length,0);
  mc.innerHTML=`
  <div class="page-header"><div class="section-title">预约管理</div></div>
  <div class="btn-group" style="margin-bottom:10px">
    <button onclick="setBkSection('regular')">面谈预约</button>
    <button onclick="setBkSection('vip')">VIP预约</button>
    <button class="active" onclick="setBkSection('unlinked')">未关联记录</button>
  </div>
  <div style="font-size:12px;color:var(--text-3);margin-bottom:10px">没有关联学生档案的预约（全部月份） <strong style="color:var(--text)">${total}</strong> 条 · ${groups.length} 个姓名。点一行展开明细；「合并到学生 / 建档」会把这一组全部挂到同一个学生名下。</div>
  ${groups.length?groups.map(g=>{
    const open=bkUnlinkedOpen===g.name;
    const nm=g.name.replace(/'/g,"\\'");
    return `<div style="background:var(--surface);border:1px solid var(--border);border-radius:4px;margin-bottom:6px">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 12px;cursor:pointer" onclick="bkUnlinkedOpen=bkUnlinkedOpen==='${nm}'?null:'${nm}';renderUnlinkedBookingPage(document.getElementById('mainContent'))">
        <span style="font-size:13px;font-weight:600">${g.name}</span>
        <span style="font-size:11px;color:var(--text-3)">${g.list.length} 条 · ${g.list[g.list.length-1].slot_date||''} ～ ${g.list[0].slot_date||''}</span>
        <span style="font-size:11px;color:var(--text-2)">${g.majors.map(m=>MAJORS[m]||m).join('・')||'未填专业'}</span>
        ${g.sameName?`<span style="font-size:10px;color:var(--warn);border:1px solid var(--warn);border-radius:2px;padding:0 5px">档案里有 ${g.sameName} 个同名学生</span>`:''}
        <button class="btn btn-outline btn-sm" style="margin-left:auto" onclick="event.stopPropagation();bkMergeGroup('${nm}')">合并到学生 / 建档</button>
      </div>
      ${open?`<div style="border-top:1px solid var(--border-light);padding:6px 12px">${g.list.map(b=>`<div style="font-size:11px;color:var(--text-2);padding:4px 0;border-bottom:1px dashed var(--border-light)">${b.slot_date||''} ${b.slot_time_range||''} · ${typeLabel(b.type)||b.type||''} · ${MAJORS[b.major]||b.major||''} · ${bookingStatusLabel(b)}</div>`).join('')}</div>`:''}
    </div>`;
  }).join(''):'<div class="empty">没有未关联的预约记录</div>'}`;
}
async function bkMergeGroup(name){
  const g=bkUnlinkedGroups().find(x=>x.name===name);
  if(!g) return;
  const ids=g.list.map(b=>b.id);
  const r=await openBookingClaim(g.list[0],{students:bkClaimStudents(),bookingIds:ids,searchAll:true,title:`「${g.name}」的 ${ids.length} 条记录：合并到学生 / 建档`});
  if(!r) return;
  bkApplyClaim(ids,r);
  bkUnlinkedOpen=null;
  renderUnlinkedBookingPage(document.getElementById('mainContent'));
}

// 学生预约链接面板：专业按领域分组（顺序同 DOMAINS；分组标签如「社会人文」排在成员专业前面）
function bkLinkGroups(){
  const domOf=k=>keyDomain(k)||(isMajorGroup(k)?MAJOR_DOMAIN[groupMajors(k)[0]]:'')||'其他';
  const map={};
  majorFilterKeys().forEach(k=>{ const d=domOf(k); (map[d]=map[d]||[]).push(k); });
  const order=DOMAINS.map(d=>d.label);
  return Object.keys(map).sort((a,b)=>{ const ia=order.indexOf(a), ib=order.indexOf(b); return (ia<0?99:ia)-(ib<0?99:ib); }).map(d=>({domain:d,keys:map[d]}));
}
function bkCopyLink(url,msg){
  const done=()=>bkToast(msg);
  const fallback=()=>{ const t=document.createElement('textarea'); t.value=url; t.style.cssText='position:fixed;opacity:0'; document.body.appendChild(t); t.select(); let ok=false; try{ ok=document.execCommand('copy'); }catch(e){} t.remove(); ok?done():prompt('请手动复制链接：',url); };
  if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done).catch(fallback); else fallback();
}
function bkToast(msg){
  let el=document.getElementById('bkToast');
  if(!el){ el=document.createElement('div'); el.id='bkToast'; el.style.cssText='position:fixed;left:50%;bottom:40px;transform:translateX(-50%);background:#1a1814;color:#fff;font-size:12px;padding:8px 16px;border-radius:4px;z-index:9999;pointer-events:none;transition:opacity .2s'; document.body.appendChild(el); }
  el.textContent=msg; el.style.opacity='1';
  clearTimeout(el._t); el._t=setTimeout(()=>{ el.style.opacity='0'; },2000);
}
