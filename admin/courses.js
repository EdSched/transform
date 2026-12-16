let pendingCourseImport=[];

// 课程名 → 专业映射
// 专业列名 → major key
function detectMajorsFromField(str){
  if(!str) return [];
  const parts=String(str).split(/[,，、\/]/);
  const result=[];
  for(const p of parts){
    const s=p.trim();
    const grpKey=Object.keys(MAJOR_GROUPS).find(g=>MAJOR_GROUP_LABEL[g]&&s.includes(MAJOR_GROUP_LABEL[g]));
    if(grpKey){result.push(...groupMajors(grpKey))}
    else if(/经营|経営/i.test(s)) result.push('keiei');
    else if(/经济|経済/i.test(s)) result.push('keizai');
    else if(/社会学/i.test(s)) result.push('shakai');
    else if(/新闻|新传|新伝/i.test(s)) result.push('shinpan');
    else if(/福祉/i.test(s)) result.push('fukushi');
  }
  return [...new Set(result)];
}

// JS Date → YYYY-MM-DD
function dateToStr(d){
  if(!d||!(d instanceof Date)||isNaN(d)) return '';
  // Excel日期用UTC，补时区偏移
  const local=new Date(d.getTime()+d.getTimezoneOffset()*60000);
  return local.toISOString().slice(0,10);
}

// 星期字符串 → 星期数组 [0=日,1=一…]
function parseWeekdays(str){
  if(str===null||str===undefined||str==='') return [];
  str=String(str);
  const days=[];
  // 中文：周X/星期X/礼拜X 及单字 一二三…日/天
  const cn={'日':0,'天':0,'一':1,'二':2,'三':3,'四':4,'五':5,'六':6};
  const cm=str.match(/[周星期礼拜]+\s*([日天一二三四五六])/g);
  if(cm) cm.forEach(m=>{const ch=m.slice(-1); if(ch in cn) days.push(cn[ch]);});
  // 数字：1-7（ISO：周一=1…周日=7）→ JS getDay()（周日=0）；7→0，1-6原样
  const nm=str.match(/\d+/g);
  if(nm) nm.forEach(n=>{let v=parseInt(n,10); if(v>=1&&v<=7) days.push(v===7?0:v);});
  return [...new Set(days)];
}

// 从第一回日期+星期+回数 生成所有日期
function generateSessionDatesFromFirst(firstDate,weekdays,totalSessions){
  if(!firstDate||!weekdays.length||!totalSessions) return [];
  const dates=[];
  const cur=new Date(firstDate+'T12:00:00');
  // 最多往后推2年防死循环
  const limit=new Date(firstDate+'T12:00:00');
  limit.setFullYear(limit.getFullYear()+2);
  while(dates.length<totalSessions&&cur<=limit){
    if(weekdays.includes(cur.getDay())) dates.push(cur.getFullYear()+'-'+String(cur.getMonth()+1).padStart(2,'0')+'-'+String(cur.getDate()).padStart(2,'0'));
    cur.setDate(cur.getDate()+1);
  }
  return dates;
}

// ── 批量导入课程（Excel）：和手动添加同一套规则（自动排期、校区三选一、回数 ⇄ 最后一回日期、跳过全局假期）──
const COURSE_IMPORT_COLS=['课程名称','专业','期数','课程属性','讲师','校区','授课形式','星期','上课时间','课时','课程回数','第一回日期','最后一回日期','照常上课的假期','备注'];
function downloadCourseImportTemplate(){
  if(typeof XLSX==='undefined'){ alert('Excel 组件还没加载好，请稍后再试'); return; }
  const wb=XLSX.utils.book_new();
  const ex=['社会人文大课','社会学、新闻传播学、社会福祉学','自动排期','专业课','山田','高马校区','线下＋线上','周六','10:00-12:00/13:00-15:00',4,10,'2027-04-10','','','']
  const ws=XLSX.utils.aoa_to_sheet([COURSE_IMPORT_COLS,ex,['经营学大课','经营学','1月期','共通课','','线上','线上','周二,周四','19:00-21:00','',,'2027-01-12','2027-03-25','','回数留空，按最后一回日期算']]);
  ws['!cols']=COURSE_IMPORT_COLS.map(c=>({wch:Math.max(10,c.length*2+2)}));
  XLSX.utils.book_append_sheet(wb,ws,'课程');
  const tip=[['列','怎么填'],
    ['课程名称','必填'],
    ['专业','必填。可多个，用 、 或 , 分隔；写「社会人文」会带上社会学、新闻传播学、社会福祉学三个专业'],
    ['期数','留空或「自动排期」= 按第一回、最后一回日期自动算（如 2027春夏期）；也可填 1月期 / 4月期 / 7月期 / 10月期；填「暂定」= 之后再调整'],
    ['课程属性','专业课 / 共通课 / 班课（留空也可以）'],
    ['讲师','多人用 / 分隔'],
    ['校区','高马校区 / 市谷校区 / 线上（只能这三个；写「高马」「市谷」也认）'],
    ['授课形式','线下 / 线上 / 线下＋线上。留空：校区是线上→线上；高马、市谷→线下＋线上'],
    ['星期','必填。如 周六，多个用逗号：周二,周四'],
    ['上课时间','如 14:00-18:00；一天有多段用 / 分隔：10:00-12:00/13:00-15:00'],
    ['课时','小时数，用于工资核算。留空：按上课时间自动算'],
    ['课程回数 / 最后一回日期','至少填一个。只填回数→按星期往后排、跳过全局假期，算出最后一回；只填最后一回日期→算出回数；两个都填会核对，对不上这一行不导入'],
    ['第一回日期','必填。格式 2027-04-10'],
    ['照常上课的假期','选填。哪些全局假期这门课照常上课，填日期，多个用逗号：2027-05-03,2027-05-04'],
    ['备注','选填'],
    ['单回明细（可选）','如需给每一回写单回名称 / 讲师，用「单回明细」这张表：课程名称、第几回、单回名称、单回讲师、备注']];
  const wt=XLSX.utils.aoa_to_sheet(tip); wt['!cols']=[{wch:22},{wch:110}];
  XLSX.utils.book_append_sheet(wb,wt,'填写说明');
  const wd=XLSX.utils.aoa_to_sheet([['课程名称','第几回','单回名称','单回讲师','备注'],['社会人文大课',1,'第一回主题','山田','']]);
  XLSX.utils.book_append_sheet(wb,wd,'单回明细');
  XLSX.writeFile(wb,'课程批量导入模板.xlsx');
}
function ciDate(v){
  if(v instanceof Date) return dateToStr(v);
  const t=String(v==null?'':v).trim(); if(!t) return '';
  return normalizeDateStr(t);
}
function ciParseRow(row,detailMap){
  const g=k=>String(row[k]==null?'':row[k]).trim();
  const errs=[], name=g('课程名称');
  const majors=detectMajorsFromField(g('专业'));
  if(!majors.length) errs.push('专业没有识别出来');
  // 期数
  const pRaw=g('期数').replace(/\s/g,'');
  let periodSel='__auto__';
  if(!pRaw||/^自动/.test(pRaw)) periodSel='__auto__';
  else if(/^暂定/.test(pRaw)) periodSel='__tbd__';
  else if(/(1|4|7|10)月期$/.test(pRaw)&&!/^\d{4}年\d{1,2}月$/.test(pRaw)) periodSel=pRaw.match(/(1|4|7|10)月期$/)[0];
  else errs.push('期数只能是 自动排期 / 1月期 / 4月期 / 7月期 / 10月期 / 暂定');
  const course_type=g('课程属性');
  if(course_type&&!['专业课','共通课','班课'].includes(course_type)) errs.push('课程属性只能是 专业课 / 共通课 / 班课');
  const campRaw=g('校区'), campus=campRaw?campusNormalize(campRaw):'';
  if(campRaw&&!campus) errs.push('校区只能是 高马校区 / 市谷校区 / 线上');
  let delivery=g('授课形式').replace('+','＋');
  if(delivery&&!['线下','线上','线下＋线上'].includes(delivery)){ errs.push('授课形式只能是 线下 / 线上 / 线下＋线上'); delivery=''; }
  if(!delivery&&campus) delivery=(CAMPUS_OPTS.find(o=>o.value===campus)||{}).delivery||'';
  const wdStr=g('星期');
  if(!courseWdList(wdStr).length) errs.push('星期没有识别出来');
  const timeRange=normalizeTimeRanges(g('上课时间'));
  const hours=parseFloat(g('课时'))||(parseTimeRanges(timeRange).length?timeRangesHours(timeRange):0)||null;
  const first=ciDate(row['第一回日期']), lastIn=ciDate(row['最后一回日期']), total0=parseInt(g('课程回数'))||0;
  if(!first) errs.push('第一回日期缺失或格式不对');
  if(!total0&&!lastIn) errs.push('课程回数和最后一回日期至少填一个');
  if(first&&lastIn&&lastIn<first) errs.push('最后一回日期早于第一回日期');
  const except=g('照常上课的假期').split(/[,，、;；\s]+/).map(normalizeDateStr).filter(Boolean).sort().join(',');
  let dates=[],hits=[],total=total0,last=lastIn;
  if(!errs.length||(first&&wdStr&&(total0||lastIn))){
    const frame={first_session_date:first,weekdays:wdStr,skip_dates:'',holiday_except:except};
    if(first&&courseWdList(wdStr).length&&!(lastIn&&lastIn<first)){
      const sc=courseScan(frame,total0&&!lastIn?{total:total0}:{last:lastIn});
      dates=sc.dates; hits=sc.hits;
      if(!dates.length) errs.push('按星期排不出课，请检查');
      else if(total0&&lastIn&&dates.length!==total0) errs.push(`按星期、跳过假期，这段时间是 ${dates.length} 回，填的是 ${total0} 回`);
      else if(total0&&!lastIn&&dates.length<total0) errs.push(`按星期只排出 ${dates.length} 回（需要 ${total0} 回）`);
      else { total=dates.length; last=dates[dates.length-1]; }
    }
  }
  if(!name) errs.push('课程名称缺失');
  let pf={};
  if(first&&last){
    if(periodSel==='__auto__'){ const nm=autoPeriodOf(first,last); pf={period:/^\d{4}年\d{1,2}月$/.test(nm)?stripPeriodYear(nm):periodFromDate(first),period_override:nm,period_auto:true}; }
    else if(periodSel==='__tbd__') pf={period:null,period_override:null,period_auto:false};
    else pf={period:periodSel,period_override:null,period_auto:false};
  }
  return { name,major:majors,course_type,teacher:g('老师')||g('讲师'),campus,delivery,weekdays:wdStr,time_range:timeRange,actual_hours:hours,
    total_sessions:total,first_session_date:first,start_date:first||null,end_date:last||null,holiday_except:except||null,notes:g('备注'),
    ...pf,_dates:dates,_hits:hits,_details:detailMap[name]||[],_errs:errs };
}

function handleCourseImportFile(input){
  const file=input.files[0];
  if(!file) return;
  input.value='';
  const reader=new FileReader();
  reader.onload=async e=>{
    try{
      if(!HOLIDAYS.length) await loadHolidaysFromDB();
      const wb=XLSX.read(e.target.result,{type:'array',cellDates:true});
      const mainData=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''});
      const detailSheetName=wb.SheetNames.find(n=>n.includes('单回')||n.includes('明细'));
      const detailData=detailSheetName?XLSX.utils.sheet_to_json(wb.Sheets[detailSheetName],{defval:''}):[];
      const detailMap={};
      for(const row of detailData){
        const name=String(row['课程名称']||'').trim();
        if(!name) continue;
        (detailMap[name]=detailMap[name]||[]).push({
          num:parseInt(row['第几回']||0), title:String(row['单回名称']||'').trim(),
          teacher:String(row['单回讲师']||'').trim(), notes:String(row['备注']||'').trim() });
      }
      const rows=[];
      for(const row of mainData){
        const name=String(row['课程名称']||'').trim();
        if(!name||name==='课程名称') continue;
        rows.push(ciParseRow(row,detailMap));
      }
      if(!rows.length){alert('未能解析到课程数据，请检查Excel格式（可以先下载模板）');return}
      // 已存在判断：同课程名 + 第一回日期 算同一条
      const existingKeys=new Set(cachedCourses.map(c=>`${c.name}|${c.first_session_date||''}`));
      pendingCourseImport=rows.map(r=>({...r,_exists:existingKeys.has(`${r.name}|${r.first_session_date}`)}));
      showCourseImportPreview();
    }catch(err){alert('解析失败：'+err.message+'\n'+err.stack)}
  };
  reader.readAsArrayBuffer(file);
}

function showCourseImportPreview(){
  const bad=pendingCourseImport.filter(r=>!r._exists&&r._errs.length);
  const newRows=pendingCourseImport.filter(r=>!r._exists&&!r._errs.length);
  const skipRows=pendingCourseImport.filter(r=>r._exists);
  const preview=document.getElementById('courseImportPreview');
  const e=escTM;
  preview.innerHTML=`
    <div style="display:flex;gap:12px;margin-bottom:14px;flex-wrap:wrap">
      <div style="background:var(--ok-bg);border-radius:3px;padding:8px 14px;font-size:12px"><strong style="color:var(--ok)">${newRows.length}</strong> <span style="color:var(--text-2)">门课程将导入</span></div>
      <div style="background:var(--warn-bg);border-radius:3px;padding:8px 14px;font-size:12px"><strong style="color:var(--warn)">${skipRows.length}</strong> <span style="color:var(--text-2)">门已存在（同名同第一回日期）将跳过</span></div>
      ${bad.length?`<div style="background:#fdecea;border-radius:3px;padding:8px 14px;font-size:12px"><strong style="color:#c0392b">${bad.length}</strong> <span style="color:var(--text-2)">门有问题，不会导入</span></div>`:''}
    </div>
    ${bad.length?`<div style="border:1px solid #e8b4ae;background:#fdf5f4;border-radius:3px;padding:8px 12px;margin-bottom:10px;font-size:12px">${bad.map(r=>`<div style="padding:2px 0"><b>${e(r.name)}</b>：${r._errs.map(e2=>e(e2)).join('；')}</div>`).join('')}</div>`:''}
    ${newRows.length?`<div style="max-height:360px;overflow-y:auto;border:1px solid var(--border);border-radius:3px">
      <table class="student-table" style="margin:0">
        <thead><tr><th>课程名称</th><th>专业</th><th>期数</th><th>讲师</th><th>校区</th><th>形式</th><th>星期</th><th>起止</th><th>回数</th><th>跳过的假期</th></tr></thead>
        <tbody>${newRows.map(r=>{ const sk=r._hits.filter(h=>!h.excepted); return `<tr>
          <td style="font-size:11px">${e(r.name)}</td>
          <td style="font-size:11px">${e((r.major||[]).map(m=>MAJORS[m]||m).join('・'))}</td>
          <td style="font-size:11px">${r.period_auto?'自动：'+e(r.period_override):(r.period?e(r.period):'<span style="color:#7a5b00">暂定</span>')}</td>
          <td style="font-size:11px">${e(r.teacher)}</td>
          <td style="font-size:11px">${e(campusLabel(r.campus))}</td>
          <td style="font-size:11px">${e(r.delivery)}</td>
          <td style="font-size:11px">${e(r.weekdays)}</td>
          <td style="font-size:11px">${e(r.first_session_date)}～${e(r.end_date||'')}</td>
          <td style="font-size:11px">${r.total_sessions}回</td>
          <td style="font-size:11px;color:var(--text-3)">${sk.length?sk.map(h=>e(ccMD(h.date)+' '+h.label)).join('、'):'—'}</td>
        </tr>`}).join('')}</tbody>
      </table>
    </div>`:'<div class="empty" style="padding:20px">没有可导入的课程</div>'}`;
  document.getElementById('courseImportConfirmBtn').disabled=!newRows.length;
  document.getElementById('courseImportModal').classList.add('open');
}

async function confirmCourseImport(){
  const newRows=pendingCourseImport.filter(r=>!r._exists&&!r._errs.length);
  if(!newRows.length){closeModal('courseImportModal');return}
  const confirmed=document.getElementById('importConfirmPublish')?.checked||false;
  const btn=document.getElementById('courseImportConfirmBtn');
  btn.textContent='导入中…';btn.disabled=true;
  const done=[];
  try{
    for(const r of newRows){
      const courseId=`c-${Date.now()}-${Math.random().toString(36).slice(2,5)}`;
      const course=withCourseDomain({
        id:courseId,name:r.name,major:r.major,period:r.period,period_override:r.period_override||null,period_auto:!!r.period_auto,
        course_type:r.course_type,teacher:r.teacher,campus:r.campus,
        delivery:r.delivery,weekdays:r.weekdays,time_range:r.time_range,actual_hours:r.actual_hours,
        total_sessions:r.total_sessions,first_session_date:r.first_session_date||null,
        start_date:r.start_date,end_date:r.end_date,holiday_except:r.holiday_except,
        notes:r.notes,
        has_details:(r._details||[]).some(d=>d.title||d.teacher)
      },r.major);
      const res=await sb('/rest/v1/courses','POST',[course]);
      cachedCourses.push(Array.isArray(res)?res[0]:course);
      if(r._dates.length){
        const details=r._details||[];
        const sessions=r._dates.map((date,i)=>{
          const detail=details.find(d=>d.num===i+1)||{};
          const tv=detail.teacher||acSingleTeacher(r.teacher);
          return {
            id:`s-${Date.now()}-${i}-${Math.random().toString(36).slice(2,4)}`,
            course_id:courseId,course_name:r.name,major:r.major,
            session_date:date,session_number:i+1,
            time_range:r.time_range,actual_hours:r.actual_hours,
            delivery:r.delivery,campus:r.campus,
            teacher:tv,
            session_title:detail.title||'',
            session_teacher:tv,
            confirmed,homework_enabled:false
          };
        });
        for(let i=0;i<sessions.length;i+=20){
          const chunk=sessions.slice(i,i+20);
          const sres=await sb('/rest/v1/course_sessions','POST',chunk);
          cachedSessions.push(...(Array.isArray(sres)?sres:chunk));
        }
      }
      done.push({course:Array.isArray(res)?res[0]:course,dates:r._dates});
      await new Promise(resolve=>setTimeout(resolve,120));
    }
    closeModal('courseImportModal');
    renderCoursesPage(document.getElementById('mainContent'));
    courseConfirmOpen({ title:`成功导入 ${done.length} 门课程，请核对`, items:done });
  }catch(e){
    alert('导入失败：'+e.message+(done.length?`\n（已经导入了前 ${done.length} 门，请不要重复导入这几门）`:''));
    btn.textContent='确认导入';btn.disabled=false;
    if(done.length) renderCoursesPage(document.getElementById('mainContent'));
  }
}

let coursesShowN=30, coursesShowSig='';  // 课程列表分页（每次 30 组）
let coursesMajorFilter='none';  // 初始不选任何专业，需手动点选后才显示课程（避免一打开满屏）
let coursesDomainFilter='';  // 总览时按领域筛（空=全部领域）
let coursesPeriodFilter='current'; // 'current' | 'all'

// 判断当前是哪个期（按当前月份）


// 课程名去掉末尾数字 → 归组key
function courseGroupKey(name){
  // 用完整课程名（分班1/2、N1/N2 等都是不同的课，不做任何删减）
  return (name||'').trim();
}

// 课程名颜色（根据关键词）
// 字符串 → 稳定柔和颜色（HSL，低饱和高亮度，保证浅底深字可读）
function autoColorFromStr(str){
  str=String(str||'x');
  let h=0; for(let i=0;i<str.length;i++){ h=(h*31+str.charCodeAt(i))%360; }
  return { bg:`hsl(${h},46%,90%)`, text:`hsl(${h},55%,30%)` };
}
function courseColor(name, course){
  const n=name||'';
  // ① 文科现有关键词配色（保留，好看）
  if(/宏观/.test(n)) return {bg:'#ddeaf8',text:'#1a3a6a'};
  if(/微观/.test(n)) return {bg:'#ddf0e0',text:'#1a4a28'};
  if(/数学/.test(n)) return {bg:'#e8e4f8',text:'#3a2a7a'};
  if(/习题/.test(n)) return {bg:'#faecd8',text:'#5a3010'};
  if(/計量|计量|方法論|方法论/.test(n)) return {bg:'#d8f0ea',text:'#0a4038'};
  if(/共通/.test(n)) return {bg:'#ece8e0',text:'#3a3830'};
  if(/過去問|过去问|備考|备考/.test(n)) return {bg:'#f8e4dc',text:'#6a2818'};
  if(/経営|经营/.test(n)) return {bg:'#ddeaf8',text:'#1a3a6a'};
  if(/社会学|社会人文/.test(n)) return {bg:'#ddf0e0',text:'#1a4a28'};
  if(/新闻|新伝/.test(n)) return {bg:'#e8e4f8',text:'#3a2a7a'};
  if(/福祉/.test(n)) return {bg:'#faecd8',text:'#5a3010'};
  if(/zemi|ゼミ|seminar/i.test(n)) return {bg:'#d8f0ea',text:'#0a4038'};
  // ② 其他领域：颜色 = 专业 + 名字关键词 + 校区 组合生成
  //    这样同专业但不同班型（托福/托业）、不同校区的课，颜色都能区分
  const mj=(course&&(course.major||[])[0])||'';
  const kw=(n.match(/托福|托业|托業|衔接|衝刺|冲刺|基础|基礎|N[1-5]|口语|写作|会话|中级|高级|进阶|零基础|特进/)||[])[0]||'';
  const campus=(course&&course.campus)||'';
  const seed = mj+'|'+kw+'|'+campus;
  if(seed!=='||') return autoColorFromStr(seed);
  const per=(course&&course.period)||'';
  if(per) return autoColorFromStr('period_'+per);
  return autoColorFromStr('name_'+n);
}

// 课程期判断（根据 start_date 月份）


// 日期格式 → M/D 周X
function fmtSessionDate(dateStr){
  if(!dateStr) return '';
  const d=new Date(dateStr);
  const dow=['周日','周一','周二','周三','周四','周五','周六'][d.getDay()];
  const dowColor=d.getDay()===6?'#1a4a8a':d.getDay()===0?'#8a1a2c':'var(--text-2)';
  return {short:`${d.getMonth()+1}/${d.getDate()}`,dow,dowColor};
}

let coursesTypeFilter='all';
let coursesCampusFilter='all'; // 校区筛选：all/高马/市谷/线上
let coursesArchiveFilter='active'; // 状态筛选：active 进行中 | ended 已结课 | all 全部（默认只看进行中，隐藏已上完的课）

// 课程是否已结课：以该课最后一个课次日期判断，无课次则看 end_date；两者都无 → 视为进行中
function courseIsEnded(c){
  const today=localDateStr();
  const dates=cachedSessions.filter(s=>s.course_id===c.id&&s.session_date).map(s=>s.session_date).sort();
  const last=dates.length?dates[dates.length-1]:(c.end_date||'');
  if(!last) return false;
  return last<today;
}

// ══════════════════════════════════
// COURSE CLEANUP PAGE
// ══════════════════════════════════
let cleanupSelected=new Set();
let cleanupOpenGroups=new Set();   // 展开的「年+期」分组
let cleanupShowNonDup=new Set();   // 分组内展开「无重复课程」的key
let cleanupTypeFilter='all';
let cleanupCampusFilter='all';
let cleanupMajorFilter='all';
let cleanupPeriodFilter='all';
let cleanupHwFilter=false;   // 只看「作业未存模板」的课
let cleanupLastFiltered=[];  // 当前筛选出的课（一键存模板用）
let cachedCourseMembers=[];   // course_members 全部行（课程清理页加载）
let cleanupYearFilter='all';
let cleanupArchiveFilter='active'; // 课程清理页的状态筛选：active 进行中（含未开课）| ended 已结课 | all 全部（与课程安排页互不影响）
let cleanupGroupCache={};   // 「年份+期数」分组（整期复制用）

function renderCourseCleanupPage(mc){
  // 按「年份 + 期数」分组，年份取自 first_session_date
  // 领域感知筛选（与课程安排页一致）：先限定当前领域；专业筛选='all'时显示领域内全部课，
  // 选了具体专业才按 major 匹配；无专业的课（学部/语言）靠 domain 显示，不被专业滤掉
  let filtered=cachedCourses.filter(c=>{
    if(!scopeCourse(c)) return false;
    if(cleanupMajorFilter==='all') return true;
    const majorList=expandMajorFilter(cleanupMajorFilter);
    return (c.major||[]).some(m=>majorList.includes(m));
  });

  filtered=filtered.filter(c=>courseTypeMatch(c,cleanupTypeFilter));

  if(cleanupPeriodFilter!=='all') filtered=filtered.filter(c=>effectivePeriod(c)===cleanupPeriodFilter);
  if(cleanupCampusFilter!=='all') filtered=filtered.filter(c=>(campusNormalize(c.campus)||c.campus||'')===cleanupCampusFilter);
  if(cleanupYearFilter!=='all') filtered=filtered.filter(c=>c.first_session_date?.startsWith(cleanupYearFilter));
  if(cleanupHwFilter) filtered=filtered.filter(c=>{ const st=hwTplStatus(c); return st&&(st.noTpl||st.missing>0); });
  if(cleanupArchiveFilter==='active') filtered=filtered.filter(c=>!courseIsEnded(c));
  else if(cleanupArchiveFilter==='ended') filtered=filtered.filter(c=>courseIsEnded(c));
  cleanupLastFiltered=filtered;

  // 视角过滤后的全部课（筛选项来源，因地制宜——只列本视角实际有的期数/年份/校区）
  const viewCourses=cachedCourses.filter(c=>{
    if(!scopeCourse(c)) return false;
    return true;
  });
  const allYears=[...new Set(viewCourses.filter(c=>c.first_session_date).map(c=>c.first_session_date.slice(0,4)))].sort((a,b)=>b.localeCompare(a));
  const allCleanupPeriods=[...new Set(viewCourses.map(c=>effectivePeriod(c)).filter(p=>p&&p!=='未分期'))].sort();
  const allCleanupCampuses=[...new Set(viewCourses.map(c=>campusNormalize(c.campus)||c.campus).filter(Boolean))];

  const groups={};
  filtered.forEach(c=>{
    const year=c.first_session_date?c.first_session_date.slice(0,4):'未知年份';
    const period=effectivePeriod(c)||'未设期数';
    const key=/^\d{4}年/.test(period)?period:`${year}年 ${period}`;   // 学部美术的期数本身就是「2026年9月」
    if(!groups[key]) groups[key]={key,year,period,courses:[]};
    groups[key].courses.push(c);
  });
  const sortedKeys=Object.keys(groups).sort((a,b)=>b.localeCompare(a)); // 新的在前
  cleanupGroupCache=groups;

  // 标记疑似重复：不只看名字——名字+校区+时间段+首回日期 都相同才算真重复
  // （同名但校区/时间/日期不同的，是不同的课，不算重复）
  const dupKeys=new Set();
  Object.values(groups).forEach(g=>{
    const sig=c=>[c.name,c.campus||'',c.time_range||'',c.first_session_date||'',(c.teacher||'')].join('|');
    const sigCount={};
    g.courses.forEach(c=>{ const k=sig(c); sigCount[k]=(sigCount[k]||0)+1; });
    g.courses.forEach(c=>{ if(sigCount[sig(c)]>1) dupKeys.add(c.id); });
  });

  mc.innerHTML=`
  <div class="page-header">
    <div class="section-title">课程统合</div>
    <div style="display:flex;gap:8px;align-items:center">
      <button class="btn btn-outline btn-sm" onclick="cleanupSelectAllFiltered()">☑ 全选当前筛选</button>
      <button class="btn btn-outline btn-sm" onclick="cleanupClearSelection()">清空选择</button>
      ${(!ACCESS_KEY||ACCESS_KEY.is_admin)?`<button class="btn btn-outline btn-sm" onclick="openHolidayManager()" title="全局假期（与排课系统共用，这段时间所有课放假顺延）">⚙ 全局假期</button>`:''}
      <button class="btn btn-outline btn-sm" onclick="rpBatchOpen()" title="已开课的课：按当前星期 / 假期 / 照常上课设置，重排所选课今天以后的回次（先预览再确认）">↻ 重排今天以后的回次</button>
      <button class="btn btn-outline btn-sm" onclick="openCourseMembers()" title="设置所选课程的学生成员（至少选中一门课）">👥 学生成员</button>
      <button class="btn btn-primary btn-sm" onclick="cleanupExportInfo()">📄 导出所选信息</button>
      <button class="btn btn-outline btn-sm" onclick="cleanupMakeSeries()" title="点选 2 门以上同专业的课，整理成一个系列">⛓ 整理成系列</button>
      <button class="btn btn-sm" style="color:var(--danger);border:1px solid var(--danger);background:none" onclick="cleanupDeleteSelected()">删除已选 (<span id="cleanup_count">0</span>)</button>
    </div>
  </div>

  <div style="display:flex;gap:16px;align-items:flex-start;margin-bottom:14px;flex-wrap:wrap">
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">状态</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${[['active','进行中'],['ended','已结课'],['all','全部']].map(([k,l])=>`<div class="filter-chip${cleanupArchiveFilter===k?' active':''}" onclick="setCleanupArchive('${k}')" style="font-size:11px;padding:3px 10px">${l}</div>`).join('')}
      </div>
    </div>
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">作业</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        <div class="filter-chip${cleanupHwFilter?' active':''}" onclick="cleanupHwFilter=!cleanupHwFilter;renderCourseCleanupPage(document.getElementById('mainContent'))" style="font-size:11px;padding:3px 10px">⚠ 作业未存模板</div>
        <button class="btn btn-outline btn-sm" onclick="hwSaveAllCoursesToTemplates()" title="把当前列表里所有作业没存进模板的课，一次全部存入同名模板" style="font-size:11px;padding:3px 10px">📝 一键全部存入模板</button>
      </div>
    </div>
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">课程属性</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${['all','专业课','共通课','班课',...(cachedCourses.some(c=>(c.course_type||'').includes('VIP'))?['VIP']:[])].map((t,i)=>`<div class="filter-chip${cleanupTypeFilter===t?' active':''}" onclick="setCleanupType('${t}',this)" style="font-size:11px;padding:3px 10px">${i===0?'全部':(t==='VIP'?'VIP（旧）':t)}</div>`).join('')}
      </div>
    </div>
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">专业</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${chipFold(majorFilterKeys({includeAll:true}).map((m,i)=>({on:cleanupMajorFilter===m,html:`
          <div class="filter-chip${cleanupMajorFilter===m?' active':''}" onclick="setCleanupMajor('${m}',this)" style="font-size:11px;padding:3px 10px">
            ${i===0?'全部':majorLabel(m)}
          </div>`})))}
      </div>
    </div>
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">期数</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${chipFold([{on:cleanupPeriodFilter==='all',html:`<div class="filter-chip${cleanupPeriodFilter==='all'?' active':''}" onclick="setCleanupPeriod('all',this)" style="font-size:11px;padding:3px 10px">全部</div>`}].concat(allCleanupPeriods.map(p=>({on:cleanupPeriodFilter===p,html:`<div class="filter-chip${cleanupPeriodFilter===p?' active':''}" onclick="setCleanupPeriod('${p}',this)" style="font-size:11px;padding:3px 10px">${p}</div>`}))))}
      </div>
    </div>
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">年份</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${chipFold([{on:cleanupYearFilter==='all',html:`<div class="filter-chip${cleanupYearFilter==='all'?' active':''}" onclick="setCleanupYear('all',this)" style="font-size:11px;padding:3px 10px">全部</div>`}].concat(allYears.map(y=>({on:cleanupYearFilter===y,html:`<div class="filter-chip${cleanupYearFilter===y?' active':''}" onclick="setCleanupYear('${y}',this)" style="font-size:11px;padding:3px 10px">${y}年</div>`}))))}
      </div>
    </div>
    ${allCleanupCampuses.length>1?`<div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">校区</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        <div class="filter-chip${cleanupCampusFilter==='all'?' active':''}" onclick="setCleanupCampus('all',this)" style="font-size:11px;padding:3px 10px">全部</div>
        ${allCleanupCampuses.map(cp=>`<div class="filter-chip${cleanupCampusFilter===cp?' active':''}" onclick="setCleanupCampus('${cp}',this)" style="font-size:11px;padding:3px 10px">${campusLabel(cp)}</div>`).join('')}
      </div>
    </div>`:''}
  </div>

  <div style="font-size:11px;color:var(--text-3);margin-bottom:14px">按「年份+期数」折叠分组，标题行显示重复情况；展开后疑似重复的课程排在最前，无重复的收在一条里按需展开。点击课程行可选中批量删除；「存为模板」可把课程结构保存复用。</div>
  ${!filtered.length?`<div class="empty" style="padding:40px 0">没有符合筛选条件的课程</div>`:`
  <div id="cleanup_list">
    ${sortedKeys.map(key=>{
      const g=groups[key];
      const dups=g.courses.filter(c=>dupKeys.has(c.id));
      const rest=g.courses.filter(c=>!dupKeys.has(c.id));
      const open=cleanupOpenGroups.has(key);
      const showRest=cleanupShowNonDup.has(key);
      const rowHtml=c=>{
        const sessions=cachedSessions.filter(s=>s.course_id===c.id);
        const isDup=dupKeys.has(c.id);
        const sel=cleanupSelected.has(c.id);
        return `
        <div class="cleanup_row" data-id="${c.id}" data-dup="${isDup?'1':'0'}" onclick="cleanupRowClick(event,'${c.id}')" style="cursor:pointer;display:flex;align-items:center;gap:10px;padding:8px 12px;border:1px solid ${sel?'var(--accent)':isDup?'#e0c060':'var(--border-light)'};background:${sel?'var(--accent-light, #e8e0d0)':isDup?'#fffbe8':'var(--surface)'};border-radius:3px;margin-bottom:6px;transition:background-color .12s">
          <div style="flex:1">
            <div style="font-size:12px;font-weight:600">${c.name} ${isDup?'<span style="font-size:9px;background:#e0c060;color:#5a4a10;border-radius:2px;padding:1px 5px;margin-left:4px">疑似重复</span>':''}${cmRowTag(c)}${attModeTag(c)}${hwTplTag(c)}</div>
            <div style="font-size:11px;color:var(--text-3);margin-top:2px">
              ${(c.major||[]).map(m=>majorLabel(m)).join('/')} · ${c.teacher||''} · ${c.time_range||''} ·
              ${sessions.length} 条课次记录（设置回数：${c.total_sessions||'-'}）·
              首回 ${c.first_session_date||'-'}
            </div>
          </div>
          ${(()=>{const st=hwTplStatus(c);return st&&!st.noTpl&&st.missing>0?`<button class="btn btn-outline btn-sm" onclick="event.stopPropagation();hwSaveAllToTemplate('${c.id}')">📝 作业全部存入模板</button>`:''})()}
          ${cachedSessions.some(s=>s.course_id===c.id&&hwHasQ(s.homework_questions))?`<button class="btn btn-outline btn-sm" onclick="event.stopPropagation();openHwInherit('${c.id}')" title="把这门课的作业按单回标题复制到另一期的课">📤 作业继承到…</button>`:''}
          <button class="btn btn-outline btn-sm" onclick="event.stopPropagation();openSaveAsTemplate('${c.id}')">💾 存为模板</button>
          <button class="btn btn-outline btn-sm" onclick="event.stopPropagation();openAddCourseModal('${c.id}')">编辑</button>
          <button class="btn btn-sm" style="color:var(--danger);border:1px solid var(--danger);background:none" onclick="event.stopPropagation();cleanupDeleteSingle('${c.id}')">删除</button>
        </div>`;
      };
      return `
      <div style="margin-bottom:10px;border:1px solid var(--border);border-radius:4px;overflow:hidden">
        <div onclick="cleanupToggleGroup('${key}')" style="display:flex;align-items:center;gap:10px;padding:9px 14px;cursor:pointer;user-select:none;${open?'background:var(--bg)':''}">
          <span style="font-size:12px;font-weight:600;color:var(--text-2)">${key}</span>
          ${cleanupArchiveFilter==='ended'?'<span style="font-size:10px;color:var(--text-3)">已结课</span>':''}
          <span style="font-size:10px;color:var(--text-3)">共 ${g.courses.length} 门</span>
          ${dups.length?`<span style="font-size:10px;background:#e0c060;color:#5a4a10;border-radius:2px;padding:1px 7px">⚠ 疑似重复 ${dups.length} 门</span>`:'<span style="font-size:10px;color:var(--ok)">✓ 无重复</span>'}
          <button class="btn btn-outline btn-sm" onclick="event.stopPropagation();openPeriodCopy('${key}')" style="font-size:11px;padding:2px 10px;margin-left:auto" title="把这一期的课一次复制到新一年">整期复制到…</button>
          <span style="font-size:10px;color:var(--text-3)">${open?'▾ 收起':'▸ 展开'}</span>
        </div>
        ${open?`<div style="padding:10px 14px;border-top:1px solid var(--border-light)">
          ${dups.length?dups.map(rowHtml).join(''):''}
          ${rest.length?(showRest
            ?`<div onclick="cleanupToggleNonDup('${key}')" style="font-size:10px;color:var(--text-3);cursor:pointer;user-select:none;padding:4px 0;margin-bottom:4px">▾ 收起无重复课程</div>`+rest.map(rowHtml).join('')
            :`<div onclick="cleanupToggleNonDup('${key}')" style="font-size:11px;color:var(--text-2);cursor:pointer;user-select:none;background:var(--bg);border:1px dashed var(--border);border-radius:3px;padding:7px 12px">▸ 其余 ${rest.length} 门无重复课程 — 点击展开</div>`)
          :''}
        </div>`:''}
      </div>`;
    }).join('')}
  </div>`}
  <div style="margin-top:24px;padding-top:16px;border-top:1px solid var(--border)">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
      <div class="section-title" style="font-size:14px">课程模板</div>
    </div>
    <div id="template_list"></div>
  </div>

  <!-- 批量改期浮动条：选中课时才显示 -->
  <div id="cleanup_period_bar" style="display:none;position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:500;background:var(--surface);border:1px solid var(--border);border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.12);padding:10px 16px;align-items:center;gap:8px">
    <span style="font-size:12px;color:var(--text-2)">已选 <b id="cleanup_bar_count">0</b> 门</span>
    <span style="font-size:12px;color:var(--text-2)">出席属性</span>
    <select id="cp_att_mode" style="padding:5px 8px;border:1px solid var(--border);border-radius:4px;font-size:12px"><option value="">请选择</option>${Object.keys(ATT_MODES).map(k=>`<option value="${k}">${ATT_MODES[k]}</option>`).join('')}</select>
    <button class="btn btn-primary btn-sm" onclick="cleanupApplyAttMode()">应用</button>
    <button class="btn btn-outline btn-sm" onclick="cleanupClearSelection()">取消</button>
  </div>`;

  renderTemplateList();
}

function cleanupToggleGroup(key){
  if(cleanupOpenGroups.has(key)) cleanupOpenGroups.delete(key); else cleanupOpenGroups.add(key);
  renderCourseCleanupPage(document.getElementById('mainContent'));
}
function cleanupToggleNonDup(key){
  if(cleanupShowNonDup.has(key)) cleanupShowNonDup.delete(key); else cleanupShowNonDup.add(key);
  renderCourseCleanupPage(document.getElementById('mainContent'));
}
function setCleanupType(t,el){cleanupTypeFilter=t;document.querySelectorAll('#mainContent .filter-chip').forEach(c=>c.classList.remove('active'));renderCourseCleanupPage(document.getElementById('mainContent'))}
function setCleanupCampus(cp,el){cleanupCampusFilter=cp;renderCourseCleanupPage(document.getElementById('mainContent'))}
function setCleanupMajor(m,el){cleanupMajorFilter=m;renderCourseCleanupPage(document.getElementById('mainContent'))}
function setCleanupPeriod(p,el){cleanupPeriodFilter=p;renderCourseCleanupPage(document.getElementById('mainContent'))}
function setCleanupArchive(k){cleanupArchiveFilter=k;renderCourseCleanupPage(document.getElementById('mainContent'))}
function setCleanupYear(y,el){cleanupYearFilter=y;renderCourseCleanupPage(document.getElementById('mainContent'))}

function cleanupRowClick(e,id){
  const row=e.currentTarget;
  if(cleanupSelected.has(id)){
    cleanupSelected.delete(id);
    row.style.backgroundColor='';
    row.style.borderColor=row.dataset.dup==='1'?'#e0c060':'var(--border-light)';
  } else {
    cleanupSelected.add(id);
    row.style.backgroundColor='var(--accent-light, #e8e0d0)';
    row.style.borderColor='var(--accent)';
  }
  const c2=document.getElementById('cleanup_count2');
  document.getElementById('cleanup_count').textContent=cleanupSelected.size;
  if(c2) c2.textContent=cleanupSelected.size;
  updateCleanupPeriodBar();
}
// 批量改期浮动条：有选中才显示
function updateCleanupPeriodBar(){
  const bar=document.getElementById('cleanup_period_bar');
  const cnt=document.getElementById('cleanup_bar_count');
  if(!bar) return;
  if(cleanupSelected.size>0){ bar.style.display='flex'; if(cnt) cnt.textContent=cleanupSelected.size; }
  else { bar.style.display='none'; }
}
function cleanupClearSelection(){
  cleanupSelected.clear();
  document.querySelectorAll('.cleanup_row').forEach(row=>{
    row.style.backgroundColor='';
    row.style.borderColor=row.dataset.dup==='1'?'#e0c060':'var(--border-light)';
  });
  document.getElementById('cleanup_count').textContent=0;
  updateCleanupPeriodBar();
}
// 删除课程时一并清理它的教室占用（sched_bookings 没有外键，不会随课程自动删）
async function delBkRows(ids){
  if(!ids.length) return [];
  let out=[];
  for(let i=0;i<ids.length;i+=40) out=out.concat(await sbAll(`/rest/v1/sched_bookings?kind=eq.course&course_id=in.(${ids.slice(i,i+40).map(x=>`"${x}"`).join(',')})&select=id,course_id,recurrence,booking_date,room_id`));
  return out;
}
function delBkText(rows){
  if(!rows.length) return '';
  const w=rows.filter(b=>b.recurrence==='weekly').length, o=rows.length-w;
  return `\n\n还有 ${rows.length} 条教室占用（每周 ${w} 条、单日 ${o} 条），删除课程时会一起清掉，教室会空出来。`;
}
async function delBkClean(rows){
  for(const b of rows){ try{ await sb(`/rest/v1/sched_bookings?id=eq.${b.id}`,'DELETE'); }catch(e){ console.warn('清理教室占用失败',b.id,e); } }
}
async function cleanupDeleteSingle(courseId){
  let bkRows=[]; try{ bkRows=await delBkRows([courseId]); }catch(e){ console.warn('读取教室占用失败',e); }
  if(!confirm('确定删除这门课程及其所有课次记录？此操作不可恢复。'+delBkText(bkRows)))return;
  try{
    await sb(`/rest/v1/session_records?session_id=in.(${cachedSessions.filter(s=>s.course_id===courseId).map(s=>`"${s.id}"`).join(',')||'""'})`,'DELETE').catch(()=>{});
    await sb(`/rest/v1/course_sessions?course_id=eq.${courseId}`,'DELETE');
    await sb(`/rest/v1/courses?id=eq.${courseId}`,'DELETE');
    await delBkClean(bkRows);   // 课程删成功以后才清占用（被排班外键拦住时不会误清）
    cachedCourses=cachedCourses.filter(c=>c.id!==courseId);
    cachedSessions=cachedSessions.filter(s=>s.course_id!==courseId);
    cleanupSelected.delete(courseId);
    renderCourseCleanupPage(document.getElementById('mainContent'));
  }catch(e){alert('删除失败：'+e.message)}
}
async function cleanupDeleteSelected(){
  const vis=new Set(cleanupLastFiltered.map(c=>c.id));
  const ids=[...cleanupSelected].filter(id=>vis.has(id));   // 只处理当前显示出来的课
  if(!ids.length){alert('请先勾选要删除的课程');return}
  let bkRows=[]; try{ bkRows=await delBkRows(ids); }catch(e){ console.warn('读取教室占用失败',e); }
  if(!confirm(`确定删除已选中的 ${ids.length} 门课程及其所有课次记录？此操作不可恢复。`+delBkText(bkRows)))return;
  try{
    for(const courseId of ids){
      const sessionIds=cachedSessions.filter(s=>s.course_id===courseId).map(s=>s.id);
      if(sessionIds.length) await sb(`/rest/v1/session_records?session_id=in.(${sessionIds.map(i=>`"${i}"`).join(',')})`,'DELETE').catch(()=>{});
      await sb(`/rest/v1/course_sessions?course_id=eq.${courseId}`,'DELETE');
      await sb(`/rest/v1/courses?id=eq.${courseId}`,'DELETE');
      await delBkClean(bkRows.filter(b=>String(b.course_id)===String(courseId)));
    }
    const idSet=new Set(ids);
    cachedCourses=cachedCourses.filter(c=>!idSet.has(c.id));
    cachedSessions=cachedSessions.filter(s=>!idSet.has(s.course_id));
    ids.forEach(id=>cleanupSelected.delete(id));
    renderCourseCleanupPage(document.getElementById('mainContent'));
  }catch(e){alert('删除失败：'+e.message)}
}

// ── 课程模板 ──
function openSaveAsTemplate(courseId){
  const c=cachedCourses.find(x=>x.id===courseId);
  if(!c){alert('找不到课程');return}
  const name=prompt('模板名称：',c.name);
  if(!name)return;
  saveAsTemplate(courseId,name);
}
async function saveAsTemplate(courseId,templateName,silent){
  const c=cachedCourses.find(x=>x.id===courseId);
  if(!c)return null;
  const sessions=cachedSessions.filter(s=>s.course_id===courseId).sort((a,b)=>a.session_date.localeCompare(b.session_date));
  const detailRows=sessions.map((s,i)=>({
    num:s.session_number, title:s.session_title||'', teacher:s.session_teacher||c.teacher||'',
    homework_questions:s.homework_questions||null,   // 单回作业随模板保存
    homework_note:s.homework_note||null,
  }));
  const hwCount=detailRows.filter(r=>r.homework_questions).length;
  const tpl={
    id:`tpl-${Date.now()}-${Math.random().toString(36).slice(2,5)}`,
    name:templateName,
    major:c.major,
    course_type:c.course_type,
    weekdays:c.weekdays,
    time_range:c.time_range,
    total_sessions:c.total_sessions,
    actual_hours:c.actual_hours,
    delivery:c.delivery,
    campus:c.campus,
    teacher:c.teacher,
    homework_enabled:c.homework_enabled,
    detail_rows:detailRows
  };
  try{
    await sb('/rest/v1/course_templates','POST',tpl);
    if(Array.isArray(cachedTemplates)) cachedTemplates.unshift(tpl);
    if(silent) return tpl;   // 批量补存时不弹窗、不重绘
    alert(`已保存为模板「${templateName}」${hwCount?`\n其中 ${hwCount} 回的作业已一并保存，套用时自动带出`:''}`);
    if(curPage==='coursecleanup') renderCourseCleanupPage(document.getElementById('mainContent'));
    else renderTemplateList();
  }catch(e){ if(silent) throw e; alert('保存模板失败：'+e.message); }
}
let cachedTemplates=null;
let tplOpenMajors=new Set();
let tplEditingId=null;

async function renderTemplateList(){
  const wrap=document.getElementById('template_list');
  if(!wrap)return;
  wrap.innerHTML='<div style="font-size:11px;color:var(--text-3)">加载中…</div>';
  try{
    cachedTemplates=await sb('/rest/v1/course_templates?select=*&order=created_at.desc');
    tplRenderGroups();
  }catch(e){
    wrap.innerHTML=`<div style="font-size:12px;color:var(--danger)">加载失败：${e.message}</div>`;
  }
}

function tplRenderGroups(){
  const wrap=document.getElementById('template_list');
  if(!wrap||!cachedTemplates)return;
  if(!cachedTemplates.length){
    wrap.innerHTML='<div style="font-size:12px;color:var(--text-3);padding:8px 0">暂无保存的模板</div>';
    return;
  }
  // 视角过滤（跟随链接）：非总览只看当前领域/专业的模板（模板任一专业匹配即显示；无专业模板总览才显示）
  let tpls=cachedTemplates;
  if(!scopeAll()){
    tpls=tpls.filter(t=>(t.major||[]).some(m=>scopeMajor(m)));
  }
  if(!tpls.length){
    wrap.innerHTML='<div style="font-size:12px;color:var(--text-3);padding:8px 0">暂无匹配当前领域的模板</div>';
    return;
  }
  // 按专业分组（多专业模板按专业组合归为一组）
  const groups={};
  tpls.forEach(t=>{
    const key=(t.major||[]).length?(t.major||[]).map(m=>majorLabel(m)).join('/'):'未设专业';
    if(!groups[key]) groups[key]=[];
    groups[key].push(t);
  });
  wrap.innerHTML=Object.entries(groups).map(([key,list])=>{
    const open=tplOpenMajors.has(key);
    return `<div style="margin-bottom:8px;border:1px solid var(--border);border-radius:4px;overflow:hidden">
      <div onclick="tplToggleMajor('${key.replace(/'/g,"\\'")}')" style="display:flex;align-items:center;gap:10px;padding:8px 14px;cursor:pointer;user-select:none;${open?'background:var(--bg)':''}">
        <span style="font-size:12px;font-weight:600;color:var(--text-2)">${key}</span>
        <span style="font-size:10px;color:var(--text-3)">${list.length} 个模板</span>
        <span style="font-size:10px;color:var(--text-3);margin-left:auto">${open?'▾ 收起':'▸ 展开'}</span>
      </div>
      ${open?`<div style="padding:8px 14px;border-top:1px solid var(--border-light)">
        ${list.map(t=>tplEditingId===t.id?tplEditFormHtml(t):`
        <div style="display:flex;align-items:center;gap:10px;padding:8px 12px;border:1px solid var(--border-light);border-radius:3px;margin-bottom:6px;flex-wrap:wrap">
          <div style="flex:1;min-width:200px">
            <div style="font-size:12px;font-weight:600">${t.name}${t.series_mode?` <span style="font-size:10px;font-weight:400;background:var(--bg);border:1px solid var(--border);border-radius:2px;padding:0 6px;margin-left:4px">⛓ 系列 · ${t.series_mode==='split'?'同日分段':t.series_mode==='mixed'?'接续＋同日分段':'接续'} · ${(t.series_members||[]).length} 门</span>`:''}</div>
            <div style="font-size:11px;color:var(--text-3);margin-top:2px">
              ${t.series_mode?(t.series_members||[]).map(m=>escTM(m.name)).join(' → ')+' · ':''}${t.teacher||''} · ${t.weekdays||''} ${t.time_range||''} · 共${t.total_sessions||'-'}回 · ${t.delivery||''} ${t.campus||''} · ${t.detail_rows?.length||0}条单回明细${(t.detail_rows||[]).filter(r=>r.homework_questions).length?` · <span style="color:var(--accent)">📝 ${(t.detail_rows||[]).filter(r=>r.homework_questions).length}回带作业</span>`:''}
            </div>
          </div>
          <button class="btn btn-primary btn-sm" onclick="openApplyTemplate('${t.id}')">套用</button>
          ${t.series_mode?'':`<button class="btn btn-outline btn-sm" onclick="tplEditingId='${t.id}';tplRenderGroups()">✏ 编辑</button>`}
          <button class="btn btn-sm" style="color:var(--danger);border:1px solid var(--danger);background:none" onclick="deleteTemplate('${t.id}')">删除</button>
        </div>`).join('')}
      </div>`:''}
    </div>`;
  }).join('');
}

function tplToggleMajor(key){
  if(tplOpenMajors.has(key)) tplOpenMajors.delete(key); else tplOpenMajors.add(key);
  tplRenderGroups();
}

// 模板编辑表单（基础字段 + 单回明细「回数|标题|讲师」逐行编辑）
function tplEditFormHtml(t){
  const inp='width:100%;font-size:11px;padding:5px 7px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit';
  const fld=(id,label,val,ph)=>`<div><label style="font-size:9px;color:var(--text-3);display:block;margin-bottom:2px">${label}</label><input id="${id}" value="${String(val==null?'':val).replace(/"/g,'&quot;')}" placeholder="${ph||''}" style="${inp}"></div>`;
  const detailText=(t.detail_rows||[]).map(r=>`${r.num||''}|${r.title||''}|${r.teacher||''}${r.homework_questions?'|📝':''}`).join('\n');
  return `<div style="border:1px solid var(--accent);border-radius:3px;padding:12px;margin-bottom:6px;background:var(--bg)">
    <div style="font-size:11px;font-weight:600;margin-bottom:8px">✏ 编辑模板</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin-bottom:8px">
      ${fld('te_name','模板/课程名称 *',t.name)}
      ${fld('te_teacher','主讲老师',t.teacher)}
      ${fld('te_weekdays','星期（如 周六）',t.weekdays)}
      ${fld('te_time','上课时间',t.time_range,'10:00-15:00')}
      ${fld('te_total','总回数',t.total_sessions)}
      ${fld('te_hours','课时（小时）',t.actual_hours)}
      <div><label style="font-size:9px;color:var(--text-3);display:block;margin-bottom:2px">上课形式</label>
        <select id="te_delivery" style="${inp}"><option value="">请选择</option>${['线下','线上','线下＋线上'].map(d=>`<option ${t.delivery===d?'selected':''}>${d}</option>`).join('')}</select></div>
      ${fld('te_campus','校区/教室',t.campus)}
      ${fld('te_type','课程属性',t.course_type,'专业课 / 共通课 / 班课')}
    </div>
    <label style="font-size:9px;color:var(--text-3);display:block;margin-bottom:2px">单回明细（每行一条：回数|标题|讲师；行尾 📝 表示该回已绑定作业，编辑时保留即可）</label>
    <textarea id="te_details" rows="${Math.min(10,Math.max(3,(t.detail_rows||[]).length))}" style="width:100%;font-size:11px;line-height:1.7;padding:6px 8px;border:1px solid var(--border);border-radius:2px;background:var(--surface);font-family:'DM Mono',monospace;resize:vertical">${detailText}</textarea>
    <div style="display:flex;gap:6px;margin-top:8px">
      <button class="btn btn-primary btn-sm" onclick="tplSaveEdit('${t.id}')">保存修改</button>
      <button class="btn btn-outline btn-sm" onclick="tplEditingId=null;tplRenderGroups()">取消</button>
    </div>
  </div>`;
}

async function tplSaveEdit(id){
  const g=x=>(document.getElementById(x)||{}).value||'';
  const name=g('te_name').trim();
  if(!name){alert('请填写模板名称');return}
  const oldRows=((cachedTemplates||[]).find(x=>x.id===id)||{}).detail_rows||[];
  const detail_rows=g('te_details').split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{
    const [num,title,teacher]=l.split('|').map(x=>(x||'').trim());
    const n = num==='休讲'?'休讲':(parseInt(num)||num);
    const prev = oldRows.find(r=>String(r.num)===String(n)) || {};
    return { num:n, title:title||'', teacher:teacher||'',
      homework_questions: prev.homework_questions||null,   // 编辑明细不丢作业绑定
      homework_note: prev.homework_note||null };
  });
  const patch={
    name, teacher:g('te_teacher').trim(), weekdays:g('te_weekdays').trim(), time_range:normalizeTimeRanges(g('te_time')),
    total_sessions:parseInt(g('te_total'))||null, actual_hours:parseFloat(g('te_hours'))||null,
    delivery:g('te_delivery'), campus:g('te_campus').trim(), course_type:g('te_type').trim(),
    detail_rows,
  };
  try{
    await sb(`/rest/v1/course_templates?id=eq.${id}`,'PATCH',patch);
    const idx=cachedTemplates.findIndex(t=>t.id===id);
    if(idx>=0) Object.assign(cachedTemplates[idx],patch);
    tplEditingId=null;
    tplRenderGroups();
  }catch(e){alert('保存失败：'+e.message)}
}

async function deleteTemplate(templateId){
  if(!confirm('确定删除这个模板？'))return;
  try{
    await sb(`/rest/v1/course_templates?id=eq.${templateId}`,'DELETE');
    if(cachedTemplates) cachedTemplates=cachedTemplates.filter(t=>t.id!==templateId);
    tplRenderGroups();
  }catch(e){alert('删除失败：'+e.message)}
}
async function openApplyTemplate(templateId){
  const firstDate=prompt('请输入新一期的第一回日期（格式 YYYY-MM-DD）：');
  if(!firstDate)return;
  try{
    const templates=await sb(`/rest/v1/course_templates?id=eq.${templateId}&select=*`);
    const t=templates[0];
    if(!t){alert('模板不存在');return}
    if(!/^\d{4}-\d{2}-\d{2}$/.test(firstDate.trim())){alert('日期格式不对，请按 YYYY-MM-DD 填写');return}
    if(t.series_mode&&Array.isArray(t.series_members)&&t.series_members.length) return serApplyTemplate(t,firstDate.trim());   // 系列模板：建系列和全部成员
    if(!HOLIDAYS.length) await loadHolidaysFromDB();
    const frame={first_session_date:firstDate.trim(),weekdays:t.weekdays||'',skip_dates:'',holiday_except:''};
    // 碰到全局假期：先弹出列表，可以点「照常上课」，确认后再建
    const except=await courseHolidayPrompt(frame,t.total_sessions||0,`套用模板「${t.name}」：这期间有假期`);
    if(except===null) return;
    frame.holiday_except=except;
    const dates=courseScan(frame,{total:t.total_sessions||0}).dates;
    if(!dates.length){alert('无法根据模板生成日期，请检查模板的星期设置');return}
    if(dates.length<(t.total_sessions||0)){alert(`按模板的星期只排出 ${dates.length} 回（需要 ${t.total_sessions} 回），请检查模板的星期设置`);return}

    const courseId=`c-${Date.now()}-${Math.random().toString(36).slice(2,5)}`;
    const autoName=autoPeriodOf(firstDate.trim(),dates[dates.length-1]);
    const newCourse=withCourseDomain({
      id:courseId,name:t.name,major:t.major,course_type:t.course_type,
      weekdays:t.weekdays,time_range:t.time_range,total_sessions:t.total_sessions,
      actual_hours:t.actual_hours,delivery:t.delivery,campus:t.campus,teacher:t.teacher,
      homework_enabled:t.homework_enabled,first_session_date:firstDate.trim(),
      start_date:dates[0],end_date:dates[dates.length-1],holiday_except:except||null,
      period:/^\d{4}年\d{1,2}月$/.test(autoName)?stripPeriodYear(autoName):periodFromDate(firstDate.trim()),period_override:autoName,period_auto:true,
      has_details:(t.detail_rows||[]).some(r=>r.title||r.teacher)
    },t.major);
    await sb('/rest/v1/courses','POST',newCourse);
    cachedCourses.push(newCourse);

    const sessions=dates.map((date,i)=>{
      const detail=(t.detail_rows||[]).find(r=>r.num===i+1)||{};
      const tv=detail.teacher||acSingleTeacher(t.teacher);
      return {
        id:`s-${Date.now()}-${i}-${Math.random().toString(36).slice(2,4)}`,
        course_id:courseId,course_name:t.name,major:t.major,
        session_date:date,session_number:i+1,
        time_range:t.time_range,actual_hours:t.actual_hours,
        delivery:t.delivery,campus:t.campus,
        teacher:tv,
        session_title:detail.title||'',
        session_teacher:tv,
        homework_questions:detail.homework_questions||null,
        homework_note:detail.homework_note||null,
        homework_enabled:!!detail.homework_questions||t.homework_enabled||false
      };
    });
    for(let i=0;i<sessions.length;i+=20){
      await sb('/rest/v1/course_sessions','POST',sessions.slice(i,i+20));
    }
    const hwN=(t.detail_rows||[]).filter(r=>r.homework_questions).length;
    renderCourseCleanupPage(document.getElementById('mainContent'));
    courseConfirmOpen({ title:`已根据模板「${t.name}」建立新一期课程，请核对`, onEdit:openAddCourseModal, items:[{
      course:newCourse, dates, notes:[hwN?`其中 ${hwN} 回已自动带出作业`:'','课程还没有发布，请到「课程安排」中查看并发布'].filter(Boolean) }] });
  }catch(e){alert('套用模板失败：'+e.message)}
}

function renderCoursesPage(mc){
  loadSchedEdits();
  loadCourseRooms();
  setTimeout(loadRoomCoordBox,0);
  setTimeout(renderOnlineLinkBox,0);
  setTimeout(loadCourseReviewBox,0);
  // 专业钥匙锁定：强制默认选中锁定的专业（用户不能改）
  if(CURRENT_MAJOR) coursesMajorFilter=CURRENT_MAJOR;
  // 领域/专业范围视角：范围内可选专业 ≥2 个时和总览一致，默认不选专业（请先选择专业）；只有 0/1 个专业时选这一级没有意义，默认「全部」
  else if(!scopeAll() && coursesMajorFilter==='none' && majorFilterKeys({includeAll:false}).length<2) coursesMajorFilter='all';
  // 从排课「去调整」/ 通知里点进来（?page=courses&course=ID）：只临时放开挡住这门课的筛选（用户自己的筛选另存，手动点筛选 / 换页就还原）
  acFocusApplyView();

  // 学部美术视角下「期数」按月份：当前期 = 本月
  const artView=viewIsArt();
  const curPeriod=artView?monthPeriodOf(localDateStr()):currentPeriodKey();
  // 领域感知筛选：
  //  - coursesMajorFilter==='none'：未选专业，不显示任何课（初始态，避免满屏）
  //  - 非总览视角：先限定在当前领域 CURRENT_DOMAIN 的课
  //  - 有专业的课按专业 majorList 筛；无专业的课（学部/语言）靠 domain 圈定，不被专业滤掉
  let majorList=coursesMajorFilter==='none'?[]:expandMajorFilter(coursesMajorFilter);
  let filtered=coursesMajorFilter==='none'?[]:cachedCourses.filter(c=>{
    if(!scopeCourse(c)) return false;
    if(coursesMajorFilter==='all'){
      // 「全部」：本视角内所有课都要（含无专业的学部/语言课）
      return true;
    }
    if(c.major&&c.major.length) return c.major.some(m=>majorList.includes(m));
    return false; // 选了具体专业时，无专业的课不匹配
  });
  // 期数标签只从符合当前「状态」筛选的课里取（进行中=还有没上完的课的期）
  const statusOk=c=>coursesArchiveFilter==='all'||(coursesArchiveFilter==='ended'?courseIsEnded(c):!courseIsEnded(c));
  const allPeriods=[...new Map(cachedCourses
    .filter(c=>c.first_session_date&&statusOk(c))
    .map(c=>{const year=c.first_session_date.slice(0,4);const per=effectivePeriod(c);const key=periodKeyOf(c);return [key,{key,period:per,year}]})
  ).values()].sort((a,b)=>a.key.localeCompare(b.key,'zh',{numeric:true}));
  // 选中的期因切换状态不在列表里了：回到当前期（当前期也没有这种状态的课就回到全部）
  if(coursesPeriodFilter!=='current'&&coursesPeriodFilter!=='all'&&!allPeriods.some(p=>p.key===coursesPeriodFilter)){
    coursesPeriodFilter=cachedCourses.some(c=>statusOk(c)&&courseInCurrentPeriod(c))?'current':'all';
  }
  if(coursesPeriodFilter==='current') filtered=filtered.filter(c=>courseInCurrentPeriod(c));
  else if(coursesPeriodFilter!=='all'){
    filtered=filtered.filter(c=>periodKeyOf(c)===coursesPeriodFilter||effectivePeriod(c)===coursesPeriodFilter);
  }
  // 课程属性筛选
  filtered=filtered.filter(c=>courseTypeMatch(c,coursesTypeFilter));
  if(coursesCampusFilter!=='all') filtered=filtered.filter(c=>(campusNormalize(c.campus)||c.campus||'')===coursesCampusFilter);
  // 状态筛选：默认「进行中」隐藏已结课的课程
  if(coursesArchiveFilter==='active') filtered=filtered.filter(c=>!courseIsEnded(c));
  else if(coursesArchiveFilter==='ended') filtered=filtered.filter(c=>courseIsEnded(c));

  Promise.resolve().then(refreshCourseReqBox);   // 排教室推送过来待确认的课（容器随下面的模板生成）
  mc.innerHTML=`
  <div class="page-header">
    <div class="section-title">课程安排</div>
    <div style="display:flex;gap:8px;align-items:center">
      <button class="btn btn-ok btn-sm" onclick="openPublishModal()" style="background:var(--ok);color:#fff;border:none">📢 发布管理</button>
      <button class="btn btn-outline btn-sm" onclick="openWeeklyNotice()">📣 每周通知</button>
      <button class="btn btn-outline btn-sm" onclick="openMonthCalExport()">🗓 导出月课表</button>
      <button class="btn btn-outline btn-sm" onclick="openScheduleShare()">🗓 学生课表</button>
      <button class="btn btn-primary btn-sm" onclick="openAddCourseModal()">＋ 手动添加</button>
      <button class="btn btn-outline btn-sm" onclick="serOpen()">＋ 新建系列课</button>
      <button class="btn btn-outline btn-sm" onclick="exportCoursesExcel()">↓ 导出 Excel</button>
      <button class="btn btn-outline btn-sm" onclick="downloadCourseImportTemplate()">↓ 下载导入模板</button>
      <button class="btn btn-outline btn-sm" onclick="document.getElementById('courseImportFileInput').click()">↑ 导入 Excel</button>
      <input type="file" id="courseImportFileInput" accept=".xlsx,.xls" style="display:none" onchange="handleCourseImportFile(this)">
    </div>
  </div>

  <div id="courseReqBox"></div>
  <div id="courseFocusBox">${acFocusNoteHtml()}</div>
  <div id="courseReviewBox"></div>
  <div id="roomCoordBox"></div>
  <div id="onlineLinkBox"></div>
  <div style="display:flex;gap:16px;align-items:flex-start;margin-bottom:14px;flex-wrap:wrap">
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">课程属性</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${['all','专业课','共通课','班课',...(cachedCourses.some(c=>(c.course_type||'').includes('VIP'))?['VIP']:[])].map((t,i)=>`<div class="filter-chip${coursesTypeFilter===t?' active':''}" onclick="setCoursesType('${t}',this)" style="font-size:11px;padding:3px 10px">${i===0?'全部':(t==='VIP'?'VIP（旧）':t)}</div>`).join('')}
      </div>
    </div>
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">专业</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${chipFold(majorFilterKeys({includeAll:true}).map((m,i)=>({on:coursesMajorFilter===m,html:`
          <div class="filter-chip${coursesMajorFilter===m?' active':''}" onclick="setCoursesMajor('${m}',this)" style="font-size:11px;padding:3px 10px">
            ${i===0?'全部':majorLabel(m)}
          </div>`})))}
      </div>
    </div>
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">${artView?'月份':'期数'}</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${chipFold([{on:coursesPeriodFilter==='current',html:`<div class="filter-chip${coursesPeriodFilter==='current'?' active':''}" onclick="setCoursesPeriod('current',this)" style="font-size:11px;padding:3px 10px">${artView?'本月':'当前期'}（${curPeriod}）</div>`}].concat(allPeriods.map(p=>({on:coursesPeriodFilter===p.key,html:`<div class="filter-chip${coursesPeriodFilter===p.key?' active':''}" onclick="setCoursesPeriod('${p.key}',this)" style="font-size:11px;padding:3px 10px">${p.key}</div>`})),[{on:coursesPeriodFilter==='all',html:`<div class="filter-chip${coursesPeriodFilter==='all'?' active':''}" onclick="setCoursesPeriod('all',this)" style="font-size:11px;padding:3px 10px">全部</div>`}]))}
      </div>
    </div>
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">状态</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${[['active','进行中'],['ended','已结课'],['all','全部']].map(([v,l])=>`<div class="filter-chip${coursesArchiveFilter===v?' active':''}" onclick="setCoursesArchive('${v}',this)" style="font-size:11px;padding:3px 10px">${l}</div>`).join('')}
      </div>
    </div>
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">校区</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        <div class="filter-chip${coursesCampusFilter==='all'?' active':''}" onclick="setCoursesCampus('all',this)" style="font-size:11px;padding:3px 10px">全部</div>
        <div class="filter-chip${coursesCampusFilter==='高马'?' active':''}" onclick="setCoursesCampus('高马',this)" style="font-size:11px;padding:3px 10px">高马校区</div>
        <div class="filter-chip${coursesCampusFilter==='市谷'?' active':''}" onclick="setCoursesCampus('市谷',this)" style="font-size:11px;padding:3px 10px">市谷校区</div>
        <div class="filter-chip${coursesCampusFilter==='线上'?' active':''}" onclick="setCoursesCampus('线上',this)" style="font-size:11px;padding:3px 10px">线上</div>
      </div>
    </div>
  </div>

  ${coursesMajorFilter==='none'
    ?`<div class="empty" style="padding:60px 0">请先在上方选择专业<br><span style="font-size:11px;color:var(--text-3);margin-top:6px;display:block">点「全部」查看本视角所有课程，或点某个专业查看该专业课程</span></div>`
    :!filtered.length
    ?`<div class="empty" style="padding:60px 0">暂无课程数据<br><span style="font-size:11px;color:var(--text-3);margin-top:6px;display:block">请切换期数/专业筛选，或点击右上角导入课程安排</span></div>`
    :renderCoursesSummary(filtered)
  }`;
  if(acFocusCid) setTimeout(acFocusRun,0);
}

function renderCoursesSummary(courses){
  // 共通課など複数専業に属するコースが重複表示されないようにIDでユニーク化
  const seen=new Set();
  const uniqueCourses=courses.filter(c=>{if(seen.has(c.id))return false;seen.add(c.id);return true});

  // 按课程组key聚合（去掉末尾数字）
  const groups={};
  const groupOrder=[];
  uniqueCourses.forEach(c=>{
    // 分组 key = 课程名（去末尾数字，合并分班1/2）+ 期数 + 年份
    // 这样同名不同期的课分成独立组，不再混在一起；同期同名（含分班）才合并
    const nameKey=courseGroupKey(c.name);
    const yr=c.first_session_date?c.first_session_date.slice(0,4):'';
    const key=`${nameKey}|${effectivePeriod(c)}|${yr}|${c.campus||''}`;
    if(!groups[key]){groups[key]={course:c,sessions:[],ids:[]};groupOrder.push(key)}
    groups[key].ids.push(c.id);
    const sess=cachedSessions.filter(s=>s.course_id===c.id).sort((a,b)=>a.session_date.localeCompare(b.session_date));
    groups[key].sessions.push(...sess);
  });
  groupOrder.sort((a,b)=>{
    const sa=groups[a].sessions[0]?.session_date||groups[a].course.start_date||'';
    const sb=groups[b].sessions[0]?.session_date||groups[b].course.start_date||'';
    return sa.localeCompare(sb);
  });
  groupOrder.forEach(k=>{
    const seen2=new Set();
    groups[k].sessions=groups[k].sessions.filter(s=>{if(seen2.has(s.id))return false;seen2.add(s.id);return true});
  });

  // 分页：先显示前 30 组，底部「显示更多」；筛选变化时回到 30；定位跳转时不截断（保证能定位到那门课）
  const showSig=[coursesMajorFilter,coursesPeriodFilter,coursesArchiveFilter,coursesTypeFilter,coursesCampusFilter].join('|');
  if(showSig!==coursesShowSig){coursesShowSig=showSig;coursesShowN=30}
  const shownKeys=acFocusCid?groupOrder:groupOrder.slice(0,coursesShowN);
  const moreHtml=shownKeys.length<groupOrder.length?`<div onclick="coursesShowMore()" style="text-align:center;padding:10px;font-size:12px;color:var(--accent);cursor:pointer;border:1px dashed var(--border);border-radius:4px">显示更多（还有 ${groupOrder.length-shownKeys.length} 门课）</div>`:'';
  return `<div style="display:flex;flex-direction:column;gap:12px">
    ${shownKeys.map(key=>{
      const {course,sessions,ids}=groups[key];
      const dispName=courseGroupKey(course.name);
      const color=courseColor(dispName,course);
      const total=sessions.length||course.total_sessions||0;
      const teacherStr=course.teacher?` · ${course.teacher}`:'';
      const timeStr=course.time_range?` · ${course.time_range}`:'';
  return `<div data-cids=",${(ids||[]).join(',')}," style="background:var(--surface);border:1px solid var(--border);border-radius:4px;overflow:hidden">
        <div style="background:${color.bg};color:${color.text};padding:8px 14px;display:flex;align-items:center;justify-content:space-between">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <span style="font-size:12px;font-weight:600">${dispName}</span>
            ${serTagHtml(course)}
            ${course.first_session_date?`<span style="font-size:10px;opacity:.7;background:rgba(0,0,0,.08);border-radius:2px;padding:1px 6px">${effectivePeriod(course)}</span>`:''}
            ${course.first_session_date?`<span style="font-size:10px;opacity:.6;background:rgba(0,0,0,.08);border-radius:2px;padding:1px 5px">${course.first_session_date.slice(0,4)}年</span>`:''}
            ${(course.major||[]).length>1?`<span style="font-size:9px;opacity:.6">${(course.major||[]).map(m=>MAJORS[m]||m).join('・')}</span>`:''}
            ${course.teacher?`<span style="font-size:10px;opacity:.75">👤 ${course.teacher}</span>`:''}
            ${typeof classTagsHtml==='function'?classTagsHtml(course.class_ids):''}
            ${course.campus?`<span style="font-size:10px;opacity:.75">📍 ${course.campus}</span>`:''}
            ${crvHeadTag(course,sessions)}
            ${course.delivery?`<span style="font-size:10px;opacity:.75">${course.delivery.includes('线下')&&course.delivery.includes('线上')?'🔀':course.delivery==='线下'?'🏫':'💻'} ${course.delivery}</span>`:''}
            ${(()=>{ const a=sessionWeekdaysLabel(sessions), f=frameWeekdaysLabel(course.weekdays); return a?`<span style="font-size:10px;opacity:.75">📅 周${a}${f&&a!==f?`<span style="opacity:.7">（框架 周${f}）</span>`:''}</span>`:''; })()}
            ${course.time_range?`<span style="font-size:10px;opacity:.75">⏰ ${course.time_range}</span>`:''}
            ${schedEditTag(course)}
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <span style="font-size:10px;opacity:.7;white-space:nowrap">${total} 課次</span>
            ${(()=>{
              const isConfirmed=sessions.length>0&&sessions.every(s=>s.confirmed);
              const someConfirmed=sessions.some(s=>s.confirmed);
              if(isConfirmed) return `<span style="font-size:10px;background:rgba(42,158,106,.2);color:#1a5a3a;border-radius:2px;padding:1px 7px;font-weight:600">✓ 已发布</span>`;
              if(someConfirmed) return `<span style="font-size:10px;background:rgba(184,120,32,.15);color:var(--warn);border-radius:2px;padding:1px 7px">部分发布</span>`;
              return `<span style="font-size:10px;background:var(--bg);color:var(--text-3);border:1px solid var(--border);border-radius:2px;padding:1px 7px">未发布</span>`;
            })()}
            <button onclick="openAddCourseModal('${course.id}')" style="font-size:10px;background:rgba(255,255,255,.35);border:1px solid rgba(0,0,0,.15);border-radius:2px;padding:2px 8px;cursor:pointer;font-family:inherit;color:${color.text}">编辑</button>
            <button onclick="openCopyPeriod('${course.id}')" style="font-size:10px;background:rgba(255,255,255,.35);border:1px solid rgba(0,0,0,.15);border-radius:2px;padding:2px 8px;cursor:pointer;font-family:inherit;color:${color.text}">复制到新期</button>
            <button onclick="deleteCourse('${course.id}')" style="font-size:10px;background:rgba(255,255,255,.2);border:1px solid rgba(180,0,0,.25);border-radius:2px;padding:2px 8px;cursor:pointer;font-family:inherit;color:#8a2020">删除</button>
          </div>
        </div>
        ${crvChangeLine(course,sessions)}
        ${acHolidayWarnLine(course,sessions)}
        ${sessions.length
          ?`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(max(150px,19%),1fr));gap:1px;background:var(--border-light)">
              ${sessions.map((s,i)=>{
                const f=fmtSessionDate(s.session_date);
                const recCount=cachedSessionRecords.filter(r=>r.session_id===s.id&&r.attendance).length;
                const hasRec=recCount>0;
                const titleStr=s.session_title?`<div style="font-size:9px;color:var(--text-2);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${s.session_title}</div>`:'';
                if(s.is_cancelled){
                  return `<div style="padding:8px 10px;position:relative;background:linear-gradient(rgba(0,0,0,.03),rgba(0,0,0,.03)) var(--surface)" title="休讲${s.cancel_note?'：'+s.cancel_note:''}">
                    <div style="display:flex;align-items:baseline;justify-content:space-between;gap:4px">
                      <div style="display:flex;align-items:baseline;gap:4px">
                        <span style="font-size:13px;font-weight:600;color:var(--text-3);text-decoration:line-through">${f.short}</span>
                        <span style="font-size:10px;font-weight:500;color:var(--text-3)">${f.dow}</span>
                      </div>
                      <button onclick="undoCancelSession('${s.id}')" title="撤回休讲" style="font-size:9px;background:none;border:none;cursor:pointer;color:#b07020;padding:0;line-height:1">撤回</button>
                    </div>
                    <div style="font-size:9px;color:#b07020;margin-top:1px;font-weight:600">休讲${s.cancel_reason?'・'+s.cancel_reason:''}</div>
                  </div>`;
                }
                return `<div style="padding:8px 10px;position:relative;background:var(--surface)" title="${s.session_title||''}">
                  <div style="display:flex;align-items:baseline;justify-content:space-between;gap:4px">
                    <div style="display:flex;align-items:baseline;gap:4px">
                      <span style="font-size:13px;font-weight:600">${f.short}</span>
                      <span style="font-size:10px;font-weight:500;color:${f.dowColor}">${f.dow}</span>
                      ${csOrigTag(s,course)}${csOnlineTag(s)}
                    </div>
                    <span style="display:flex;gap:5px;align-items:baseline">
                    ${(s.orig_date||solIsOnline(s))?`<button onclick="revertSessionMove('${s.id}')" title="${solIsOnline(s)?'改回原来的日期、时间，并取消「改成线上」':'改回原来的日期、时间'}" style="font-size:9px;background:none;border:none;cursor:pointer;color:#b07020;padding:0;line-height:1;white-space:nowrap">撤回</button>`:''}${s.orig_date?`<button onclick="openReschedule('${s.id}','move')" title="再调整到别的日期" style="font-size:9px;background:none;border:none;cursor:pointer;color:#b07020;padding:0;line-height:1;white-space:nowrap">再调整</button>`:''}
                    <button onclick="openReschedule('${s.id}')" title="调整日期" style="font-size:9px;background:none;border:none;cursor:pointer;color:var(--text-3);padding:0;line-height:1">⇄</button>
                    </span>
                  </div>
                  ${titleStr}
                  <div style="font-size:10px;color:var(--text-3);margin-top:1px">${s.time_range||course.time_range||''}</div>
                  ${crvSessLine(course,s)}
                  <div style="display:flex;align-items:center;gap:6px;margin-top:2px">
                    ${hasRec?`<span style="font-size:9px;color:var(--ok)">✓ ${recCount}人</span>`:''}
                    <span onclick="event.stopPropagation();openHwEditor('${s.id}')" title="布置作业" style="font-size:9px;cursor:pointer;margin-left:auto;${s.homework_enabled?'color:var(--accent);font-weight:600':'color:var(--text-3)'}">📝${s.homework_enabled?' 已布置':''}${s.homework_enabled&&hwHasReleaseRule(s,course)?`<span style="font-weight:400;color:var(--text-3)"> · ${(()=>{const p=hwReleaseDate(s,course).split('-');return (+p[1])+'/'+(+p[2])})()} 发布</span>`:''}</span>
                  </div>
                </div>`;
              }).join('')}
            </div>`
          :`<div style="padding:14px;font-size:11px;color:var(--text-3)">暂无课次数据</div>`
        }
      </div>`;
    }).join('')}
    ${moreHtml}
  </div>`;
}

function coursesShowMore(){
  coursesShowN+=30;
  renderCoursesPage(document.getElementById('mainContent'));
}
function setCoursesMajor(m,el){
  acFocusRestore();
  coursesMajorFilter=m;
  renderCoursesPage(document.getElementById('mainContent'));
}
function setCoursesPeriod(p,el){
  acFocusRestore();
  coursesPeriodFilter=p;
  renderCoursesPage(document.getElementById('mainContent'));
}
function setCoursesCampus(c,el){
  acFocusRestore();
  coursesCampusFilter=c;
  renderCoursesPage(document.getElementById('mainContent'));
}
function setCoursesArchive(v,el){
  acFocusRestore();
  coursesArchiveFilter=v;
  renderCoursesPage(document.getElementById('mainContent'));
}
function setCoursesDomain(d,el){
  acFocusRestore();
  coursesDomainFilter=d;
  coursesMajorFilter=d?'all':'none'; // 选了领域自动显示该领域全部；清领域回到不选
  renderCoursesPage(document.getElementById('mainContent'));
}

// ══════════ 期数管理（自定义月份范围） ══════════
// ══════════ 全局假期管理（与排课系统共用 sched_holidays）══════════
function openHolidayManager(){
  let ov=document.getElementById('holidayMgrOverlay');
  if(!ov){
    ov=document.createElement('div');
    ov.id='holidayMgrOverlay';
    ov.style.cssText='position:fixed;inset:0;z-index:960;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center';
    document.body.appendChild(ov);
  }
  ov.style.display='flex';
  renderHolidayMgr();
}
function closeHolidayMgr(){ const ov=document.getElementById('holidayMgrOverlay'); if(ov) ov.style.display='none'; }
function renderHolidayMgr(){
  const ov=document.getElementById('holidayMgrOverlay');
  const rows=(HOLIDAYS||[]).slice().sort((a,b)=>(a.start_date||'').localeCompare(b.start_date||'')).map(h=>{
    const col=h.color==='green'?'#2c8a4f':'#c0392b';
    const bg=h.color==='green'?'#e7f6ec':'#fdecea';
    return `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border-light)">
      <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${col}"></span>
      <span style="font-size:12px;flex:1">${h.label||'假期'}　<span style="color:var(--text-3)">${h.start_date||''}${h.end_date&&h.end_date!==h.start_date?(' ~ '+h.end_date):''}</span></span>
      <button onclick="delHoliday('${h.id}')" class="btn btn-outline btn-sm">删除</button>
    </div>`;
  }).join('');
  ov.innerHTML=`
  <div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:24px 28px;width:min(560px,94vw);max-height:86vh;overflow:auto">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px">
      <div style="font-family:'Noto Serif SC',serif;font-size:1.1rem;font-weight:600">全局假期</div>
      <button onclick="closeHolidayMgr()" class="btn btn-outline btn-sm">关闭</button>
    </div>
    <div style="font-size:11px;color:var(--text-3);margin-bottom:10px">与排课系统共用同一份假期。这段时间内所有课默认放假、单回顺延（个别课可豁免）。红＝全员放假，绿＝特殊考试假（分领域）。</div>
    ${rows||'<div style="color:var(--text-3);font-size:12px;padding:10px 0">暂无全局假期</div>'}
    <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border)">
      <div style="font-size:12px;font-weight:600;margin-bottom:8px">＋ 新增假期</div>
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
        <input id="hol_label" placeholder="假期名（如 春节）" style="width:120px;padding:5px 8px;border:1px solid var(--border);border-radius:3px;font-size:12px">
        <input id="hol_start" type="date" style="padding:5px 6px;border:1px solid var(--border);border-radius:3px;font-size:12px">
        <span style="font-size:11px;color:var(--text-3)">到</span>
        <input id="hol_end" type="date" style="padding:5px 6px;border:1px solid var(--border);border-radius:3px;font-size:12px">
        <select id="hol_color" style="padding:5px 6px;border:1px solid var(--border);border-radius:3px;font-size:12px">
          <option value="red">红·全员放假</option>
          <option value="green">绿·特殊考试假</option>
        </select>
        <button onclick="addHoliday()" class="btn btn-primary btn-sm">新增</button>
      </div>
      <div style="font-size:10px;color:var(--text-3);margin-top:6px">单日假期：结束日留空或与开始日相同。</div>
    </div>
  </div>`;
}
async function addHoliday(){
  const label=document.getElementById('hol_label').value.trim();
  const start=document.getElementById('hol_start').value;
  let end=document.getElementById('hol_end').value||start;
  const color=document.getElementById('hol_color').value||'red';
  if(!start){ alert('请选开始日'); return; }
  if(end<start) end=start;
  try{
    await sb('/rest/v1/sched_holidays','POST',[{start_date:start,end_date:end,label:label||'假期',color}]);
    await loadHolidaysFromDB();
    renderHolidayMgr();
  }catch(e){ alert('新增失败：'+e.message); }
}
async function delHoliday(id){
  if(!confirm('删除这个全局假期？（排课系统也会同步删除）')) return;
  try{
    await sb(`/rest/v1/sched_holidays?id=eq.${id}`,'DELETE');
    await loadHolidaysFromDB();
    renderHolidayMgr();
  }catch(e){ alert('删除失败：'+e.message); }
}

function openPeriodManager(){
  let ov=document.getElementById('periodMgrOverlay');
  if(!ov){
    ov=document.createElement('div');
    ov.id='periodMgrOverlay';
    ov.style.cssText='position:fixed;inset:0;z-index:960;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center';
    document.body.appendChild(ov);
  }
  ov.style.display='flex';
  renderPeriodMgr();
}
function closePeriodMgr(){ const ov=document.getElementById('periodMgrOverlay'); if(ov) ov.style.display='none'; }
function renderPeriodMgr(){
  const ov=document.getElementById('periodMgrOverlay');
  const monthOpts=(sel)=>Array.from({length:12},(_,i)=>i+1).map(m=>`<option value="${m}"${sel==m?' selected':''}>${m}月</option>`).join('');
  const rows=PERIODS.map(p=>`
    <div style="display:flex;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid var(--border-light);font-size:12px">
      <span style="min-width:110px">${p.name}</span>
      <span style="color:var(--text-3)">${p.start_month}月 到 ${p.end_month}月${p.start_month>p.end_month?'（跨年）':''}</span>
    </div>`).join('');
  ov.innerHTML=`
  <div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:24px 28px;width:min(560px,94vw);max-height:86vh;overflow:auto">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px">
      <div style="font-family:'Noto Serif SC',serif;font-size:1.1rem;font-weight:600">期数管理</div>
      <button onclick="closePeriodMgr()" class="btn btn-outline btn-sm">关闭</button>
    </div>
    <div style="font-size:11px;color:var(--text-3);margin-bottom:10px">只读，仅用来显示旧数据。新课程请用「自动排期」（建课时在期数下拉里选）。</div>
    ${rows||'<div style="color:var(--text-3);font-size:12px;padding:10px 0">暂无期数</div>'}
  </div>`;
}
function setCoursesType(t,el){
  acFocusRestore();
  coursesTypeFilter=t;
  renderCoursesPage(document.getElementById('mainContent'));
}

async function toggleCourseConfirm(courseId, isCurrentlyConfirmed){
  const sessions=cachedSessions.filter(s=>s.course_id===courseId);
  if(!sessions.length){alert('该课程暂无课次');return}
  const newVal=!isCurrentlyConfirmed;
  const action=newVal?'发布':'取消发布';
  if(!confirm(`确定${action}该课程所有 ${sessions.length} 个课次？${newVal?'\n\n发布后老师可在「我的课表」中看到这门课。':''}`)){ return}
  try{
    await sb(`/rest/v1/course_sessions?course_id=eq.${courseId}`,'PATCH',{confirmed:newVal});
    sessions.forEach(s=>s.confirmed=newVal);
    renderCoursesPage(document.getElementById('mainContent'));
  }catch(e){alert('操作失败：'+e.message)}
}

async function deleteCourse(id){
  let bkRows=[]; try{ bkRows=await delBkRows([id]); }catch(e){ console.warn('读取教室占用失败',e); }
  const _c=cachedCourses.find(x=>x.id===id);
  if(!confirm(`确定删除课程「${_c?_c.name:''}」及其所有课次记录？此操作不可恢复。`+delBkText(bkRows)))return;
  try{
    await sb(`/rest/v1/session_records?session_id=in.(${cachedSessions.filter(s=>s.course_id===id).map(s=>`"${s.id}"`).join(',')||'""'})`,'DELETE').catch(()=>{});
    await sb(`/rest/v1/course_sessions?course_id=eq.${id}`,'DELETE');
    await sb(`/rest/v1/courses?id=eq.${id}`,'DELETE');
    await delBkClean(bkRows);   // 课程删成功以后才清占用（被排班外键拦住时不会误清）
    cachedSessions=cachedSessions.filter(s=>s.course_id!==id);
    cachedSessionRecords=cachedSessionRecords.filter(r=>!cachedSessions.find(s=>s.id===r.session_id));
    cachedCourses=cachedCourses.filter(c=>c.id!==id);
    renderCoursesPage(document.getElementById('mainContent'));
  }catch(e){
    // 外键约束：该课的单回还被排班(schedule_slots)引用 → 友好提示，不强删排班
    if(/foreign key|violates|schedule_slots|23503/i.test(e.message||'')){
      alert('该课程正在排课中，无法直接删除。\n请先将该课程的排课归档，再删除课程。');
    } else {
      alert('删除失败：'+e.message);
    }
  }
}

// ── 发布管理 ──
let publishMajorFilter='all', publishPeriodFilter='all';

function openPublishModal(){
  publishMajorFilter='all'; publishPeriodFilter='all';
  renderPublishModal();
  document.getElementById('publishModal').classList.add('open');
}

function renderPublishModal(){
  // 只列还有课没上完的期（已全部结课的期不再显示，「全部」里仍可看到）
  const allPeriods=[...new Map(cachedCourses
    .filter(c=>c.period&&c.first_session_date&&!courseIsEnded(c))
    .map(c=>{const key=periodKeyOf(c);return[key,key]})
  ).values()].sort();
  if(publishPeriodFilter!=='all'&&!allPeriods.includes(publishPeriodFilter)) publishPeriodFilter='all';

  document.getElementById('publishFilters').innerHTML=`
    <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">
      <span style="font-size:10px;color:var(--text-3);margin-right:2px">专业</span>
      ${chipFold(majorFilterKeys({includeAll:true}).map((m,i)=>({on:publishMajorFilter===m,html:`
        <div class="filter-chip${publishMajorFilter===m?' active':''}" onclick="setPubMajor('${m}',this)" style="font-size:11px;padding:2px 8px">${i===0?'全部':majorLabel(m)}</div>`})))}
    </div>
    <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin-top:6px">
      <span style="font-size:10px;color:var(--text-3);margin-right:2px">期数</span>
      ${chipFold([{on:publishPeriodFilter==='all',html:`<div class="filter-chip${publishPeriodFilter==='all'?' active':''}" onclick="setPubPeriod('all',this)" style="font-size:11px;padding:2px 8px">全部</div>`}].concat(allPeriods.map(p=>({on:publishPeriodFilter===p,html:`<div class="filter-chip${publishPeriodFilter===p?' active':''}" onclick="setPubPeriod('${p}',this)" style="font-size:11px;padding:2px 8px">${p}</div>`}))))}
    </div>`;

  let courses=cachedCourses;
  if(publishMajorFilter!=='all'){
    const ml=expandMajorFilter(publishMajorFilter);
    courses=courses.filter(c=>(c.major||[]).some(m=>ml.includes(m)));
  }
  if(publishPeriodFilter!=='all'){
    courses=courses.filter(c=>c.period&&c.first_session_date&&periodKeyOf(c)===publishPeriodFilter);
  }
  // deduplicate
  const seen=new Set();
  courses=courses.filter(c=>{if(seen.has(c.id))return false;seen.add(c.id);return true});

  document.getElementById('publishList').innerHTML=courses.length
    ?`<table class="student-table" style="margin:0">
        <thead><tr>
          <th style="width:36px"><input type="checkbox" id="pubSelectAll" onchange="pubToggleAll(this.checked)" style="accent-color:var(--accent)"></th>
          <th>课程名称</th><th>期数</th><th>专业</th><th>属性</th><th>状态</th>
        </tr></thead>
        <tbody>
          ${courses.map(c=>{
            const sessions=cachedSessions.filter(s=>s.course_id===c.id);
            const isConfirmed=sessions.length>0&&sessions.every(s=>s.confirmed);
            const someConfirmed=sessions.some(s=>s.confirmed);
            const statusLabel=isConfirmed?'<span style="color:var(--ok);font-size:11px">✓ 已发布</span>':someConfirmed?'<span style="color:var(--warn);font-size:11px">部分</span>':'<span style="color:var(--text-3);font-size:11px">未发布</span>';
            const year=c.first_session_date?.slice(0,4)||'';
            return `<tr>
              <td><input type="checkbox" class="pub-course-cb" value="${c.id}" style="accent-color:var(--accent)" ${isConfirmed?'checked':''}></td>
              <td style="font-size:12px;font-weight:600">${c.name}${attModeTag(c)}</td>
              <td style="font-size:11px">${c.first_session_date?periodKeyOf(c):(c.period||'')}</td>
              <td style="font-size:11px">${(c.major||[]).map(m=>MAJORS[m]||m).join('・')}</td>
              <td style="font-size:11px">${c.course_type||''}</td>
              <td>${statusLabel}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>`
    :'<div class="empty" style="padding:30px">暂无课程</div>';
}

function setPubMajor(m,el){publishMajorFilter=m;renderPublishModal()}
function setPubPeriod(p,el){publishPeriodFilter=p;renderPublishModal()}
function pubToggleAll(checked){
  document.querySelectorAll('.pub-course-cb').forEach(cb=>cb.checked=checked);
}

async function publishSelected(confirm_val){
  const ids=[...document.querySelectorAll('.pub-course-cb:checked')].map(cb=>cb.value);
  if(!ids.length){alert('请先勾选课程');return}
  const action=confirm_val?'发布':'取消发布';
  if(!confirm(`确定${action}所选 ${ids.length} 门课程？`)) return;
  try{
    for(const id of ids){
      await sb(`/rest/v1/course_sessions?course_id=eq.${id}`,'PATCH',{confirmed:confirm_val});
      cachedSessions.filter(s=>s.course_id===id).forEach(s=>s.confirmed=confirm_val);
    }
    renderPublishModal();
    renderCoursesPage(document.getElementById('mainContent'));
    alert(`已${action} ${ids.length} 门课程`);
  }catch(e){alert('操作失败：'+e.message)}
}
// 按实际单回汇总上课星期（周一开头），例：多了一个周四的课 → '一二三四五六'；休讲不算
function sessionWeekdaysLabel(sessions){
  const set=new Set((sessions||[]).filter(x=>x.session_date&&!x.is_cancelled).map(x=>(new Date(x.session_date+'T12:00:00').getDay()+6)%7));
  return [0,1,2,3,4,5,6].filter(i=>set.has(i)).map(i=>'一二三四五六日'[i]).join('');
}
function frameWeekdaysLabel(str){
  const set=new Set(parseWeekdays(str||'').map(d=>(d+6)%7));
  return [0,1,2,3,4,5,6].filter(i=>set.has(i)).map(i=>'一二三四五六日'[i]).join('');
}

// 课程的领域：具体领域视角下 = 当前领域；总览下 = 第一个专业所属的领域（取不到就不写，交给数据库）
// （数据库 courses.domain 默认是「大学院文科」，不写的话在别的领域新建的课会被标错、在自己的视角里看不到）
function majorDomainOf(majors){
  const list=(Array.isArray(majors)?majors:[majors]).filter(Boolean)
    .flatMap(k=>expandGroupKey(k));
  const k=list.find(x=>MAJOR_DOMAIN[x]);
  return k?MAJOR_DOMAIN[k]:'';
}
function courseDomainFor(majors){
  if(viewLockDomain()) return viewLockDomain();
  if(CURRENT_DOMAIN==='multi') return acCurDomain();   // 组合范围的链接：领域必须在弹窗里明确选择
  return majorDomainOf(majors);
}
// 弹窗里当前的领域：组合范围 = 领域下拉框的值；单一领域视角 = 该领域；总览 = ''
function acCurDomain(){
  if(CURRENT_DOMAIN==='multi') return (document.getElementById('ac_domain')||{}).value||'';
  return viewLockDomain();
}
// 组合范围的链接才显示「领域」下拉框：只列范围内的领域，只有一个时自动选中；专业 / 班级也跟着领域缩小
let acHiddenMajors=[];   // 编辑时，课程已有但不在可选范围内的专业（保存时原样保留）
function acDomainSetup(course){
  const box=document.getElementById('ac_domain_box'), sel=document.getElementById('ac_domain');
  const multi=CURRENT_DOMAIN==='multi';
  if(box) box.style.display=multi?'':'none';
  acHiddenMajors=[];
  if(!multi||!sel) return;
  const list=scopeDomainList();
  const cur=course&&course.domain&&list.includes(course.domain)?course.domain:(list.length===1?list[0]:'');
  sel.innerHTML=(cur?'':'<option value="">请选择领域</option>')+list.map(d=>`<option ${d===cur?'selected':''}>${d}</option>`).join('');
}
function acDomainChange(){
  acHiddenMajors=[];   // 换了领域：原来那个领域里的专业不再适用
  acRenderMajorCheckboxes(); acArtUI();
}
function withCourseDomain(obj,majors){ const d=courseDomainFor(majors); if(d) obj.domain=d; return obj; }

// ── 课程老师：一回只存一个老师名（teacher 和 session_teacher 永远写同一个值）──
let acOrigTeacher='';   // 打开编辑弹窗时的上课老师，用来判断这次「改没改」
function acTeacherNames(str){ return String(str||'').split(/[\/／,，、]/).map(x=>x.trim()).filter(Boolean); }
// 一位老师的课返回这个人；多人课 / 没填返回空（空着就是空着，不补框架整串）
function acSingleTeacher(str){ const n=acTeacherNames(str); return n.length===1?n[0]:''; }
// 保存时这一行要写的老师；返回 undefined = 不动原来的值
function acRowTeacher(rowTeacher,ctx){
  const t=(rowTeacher||'').trim();
  if(ctx.single) return (ctx.hasDetails&&!ctx.changed)?(t||ctx.single):ctx.single;
  return ctx.hasDetails?t:undefined;
}
// 改了「上课老师」输入框：一位老师 → 表格里不是休讲的行马上全改成这个人，所见即所得；多人课表格不动
document.addEventListener('change',e=>{
  if(!e.target||e.target.id!=='ac_teacher') return;
  const one=acSingleTeacher(e.target.value);
  if(!one) return;
  document.querySelectorAll('#ac_details_body tr').forEach(tr=>{
    const ins=tr.querySelectorAll('input');
    if(!ins[4]||ins[0].value.trim()==='休讲'||ins[3].value.trim()==='休讲') return;
    ins[4].value=one;
  });
});

function openAddCourseModal(editId){
  acPhase=1;
  document.getElementById('addCourseModalTitle').textContent=editId?'编辑课程':'手动添加课程';
  document.getElementById('ac_editing_id').value=editId||'';
  acDomainSetup(editId?cachedCourses.find(x=>x.id===editId):null);
  acRenderMajorCheckboxes();
  if(editId){
    const c=cachedCourses.find(x=>x.id===editId);
    if(!c) return;
    document.getElementById('ac_name').value=c.name||'';
    // set majors
    acSetMajors(c.major||[]);
    if(CURRENT_DOMAIN==='multi') acHiddenMajors=(c.major||[]).filter(m=>![...document.querySelectorAll('#ac_major_checkboxes input')].some(cb=>cb.value===m));
    acPeriodLoad(c);
    acCourseTypeLoad(c.course_type||'');
    document.getElementById('ac_teacher').value=c.teacher||'';
    acCampusLoad(c.campus||'');
    document.getElementById('ac_delivery').value=c.delivery||'';
    acSetWeekdayChips(c.weekdays||'');
    document.getElementById('ac_time_range').value=c.time_range||'';
    document.getElementById('ac_total').value=c.total_sessions||'';
    document.getElementById('ac_first_date').value=c.first_session_date||'';
    document.getElementById('ac_notes').value=c.notes||'';
    document.getElementById('ac_homework_enabled').value=c.homework_enabled?'true':'false';
    document.getElementById('ac_hw_release_days').value=c.hw_release_days?String(c.hw_release_days):'';
    document.getElementById('ac_meeting_url').value=c.meeting_url||'';
    document.getElementById('ac_host_key').value=c.host_key||'';
    document.getElementById('ac_recording').value = c.needs_recording ? 'yes' : 'no';
    // set confirmed state
    const isConfirmed=cachedSessions.filter(s=>s.course_id===editId).every(s=>s.confirmed);
    document.getElementById('ac_confirm_publish').checked=isConfirmed;
    // load existing session details（编辑时始终展示明细表，date 按真实日期排序，便于直接调整）
    const sessions=cachedSessions.filter(s=>s.course_id===editId).sort((a,b)=>a.session_date.localeCompare(b.session_date));
    // 「需要单回明细」照 courses.has_details 显示；表格只在开着时显示（关着也照常填好，保存时老师按规则写）
    const hasDetails=!!c.has_details;
    acOrigTeacher=c.teacher||'';
    document.getElementById('ac_has_details').checked=hasDetails;
    document.getElementById('ac_details_section').style.display=hasDetails?'':'none';
    acPopulateRows(sessions.map(s=>({
      id:s.id,
      num:s.is_cancelled?'休讲':s.session_number,
      date:s.session_date,
      title:s.is_cancelled?(s.cancel_reason||'休讲'):(s.session_title||''),
      teacher:s.session_teacher||acSingleTeacher(c.teacher),
      time_range:s.time_range||''
    })));
  } else {
    acOrigTeacher='';
    ['ac_name','ac_teacher','ac_campus','ac_time_range','ac_notes','ac_meeting_url','ac_host_key'].forEach(id=>document.getElementById(id).value='');
    document.getElementById('ac_recording').value = 'no';
    document.getElementById('ac_homework_enabled').value = 'false';
    document.getElementById('ac_hw_release_days').value = '';
    acPeriodLoad(null); acCourseTypeLoad(''); acCampusLoad('');
    document.getElementById('ac_delivery').value='';
    acSetWeekdayChips('');
    document.getElementById('ac_total').value='';
    document.getElementById('ac_first_date').value='';
    document.getElementById('ac_has_details').checked=false;
    document.getElementById('ac_details_body').innerHTML='';   // 新建：不带上一门课的单回表
    document.getElementById('ac_mp_rows').innerHTML=''; acModeTouched=false; acMpConverted=false;   // 按月排：每周安排重来
    acSetMajors([]);
    toggleAcDetails(false);
  }
  acArtSetup(editId?cachedCourses.find(x=>x.id===editId):null);
  acPhaseInit(editId?cachedCourses.find(x=>x.id===editId):null);
  acRangeInit(editId?cachedCourses.find(x=>x.id===editId):null);
  acPhaseRender();
  { const h=document.getElementById('ac_weekday_actual');
    if(h){ const a=editId?sessionWeekdaysLabel(cachedSessions.filter(x=>x.course_id===editId)):'', f=frameWeekdaysLabel(editId?(cachedCourses.find(x=>x.id===editId)||{}).weekdays:'');
      h.textContent=a&&a!==f?`实际上课（按单回汇总）：周${a}`:''; } }
  acAssignEnsure();
  serLockFrame(editId?cachedCourses.find(x=>x.id===editId):null);   // 属于系列的课：框架字段变灰
  document.getElementById('addCourseModal').classList.add('open');
}

// ── 学部美术：期数换成月份、成员默认按班级 ──
let acArtEditing=null;
// 当前弹窗里的课是不是学部美术：勾了专业就看专业；没勾专业看正在编辑的课 / 当前领域视角
function acIsArt(){
  const ms=acGetMajors();
  if(ms.length) return ms.every(isGakubuArtMajor);
  if(acArtEditing) return isGakubuArtCourse(acArtEditing);
  return CURRENT_DOMAIN==='multi'?isGakubuArtDomain(acCurDomain()):viewIsArt();
}
function acMonthOptions(sel){
  const now=new Date(), out=[];
  for(let i=-3;i<=12;i++){ const d=new Date(now.getFullYear(),now.getMonth()+i,1); out.push(`${d.getFullYear()}年${d.getMonth()+1}月`); }
  if(sel&&!out.includes(sel)) out.unshift(sel);
  return out;
}
function acArtSetup(c){
  acArtEditing=c||null;
  const mSel=document.getElementById('ac_month');
  const cur=c?effectivePeriod(Object.assign({},c,{domain:c.domain||'学部美术'})):'';
  const today=new Date().toISOString().slice(0,10);
  let def=cur&&/^\d{4}年\d+月$/.test(cur)?cur:monthPeriodOf(acVal('ac_first_date')||today);
  if(c?c.period_auto:acIsArt()) def='__auto__';   // 新建学部美术、已经是自动排期的课：默认自动排期
  acMonthFill(acIsArt(),def);
  if(acPeriodOrig&&mSel) acPeriodOrig.month=mSel.value;
  document.getElementById('ac_member_mode').value=c?(courseMemberMode(c)):'class';
  acClassPick=c?courseClassIds(c):[];
  if(typeof loadClasses==='function') loadClasses().then(acArtUI); else acArtUI();
}
function acArtUI(){
  const art=acIsArt();
  const editing=!!document.getElementById('ac_editing_id').value;
  const mb=document.getElementById('ac_mode_box');
  if(mb) mb.style.display=editing?'none':'';   // 只用于新建课程
  // 没手动切换过：学部美术默认按月排，其他领域默认按周排
  if(!editing&&!acModeTouched) document.getElementById('ac_mode').value=art?'month':'week';
  const month=!editing&&document.getElementById('ac_mode').value==='month';
  const monthUI=art||month;
  acMonthFill(art);
  document.getElementById('ac_period').style.display=art?'none':'';
  document.getElementById('ac_month').style.display=monthUI?'':'none';
  document.getElementById('ac_period_label').textContent=art?'月份':(month?'期数 / 生成月份':'期数');
  document.getElementById('ac_member_box').style.display=art?'':'none';
  document.getElementById('ac_weekday_box').style.display=month?'none':'';
  document.getElementById('ac_total_box').style.display=month?'none':'';
  document.getElementById('ac_month_plan_box').style.display=month?'':'none';
  document.getElementById('ac_first_label').textContent=month?'起始日 *':'第一回日期 *';
  if(month){
    if(!document.querySelector('#ac_mp_rows .acmp-row')) acMpAddRow();
    if(!document.getElementById('ac_first_date').value) acMonthChange();
    acMpPreview();
  }
  if(art) acMemberRender();
  acRangeRefresh();
}
// 选了月份：首回日期默认这个月 1 号（可以再改）
function acMonthChange(){
  const m=/^(\d{4})年(\d+)月$/.exec(document.getElementById('ac_month').value||'');
  if(m){
    const ym=`${m[1]}-${String(m[2]).padStart(2,'0')}`;
    const fd=document.getElementById('ac_first_date');
    if(!fd.value||!fd.value.startsWith(ym)){ fd.value=ym+'-01'; acRangeRefresh(); }
  }
  acMpPreview(); acPeriodHint();
}
function acFirstDateChange(){
  acFrameChanged('first');
  acMpPreview();
}

// ── 新建课程「按月排」：按星期设定每周固定的内容和老师，保存时一次生成整月的单回 ──
let acModeTouched=false, acMpSeq=0, acMpConverted=false;
const AC_WD_LABELS=['周一','周二','周三','周四','周五','周六','周日'];
function acMode(){
  if(document.getElementById('ac_editing_id').value) return 'week';
  return document.getElementById('ac_mode').value==='month'?'month':'week';
}
function acModeChange(byUser){
  if(byUser) acModeTouched=true;
  if(acMode()==='month'){ acMonthChange(); }
  else if(acMpConverted){   // 切回按周排：清掉按月排生成的明细，回到原来的填法
    document.getElementById('ac_has_details').checked=false;
    document.getElementById('ac_details_body').innerHTML='';
    acSetWeekdayChips(''); document.getElementById('ac_total').value='';
    toggleAcDetails(false); acMpConverted=false;
  }
  acArtUI();
}
function acMpAddRow(d){
  const box=document.getElementById('ac_mp_rows'); if(!box) return;
  const id='acmp_t'+(++acMpSeq);
  const teacher=d&&d.teacher!=null?d.teacher:acSingleTeacher(document.getElementById('ac_teacher').value);
  const inp='font-size:11px;padding:5px 6px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit';
  const div=document.createElement('div');
  div.className='acmp-row'; div.style.cssText='display:flex;gap:5px;align-items:center;flex-wrap:wrap';
  div.innerHTML=`<select onchange="acMpPreview()" style="${inp};width:76px"><option value="">星期</option>${AC_WD_LABELS.map(w=>`<option${d&&d.wd===w?' selected':''}>${w}</option>`).join('')}</select>
    <span style="display:flex;gap:3px"><input id="${id}" value="${escTM(d&&d.time||'')}" placeholder="时间 14:00-17:00" title="多段用 / 分隔" oninput="acMpPreview()" style="${inp};width:150px;font-family:'DM Mono',monospace"><button type="button" onclick="trAddSeg('${id}')" style="font-size:11px;white-space:nowrap;background:none;border:1px solid var(--border);border-radius:2px;padding:0 6px;cursor:pointer;font-family:inherit">＋ 时间段</button></span>
    <input value="${escTM(d&&d.title||'')}" placeholder="课程内容（单回标题）" oninput="acMpPreview()" style="${inp};flex:1;min-width:120px">
    <input value="${escTM(teacher)}" placeholder="老师" oninput="acMpPreview()" style="${inp};width:90px">
    <button type="button" class="btn-ghost" onclick="this.closest('.acmp-row').remove();acMpPreview()">✕</button>`;
  box.appendChild(div);
  acMpPreview();
}
function acMpRows(){
  return [...document.querySelectorAll('#ac_mp_rows .acmp-row')].map(r=>{
    const sel=r.querySelector('select'), ins=r.querySelectorAll('input');
    return { wd:sel.value, time:ins[0].value.trim(), title:ins[1].value.trim(), teacher:ins[2].value.trim() };
  });
}
// 按每周安排生成整月单回：起始日～月底，每行按它的星期取日期；全局假期跳过（另列出来）
function acMpGen(){
  const m=/^(\d{4})年(\d+)月$/.exec(acGenMonth());
  const start=document.getElementById('ac_first_date').value;
  if(!m||!start) return { err:'请选择月份和起始日' };
  const y=+m[1], mo=+m[2], pad=n=>String(n).padStart(2,'0'), ym=`${y}-${pad(mo)}`;
  if(!start.startsWith(ym)) return { err:'起始日必须在所选月份内' };
  const last=new Date(y,mo,0).getDate();
  const sessions=[], skipped=[];
  acMpRows().forEach((r,ri)=>{
    if(!r.wd) return;
    const wdn=parseWeekdays(r.wd)[0];
    for(let day=+start.slice(8,10);day<=last;day++){
      const ds=`${ym}-${pad(day)}`;
      if(new Date(ds+'T12:00:00').getDay()!==wdn) continue;
      const it={ date:ds, wd:r.wd, time_range:normalizeTimeRanges(r.time), title:r.title, teacher:r.teacher, ri };
      (dateInHoliday(ds)?skipped:sessions).push(it);
    }
  });
  const cmp=(a,b)=>a.date.localeCompare(b.date)||timeRangesSortKey(a.time_range).localeCompare(timeRangesSortKey(b.time_range))||a.ri-b.ri;
  sessions.sort(cmp); skipped.sort(cmp);
  sessions.forEach((x,i)=>x.num=i+1);
  return { sessions, skipped };
}
function acMpFmt(x){
  return `${+x.date.slice(5,7)}/${+x.date.slice(8,10)}（${x.wd}）${x.title||'（未填内容）'}${x.time_range?' '+x.time_range:''}${x.teacher?' · '+x.teacher:''}`;
}
function acMpPreview(){
  const box=document.getElementById('ac_mp_preview'); if(!box||acMode()!=='month') return;
  const g=acMpGen();
  if(g.err){ box.textContent=g.err; return; }
  if(!acMpRows().some(r=>r.wd)){ box.textContent='请添加每周安排，并为每一行选择星期'; return; }
  const list=g.sessions.map(x=>`<div>${escTM(acMpFmt(x))}</div>`).join('');
  const sk=g.skipped.map(x=>`<div style="color:var(--text-3)">${escTM(acMpFmt(x))} — 假期跳过</div>`).join('');
  if(!g.sessions.length&&!g.skipped.length){ box.textContent='这个月从起始日开始没有可上课的日期'; return; }
  const head=g.sessions.slice(0,3).map(x=>`${+x.date.slice(5,7)}/${+x.date.slice(8,10)}（${x.wd}）${x.title||''}`).join('、');
  box.innerHTML=`将生成 <b>${g.sessions.length}</b> 回${head?'：'+escTM(head)+(g.sessions.length>3?' …':''):''}${g.skipped.length?`（另有 ${g.skipped.length} 天因假期跳过）`:''}
    <details style="margin-top:4px"><summary style="cursor:pointer;color:var(--text-3)">展开完整列表</summary><div style="margin-top:4px;line-height:1.7">${list}${sk}</div></details>`;
}
// 保存前：把按月排生成的结果写成单回明细的行，后面走原来「有单回明细」的保存路径。返回 false 表示校验没通过
function acMpConvert(){
  const rows=acMpRows();
  if(!rows.length){ alert('每周安排至少要有一行'); return false; }
  if(rows.some(r=>!r.wd)){ alert('每一行都要选择星期'); return false; }
  const g=acMpGen();
  if(g.err){ alert(g.err); return false; }
  if(!g.sessions.length){ alert('这个月从起始日开始没有可上课的日期'); return false; }
  acPopulateRows(g.sessions.map(x=>({num:x.num,date:x.date,time_range:x.time_range,title:x.title,teacher:x.teacher})));
  document.getElementById('ac_has_details').checked=true;   // 不展开明细表，保存时直接按它生成
  acSetWeekdayChips(AC_WD_LABELS.filter(w=>rows.some(r=>r.wd===w)).join(','));
  document.getElementById('ac_total').value=g.sessions.length;
  if(!document.getElementById('ac_time_range').value.trim()){ const t=rows.find(r=>r.time); if(t) document.getElementById('ac_time_range').value=normalizeTimeRanges(t.time); }
  acMpConverted=true;
  return true;
}

// 上课时间：「＋ 时间段」在文本末尾加 /，接着输入下一段；多段时课时自动按各段相加
function trAddSeg(id){
  const el=document.getElementById(id); if(!el) return;
  const v=el.value.trim();
  el.value=v&&!/[\/／]$/.test(v)?v+'/':v;
  el.focus();
}
function trAutoHours(trId,hId){
  const tr=(document.getElementById(trId)||{}).value||'', h=document.getElementById(hId);
  if(h&&parseTimeRanges(tr).length>1) h.value=timeRangesHours(tr)||'';
}
// 单回的课时：多个时间段时按各段相加，否则沿用课程的课时
function trSessionHours(tr,courseHours){ return parseTimeRanges(tr).length>1?timeRangesHours(tr):courseHours; }
function acOnTypeChange(val){
  if(val==='共通课'){
    document.querySelectorAll('#ac_major_checkboxes input').forEach(cb=>cb.checked=true);
  }
}

// 动态生成课程专业勾选项（含社会人文组 + 全部真实专业；数据库新增专业自动出现）
function acRenderMajorCheckboxes(){
  const box=document.getElementById('ac_major_checkboxes');
  if(!box) return;
  let keys=majorFilterKeys();
  if(CURRENT_DOMAIN==='multi'){   // 组合范围：只列所选领域里范围内的专业（领域没选就先不列）
    const dom=acCurDomain(), ok=new Set(dom?scopeMajorsIn(dom):[]);
    if(dom&&scopeHasDomain(dom)) Object.keys(MAJOR_GROUPS).forEach(g=>{ if(groupDomain(g)===dom||groupMajors(g).some(m=>MAJOR_DOMAIN[m]===dom)) ok.add(g); });
    keys=keys.filter(k=>ok.has(k));
  }
  const keep=new Set(acGetMajors());
  box.innerHTML=(CURRENT_DOMAIN==='multi'&&!keys.length?`<span style="font-size:11px;color:var(--text-3)">${acCurDomain()?'这个领域里没有可选的专业':'先选择领域'}</span>`:'')+keys.map(m=>
    `<label style="display:flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;white-space:nowrap"><input type="checkbox" value="${m}" ${keep.has(m)?'checked':''} onchange="acArtUI()" style="accent-color:var(--accent)">${majorLabel(m)}</label>`
  ).join('');
}

function acGetMajors(){
  return [...document.querySelectorAll('#ac_major_checkboxes input:checked')].map(cb=>cb.value);
}

function acSetMajors(majors){
  document.querySelectorAll('#ac_major_checkboxes input').forEach(cb=>{
    cb.checked=majors.includes(cb.value);
  });
}

function toggleAcDetails(show){
  document.getElementById('ac_details_section').style.display=show?'':'none';
  acAssignEnsure();
  if(show&&acPhase===1) acFrameApply();
}

// 新增一行的回数 = 现有正常行里最大的回数 + 1（休讲行不算，避免跳号）
function acNextNum(){
  const nums=acGetRows().filter(r=>!(r.num==='休讲'||r.title==='休讲')).map(r=>parseInt(r.num)).filter(n=>!isNaN(n));
  return nums.length?Math.max(...nums)+1:1;
}

function acPasteImport(){
  const raw=document.getElementById('ac_paste_input').value.trim();
  if(!raw){alert('请先粘贴数据');return}
  // handle Windows \r\n and Mac \r line endings
  const lines=raw.replace(/\r\n/g,'\n').replace(/\r/g,'\n').split('\n').filter(l=>l.trim());
  if(!lines.length) return;

  // 如果表格是空的或只有提示行，先同步行数
  const tbody=document.getElementById('ac_details_body');
  const hasRealRows=tbody.querySelectorAll('tr input').length>0;
  if(!hasRealRows&&acPhase===1) acFrameApply();

  // 再次获取行（同步后）
  lines.forEach((line,i)=>{
    const parts=line.split('\t');
    const title=(parts[0]||'').trim();
    const teacher=(parts[1]||'').trim();
    const rows=document.querySelectorAll('#ac_details_body tr');
    if(rows[i]){
      const inputs=rows[i].querySelectorAll('input');
      // input 顺序：[0]回数 [1]日期 [2]时间 [3]标题 [4]老师 —— 只改标题和老师
      if(inputs[3]&&title) inputs[3].value=title;
      if(inputs[4]&&teacher) inputs[4].value=teacher;
    } else {
      acAddRow({num:i+1,title,teacher});
    }
  });
  document.getElementById('ac_paste_input').value='';
  document.getElementById('ac_paste_area').style.display='none';
  // 给个确认提示
  const count=lines.length;
  const hint=document.createElement('div');
  hint.style.cssText='font-size:11px;color:var(--ok);margin-top:4px';
  hint.textContent=`✓ 已导入 ${count} 行`;
  const btn=document.querySelector('#ac_details_section .btn-outline:last-child');
  btn?.parentNode?.insertBefore(hint,btn);
  setTimeout(()=>hint.remove(),2500);
}

// ── 第二步的小工具：按周几 / 回数分配老师（只改表格里的老师，日期、时间、单回名称都不动，按保存才写入）──
function acAssignEnsure(){
  const sec=document.getElementById('ac_details_section');
  if(!sec||document.getElementById('ac_assign_btn')) return;
  const btns=document.getElementById('ac_details_btns');   // 按 id 取：说明行、标题行怎么增减都不影响
  if(!btns) return;
  const b=document.createElement('button');
  b.type='button'; b.id='ac_assign_btn'; b.className='btn btn-outline btn-sm';
  b.textContent='按周几 / 回数分配老师'; b.onclick=acAssignToggle;
  btns.insertBefore(b,btns.firstChild);
  const p=document.createElement('div');
  p.id='ac_assign_panel'; p.style.cssText='display:none;margin-bottom:8px;background:var(--bg);border:1px solid var(--border);border-radius:3px;padding:10px';
  const inp='font-size:11px;padding:5px 6px;border:1px solid var(--border);border-radius:2px;background:var(--surface);font-family:inherit';
  p.innerHTML=`<div style="font-size:11px;color:var(--text-2);margin-bottom:6px">选周几（可多选），或填第几回到第几回，再选老师点「套用」。休讲的行不动；可连续套用几次（如周二 A、周五 B）。按保存才写入。</div>
    <div id="ac_assign_wd" style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px">${AC_WD_LABELS.map(w=>`<span class="filter-chip" data-wd="${w}" onclick="this.classList.toggle('active')">${w}</span>`).join('')}</div>
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:11px">
      第 <input id="ac_assign_from" type="number" min="1" style="${inp};width:56px"> 回到第 <input id="ac_assign_to" type="number" min="1" style="${inp};width:56px"> 回
      老师 <input id="ac_assign_teacher" list="ac_assign_teacher_list" placeholder="选择或输入老师" style="${inp};width:140px"><datalist id="ac_assign_teacher_list"></datalist>
      <button type="button" class="btn btn-primary btn-sm" onclick="acAssignApply()">套用</button>
    </div>`;
  sec.insertBefore(p,document.getElementById('ac_text_area'));
}
function acAssignToggle(){
  const p=document.getElementById('ac_assign_panel');
  const open=p.style.display==='none';
  p.style.display=open?'block':'none';
  if(open) document.getElementById('ac_assign_teacher_list').innerHTML=acTeacherNames(document.getElementById('ac_teacher').value).map(n=>`<option value="${escTM(n)}">`).join('');
}
function acAssignApply(){
  const teacher=document.getElementById('ac_assign_teacher').value.trim();
  const wds=[...document.querySelectorAll('#ac_assign_wd .filter-chip.active')].map(c=>c.dataset.wd);
  const from=parseInt(document.getElementById('ac_assign_from').value)||0, to=parseInt(document.getElementById('ac_assign_to').value)||0;
  if(!teacher){ alert('请选择或输入老师'); return; }
  if(!wds.length&&!from&&!to){ alert('请选择周几，或填写第几回到第几回'); return; }
  let n=0;
  document.querySelectorAll('#ac_details_body tr').forEach(tr=>{
    const ins=tr.querySelectorAll('input');
    if(ins.length<5) return;
    const num=ins[0].value.trim(), title=ins[3].value.trim();
    if(num==='休讲'||title==='休讲') return;
    if(wds.length){
      if(!ins[1].value) return;
      if(!wds.includes(AC_WD_LABELS[(new Date(ins[1].value+'T12:00:00').getDay()+6)%7])) return;
    }
    if(from||to){
      const k=parseInt(num);
      if(isNaN(k)||(from&&k<from)||(to&&k>to)) return;
    }
    ins[4].value=teacher; n++;
  });
  alert(n?`已把 ${n} 回的老师改成「${teacher}」，按保存才写入`:'没有符合条件的行');
}

function acAddRow(data){
  const tbody=document.getElementById('ac_details_body');
  const rowNum=data?.num??acNextNum();
  const tr=document.createElement('tr');
  tr.dataset.id=data?.id||'';
  if(data?.dframe) tr.dataset.dframe='1';     // 日期是按框架排出来的（没手动改过）
  if(data?.tfollow) tr.dataset.tfollow='1';   // 时间跟着课程时间
  if(data?.manual) tr.dataset.manual='1';     // 日期 / 时间手动改过：之后按框架重排前要先确认
  tr.innerHTML=`
    <td style="width:64px"><input value="${rowNum}" placeholder="第几回" style="font-size:11px;padding:5px 6px;border:1px solid var(--border);border-radius:2px;width:100%;background:var(--bg);text-align:center;font-family:'DM Mono',monospace"></td>
    <td style="width:120px"><input type="date" value="${data?.date||''}" onchange="var r=this.closest('tr');r.dataset.manual='1';r.dataset.dframe=''" style="font-size:11px;padding:5px 6px;border:1px solid var(--border);border-radius:2px;width:100%;background:var(--bg)"></td>
    <td style="width:150px"><input value="${data?.time_range||''}" oninput="var r=this.closest('tr');r.dataset.tfollow='';r.dataset.manual='1'" placeholder="时间（多段用 / 分隔）" title="同一天多个时间段用 / 分隔，例：14:00-17:00/18:00-21:00" style="font-size:11px;padding:5px 6px;border:1px solid var(--border);border-radius:2px;width:100%;background:var(--bg);font-family:'DM Mono',monospace"></td>
    <td><input value="${data?.title||''}" placeholder="单回名称（可留空，也可填「休讲」）" style="font-size:11px;padding:5px 8px;border:1px solid var(--border);border-radius:2px;width:100%;background:var(--bg);font-family:'DM Mono',monospace"></td>
    <td><input value="${data?.teacher||''}" placeholder="任课老师（可留空）" style="font-size:11px;padding:5px 8px;border:1px solid var(--border);border-radius:2px;width:100%;background:var(--bg);font-family:'DM Mono',monospace"></td>
    <td><button class="btn-ghost" onclick="this.closest('tr').remove()">✕</button></td>`;
  tbody.appendChild(tr);
}

// 周几多选 chip：读取点亮的（返回"周二,周四"），设置（按已有值点亮）
function acGetWeekdayChips(){
  return [...document.querySelectorAll('#ac_weekday_chips .filter-chip.active')].map(c=>c.dataset.wd).join(',');
}
function acSetWeekdayChips(str){
  const set=new Set(parseWeekdays(str)); // 兼容"周二,周四"/"2,4"/中文等各种格式
  document.querySelectorAll('#ac_weekday_chips .filter-chip').forEach(c=>{
    const wdNum=parseWeekdays(c.dataset.wd)[0]; // 该chip对应的数字(周日=0)
    c.classList.toggle('active', set.has(wdNum));
  });
}
// ── 改课程上课时间：今天以后、跟旧课程时间一样的单回跟着改；休讲 / 单独调整过的保留 ──
function acToday(){ const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function acSpanEq(x,y){ const p=timeRangesSpan(x||''),q=timeRangesSpan(y||''); return p.start===q.start&&p.end===q.end; }
// 返回：'past' 已上过 | 'follow' 跟着改 | 'keep' 保留（休讲 / 单独调整过）| 'same' 时间本来就一样（只用于 oldTime 为 null 的对齐按钮）
// s=库里的这一回（可为空：新增行）；date=表里当前日期；curTime=表里当前时间；oldTime=旧课程时间（未知传 null）；newTime=新课程时间
function acTimeKind(s, date, curTime, oldTime, newTime, today, cancelledNow){
  if(date<today) return 'past';
  if(cancelledNow||(s&&s.is_cancelled)) return 'keep';
  if(s&&(s.orig_time_range||s.orig_date)) return 'keep';
  if(s&&date!==s.session_date) return 'keep';
  if(oldTime===null) return acSpanEq(curTime,newTime)?'same':'follow';
  return acSpanEq(curTime||oldTime,oldTime)?'follow':'keep';
}
function acTimeLabel(s,r){ const n=(s&&s.session_number)||r.num; const md=r.date?`${+r.date.slice(5,7)}/${+r.date.slice(8,10)}`:''; return {n,md}; }
function acKeepText(s,r,cancelled){ const {n,md}=acTimeLabel(s,r); return cancelled?`第 ${n} 回 ${md}（休讲）`:`第 ${n} 回 ${md} ${r.time_range||(s&&s.time_range)||''}`.trim(); }
// 页面上方一条提示，不自动消失
function acShowNotice(text){
  const mc=document.getElementById('mainContent'); if(!mc) return;
  const old=document.getElementById('ac_time_notice'); if(old) old.remove();
  const d=document.createElement('div');
  d.id='ac_time_notice';
  d.style.cssText='background:#fff8e6;border:1px solid #e8d49a;color:#6b5412;border-radius:3px;padding:8px 12px;margin-bottom:10px;font-size:12px;line-height:1.7;display:flex;gap:10px;align-items:flex-start';
  const t=document.createElement('div'); t.style.flex='1'; t.textContent=text;
  const x=document.createElement('button'); x.type='button'; x.textContent='×'; x.style.cssText='background:none;border:none;cursor:pointer;font-size:16px;line-height:1;color:inherit'; x.onclick=()=>d.remove();
  d.appendChild(t); d.appendChild(x);
  mc.insertBefore(d,mc.firstChild);
}
// 编辑弹窗里改了课程上课时间：跟着改的单回当场换成新时间，保留的标橙色小字
function acTimeLive(){
  if(acPhase===1){ acFrameApply(); return; }   // 还没开课：单回时间全跟着课程时间
  acTimeLive2(); acPhaseAlerts();
}
function acTimeLive2(){
  const cid=acVal('ac_editing_id'); const c=cid?cachedCourses.find(x=>x.id===cid):null; if(!c) return;
  const oldT=c.time_range||'', newT=normalizeTimeRanges(acVal('ac_time_range')), today=acToday();
  document.querySelectorAll('#ac_details_body tr').forEach(tr=>{
    const inp=tr.querySelectorAll('input'); const id=tr.dataset.id; const s=id?cachedSessions.find(x=>x.id===id):null;
    tr.querySelectorAll('.ac-tnote').forEach(n=>n.remove());
    if(!s||!inp[2]) return;
    const managed=tr.dataset.tfollow==='1'||acSpanEq(inp[2].value,s.time_range||oldT);
    const cancelledNow=inp[0].value.trim()==='休讲'||inp[3].value.trim()==='休讲';
    const k=acTimeKind(s,inp[1].value,s.time_range||'',oldT,newT,today,cancelledNow);
    const note=(txt,color)=>{ const d=document.createElement('div'); d.className='ac-tnote'; d.style.cssText='font-size:10px;margin-top:2px;color:'+color; d.textContent=txt; inp[2].parentNode.appendChild(d); };
    if(newT&&!acSpanEq(oldT,newT)){
      if(k==='follow'&&managed){ inp[2].value=newT; tr.dataset.tfollow='1'; inp[2].style.background='#f0f0ee'; note('跟课程时间','#888'); }
      else if(k==='keep'){ note('单独调整过，不跟着改','#d97706'); }
    } else if(tr.dataset.tfollow==='1'){ inp[2].value=s.time_range||''; tr.dataset.tfollow=''; inp[2].style.background=''; }
  });
}
// 按钮「单回时间对齐课程时间」：今天以后、没单独调整过、时间跟课程不一样的回次改成课程时间（先确认；按保存才写入）
function acAlignTimes(){
  const newT=normalizeTimeRanges(acVal('ac_time_range'));
  if(!newT){ alert('请先填上课时间'); return; }
  const today=acToday(), fol=[], keep=[];
  document.querySelectorAll('#ac_details_body tr').forEach(tr=>{
    const inp=tr.querySelectorAll('input'); if(!inp[2]) return;
    const s=tr.dataset.id?cachedSessions.find(x=>x.id===tr.dataset.id):null;
    const r={ num:inp[0].value.trim(), date:inp[1].value, time_range:normalizeTimeRanges(inp[2].value) };
    const cancelledNow=r.num==='休讲'||inp[3].value.trim()==='休讲';
    const k=acTimeKind(s,r.date,r.time_range,null,newT,today,cancelledNow);
    if(k==='follow') fol.push({tr,inp,s,r});
    else if(k==='keep') keep.push(acKeepText(s,r,cancelledNow));
  });
  if(!fol.length&&!keep.length){ alert('今天以后的回次，时间都已经是 '+newT+'，不用改'); return; }
  if(!fol.length){ alert('没有需要改的回次。\n以下回次单独调整过 / 休讲，保留原样：\n'+keep.join('、')); return; }
  const txt=`将以下 ${fol.length} 回改成 ${newT}：\n`+fol.map(f=>`${acKeepText(f.s,f.r,false).replace(/ \S*$/,'')}（${f.r.time_range||'空'}）`).join('、')
    +(keep.length?`\n\n以下 ${keep.length} 回单独调整过 / 休讲，保留原样：\n`+keep.join('、'):'')+'\n\n已上过的回次不动。确定吗？（按保存才写入）';
  if(!confirm(txt)) return;
  fol.forEach(f=>{ f.inp[2].value=newT; f.tr.dataset.tfollow='1'; });
  alert(`已把 ${fol.length} 回的时间改成 ${newT}，请核对后点保存写入。`);
  acPhaseAlerts();
}
// ── 课程的两个阶段（打开编辑弹窗时判断一次）──
//   阶段一「还没开课」：所有单回都在今天以后，没有休讲、没有单独调整过 → 单回完全跟着框架（第一回日期 / 星期 / 时间 / 回数 / 假期豁免）自动排
//   阶段二「已经开课」：其他情况 → 框架不再整体重排已有单回，有情况只提示
let acPhase=1, acPhaseFirst='', acFrameTimer=null, acP2Timer=null;
function acPhaseInit(c){
  acPhase=1; acPhaseFirst='';
  if(!c) return;
  const today=acToday(), ss=cachedSessions.filter(s=>s.course_id===c.id);
  if(ss.every(s=>s.session_date>=today&&!s.is_cancelled&&!s.orig_date&&!s.orig_time_range)) return;
  acPhase=2;
  const f=ss.slice().sort((a,b)=>(a.session_date||'').localeCompare(b.session_date||''))[0];
  if(f) acPhaseFirst=`第 ${f.session_number||1} 回 ${+f.session_date.slice(5,7)}/${+f.session_date.slice(8,10)}`;
}
function acPhaseRender(){
  const note=document.getElementById('ac_phase_note');
  if(note) note.textContent=acPhase===1
    ?'还没开课：单回跟着上面的第一回日期、星期、时间、回数自动排，改上面就行。'
    :`已经开课（${acPhaseFirst}）：上面的设置不会重排已有单回。改某一回请直接在下面改，或在课程安排里用「休讲调整」。`;
  const rb=document.getElementById('ac_replan_btn'); if(rb) rb.style.display=acPhase===2?'':'none';
  const h=document.getElementById('ac_p2_hint'); if(h){ h.style.display='none'; h.textContent=''; }
  const box=document.getElementById('ac_phase_alerts'); if(box) box.innerHTML='';
  acPhaseAlerts();
}
function acP2Hint(text){ const h=document.getElementById('ac_p2_hint'); if(!h) return; h.textContent=text; h.style.display=text?'':'none'; }
// 提示区里按 key 放一条：html 为空就删掉
function acAlertSet(key,html,color){
  const box=document.getElementById('ac_phase_alerts'); if(!box) return;
  let d=box.querySelector(`[data-k="${key}"]`);
  if(!html){ if(d) d.remove(); return; }
  if(!d){ d=document.createElement('div'); d.dataset.k=key; box.appendChild(d); }
  d.style.cssText='background:'+(color==='orange'?'#fff1e0;border:1px solid #f0c48a;color:#8a4b0a':'#fff8e6;border:1px solid #e8d49a;color:#6b5412')+';border-radius:3px;padding:7px 10px;margin-bottom:6px;font-size:12px;line-height:1.8';
  d.innerHTML=html;
}
const AC_CHIP='style="cursor:pointer;font-size:11px;padding:2px 10px;margin-left:6px"';
// 已开课：对齐时间 / 碰到假期的黄色提示（按表格里现在的内容算）
function acPhaseAlerts(){
  if(acPhase!==2){ acAlertSet('align',''); acAlertSet('holiday',''); return; }
  const c=acEditingCourse(); if(!c) return;
  const today=acToday(), newT=normalizeTimeRanges(acVal('ac_time_range'));
  const diff=[], hol=[];
  document.querySelectorAll('#ac_details_body tr').forEach(tr=>{
    const inp=tr.querySelectorAll('input'); if(!inp[2]) return;
    const s=tr.dataset.id?cachedSessions.find(x=>x.id===tr.dataset.id):null; if(!s) return;
    const r={ num:inp[0].value.trim(), date:inp[1].value, time_range:normalizeTimeRanges(inp[2].value) };
    const off=r.num==='休讲'||inp[3].value.trim()==='休讲';
    if(off||s.is_cancelled||!r.date||r.date<today) return;
    const {n,md}=acTimeLabel(s,r);
    if(newT&&r.time_range&&acTimeKind(s,r.date,r.time_range,null,newT,today,false)==='follow') diff.push(`第 ${n} 回 ${md}`);
    const h=holidayOn(r.date);
    if(h&&!acExcept.has(r.date)) hol.push({ id:s.id, n, date:r.date, label:h.label||'假期' });
  });
  acAlertSet('align',diff.length?`有 ${diff.length} 回时间跟课程时间（${escTM(newT)}）不一样：${escTM(diff.join('、'))}。<span class="filter-chip" ${AC_CHIP} onclick="acAlignTimes()">对齐到课程时间</span>`:'');
  acAlertSet('holiday',hol.length?`<div style="font-weight:600">以下回次碰到了假期：</div>`+hol.map(h=>`<div>第 ${h.n} 回 ${ccMD(h.date)}（周${CC_WD[new Date(h.date+'T12:00:00').getDay()]}）${escTM(h.label)}
      <span class="filter-chip" ${AC_CHIP} onclick="acHolResolve('${h.id}','shift')">休讲顺延</span><span class="filter-chip" ${AC_CHIP} onclick="acHolResolve('${h.id}','move')">改到别的日期</span><span class="filter-chip" ${AC_CHIP} onclick="acHolResolve('${h.id}','except','${h.date}')">照常上课</span></div>`).join(''):'');
}
function acHolResolve(id,how,date){
  if(how==='except'){ acExcept.add(date); acRangeRefresh(); acPhaseAlerts(); acP2ExceptNote(date); return; }
  closeModal('addCourseModal');
  openReschedule(id,how==='move'?'move':undefined);
}
// 已开课：点「照常上课」只记豁免，不重排；那天本来没有单回就提示
function acP2ExceptNote(d){
  const has=[...document.querySelectorAll('#ac_details_body tr')].some(tr=>{ const i=tr.querySelectorAll('input'); return i[1]&&i[1].value===d&&i[0].value.trim()!=='休讲'&&i[3].value.trim()!=='休讲'; });
  acAlertSet('except',acExcept.has(d)&&!has?'已经开课，豁免不会自动把课加回来。需要的话在单回明细里加一回或改日期。':'','orange');
  acAlertSet('exceptReplan',acExcept.has(d)?`已记下 ${ccMD(d)} 照常上课，已有的单回不会自动重排。<span class="filter-chip" ${AC_CHIP} onclick="rpFormOpen()">↻ 按当前设定重排今天以后的回次</span>`:'','orange');
}
// 课程安排卡片上的小字：今天以后、没休讲、碰到全局假期又没豁免的回次
function acHolidayWarnLine(course,sessions){
  const today=acToday(), ex=new Set((course.holiday_except||'').split(',').map(x=>x.trim()).filter(Boolean));
  const hits=sessions.filter(s=>!s.is_cancelled&&s.session_date>=today&&!ex.has(s.session_date)).map(s=>({s,h:holidayOn(s.session_date)})).filter(x=>x.h);
  if(!hits.length) return '';
  const txt=hits.slice(0,3).map(x=>`第 ${x.s.session_number||'?'} 回 ${ccMD(x.s.session_date)} 碰到假期（${x.h.label||'假期'}）`).join('；')+(hits.length>3?`…等 ${hits.length} 回`:'');
  return `<div onclick="openAddCourseModal('${course.id}')" title="点击打开编辑处理" style="cursor:pointer;font-size:11px;color:#8a4b0a;background:#fff1e0;border-top:1px solid #f0c48a;padding:3px 12px">⚠ ${escTM(txt)}</div>`;
}

// 框架（第一回日期 / 星期 / 时间 / 回数 / 假期豁免）变了：先更新回数 / 最后一回日期 / 假期列表，再按阶段处理
function acFrameChanged(which,d){
  acRangeRefresh();
  if(acPhase===2){
    if(which==='first'||which==='wd') acP2Hint('已经开课，单回不会跟着重排。要改以后的上课日，请在下面单回明细里逐回改，或在课程安排里用「休讲调整」。');
    else if(which==='except') acP2ExceptNote(d);
    acPhaseAlerts(); return;
  }
  clearTimeout(acFrameTimer);
  if(which==='total'||which==='last') acFrameTimer=setTimeout(acFrameApply,600);   // 打字过程中稍等一下
  else acFrameApply();
}
// 阶段一：按框架重新生成单回表（只改表格，按「保存」才写库）。已有行的 id / 标题 / 老师按顺序保留
function acFrameApply(){
  if(acPhase!==1||acMode()==='month') return;
  if(!document.getElementById('ac_has_details').checked) return;
  const tbody=document.getElementById('ac_details_body'); if(!tbody) return;
  const f=acFrame(), total=parseInt(acVal('ac_total'))||0, last=acVal('ac_last_date');
  if(!f.first_session_date||!f.weekdays||(!total&&!last)){
    if(!tbody.querySelector('tr input')) tbody.innerHTML='<tr><td colspan="6" style="text-align:center;padding:12px;color:var(--text-3);font-size:11px">请先填第一回日期、星期和回数，这里会自动排出每一回</td></tr>';
    return;
  }
  const sc=courseScan(f,total?{total}:{last});
  if(!sc.dates.length||(total&&sc.dates.length<total)) return;   // 排不出来：上面已经有红字提示
  const old=acGetRows().filter(r=>r.id||r.date||r.title||r.teacher||r.time_range);
  const isOff=r=>r.num==='休讲'||r.title==='休讲';
  const act=old.filter(r=>!isOff(r)), off=old.filter(isOff);
  if(old.some(r=>r.manual)&&!confirm('下面单回有手动改过的日期 / 时间，按新设置重排会覆盖，确定吗？')) return;
  const newT=normalizeTimeRanges(acVal('ac_time_range')), teacher=acSingleTeacher(acVal('ac_teacher'));
  const rows=sc.dates.map((d,i)=>{ const o=act[i]; return { id:o?o.id:'', num:String(i+1), date:d, time_range:newT||(o?o.time_range:''), title:o?o.title:'', teacher:o?o.teacher:teacher, dframe:true, tfollow:!!newT }; });
  off.forEach(o=>rows.push({ id:o.id, num:o.num, date:o.date, time_range:o.time_range, title:o.title, teacher:o.teacher }));
  acSetRowsFromData(rows);
}
// 阶段二：改回数。加 = 在末尾按星期往后补（跳过假期）；减 = 从末尾删，只删今天以后的，遇到已上过的就停
function acP2TotalSchedule(){ clearTimeout(acP2Timer); acP2Timer=setTimeout(acP2Total,600); }
function acP2Total(){
  const totalEl=document.getElementById('ac_total'), want=parseInt(totalEl.value)||0; if(want<1) return;
  const isOff=tr=>{ const i=tr.querySelectorAll('input'); return i[0].value.trim()==='休讲'||i[3].value.trim()==='休讲'; };
  const real=[...document.querySelectorAll('#ac_details_body tr')].filter(tr=>tr.querySelector('input')&&!isOff(tr));
  const cur=real.length, dateOf=tr=>tr.querySelectorAll('input')[1].value;
  if(want===cur){ acAlertSet('count',''); return; }
  if(want>cur){
    const f=acFrame(); if(!f.weekdays){ alert('请先选星期，才能往后补回次'); totalEl.value=cur; return; }
    const lastDate=real.map(dateOf).filter(Boolean).sort().pop()||f.first_session_date;
    if(!lastDate){ alert('请先填第一回日期'); totalEl.value=cur; return; }
    const need=want-cur, sc=courseScan(Object.assign({},f,{first_session_date:acNextDay(lastDate)}),{total:need});
    if(sc.dates.length<need){ alert(`按这个星期只能往后补出 ${sc.dates.length} 回（需要 ${need} 回），请检查星期`); totalEl.value=cur; return; }
    const newT=normalizeTimeRanges(acVal('ac_time_range')), teacher=acSingleTeacher(acVal('ac_teacher'));
    sc.dates.forEach(d=>acAddRow({ num:acNextNum(), date:d, time_range:newT, title:'', teacher }));
    acAlertSet('count',`已在末尾补 ${need} 回：${sc.dates.map(d=>`${ccMD(d)}（${CC_WD[new Date(d+'T12:00:00').getDay()]}）`).join('、')}，请核对后保存`,'orange');
  } else {
    const today=acToday(), order=real.slice().sort((a,b)=>dateOf(b).localeCompare(dateOf(a)));
    let n=cur, blocked=null;
    for(const tr of order){ if(n<=want) break; const d=dateOf(tr); if(d&&d<today){ blocked=tr; break; } tr.remove(); n--; }
    if(blocked){
      totalEl.value=n;
      acAlertSet('count',`第 ${blocked.querySelectorAll('input')[0].value.trim()} 回已经上过，不能删。回数最少是 ${n}`,'orange');
    } else acAlertSet('count',`已从末尾删掉 ${cur-n} 回，请核对后保存`,'orange');
  }
  const ds=[...document.querySelectorAll('#ac_details_body tr')].filter(tr=>tr.querySelector('input')&&!isOff(tr)).map(dateOf).filter(Boolean).sort();
  document.getElementById('ac_last_date').value=ds[ds.length-1]||'';
  acRangeRefresh(); acPhaseAlerts();
}
function acGetRows(){
  return [...document.querySelectorAll('#ac_details_body tr')].map((tr)=>{
    const inputs=tr.querySelectorAll('input');
    return {
      id: tr.dataset.id||'',
      num: inputs[0]?.value.trim()||'',
      date: inputs[1]?.value||'',
      time_range: normalizeTimeRanges(inputs[2]?.value||''),
      title: inputs[3]?.value.trim()||'',
      teacher: inputs[4]?.value.trim()||'',
      tfollow: tr.dataset.tfollow==='1',
      dframe: tr.dataset.dframe==='1',
      manual: tr.dataset.manual==='1',
      rpclear: tr.dataset.rpclear==='1'
    };
  });
}
// 文本模式：把当前明细表格转成「回数|日期|时间|标题|老师」文本，显示文本区供批量修改
// ── 假期豁免：直接读写 courses.holiday_except（排课系统读的就是这份课程）──
function acNextDay(d){ const nd=new Date(d+'T12:00:00'); nd.setDate(nd.getDate()+1); return nd.getFullYear()+'-'+String(nd.getMonth()+1).padStart(2,'0')+'-'+String(nd.getDate()).padStart(2,'0'); }
function acHolidayDates(h){ const out=[]; let d=h.start_date, g=0; const e=h.end_date||h.start_date; while(d&&d<=e&&g++<400){ out.push(d); d=acNextDay(d); } return out; }
// ── 期数 / 校区 / 课程属性 / 回数与最后一回日期 / 假期（新建、编辑课程表单）──
let acExcept=new Set();            // 照常上课的日期（保存时写进 courses.holiday_except）
let acTotalAuto=false, acLastAuto=false;   // 回数 / 最后一回日期 是不是自动算出来的（显示「（自动）」）
let acPeriodOrig=null;             // 打开编辑时期数下拉的原状态：没动就不改库里的值
const AC_QUARTERS=['1月期','4月期','7月期','10月期'];
function acVal(id){ return (document.getElementById(id)||{}).value||''; }
function acEditingCourse(){ const id=acVal('ac_editing_id'); return id?(cachedCourses.find(c=>c.id===id)||null):null; }

// 期数：编辑时把课现在的期数放进下拉；老写法（上学期、手动指定的…）用一个「保持现状」选项，不强迫改
function acPeriodLoad(c){
  const sel=document.getElementById('ac_period'); if(!sel) return;
  const old=sel.querySelector('option[data-keep]'); if(old) old.remove();
  let v='__auto__';
  if(c){
    if(c.period_auto) v='__auto__';
    else if(c.period_override||(c.period&&!AC_QUARTERS.includes(c.period))){
      const o=document.createElement('option'); o.value='__keep__'; o.setAttribute('data-keep','1'); o.style.color='#999';
      o.textContent='保持现状：'+(c.period_override||c.period); sel.appendChild(o); v='__keep__';
    } else if(!c.period) v='__tbd__';
    else v=c.period;
  }
  sel.value=v;
  acPeriodOrig={ value:v, auto:!!(c&&c.period_auto), isNew:!c, month:null };
}
// 学部美术 / 按月排的「月份」下拉：art 时最前面多一个「自动排期」；auto = 现在选的是自动
function acMonthFill(art,keepVal){
  const mSel=document.getElementById('ac_month'); if(!mSel) return;
  const cur=keepVal!==undefined?keepVal:mSel.value;
  const first=acVal('ac_first_date');
  let months=acMonthOptions(/^\d{4}年\d+月$/.test(cur)?cur:'');
  mSel.innerHTML=(art?'<option value="__auto__">自动排期</option>':'')+months.map(x=>`<option>${x}</option>`).join('');
  if(cur&&[...mSel.options].some(o=>o.value===cur)) mSel.value=cur;
  else mSel.value=art?'__auto__':monthPeriodOf(first||new Date().toISOString().slice(0,10));
}
// 按月排时，实际生成哪个月：下拉选了具体月份就用它，选「自动排期」就看起始日所在的月
function acGenMonth(){
  const v=acVal('ac_month');
  return /^\d{4}年\d+月$/.test(v)?v:(acVal('ac_first_date')?monthPeriodOf(acVal('ac_first_date')):'');
}
// 选了「自动排期」时旁边显示算出来的期数
function acPeriodHint(){
  const h=document.getElementById('ac_period_hint'); if(!h) return;
  const art=acIsArt(), sel=art?acVal('ac_month'):acVal('ac_period');
  if(sel!=='__auto__'){ h.textContent=''; return; }
  const first=acVal('ac_first_date');
  if(!first){ h.textContent='→ 先填第一回日期'; return; }
  let last=acVal('ac_last_date');
  if(acMode()==='month'){ const m=/^(\d{4})年(\d+)月$/.exec(acGenMonth()); if(m) last=`${m[1]}-${String(m[2]).padStart(2,'0')}-28`; }
  h.textContent='→ '+autoPeriodOf(first,last)+(last?'':'（还没有最后一回日期，先按开课日期算）');
}
// 保存时期数相关的字段。没动过的老写法返回 {}（库里的值不改）
function acPeriodPatch(first,last){
  const art=acIsArt(), sel=art?acVal('ac_month'):acVal('ac_period'), o=acPeriodOrig||{isNew:true};
  if(sel==='__keep__') return {};
  if(sel==='__auto__'){
    const name=autoPeriodOf(first,last);
    return { period:/^\d{4}年\d{1,2}月$/.test(name)?stripPeriodYear(name):periodFromDate(first), period_override:name, period_auto:true };
  }
  if(sel==='__tbd__') return { period:null, period_override:null, period_auto:false };
  const unchanged=!o.isNew&&!o.auto&&sel===(art?o.month:o.value);
  if(unchanged) return { period:stripPeriodYear(sel) };
  return { period:stripPeriodYear(sel), period_override:null, period_auto:false };
}

// 课程属性：专业课 / 共通课 / 班课；已有的 VIP课程（或别的老值）编辑时多显示一个灰色旧选项，不强迫改
function acCourseTypeLoad(v){
  const sel=document.getElementById('ac_course_type'); if(!sel) return;
  const base=['专业课','共通课','班课'];
  sel.innerHTML='<option value="">请选择</option>'+base.map(x=>`<option>${x}</option>`).join('')+(v&&!base.includes(v)?`<option value="${escTM(v)}" style="color:#999">${escTM(v)}（旧）</option>`:'');
  sel.value=v||'';
}

// 校区：chips 三选一；选线上 → 授课形式「线上」，选高马 / 市谷 → 「线下＋线上」（之后可以手动改）
function acCampusLoad(raw){
  const n=campusNormalize(raw);
  document.getElementById('ac_campus').value=n||String(raw||'').trim();
  acCampusRender(!!raw&&!n?String(raw).trim():'');
}
function acCampusRender(legacyRaw){
  const cur=acVal('ac_campus');
  document.getElementById('ac_campus_chips').innerHTML=CAMPUS_OPTS.map(o=>`<div class="filter-chip${cur===o.value?' active':''}" onclick="acCampusPick('${o.value}')" style="font-size:12px;padding:5px 12px;cursor:pointer">${o.label}</div>`).join('');
  document.getElementById('ac_campus_hint').textContent=legacyRaw?`原来的校区是旧写法「${legacyRaw}」，对应不上，请重新选择（不选就保留原值）`:'';
}
function acCampusPick(v){
  document.getElementById('ac_campus').value=v;
  const o=CAMPUS_OPTS.find(x=>x.value===v); if(o) document.getElementById('ac_delivery').value=o.delivery;
  acCampusRender('');
}

// ── 回数 ⇄ 最后一回日期 ⇄ 假期（填的时候就实时算）──
function acFrame(){
  const co=acEditingCourse()||{};
  return { first_session_date:acVal('ac_first_date'), weekdays:acGetWeekdayChips(), skip_dates:co.skip_dates||'', holiday_except:[...acExcept].join(',') };
}
function acRangeInit(c){
  acExcept=new Set(((c&&c.holiday_except)||'').split(',').map(x=>x.trim()).filter(Boolean));
  acTotalAuto=false; acLastAuto=false;
  const lastEl=document.getElementById('ac_last_date');
  if(c){
    if(acPhase===2){   // 已经开课：最后一回就是单回里最晚的日期（只读）
      const ds=cachedSessions.filter(s=>s.course_id===c.id&&!s.is_cancelled).map(s=>s.session_date).sort();
      lastEl.value=ds[ds.length-1]||c.end_date||'';
    } else { lastEl.value=''; acLastAuto=true; }   // 还没开课：跟着框架自动算
  } else lastEl.value='';
  lastEl.readOnly=acPhase===2;
  acRangeRefresh();
}
function acRangeInput(which){
  const totalEl=document.getElementById('ac_total'), lastEl=document.getElementById('ac_last_date');
  if(which==='total'){ acTotalAuto=false; if(!totalEl.value&&acLastAuto){ lastEl.value=''; acLastAuto=false; } }
  else { acLastAuto=false; if(!lastEl.value&&acTotalAuto){ totalEl.value=''; acTotalAuto=false; } }
  if(acPhase===2){ acRangeRefresh(); if(which==='total') acP2TotalSchedule(); return; }
  acFrameChanged(which);
}
function acToggleExcept(d){
  if(acExcept.has(d)) acExcept.delete(d); else acExcept.add(d);
  // 两个都是手填的：以回数为准，最后一回日期跟着重算
  if(!acTotalAuto&&!acLastAuto&&acVal('ac_total')&&acVal('ac_last_date')) acLastAuto=true;
  acFrameChanged('except',d);
}
function acRangeRefresh(){
  const totalEl=document.getElementById('ac_total'), lastEl=document.getElementById('ac_last_date');
  const msg=document.getElementById('ac_range_msg'), hol=document.getElementById('ac_holiday_except');
  if(!totalEl||!lastEl||!msg||!hol) return;
  const setAuto=()=>{ document.getElementById('ac_total_auto').textContent=acTotalAuto?'（自动）':''; document.getElementById('ac_last_auto').textContent=acPhase===2?'（已开课，按单回明细）':acLastAuto?'（自动）':''; };
  msg.textContent=''; msg.style.color='';
  const f=acFrame(), details=acPhase===2, month=acMode()==='month';
  document.getElementById('ac_holiday_box').style.display=month?'none':'';
  document.getElementById('ac_last_box').style.display=month?'none':'';
  if(month){ setAuto(); acPeriodHint(); return; }
  if(!f.first_session_date||!f.weekdays){
    hol.innerHTML='<span style="font-size:11px;color:var(--text-3)">先填第一回日期和星期，这里会列出这期间碰到的假期</span>';
    setAuto(); acPeriodHint(); return;
  }
  let total=parseInt(totalEl.value)||0, last=lastEl.value, hits=[];
  if(details){
    hits=courseScan(f,{last:last||undefined,total:last?0:total}).hits;
  } else if(total&&!acTotalAuto&&(!last||acLastAuto)){
    const r=courseScan(f,{total});
    hits=r.hits;
    if(r.dates.length<total){ lastEl.value=''; msg.style.color='#b33'; msg.textContent=`按这个星期只排出 ${r.dates.length} 回（需要 ${total} 回），请检查星期`; acLastAuto=false; }
    else { lastEl.value=r.dates[total-1]; acLastAuto=true; }
  } else if(last&&(!total||acTotalAuto)){
    if(last<f.first_session_date){ msg.style.color='#b33'; msg.textContent='最后一回日期不能早于第一回日期'; }
    else { const r=courseScan(f,{last}); hits=r.hits; totalEl.value=r.dates.length||''; acTotalAuto=true;
      if(!r.dates.length){ msg.style.color='#b33'; msg.textContent='这段时间按星期排不出课'; } }
  } else if(total&&last){
    if(last<f.first_session_date){ msg.style.color='#b33'; msg.textContent='最后一回日期不能早于第一回日期'; }
    else { const r=courseScan(f,{last}); hits=r.hits;
      if(r.dates.length!==total){ msg.style.color='#b33'; msg.textContent=`按星期、跳过假期，这段时间是 ${r.dates.length} 回，你填的是 ${total} 回，请改一个`; } }
  } else {
    hits=[];
  }
  hol.innerHTML=courseHitsHtml(hits,'acToggleExcept');
  setAuto(); acPeriodHint();
}
// 保存前校验回数 / 最后一回日期；通过返回 {total,last}，不通过弹窗并返回 null
function acRangeCheck(){
  const f=acFrame(); let total=parseInt(acVal('ac_total'))||0, last=acVal('ac_last_date');
  if(!total&&!last){ alert('「课程回数」和「最后一回日期」至少填一个'); return null; }
  if(last&&last<f.first_session_date){ alert('最后一回日期不能早于第一回日期'); return null; }
  const r=courseScan(f,total&&!last?{total}:{last});
  if(!r.dates.length){ alert('按这个星期、第一回日期排不出课，请检查'); return null; }
  if(total&&last&&!acTotalAuto&&!acLastAuto&&r.dates.length!==total){ alert(`按星期、跳过假期，这段时间是 ${r.dates.length} 回，你填的是 ${total} 回，请改一个`); return null; }
  if(total&&r.dates.length<total){ alert(`按这个星期只排出 ${r.dates.length} 回（需要 ${total} 回），请检查星期`); return null; }
  return { total:total&&!last?total:r.dates.length, last:r.dates[r.dates.length-1], dates:r.dates };
}
function acRenderHolidayExcept(){ acRangeRefresh(); }
function acToggleTextMode(){
  const area=document.getElementById('ac_text_area');
  if(!area) return;
  if(area.style.display==='none'){
    const rows=acGetRows();
    document.getElementById('ac_text_input').value =
      rows.map(r=>[r.num,r.date,r.time_range,r.title,r.teacher].join('\t')).join('\n');
    area.style.display='block';
  } else {
    area.style.display='none';
  }
}
// 应用文本：解析每行「回数|日期|时间|标题|老师」回明细表格（保留原行的 id/作业绑定按回数对应）
// 把各种日期写法规整成 YYYY-MM-DD（<input type=date> 只认这个格式）
// 兼容：2026-07-16 / 2026/7/16 / 2026.7.16 / 2026年7月16日 等
function normalizeDateStr(s){
  s=String(s||'').trim();
  if(!s) return '';
  const m=s.match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if(m){
    const y=m[1], mo=String(m[2]).padStart(2,'0'), d=String(m[3]).padStart(2,'0');
    return `${y}-${mo}-${d}`;
  }
  return s; // 认不出就原样（若已是标准格式则前面已匹配）
}
function acApplyTextMode(){
  const text=document.getElementById('ac_text_input').value;
  const oldRows=acGetRows();
  const lines=text.split('\n').map(l=>l.replace(/\r$/,'')).filter(l=>l.trim());
  const maxCols=Math.max(...lines.map(l=>l.split('\t').length),1);
  const usedIds=new Set();   // 一个旧行的 id 只能给一条新行，避免两行保存到同一个单回、前一行被覆盖
  const newRows=lines.map((l,i)=>{
    const p=l.split('\t').map(x=>x.trim());
    // 简略格式(<=3列)：按行序对应旧行，只改标题/老师，日期时间回数全保留
    if(maxCols<=3){
      const prev=oldRows[i]||{};
      return {
        id: prev.id||'', num: prev.num||String(i+1),
        date: prev.date||'', time_range: prev.time_range||'',
        title: (p[0]!==undefined&&p[0]!=='')?p[0]:(prev.title||''),
        teacher: (p[1]!==undefined&&p[1]!=='')?p[1]:(prev.teacher||'')
      };
    }
    // 完整格式(回数|日期|时间|标题|老师)：每列为空则保留原值，不覆盖
    // 按回数找旧行；找不到、或者那个旧行的 id 已经给了别的行 → 当作新行（id 留空，保存时新建）
    const num=p[0]||String(i+1);
    const hit=oldRows.find(r=>String(r.num)===String(num)&&!(r.id&&usedIds.has(r.id)));
    const prev=hit||{};
    if(prev.id) usedIds.add(prev.id);
    return {
      id: prev.id||'', num,
      date: (p[1]&&p[1].trim())?normalizeDateStr(p[1]):(prev.date||''),
      time_range: (p[2]&&p[2].trim())?p[2]:(prev.time_range||''),
      title: p[3]!==undefined?p[3]:(prev.title||''),
      teacher: p[4]!==undefined?p[4]:(prev.teacher||''),
      manual: !!prev.manual||((p[1]&&p[1].trim()&&normalizeDateStr(p[1])!==prev.date)||(p[2]&&p[2].trim()&&normalizeTimeRanges(p[2])!==prev.time_range)),
      dframe: prev.dframe&&!(p[1]&&p[1].trim()&&normalizeDateStr(p[1])!==prev.date), tfollow: prev.tfollow&&!(p[2]&&p[2].trim()&&normalizeTimeRanges(p[2])!==prev.time_range)
    };
  });
  if(!newRows.length){ alert('文本为空，未应用'); return; }
  acSetRowsFromData(newRows);
  document.getElementById('ac_text_area').style.display='none';
}
// 用给定数据重建明细表格行（复用 acAddRow）
function acSetRowsFromData(rows){
  const tbody=document.getElementById('ac_details_body');
  if(!tbody) return;
  tbody.innerHTML='';
  rows.forEach(r=>acAddRow(r));
}

async function saveAddCourse(){
  if(acMode()==='month'){
    if(!document.getElementById('ac_name').value.trim()){alert('请填写课程名称');return}
    if(!acMpConvert()) return;
  }
  const name=document.getElementById('ac_name').value.trim();
  let total=parseInt(document.getElementById('ac_total').value)||0;
  let firstDate=document.getElementById('ac_first_date').value;
  let lastDate='', rng=null;
  const weekdayStr=acGetWeekdayChips();
  if(!name){alert('请填写课程名称');return}
  const artCourse=acIsArt();
  if(artCourse){
    if((document.getElementById('ac_member_mode')||{}).value==='class'&&!acClassPick.length){alert('请选择班级（学生成员按班级编入）');return}
  }
  // 开了「单回明细」的课：单回表是唯一依据——日期、时间、标题、老师、回数都以表为准；
  // 第一回日期 = 表里最早的日期，回数 = 表里的行数（不含休讲行）。没开的课照旧按框架生成课次。
  const hasDetails=document.getElementById('ac_has_details').checked;
  // 已经开课的课（阶段二）：不再按框架重排，单回表（没打开明细也一样）就是依据，改回数在表里已经加减好了
  const tableDriven=hasDetails||(acPhase===2&&!!document.getElementById('ac_editing_id').value);
  const userFirst=firstDate;
  const detailRows=tableDriven?acGetRows():[];
  if(tableDriven){
    if(!detailRows.length){ alert('单回明细不能为空，至少需要一行课次'); return; }
    for(const r of detailRows){ if(!r.date){ alert(`第「${r.num}」行缺少日期，请补全后再保存`); return; } }
    const seenIds=new Set();
    for(const r of detailRows){ if(!r.id) continue; if(seenIds.has(r.id)){ alert('单回表有重复行，请检查'); return; } seenIds.add(r.id); }
    const real=detailRows.filter(r=>!(r.num==='休讲'||r.title==='休讲'));
    var ds=(real.length?real:detailRows).map(r=>r.date).sort();
    firstDate=ds[0];
    { const _c0=acPhase===2?acEditingCourse():null;   // 已开课：第一回日期框里改了就按框里的存（课程表按这个规律画格子）
      if(_c0&&userFirst&&userFirst!==_c0.first_session_date) firstDate=userFirst; }
    total=real.length||detailRows.length;
    lastDate=ds[ds.length-1];
    if(!weekdayStr){alert('请选择星期（排课系统按星期占教室）');return}
  } else {
    if(!firstDate||!weekdayStr){alert('请填写第一回日期和星期');return}
    rng=acRangeCheck(); if(!rng) return;
    total=rng.total; lastDate=rng.last;
  }

  const majors=[...acGetMajors(),...acHiddenMajors];
  if(CURRENT_DOMAIN==='multi'){
    // 组合范围的链接：新建 / 编辑必须明确选领域；领域只开放了部分专业 / 班级时，至少要选一个范围内的专业或班级，否则保存后自己也看不到这门课
    const dom=acCurDomain();
    if(!dom){alert('请选择领域');return}
    if(!scopeHasDomain(dom)){
      const classOk=artCourse&&((document.getElementById('ac_member_mode')||{}).value||'class')==='class'&&acClassPick.some(id=>VIEW_SCOPE.classIds.includes(String(id)));
      if(!majors.some(scopeMajor)&&!classOk){alert('这个领域只开放了部分专业 / 班级，请至少选择一个专业或班级');return}
    }
  } else if(!majors.length&&!viewLockDomain()){
    // 具体领域视角下可以不选专业（领域按当前视角写入）；总览下必须选专业，才能知道课属于哪个领域
    alert('请至少选择一个专业');return
  }
  const weekdays=parseWeekdays(weekdayStr);
  // 只有没开单回明细的新课才按框架生成日期
  const dates=tableDriven?[]:rng.dates;
  const editingId=document.getElementById('ac_editing_id').value;

  const courseData={
    name,major:majors,...acPeriodPatch(firstDate,lastDate),   // 期数：自动排期写 period_override + period_auto；学部美术 period 只存月份（9月），年份由首回日期决定
    course_type:document.getElementById('ac_course_type').value,
    teacher:document.getElementById('ac_teacher').value.trim(),
    campus:document.getElementById('ac_campus').value.trim(),
    delivery:document.getElementById('ac_delivery').value,
    weekdays:weekdayStr,
    time_range:normalizeTimeRanges(document.getElementById('ac_time_range').value),
    actual_hours:parseFloat(document.getElementById('ac_actual_hours').value)||null,
    total_sessions:total,
    first_session_date:firstDate,
    start_date:firstDate, end_date:lastDate,
    holiday_except:[...acExcept].sort().join(',')||null,
    notes:document.getElementById('ac_notes').value.trim(),
    homework_enabled:document.getElementById('ac_homework_enabled').value==='true',
    hw_release_days:parseInt(document.getElementById('ac_hw_release_days').value)||null,
    meeting_url:document.getElementById('ac_meeting_url').value.trim(),
    host_key:document.getElementById('ac_host_key').value.trim(),
    needs_recording:document.getElementById('ac_recording').value==='yes',
    has_details:hasDetails,
  };
  // 每一回的老师怎么写：见 acRowTeacher（一位老师 / 多人 × 开着 / 关着单回明细 × 这次改没改老师）
  const tNames=acTeacherNames(courseData.teacher);
  const tCtx={
    single:tNames.length===1?tNames[0]:'',
    hasDetails,
    changed:!!editingId&&tNames.join('/')!==acTeacherNames(acOrigTeacher).join('/'),
  };
  // 学部美术：成员模式和班级在这里直接选（其他领域仍在「课程清理 → 学生成员」里管理）
  if(editingId){
    // 编辑：专业改到了另一个领域时，领域跟着改
    const nd=CURRENT_DOMAIN==='multi'?acCurDomain():majorDomainOf(majors), cur=cachedCourses.find(c=>c.id===editingId);
    if(nd&&(!cur||cur.domain!==nd)) courseData.domain=nd;
  } else withCourseDomain(courseData,majors);
  if(artCourse){
    courseData.member_mode=document.getElementById('ac_member_mode').value||'class';
    courseData.class_ids=courseData.member_mode==='class'?acClassPick.slice():[];
  }

  const autoFlags={ autoCount:acTotalAuto, autoLast:acLastAuto };
  const _cur0=editingId?cachedCourses.find(c=>c.id===editingId):null;
  const oldPeriodKey=_cur0?periodKeyOf(_cur0):'';
  try{
    let courseId;
    if(editingId){
      await sb(`/rest/v1/courses?id=eq.${editingId}`,'PATCH',courseData);
      const idx=cachedCourses.findIndex(c=>c.id===editingId);
      if(idx>=0) cachedCourses[idx]={...cachedCourses[idx],...courseData};
      courseId=editingId;

      // ── 编辑模式：单回明细表是唯一真相来源，按行直接覆盖更新，不再按总回数重铺日期 ──
      // 这样可以保留休讲、调课等手动调整的结果，不会被「总回数」逻辑误删
      const existing=cachedSessions.filter(s=>s.course_id===editingId);
      const existingMap={}; existing.forEach(s=>{ existingMap[s.id]=s; });
      // 记录保存前的日期（按id），保存后对比，检测单回日期变动
      const oldDateById={}; existing.forEach(s=>{ oldDateById[s.id]=s.session_date; });
      // 教室确认弹框要用：每一回保存前的日期 / 时间 / 是否休讲 / 回数
      const oldInfoById={}; existing.forEach(s=>{ oldInfoById[s.id]={ date:s.session_date, time:s.time_range||'', cancelled:!!s.is_cancelled, num:s.session_number }; });
      const oldCourseTime=_cur0?_cur0.time_range||'':'';

      // 开了单回明细：单回表是唯一依据，不再按框架重排日期（来自 acGetRows()：[{id,num,date,title,teacher}, ...]）
      let rows=detailRows;
      if(!tableDriven){
        // 还没开课、没开单回明细：按框架（第一回日期 + 星期 + 回数）排课次；已有课次按先后保留 id / 标题 / 老师，只改日期；休讲行原样保留
        const _co=cachedCourses.find(c=>c.id===editingId)||{};
        // 和排课共用同一套规则（shared/course-sessions.js）：已有回次按先后保留 id / 标题 / 老师，只改日期
        const plan=courseSessionPlan(Object.assign({},_co,{first_session_date:firstDate,weekdays:weekdayStr,total_sessions:total}),existing);
        if(plan.err){ alert(plan.err); return; }
        rows=plan.rows.map(r=>{ const e=r.src||{}; return { id:e.id||'', num:String(r.num), date:r.date, time_range:'', title:e.session_title||'', teacher:e.session_teacher||'', dframe:true }; });   // 老师在下面按 acRowTeacher 写
        existing.filter(x=>x.is_cancelled).forEach(x=>rows.push({ id:x.id, num:'休讲', date:x.session_date, time_range:x.time_range||'', title:x.cancel_reason||'休讲', teacher:x.session_teacher||'' }));
      }
      if(!rows.length){ alert('单回明细不能为空，至少需要一行课次'); return; }
      for(const r of rows){
        if(!r.date){ alert(`第「${r.num}」行缺少日期，请补全后再保存`); return; }
      }

      const rowIds=new Set(rows.filter(r=>r.id).map(r=>r.id));
      const toRemove=existing.filter(s=>!rowIds.has(s.id));

      // 检查将被删除的行是否已有出席/作业记录
      if(toRemove.length){
        const toRemoveIds=toRemove.map(s=>s.id);
        const records=await sb(`/rest/v1/session_records?session_id=in.(${toRemoveIds.map(i=>`"${i}"`).join(',')})&select=id`).catch(()=>[]);
        if(records.length){
          alert('无法保存：表格中被删除的某些课次已有出席/作业记录，不能删除。请恢复该行或先处理相关记录。');
          return;
        }
        await sb(`/rest/v1/course_sessions?id=in.(${toRemoveIds.map(i=>`"${i}"`).join(',')})`,'DELETE');
        cachedSessions=cachedSessions.filter(s=>!toRemoveIds.includes(s.id));
      }

      const confirmed=document.getElementById('ac_confirm_publish')?.checked ?? (existing[0]?.confirmed||false);
      // 作业跟着「单回标题 + 担当老师」走：保存前记下每份作业的归属
      const hwKey=(title,teacher)=>(title||'').trim()+'\u0001'+(teacher||'').trim();
      const hwItems=existing.filter(x=>hwHasQ(x.homework_questions)).map(x=>({
        fromId:x.id, fromNum:x.session_number, title:(x.session_title||'').trim(),
        key:hwKey(x.session_title,x.session_teacher||x.teacher),
        questions:x.homework_questions, note:x.homework_note||null, enabled:true,
      }));

      const _spanEq=(x,y)=>{ const p=timeRangesSpan(x||''),q=timeRangesSpan(y||''); return p.start===q.start&&p.end===q.end; };
      const _courseTimeChg=!_spanEq(oldCourseTime,courseData.time_range);
      // 课程上课时间改了：今天以后、跟旧课程时间一样的回次跟着改；已上过的 / 休讲 / 单独调整过的保持原时间
      const _tFollow=new Set(), _tKeep=[];
      if(_courseTimeChg){
        const _today=acToday();
        rows.forEach(r=>{
          const s=r.id&&existingMap[r.id]; if(!s) return;
          const dbT=s.time_range||'';
          // 弹窗里手动改成别的时间的，按表里的来
          if(hasDetails&&r.time_range&&!_spanEq(r.time_range,dbT||oldCourseTime)&&!_spanEq(r.time_range,courseData.time_range)) return;
          const cancelledNow=r.num==='休讲'||r.title==='休讲';
          // 日期是按框架排出来的（没手动改）：不算「单独调整过」，拿库里原日期判断
          const k=acTimeKind(s,r.dframe?s.session_date:r.date,dbT,oldCourseTime,courseData.time_range,_today,cancelledNow);
          if(k==='follow'){ _tFollow.add(r.id); r.time_range=courseData.time_range; }
          else { r.time_range=dbT||oldCourseTime; if(k==='keep') _tKeep.push(acKeepText(s,r,cancelledNow||!!s.is_cancelled)); }
        });
      }
      for(const r of rpOrderRows(rows,existingMap)){   // 先写没改日期的，改日期的按不撞车的顺序写，避免中间出现同一天两回
        const isCancelled = r.num==='休讲' || r.title==='休讲';
        const tv=acRowTeacher(r.teacher,tCtx);
        const patchCommon={
          course_name:name, major:majors,
          session_date:r.date,
          session_number: isCancelled ? (existingMap[r.id]?.session_number ?? null) : (parseInt(r.num)||null),
          time_range:r.time_range||courseData.time_range,
          actual_hours:trSessionHours(r.time_range||courseData.time_range,courseData.actual_hours),
          delivery:courseData.delivery,campus:courseData.campus,
          // 已布置作业的回次保持开启，不被课程级开关覆盖
          homework_enabled:(r.id&&existingMap[r.id]&&hwHasQ(existingMap[r.id].homework_questions))?true:courseData.homework_enabled,
          session_title:r.title||'',
          is_cancelled:isCancelled,
          cancel_reason:isCancelled?(r.title||'休讲'):null,
          confirmed,
        };
        if(tv!==undefined){ patchCommon.teacher=tv; patchCommon.session_teacher=tv; }   // 多人课关着单回明细：老师不动
        if(r.id&&existingMap[r.id]&&existingMap[r.id].delivery_set){ delete patchCommon.delivery; delete patchCommon.campus; }   // 这一回单独改成线上：不跟课程走
        if(hasDetails && !isCancelled && r.id && existingMap[r.id] && oldInfoById[r.id] && !oldInfoById[r.id].cancelled){
          // 改了某一回的日期 / 时间：记下原来的（orig_* 为空才写）；课程整体改时间、跟着课程走的不算
          const o=oldInfoById[r.id], oTime=o.time||oldCourseTime, nTime=r.time_range||courseData.time_range||'';
          const follow=_tFollow.has(r.id)||(r.tfollow&&_spanEq(nTime,courseData.time_range));
          // 还没开课、日期时间都是按框架自动排的：不记「原日期」
          Object.assign(patchCommon, csOrigPatch(existingMap[r.id],{date:o.date,time:oTime},{date:r.dframe?o.date:r.date,time:follow?oTime:nTime},'编辑修改'));
        }
        if(r.rpclear) Object.assign(patchCommon,CS_ORIG_CLEAR);   // 按设定重排过的回次：单独调整的记录清掉
        if(r.id && existingMap[r.id]){
          // 已有记录：PATCH，id 不变，所有关联（出席/作业）保持
          await sb(`/rest/v1/course_sessions?id=eq.${r.id}`,'PATCH',patchCommon);
          Object.assign(existingMap[r.id],patchCommon);
        } else {
          // 表格里新增的行：新建记录
          const newRow={
            id:`s-${Date.now()}-${Math.random().toString(36).slice(2,5)}`,
            course_id:editingId,
            confirmed,
            teacher:'',session_teacher:'',
            ...patchCommon
          };
          const sres=await sb('/rest/v1/course_sessions','POST',[newRow]);
          cachedSessions.push(Array.isArray(sres)?sres[0]:newRow);
        }
      }

      const hwMsg=await hwFollowTitles(editingId, hwItems, hwKey, courseData.homework_enabled);

      closeModal('addCourseModal');
      renderCoursesPage(document.getElementById('mainContent'));
      if(_courseTimeChg){
        acShowNotice(`上课时间改为 ${courseData.time_range||'（空）'}：今天以后的 ${_tFollow.size} 回已跟着改。`+(_tKeep.length?`以下 ${_tKeep.length} 回单独调整过，保留原样：${_tKeep.join('、')}。需要的话请在单回明细里单独改。`:''));
      }
      // 检测单回日期是否有变动（改日期 / 休讲顺延 / 新增行）
      let dateChanged=false;
      for(const r of rows){
        if(r.id && oldDateById[r.id]!==undefined){ if(oldDateById[r.id]!==r.date) dateChanged=true; }
        else { dateChanged=true; } // 新增的行也算变动
      }
      if(hwMsg) alert(hwMsg);
      if(tCtx.changed&&!tCtx.single) alert('上课老师已改，请在单回明细里重新分配老师（按周几 / 回数分配，或者去排课）');
      const saved=cachedCourses.find(c=>c.id===editingId);
      const notes=dateChanged?['单回日期有变动（改期 / 休讲顺延 / 新增课次），可能影响腾讯会议安排，请到排课系统确认']:[];
      // 课程整体上课时间改了：今天以后、有教室的回由下面自动通知总务（不再只提示）
      const spanEq=(x,y)=>{ const p=timeRangesSpan(x||''),q=timeRangesSpan(y||''); return p.start===q.start&&p.end===q.end; };
      // 日期 / 时间有变的回：自动通知总务（弹框只是确认 + 备注）。没有教室占用的课不发，由「排课提醒」处理
      let _coordRes=null;
      try{
        const roomChanges=[];
        cachedSessions.filter(s=>s.course_id===editingId).forEach(s=>{
          const o=oldInfoById[s.id];
          const to={ date:s.session_date, time:s.time_range||courseData.time_range||'', cancelled:!!s.is_cancelled };
          if(!o){ if(!to.cancelled) roomChanges.push({ id:s.id, num:s.session_number, from:null, to }); return; }
          const from={ date:o.date, time:o.time||oldCourseTime, cancelled:o.cancelled };
          // 课程整体改时间时，跟着课程走的回（今天以后）也要进通知：新旧时间不同就算
          const timeDiff=!spanEq(from.time,to.time);
          if(from.date!==to.date||timeDiff||from.cancelled!==to.cancelled) roomChanges.push({ id:s.id, num:o.num||s.session_number, from:from.cancelled?null:from, to });
        });
        _coordRes=await srmOpen({ course:saved, changes:roomChanges, sessions:cachedSessions.filter(s=>s.course_id===editingId), auto:true });
      }catch(e){ console.warn('自动通知总务失败', e); notes.push('自动通知总务失败，请到「课程安排」里重新保存一次，或联系总务：'+(e.message||e)); }
      if(_coordRes&&_coordRes.notified) notes.push(`已通知总务：${_coordRes.notified} 回的日期 / 时间有变，总务会核对教室`);
      const newKey=saved?periodKeyOf(saved):'';
      courseConfirmOpen({ title:'课程已修改，请核对', onEdit:openAddCourseModal, items:[Object.assign({
        course:saved, dates:cachedSessions.filter(s=>s.course_id===editingId&&!s.is_cancelled).map(s=>s.session_date), notes,
        periodChange:oldPeriodKey&&newKey&&oldPeriodKey!==newKey?{from:oldPeriodKey,to:newKey}:null }, autoFlags)] });
      return;
    } else {
      courseId=`c-${Date.now()}-${Math.random().toString(36).slice(2,5)}`;
      const res=await sb('/rest/v1/courses','POST',[{...courseData,id:courseId}]);
      cachedCourses.push(Array.isArray(res)?res[0]:{...courseData,id:courseId});
    }
    // 新增课程、开了单回明细：按单回表逐行生成课次（日期、时间、标题、老师、回数都以表为准）
    if(hasDetails){
      const confirmed=document.getElementById('ac_confirm_publish')?.checked||false;
      const sessions=detailRows.map((r,i)=>{
        const isCancelled=r.num==='休讲'||r.title==='休讲';
        const tv=acRowTeacher(r.teacher,tCtx)||'';
        return {
          id:`s-${Date.now()}-${i}-${Math.random().toString(36).slice(2,4)}`,
          course_id:courseId,course_name:name,major:majors,
          session_date:r.date,session_number:isCancelled?null:(parseInt(r.num)||i+1),
          time_range:r.time_range||courseData.time_range,
          actual_hours:trSessionHours(r.time_range||courseData.time_range,courseData.actual_hours),
          delivery:courseData.delivery,campus:courseData.campus,
          teacher:tv,
          session_title:r.title||'',
          session_teacher:tv,
          is_cancelled:isCancelled,
          cancel_reason:isCancelled?(r.title||'休讲'):null,
          confirmed,homework_enabled:courseData.homework_enabled||false,
        };
      });
      for(let i=0;i<sessions.length;i+=20){
        const chunk=sessions.slice(i,i+20);
        const sres=await sb('/rest/v1/course_sessions','POST',chunk);
        cachedSessions.push(...(Array.isArray(sres)?sres:chunk));
      }
      closeModal('addCourseModal');
      renderCoursesPage(document.getElementById('mainContent'));
      courseConfirmOpen({ title:'课程已建立，请核对', onEdit:openAddCourseModal, items:[Object.assign({ course:cachedCourses.find(c=>c.id===courseId), dates:sessions.filter(x=>!x.is_cancelled).map(x=>x.session_date) }, autoFlags)] });
      return;
    }
    // 新增课程时生成课次（没开单回明细：按框架）
    if(dates.length){
      const confirmed=document.getElementById('ac_confirm_publish')?.checked||false;
      const sessions=dates.map((date,i)=>{
        const detail=detailRows.find(r=>r.num===i+1)||{};
        const tv=acRowTeacher(detail.teacher,tCtx)||'';
        return {
          id:`s-${Date.now()}-${i}-${Math.random().toString(36).slice(2,4)}`,
          course_id:courseId,course_name:name,major:majors,
          session_date:date,session_number:i+1,
          time_range:detail.time_range||courseData.time_range,
          actual_hours:trSessionHours(detail.time_range||courseData.time_range,courseData.actual_hours),
          delivery:courseData.delivery,campus:courseData.campus,
          teacher:tv,
          session_title:detail.title||'',
          session_teacher:tv,
          confirmed
        };
      });
      for(let i=0;i<sessions.length;i+=20){
        const chunk=sessions.slice(i,i+20).map(s=>({...s,homework_enabled:courseData.homework_enabled||false}));
        const sres=await sb('/rest/v1/course_sessions','POST',chunk);
        cachedSessions.push(...(Array.isArray(sres)?sres:chunk));
      }
    }
    closeModal('addCourseModal');
    renderCoursesPage(document.getElementById('mainContent'));
    courseConfirmOpen({ title:'课程已建立，请核对', onEdit:openAddCourseModal, items:[Object.assign({ course:cachedCourses.find(c=>c.id===courseId), dates }, autoFlags)] });
  }catch(e){alert('保存失败：'+e.message)}
}

// 保存单回明细后：原来那一行的标题或老师变了、且另一行「标题+老师」完全一致 → 作业搬过去（可互换）
// 返回要提示的文字（没有移动也没有问题时为空）
async function hwFollowTitles(courseId, items, hwKey, courseHwEnabled){
  if(!items.length) return '';
  const after=cachedSessions.filter(s=>s.course_id===courseId);
  const byId={}; after.forEach(s=>byId[s.id]=s);
  const keyOf=s=>hwKey(s.session_title,s.session_teacher||s.teacher);
  const usable=s=>{ const t=(s.session_title||'').trim(); return t&&t!=='休讲'&&!s.is_cancelled; };
  const warns=[], plan=new Map();   // fromId -> target session
  const movers=[];
  items.forEach(it=>{
    const src=byId[it.fromId];
    if(src&&keyOf(src)===it.key) return;   // 原位的标题/老师没变，不动
    movers.push(it);
  });
  if(!movers.length) return '';
  // 原课次已有学生提交的，不移动
  let subCount={};
  const srcIds=movers.filter(it=>byId[it.fromId]).map(it=>it.fromId);
  if(srcIds.length){
    const subs=await sb(`/rest/v1/homework_submissions?session_id=in.(${srcIds.map(x=>`"${x}"`).join(',')})&select=session_id`).catch(()=>[]);
    (subs||[]).forEach(x=>{ subCount[x.session_id]=(subCount[x.session_id]||0)+1; });
  }
  const numLabel=n=>n!=null?`第 ${n} 回`:'原回次';
  movers.forEach(it=>{
    const src=byId[it.fromId];
    if(subCount[it.fromId]){ warns.push(`${numLabel(it.fromNum)}已有 ${subCount[it.fromId]} 份学生提交，作业保留在原位，没有移动`); return; }
    const t=it.title;
    const cands=(t&&t!=='休讲')?after.filter(s=>usable(s)&&keyOf(s)===it.key):[];
    if(cands.length!==1||cands[0].id===it.fromId){
      warns.push(src?`${numLabel(it.fromNum)}的作业没有找到对应的单回，仍保留在原位，请手动检查`:`${numLabel(it.fromNum)}已删除，它的作业没有找到对应的单回（已随课次删除）`);
      return;
    }
    plan.set(it.fromId,{it,target:cands[0]});
  });
  // 目标行原来有作业、而那份作业不跟着走 → 这次也不能移（反复检查直到稳定，处理互换/连锁）
  const hasOwnHw=new Set(items.map(it=>it.fromId).filter(id=>byId[id]));
  let changed=true;
  while(changed){
    changed=false;
    for(const [fromId,{it,target}] of [...plan]){
      if(hasOwnHw.has(target.id)&&!plan.has(target.id)){
        plan.delete(fromId); changed=true;
        warns.push(`${numLabel(it.fromNum)}的作业没有找到对应的单回，仍保留在原位，请手动检查（目标 第 ${target.session_number} 回已有作业）`);
      }
    }
    // 两份作业指向同一行也不能移
    const cnt={}; plan.forEach(({target})=>cnt[target.id]=(cnt[target.id]||0)+1);
    for(const [fromId,{it,target}] of [...plan]){
      if(cnt[target.id]>1){ plan.delete(fromId); changed=true; warns.push(`${numLabel(it.fromNum)}的作业没有找到对应的单回，仍保留在原位，请手动检查`); }
    }
  }
  if(!plan.size) return warns.join('\n');
  // 执行：目标写入搬来的作业；搬走后没有新作业进来的原行清空
  const incoming=new Set([...plan.values()].map(p=>p.target.id));
  const patches=[];
  plan.forEach(({it,target})=>patches.push([target,{homework_questions:it.questions,homework_note:it.note,homework_enabled:true}]));
  plan.forEach(({it})=>{ const src=byId[it.fromId]; if(src&&!incoming.has(src.id)) patches.push([src,{homework_questions:null,homework_note:null,homework_enabled:!!courseHwEnabled}]); });
  const moved=[];
  try{
    for(const [row,patch] of patches){
      await sb(`/rest/v1/course_sessions?id=eq.${row.id}`,'PATCH',patch);
      Object.assign(row,patch);
    }
    plan.forEach(({it,target})=>moved.push(`${numLabel(it.fromNum)} → 第 ${target.session_number} 回「${target.session_title}」`));
  }catch(e){ warns.push('移动作业时出错：'+e.message+'（请到对应回次检查作业）'); }
  return [moved.length?'已按标题自动移动作业：\n'+moved.join('\n'):'', warns.join('\n')].filter(Boolean).join('\n\n');
}

function acPopulateRows(rows){
  document.getElementById('ac_details_body').innerHTML='';
  rows.forEach(r=>acAddRow(r));
}
function openEditCourse(id){
  const c=cachedCourses.find(x=>x.id===id);
  if(!c) return;
  document.getElementById('ec_id').value=id;
  document.getElementById('ec_name').value=c.name||'';
  document.getElementById('ec_period').value=c.period||'7月期';
  document.getElementById('ec_course_type').value=c.course_type||'';
  document.getElementById('ec_teacher').value=c.teacher||'';
  document.getElementById('ec_campus').value=c.campus||'';
  document.getElementById('ec_delivery').value=c.delivery||'';
  document.getElementById('ec_weekdays').value=c.weekdays||'';
  document.getElementById('ec_time_range').value=c.time_range||'';
  document.getElementById('ec_actual_hours').value=c.actual_hours||'';
  document.getElementById('ec_total').value=c.total_sessions||'';
  document.getElementById('ec_first_date').value=c.first_session_date||'';
  document.getElementById('ec_notes').value=c.notes||'';
  document.getElementById('ec_homework_enabled').value=c.homework_enabled?'true':'false';
  document.getElementById('ec_meeting_url').value=c.meeting_url||'';
  document.getElementById('ec_host_key').value=c.host_key||'';
  document.getElementById('ec_recording').value = c.needs_recording ? 'yes' : 'no';
  document.getElementById('editCourseModal').classList.add('open');
}
async function saveEditCourse(){
  const id=document.getElementById('ec_id').value;
  const data={
    name:document.getElementById('ec_name').value.trim(),
    period:document.getElementById('ec_period').value,
    course_type:document.getElementById('ec_course_type').value.trim(),
    teacher:document.getElementById('ec_teacher').value.trim(),
    campus:document.getElementById('ec_campus').value.trim(),
    delivery:document.getElementById('ec_delivery').value,
    weekdays:document.getElementById('ec_weekdays').value.trim(),
    time_range:normalizeTimeRanges(document.getElementById('ec_time_range').value),
    actual_hours:parseFloat(document.getElementById('ec_actual_hours').value)||null,
    total_sessions:parseInt(document.getElementById('ec_total').value)||0,
    first_session_date:document.getElementById('ec_first_date').value||null,
    notes:document.getElementById('ec_notes').value.trim(),
    homework_enabled:document.getElementById('ec_homework_enabled').value==='true',
    meeting_url:document.getElementById('ec_meeting_url').value.trim(),
    host_key:document.getElementById('ec_host_key').value.trim(),
    needs_recording:document.getElementById('ec_recording').value==='yes',
  };
  try{
    const oldTime=(cachedCourses.find(c=>c.id===id)||{}).time_range||'';
    await sb(`/rest/v1/courses?id=eq.${id}`,'PATCH',data);
    const idx=cachedCourses.findIndex(c=>c.id===id);
    if(idx>=0) cachedCourses[idx]={...cachedCourses[idx],...data};
    // 整体上课时间改了：今天以后、还跟着课程时间走的回一起改，并自动通知总务（和「课程安排」里编辑课程同一套规则）
    const tChanges=[];
    const _sp=(x,y)=>{ const p=timeRangesSpan(x||''),q=timeRangesSpan(y||''); return p.start===q.start&&p.end===q.end; };
    if(!_sp(oldTime,data.time_range)){
      const today=acToday();
      for(const ss of cachedSessions.filter(x=>x.course_id===id&&!x.is_cancelled&&x.session_date>=today)){
        const cur=ss.time_range||oldTime; if(!_sp(cur,oldTime)) continue;     // 单独调整过的回保持原样
        const patch={ time_range:data.time_range, actual_hours:trSessionHours(data.time_range,data.actual_hours) };
        await sb(`/rest/v1/course_sessions?id=eq.${ss.id}`,'PATCH',patch);
        Object.assign(ss,patch);
        tChanges.push({ id:ss.id, num:ss.session_number, from:{ date:ss.session_date, time:cur, cancelled:false }, to:{ date:ss.session_date, time:data.time_range||'', cancelled:false } });
      }
    }
    closeModal('editCourseModal');
    renderCoursesPage(document.getElementById('mainContent'));
    if(tChanges.length){ try{ await srmOpen({ course:cachedCourses[idx], changes:tChanges, sessions:cachedSessions.filter(x=>x.course_id===id), auto:true }); }catch(e){ console.warn('自动通知总务失败', e); alert('上课时间已改，但自动通知总务失败：'+e.message+'\n请到「课程安排」里重新保存这门课，或直接联系总务'); } }
  }catch(e){alert('保存失败：'+e.message)}
}
async function regenerateSessions(){
  const id=document.getElementById('ec_id').value;
  const c=cachedCourses.find(x=>x.id===id);
  if(!c) return;
  const firstDate=document.getElementById('ec_first_date').value;
  const total=parseInt(document.getElementById('ec_total').value)||0;
  const wdStr=document.getElementById('ec_weekdays').value;
  const weekdays=parseWeekdays(wdStr);
  const timeRange=normalizeTimeRanges(document.getElementById('ec_time_range').value);
  if(!firstDate||!weekdays.length||!total){alert('请填写第一回日期、星期和回数');return}
  if(!confirm(`将删除该课程现有 ${cachedSessions.filter(s=>s.course_id===id).length} 个课次并重新生成 ${total} 个，是否继续？`))return;
  try{
    const oldByNum={}; cachedSessions.filter(s=>s.course_id===id&&!s.is_cancelled).forEach(s=>{ oldByNum[s.session_number]={ date:s.session_date, time:s.time_range||c.time_range||'' }; });
    await sb(`/rest/v1/course_sessions?course_id=eq.${id}`,'DELETE');
    cachedSessions=cachedSessions.filter(s=>s.course_id!==id);
    const dates=generateSessionDatesFromFirst(firstDate,weekdays,total);
    const sessions=dates.map((date,i)=>({
      id:`s-${Date.now()}-${i}-${Math.random().toString(36).slice(2,4)}`,
      course_id:id,course_name:c.name,major:c.major,
      session_date:date,session_number:i+1,
      time_range:timeRange||c.time_range,teacher:acSingleTeacher(c.teacher),
      session_teacher:acSingleTeacher(c.teacher),
      delivery:c.delivery,campus:c.campus
    }));
    for(let i=0;i<sessions.length;i+=20){
      const chunk=sessions.slice(i,i+20);
      const res=await sb('/rest/v1/course_sessions','POST',chunk);
      cachedSessions.push(...(Array.isArray(res)?res:chunk));
    }
    // 同步保存新的first_session_date和total
    await sb(`/rest/v1/courses?id=eq.${id}`,'PATCH',{first_session_date:firstDate,total_sessions:total,weekdays:wdStr,time_range:timeRange});
    const idx=cachedCourses.findIndex(c=>c.id===id);
    if(idx>=0) Object.assign(cachedCourses[idx],{first_session_date:firstDate,total_sessions:total,weekdays:wdStr,time_range:timeRange});
    closeModal('editCourseModal');
    renderCoursesPage(document.getElementById('mainContent'));
    alert(`已重新生成 ${sessions.length} 个课次`);
    // 日期 / 时间和重排前不一样的回：自动通知总务（只通知今天以后、有教室的回）
    try{
      const rc=sessions.map(x=>{ const o=oldByNum[x.session_number], t=x.time_range||'';
        if(o&&o.date===x.session_date&&timeRangesSpan(o.time||'').start===timeRangesSpan(t).start&&timeRangesSpan(o.time||'').end===timeRangesSpan(t).end) return null;
        return { id:x.id, num:x.session_number, from:o?{ date:o.date, time:o.time, cancelled:false }:null, to:{ date:x.session_date, time:t, cancelled:false } }; }).filter(Boolean);
      if(rc.length) await srmOpen({ course:cachedCourses.find(x=>x.id===id), changes:rc, sessions:cachedSessions.filter(x=>x.course_id===id), auto:true });
    }catch(e){ console.warn('自动通知总务失败', e); alert('课次已重排，但自动通知总务失败：'+e.message+'\n请直接联系总务'); }
  }catch(e){alert('操作失败：'+e.message)}
}

// ── 复制到新期数 ──
function openCopyPeriod(courseId){
  const c=cachedCourses.find(x=>x.id===courseId);
  if(!c) return;
  document.getElementById('cp_source_ids').value=courseId;
  document.getElementById('cp_period').value='__auto__';   // 默认自动排期（按新的第一回、最后一回日期算）
  // 列出该课程的课次，每个显示一行让用户设置新第一回日期
  const sessions=cachedSessions.filter(s=>s.course_id===courseId).sort((a,b)=>a.session_date.localeCompare(b.session_date));
  document.getElementById('cp_courses_list').innerHTML=`
    <div style="margin-bottom:10px;font-size:11px;color:var(--text-2)">
      课程：<strong>${c.name}</strong>　讲师：${c.teacher||''}　${c.total_sessions}回　${c.weekdays||''}
    </div>
    <div style="display:flex;align-items:center;gap:10px">
      <label style="font-size:11px;color:var(--text-2);white-space:nowrap">新第一回日期</label>
      <input type="date" id="cp_first_date" style="flex:1">
    </div>
    <div style="font-size:10px;color:var(--text-3);margin-top:6px">系统将按「${c.weekdays||'星期'}」自动生成 ${c.total_sessions} 次课</div>`;
  document.getElementById('copyPeriodModal').classList.add('open');
}
async function confirmCopyPeriod(){
  const courseId=document.getElementById('cp_source_ids').value;
  const newPeriod=document.getElementById('cp_period').value;
  const newFirstDate=document.getElementById('cp_first_date').value;
  if(!newFirstDate){alert('请填写新第一回日期');return}
  const src=cachedCourses.find(c=>c.id===courseId);
  if(!src) return;
  const weekdays=parseWeekdays(src.weekdays||'');
  if(!weekdays.length){alert('原课程未设置星期，无法自动生成日期');return}
  if(!HOLIDAYS.length) await loadHolidaysFromDB();
  const frame={first_session_date:newFirstDate,weekdays:src.weekdays||'',skip_dates:'',holiday_except:''};
  // 碰到全局假期：先弹出列表，可以点「照常上课」，确认后再建
  const except=await courseHolidayPrompt(frame,src.total_sessions||0,`复制「${src.name}」：这期间有假期`);
  if(except===null) return;
  frame.holiday_except=except;
  const dates=courseScan(frame,{total:src.total_sessions||0}).dates;
  if(!dates.length){alert('无法生成课次，请检查日期和星期设置');return}
  const btn=document.querySelector('#copyPeriodModal .btn-primary');
  btn.textContent='生成中…';btn.disabled=true;
  try{
    const newId=`c-${Date.now()}-${Math.random().toString(36).slice(2,5)}`;
    // 用生成的课次首尾日期设置 start_date/end_date（sched 靠这两个显示日期区间）
    const newStart=dates[0];
    const newEnd=dates[dates.length-1];
    const autoName=autoPeriodOf(newFirstDate,newEnd);
    const periodPart=newPeriod==='__auto__'
      ?{period:/^\d{4}年\d{1,2}月$/.test(autoName)?stripPeriodYear(autoName):periodFromDate(newFirstDate),period_override:autoName,period_auto:true}
      :{period:newPeriod,period_override:null,period_auto:false};
    const newCourse={...src,id:newId,...periodPart,first_session_date:newFirstDate,start_date:newStart,end_date:newEnd,holiday_except:except||null,has_details:false};
    delete newCourse.created_at;
    const res=await sb('/rest/v1/courses','POST',[newCourse]);
    cachedCourses.push(Array.isArray(res)?res[0]:newCourse);
    const sessions=dates.map((date,i)=>({
      id:`s-${Date.now()}-${i}-${Math.random().toString(36).slice(2,4)}`,
      course_id:newId,course_name:src.name,major:src.major,
      session_date:date,session_number:i+1,
      time_range:src.time_range,teacher:acSingleTeacher(src.teacher),
      session_teacher:acSingleTeacher(src.teacher),
      delivery:src.delivery,campus:src.campus,
      actual_hours:src.actual_hours,
      homework_enabled:src.homework_enabled||false,
    }));
    for(let i=0;i<sessions.length;i+=20){
      const chunk=sessions.slice(i,i+20);
      const sres=await sb('/rest/v1/course_sessions','POST',chunk);
      cachedSessions.push(...(Array.isArray(sres)?sres:chunk));
    }
    coursesPeriodFilter=periodKeyOf(newCourse);
    closeModal('copyPeriodModal');
    renderCoursesPage(document.getElementById('mainContent'));
    courseConfirmOpen({ title:'已复制到新一期，请核对', onEdit:openAddCourseModal, items:[{ course:cachedCourses.find(c=>c.id===newId)||newCourse, dates }] });
  }catch(e){alert('操作失败：'+e.message)}
  finally{btn.textContent='复制并生成';btn.disabled=false}
}


// ── 整期复制到新学年（课程清理页「年份+期数」分组上的按钮）──
let pcpState=null;
function pcpAddDays(ds,n){ const d=new Date(ds+'T12:00:00'); d.setDate(d.getDate()+n); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function pcpDayDiff(a,b){ return Math.round((new Date(b+'T12:00:00')-new Date(a+'T12:00:00'))/86400000); }
function pcpWd(ds){ return '日一二三四五六'[new Date(ds+'T12:00:00').getDay()]; }
function pcpMD(ds){ return `${+ds.slice(5,7)}/${+ds.slice(8,10)}`; }
function pcpYMD(ds){ return `${ds.slice(0,4)}/${+ds.slice(5,7)}/${+ds.slice(8,10)}`; }

async function openPeriodCopy(key){
  const g=cleanupGroupCache[key];
  const courses=(g?g.courses:[]).filter(c=>c.first_session_date);
  if(!courses.length){alert('这一期里没有设置第一回日期的课');return}
  if(!HOLIDAYS.length) await loadHolidaysFromDB();
  const orig=courses.map(c=>c.first_session_date).sort()[0];
  pcpState={key,courses,sel:new Set(courses.map(c=>c.id)),orig,start:pcpAddDays(orig,364),except:new Set(),dupOn:new Set()};
  pcpDraw();
}
function pcpPlan(){
  const st=pcpState;
  const n=Math.round(pcpDayDiff(st.orig,st.start)/7);
  const shift=n*7;
  const exceptStr=[...st.except].sort().join(',');
  const hitMap={};
  const rows=st.courses.map(c=>{
    const total=parseInt(c.total_sessions)||cachedSessions.filter(s=>s.course_id===c.id&&!s.is_cancelled).length;
    const first=pcpAddDays(c.first_session_date,shift);
    const row={c,total,first,dates:[],auto:'',dup:false,err:''};
    if(!courseWdList(c.weekdays).length){ row.err='未设置星期'; return row; }
    if(!total){ row.err='没有回数'; return row; }
    const frame={first_session_date:first,weekdays:c.weekdays||'',skip_dates:'',holiday_except:exceptStr};
    const sc=courseScan(frame,{total});
    row.dates=sc.dates;
    sc.hits.forEach(h=>{ hitMap[h.date]=h.label; });
    if(!row.dates.length){ row.err='排不出课次'; return row; }
    row.auto=autoPeriodOf(first,row.dates[row.dates.length-1]);
    row.dup=cachedCourses.some(x=>x.name===c.name&&(x.teacher||'')===(c.teacher||'')&&x.id!==c.id&&periodKeyOf(x)===row.auto);
    return row;
  });
  // 系列课：成员都在这一期里的，按系列整体重排（接续要连着排，同日分段日期一样）；成员不齐的当普通课复制
  const sg=serCopyGroups(st.courses);
  sg.forEach(g=>{
    const rs=g.members.map(m=>rows.find(r=>r.c.id===m.id));
    rs.forEach(r=>{ const n=cachedSessions.filter(x=>x.course_id===r.c.id&&!x.is_cancelled).length; if(n) r.total=n; });   // 系列成员：用实际没休讲的回数
    const sd={ mode:g.s.mode, first:pcpAddDays(g.s.first_session_date||g.members[0].first_session_date,shift), weekdays:g.s.weekdays||g.members[0].weekdays||'',
      time_range:g.s.time_range||'', except:st.except, total:rs[0].total, members:rs.map(r=>({total:r.total,tr:r.c.time_range||''})) };
    const p=serPlan(sd);
    p.hits.forEach(h=>{ hitMap[h.date]=h.label; });
    rs.forEach((r,i)=>{
      r.series=g.s.id;
      if(p.err){ r.err=p.err; r.dates=[]; return; }
      r.err=''; r.dates=p.members[i].dates; r.first=r.dates[0]; r.auto=autoPeriodOf(r.first,r.dates[r.dates.length-1]);
      r.dup=cachedCourses.some(x=>x.name===r.c.name&&(x.teacher||'')===(r.c.teacher||'')&&x.id!==r.c.id&&periodKeyOf(x)===r.auto);
    });
  });
  const hits=Object.keys(hitMap).sort().map(d=>({date:d,label:hitMap[d],excepted:st.except.has(d)}));
  return {n,shift,rows,hits,exceptStr};
}
function pcpDraw(){
  const st=pcpState; if(!st) return;
  const plan=pcpPlan();
  const shifted=pcpAddDays(st.orig,plan.shift);
  const wdNote=st.start&&pcpWd(st.start)!==pcpWd(st.orig)?`<div style="${CC_WARN}">按整周平移，新开始日会是 ${pcpMD(shifted)}（星期${pcpWd(shifted)}）</div>`:'';
  const ov=ccOverlay('pcpOv');
  const chip=r=>{
    const c=r.c,on=st.sel.has(c.id);
    return `<span class="filter-chip${on?' active':''}" onclick="pcpToggle('${c.id}')" style="cursor:pointer;font-size:11px;padding:3px 10px;margin:0 4px 4px 0;display:inline-block">${ccEsc(c.name)} · ${ccEsc(c.teacher||'')} · ${ccEsc(c.weekdays||'')} · ${ccEsc(c.time_range||'')} · ${r.total}回</span>`;
  };
  const sel=plan.rows.filter(r=>st.sel.has(r.c.id));
  const willCopy=sel.filter(r=>!r.err&&!(r.dup&&!st.dupOn.has(r.c.id)));
  st.willIds=willCopy.map(r=>r.c.id);
  const tbl=sel.map(r=>{
    const dupOn=r.dup&&st.dupOn.has(r.c.id);
    const bg=r.err?'#fdecea':r.dup?'#fff4d6':'';
    return `<tr style="background:${bg}">
      <td style="padding:3px 6px">${r.series?'⛓ ':''}${ccEsc(r.c.name)}<div style="font-size:10px;color:var(--text-3)">${ccEsc(r.c.teacher||'')}</div></td>
      <td style="padding:3px 6px;white-space:nowrap">${r.err?`<span style="color:var(--danger)">${r.err}</span>`:`${pcpMD(r.dates[0])}（${pcpWd(r.dates[0])}）～ ${pcpMD(r.dates[r.dates.length-1])}（${pcpWd(r.dates[r.dates.length-1])}）`}</td>
      <td style="padding:3px 6px">${r.err?'':r.dates.length+'回'}</td>
      <td style="padding:3px 6px">${r.dup?`<span class="filter-chip${dupOn?' active':''}" onclick="pcpToggleDup('${r.c.id}')" style="cursor:pointer;font-size:10px;padding:2px 8px">${dupOn?'仍要复制':'新的一期已有同名课（点此仍要复制）'}</span>`:''}</td></tr>`;
  }).join('');
  ov.innerHTML=`<div style="${CC_BOX};max-width:860px">
    <div style="padding:14px 18px;border-bottom:1px solid var(--border,#e2ded6);font-size:15px;font-weight:600">整期复制：${ccEsc(st.key)}</div>
    <div style="padding:12px 18px;overflow:auto;flex:1">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px"><b>1. 选课</b>
        <span class="filter-chip" onclick="pcpAll(true)" style="cursor:pointer;font-size:11px;padding:2px 10px">全选</span>
        <span class="filter-chip" onclick="pcpAll(false)" style="cursor:pointer;font-size:11px;padding:2px 10px">全不选</span></div>
      <div style="margin-bottom:14px">${plan.rows.map(chip).join('')}</div>
      <div style="margin-bottom:6px"><b>2. 新一期从哪天开始</b></div>
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">
        <input type="date" value="${st.start}" onchange="pcpSetStart(this.value)">
        <span style="font-size:11px;color:var(--text-3)">原来这一期从 ${pcpYMD(st.orig)}（${pcpWd(st.orig)}）开始</span></div>
      ${wdNote}
      <div style="font-size:11px;color:var(--text-3);margin-bottom:14px">每门课整体平移 ${plan.n} 周（星期不变，先后关系不变）</div>
      <div style="margin-bottom:6px"><b>3. 假期</b></div>
      <div style="margin-bottom:14px">${courseHitsHtml(plan.hits,'pcpToggleHol')}</div>
      <div style="margin-bottom:6px"><b>4. 预览</b></div>
      <table style="width:100%;border-collapse:collapse;font-size:11px"><tbody>${tbl||'<tr><td style="color:var(--text-3)">没有选中的课</td></tr>'}</tbody></table>
    </div>
    <div style="padding:10px 18px;border-top:1px solid var(--border,#e2ded6);display:flex;gap:8px;justify-content:flex-end">
      <button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('pcpOv').remove();pcpState=null" style="padding:6px 16px;cursor:pointer">取消</button>
      <button type="button" id="pcpGo" class="btn btn-primary btn-sm" onclick="pcpConfirm()" style="padding:6px 16px;cursor:pointer" ${willCopy.length?'':'disabled'}>复制 ${willCopy.length} 门课</button>
    </div></div>`;
}
function pcpToggle(id){
  const s=pcpState.sel, on=!s.has(id), c=pcpState.courses.find(x=>x.id===id);
  // 系列的成员一起选、一起取消
  const ids=(c&&c.series_id&&serCopyGroups(pcpState.courses).has(c.series_id))?serMembersOf(c.series_id).map(m=>m.id):[id];
  ids.forEach(i=>{ if(on) s.add(i); else s.delete(i); });
  pcpDraw();
}
function pcpAll(on){ pcpState.sel=on?new Set(pcpState.courses.map(c=>c.id)):new Set(); pcpDraw(); }
function pcpSetStart(v){ if(!v) return; pcpState.start=v; pcpDraw(); }
function pcpToggleHol(d){ const e=pcpState.except; if(e.has(d)) e.delete(d); else e.add(d); pcpDraw(); }
function pcpToggleDup(id){ const s=pcpState.dupOn; if(s.has(id)) s.delete(id); else s.add(id); pcpDraw(); }

async function pcpConfirm(){
  const st=pcpState; if(!st) return;
  const plan=pcpPlan();
  const rows=plan.rows.filter(r=>(st.willIds||[]).includes(r.c.id));
  if(!rows.length) return;
  const btn=document.getElementById('pcpGo');
  btn.textContent='复制中…';btn.disabled=true;
  try{
    const stamp=Date.now();
    const newCourses=[],newSessions=[],items=[];
    // 系列：成员全都复制时，新建一个系列（排法不变，框架按新日期）；成员没复制齐的，复制出来的当普通课
    const sidMap={}, newSeries=[], bySer={};
    rows.forEach(r=>{ if(r.series) (bySer[r.series]=bySer[r.series]||[]).push(r); });
    Object.entries(bySer).forEach(([sid,rs])=>{
      const old=serById(sid); if(!old||rs.length!==serMembersOf(sid).length) return;
      const nsid=`ser-${stamp}-${Math.random().toString(36).slice(2,6)}`; sidMap[sid]=nsid;
      newSeries.push({ id:nsid, name:old.name, mode:old.mode, major:old.major, first_session_date:rs.map(r=>r.first).sort()[0], weekdays:old.weekdays,
        time_range:old.time_range||null, campus:old.campus, holiday_except:plan.exceptStr||null });
    });
    rows.forEach((r,ri)=>{
      const src=r.c;
      const newId=`c-${stamp}-${ri}-${Math.random().toString(36).slice(2,5)}`;
      const newFirst=r.first,newStart=r.dates[0],newEnd=r.dates[r.dates.length-1];
      const autoName=r.auto;
      const periodPart={period:/^\d{4}年\d{1,2}月$/.test(autoName)?stripPeriodYear(autoName):periodFromDate(newFirst),period_override:autoName,period_auto:true};
      const nc={...src,id:newId,...periodPart,first_session_date:newFirst,start_date:newStart,end_date:newEnd,holiday_except:plan.exceptStr||null,skip_dates:''};
      delete nc.created_at;
      if(src.series_id&&sidMap[src.series_id]) nc.series_id=sidMap[src.series_id]; else { nc.series_id=null; nc.series_order=null; }
      newCourses.push(nc);
      const old=cachedSessions.filter(s=>s.course_id===src.id&&!s.is_cancelled)
        .sort((a,b)=>((a.session_number||999)-(b.session_number||999))||a.session_date.localeCompare(b.session_date));
      const defT=acSingleTeacher(src.teacher);
      r.dates.forEach((date,i)=>{
        const o=old[i]||{};
        newSessions.push({
          id:`s-${stamp}-${ri}-${i}-${Math.random().toString(36).slice(2,4)}`,
          course_id:newId,course_name:src.name,major:src.major,
          session_date:date,session_number:i+1,
          time_range:src.time_range,teacher:o.session_teacher||defT,
          session_title:o.session_title||'',session_teacher:o.session_teacher||defT,
          delivery:src.delivery,campus:src.campus,actual_hours:src.actual_hours,
          homework_enabled:src.homework_enabled||false,
          homework_questions:o.homework_questions==null?null:o.homework_questions,
          homework_note:o.homework_note==null?null:o.homework_note,
          confirmed:false,
        });
      });
      items.push({course:nc,dates:r.dates});
    });
    if(newSeries.length){ const sr=await sb('/rest/v1/course_series','POST',newSeries); cachedSeries.unshift(...(Array.isArray(sr)&&sr.length===newSeries.length?sr:newSeries)); }
    const cres=await sb('/rest/v1/courses','POST',newCourses);
    const created=Array.isArray(cres)&&cres.length===newCourses.length?cres:newCourses;
    cachedCourses.push(...created);
    for(let i=0;i<newSessions.length;i+=20){
      const chunk=newSessions.slice(i,i+20);
      const sres=await sb('/rest/v1/course_sessions','POST',chunk);
      cachedSessions.push(...(Array.isArray(sres)?sres:chunk));
    }
    const cnt={};
    newCourses.forEach(c=>{ const k=periodKeyOf(c); cnt[k]=(cnt[k]||0)+1; });
    coursesPeriodFilter=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a])[0];
    document.getElementById('pcpOv')?.remove();
    pcpState=null;
    switchPage('courses');
    courseConfirmOpen({title:`已整期复制 ${newCourses.length} 门课，请核对`,onEdit:openAddCourseModal,items:items.map(it=>({course:cachedCourses.find(c=>c.id===it.course.id)||it.course,dates:it.dates}))});
  }catch(e){
    alert('操作失败：'+e.message+'\n（可能已建了一部分课，请到课程统合页检查）');
    btn.textContent='重试';btn.disabled=false;
  }
}

// ── 休讲调整（标记休讲 + 内容顺延 + 末尾补课）──
// 顺延时补课日默认值：最后一回之后、固定星期的下一天，跳过全局假期
function rsAutoMakeupDate(courseId){
  const course=cachedCourses.find(c=>c.id===courseId);
  const weekdays=parseWeekdays(course?.weekdays||'');
  const act=cachedSessions.filter(s=>s.course_id===courseId&&!s.is_cancelled).sort((a,b)=>a.session_date.localeCompare(b.session_date));
  const last=act[act.length-1]; if(!last) return '';
  const fmtD=dt=>dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0');
  const d=new Date(last.session_date+'T12:00:00');
  do{ d.setDate(d.getDate()+1); } while( (weekdays.length && !weekdays.includes(d.getDay())) || (typeof dateInHoliday==='function' && dateInHoliday(fmtD(d))) );
  return fmtD(d);
}
let rsMode='shift';
function rsSetMode(m){
  rsMode=m;
  document.getElementById('rs_mode_shift').classList.toggle('active',m==='shift');
  document.getElementById('rs_mode_move').classList.toggle('active',m==='move');
  document.getElementById('rs_pane_shift').style.display=m==='shift'?'':'none';
  document.getElementById('rs_pane_move').style.display=m==='move'?'':'none';
  document.getElementById('rs_ok_btn').textContent=m==='shift'?'确认休讲并顺延':'确认改日期';
  if(typeof serRsDraw==='function') serRsDraw();
  rsCheck();
}
// 返回错误文字（不能确认）；同时刷新提示
function rsCheck(){
  const id=document.getElementById('rs_session_id').value;
  const t=cachedSessions.find(x=>x.id===id); const w=document.getElementById('rs_warn'); w.textContent='';
  if(!t) return '';
  if(rsMode==='shift'){
    const d=document.getElementById('rs_make_date').value;
    const act=cachedSessions.filter(s=>s.course_id===t.course_id&&!s.is_cancelled).sort((a,b)=>a.session_date.localeCompare(b.session_date));
    const last=act[act.length-1];
    if(!d) return '请选择补课日期';
    if(last&&d<=last.session_date){ const m=`补课日期要在最后一回（${ccMD(last.session_date)}）之后`; w.textContent=m; return m; }
  } else {
    const d=document.getElementById('rs_new_date').value;
    if(!d) return '请选择新日期';
    const same=cachedSessions.find(s=>s.course_id===t.course_id&&s.id!==t.id&&!s.is_cancelled&&s.session_date===d);
    if(same) w.textContent=`这一天已经有第 ${same.session_number} 回（可以继续）`;
  }
  return '';
}
function openReschedule(sessionId, mode){
  const s=cachedSessions.find(x=>x.id===sessionId);
  if(!s) return;
  if(s.is_cancelled){ alert('该课次已标记为休讲'); return; }
  const course=cachedCourses.find(c=>c.id===s.course_id);
  const act=cachedSessions.filter(x=>x.course_id===s.course_id&&!x.is_cancelled).sort((a,b)=>a.session_date.localeCompare(b.session_date));
  const last=act[act.length-1]||s;
  document.getElementById('rs_session_id').value=sessionId;
  document.getElementById('reschedule_sub').textContent=`${s.course_name} 第${s.session_number}回 · ${s.session_date}`;
  document.getElementById('rs_orig_date').value=s.session_date;
  document.getElementById('rs_reason').value='老师请假';
  document.getElementById('rs_note').value='';
  document.getElementById('rs_make_date').value=(typeof serChainMakeDate==='function'&&serChainMakeDate(sessionId))||rsAutoMakeupDate(s.course_id);
  if(typeof serRsScope!=='undefined') serRsScope='all';
  document.getElementById('rs_make_time').value=last.time_range||course?.time_range||'';
  document.getElementById('rs_new_date').value='';
  document.getElementById('rs_new_time').value=s.time_range||course?.time_range||'';
  rsSetMode(mode==='move'?'move':'shift');
  document.getElementById('rescheduleModal').classList.add('open');
}

// ── 改单回日期/时间（编辑课程改单回、休讲弹窗「改到别的日期」共用）：回数、内容、老师都不动 ──
function csOrigTag(s,course){
  if(!s.orig_date) return '';
  const sameDay=s.orig_date===s.session_date;
  const txt=sameDay?`（原 ${ccMD(s.orig_date)} ${s.orig_time_range||''}）`:`（原 ${ccMD(s.orig_date)}）`;
  const tip=[`原 ${ccMD(s.orig_date)}${s.orig_time_range?' '+s.orig_time_range:''}`, s.change_reason?'原因：'+s.change_reason:'', s.changed_by?'修改人：'+s.changed_by:'', s.changed_at?'时间：'+String(s.changed_at).slice(0,16).replace('T',' '):''].filter(Boolean).join('\n');
  return `<span title="${ccEsc(tip)}" style="font-size:9px;color:#d9822b;white-space:nowrap">${ccEsc(txt)}</span>`;
}
// 这一回单独改成线上：格子里的小标签（有自备链接的悬停显示链接）
function csOnlineTag(s){
  if(typeof solIsOnline!=='function'||!solIsOnline(s)) return '';
  if(solNeedLink(s)) return `<span title="还没有会议链接" style="font-size:9px;color:#c0392b;white-space:nowrap;border:1px solid #e8b4ac;border-radius:2px;padding:0 3px;font-weight:600">线上</span>`;
  const tip=s.meeting_url?'自备链接：'+s.meeting_url:'这一回改成线上';
  return `<span title="${ccEsc(tip)}" style="font-size:9px;color:#2a6fb0;white-space:nowrap;border:1px solid #b9d3ee;border-radius:2px;padding:0 3px">线上</span>`;
}
// 补链接：弹一个小输入框，填 http 链接后保存；填完标签变回「线上」，顶部提醒消失
function csFillLink(sessionId){
  const s=cachedSessions.find(x=>x.id===sessionId); if(!s) return;
  const ov=ccOverlay('csLinkOv'), e=ccEsc;
  ov.innerHTML=`<div style="${CC_BOX}"><div style="padding:14px 18px;border-bottom:1px solid var(--border,#e2ded6);font-size:15px;font-weight:600">补会议链接：${e(s.course_name||'')} 第 ${e(s.session_number||'?')} 回 ${e(ccMD(s.session_date))}</div>
    <div style="padding:12px 18px"><input id="csLinkIn" type="text" value="${e(s.meeting_url||'')}" placeholder="https://meeting.tencent.com/…" style="width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid var(--border,#e2ded6);border-radius:6px"><div style="font-size:12px;color:#888;margin:8px 0 3px">主持人密钥（可不填，只有老师能看到，只用于这一回）</div><input id="csHostIn" type="text" value="${e(s.host_key||'')}" style="width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid var(--border,#e2ded6);border-radius:6px"><div id="csLinkErr" style="color:#a33;font-size:12px;margin-top:4px;min-height:16px"></div></div>
    <div style="padding:10px 18px;border-top:1px solid var(--border,#e2ded6);display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn btn-outline btn-sm" id="csLinkNo" style="padding:6px 16px;cursor:pointer">取消</button><button type="button" class="btn btn-primary btn-sm" id="csLinkOk" style="padding:6px 16px;cursor:pointer">保存</button></div></div>`;
  ov.querySelector('#csLinkNo').onclick=()=>ov.remove();
  ov.querySelector('#csLinkOk').onclick=async()=>{
    const v=ov.querySelector('#csLinkIn').value.trim();
    if(!solLinkOk(v)){ ov.querySelector('#csLinkErr').textContent='链接要以 http 开头'; return; }
    try{ s.meeting_url=await solSetLink(s,v,ov.querySelector('#csHostIn').value); ov.remove(); renderCoursesPage(document.getElementById('mainContent')); }
    catch(er){ ov.querySelector('#csLinkErr').textContent='保存失败：'+er.message; }
  };
  setTimeout(()=>{ const i=ov.querySelector('#csLinkIn'); if(i) i.focus(); },0);
}
// 课程安排页顶部：线上但还没填链接的回次，一行一条；距离上课 ≤ 2 天的排前面并加深；点一下跳到那门课
function renderOnlineLinkBox(){
  const box=document.getElementById('onlineLinkBox'); if(!box) return;
  const today=localDateStr(), dayN=d=>Math.round((new Date(d+'T12:00:00')-new Date(today+'T12:00:00'))/86400000);
  const list=cachedSessions.filter(s=>!s.is_cancelled&&s.session_date>=today&&solNeedLink(s))
    .sort((a,b)=>(dayN(a.session_date)<=2?0:1)-(dayN(b.session_date)<=2?0:1)||a.session_date.localeCompare(b.session_date));
  if(!list.length){ box.innerHTML=''; return; }
  const row=s=>{ const urgent=dayN(s.session_date)<=2, c=cachedCourses.find(x=>x.id===s.course_id)||{};
    return `<div onclick="acFocusCourse('${s.course_id}')" style="cursor:pointer;padding:2px 0;${urgent?'color:#a02010;font-weight:600':''}">《${ccEsc(s.course_name||c.name||'')}》第 ${ccEsc(s.session_number||'?')} 回 ${ccEsc(ccMD(s.session_date))} 线上，还没有会议链接${urgent?'（快上课了）':''}</div>`; };
  box.innerHTML=`<div style="border:1px solid #e8b4ac;border-radius:6px;padding:8px 12px;margin-bottom:12px;background:#fdf1ee;font-size:12px"><div style="color:#a02010;margin-bottom:2px">还没有会议链接的线上课（${list.length}）　点一行跳到那门课，在格子里点「补链接」</div>${list.slice(0,5).map(row).join('')}${list.length>5?`<details><summary style="cursor:pointer;color:var(--text-3)">显示更多（还有 ${list.length-5} 回）</summary>${list.slice(5).map(row).join('')}</details>`:''}</div>`;
}
// 撤回线上：改回课程原来的上课方式，清链接 / 会议账号占用，然后重新检查教室
async function revertSessionOnline(sessionId){
  const s=cachedSessions.find(x=>x.id===sessionId); if(!s||!solIsOnline(s)){ alert('这一回没有单独改成线上'); return; }
  const course=cachedCourses.find(c=>c.id===s.course_id)||{};
  if(!confirm(`第 ${s.session_number||'?'} 回 ${ccMD(s.session_date)} 撤回线上，改回课程原来的上课方式？\n自备链接 / 会议账号占用会清掉，然后重新检查教室。`)) return;
  try{
    await solRevertOnline({ course, session:s, who:csWho(), ackAdmin:true });
    Object.assign(s,{ delivery:course.delivery||null, campus:course.campus||null, delivery_set:false, meeting_url:null, host_key:null });
    renderCoursesPage(document.getElementById('mainContent'));
    const tm=s.time_range||course.time_range||'';
    try{ await srmOpen({ course, sessions:cachedSessions.filter(x=>x.course_id===s.course_id),
      changes:[{ id:s.id, num:s.session_number, from:null, to:{ date:s.session_date, time:tm, cancelled:false } }] }); }
    catch(e){ console.warn('教室确认弹框失败', e); }
  }catch(e){ alert('撤回失败：'+e.message); }
}
// 记「原来的日子」：orig_date 还是空才写（永远记最早的）；改回原样就清空
const CS_ORIG_CLEAR={ orig_date:null, orig_time_range:null, change_reason:null, changed_by:null, changed_at:null };
function csSameSpan(x,y){ const p=timeRangesSpan(x||''),q=timeRangesSpan(y||''); return p.start===q.start&&p.end===q.end; }
function csWho(){ return ((typeof ACCESS_KEY!=='undefined'&&ACCESS_KEY&&ACCESS_KEY.label)||(typeof ADMIN_EMAIL!=='undefined'&&ADMIN_EMAIL)||'管理员').replace(/^管理模式\s*·\s*/,''); }
// s：回次（可能已带 orig_*）；old/nu：{date,time}；返回要附加到 PATCH 的字段（没变动返回 {}）
function csOrigPatch(s, old, nu, reason){
  if(old.date===nu.date&&csSameSpan(old.time,nu.time)) return {};
  const oDate=s.orig_date||old.date;
  const oTime=s.orig_date?(s.orig_time_range||''):(old.time||'');
  if(nu.date===oDate&&csSameSpan(nu.time,oTime)) return Object.assign({},CS_ORIG_CLEAR);
  return { orig_date:oDate, orig_time_range:oTime, change_reason:reason||'', changed_by:csWho(), changed_at:new Date().toISOString() };
}
async function csMoveSessionDate(sessionId, newDate, newTime, reason){
  const s=cachedSessions.find(x=>x.id===sessionId); if(!s) throw new Error('找不到该课次');
  const course=cachedCourses.find(c=>c.id===s.course_id);
  const old={ date:s.session_date, time:s.time_range||course?.time_range||'' };
  const tr=newTime||old.time;
  const patch=Object.assign({ session_date:newDate, time_range:tr, actual_hours:trSessionHours(tr,course?.actual_hours) },
    csOrigPatch(s,old,{date:newDate,time:tr},reason));
  await sb(`/rest/v1/course_sessions?id=eq.${sessionId}`,'PATCH',patch);
  Object.assign(s,patch);
  return s;
}
const CS_ORIG_KEYS=['orig_date','orig_time_range','change_reason','changed_by','changed_at'];
// 格子上的「撤回」：改回 orig_date / orig_time_range，清空记录
async function revertSessionMove(sessionId){
  const s=cachedSessions.find(x=>x.id===sessionId);
  if(s&&!s.orig_date&&solIsOnline(s)) return revertSessionOnline(sessionId);   // 只改成线上、没改过日期：只撤回线上
  if(!s||!s.orig_date){ alert('这一回没有改过日期'); return; }
  const course=cachedCourses.find(c=>c.id===s.course_id);
  const oTime=s.orig_time_range||course?.time_range||'';
  if(!confirm(`把第 ${s.session_number} 回改回原来的 ${ccMD(s.orig_date)}${oTime?' '+oTime:''}？${solIsOnline(s)?'\n这一回的「改成线上」也会一起撤回（改回课程原来的上课方式）。':''}`)) return;
  const from={ date:s.session_date, time:s.time_range||course?.time_range||'' };
  try{
    if(solIsOnline(s)){ await solRevertOnline({ course:course||{}, session:s, who:csWho(), ackAdmin:true }); Object.assign(s,{ delivery:course?.delivery||null, campus:course?.campus||null, delivery_set:false, meeting_url:null, host_key:null }); }
    const patch=Object.assign({ session_date:s.orig_date, time_range:oTime, actual_hours:trSessionHours(oTime,course?.actual_hours) }, CS_ORIG_CLEAR);
    const to={ date:patch.session_date, time:oTime };
    await sb(`/rest/v1/course_sessions?id=eq.${sessionId}`,'PATCH',patch);
    Object.assign(s,patch);
    try{
      const ds=cachedSessions.filter(x=>x.course_id===s.course_id&&!x.is_cancelled).map(x=>x.session_date).sort();
      if(course&&ds.length&&ds[ds.length-1]!==course.end_date){ await sb(`/rest/v1/courses?id=eq.${course.id}`,'PATCH',{end_date:ds[ds.length-1]}); course.end_date=ds[ds.length-1]; }
    }catch(e){}
    renderCoursesPage(document.getElementById('mainContent'));
    alert(`已把第 ${s.session_number} 回改回 ${ccMD(to.date)}${oTime?' '+oTime:''}。`);
    try{ await srmOpen({ course, sessions:cachedSessions.filter(x=>x.course_id===s.course_id),
      changes:[{ id:s.id, num:s.session_number, from:{ date:from.date, time:from.time, cancelled:false }, to:{ date:to.date, time:to.time||from.time, cancelled:false } }] }); }
    catch(e){ console.warn('教室确认弹框失败', e); }
  }catch(e){ alert('操作失败：'+e.message); }
}
async function confirmReschedMove(){
  const id=document.getElementById('rs_session_id').value;
  const reason=document.getElementById('rs_reason').value;
  const note=document.getElementById('rs_note').value.trim();
  const t=cachedSessions.find(x=>x.id===id); if(!t){alert('找不到该课次');return}
  const nd=document.getElementById('rs_new_date').value;
  const nt=normalizeTimeRanges(document.getElementById('rs_new_time').value||'');
  const course=cachedCourses.find(c=>c.id===t.course_id);
  const old={ date:t.session_date, time:t.time_range||course?.time_range||'' };
  if(nd===old.date&&nt===old.time){ alert('日期和时间都没变'); return; }
  const same=cachedSessions.find(s=>s.course_id===t.course_id&&s.id!==t.id&&!s.is_cancelled&&s.session_date===nd);
  if(same&&!confirm(`这一天已经有第 ${same.session_number} 回，仍要改到这一天吗？`)) return;
  try{
    const num=t.session_number;
    await csMoveSessionDate(id,nd,nt,reason+(note?'：'+note:''));
    // 同步 sched：课程结束日期跟着最后一回
    try{
      const ds=cachedSessions.filter(x=>x.course_id===t.course_id&&!x.is_cancelled).map(x=>x.session_date).sort();
      if(course&&ds.length&&ds[ds.length-1]!==course.end_date){
        await sb(`/rest/v1/courses?id=eq.${course.id}`,'PATCH',{end_date:ds[ds.length-1]}); course.end_date=ds[ds.length-1];
      }
    }catch(e){}
    closeModal('rescheduleModal');
    renderCoursesPage(document.getElementById('mainContent'));
    const line=`第 ${num} 回 ${ccMD(old.date)} → ${ccMD(nd)}${nt?' '+nt:''}（${reason}${note?'：'+note:''}）`;
    courseConfirmOpen({ title:'课程已修改，请核对', onEdit:openAddCourseModal, items:[{
      course, dates:cachedSessions.filter(s=>s.course_id===t.course_id&&!s.is_cancelled).map(s=>s.session_date),
      notes:[line,'单回日期有变动（改期 / 休讲顺延 / 新增课次），可能影响腾讯会议安排，请到排课系统确认'] }] });
    try{
      await srmOpen({ course, sessions:cachedSessions.filter(s=>s.course_id===t.course_id),
        changes:[{ id, num, from:{ date:old.date, time:old.time, cancelled:false }, to:{ date:nd, time:nt||old.time, cancelled:false } }] });
    }catch(e){ console.warn('教室确认弹框失败', e); }
  }catch(e){ alert('操作失败：'+e.message); }
}
// 休讲并顺延的核心：一门课、一回（休讲、内容顺延、末尾补一回）。返回弹教室确认要用的信息
async function rsDoShift(target, reason, note, newDateStr, makeTime){
  const id=target.id, courseId=target.course_id;
  const allSessions=cachedSessions.filter(s=>s.course_id===courseId&&!s.is_cancelled).sort((a,b)=>a.session_date.localeCompare(b.session_date));
  const idx=allSessions.findIndex(s=>s.id===id);
  if(idx===-1) throw new Error('找不到该课次');
  const course=cachedCourses.find(c=>c.id===courseId);
  const origTarget={ date:target.session_date, time:target.time_range||course?.time_range||'', num:target.session_number };   // 弹框用：休讲前的样子
  const lastSession=allSessions[allSessions.length-1];
  const lastNum=lastSession.session_number;   // 顺延前的最后回数（下面第 2 步会把 lastSession 的回数减 1，先记下来）
  const after=allSessions.slice(idx+1); // 休讲之后的所有课次（日期固定，等待填入顺延后的内容）
  let newSession;   // 在块外声明：块里赋值，函数末尾 return 要用
  {
    // ── 第一步：在做任何修改之前，构造完整的「内容链」快照 ──
    // 内容链 = [target自己原本的内容, after[0]原本的内容, after[1]原本的内容, ..., after[n-1]原本的内容]
    // 共 after.length + 1 份，要依次贴到 [after[0]的日期, after[1]的日期, ..., after[n-1]的日期, 新增日期] 这 after.length+1 个日期上
    const contentChain = [
      { session_title: target.session_title, teacher: target.teacher, session_teacher: target.session_teacher },
      ...after.map(s => ({ session_title: s.session_title, teacher: s.teacher, session_teacher: s.session_teacher }))
    ];
    // contentChain[0] 是休讲那天原本的内容 → 贴到 after[0] 的日期上
    // contentChain[1] 是 after[0] 原本的内容 → 贴到 after[1] 的日期上
    // ...
    // contentChain[after.length] 是 after[after.length-1]（也就是 lastSession）原本的内容 → 贴到新增日期上

    // 1. 标记休讲：日期不变，不计入回数，内容清空
    await sb(`/rest/v1/course_sessions?id=eq.${id}`,'PATCH',{
      is_cancelled:true,
      cancel_reason:reason,
      cancel_note:note||null,
      session_title:'休讲',
      session_teacher:'',
    });
    target.is_cancelled=true; target.cancel_reason=reason; target.cancel_note=note||null;
    target.session_title='休讲'; target.session_teacher='';

    // 2. after 中每节课：日期不变，session_number 减 1，内容＝contentChain 中对应的「前一份」内容
    //    session_teacher 为空时退回用 teacher 字段兜底，避免老师端按 session_teacher 查询时漏掉这节课
    for(let i=0;i<after.length;i++){
      const s=after[i];
      const content=contentChain[i]; // 注意：是 contentChain[i] 不是 [i+1]，因为 contentChain[0] 就是要贴给 after[0] 的
      const teacherVal = content.teacher || s.teacher;
      const patch={
        session_number: s.session_number - 1,
        session_title: content.session_title || '',
        teacher: teacherVal,
        session_teacher: content.session_teacher || teacherVal || '',
      };
      await sb(`/rest/v1/course_sessions?id=eq.${s.id}`,'PATCH',patch);
      Object.assign(s,patch);
    }

    // 3. 新增补课日期，内容＝contentChain 最后一项（原本 lastSession 自己的内容）
    //    补课日跳过全局假期（与 sched 一致），避免补到放假日
    const newTimeStr=normalizeTimeRanges(makeTime||'')||lastSession.time_range;
    const lastContent=contentChain[contentChain.length-1];
    const newTeacherVal = lastContent.teacher || lastSession.teacher;

    newSession={
      id:`s-${Date.now()}-${Math.random().toString(36).slice(2,5)}`,
      course_id:courseId,course_name:lastSession.course_name,major:lastSession.major,
      session_date:newDateStr,session_number:lastNum, // 原始最后编号（顺延前）
      time_range:newTimeStr,actual_hours:trSessionHours(newTimeStr,course?.actual_hours)||lastSession.actual_hours,
      delivery:lastSession.delivery,campus:lastSession.campus,
      teacher:newTeacherVal,
      session_title:lastContent.session_title||'',
      session_teacher:lastContent.session_teacher||newTeacherVal||'',
      homework_enabled:lastSession.homework_enabled,confirmed:lastSession.confirmed,
      is_cancelled:false
    };
    const sres=await sb('/rest/v1/course_sessions','POST',[newSession]);
    cachedSessions.push(Array.isArray(sres)?sres[0]:newSession);

    // 同步给 sched：休讲日加进 courses.skip_dates + 更新 end_date（排课读的就是这份课程，改了就一致）
    try{
      const co=cachedCourses.find(x=>x.id===courseId);
      const skipSet=new Set(((co?.skip_dates)||'').split(',').map(s=>s.trim()).filter(Boolean));
      skipSet.add(target.session_date);
      const newSkip=[...skipSet].sort().join(',');
      await sb(`/rest/v1/courses?id=eq.${courseId}`,'PATCH',{skip_dates:newSkip,end_date:newDateStr});
      if(co){ co.skip_dates=newSkip; co.end_date=newDateStr; }
    }catch(e){ /* 同步失败不阻断休讲本身 */ }

  }
  return { target, newSession, origTarget, newDateStr, courseId, course };
}
// 弹教室确认（一门课）
async function rsRoomConfirm(r){
  try{
    await srmOpen({ course:cachedCourses.find(x=>x.id===r.courseId), sessions:cachedSessions.filter(s=>s.course_id===r.courseId),
      changes:[
        { id:r.target.id, num:r.origTarget.num, from:{ date:r.origTarget.date, time:r.origTarget.time, cancelled:false }, to:{ date:r.target.session_date, time:r.origTarget.time, cancelled:true } },
        { id:r.newSession.id, num:r.newSession.session_number, from:null, to:{ date:r.newDateStr, time:r.newSession.time_range||r.course?.time_range||'', cancelled:false } },
      ] });
  }catch(e){ console.warn('教室确认弹框失败', e); }
}
async function confirmReschedule(){
  const rsErr=rsCheck(); if(rsErr){ alert(rsErr); return; }
  if(rsMode==='move') return confirmReschedMove();
  const id=document.getElementById('rs_session_id').value;
  const reason=document.getElementById('rs_reason').value;
  const note=document.getElementById('rs_note').value;
  const target=cachedSessions.find(x=>x.id===id);
  if(!target){alert('找不到该课次');return}
  if(target.is_cancelled){alert('该课次已经是休讲');return}
  const courseId=target.course_id;
  const allSessions=cachedSessions.filter(s=>s.course_id===courseId&&!s.is_cancelled);
  if(!allSessions.some(s=>s.id===id)){alert('找不到该课次');return}
  const course=cachedCourses.find(c=>c.id===courseId);
  const ser=typeof serOf==='function'?serOf(course):null;
  // 系列课：同日分段可以选「这一天整个系列」；接续要先列出后面成员的变动
  let siblings=[];   // 同日分段 · 整个系列：这一天其他成员的同一回
  if(ser&&(ser.mode==='split'||ser.mode==='mixed')&&serRsScope==='all'){
    serMembersOf(ser.id).forEach(c=>{ if(c.id===courseId) return; const t=cachedSessions.find(x=>x.course_id===c.id&&!x.is_cancelled&&x.session_date===target.session_date); if(t) siblings.push(t); });
  }
  let extra='';
  if(serChained(ser)) extra='\n\n⛓ 系列《'+ser.name+'》（'+serModeLabel(ser.mode)+'）：\n'+serChainPreviewText(courseId);
  if(siblings.length) extra='\n\n⛓ 系列《'+ser.name+'》（'+serModeLabel(ser.mode)+'）：这一天整个系列一起休讲，各自末尾补一回'+(ser.mode==='mixed'?'（补在各自那条线的下一个位置）':'，补在同一天')+'：\n'+siblings.map(t=>'　'+t.course_name+' 第 '+t.session_number+' 回').join('\n')+(ser.mode==='mixed'?'\n\n各条线后面的课也会整体往后挪一个上课日。':'');
  if(!confirm(`确认将 ${target.session_date}（第${target.session_number}回）标记为休讲？\n该日期作废、不计入回数。被休讲掉的内容（连同之后所有内容）整体顺延一位，末尾新增一个日期承接原本最后一回的内容。${extra}\n\n如需更精细的手动调整（如改回数、改日期），可在「编辑课程」的单回明细表中直接修改。`)) return;
  try{
    const makeDate=document.getElementById('rs_make_date').value, makeTime=document.getElementById('rs_make_time').value;
    // 混合：别的线的补课日各按自己那条线算（要在任何改动之前算好）
    const sibMake=siblings.map(t=>ser.mode==='mixed'?(serChainMakeDate(t.id)||makeDate):makeDate);
    const results=[ await rsDoShift(target,reason,note,makeDate,makeTime) ];
    for(let i=0;i<siblings.length;i++) results.push(await rsDoShift(siblings[i],reason,note,sibMake[i],''));
    let chain=null;
    if(serChained(ser)){
      try{
        const ids=[courseId].concat(siblings.map(t=>t.course_id)), parts=[];
        for(const cid of ids){ const r=await serChainAfterShift(cid); if(r) parts.push(r); }
        if(parts.length) chain={ mv:[].concat(...parts.map(x=>x.mv)), lines:[].concat(...parts.map(x=>x.lines)) };
      }catch(e){ alert('后面成员的顺延没有完成：'+e.message+'\n请到课程安排里检查'); }
    }
    closeModal('rescheduleModal');
    renderCoursesPage(document.getElementById('mainContent'));
    alert(`已将 ${target.session_date} 标记为休讲，内容顺延，末尾 ${makeDate} 补第${results[0].newSession.session_number}回。`+
      (siblings.length?`\n同一系列另外 ${siblings.length} 门课这一天也已休讲，各自末尾补一回${ser.mode==='mixed'?'':'，补在 '+makeDate}。`:'')+
      (chain?`\n\n系列里后面的课已整体往后挪一个上课日：\n`+chain.lines.join('\n'):''));
    for(const r of results) await rsRoomConfirm(r);
    if(chain) await serRoomConfirm(chain);
  }catch(e){alert('操作失败：'+e.message)}
}

// ── 撤回休讲（和「休讲并顺延」相反：这天恢复上课，之后每回内容前移一位，最后一回删除）──
async function undoCancelSession(sessionId, opts){
  opts=opts||{};
  const target=cachedSessions.find(x=>x.id===sessionId);
  if(!target||!target.is_cancelled){ alert('该课次不是休讲'); return; }
  const courseId=target.course_id;
  const course=cachedCourses.find(c=>c.id===courseId);
  // 休讲日之后的正常课次（按日期）；最后一个就是当初顺延补出来的那一回
  const L=cachedSessions.filter(s=>s.course_id===courseId&&!s.is_cancelled&&s.session_date>target.session_date).sort((a,b)=>a.session_date.localeCompare(b.session_date));
  const last=L[L.length-1]||null;
  const _ser=typeof serOf==='function'?serOf(course):null;
  const _sibs=(_ser&&(_ser.mode==='split'||_ser.mode==='mixed'))?serMembersOf(_ser.id).filter(c=>c.id!==courseId).map(c=>cachedSessions.find(x=>x.course_id===c.id&&x.is_cancelled&&x.session_date===target.session_date)).filter(Boolean):[];
  const _chainTxt=(serChained(_ser)&&serLaneLater(_ser,course).length)?`\n\n⛓ 系列《${_ser.name}》（接续）：后面的课会整体往前收一个上课日。`:'';
  if(!opts.silent&&!confirm(`确认撤回 ${target.session_date} 的休讲？\n这天恢复上课，之后每一回的内容（标题、老师）整体前移一位，${last?`最后一回（${last.session_date}）会被删除。`:'之后没有课次，不删除任何课次。'}${_chainTxt}\n\n只适用于「休讲并顺延」做出来的休讲；其他情况请到「编辑课程」的单回明细里手动改。`)) return;
  if(last){
    const recs=await sb(`/rest/v1/session_records?session_id=eq.${last.id}&select=id`).catch(()=>[]);
    if(recs&&recs.length){ alert(`无法撤回：最后一回（${last.session_date}）已有出席/作业记录，不能删除。`); return; }
  }
  try{
    const origTime=target.time_range||course?.time_range||'';
    const lastInfo=last?{ id:last.id, num:last.session_number, date:last.session_date, time:last.time_range||course?.time_range||'' }:null;
    // 内容链：target ← L[0]，L[i] ← L[i+1]，L[末] 删除
    const chain=L.map(x=>({ session_title:x.session_title||'', teacher:x.teacher, session_teacher:x.session_teacher }));
    const tp=L.length?{ session_title:chain[0].session_title, teacher:chain[0].teacher||target.teacher, session_teacher:chain[0].session_teacher||chain[0].teacher||target.teacher||'' }:{ session_title:'', session_teacher:target.session_teacher||'' };
    const tPatch=Object.assign({ is_cancelled:false, cancel_reason:null, cancel_note:null }, tp);
    await sb(`/rest/v1/course_sessions?id=eq.${sessionId}`,'PATCH',tPatch);
    Object.assign(target,tPatch);
    for(let i=0;i<L.length-1;i++){
      const c=chain[i+1], x=L[i];
      const patch={ session_number:(x.session_number||0)+1, session_title:c.session_title, teacher:c.teacher||x.teacher, session_teacher:c.session_teacher||c.teacher||x.teacher||'' };
      await sb(`/rest/v1/course_sessions?id=eq.${x.id}`,'PATCH',patch);
      Object.assign(x,patch);
    }
    if(last){
      await sb(`/rest/v1/course_sessions?id=eq.${last.id}`,'DELETE');
      cachedSessions=cachedSessions.filter(x=>x.id!==last.id);
    }
    // 课程：休讲日从 skip_dates 去掉，结束日期＝现在最后一回
    try{
      const skip=((course?.skip_dates)||'').split(',').map(v=>v.trim()).filter(Boolean).filter(d=>d!==target.session_date).join(',');
      const ds=cachedSessions.filter(x=>x.course_id===courseId&&!x.is_cancelled).map(x=>x.session_date).sort();
      const upd={ skip_dates:skip }; if(ds.length) upd.end_date=ds[ds.length-1];
      await sb(`/rest/v1/courses?id=eq.${courseId}`,'PATCH',upd);
      if(course) Object.assign(course,upd);
    }catch(e){ /* 同步失败不阻断 */ }
    let _chain=null;
    if(serChained(_ser)){ try{ _chain=await serChainAfterUndo(courseId); }catch(e){ alert('后面成员的前移没有完成：'+e.message+'\n请到课程安排里检查'); } }
    renderCoursesPage(document.getElementById('mainContent'));
    if(!opts.silent) alert(`已撤回 ${target.session_date} 的休讲${last?`，内容前移，已删除最后一回 ${last.session_date}`:''}。`+(_chain?`\n\n系列里后面的课已整体往前收一个上课日：\n`+_chain.lines.join('\n'):''));
    if(_chain) await serRoomConfirm(_chain);
    if(!opts.silent&&_sibs.length&&confirm(`同一系列另外 ${_sibs.length} 门课这一天也休讲了，一起撤回吗？`)){
      for(const t of _sibs){ try{ await undoCancelSession(t.id,{silent:true}); }catch(e){ alert('撤回《'+t.course_name+'》失败：'+e.message); } }
      renderCoursesPage(document.getElementById('mainContent'));
    }
    try{
      const changes=[{ id:target.id, num:target.session_number, from:null, to:{ date:target.session_date, time:origTime, cancelled:false } }];
      if(lastInfo) changes.push({ id:lastInfo.id, num:lastInfo.num, from:{ date:lastInfo.date, time:lastInfo.time, cancelled:false }, to:{ date:lastInfo.date, time:lastInfo.time, cancelled:true, removed:true } });
      await srmOpen({ course, sessions:cachedSessions.filter(x=>x.course_id===courseId), changes });
    }catch(e){ console.warn('教室确认弹框失败', e); }
  }catch(e){ alert('操作失败：'+e.message); }
}

// ── 出席・作业（see attendance.js）──

// ── Shared ──
document.querySelectorAll('.modal-overlay').forEach(m=>m.addEventListener('click',function(e){/* 点遮罩不再关闭，避免编辑时误触关闭；请用取消/关闭按钮 */}));

// ══════════════════════════════════
// SCHEDULE (课程预定) PAGE
// ══════════════════════════════════
let cachedScheduleSlots=[], cachedTeacherAvail=[], cachedTeachers=[];
let schedPeriodFilter='all', schedTypeFilter='all', schedCourseFilter='all';

function renderSchedulePage(mc){
  // 视角过滤后的课（筛选项来源，因地制宜——只列本视角实际有的期数）
  const viewCourses=cachedCourses.filter(c=>{
    if(!scopeCourse(c)) return false;
    return true;
  });
  // 带年份的期数列表（用季度 effectivePeriod，和其他页统一）
  // 只列还有课没上完的期（已全部结课的期不再显示，「全部」里仍可看到）
  const allPeriods=[...new Map(viewCourses
    .filter(c=>c.first_session_date&&!courseIsEnded(c))
    .map(c=>{const year=c.first_session_date.slice(0,4);const per=effectivePeriod(c);const key=periodKeyOf(c);return [key,{key,period:per,year}]})
  ).values()].sort((a,b)=>a.key.localeCompare(b.key));
  if(schedPeriodFilter!=='all'&&!allPeriods.some(p=>p.key===schedPeriodFilter)) schedPeriodFilter='all';

  // 按属性+期数+课程筛选
  let filteredCourses=viewCourses;
  filteredCourses=filteredCourses.filter(c=>courseTypeMatch(c,schedTypeFilter));

  if(schedPeriodFilter!=='all'){
    filteredCourses=filteredCourses.filter(c=>periodKeyOf(c)===schedPeriodFilter);
  }
  if(schedCourseFilter!=='all') filteredCourses=filteredCourses.filter(c=>c.id===schedCourseFilter);

  // 只显示有时间槽的课程的槽
  const filteredSlots=schedCourseFilter==='all'
    ?cachedScheduleSlots.filter(sl=>filteredCourses.find(c=>c.name===sl.course_name))
    :cachedScheduleSlots.filter(sl=>filteredCourses.find(c=>c.name===sl.course_name));

  const showPeriod=schedTypeFilter!=='VIP';

  mc.innerHTML=`
  <div class="page-header">
    <div class="section-title">课程预定</div>
    <div style="display:flex;gap:8px">
      <button class="btn btn-danger btn-sm" onclick="clearAllScheduleSlots()" style="font-size:11px">🗑 清空全部</button>
      ${mgrPageAllowed('teachers')?`<button class="btn btn-primary btn-sm" onclick="switchPage('teachers')">👤 管理老师</button>`:''}
      <button class="btn btn-outline btn-sm" onclick="openCreateSlots()">＋ 创建时间槽</button>
    </div>
  </div>

  <div style="display:flex;gap:16px;margin-bottom:14px;flex-wrap:wrap;align-items:flex-start">
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">课程属性</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${['all','专业课','共通课','班课',...(cachedCourses.some(c=>(c.course_type||'').includes('VIP'))?['VIP']:[])].map((t,i)=>`<div class="filter-chip${schedTypeFilter===t?' active':''}" onclick="setSchedType('${t}',this)" style="font-size:11px;padding:3px 10px">${i===0?'全部':(t==='VIP'?'VIP（旧）':t)}</div>`).join('')}
      </div>
    </div>
    ${showPeriod?`<div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">期数</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${chipFold([{on:schedPeriodFilter==='all',html:`<div class="filter-chip${schedPeriodFilter==='all'?' active':''}" onclick="setSchedPeriod('all',this)" style="font-size:11px;padding:3px 10px">全部</div>`}].concat(allPeriods.map(p=>({on:schedPeriodFilter===p.key,html:`<div class="filter-chip${schedPeriodFilter===p.key?' active':''}" onclick="setSchedPeriod('${p.key}',this)" style="font-size:11px;padding:3px 10px">${p.key}</div>`}))))}
      </div>
    </div>`:''}
    <div>
      <div style="font-size:10px;color:var(--text-3);letter-spacing:.06em;text-transform:uppercase;margin-bottom:5px">课程</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${chipFold([{on:schedCourseFilter==='all',html:`<div class="filter-chip${schedCourseFilter==='all'?' active':''}" onclick="setSchedCourse('all',this)" style="font-size:11px;padding:3px 10px">全部</div>`}].concat(filteredCourses.slice(0,20).map(c=>({on:schedCourseFilter===c.id,html:`<div class="filter-chip${schedCourseFilter===c.id?' active':''}" onclick="setSchedCourse('${c.id}',this)" style="font-size:11px;padding:3px 10px;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${c.name}（${c.first_session_date?periodKeyOf(c):(c.period||'')}）">${c.name}</div>`}))))}
      </div>
    </div>
  </div>

  ${!filteredSlots.length
    ?`<div class="empty" style="padding:60px 0">
        暂无排班时间槽<br>
        <span style="font-size:11px;color:var(--text-3);margin-top:6px;display:block">点击右上角「创建时间槽」，为需要确认老师的课次发送排班链接</span>
      </div>`
    :renderScheduleSlots(filteredSlots)
  }`;
}

function renderScheduleSlots(slots){
  const byCourse={};
  (slots||cachedScheduleSlots).forEach(slot=>{
    if(!byCourse[slot.course_name]) byCourse[slot.course_name]=[];
    byCourse[slot.course_name].push(slot);
  });

  return `<div style="display:flex;flex-direction:column;gap:16px">
    ${Object.entries(byCourse).map(([courseName,courseSlots])=>{
      const course=cachedCourses.find(c=>c.name===courseName)||{};
      const color=courseColor(courseName,course);
      const yearStr=course.first_session_date?.slice(0,4)||'';
      const periodStr=course.first_session_date?periodKeyOf(course):(course.period||'');
      // 按日期去重
      const byDate={};
      courseSlots.forEach(slot=>{
        if(!byDate[slot.session_date]) byDate[slot.session_date]={session_date:slot.session_date,time_range:slot.time_range,slots:[]};
        byDate[slot.session_date].slots.push(slot);
      });
      const dateSessions=Object.values(byDate).sort((a,b)=>a.session_date.localeCompare(b.session_date));
      // 从 course_sessions 读确认结果
      const confirmedFromCourse=cachedSessions.filter(s=>s.course_name===courseName&&s.session_title&&s.session_teacher);
      const confirmedCount=confirmedFromCourse.length;
      const totalCount=dateSessions.length;
      const allConfirmed=confirmedCount>=totalCount&&totalCount>0;

      return `<div style="background:var(--surface);border:1px solid var(--border);border-radius:4px;overflow:hidden">
        <div style="background:${color.bg};color:${color.text};padding:8px 14px;display:flex;align-items:center;justify-content:space-between">
          <div style="display:flex;align-items:center;gap:8px">
            <span style="font-size:12px;font-weight:600">${courseName}</span>
            ${yearStr?`<span style="font-size:10px;opacity:.6;background:rgba(0,0,0,.08);border-radius:2px;padding:1px 5px">${periodStr}</span>`:''}
            <span style="font-size:10px;opacity:.7">已确认 ${confirmedCount}/${totalCount} 回</span>
            ${allConfirmed?`<span style="font-size:10px;background:rgba(42,158,106,.25);color:#1a5a3a;border-radius:2px;padding:1px 6px;font-weight:600">✓ 排课完成</span>`:''}
          </div>
          <div style="display:flex;gap:6px;align-items:center">
            <button onclick="copyTeacherLinks('${courseName}')" style="font-size:10px;background:rgba(255,255,255,.35);border:1px solid rgba(0,0,0,.15);border-radius:2px;padding:2px 8px;cursor:pointer;font-family:inherit;color:${color.text}">📋 复制链接</button>
            <button onclick="openScheduleSummary('${courseName}')" style="font-size:10px;background:rgba(255,255,255,.5);border:1px solid rgba(0,0,0,.2);border-radius:2px;padding:2px 8px;cursor:pointer;font-family:inherit;color:${color.text};font-weight:600">📊 排课汇总</button>
            ${allConfirmed?`<button onclick="openCompleteSchedule('${courseName}')" style="font-size:10px;background:rgba(42,158,106,.2);border:1px solid rgba(42,158,106,.4);border-radius:2px;padding:2px 8px;cursor:pointer;font-family:inherit;color:#1a5a3a;font-weight:600">✓ 归档</button>`:''}
          </div>
        </div>
        <table class="student-table" style="margin:0">
          <thead><tr>
            <th style="width:55px">序号</th><th style="width:100px">日期</th><th style="width:120px">时间</th>
            <th>可上老师</th><th style="width:150px">单回内容</th><th style="width:130px">确认老师</th><th style="width:36px"></th>
          </tr></thead>
          <tbody>
            ${dateSessions.map((ds,idx)=>{
              const f=fmtSessionDate(ds.session_date);
              // 从 course_sessions 读确认结果
              const csSession=cachedSessions.find(s=>s.course_name===courseName&&s.session_date===ds.session_date&&s.session_title);
              const confirmedTitle=csSession?.session_title||'';
              const confirmedTeacher=csSession?.session_teacher||'';
              const isConfirmed=!!(confirmedTitle&&confirmedTeacher);
              // 可上老师
              const allAvailTeachers=[];
              ds.slots.forEach(slot=>{
                cachedTeacherAvail.filter(a=>a.slot_id===slot.id&&a.available).forEach(a=>{
                  if(!allAvailTeachers.find(x=>x.name===a.teacher_name))
                    allAvailTeachers.push({name:a.teacher_name,time:a.available_time||''});
                });
              });
              const allTeacherNames=[...new Set(ds.slots.flatMap(sl=>sl.teacher_names||[]))];
              const firstSlot=ds.slots[0];
              const slotIds=JSON.stringify(ds.slots.map(s=>s.id));
              return `<tr style="${isConfirmed?'background:var(--ok-bg)':''}">
                <td style="font-size:11px;color:var(--text-3)">${idx+1}</td>
                <td style="font-size:12px;font-weight:600">${f.short} <span style="color:${f.dowColor};font-size:10px">${f.dow}</span></td>
                <td style="font-size:11px">${ds.time_range||''}</td>
                <td>
                  ${allAvailTeachers.length
                    ?allAvailTeachers.map(t=>`<span style="font-size:10px;background:var(--ok-bg);color:var(--ok);border-radius:2px;padding:1px 6px;margin:1px;display:inline-block">${t.name}${t.time?' · '+t.time:''}</span>`).join('')
                    :`<span style="font-size:11px;color:var(--text-3)">等待回复</span>`}
                </td>
                <td style="font-size:11px;${isConfirmed?'color:var(--ok);font-weight:600':'color:var(--text-3)'}">
                  ${confirmedTitle||'—'}
                </td>
                <td>
                  ${isConfirmed
                    ?`<span style="color:var(--ok);font-size:11px;font-weight:600">✓ ${confirmedTeacher}</span>`
                    :`<select onchange="confirmSlotTeacher('${firstSlot?.id}',this.value)" style="font-size:11px;padding:3px 6px;width:100%">
                        <option value="">— 选择老师 —</option>
                        ${allAvailTeachers.map(t=>`<option value="${t.name}">${t.name}</option>`).join('')}
                        ${allTeacherNames.filter(n=>!allAvailTeachers.find(x=>x.name===n)).map(n=>`<option value="${n}">${n}（未回复）</option>`).join('')}
                      </select>`}
                </td>
                <td><button class="btn-ghost" onclick="deleteSessionSlots(${slotIds})">✕</button></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
    }).join('')}
  </div>`;
}


function setSchedType(t,el){schedTypeFilter=t;if(t==='VIP')schedPeriodFilter='all';renderSchedulePage(document.getElementById('mainContent'))}
function setSchedPeriod(p,el){schedPeriodFilter=p;renderSchedulePage(document.getElementById('mainContent'))}
function setSchedCourse(id,el){schedCourseFilter=id;renderSchedulePage(document.getElementById('mainContent'))}
async function clearAllScheduleSlots(){
  if(!confirm('确定清空所有排班时间槽和老师回复数据？此操作不可恢复。'))return;
  try{
    await sb('/rest/v1/teacher_availability?id=neq.null','DELETE').catch(()=>{});
    await sb('/rest/v1/schedule_slots?id=neq.null','DELETE');
    cachedScheduleSlots=[];cachedTeacherAvail=[];
    renderSchedulePage(document.getElementById('mainContent'));
    alert('已清空所有排班数据');
  }catch(e){alert('操作失败：'+e.message)}
}

async function confirmSlotTeacher(slotId,teacher){
  if(!teacher) return;
  try{
    await sb(`/rest/v1/schedule_slots?id=eq.${slotId}`,'PATCH',{confirmed_teacher:teacher,status:'confirmed'});
    const slot=cachedScheduleSlots.find(s=>s.id===slotId);
    if(slot){slot.confirmed_teacher=teacher;slot.status='confirmed'}
    // 同步到 course_sessions
    if(slot?.session_id){
      await sb(`/rest/v1/course_sessions?id=eq.${slot.session_id}`,'PATCH',{session_teacher:teacher,teacher});
      const sess=cachedSessions.find(s=>s.id===slot.session_id);
      if(sess){ sess.session_teacher=teacher; sess.teacher=teacher; }
    }
    renderSchedulePage(document.getElementById('mainContent'));
  }catch(e){alert('保存失败：'+e.message)}
}

async function unconfirmSlot(slotId){
  try{
    await sb(`/rest/v1/schedule_slots?id=eq.${slotId}`,'PATCH',{confirmed_teacher:null,confirmed_title:null,status:'pending'});
    const slot=cachedScheduleSlots.find(s=>s.id===slotId);
    if(slot){slot.confirmed_teacher=null;slot.confirmed_title=null;slot.status='pending'}
    // also clear teacher / session_teacher on course_session（一回只存一个老师名，两个字段一起清）
    if(slot?.session_id){
      await sb(`/rest/v1/course_sessions?id=eq.${slot.session_id}`,'PATCH',{session_teacher:'',teacher:''}).catch(()=>{});
      const sess=cachedSessions.find(s=>s.id===slot.session_id);
      if(sess){ sess.session_teacher=''; sess.teacher=''; }
    }
    renderSchedulePage(document.getElementById('mainContent'));
  }catch(e){alert('操作失败：'+e.message)}
}

async function deleteSessionSlots(slotIds){
  if(!confirm('确定删除此回的所有排班时间槽？'))return;
  try{
    for(const id of slotIds){
      await sb(`/rest/v1/teacher_availability?slot_id=eq.${id}`,'DELETE').catch(()=>{});
      await sb(`/rest/v1/schedule_slots?id=eq.${id}`,'DELETE');
      cachedTeacherAvail=cachedTeacherAvail.filter(a=>a.slot_id!==id);
      cachedScheduleSlots=cachedScheduleSlots.filter(s=>s.id!==id);
    }
    renderSchedulePage(document.getElementById('mainContent'));
  }catch(e){alert('删除失败：'+e.message)}
}

let tlkMsgs=[];
function copyTeacherLinks(courseName){
  const slots=cachedScheduleSlots.filter(s=>s.course_name===courseName);
  const teacherNames=[...new Set(slots.flatMap(s=>s.teacher_names||[]))];
  const base=location.origin+location.pathname.replace(/\/admin\/.*$/,'/teacher/');
  const esc=v=>String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  tlkMsgs=[];
  const bad=[];
  const rows=[];
  teacherNames.forEach(name=>{
    const hit=(cachedTeachers||[]).filter(t=>t.name===name);
    if(hit.length!==1){ bad.push(name+(hit.length?'（有'+hit.length+'位同名老师）':'（查不到老师）')); return; }
    const link=base+'?tid='+encodeURIComponent(hit[0].id);
    const msg=name+'老师好，我这边排课的时间预约已经开好了。麻烦您登录自己的老师账号，点“🗓 排课确认”，勾选能上课的日期后提交。辛苦您了，谢谢！\n'+link;
    const i=tlkMsgs.push(msg)-1;
    rows.push(`<div style="border:1px solid #e2ded6;border-radius:4px;padding:8px 10px;margin-bottom:8px;background:#fff">
      <div style="white-space:pre-wrap;word-break:break-all;font-size:12px;line-height:1.6">${esc(msg)}</div>
      <div style="text-align:right;margin-top:6px"><button class="btn btn-primary btn-sm" onclick="tlkCopy(${i},this)">复制</button></div></div>`);
  });
  const old=document.getElementById('tlkOverlay'); if(old) old.remove();
  const ov=document.createElement('div');
  ov.id='tlkOverlay';
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:12px';
  ov.onclick=e=>{ if(e.target===ov) ov.remove(); };
  ov.innerHTML=`<div style="background:#f7f5f0;border-radius:6px;max-width:560px;width:100%;max-height:85vh;overflow:auto;padding:14px">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b>${esc(courseName)}　老师通知</b>
    <button class="btn btn-sm" onclick="document.getElementById('tlkOverlay').remove()">关闭</button></div>
    ${rows.join('')||'<div style="color:#888;font-size:12px">没有可生成链接的老师</div>'}
    ${bad.length?`<div style="margin-top:8px;padding:8px 10px;border:1px solid #e0b4b4;background:#fdf1f1;border-radius:4px;font-size:12px"><b>以下老师未生成链接（请手动处理）：</b><br>${bad.map(esc).join('<br>')}</div>`:''}
  </div>`;
  document.body.appendChild(ov);
}
function tlkCopy(i,btn){
  const t=tlkMsgs[i]||'';
  const done=()=>{ if(btn){ btn.textContent='已复制'; setTimeout(()=>{btn.textContent='复制'},1500); } };
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(t).then(done).catch(()=>prompt('请手动复制：',t));
  } else prompt('请手动复制：',t);
}

// ── 创建时间槽 modal ──
// ── 创建时间槽 ──
let csTypeFilter='全部';
let csSelectedTitles=new Set();

function openCreateSlots(){
  csTypeFilter='全部';
  csSelectedTitles=new Set();
  document.getElementById('cs_time_range_2').value='';
  document.getElementById('cs_weekday_2').value='';
  // init type chips
  document.querySelectorAll('#cs_type_chips .filter-chip').forEach((el,i)=>{
    el.classList.toggle('active',i===0);
  });
  csPopulatePeriods();
  csFilterCourses();
  document.getElementById('createSlotsModal').classList.add('open');
}

function csSetType(t,el){
  csTypeFilter=t;
  document.querySelectorAll('#cs_type_chips .filter-chip').forEach(c=>c.classList.remove('active'));
  el.classList.add('active');
  csPopulatePeriods();
  csFilterCourses();
}

function csPopulatePeriods(){
  let courses=cachedCourses;
  courses=courses.filter(c=>{
    if(!scopeCourse(c)) return false;
    return true;
  });
  if(csTypeFilter!=='全部'){
    courses=courses.filter(c=>courseTypeMatch(c,csTypeFilter));
  }
  const periods=[...new Map(courses.filter(c=>c.period&&c.first_session_date).map(c=>{
    const key=periodKeyOf(c);
    return [key,key];
  })).values()].sort();
  const sel=document.getElementById('cs_period');
  sel.innerHTML=`<option value="">全部期数</option>`+periods.map(p=>`<option value="${p}">${p}</option>`).join('');
}

function csFilterCourses(){
  let courses=cachedCourses;
  // 视角过滤（跟随链接）：非总览只看当前领域/专业的课
  courses=courses.filter(c=>{
    if(!scopeCourse(c)) return false;
    return true;
  });
  if(csTypeFilter!=='全部'){
    courses=courses.filter(c=>courseTypeMatch(c,csTypeFilter));
  }
  const periodVal=document.getElementById('cs_period').value;
  if(periodVal){
    courses=courses.filter(c=>c.period&&c.first_session_date&&periodKeyOf(c)===periodVal);
  }
  const sel=document.getElementById('cs_course');
  sel.innerHTML=courses.length
    ?courses.map(c=>`<option value="${c.id}">${c.name}（${c.first_session_date?periodKeyOf(c):(c.period||'')}）</option>`).join('')
    :'<option value="">暂无匹配课程</option>';
  onCreateSlotCourseChange();
}

function onCreateSlotCourseChange(){
  csSelectedTitles=new Set();
  const courseId=document.getElementById('cs_course').value;
  const course=cachedCourses.find(c=>c.id===courseId);
  if(!course){
    document.getElementById('cs_sessions_preview').innerHTML='<span style="color:var(--text-3)">请先选择课程</span>';
    document.getElementById('cs_titles_select').innerHTML='<span style="font-size:11px;color:var(--text-3)">选择课程后显示</span>';
    document.getElementById('cs_teachers_list').innerHTML='';
    return;
  }
  const sessions=cachedSessions.filter(s=>s.course_id===courseId).sort((a,b)=>a.session_date.localeCompare(b.session_date));
  const existingIds=new Set(cachedScheduleSlots.map(s=>s.session_id));
  const newCount=sessions.filter(s=>!existingIds.has(s.id)).length;

  document.getElementById('cs_sessions_preview').innerHTML=sessions.length
    ?`共 <strong>${sessions.length}</strong> 个课次，<strong style="color:var(--ok)">${newCount}</strong> 个待创建，${sessions.length-newCount} 个已存在<br>
      <span style="color:var(--text-3)">${sessions.slice(0,6).map(s=>{const d=new Date(s.session_date+'T12:00:00');return `${d.getMonth()+1}/${d.getDate()}`}).join(' · ')}${sessions.length>6?` … 共${sessions.length}回`:''}</span>`
    :'该课程暂无课次';

  // 从 session_teacher 推算每位老师负责的内容
  const teacherTitleMap={};
  sessions.forEach(s=>{
    if(!s.session_teacher) return;
    const teachers=s.session_teacher.split(/[/／,，]/).map(t=>t.trim()).filter(Boolean);
    teachers.forEach(t=>{
      if(!teacherTitleMap[t]) teacherTitleMap[t]=new Set();
      if(s.session_title) teacherTitleMap[t].add(s.session_title);
    });
  });
  const hasTeacherMapping=Object.keys(teacherTitleMap).length>0;

  // 显示老师-内容对应（自动推算）
  document.getElementById('cs_titles_select').innerHTML=hasTeacherMapping
    ?`<div style="width:100%">
        <div style="font-size:10px;color:var(--ok);margin-bottom:6px">✓ 已从单回明细自动识别老师和内容对应关系</div>
        ${Object.entries(teacherTitleMap).map(([teacher,titles])=>`
          <div style="display:flex;align-items:flex-start;gap:8px;margin-bottom:5px">
            <span style="font-size:11px;font-weight:600;min-width:60px;padding-top:2px">${teacher}</span>
            <div style="display:flex;flex-wrap:wrap;gap:3px">
              ${[...titles].map(t=>`<span style="background:var(--surface);border:1px solid var(--border);border-radius:2px;padding:1px 7px;font-size:10px">${t}</span>`).join('')}
              ${!titles.size?'<span style="font-size:10px;color:var(--text-3)">全部内容</span>':''}
            </div>
          </div>`).join('')}
      </div>`
    :'<span style="font-size:11px;color:var(--text-3)">该课程单回明细未填写任课老师，请手动选择老师</span>';

  // 老师列表：有明细的自动勾选，没有的显示全部让手动选
  const autoTeachers=Object.keys(teacherTitleMap);
  const _tpool=(typeof teacherInView==='function')?cachedTeachers.filter(teacherInView):cachedTeachers;
  document.getElementById('cs_teachers_list').innerHTML=_tpool.length
    ?_tpool.map(t=>{
        const isAuto=autoTeachers.includes(t.name);
        const titles=teacherTitleMap[t.name]?[...teacherTitleMap[t.name]]:[];
        return `<label style="display:flex;align-items:center;gap:5px;padding:4px 8px;background:${isAuto?'var(--ok-bg)':'var(--bg)'};border:1px solid ${isAuto?'var(--ok)':'var(--border-light)'};border-radius:2px;cursor:pointer;font-size:11px">
          <input type="checkbox" value="${t.name}" ${isAuto?'checked':''} data-titles="${titles.join('|')}" style="accent-color:var(--accent);width:16px;height:16px;flex-shrink:0;min-width:16px">
          ${t.name}${isAuto&&titles.length?`<span style="font-size:9px;color:var(--ok)">(${titles.join('・')})</span>`:''}
        </label>`;
      }).join('')
    :'<span style="font-size:11px;color:var(--text-3)">暂无老师，请先在「管理老师」中添加</span>';
}

async function confirmCreateSlots(){
  const courseId=document.getElementById('cs_course').value;
  const course=cachedCourses.find(c=>c.id===courseId);
  if(!course){alert('请选择课程');return}
  const checkedTeachers=[...document.querySelectorAll('#cs_teachers_list input[type=checkbox]:checked')];
  if(!checkedTeachers.length){alert('请选择至少一位候选老师');return}
  const timeRange2=document.getElementById('cs_time_range_2').value.trim();
  const weekday2=document.getElementById('cs_weekday_2')?.value||'';
  const sessions=cachedSessions.filter(s=>s.course_id===courseId).sort((a,b)=>a.session_date.localeCompare(b.session_date));
  const existingIds=new Set(cachedScheduleSlots.map(s=>s.session_id));
  const newSessions=sessions.filter(s=>!existingIds.has(s.id));
  if(!newSessions.length){alert('该课程所有课次已创建过时间槽');return}

  const btn=document.getElementById('createSlotsConfirmBtn');
  btn.textContent='创建中…';btn.disabled=true;
  try{
    // 为每位老师分别创建slots，带上他自己的内容
    for(const cb of checkedTeachers){
      const teacherName=cb.value;
      const titles=cb.dataset.titles?cb.dataset.titles.split('|').filter(Boolean):[];
      // 如果没有titles（手动选的），用所有单回内容
      const allTitles=titles.length?titles:[...new Set(sessions.map(s=>s.session_title).filter(Boolean))];
      const slots=newSessions.map(s=>({
        id:`sl-${Date.now()}-${Math.random().toString(36).slice(2,5)}`,
        session_id:s.id,course_name:course.name,
        session_date:s.session_date,session_number:s.session_number,
        time_range:s.time_range||course.time_range||'',
        time_range_2:timeRange2||null,
        weekday_2:weekday2||null,
        teacher_names:[teacherName],
        session_titles:allTitles.length?allTitles:null,
        status:'pending'
      }));
      for(let i=0;i<slots.length;i+=20){
        const chunk=slots.slice(i,i+20);
        const res=await sb('/rest/v1/schedule_slots','POST',chunk);
        cachedScheduleSlots.push(...(Array.isArray(res)?res:chunk));
      }
      await new Promise(r=>setTimeout(r,80));
    }
    closeModal('createSlotsModal');
    renderSchedulePage(document.getElementById('mainContent'));
    alert(`已为 ${checkedTeachers.map(cb=>cb.value).join('・')} 分别创建排班时间槽`);
  }catch(e){alert('创建失败：'+e.message);btn.textContent='确认创建';btn.disabled=false}
}

// ── 排课汇总 ──
let arrangementDraft={}; // {slotId: {teacher, title}}

function openScheduleSummary(courseName){
  const slots=cachedScheduleSlots.filter(s=>s.course_name===courseName).sort((a,b)=>a.session_date.localeCompare(b.session_date));
  const course=cachedCourses.find(c=>c.name===courseName)||{};
  const year=course.first_session_date?.slice(0,4)||'';
  const uniqueDates=[...new Map(slots.map(s=>[s.session_date,s])).values()];
  document.getElementById('scheduleSummarySub').textContent=`${courseName}\u3000${course.first_session_date?periodKeyOf(course):(course.period||'')}\u3000共${uniqueDates.length}课次`;
  arrangementDraft={};
  // 只恢复本次排课汇总手动确认的（不从course_sessions读旧数据）
  renderSummaryBody(slots,courseName);
  document.getElementById('scheduleSummaryModal').classList.add('open');
}

function renderSummaryBody(slots,courseName){
  const allTitles=[...new Set(slots.flatMap(s=>s.session_titles||[]))];
  // 按日期去重
  const dateMap=new Map();
  slots.forEach(slot=>{
    if(!dateMap.has(slot.session_date)) dateMap.set(slot.session_date,{date:slot.session_date,time_range:slot.time_range,slots:[]});
    dateMap.get(slot.session_date).slots.push(slot);
  });
  const dates=[...dateMap.values()].sort((a,b)=>a.date.localeCompare(b.date));

  // 老师-内容对应（优先用老师回复里的preferred_titles）
  const teacherTitleMap={};
  cachedTeacherAvail.filter(a=>slots.find(s=>s.id===a.slot_id)).forEach(a=>{
    if(!teacherTitleMap[a.teacher_name]) teacherTitleMap[a.teacher_name]=new Set();
    if(a.preferred_titles?.length) a.preferred_titles.forEach(t=>teacherTitleMap[a.teacher_name].add(t));
    else (slots.find(s=>s.id===a.slot_id)?.session_titles||[]).forEach(t=>teacherTitleMap[a.teacher_name].add(t));
  });

  document.getElementById('scheduleSummaryBody').innerHTML=`
  ${allTitles.length?`<div style="background:var(--bg);border:1px solid var(--border-light);border-radius:3px;padding:8px 12px;margin-bottom:12px;font-size:11px;color:var(--text-2)">
    本期单回内容：${allTitles.map(t=>`<span style="background:var(--surface);border:1px solid var(--border);border-radius:2px;padding:1px 7px;margin-right:4px">${t}</span>`).join('')}
  </div>`:''}
  <table class="student-table" style="margin:0">
    <thead><tr>
      <th style="width:50px">序号</th><th style="width:90px">日期</th><th style="width:110px">时间</th>
      <th>当天有空的老师</th><th style="width:150px">单回内容</th><th style="width:150px">上课老师</th><th style="width:55px">状态</th>
    </tr></thead>
    <tbody>
      ${dates.map((d,idx)=>{
        const f=fmtSessionDate(d.date);
        const draft=arrangementDraft[d.date]||{};
        const isConfirmed=!!(draft.session_id||draft.confirmed);
        const availOnDate=[];
        d.slots.forEach(slot=>{
          cachedTeacherAvail.filter(a=>a.slot_id===slot.id&&a.available).forEach(a=>{
            if(!availOnDate.find(x=>x.name===a.teacher_name))
              availOnDate.push({name:a.teacher_name,time:a.available_time||'',dow:a.preferred_dow||'',date:a.preferred_date||''});
          });
        });
        const selectedTitle=draft.title||'';
        const teachersForTitle=selectedTitle
          ?availOnDate.filter(t=>!teacherTitleMap[t.name]?.size||teacherTitleMap[t.name]?.has(selectedTitle))
          :availOnDate;
        return `<tr style="${isConfirmed?'background:var(--ok-bg)':''}">
          <td style="font-size:11px;color:var(--text-3)">${idx+1}</td>
          ${(() => {
            // 取老师偏好日期中出现最多的那个，否则用原始日期
            const prefDates = availOnDate.filter(t=>t.date).map(t=>t.date);
            const preferredDate = prefDates.length ? prefDates.sort((a,b)=>prefDates.filter(x=>x===b).length-prefDates.filter(x=>x===a).length)[0] : null;
            const showDate = preferredDate || d.date;
            const sd = new Date(showDate+'T12:00:00');
            const sdFmt = fmtSessionDate(showDate);
            const isChanged = showDate !== d.date;
            return `<td style="font-size:12px;font-weight:600;color:${isChanged?'var(--accent)':'inherit'}">
              ${sdFmt.short} <span style="color:${sdFmt.dowColor};font-size:10px">${sdFmt.dow}</span>
              ${isChanged?`<div style="font-size:10px;color:var(--text-muted);text-decoration:line-through">${f.short} ${f.dow}</div>`:''}
            </td>`;
          })()}
          <td style="font-size:11px">${d.time_range||''}</td>
          <td>
            ${availOnDate.length
              ?availOnDate.map(t=>`<span style="font-size:10px;background:var(--ok-bg);color:var(--ok);border-radius:2px;padding:1px 6px;margin:1px;display:inline-block">${t.name}${t.dow?' · '+t.dow:''}${t.date?' ('+t.date+')':''}${t.time?' · '+t.time:''}${teacherTitleMap[t.name]?.size?` (${[...teacherTitleMap[t.name]].join('/')})`:''}</span>`).join('')
              :`<span style="font-size:11px;color:var(--danger)">暂无</span>`}
          </td>
          <td>
            <select id="title-${d.date}" onchange="onSummaryTitleChange('${d.date}',this.value)" style="font-size:11px;padding:3px 6px;width:100%">
              <option value="">— 选内容 —</option>
              ${allTitles.map(t=>`<option value="${t}" ${draft.title===t?'selected':''}>${t}</option>`).join('')}
            </select>
          </td>
          <td>
            <select id="teacher-${d.date}" onchange="onSummaryTeacherChange('${d.date}',this.value)" style="font-size:11px;padding:3px 6px;width:100%">
              <option value="">— 选老师 —</option>
              ${teachersForTitle.map(t=>`<option value="${t.name}" ${draft.teacher===t.name?'selected':''}>${t.name}</option>`).join('')}
              ${availOnDate.filter(t=>!teachersForTitle.find(x=>x.name===t.name)).map(t=>`<option value="${t.name}" ${draft.teacher===t.name?'selected':''}>${t.name}（其他内容）</option>`).join('')}
            </select>
          </td>
          <td style="font-size:10px;color:${isConfirmed?'var(--ok)':availOnDate.length?'var(--warn)':'var(--danger)'}">
            ${isConfirmed?'✓ 已定':availOnDate.length?'待确认':'⚠ 无人'}
          </td>
        </tr>`;
      }).join('')}
    </tbody>
  </table>`;
}

function onSummaryTitleChange(date,title){
  if(!arrangementDraft[date]) arrangementDraft[date]={};
  arrangementDraft[date].title=title;
  arrangementDraft[date].teacher='';
  const sub=document.getElementById('scheduleSummarySub').textContent;
  const courseName=sub.split('\u3000')[0];
  const slots=cachedScheduleSlots.filter(s=>s.course_name===courseName);
  renderSummaryBody(slots,courseName);
}
function onSummaryTeacherChange(date,teacher){
  if(!arrangementDraft[date]) arrangementDraft[date]={};
  arrangementDraft[date].teacher=teacher;
}
function setDraftTeacher(k,v){if(!arrangementDraft[k])arrangementDraft[k]={};arrangementDraft[k].teacher=v;}
function setDraftTitle(k,v){if(!arrangementDraft[k])arrangementDraft[k]={};arrangementDraft[k].title=v;}


function autoArrange(){
  const sub=document.getElementById('scheduleSummarySub').textContent;
  const courseName=sub.split('\u3000')[0];
  const slots=cachedScheduleSlots.filter(s=>s.course_name===courseName);
  const allTitles=[...new Set(slots.flatMap(s=>s.session_titles||[]))];
  // 按日期去重
  const dateMap=new Map();
  slots.forEach(slot=>{
    if(!dateMap.has(slot.session_date)) dateMap.set(slot.session_date,{date:slot.session_date,slots:[]});
    dateMap.get(slot.session_date).slots.push(slot);
  });
  const dates=[...dateMap.values()].sort((a,b)=>a.date.localeCompare(b.date));
  // 老师-内容对应
  const teacherTitleMap={};
  cachedTeacherAvail.filter(a=>slots.find(s=>s.id===a.slot_id)).forEach(a=>{
    if(!teacherTitleMap[a.teacher_name]) teacherTitleMap[a.teacher_name]=new Set();
    if(a.preferred_titles?.length) a.preferred_titles.forEach(t=>teacherTitleMap[a.teacher_name].add(t));
    else (slots.find(s=>s.id===a.slot_id)?.session_titles||[]).forEach(t=>teacherTitleMap[a.teacher_name].add(t));
  });
  // 跳过已确认
  const unconfirmedDates=dates.filter(d=>!arrangementDraft[d.date]?.session_id);
  // 每个内容要分配一次
  const titleAssigned=new Set(Object.values(arrangementDraft).map(v=>v.title).filter(Boolean));
  const remainingTitles=allTitles.filter(t=>!titleAssigned.has(t));
  const teacherUsed={};
  let done=0;
  for(const d of unconfirmedDates){
    if(done>=remainingTitles.length) break;
    const availOnDate=[];
    d.slots.forEach(slot=>{
      cachedTeacherAvail.filter(a=>a.slot_id===slot.id&&a.available).forEach(a=>{
        if(!availOnDate.find(x=>x.name===a.teacher_name)) availOnDate.push(a.teacher_name);
      });
    });
    if(!availOnDate.length) continue;
    // 找一个还没分配的内容，且当天有人能上
    for(const title of remainingTitles){
      if(titleAssigned.has(title)) continue;
      const capable=availOnDate.filter(t=>!teacherTitleMap[t]?.size||teacherTitleMap[t]?.has(title));
      if(!capable.length) continue;
      const best=capable.sort((a,b)=>(teacherUsed[a]||0)-(teacherUsed[b]||0))[0];
      arrangementDraft[d.date]={title,teacher:best};
      teacherUsed[best]=(teacherUsed[best]||0)+1;
      titleAssigned.add(title);
      done++;
      break;
    }
  }
  renderSummaryBody(slots,courseName);
  alert(`自动排课完成：已分配 ${done} 个课次`);
}

async function confirmArrangement(){
  const entries=Object.entries(arrangementDraft).filter(([,v])=>v.title&&v.teacher&&!v.session_id);
  const sub=document.getElementById('scheduleSummarySub').textContent;
  const courseName=sub.split('\u3000')[0];
  const allSlots=cachedScheduleSlots.filter(s=>s.course_name===courseName);
  if(!entries.length){
    const allDates=[...new Set(allSlots.map(s=>s.session_date))];
    const allDone=allDates.every(d=>arrangementDraft[d]?.session_id||arrangementDraft[d]?.confirmed);
    if(allDone) openCompleteSchedule(courseName);
    else alert('请先选择内容和老师');
    return;
  }
  if(!confirm(`确认将 ${entries.length} 个课次的排课结果同步到课程安排？`))return;
  try{
    let synced=0;
    for(const [date,{title,teacher}] of entries){
      const session=cachedSessions.find(s=>s.course_name===courseName&&s.session_date===date);
      if(session){
        // 取老师偏好日期（如果有）
        const allSlotIds=cachedScheduleSlots.filter(s=>s.course_name===courseName&&s.session_date===date).map(s=>s.id);
        const prefDates=cachedTeacherAvail.filter(a=>allSlotIds.includes(a.slot_id)&&a.available&&a.preferred_date).map(a=>a.preferred_date);
        const preferredDate=prefDates.length ? prefDates.sort((a,b)=>prefDates.filter(x=>x===b).length-prefDates.filter(x=>x===a).length)[0] : null;
        const finalDate=preferredDate||date;
        const patchData={session_title:title,session_teacher:teacher,teacher};
        if(preferredDate&&preferredDate!==date) patchData.session_date=preferredDate;
        await sb(`/rest/v1/course_sessions?id=eq.${session.id}`,'PATCH',patchData);
        session.session_title=title;session.session_teacher=teacher;session.teacher=teacher;
        if(patchData.session_date){ session.session_date=patchData.session_date; }
        arrangementDraft[date].session_id=session.id;
        arrangementDraft[date].confirmed=true;
        synced++;
      }
      const relatedSlots=cachedScheduleSlots.filter(s=>s.course_name===courseName&&s.session_date===date);
      for(const slot of relatedSlots){
        if((slot.teacher_names||[]).includes(teacher)){
          await sb(`/rest/v1/schedule_slots?id=eq.${slot.id}`,'PATCH',{confirmed_teacher:teacher,confirmed_title:title,status:'confirmed'});
          slot.confirmed_teacher=teacher;slot.confirmed_title=title;slot.status='confirmed';
        }
      }
    }
    // re-render summary
    renderSummaryBody(allSlots,courseName);
    // update courses page in background
    if(curPage==='courses') renderCoursesPage(document.getElementById('mainContent'));
    // check if all done → show complete button
    const allDates=[...new Set(allSlots.map(s=>s.session_date))];
    const allDone=allDates.every(d=>arrangementDraft[d]?.session_id||arrangementDraft[d]?.confirmed);
    const actionsEl=document.querySelector('#scheduleSummaryModal .modal-actions');
    if(allDone&&actionsEl&&!document.getElementById('completeScheduleBtn')){
      const btn=document.createElement('button');
      btn.id='completeScheduleBtn';
      btn.className='btn';
      btn.style.cssText='background:var(--ok);color:#fff;border:none;padding:7px 14px;border-radius:3px;font-family:inherit;font-size:12px;cursor:pointer;margin-right:auto';
      btn.textContent='✓ 完成排课并归档';
      btn.onclick=()=>openCompleteSchedule(courseName);
      actionsEl.insertBefore(btn,actionsEl.firstChild);
    }
    alert(`已同步 ${synced} 个课次！${allDone?'\n\n全部课次已排完，可点「完成排课并归档」。':''}`);
  }catch(e){alert('同步失败：'+e.message)}
}

function openCompleteSchedule(courseName){
  if(!confirm(`「${courseName}」排课已完成。\n\n点确定后：\n• 课程安排显示最终结果\n• 老师课表同步更新\n• 排班时间槽从课程预定中移除\n\n确认归档？`))return;
  completeSchedule(courseName);
}

async function completeSchedule(courseName){
  try{
    const slots=cachedScheduleSlots.filter(s=>s.course_name===courseName);
    for(const slot of slots){
      await sb(`/rest/v1/teacher_availability?slot_id=eq.${slot.id}`,'DELETE').catch(()=>{});
    }
    if(slots.length){
      const ids=slots.map(s=>`"${s.id}"`);
      for(let i=0;i<ids.length;i+=20){
        await sb(`/rest/v1/schedule_slots?id=in.(${ids.slice(i,i+20).join(',')})`, 'DELETE').catch(()=>{});
      }
      cachedTeacherAvail=cachedTeacherAvail.filter(a=>!slots.find(s=>s.id===a.slot_id));
      cachedScheduleSlots=cachedScheduleSlots.filter(s=>s.course_name!==courseName);
    }
    closeModal('scheduleSummaryModal');
    [cachedCourses,cachedSessions]=await Promise.all([
      sb('/rest/v1/courses?select=*&order=created_at.desc'),
      sb('/rest/v1/course_sessions?select=*&order=session_date.asc')
    ]);
    renderCoursesPage(document.getElementById('mainContent'));
    alert(`「${courseName}」排课已归档完成！`);
  }catch(e){alert('操作失败：'+e.message)}
}

// ══════════════════════════════════
// 每周上课通知生成（admin）
// 默认覆盖即将到来的周六 ~ 下周五；按专业生成可编辑文案，复制后发群
// ══════════════════════════════════
function openWeeklyNotice(){
  const existing=document.getElementById('weeklyNoticeModal');
  if(existing) existing.remove();
  // 默认起始日：即将到来的周六（今天是周六则取今天）
  const now=new Date();
  const sat=new Date(now);
  sat.setDate(now.getDate()+((6-now.getDay())+7)%7);
  const defDate=`${sat.getFullYear()}-${String(sat.getMonth()+1).padStart(2,'0')}-${String(sat.getDate()).padStart(2,'0')}`;
  const modal=document.createElement('div');
  modal.id='weeklyNoticeModal';
  modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML=`<div style="background:var(--surface);border-radius:6px;padding:20px;max-width:640px;width:100%;max-height:88vh;display:flex;flex-direction:column">
    <div style="font-size:13px;font-weight:600;margin-bottom:10px">📣 生成每周上课通知</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:10px">
      <div><label style="font-size:10px;color:var(--text-3);display:block;margin-bottom:2px">起始日期（覆盖该日起7天）</label>
        <input type="date" id="wn_start" value="${defDate}" style="font-size:12px;padding:6px 8px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit"></div>
      <div><label style="font-size:10px;color:var(--text-3);display:block;margin-bottom:2px">专业</label>
        <select id="wn_major" style="font-size:12px;padding:6px 8px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit">
          ${majorFilterKeys().map(k=>`<option value="${k}">${isMajorGroup(k)?groupLabel(k)+'（全部）':majorLabel(k)}</option>`).join('')}
          <option value="all">全部专业</option>
        </select></div>
      <button class="btn btn-primary btn-sm" onclick="wnGenerate()">生成</button>
      <button class="btn btn-outline btn-sm" onclick="navigator.clipboard.writeText(document.getElementById('wn_text').value).then(()=>{this.textContent='✓ 已复制';setTimeout(()=>this.textContent='📋 复制全文',2000)})">📋 复制全文</button>
    </div>
    <textarea id="wn_text" style="flex:1;min-height:320px;width:100%;font-size:12px;line-height:1.9;padding:12px;border:1px solid var(--border);border-radius:3px;background:var(--bg);font-family:inherit;resize:vertical" placeholder="点击「生成」后在此编辑（会议号等可手动补充），确认无误后复制发群"></textarea>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px">
      <span style="font-size:9px;color:var(--text-3)">生成内容可直接编辑；主持人密钥不会出现在通知里</span>
      <button class="btn btn-outline btn-sm" onclick="document.getElementById('weeklyNoticeModal').remove()">关闭</button>
    </div>
  </div>`;
  /* 点外不关闭，避免误触 */
  document.body.appendChild(modal);
  wnGenerate();
}

function wnGenerate(){
  const startStr=(document.getElementById('wn_start')||{}).value;
  const majorKey=(document.getElementById('wn_major')||{}).value||'all';
  if(!startStr) return;
  const majorList=expandMajorFilter(majorKey);
  const start=new Date(startStr+'T00:00:00');
  const dates=[];
  for(let i=0;i<7;i++){const d=new Date(start);d.setDate(start.getDate()+i);dates.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`)}
  const wdLabel=['周日','周一','周二','周三','周四','周五','周六'];
  const dLabel=ds=>{const d=new Date(ds+'T00:00:00');return `${wdLabel[d.getDay()]} ${d.getMonth()+1}月${d.getDate()}日`};
  const dvLabel=v=>v==='线下＋线上'?'线上线下同步':(v||'');

  // 该周范围内、指定专业、非休讲的课次，按日期+时间排序
  const list=cachedSessions
    .filter(s=>dates.includes(s.session_date))
    .filter(s=>(s.major||[]).some(m=>majorList.includes(m)))
    .filter(s=>s.session_title!=='休讲')
    .sort((a,b)=>a.session_date===b.session_date?timeRangesSortKey(a.time_range).localeCompare(timeRangesSortKey(b.time_range)):a.session_date.localeCompare(b.session_date));

  let text='@所有人 本周课程安排如下\n';
  if(!list.length){
    text+='（该周暂无排课）';
  }else{
    let curDate='';
    list.forEach(s=>{
      const c=cachedCourses.find(x=>x.id===s.course_id)||{};
      if(s.session_date!==curDate){
        curDate=s.session_date;
        text+=`${dLabel(curDate)}\n`;
      }
      const onl=s.delivery_set&&s.delivery==='线上';
      const dv=dvLabel(s.delivery||c.delivery);
      const st=(s.session_title||'').trim();
      text+=`${s.time_range||c.time_range||''} ${s.course_name||c.name||''}${st?'（'+st+'）':''}${dv?' '+dv:''}\n`;
      if(onl&&s.meeting_url) text+=`${s.meeting_url}\n`;
      else if(onl&&s.meeting_url==='') text+='会议链接稍后通知\n';
      else if(c.meeting_url) text+=`${c.meeting_url}\n`;
      const campus=s.campus||c.campus||'';
      const isOffline=(s.delivery||c.delivery||'').includes('线下');
      if(isOffline&&campus) text+=`线下教室：${campus}\n`;
      text+='\n';
    });
    text=text.trimEnd()+'\n';
  }
  const ta=document.getElementById('wn_text');
  if(ta) ta.value=text;
}

// ══════════════════════════════════
// 学生课表生成（admin 挑选课程 → 发布给指定专业的学习记录页）
// 表 course_schedule_shares：id, major(发布对象), title, course_ids(jsonb), created_at
// 学生端取该专业最新一条渲染；同专业重复发布以最新为准
// ══════════════════════════════════
let ssSelected=new Set();

async function openScheduleShare(){
  const existing=document.getElementById('schedShareModal');
  if(existing) existing.remove();
  ssSelected=new Set();
  const modal=document.createElement('div');
  modal.id='schedShareModal';
  modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  const now=new Date();
  const defTitle=`${now.getFullYear()}年${now.getMonth()<3?'1':now.getMonth()<6?'4':now.getMonth()<9?'7':'10'}月期课程表`;
  modal.innerHTML=`<div style="background:var(--surface);border-radius:6px;padding:20px;max-width:680px;width:100%;max-height:88vh;display:flex;flex-direction:column">
    <div style="font-size:13px;font-weight:600;margin-bottom:10px">🗓 生成学生课表</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:10px">
      <div><label style="font-size:10px;color:var(--text-3);display:block;margin-bottom:2px">发布给（学生按档案专业看到对应课表）</label>
        <select id="ss_major" onchange="ssRenderCourseList()" style="font-size:12px;padding:6px 8px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit">
          ${majorFilterKeys().filter(k=>isMajorGroup(k)).map(k=>`<option value="${k}">${groupLabel(k)}（${groupMajors(k).map(majorLabel).join('+')}共用）</option>`).join('')}
          ${majorFilterKeys().filter(k=>!isMajorGroup(k)).map(k=>`<option value="${k}">${majorLabel(k)}</option>`).join('')}
        </select></div>
      <div style="flex:1;min-width:160px"><label style="font-size:10px;color:var(--text-3);display:block;margin-bottom:2px">课表标题</label>
        <input id="ss_title" value="${defTitle}" style="width:100%;font-size:12px;padding:6px 8px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit"></div>
      <button class="btn btn-primary btn-sm" onclick="ssPublish()">发布课表 (<span id="ss_count">0</span>门)</button>
    </div>
    <div style="font-size:10px;color:var(--text-3);margin-bottom:6px">点击课程行选中/取消（高亮为已选）：</div>
    <div id="ss_course_list" style="flex:1;overflow-y:auto;border:1px solid var(--border-light);border-radius:3px;padding:8px;min-height:200px"></div>
    <div style="margin-top:10px">
      <div style="font-size:10px;color:var(--text-3);margin-bottom:4px">已发布的课表（同专业以最新为准）：</div>
      <div id="ss_existing" style="font-size:11px"></div>
    </div>
    <div style="display:flex;justify-content:flex-end;margin-top:10px">
      <button class="btn btn-outline btn-sm" onclick="document.getElementById('schedShareModal').remove()">关闭</button>
    </div>
  </div>`;
  /* 点外不关闭，避免误触 */
  document.body.appendChild(modal);
  ssRenderCourseList();
  ssRenderExisting();
}

function ssRenderCourseList(){
  const box=document.getElementById('ss_course_list');
  if(!box)return;
  const majorKey=(document.getElementById('ss_major')||{}).value||'shakai_group';
  const majorList=expandMajorFilter(majorKey);
  const list=cachedCourses
    .filter(c=>(c.major||[]).some(m=>majorList.includes(m)))
    .sort((a,b)=>String(b.first_session_date||'').localeCompare(String(a.first_session_date||'')));
  box.innerHTML=list.length?list.map(c=>{
    const sel=ssSelected.has(c.id);
    const sessions=cachedSessions.filter(s=>s.course_id===c.id);
    return `<div onclick="ssToggle('${c.id}')" style="cursor:pointer;user-select:none;display:flex;align-items:center;gap:8px;padding:7px 10px;border:1px solid ${sel?'var(--accent)':'var(--border-light)'};background:${sel?'var(--accent-light, #e8e0d0)':'var(--surface)'};border-radius:3px;margin-bottom:5px">
      <span style="font-size:12px;font-weight:600">${c.name}</span>
      <span style="font-size:10px;color:var(--text-3)">${c.period||''} · ${c.teacher||''} · ${c.weekdays||''} ${c.time_range||''} · ${sessions.length}回 · 首回 ${c.first_session_date||'-'}</span>
      <span style="margin-left:auto;font-size:11px;color:${sel?'var(--accent)':'var(--text-3)'}">${sel?'✓ 已选':'选择'}</span>
    </div>`;
  }).join(''):'<div style="font-size:11px;color:var(--text-3);padding:12px">该专业暂无课程</div>';
  const cnt=document.getElementById('ss_count');
  if(cnt) cnt.textContent=ssSelected.size;
}

function ssToggle(id){
  if(ssSelected.has(id)) ssSelected.delete(id); else ssSelected.add(id);
  ssRenderCourseList();
}

async function ssRenderExisting(){
  const box=document.getElementById('ss_existing');
  if(!box)return;
  try{
    const shares=await sb('/rest/v1/course_schedule_shares?select=*&order=created_at.desc&limit=30');
    box.innerHTML=(shares||[]).length?shares.map(s=>`<div style="display:flex;align-items:center;gap:8px;padding:4px 0;border-bottom:1px dashed var(--border-light)">
      <span>${majorLabel(s.major)}</span>
      <span style="color:var(--text-2)">${s.title||''}</span>
      <span style="color:var(--text-3);font-size:10px">${(s.course_ids||[]).length}门 · ${(s.created_at||'').slice(0,10)}</span>
      <button onclick="ssDelete('${s.id}')" style="margin-left:auto;font-size:10px;background:none;border:1px solid var(--danger);color:var(--danger);border-radius:2px;padding:1px 8px;cursor:pointer;font-family:inherit">删除</button>
    </div>`).join(''):'<span style="color:var(--text-3)">暂无</span>';
  }catch(e){box.innerHTML=`<span style="color:var(--danger)">加载失败：${e.message}</span>`}
}

async function ssDelete(id){
  if(!confirm('删除这份课表？学生端将不再显示。'))return;
  try{ await sb(`/rest/v1/course_schedule_shares?id=eq.${id}`,'DELETE'); ssRenderExisting(); }catch(e){alert('删除失败：'+e.message)}
}

async function ssPublish(){
  if(!ssSelected.size){alert('请先选择要展示的课程');return}
  const major=(document.getElementById('ss_major')||{}).value;
  const title=(document.getElementById('ss_title')||{}).value.trim()||'课程表';
  try{
    await sb('/rest/v1/course_schedule_shares','POST',{
      id:`ss-${Date.now()}-${Math.random().toString(36).slice(2,5)}`,
      major, title, course_ids:[...ssSelected],
    });
    alert(`已发布「${title}」（${ssSelected.size}门课程）\n${isMajorGroup(major)?groupMajors(major).map(majorLabel).join('/'):majorLabel(major)} 的学生在学习记录 → 课程表中可见`);
    ssSelected=new Set();
    ssRenderCourseList();
    ssRenderExisting();
  }catch(e){alert('发布失败：'+e.message)}
}

// ══════════════════════════════════
// 课程清理：导出所选课程的基础信息 Excel（一课一行，发给老师做纸质课程表用）
// 字段：专业 课程 校区 讲师 开课时间 结课时间 课程回数 星期 上课时间 是否确认 备注 课程链接
// ══════════════════════════════════

// 全选当前筛选条件下显示的全部课程（沿用清理页的专业/期数筛选逻辑）
function cleanupSelectAllFiltered(){
  cleanupLastFiltered.forEach(c=>cleanupSelected.add(c.id));   // 与页面当前显示的课完全一致
  renderCourseCleanupPage(document.getElementById('mainContent'));
}

function cleanupExportInfo(){
  const list=cleanupLastFiltered.filter(c=>cleanupSelected.has(c.id));   // 只导出当前显示出来的课
  if(!list.length){alert('请先选中要导出的课程（点击课程行选中，或用「全选当前筛选」）');return}
  if(typeof XLSX==='undefined'){alert('Excel 组件未加载，请刷新页面重试');return}
  const rows=list.map(c=>{
    const ss=cachedSessions.filter(s=>s.course_id===c.id&&s.session_title!=='休讲'&&s.session_date);
    const dates=ss.map(s=>s.session_date).sort();
    return {
      '专业':(c.major||[]).map(m=>majorLabel(m)).join('/'),
      '课程':c.name||'',
      '校区':c.campus||'',
      '讲师':c.teacher||'',
      '开课时间':dates[0]||c.first_session_date||'',
      '结课时间':dates[dates.length-1]||'',
      '课程回数':c.total_sessions||ss.length||'',
      '星期':c.weekdays||'',
      '上课时间':c.time_range||'',
      '是否确认':'',
      '备注':'',
      '课程链接':c.meeting_url||'',
    };
  });
  const ws=XLSX.utils.json_to_sheet(rows,{header:['专业','课程','校区','讲师','开课时间','结课时间','课程回数','星期','上课时间','是否确认','备注','课程链接']});
  ws['!cols']=[{wch:22},{wch:24},{wch:14},{wch:18},{wch:12},{wch:12},{wch:8},{wch:8},{wch:12},{wch:8},{wch:14},{wch:40}];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'课程信息');
  const d=new Date();
  XLSX.writeFile(wb,`课程信息_${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}_${rows.length}门.xlsx`);
}

// ══════════════════════════════════
// 单回作业布置（结构化：级别 → 题型区块 → 小题；支持题目PDF与参考资料）
// homework_questions 结构：{ version:2, levels:[{key,blocks:[...]}], refs:[...] }
//   block.type: choice 选择题 | calc 计算题 | term 名词解释 | essay 论述题 | free 自由题
// ══════════════════════════════════
const HW_TYPES = [
  ['choice','选择题','设定题数，学生逐题填答案（题目见附件PDF）'],
  ['calc','计算题','设定大题数与每题问数，学生按「问」拍照上传'],
  ['term','名词解释','设定问数，学生逐问作答或拍照'],
  ['essay','论述题','设定题数，学生逐题作答，可多张照片'],
  ['free','自由题','直接写题干，学生作答'],
];
const HW_LEVELS = [['','不分级别'],['上','上级'],['中','中级'],['下','下级']];
let hwEditSession = null;
let hwEditData = null;   // { levels:[{key,blocks:[]}], refs:[], note:'' }
let hwEditLevel = 0;     // 当前编辑的级别索引

function hwNormalize(s){
  const q = s.homework_questions;
  if (q && !Array.isArray(q) && q.version === 2) {
    return { levels: q.levels || [{key:'',blocks:[]}], refs: q.refs || [], note: s.homework_note || '' };
  }
  // 兼容旧格式（简单题目列表）→ 转成自由题区块
  if (Array.isArray(q) && q.length) {
    return { levels: [{ key:'', blocks:[{ type:'free', title:'作业', items: q.map(x=>({num:x.num, text:x.text})) }] }], refs: [], note: s.homework_note || '' };
  }
  return { levels: [{ key:'', blocks: [] }], refs: [], note: s.homework_note || '' };
}

function openHwEditor(sessionId){
  const s = cachedSessions.find(x=>x.id===sessionId);
  if(!s){alert('未找到该课次');return}
  hwEditSession = s;
  hwEditData = hwNormalize(s);
  hwEditLevel = 0;
  hwPickLoaded = '';
  const existing=document.getElementById('hwEditorModal');
  if(existing) existing.remove();
  const modal=document.createElement('div');
  modal.id='hwEditorModal';
  modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
  modal.innerHTML='<div id="hwEditorBody" style="background:var(--surface);border-radius:6px;padding:20px;max-width:760px;width:100%;max-height:90vh;overflow-y:auto"></div>';
  /* 点外不关闭，避免误触 */
  document.body.appendChild(modal);
  hwEditorRender();
}

function hwEditorRender(){
  const box=document.getElementById('hwEditorBody');
  if(!box)return;
  const s=hwEditSession, D=hwEditData;
  const inp='width:100%;font-size:11px;padding:6px 8px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit';
  const lv=D.levels[hwEditLevel]||{key:'',blocks:[]};
  box.innerHTML=`
    <div style="display:flex;align-items:flex-start;gap:8px">
      <div style="flex:1">
        <div style="font-size:13px;font-weight:600;margin-bottom:3px">📝 布置作业 — ${s.course_name||''} 第${s.session_number||''}回</div>
        <div style="font-size:10px;color:var(--text-3);margin-bottom:10px">${s.session_date||''} ${s.session_title||''}　·　保存后学生端才会出现该次作业</div>
      </div>
      <button onclick="hwPickOpen()" title="从往期单回或模板里找一份作业载入到这里" style="font-size:11px;background:none;border:1px solid var(--border);border-radius:3px;padding:5px 10px;cursor:pointer;font-family:inherit;white-space:nowrap">📥 从往期作业选…</button>
    </div>
    ${(()=>{const c=cachedCourses.find(x=>x.id===s.course_id)||{};const n=parseInt(c.hw_release_days)||0;
      return `<div style="font-size:11px;background:var(--bg);border:1px solid var(--border-light);border-radius:3px;padding:6px 10px;margin-bottom:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span>本课程作业：${n?`上课前 ${n} 天发布`:'上课当天发布'}</span>
        <select onchange="hwSetCourseRelease(this.value)" style="font-size:10px;padding:2px 6px;border:1px solid var(--border);border-radius:2px;background:var(--surface);font-family:inherit">
          <option value="">修改…</option>
          ${[['0','上课当天'],['1','提前 1 天'],['2','提前 2 天'],['3','提前 3 天'],['5','提前 5 天'],['7','提前 7 天'],['14','提前 14 天']].map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}
        </select>
        <span style="margin-left:auto;font-size:10px;color:var(--text-3)">${s.hw_release_date?`本回单独：${s.hw_release_date} 发布　<span onclick="hwSetSessionRelease('')" style="color:var(--danger);cursor:pointer">清除</span>`:`<span onclick="document.getElementById('hw_rel_one').style.display='inline'" style="color:var(--accent);cursor:pointer;text-decoration:underline">这一回单独设定发布日</span>`}
          <span id="hw_rel_one" style="display:none"><input type="date" onchange="hwSetSessionRelease(this.value)" style="font-size:10px;border:1px solid var(--border);border-radius:2px;background:var(--surface)"></span></span>
      </div>`;})()}
    ${hwPickLoaded?`<div style="font-size:11px;color:var(--ok,#2a9e6a);background:var(--bg);border:1px solid var(--border-light);border-radius:3px;padding:6px 10px;margin-bottom:10px">已载入：${hwPickLoaded}。确认内容后点「保存作业」才会生效。</div>`:''}

    <label style="font-size:9px;color:var(--text-3);display:block;margin-bottom:2px">作业说明（可选）</label>
    <textarea id="hw_note" rows="2" placeholder="例：请于下周三前提交，手写题按题号顺序拍照上传" style="${inp};line-height:1.8;resize:vertical;margin-bottom:10px">${(D.note||'').replace(/</g,'&lt;')}</textarea>

    <!-- 参考资料 -->
    <div style="border:1px solid var(--border-light);border-radius:3px;padding:8px 10px;margin-bottom:10px">
      <div style="font-size:10px;color:var(--text-3);margin-bottom:4px">📚 参考资料 / 阅读材料（与作业题目分开，学生可下载）</div>
      <div id="hw_refs_list" style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:5px">${hwRefsHtml()}</div>
      <label style="font-size:10px;color:var(--accent);cursor:pointer;border:1px solid var(--border);border-radius:2px;padding:3px 10px">＋ 上传参考资料
        <input type="file" accept=".pdf,.doc,.docx,image/*" multiple style="display:none" onchange="hwUploadRef(this)"></label>
    </div>

    <!-- 级别切换 -->
    <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;flex-wrap:wrap">
      <span style="font-size:10px;color:var(--text-3)">作业级别：</span>
      ${D.levels.map((L,i)=>`<div onclick="hwEditLevel=${i};hwEditorRender()" class="filter-chip ${i===hwEditLevel?'active':''}" style="padding:3px 10px;font-size:10px">${HW_LEVELS.find(x=>x[0]===L.key)?.[1]||L.key||'不分级别'}${(L.blocks||[]).length?` (${L.blocks.length})`:''}</div>`).join('')}
      ${D.levels.length<3?`<select onchange="hwAddLevel(this.value);this.value=''" style="font-size:10px;padding:2px 6px;border:1px solid var(--border);border-radius:2px;background:var(--bg);font-family:inherit">
        <option value="">＋ 添加级别</option>
        ${HW_LEVELS.filter(([k])=>k&&!D.levels.some(L=>L.key===k)).map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}
      </select>`:''}
      ${D.levels.length>1?`<span onclick="hwDelLevel(${hwEditLevel})" style="font-size:10px;color:var(--danger);cursor:pointer">删除当前级别</span>`:''}
    </div>

    <!-- 题型区块 -->
    <div style="border:1px solid var(--border);border-radius:3px;padding:10px;background:var(--bg);margin-bottom:10px">
      <div id="hw_blocks">${(lv.blocks||[]).map((b,bi)=>hwBlockHtml(b,bi)).join('')||'<div style="font-size:10px;color:var(--text-3);padding:8px 0">尚未添加题型，请在下方选择</div>'}</div>
      <select onchange="hwAddBlock(this.value);this.value=''" style="font-size:11px;padding:5px 8px;border:1px solid var(--border);border-radius:2px;background:var(--surface);font-family:inherit;margin-top:6px">
        <option value="">＋ 添加题型区块</option>
        ${HW_TYPES.map(([k,l,d])=>`<option value="${k}">${l} — ${d}</option>`).join('')}
      </select>
    </div>

    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button onclick="document.getElementById('hwEditorModal').remove()" style="font-size:12px;background:none;border:1px solid var(--border);border-radius:3px;padding:7px 16px;cursor:pointer;font-family:inherit">取消</button>
      <button onclick="hwSaveToTemplate('${s.id}')" style="font-size:12px;background:none;border:1px solid var(--accent);color:var(--accent);border-radius:3px;padding:7px 14px;cursor:pointer;font-family:inherit">💾 保存并写入模板</button>
      <button onclick="hwSaveQuestions('${s.id}')" style="font-size:12px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;padding:7px 20px;cursor:pointer;font-family:inherit">保存作业</button>
    </div>`;
}

function hwRefsHtml(){
  const refs=hwEditData.refs||[];
  return refs.length?refs.map((r,i)=>`<span style="font-size:10px;background:var(--surface);border:1px solid var(--border-light);border-radius:2px;padding:2px 8px">📎 ${r.name||'资料'}<span onclick="hwDelRef(${i})" style="color:var(--danger);cursor:pointer;margin-left:6px">✕</span></span>`).join(''):'<span style="font-size:10px;color:var(--text-3)">尚未上传</span>';
}

function hwBlockHtml(b,bi){
  const inp='font-size:11px;padding:4px 7px;border:1px solid var(--border);border-radius:2px;background:var(--surface);font-family:inherit';
  const T=HW_TYPES.find(t=>t[0]===b.type)||['','题目',''];
  let cfg='';
  if(b.type==='choice'){
    cfg=`<label style="font-size:10px;color:var(--text-3)">题数 <input type="number" min="1" value="${b.count||10}" onchange="hwSetBlock(${bi},'count',parseInt(this.value)||1)" style="${inp};width:60px"></label>`;
  } else if(b.type==='calc'){
    const legacy=(b.questions||[]).some(q=>(q.subs||1)>1);
    cfg=`<div style="font-size:10px;color:var(--text-3)">
      <label>大题数 <input type="number" min="1" value="${b.count||(b.questions||[]).length||3}" onchange="hwSetBlock(${bi},'count',parseInt(this.value)||1);hwSetBlock(${bi},'questions',null)" style="${inp};width:60px"></label>
      <span style="margin-left:8px">学生端每道大题可上传多张图（按顺序），无需分问</span>
      ${legacy?`<div style="margin-top:3px;color:var(--warn,#b8860b)">⚠ 此区块为旧版分问设置，修改大题数后将转为多图模式</div>`:''}
    </div>`;
  } else if(b.type==='term'||b.type==='essay'){
    const unit=b.type==='term'?'问':'题';
    cfg=`<div style="font-size:10px;color:var(--text-3)">
      题目内容（每${unit}一行，以「1. 」开头；直接粘贴即可）
      <textarea onchange="hwSetItems(${bi},this.value)" rows="5" placeholder="1. 请解释「社会资本」这一概念&#10;2. 请解释「文化再生产」&#10;3. 请解释「象征暴力」" style="${inp};width:100%;line-height:1.8;margin-top:3px;resize:vertical">${(b.items||[]).map(x=>`${x.num}. ${x.text}`).join('\n').replace(/</g,'&lt;')}</textarea>
      <div style="display:flex;gap:12px;align-items:center;margin-top:5px;flex-wrap:wrap">
        <label>选做数 <input type="number" min="0" value="${b.pick||0}" onchange="hwSetBlock(${bi},'pick',parseInt(this.value)||0)" style="${inp};width:56px"></label>
        <span>0＝全部作答；填 2 即「以上${unit}中任选 2 ${unit}作答」，学生端可勾选所答${unit}号</span>
      </div>
      ${(b.items||[]).length?'':`<div style="margin-top:3px">也可只设数量不写题干：<label>${unit}数 <input type="number" min="1" value="${b.count||3}" onchange="hwSetBlock(${bi},'count',parseInt(this.value)||1)" style="${inp};width:56px"></label></div>`}
    </div>`;
  } else if(b.type==='free'){
    cfg=`<div style="font-size:10px;color:var(--text-3)">题目（每题一行，以「1. 」开头）
      <textarea onchange="hwSetFree(${bi},this.value)" rows="4" placeholder="1. 请说明…&#10;2. 请分析…" style="${inp};width:100%;line-height:1.8;margin-top:3px;resize:vertical">${(b.items||[]).map(x=>`${x.num}. ${x.text}`).join('\n').replace(/</g,'&lt;')}</textarea>
      <label style="display:block;margin-top:5px">作答方式
        <select onchange="hwSetBlock(${bi},'answerMode',this.value)" style="${inp};margin-left:4px">
          <option value="whole" ${(b.answerMode||'whole')==='whole'?'selected':''}>整块统一作答（小问同属一个大题，只需一处上传/作答）</option>
          <option value="each" ${b.answerMode==='each'?'selected':''}>每题分别作答（每题独立作答与上传）</option>
        </select>
      </label></div>`;
  }
  return `<div style="border:1px solid var(--border-light);border-radius:3px;padding:9px 10px;margin-bottom:6px;background:var(--surface)">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap">
      <span style="font-size:11px;font-weight:600">### ${bi+1}　${T[1]}</span>
      <input value="${(b.title||'').replace(/"/g,'&quot;')}" placeholder="区块标题（可选，如 ERE过去问 第3章）" onchange="hwSetBlock(${bi},'title',this.value)" style="${inp};flex:1;min-width:140px">
      <span onclick="hwDelBlock(${bi})" style="font-size:10px;color:var(--danger);cursor:pointer">删除</span>
    </div>
    ${cfg}
    <div style="display:flex;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap">
      <label style="font-size:10px;color:var(--accent);cursor:pointer;border:1px solid var(--border);border-radius:2px;padding:2px 9px">📎 ${b.file?'更换题目文件':'上传题目 PDF / 图片'}
        <input type="file" accept=".pdf,image/*,.doc,.docx" style="display:none" onchange="hwUploadBlockFile(${bi},this)"></label>
      <span style="font-size:10px;color:var(--text-3)">${b.file?`已上传：${b.file.name||'文件'}`:'（选择题/计算题建议上传题目PDF）'}</span>
    </div>
  </div>`;
}

function hwCurLevel(){ return hwEditData.levels[hwEditLevel] || (hwEditData.levels[hwEditLevel] = {key:'',blocks:[]}); }
function hwAddLevel(k){ if(!k)return; hwEditData.levels.push({key:k,blocks:[]}); hwEditLevel=hwEditData.levels.length-1; hwEditorRender(); }
function hwDelLevel(i){ if(hwEditData.levels.length<=1)return; if(!confirm('删除该级别及其题目？'))return; hwEditData.levels.splice(i,1); hwEditLevel=0; hwEditorRender(); }
function hwAddBlock(t){ if(!t)return; const b={type:t,title:''}; if(t==='choice')b.count=10; if(t==='term'||t==='essay')b.count=3; if(t==='calc')b.count=3; if(t==='free'){b.items=[];b.answerMode='whole'} hwCurLevel().blocks.push(b); hwEditorRender(); }
function hwDelBlock(i){ hwCurLevel().blocks.splice(i,1); hwEditorRender(); }
function hwSetBlock(i,k,v){ hwCurLevel().blocks[i][k]=v; }
function hwSetCalc(i,raw){
  hwCurLevel().blocks[i].questions=String(raw||'').split('\n').map(l=>l.trim()).filter(Boolean).map((l,idx)=>{
    const [a,b]=l.split(/[|｜]/);
    const subs=parseInt(b);
    return { num: parseInt(a)||idx+1, subs: (subs&&subs>1)?subs:1 };  // 只写题号=不分问
  });
}
function hwSetItems(i,raw){
  const out=[];
  String(raw||'').replace(/\r/g,'').split('\n').forEach(line=>{
    const t=line.trim(); if(!t)return;
    const m=t.match(/^(\d+)[.、)]\s*(.*)$/);
    if(m) out.push({num:parseInt(m[1]),text:m[2].trim()});
    else if(out.length) out[out.length-1].text+='\n'+t;
    else out.push({num:1,text:t});
  });
  const items=out.filter(x=>x.text).map((x,ix)=>({num:ix+1,text:x.text}));
  const b=hwCurLevel().blocks[i];
  b.items=items;
  if(items.length) b.count=items.length;
}

function hwSetFree(i,raw){
  const out=[];
  String(raw||'').replace(/\r/g,'').split('\n').forEach(line=>{
    const t=line.trim(); if(!t)return;
    const m=t.match(/^(\d+)[.、)]\s*(.*)$/);
    if(m) out.push({num:parseInt(m[1]),text:m[2].trim()});
    else if(out.length) out[out.length-1].text+='\n'+t;
    else out.push({num:1,text:t});
  });
  hwCurLevel().blocks[i].items=out.filter(x=>x.text).map((x,ix)=>({num:ix+1,text:x.text}));
}

async function hwUploadRef(input){
  const files=[...(input.files||[])];
  if(!files.length)return;
  try{
    for(const f of files){
      const ext=(f.name.split('.').pop()||'pdf').toLowerCase();
      const url=await sbUpload('homework',`refs/${hwEditSession.id}-${Date.now()}.${ext}`,f);
      (hwEditData.refs=hwEditData.refs||[]).push({url,name:f.name});
    }
    hwEditorRender();
  }catch(e){alert('上传失败：'+e.message)}
  input.value='';
}
function hwDelRef(i){ hwEditData.refs.splice(i,1); hwEditorRender(); }

async function hwUploadBlockFile(bi,input){
  const f=input.files[0];
  if(!f)return;
  try{
    const ext=(f.name.split('.').pop()||'pdf').toLowerCase();
    const url=await sbUpload('homework',`q/${hwEditSession.id}-${Date.now()}.${ext}`,f);
    hwCurLevel().blocks[bi].file={url,name:f.name};
    hwEditorRender();
  }catch(e){alert('上传失败：'+e.message)}
  input.value='';
}

// ── 从往期作业选：列出所有有作业的单回（及模板里的作业），选一份载入编辑器 ──
let hwPickLoaded = '', hwPickKw = '', hwPickShown = LIST_PAGE;
function hwPickSummary(q){
  const n=hwNormalize({homework_questions:q});
  const T={choice:'选择',calc:'计算',term:'名词',essay:'论述',free:'自由'};
  const lv=n.levels.filter(L=>(L.blocks||[]).length);
  const bl=lv.flatMap(L=>L.blocks||[]);
  return `${lv.length>1?lv.length+'个级别 · ':''}${bl.length}个区块（${[...new Set(bl.map(b=>T[b.type]||b.type))].join('/')}）`;
}
function hwPickItems(){
  const me=hwEditSession||{};
  const title=(me.session_title||'').trim(), cname=(me.course_name||'').trim();
  const items=[];
  cachedSessions.forEach(x=>{
    if(x.id===me.id||!hwHasQ(x.homework_questions)) return;
    const c=cachedCourses.find(cc=>cc.id===x.course_id)||{};
    items.push({kind:'s',id:x.id,course:(x.course_name||c.name||'').trim(),period:c.first_session_date?c.first_session_date.slice(0,4)+'年'+effectivePeriod(c):'',
      num:x.session_number,title:(x.session_title||'').trim(),date:x.session_date||'',q:x.homework_questions,note:x.homework_note||''});
  });
  (cachedTemplates||[]).forEach(t=>(t.detail_rows||[]).forEach((r,ri)=>{
    if(!hwHasQ(r.homework_questions)) return;
    items.push({kind:'t',id:t.id+'#'+ri,course:(t.name||'').trim(),period:'模板',num:r.num,title:(r.title||'').trim(),date:'',q:r.homework_questions,note:r.homework_note||''});
  }));
  const score=i=>(title&&i.title===title?0:2)+(cname&&i.course===cname?0:1);
  return items.sort((a,b)=>score(a)-score(b)||(b.date||'').localeCompare(a.date||''));
}
async function hwPickOpen(){
  if(!Array.isArray(cachedTemplates)) cachedTemplates=await sb('/rest/v1/course_templates?select=*&order=created_at.desc').catch(()=>null);
  hwPickKw=''; hwPickShown=LIST_PAGE;
  hwPickRender();
}
// 搜索：整块重画后把原来的搜索框换回去（不丢光标、不打断输入法）
function hwPickMore(){ hwPickShown+=LIST_PAGE; hwPickRender(); }
function hwPickSearch(q){ hwPickKw=q; hwPickShown=LIST_PAGE; searchRerender('hwPickSearch',hwPickRender); }
function hwPickRender(){
  const box=document.getElementById('hwEditorBody'); if(!box) return;
  const esc=v=>String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
  const me=hwEditSession||{};
  const kw=hwPickKw.trim();
  let list=hwPickItems();
  if(kw) list=list.filter(i=>searchMatch(kw,[i.course,i.title,i.period],{names:0}));
  const total=list.length; list=list.slice(0,hwPickShown);
  const t=(me.session_title||'').trim();
  box.innerHTML=`
    <div style="display:flex;align-items:baseline;gap:8px;margin-bottom:8px">
      <div style="font-size:13px;font-weight:600;flex:1">📥 从往期作业选 — 载入到 第${me.session_number||''}回「${esc(me.session_title||'')}」</div>
      <button onclick="hwEditorRender()" style="font-size:11px;background:none;border:1px solid var(--border);border-radius:3px;padding:4px 10px;cursor:pointer;font-family:inherit">← 返回编辑</button>
    </div>
    <input id="hwPickSearch" value="${esc(hwPickKw)}" placeholder="搜索课程名 / 单回标题 / 期数…" oninput="searchBox(this,hwPickSearch)" style="width:100%;box-sizing:border-box;font-size:12px;padding:7px 10px;border:1px solid var(--border);border-radius:3px;background:var(--bg);font-family:inherit;margin-bottom:6px">
    <div style="font-size:10px;color:var(--text-3);margin-bottom:6px">同标题的单回排在最前，其次是同名课程。点一行即载入（会替换编辑器里当前的内容，保存前不会生效）。共 ${total} 条</div>
    <div style="max-height:60vh;overflow-y:auto;border:1px solid var(--border-light);border-radius:3px">
      ${list.length?list.map(i=>`<div onclick="hwPickUse('${esc(i.id)}')" style="display:flex;gap:8px;align-items:center;padding:7px 10px;border-bottom:1px solid var(--border-light);cursor:pointer;font-size:12px" onmouseover="this.style.background='var(--bg)'" onmouseout="this.style.background=''">
        <div style="flex:1;min-width:0">
          <div><span style="font-weight:600">${esc(i.course)}</span> <span style="font-size:10px;color:var(--text-3)">${esc(i.period)}</span> 第${i.num??'-'}回「${esc(i.title||'（无标题）')}」${t&&i.title===t?'<span style="font-size:9px;color:var(--accent);margin-left:4px">同标题</span>':''}</div>
          <div style="font-size:10px;color:var(--text-3)">${i.date?esc(i.date)+' · ':''}${esc(hwPickSummary(i.q))}${i.note?' · '+esc(i.note.slice(0,30)):''}</div>
        </div>
        <span style="font-size:10px;color:${i.kind==='t'?'var(--accent)':'var(--text-3)'};white-space:nowrap">${i.kind==='t'?'模板':'单回'}</span>
      </div>`).join(''):`<div style="font-size:12px;color:var(--text-3);padding:16px;text-align:center">${kw?'无匹配':'没有找到其他有作业的单回'}</div>`}
    </div>${total>list.length?`<div onclick="hwPickMore()" style="text-align:center;padding:10px;font-size:11px;color:var(--accent);cursor:pointer">加载更多（还有 ${total-list.length} 条）</div>`:''}`;
}
function hwPickUse(id){
  const i=hwPickItems().find(x=>x.id===id); if(!i) return;
  const n=hwNormalize({homework_questions:JSON.parse(JSON.stringify(i.q)),homework_note:i.note});
  const hasNow=(hwEditData.levels||[]).some(L=>(L.blocks||[]).length);
  if(hasNow&&!confirm('编辑器里已有作业内容，载入后会被替换（保存前不会生效）。继续？')) return;
  hwEditData=n; hwEditLevel=0;
  hwPickLoaded=`${i.course} ${i.period} 第${i.num??'-'}回「${i.title||'（无标题）'}」`;
  hwEditorRender();
}

// 编辑器顶部：直接改整门课 / 单回的作业发布日（立即保存）
async function hwSetCourseRelease(v){
  if(v==='') return;
  const s=hwEditSession; const c=cachedCourses.find(x=>x.id===s.course_id); if(!c) return;
  const n=parseInt(v)||null;
  try{ await sb(`/rest/v1/courses?id=eq.${c.id}`,'PATCH',{hw_release_days:n}); c.hw_release_days=n; hwKeepNoteRender(); }
  catch(e){alert('保存失败：'+e.message)}
}
async function hwSetSessionRelease(v){
  const s=hwEditSession;
  try{ await sb(`/rest/v1/course_sessions?id=eq.${s.id}`,'PATCH',{hw_release_date:v||null}); s.hw_release_date=v||null; hwKeepNoteRender(); }
  catch(e){alert('保存失败：'+e.message)}
}
// 重绘编辑器但保住还没保存的说明文字
function hwKeepNoteRender(){
  const el=document.getElementById('hw_note'); if(el&&hwEditData) hwEditData.note=el.value;
  hwEditorRender();
}

async function hwSaveQuestions(sessionId, silent){
  const note=((document.getElementById('hw_note')||{}).value||'').trim();
  const levels=hwEditData.levels.filter(L=>(L.blocks||[]).length);
  const payload=levels.length?{version:2,levels,refs:hwEditData.refs||[]}:null;
  try{
    await sb(`/rest/v1/course_sessions?id=eq.${sessionId}`,'PATCH',{
      homework_questions:payload, homework_note:note||null, homework_enabled:!!payload,
    });
    const s=cachedSessions.find(x=>x.id===sessionId);
    if(s){s.homework_questions=payload;s.homework_note=note||null;s.homework_enabled=!!payload}
    if(silent) return;
    document.getElementById('hwEditorModal')?.remove();
    renderCoursesPage(document.getElementById('mainContent'));
    alert(payload?`已布置作业（${levels.length}个级别，共 ${levels.reduce((n,L)=>n+L.blocks.length,0)} 个题型区块）`:'已清空该次作业');
  }catch(e){alert('保存失败：'+e.message)}
}

// ══ 作业写入课程模板（按模板名/课程名 + 回数绑定，套用模板时自动带出） ══
// ── 作业是否已存入同名模板（课程清理页标签 / 批量写入）──
function hwHasQ(q){ return Array.isArray(q) ? q.length>0 : !!(q && Array.isArray(q.levels) && q.levels.length); }
function hwStableJson(v){
  if(Array.isArray(v)) return '['+v.map(hwStableJson).join(',')+']';
  if(v&&typeof v==='object') return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+hwStableJson(v[k])).join(',')+'}';
  return JSON.stringify(v===undefined?null:v);
}
function hwTplCands(name){ const n=(name||'').trim(); return (cachedTemplates||[]).filter(t=>(t.name||'').trim()===n); }
// 这门课需要存进模板的作业回次：同名的更新一期如果同一回也有作业，以新一期为准（旧课不再提示、也不会覆盖）
function hwTplSessions(c){
  const n=(c.name||'').trim(), d=c.first_session_date||'';
  const newer=cachedCourses.filter(x=>x.id!==c.id&&(x.name||'').trim()===n&&(x.first_session_date||'')>d).map(x=>x.id);
  const taken=new Set(cachedSessions.filter(s=>newer.includes(s.course_id)&&hwHasQ(s.homework_questions)).map(s=>String(s.session_number)));
  return cachedSessions.filter(s=>s.course_id===c.id&&hwHasQ(s.homework_questions)&&s.session_number!=null&&!taken.has(String(s.session_number)));
}
// 返回 null=没有作业或模板未加载；{noTpl:true,total}；{missing,total,tpl}（多个同名模板取差得最少的那个）
function hwTplStatus(c){
  if(!Array.isArray(cachedTemplates)) return null;
  const hs=hwTplSessions(c);
  if(!hs.length) return null;
  const cands=hwTplCands(c.name);
  if(!cands.length) return {noTpl:true,total:hs.length};
  let best=null;
  cands.forEach(t=>{
    const rows=t.detail_rows||[];
    const missing=hs.filter(s=>{
      const r=rows.find(r=>String(r.num)===String(s.session_number));
      return !r||!hwHasQ(r.homework_questions)||hwStableJson(r.homework_questions)!==hwStableJson(s.homework_questions);
    }).length;
    if(!best||missing<best.missing) best={missing,total:hs.length,tpl:t};
  });
  return best;
}
function hwTplTag(c){
  const st=hwTplStatus(c); if(!st) return '';
  const ended=courseIsEnded(c);
  const sty=ended?'background:#f8e4dc;color:#8a2a1a;border:1px solid #d9a08a':'background:var(--bg);color:var(--text-3);border:1px solid var(--border)';
  if(st.noTpl) return `<span onclick="event.stopPropagation();if(confirm('这门课没有同名模板，作业无法带到下一期。\\n现在「💾 存为模板」吗？（模板名请保持与课程名相同）'))openSaveAsTemplate('${c.id}')" title="点击去存为模板" style="font-size:9px;border-radius:2px;padding:1px 5px;margin-left:4px;cursor:pointer;${sty}">⚠ 无模板，作业无法带到下一期</span>`;
  if(!st.missing) return '';
  return `<span title="有作业的回次中，模板里没有或是旧版本的回数" style="font-size:9px;border-radius:2px;padding:1px 5px;margin-left:4px;${sty}">⚠ ${st.missing}回作业未存入模板</span>`;
}
// 把作业按回数写进模板（不弹窗），返回写入回数
async function hwWriteToTpl(c, tpl){
  const hs=hwTplSessions(c);
  const rows=[...(tpl.detail_rows||[])];
  hs.forEach(s=>{
    const i=rows.findIndex(r=>String(r.num)===String(s.session_number));
    if(i>=0) rows[i]={...rows[i], homework_questions:s.homework_questions, homework_note:s.homework_note||null};
    else rows.push({num:s.session_number,title:s.session_title||'',teacher:s.session_teacher||'',homework_questions:s.homework_questions,homework_note:s.homework_note||null});
  });
  await sb(`/rest/v1/course_templates?id=eq.${tpl.id}`,'PATCH',{detail_rows:rows});
  tpl.detail_rows=rows;
  return hs.length;
}
// 一键：当前列表里所有「作业未存模板」的课，一次全部存进同名模板（旧课程补存用）
async function hwSaveAllCoursesToTemplates(){
  if(!Array.isArray(cachedTemplates)){ alert('模板还没加载完，请稍后再点'); return; }
  const list=(cleanupLastFiltered||[]).filter(c=>{ const st=hwTplStatus(c); return st&&(st.noTpl||st.missing>0); })
    .sort((a,b)=>(a.first_session_date||'').localeCompare(b.first_session_date||''));   // 旧的先写，新一期后写
  if(!list.length){ alert('当前列表里没有需要存入模板的作业'); return; }
  const noTpl=list.filter(c=>hwTplStatus(c).noTpl);
  const withTpl=list.filter(c=>!hwTplStatus(c).noTpl);
  const multi=withTpl.filter(c=>hwTplCands(c.name).length>1);
  if(!confirm(`当前列表里有 ${list.length} 门课的作业没存进模板：\n· ${withTpl.length} 门有同名模板，直接写入${multi.length?`（其中 ${multi.length} 门有多个同名模板，自动写入差别最少的那个）`:''}\n· ${noTpl.length} 门没有同名模板\n\n确定开始？`)) return;
  let makeNew=false;
  if(noTpl.length) makeNew=confirm(`${noTpl.length} 门课没有同名模板：\n${[...new Set(noTpl.map(c=>c.name))].slice(0,15).join('、')}${noTpl.length>15?' …':''}\n\n要自动用课程名新建模板吗？（确定＝新建；取消＝跳过这些课）`);
  let okC=0, okN=0, created=0; const errs=[];
  for(const c of list){
    try{
      let st=hwTplStatus(c);
      if(!st||(!st.noTpl&&!st.missing)) continue;   // 同名课刚刚已处理过
      if(st.noTpl){
        if(!makeNew) continue;
        const tpl=await saveAsTemplate(c.id,(c.name||'').trim(),true);
        if(!tpl) throw new Error('新建模板失败');
        created++; okC++; okN+=hwTplSessions(c).length;
        continue;
      }
      okN+=await hwWriteToTpl(c, st.tpl); okC++;
    }catch(e){ errs.push(`${c.name}：${e.message}`); }
  }
  renderCourseCleanupPage(document.getElementById('mainContent'));
  alert(`完成：${okC} 门课、共 ${okN} 回作业已存入模板${created?`（新建模板 ${created} 个）`:''}${errs.length?`\n\n失败 ${errs.length} 门：\n`+errs.join('\n'):''}`);
}
// 把一门课所有有作业的回次，按回数一次性写入同名模板
async function hwSaveAllToTemplate(courseId){
  const c=cachedCourses.find(x=>x.id===courseId); if(!c) return;
  const hs=hwTplSessions(c);
  if(!hs.length){ alert('这门课没有需要存的作业回次'); return; }
  const cands=hwTplCands(c.name);
  if(!cands.length){ alert(`没有找到与课程「${c.name}」同名的模板，请先点「💾 存为模板」`); return; }
  let tpl=cands[0];
  if(cands.length>1){
    const pick=prompt(`有 ${cands.length} 个同名模板，请输入要写入的序号（1-${cands.length}）：\n`+cands.map((t,i)=>`${i+1}. ${t.name}（${(t.detail_rows||[]).length}回，创建于 ${(t.created_at||'').slice(0,10)}）`).join('\n'),'1');
    const idx=parseInt(pick)-1;
    if(isNaN(idx)||!cands[idx]) return;
    tpl=cands[idx];
  }
  try{
    await hwWriteToTpl(c, tpl);
    renderCourseCleanupPage(document.getElementById('mainContent'));
    alert(`已把 ${hs.length} 回作业写入模板「${tpl.name}」\n以后用该模板开新一期，这些作业会自动带出`);
  }catch(e){ alert('写入模板失败：'+e.message); }
}

// ── 作业继承：把一门课（往期）的作业，按单回标题复制到另一门课（如新一期）──
let hwInhSrc=null, hwInhTgt='', hwInhOverwrite=false;
function hwInhUsable(s){ const t=(s.session_title||'').trim(); return t&&t!=='休讲'&&!s.is_cancelled; }
function hwInhSessions(cid){ return cachedSessions.filter(s=>s.course_id===cid).sort((a,b)=>(a.session_date||'').localeCompare(b.session_date||'')||((a.session_number||0)-(b.session_number||0))); }
// 按标题配对：同一标题出现多次时按先后顺序一一对应
function hwInhPlan(srcId, tgtId, overwrite){
  const occ=list=>{ const cnt={}; return list.filter(hwInhUsable).map(s=>{ const t=s.session_title.trim(); cnt[t]=(cnt[t]||0)+1; return {s,key:t+'#'+cnt[t]}; }); };
  const tgtMap={}; occ(hwInhSessions(tgtId)).forEach(x=>tgtMap[x.key]=x.s);
  const srcAll=hwInhSessions(srcId);
  const plan=[];
  const usableOcc=occ(srcAll); const keyOf=new Map(usableOcc.map(x=>[x.s.id,x.key]));
  srcAll.filter(s=>hwHasQ(s.homework_questions)).forEach(s=>{
    const k=keyOf.get(s.id);
    const t=k?tgtMap[k]:null;
    let act;
    if(!t) act='none';
    else if(hwHasQ(t.homework_questions)) act=hwStableJson(t.homework_questions)===hwStableJson(s.homework_questions)?'same':(overwrite?'overwrite':'skip');
    else act='copy';
    plan.push({src:s,tgt:t,act});
  });
  return plan;
}
function openHwInherit(srcId){
  const src=cachedCourses.find(c=>c.id===srcId); if(!src) return;
  hwInhSrc=srcId; hwInhOverwrite=false;
  const n=(src.name||'').trim();
  const same=cachedCourses.filter(c=>c.id!==srcId&&(c.name||'').trim()===n).sort((a,b)=>(b.first_session_date||'').localeCompare(a.first_session_date||''));
  hwInhTgt=(same.find(c=>(c.first_session_date||'')>(src.first_session_date||''))||same[0]||{}).id||'';
  document.getElementById('hwInhModal')?.remove();
  const ov=document.createElement('div');
  ov.id='hwInhModal';
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:30px 16px;overflow-y:auto';
  ov.innerHTML='<div id="hwInhBox" style="background:var(--surface);border-radius:6px;padding:18px 20px;max-width:720px;width:100%"></div>';
  ov.onclick=e=>{ if(e.target===ov) ov.remove(); };
  document.body.appendChild(ov);
  hwInhRender();
}
function hwInhRender(){
  const box=document.getElementById('hwInhBox'); if(!box) return;
  const src=cachedCourses.find(c=>c.id===hwInhSrc); if(!src) return;
  const esc=v=>String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
  const n=(src.name||'').trim();
  const lab=c=>`${esc(c.name)}（${c.first_session_date?c.first_session_date.slice(0,4)+'年'+effectivePeriod(c):'未排期'}${c.campus?' · '+esc(c.campus):''}${courseIsEnded(c)?' · 已结课':''}）`;
  const byDate=(a,b)=>(b.first_session_date||'').localeCompare(a.first_session_date||'');
  const same=cachedCourses.filter(c=>c.id!==hwInhSrc&&(c.name||'').trim()===n).sort(byDate);
  const others=cachedCourses.filter(c=>c.id!==hwInhSrc&&(c.name||'').trim()!==n&&!courseIsEnded(c)).sort(byDate);
  const plan=hwInhTgt?hwInhPlan(hwInhSrc,hwInhTgt,hwInhOverwrite):[];
  const cnt=a=>plan.filter(p=>p.act===a).length;
  const todo=cnt('copy')+cnt('overwrite');
  const tagOf={copy:['继承','var(--ok,#2a9e6a)'],overwrite:['覆盖','#b8860b'],skip:['已有作业 · 跳过','var(--text-3)'],same:['内容相同','var(--text-3)'],none:['找不到同名单回','var(--danger,#b03a2e)']};
  const selSty='font-size:12px;padding:5px 8px;border:1px solid var(--border);border-radius:3px;background:var(--bg);font-family:inherit';
  box.innerHTML=`
    <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:10px">
      <div style="font-size:15px;font-weight:600">作业继承</div>
      <div style="font-size:11px;color:var(--text-3);flex:1">从 ${lab(src)}，按单回标题复制作业</div>
      <button onclick="document.getElementById('hwInhModal').remove()" style="background:none;border:none;font-size:18px;cursor:pointer;color:var(--text-3)">×</button>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
      <span style="font-size:11px;color:var(--text-3)">继承到</span>
      <select onchange="hwInhTgt=this.value;hwInhRender()" style="${selSty};flex:1;min-width:240px">
        <option value="" ${hwInhTgt?'':'selected'}>— 选择目标课程 —</option>
        ${same.length?`<optgroup label="同名课程">${same.map(c=>`<option value="${c.id}" ${c.id===hwInhTgt?'selected':''}>${lab(c)}</option>`).join('')}</optgroup>`:''}
        ${others.length?`<optgroup label="其他进行中的课程">${others.map(c=>`<option value="${c.id}" ${c.id===hwInhTgt?'selected':''}>${lab(c)}</option>`).join('')}</optgroup>`:''}
      </select>
      <span style="font-size:11px;color:var(--text-3)">目标回次已有作业时</span>
      <select onchange="hwInhOverwrite=this.value==='1';hwInhRender()" style="${selSty}">
        <option value="0" ${hwInhOverwrite?'':'selected'}>跳过</option>
        <option value="1" ${hwInhOverwrite?'selected':''}>覆盖</option>
      </select>
    </div>
    ${!hwInhTgt?'<div style="font-size:12px;color:var(--text-3);padding:16px;text-align:center">请先选择目标课程</div>':`
    <div style="font-size:11px;color:var(--text-2);margin-bottom:6px">将继承 <b>${todo}</b> 回${cnt('none')?` · 找不到同名单回 ${cnt('none')} 回`:''}${cnt('skip')?` · 跳过 ${cnt('skip')} 回`:''}${cnt('same')?` · 内容相同 ${cnt('same')} 回`:''}</div>
    <div style="max-height:46vh;overflow-y:auto;border:1px solid var(--border-light);border-radius:3px">
      ${plan.map(p=>{const [t,col]=tagOf[p.act];return `<div style="display:flex;gap:8px;align-items:center;padding:5px 10px;border-bottom:1px solid var(--border-light);font-size:12px">
        <span style="flex:1;min-width:0">第 ${p.src.session_number??'-'} 回「${esc(p.src.session_title||'（无标题）')}」${p.tgt?` <span style="color:var(--text-3)">→ 第 ${p.tgt.session_number??'-'} 回 ${esc(p.tgt.session_date||'')}</span>`:''}</span>
        <span style="font-size:10px;color:${col};white-space:nowrap">${t}</span></div>`;}).join('')}
    </div>`}
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
      <button class="btn btn-outline btn-sm" onclick="document.getElementById('hwInhModal').remove()">取消</button>
      <button class="btn btn-primary btn-sm" ${todo?'':'disabled'} onclick="hwInhRun()">继承 ${todo} 回作业</button>
    </div>`;
}
async function hwInhRun(){
  const plan=hwInhPlan(hwInhSrc,hwInhTgt,hwInhOverwrite).filter(p=>p.act==='copy'||p.act==='overwrite');
  if(!plan.length) return;
  // 要覆盖的回次如果已有学生提交，不动
  const skipped=[];
  const ow=plan.filter(p=>p.act==='overwrite').map(p=>p.tgt.id);
  let subbed=new Set();
  if(ow.length){
    const subs=await sb(`/rest/v1/homework_submissions?session_id=in.(${ow.map(x=>`"${x}"`).join(',')})&select=session_id`).catch(()=>[]);
    subbed=new Set((subs||[]).map(x=>x.session_id));
  }
  let done=0; const errs=[];
  for(const p of plan){
    if(subbed.has(p.tgt.id)){ skipped.push(`第 ${p.tgt.session_number} 回已有学生提交，没有覆盖`); continue; }
    const patch={homework_questions:p.src.homework_questions,homework_note:p.src.homework_note||null,homework_enabled:true};
    try{ await sb(`/rest/v1/course_sessions?id=eq.${p.tgt.id}`,'PATCH',patch); Object.assign(p.tgt,patch); done++; }
    catch(e){ errs.push(`第 ${p.tgt.session_number} 回：${e.message}`); }
  }
  document.getElementById('hwInhModal')?.remove();
  if(curPage==='coursecleanup') renderCourseCleanupPage(document.getElementById('mainContent'));
  const tgt=cachedCourses.find(c=>c.id===hwInhTgt)||{};
  alert(`已把 ${done} 回作业继承到「${tgt.name||''}」${[...skipped,...errs].length?'\n\n'+[...skipped,...errs].join('\n'):''}`);
}

async function hwSaveToTemplate(sessionId){
  const s=cachedSessions.find(x=>x.id===sessionId);
  if(!s){alert('未找到课次');return}
  // 先保存到课次本身
  await hwSaveQuestions(sessionId, true);
  const payload=s.homework_questions, note=s.homework_note;
  if(!payload){alert('该回没有作业内容，已清空课次作业；如需同步清空模板请手动编辑模板');return}
  try{
    if(!cachedTemplates) cachedTemplates=await sb('/rest/v1/course_templates?select=*&order=created_at.desc');
    const cname=(s.course_name||'').trim();
    const cands=(cachedTemplates||[]).filter(t=>(t.name||'').trim()===cname);
    let tpl=cands[0];
    if(!cands.length){
      const pick=prompt(`没有找到与课程「${cname}」同名的模板。\n请输入要写入的模板名称（需与列表中的模板名完全一致）：`,cname);
      if(!pick)return;
      tpl=(cachedTemplates||[]).find(t=>(t.name||'').trim()===pick.trim());
      if(!tpl){alert('未找到该模板，请先在课程统合中「存为模板」');return}
    }else if(cands.length>1){
      const pick=prompt(`有 ${cands.length} 个同名模板，请输入要写入的序号（1-${cands.length}）：\n`+cands.map((t,i)=>`${i+1}. ${t.name}（${(t.detail_rows||[]).length}回，创建于 ${(t.created_at||'').slice(0,10)}）`).join('\n'),'1');
      const idx=parseInt(pick)-1;
      if(isNaN(idx)||!cands[idx])return;
      tpl=cands[idx];
    }
    const rows=[...(tpl.detail_rows||[])];
    const n=s.session_number;
    const i=rows.findIndex(r=>String(r.num)===String(n));
    if(i>=0){ rows[i]={...rows[i], homework_questions:payload, homework_note:note||null}; }
    else { rows.push({num:n,title:s.session_title||'',teacher:s.session_teacher||'',homework_questions:payload,homework_note:note||null}); }
    await sb(`/rest/v1/course_templates?id=eq.${tpl.id}`,'PATCH',{detail_rows:rows});
    const ci=cachedTemplates.findIndex(x=>x.id===tpl.id);
    if(ci>=0) cachedTemplates[ci].detail_rows=rows;
    document.getElementById('hwEditorModal')?.remove();
    renderCoursesPage(document.getElementById('mainContent'));
    alert(`已保存，并写入模板「${tpl.name}」第 ${n} 回\n以后用该模板开新一期，这一回的作业会自动带出`);
  }catch(e){alert('写入模板失败：'+e.message)}
}

// ══════════════════════════════════
// 课程学生成员（课程清理 →「👥 学生成员」）
// 规则与判断函数见 shared/constants.js（courseMemberIds / courseDefaultMember / studentInCourse）
// major 模式：点掉默认成员 → exclude；点上非默认的人 → include；恢复默认状态时删掉对应行
// list  模式：点上 → include；点掉 → 删除该行
// 同时选中多门课时，名字按钮对所有选中的课统一操作
// ══════════════════════════════════
let cmCourseIds=[];      // 弹窗里正在编辑的课程 id
let cmOtherOpen=false, cmOtherMajors=[], cmOtherScope='novip', cmByMajors=[];  // 其他专业加入 / 名字列表按专业筛选
let cmScopeAll=false;    // 名字列表：false=本课涉及专业；true=全部学生
let cmSearch='';

function cmEsc(v){ return String(v==null?'':v).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;'); }
function cmActiveStudents(){ return (cachedStudents||[]).filter(s=>(!s.status||s.status==='active')&&sourceAllowed(s,mgrSources())); }   // 管理模式老师的来源限制
function cmRowsOf(cid){ return (cachedCourseMembers||[]).filter(r=>String(r.course_id)===String(cid)); }
function cmCourse(cid){ return (cachedCourses||[]).find(c=>String(c.id)===String(cid)); }
function cmMemberSet(c){ return courseMemberIds(c, cmActiveStudents(), cmRowsOf(c.id)); }

// 课程行上的小标签：指定名单 N人 / 按专业有增减时 +a / −b
function cmRowTag(c){
  const rows=cmRowsOf(c.id);
  const tag=t=>`<span style="font-size:9px;background:#e8eef8;color:#2c4a7c;border-radius:2px;padding:1px 6px;margin-left:6px;font-weight:500">${t}</span>`;
  if(courseMemberMode(c)==='list') return tag(`指定名单 ${rows.filter(r=>r.kind==='include').length}人`);
  if(courseMemberMode(c)==='class') return tag(`按班级${typeof classNamesOf==='function'&&classNamesOf(c.class_ids).length?'：'+classNamesOf(c.class_ids).join('・'):''}`);
  const inc=rows.filter(r=>r.kind==='include').length, exc=rows.filter(r=>r.kind==='exclude').length;
  return (inc||exc)?tag(`${inc?'+'+inc:''}${inc&&exc?' / ':''}${exc?'−'+exc:''}`):'';
}

function openCourseMembers(){
  if(!cleanupSelected.size){ alert('请先在列表里选中至少一门课'); return; }
  cmCourseIds=[...cleanupSelected].filter(id=>cmCourse(id));
  if(!cmCourseIds.length){ alert('找不到所选课程'); return; }
  cmScopeAll=false; cmSearch=''; cmOtherOpen=false; cmOtherMajors=[]; cmOtherScope='novip'; cmByMajors=[];
  document.getElementById('cmModal')?.remove();
  const ov=document.createElement('div');
  ov.id='cmModal';
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:30px 16px;overflow-y:auto';
  ov.innerHTML='<div id="cmBox" style="background:var(--surface);border-radius:6px;padding:18px 20px;max-width:760px;width:100%"></div>';
  ov.onclick=e=>{ if(e.target===ov) cmClose(); };
  document.body.appendChild(ov);
  cmRender();
}
function cmClose(){
  document.getElementById('cmModal')?.remove();
  renderCourseCleanupPage(document.getElementById('mainContent'));
}

function cmRender(){
  const box=document.getElementById('cmBox'); if(!box) return;
  const courses=cmCourseIds.map(cmCourse).filter(Boolean);
  const modes=[...new Set(courses.map(courseMemberMode))];
  const multi=courses.length>1;
  const sets=courses.map(cmMemberSet);
  const counts=courses.map((c,i)=>{
    if(courseAttMode(c)!=='open') return `${multi?cmEsc(c.name)+' ':''}${sets[i].size} 人`;
    const r=cmRoleCount(c);
    return `${multi?cmEsc(c.name)+' ':''}必修 ${r.req} 人 · 选修 ${r.el} 人`;
  });
  const openNote=courses.some(c=>courseAttMode(c)==='open')?`<div style="font-size:11px;color:var(--text-3);margin-bottom:10px">组内开放：${cmEsc(courses.filter(c=>courseAttMode(c)==='open').map(c=>courseOwnMajors(c).map(m=>MAJORS[m]||m).join('・')||'（未设具体专业）').filter((v,i,a)=>a.indexOf(v)===i).join('・'))}的学生是必修，同组其他专业的学生是选修（不用再单独加入成员，也会自动算选修）。</div>`:'';
  box.innerHTML=`
    <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:4px">
      <div style="font-size:15px;font-weight:600">学生成员</div>
      <div style="font-size:11px;color:var(--text-3);flex:1">${multi?`同时编辑 ${courses.length} 门课：点名字会对所有选中的课统一加入 / 移除`:cmEsc(courses[0].name)}</div>
      <button onclick="cmClose()" style="background:none;border:none;font-size:18px;cursor:pointer;color:var(--text-3)">×</button>
    </div>
    <div style="font-size:12px;margin-bottom:${openNote?'4':'10'}px">当前成员 <b>${counts.join('　·　')}</b></div>
    ${openNote}
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
      <span style="font-size:11px;color:var(--text-3)">成员模式</span>
      <select onchange="cmSetMode(this.value)" style="font-size:12px;padding:4px 8px;border:1px solid var(--border);border-radius:3px;background:var(--bg);font-family:inherit">
        ${modes.length>1?'<option value="" selected>（混合）</option>':''}
        <option value="major" ${modes.length===1&&modes[0]==='major'?'selected':''}>按专业（同专业在读学生，不含纯VIP）</option>
        <option value="class" ${modes.length===1&&modes[0]==='class'?'selected':''}>按班级（所属班级的在读学生）</option>
        <option value="list" ${modes.length===1&&modes[0]==='list'?'selected':''}>指定名单（只有名单里的人）</option>
      </select>
      ${modes.includes('list')&&typeof classesInView==='function'&&classesInView().length?`<select onchange="cmAddWholeClass(this.value)" style="font-size:12px;padding:4px 8px;border:1px solid var(--border);border-radius:3px;background:var(--bg);font-family:inherit"><option value="">＋ 整个班级…</option>${classesInView().map(k=>`<option value="${cmEsc(k.id)}">${cmEsc(k.name)}</option>`).join('')}</select>`:''}
      <button class="btn btn-outline btn-sm" onclick="cmQuickAdd('vip')">＋ 同专业纯 VIP 学生</button>
      <button class="btn btn-outline btn-sm" onclick="cmQuickAdd('all')">＋ 同专业全部学生</button>
      <button class="btn btn-outline btn-sm${cmOtherOpen?' active':''}" onclick="cmOtherOpen=!cmOtherOpen;cmRender()">＋ 其他专业学生</button>
      <button class="btn btn-outline btn-sm" style="color:var(--danger)" onclick="cmDeselectAll()">全部取消选择</button>
      ${modes.includes('major')||modes.includes('class')?'<button class="btn btn-outline btn-sm" onclick="cmClearList()">恢复默认成员</button>':''}
    </div>
    ${cmOtherHtml(courses)}
    ${typeof cmClassBarHtml==='function'?cmClassBarHtml(courses):''}
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
      <input id="cmSearchInput" value="${cmEsc(cmSearch)}" placeholder="搜索姓名（汉字 / 拼音首字母）/ 专业…" oninput="searchBox(this,cmSetSearch)" style="flex:1;min-width:180px;font-size:13px;padding:7px 10px;border:1px solid var(--border);border-radius:4px;background:var(--bg);font-family:inherit">
      <div class="filter-chip${cmScopeAll?'':' active'}" onclick="cmScopeAll=false;cmRender()" style="font-size:11px;padding:3px 10px">本课专业</div>
      <div class="filter-chip${cmScopeAll?' active':''}" onclick="cmScopeAll=true;cmRender()" style="font-size:11px;padding:3px 10px">全部学生</div>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
      <span style="font-size:11px;color:var(--text-3)">按专业</span>
      ${chipFold(cmViewMajors().map(k=>({on:cmByMajors.includes(k),html:`<div class="filter-chip${cmByMajors.includes(k)?' active':''}" onclick="cmToggleIn('cmByMajors','${k}')" style="font-size:11px;padding:3px 10px">${cmEsc(MAJORS[k]||k)}</div>`})))}
    </div>
    <div style="font-size:10px;color:var(--text-3);margin-bottom:8px">点名字切换是否成员：<span style="color:var(--accent);font-weight:600">深色</span>=成员${multi?'，<span style="color:var(--accent)">虚线框「部分」</span>=只在部分选中的课里是成员':''}；标「纯VIP」的学生按专业模式下默认不是成员。</div>
    <div id="cmNames" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:6px;max-height:52vh;overflow-y:auto"></div>
    <div id="cmMsg" style="font-size:11px;color:var(--danger);min-height:14px;margin-top:6px"></div>`;
  cmRenderNames();
}

// 组内开放的课：必修 / 选修人数（成员按专业判断；同组非成员也算选修）
function cmStuRole(c,s){ return studentAttRole(s,c,cmRowsOf(c.id).filter(r=>String(r.student_id)===String(s.id))); }
function cmRoleCount(c){
  let req=0,el=0;
  cmActiveStudents().forEach(s=>{ const r=cmStuRole(c,s); if(r==='required') req++; else if(r==='elective') el++; });
  return {req,el};
}
function cmSetSearch(q){ cmSearch=q; cmRenderNames(); }
function cmRenderNames(){
  const el=document.getElementById('cmNames'); if(!el) return;
  const courses=cmCourseIds.map(cmCourse).filter(Boolean);
  const sets=courses.map(cmMemberSet);
  const majors=new Set(); courses.forEach(c=>courseMajorSet(c).forEach(m=>majors.add(m)));
  const rowIds=new Set(); courses.forEach(c=>cmRowsOf(c.id).forEach(r=>rowIds.add(String(r.student_id))));
  const clsIds=new Set(); courses.forEach(c=>courseClassIds(c).forEach(x=>clsIds.add(x)));
  let pool=cmActiveStudents().filter(s=>cmScopeAll||majors.has(s.major)||rowIds.has(String(s.id))||studentClassIds(s).some(x=>clsIds.has(x)));
  if(cmByMajors.length) pool=pool.filter(s=>cmByMajors.includes(s.major));
  if(cmSearch.trim()) pool=pool.filter(s=>matchesStudentSearch(s,cmSearch));
  const n=courses.length;
  el.innerHTML=pool.length?pool.map(s=>{
    const k=sets.filter(st=>st.has(String(s.id))).length;
    const full=k===n, part=k>0&&k<n;
    const vip=isPureVipStudent(s);
    const outMajor=!majors.has(s.major);
    const roleTxt=(n===1&&courseAttMode(courses[0])==='open')?({required:'必修',elective:'选修'})[cmStuRole(courses[0],s)]||'':'';
    const showMj=outMajor||(roleTxt&&n===1);
    const bd=full?'1px solid var(--accent)':part?'1px dashed var(--accent)':'1px solid var(--border)';
    const bg=full?'var(--accent)':part?'var(--accent-light,#f3ead9)':'var(--surface)';
    const fg=full?'#fff':'var(--text)';
    return `<button onclick="cmToggle('${cmEsc(s.id)}')" style="font-family:'Noto Serif SC',serif;font-size:13px;font-weight:600;padding:9px 4px;border:${bd};border-radius:8px;background:${bg};cursor:pointer;color:${fg};line-height:1.3">
      ${cmEsc(s.name)}
      ${(vip||part||showMj||roleTxt)?`<span style="display:block;font-size:9px;font-weight:400;margin-top:2px;opacity:.85">${[vip?'纯VIP':'',showMj?(MAJORS[s.major]||s.major||'外专业'):'',part?`部分 ${k}/${n}`:'',roleTxt].filter(Boolean).join(' · ')}</span>`:''}
    </button>`;
  }).join(''):`<div style="grid-column:1/-1;font-size:12px;color:var(--text-3);padding:16px;text-align:center">${cmSearch?'无匹配':'没有学生'}</div>`;
}

// ── 数据写入 ──
// 把某学生在某课的状态改为「成员 / 非成员」，返回需要执行的操作（不直接写库）
function cmPlan(c, s, wantMember){
  const sid=String(s.id), cid=String(c.id);
  const row=cmRowsOf(cid).find(r=>String(r.student_id)===sid);
  const isMember=cmMemberSet(c).has(sid);
  if(isMember===wantMember) return null;
  if(courseMemberMode(c)==='list'){
    return wantMember ? {op:'upsert',course_id:cid,student_id:sid,kind:'include'} : {op:'delete',course_id:cid,student_id:sid};
  }
  const isDefault=courseDefaultMember(s,c)&&cmActiveStudents().some(x=>String(x.id)===sid);
  if(wantMember) return isDefault ? {op:'delete',course_id:cid,student_id:sid} : {op:'upsert',course_id:cid,student_id:sid,kind:'include'};
  return isDefault ? {op:'upsert',course_id:cid,student_id:sid,kind:'exclude'} : (row?{op:'delete',course_id:cid,student_id:sid}:null);
}
async function cmExec(ops){
  ops=ops.filter(Boolean);
  if(!ops.length) return;
  const ups=ops.filter(o=>o.op==='upsert').map(o=>({course_id:o.course_id,student_id:o.student_id,kind:o.kind}));
  const dels=ops.filter(o=>o.op==='delete');
  const msg=document.getElementById('cmMsg');
  try{
    if(ups.length){
      const tok=(typeof __getSbToken==='function')?__getSbToken():null;
      const r=await fetch(`${SB_URL}/rest/v1/course_members?on_conflict=course_id,student_id`,{method:'POST',headers:{
        'apikey':SB_KEY,'Authorization':'Bearer '+(tok||SB_KEY),'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(ups)});
      if(!r.ok) throw new Error(await r.text());
    }
    const byCourse={};
    dels.forEach(o=>{ (byCourse[o.course_id]=byCourse[o.course_id]||[]).push(o.student_id); });
    for(const [cid,sids] of Object.entries(byCourse)){
      for(let i=0;i<sids.length;i+=100){
        await sb(`/rest/v1/course_members?course_id=eq.${encodeURIComponent(cid)}&student_id=in.(${sids.slice(i,i+100).map(x=>`"${x}"`).join(',')})`,'DELETE');
      }
    }
    // 本地缓存同步
    const key=(c,s)=>c+'|'+s;
    const delKeys=new Set(dels.map(o=>key(o.course_id,o.student_id)));
    const upMap=new Map(ups.map(u=>[key(u.course_id,u.student_id),u]));
    cachedCourseMembers=(cachedCourseMembers||[]).filter(r=>{ const k=key(String(r.course_id),String(r.student_id)); return !delKeys.has(k)&&!upMap.has(k); }).concat([...upMap.values()]);
    if(msg) msg.textContent='';
  }catch(e){ if(msg) msg.textContent='保存失败：'+e.message; throw e; }
}

async function cmToggle(sid){
  const s=(cachedStudents||[]).find(x=>String(x.id)===String(sid)); if(!s) return;
  const courses=cmCourseIds.map(cmCourse).filter(Boolean);
  const allIn=courses.every(c=>cmMemberSet(c).has(String(sid)));
  try{ await cmExec(courses.map(c=>cmPlan(c,s,!allIn))); }catch(e){}
  cmRender();
}

async function cmQuickAdd(kind){
  const courses=cmCourseIds.map(cmCourse).filter(Boolean);
  const ops=[];
  courses.forEach(c=>{
    const ms=courseMajorSet(c);
    cmActiveStudents().filter(s=>ms.has(s.major)&&(kind==='all'||isPureVipStudent(s))).forEach(s=>ops.push(cmPlan(c,s,true)));
  });
  if(!ops.filter(Boolean).length){ alert('没有需要加入的学生'); return; }
  try{ await cmExec(ops); }catch(e){}
  cmRender();
}

// ── 其他专业学生一键加入 ──
// 视角内的真实专业（分组展开成组内专业）
function cmViewMajors(){
  const out=[];
  majorFilterKeys().forEach(k=>{ expandGroupKey(k).forEach(m=>{ if(!out.includes(m)) out.push(m); }); });
  return out;
}
function cmToggleIn(varName, k){
  const arr=varName==='cmOtherMajors'?cmOtherMajors:cmByMajors;
  const i=arr.indexOf(k); if(i>=0) arr.splice(i,1); else arr.push(k);
  cmRender();
}
function cmOtherTargets(courses){
  if(!cmOtherMajors.length) return [];
  return cmActiveStudents().filter(s=>cmOtherMajors.includes(s.major)&&(cmOtherScope==='all'||(cmOtherScope==='vip')===isPureVipStudent(s))
    && courses.some(c=>cmPlan(c,s,true)));
}
function cmOtherHtml(courses){
  if(!cmOtherOpen) return '';
  const own=new Set(); courses.forEach(c=>courseMajorSet(c).forEach(m=>own.add(m)));
  const keys=cmViewMajors().filter(k=>!own.has(k));
  cmOtherMajors=cmOtherMajors.filter(k=>keys.includes(k));
  const n=cmOtherTargets(courses).length;
  const scopes=[['novip','不含纯VIP'],['vip','只要纯VIP'],['all','全部']];
  return `<div style="border:1px solid var(--border);border-radius:4px;padding:8px 10px;margin-bottom:10px;background:var(--bg)">
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:6px">
      <span style="font-size:11px;color:var(--text-3)">专业</span>
      ${keys.length?chipFold(keys.map(k=>({on:cmOtherMajors.includes(k),html:`<div class="filter-chip${cmOtherMajors.includes(k)?' active':''}" onclick="cmToggleIn('cmOtherMajors','${k}')" style="font-size:11px;padding:3px 10px">${cmEsc(MAJORS[k]||k)}</div>`}))):'<span style="font-size:11px;color:var(--text-3)">没有其他可选专业</span>'}
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
      <span style="font-size:11px;color:var(--text-3)">范围</span>
      ${scopes.map(([v,l])=>`<div class="filter-chip${cmOtherScope===v?' active':''}" onclick="cmOtherScope='${v}';cmRender()" style="font-size:11px;padding:3px 10px">${l}</div>`).join('')}
      <button class="btn btn-outline btn-sm" ${n?'':'disabled'} onclick="cmOtherAdd()">加入（${n} 人）</button>
    </div>
    <div style="font-size:10px;color:var(--text-3);margin-top:6px">这里加入的是当前名单：之后新入学的该专业学生不会自动加入，需要时再来加一次。</div>
  </div>`;
}
async function cmOtherAdd(){
  const courses=cmCourseIds.map(cmCourse).filter(Boolean);
  const stus=cmOtherTargets(courses);
  if(!stus.length){ alert('没有需要加入的学生'); return; }
  const ops=[];
  courses.forEach(c=>stus.forEach(s=>ops.push(cmPlan(c,s,true))));
  try{ await cmExec(ops); }catch(e){}
  cmRender();
}

// 把选中课程的当前成员全部取消，之后再逐个点选
async function cmDeselectAll(){
  const courses=cmCourseIds.map(cmCourse).filter(Boolean);
  const total=courses.reduce((n,c)=>n+cmMemberSet(c).size,0);
  if(!total){ alert('当前没有成员'); return; }
  const hasMajor=courses.some(c=>courseMemberMode(c)==='major');
  if(!confirm(`取消全部 ${total} 个成员的选择？之后可以再逐个点选。${hasMajor?'\n（「按专业」的课会把同专业学生逐个标为移除；新入学的同专业学生仍会自动成为成员，如不想要请改成「指定名单」）':''}`)) return;
  const ops=[];
  courses.forEach(c=>cmMemberSet(c).forEach(sid=>{
    const st=(cachedStudents||[]).find(x=>String(x.id)===sid)||{id:sid};
    ops.push(cmPlan(c,st,false));
  }));
  try{ await cmExec(ops); }catch(e){}
  cmRender();
}

async function cmClearList(){
  const courses=cmCourseIds.map(cmCourse).filter(Boolean);
  const hasList=courses.some(c=>courseMemberMode(c)==='list');
  const hasMajor=courses.some(c=>courseMemberMode(c)==='major');
  const hasClass=courses.some(c=>courseMemberMode(c)==='class');
  const txt=[hasList?'「指定名单」的课：名单清空，这门课将没有任何成员':'',hasMajor?'「按专业」的课：去掉所有单独添加 / 移除，恢复成同专业默认成员':'',hasClass?'「按班级」的课：去掉所有单独添加 / 移除，恢复成所属班级的学生':''].filter(Boolean).join('\n');
  if(!confirm('恢复默认成员？\n'+txt)) return;
  const ops=[];
  courses.forEach(c=>cmRowsOf(c.id).forEach(r=>ops.push({op:'delete',course_id:String(c.id),student_id:String(r.student_id)})));
  try{ await cmExec(ops); }catch(e){}
  cmRender();
}

async function cmSetMode(mode){
  if(mode!=='major'&&mode!=='list'&&mode!=='class'){ cmRender(); return; }
  const courses=cmCourseIds.map(cmCourse).filter(Boolean);
  const toChange=courses.filter(c=>courseMemberMode(c)!==mode);
  if(!toChange.length) return;
  let copy=false;
  if(mode==='list'){
    copy=confirm('切换为指定名单后，只有名单里的人能看到这门课，新生不会自动加入。\n是否先把当前成员全部加入名单？\n（确定＝加入；取消＝不加入，名单从现有的单独添加开始）');
  }
  const msg=document.getElementById('cmMsg');
  try{
    // 先把当前成员写成 include（在切换模式前计算，按专业模式下的成员）
    if(copy){
      const ops=[];
      toChange.forEach(c=>cmMemberSet(c).forEach(sid=>ops.push({op:'upsert',course_id:String(c.id),student_id:sid,kind:'include'})));
      await cmExec(ops);
    }
    // 切回按专业 / 按班级：本来就是默认成员的 include 行已经多余，删掉，避免「+N」标签虚高
    if(mode==='major'||mode==='class'){
      const act=cmActiveStudents();
      const ops=[];
      toChange.forEach(c=>cmRowsOf(c.id).filter(r=>r.kind==='include').forEach(r=>{
        const st=act.find(x=>String(x.id)===String(r.student_id));
        if(st&&courseDefaultMember(st,Object.assign({},c,{member_mode:mode}))) ops.push({op:'delete',course_id:String(c.id),student_id:String(r.student_id)});
      }));
      await cmExec(ops);
    }
    const ids=toChange.map(c=>String(c.id));
    const rows=await sb(`/rest/v1/courses?id=in.(${ids.map(x=>`"${x}"`).join(',')})`,'PATCH',{member_mode:mode});
    if(Array.isArray(rows)&&rows.length<ids.length) throw new Error('部分课程没有更新成功（数据库权限或 member_mode 列未建）');
    toChange.forEach(c=>{ c.member_mode=mode; });
  }catch(e){ if(msg) msg.textContent='保存失败：'+e.message; }
  cmRender();
}

// ── 课程出席属性（必出席 / 组内开放 / 不记出席）：在「出席・作业」页设置；这里只显示标签和批量设置 ──
function attModeTag(c){
  const m = courseAttMode(c);
  return m === 'required' ? '' : `<span style="font-size:9px;background:#f0e8d4;color:#7a5f1c;border-radius:2px;padding:1px 6px;margin-left:6px;font-weight:500">${ATT_MODES[m]}</span>`;
}
// 课程清理：批量改出席属性
async function cleanupApplyAttMode(){
  if(!cleanupSelected.size){alert('请先选中课程');return}
  const m = document.getElementById('cp_att_mode').value;
  if(!ATT_MODES[m]){alert('请选择出席属性');return}
  if(!confirm(`把选中的 ${cleanupSelected.size} 门课设为「${ATT_MODES[m]}」？`))return;
  try{
    for(const id of cleanupSelected){
      await sb(`/rest/v1/courses?id=eq.${id}`,'PATCH',{attendance_mode:m});
      const c=cachedCourses.find(x=>x.id===id); if(c) c.attendance_mode=m;
    }
    alert(`已把 ${cleanupSelected.size} 门课设为「${ATT_MODES[m]}」`);
    cleanupSelected.clear();
    renderCourseCleanupPage(document.getElementById('mainContent'));
  }catch(err){alert('设置失败：'+err.message)}
}

// ── 排教室推送过来的"待确认"（表 sched_course_requests；写入端见 sched/index.html 的 schedPushDialog）──
let cachedCourseReqs=[];
let courseReqOpen=false;
const crqPick={};   // 每条推送选中的快捷回复
const CRQ_ISSUE_TEXT={no_room:'没有教室',time_conflict:'时间冲突',capacity:'容量不够',other:'其他'};
const CRQ_ACTIONS=['已改时间（请重新排）','改为线上','本期不开','其他'];
async function loadCourseReqs(){
  try{ cachedCourseReqs=await sbAll('/rest/v1/sched_course_requests?status=eq.pending&select=*&order=created_at.desc'); }
  catch(e){ cachedCourseReqs=[]; }   // 表还没建时静默
  return cachedCourseReqs;
}
// 范围：和课程安排页一样按 scopeCourse(c)（领域 / 专业 / 班级）；管理模式下还要「课程」页对 TA 开着
function courseReqInScope(r){
  if(typeof mgrPageAllowed==='function' && !mgrPageAllowed('courses')) return false;
  const c=cachedCourses.find(x=>x.id===r.course_id) || {domain:r.domain, major:r.major};
  return scopeCourse(c);
}
function courseReqMine(){ return cachedCourseReqs.filter(courseReqInScope); }
async function refreshCourseReqBadge(){
  const btn=document.getElementById('nav-courses'); if(!btn) return;
  await loadCourseReqs();
  const n=courseReqMine().length;
  let b=document.getElementById('nav-courses-badge');
  if(!n){ if(b) b.remove(); return; }
  if(!b){ b=document.createElement('span'); b.id='nav-courses-badge'; b.className='badge-count'; b.title='排教室推送过来、等你确认的课'; btn.appendChild(b); }
  b.textContent=n;
}
async function refreshCourseReqBox(){
  const box=document.getElementById('courseReqBox'); if(!box) return;
  await loadCourseReqs();
  const list=courseReqMine();
  refreshCourseReqBadge();
  if(!list.length){ box.innerHTML=''; return; }
  const items=courseReqOpen?list.map(r=>{
    const c=cachedCourses.find(x=>x.id===r.course_id);
    const pick=crqPick[r.id]||'';
    return `<div style="border:1px solid var(--border);background:var(--bg,#fff);border-radius:6px;padding:10px 12px;margin-top:8px">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <b style="font-size:13px">${escTM((c&&(c.name))||'（课程已不存在）')}</b>
        ${(r.issues||[]).map(k=>`<span style="font-size:10px;border:1px solid var(--border);border-radius:10px;padding:1px 7px;color:var(--text-2)">${escTM(CRQ_ISSUE_TEXT[k]||k)}</span>`).join('')}
        <span style="font-size:10px;color:var(--text-3);margin-left:auto">${escTM((r.created_at||'').slice(0,16).replace('T',' '))}${r.created_by?' · '+escTM(r.created_by):''}</span>
      </div>
      <div style="white-space:pre-wrap;font-size:12px;color:var(--text-2);margin-top:6px">${escTM(r.message)}</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:8px">
        ${CRQ_ACTIONS.map(a=>`<div class="filter-chip${pick===a?' active':''}" onclick="crqSetPick(${r.id},this.dataset.a)" data-a="${escTM(a)}" style="font-size:11px;padding:3px 10px">${escTM(a)}</div>`).join('')}
      </div>
      <textarea id="crq_txt_${r.id}" rows="2" placeholder="补充说明（选填）" style="width:100%;margin-top:6px;font-size:12px;box-sizing:border-box"></textarea>
      <div style="display:flex;gap:6px;margin-top:6px">
        <button class="btn btn-primary btn-sm" onclick="crqReply(${r.id})">回复</button>
        ${c?`<button class="btn btn-outline btn-sm" onclick="openEditCourse(this.dataset.c)" data-c="${escTM(c.id)}">去编辑这门课</button>`:''}
      </div></div>`;
  }).join(''):'';
  box.innerHTML=`<div style="border:1px solid #f0dcb0;background:#fff7e6;border-radius:8px;padding:10px 14px;margin-bottom:14px">
    <div style="display:flex;align-items:center;gap:10px;cursor:pointer" onclick="crqToggle()">
      <span style="font-size:13px;color:#8a5a00"><b>排教室：有 ${list.length} 门课需要你确认</b></span>
      <span style="font-size:11px;color:var(--text-3);margin-left:auto">${courseReqOpen?'收起 ▴':'展开 ▾'}</span>
    </div>${items}</div>`;
  // 展开状态下重画不要把没发出去的文字冲掉
  list.forEach(r=>{ const t=document.getElementById('crq_txt_'+r.id); if(t&&crqTxt[r.id]!=null) t.value=crqTxt[r.id]; });
}
const crqTxt={};
function crqToggle(){ courseReqOpen=!courseReqOpen; refreshCourseReqBox(); }
function crqSetPick(id,a){
  document.querySelectorAll('[id^="crq_txt_"]').forEach(t=>{ crqTxt[t.id.replace('crq_txt_','')]=t.value; });
  crqPick[id]=(crqPick[id]===a)?'':a; refreshCourseReqBox();
}
async function crqReply(id){
  const act=crqPick[id]||'', txt=((document.getElementById('crq_txt_'+id)||{}).value||'').trim();
  if(!act && !txt){ alert('请选一个快捷回复，或写几句话'); return; }
  const who=((ACCESS_KEY&&ACCESS_KEY.label)||ADMIN_EMAIL||'管理员').replace(/^管理模式\s*·\s*/,'');
  try{
    await sb(`/rest/v1/sched_course_requests?id=eq.${id}`,'PATCH',{ status:'replied', reply:txt||null, reply_action:act||null, replied_by:who, replied_at:new Date().toISOString() });
    delete crqPick[id]; delete crqTxt[id];
    await refreshCourseReqBox();
    if(typeof showToast==='function') showToast('已回复，排课那边会看到'); else alert('已回复，排课那边会看到');
  }catch(e){ alert('回复失败：'+e.message); }
}


// ══════════ 每门课每一回的教室（只读，shared/course-room-view.js）══════════
let CRV_SIG = null, CRV_AT = 0;
async function loadCourseRooms() {
  if (typeof crvLoad !== 'function' || Date.now() - CRV_AT < 20000) return;
  CRV_AT = Date.now();
  try {
    await crvLoad();
    const sig = JSON.stringify(CRV.bks.map(b => [b.id, b.room_id, b.booking_date, b.manual_off_dates, b.weekday]));
    const changed = sig !== CRV_SIG; CRV_SIG = sig;
    if (changed) {
      const mc = document.getElementById('mainContent');
      if (mc && mc.querySelector('.section-title') && /课程安排/.test(mc.querySelector('.section-title').textContent)) renderCoursesPage(mc);
    }
  } catch (e) { console.warn('读取教室占用失败', e); }
}
// 课程安排页顶部「教室协调」：
//   · 没处理的 room_coord（等总务安排教室）——同一回只显示最新一条，那一回已改走 / 休讲的不显示
//   · room_unavailable（总务反馈「无法安排教室」+ 替代建议）——要调整人改日期 / 时间；
//       以「那一回现在有没有教室 / 教室是不是还被占」为准：改好了自动消失，不靠手动点已处理
//   · 最近 7 天总务已处理完的
async function loadRoomCoordBox() {
  const box = document.getElementById('roomCoordBox'); if (!box) return;
  try {
    const since = new Date(Date.now() - 8 * 86400000).toISOString();
    const rows = (await sb(`/rest/v1/sched_change_log?action=in.(room_coord,room_unavailable)&created_at=gte.${encodeURIComponent(since)}&select=*&order=created_at.desc&limit=200`, 'GET', null, { cache: 'no-store' })
      .then(a => a || [])).concat(await sb('/rest/v1/sched_change_log?action=in.(room_coord,room_unavailable)&acked_by=eq.&select=*&order=created_at.desc&limit=200', 'GET', null, { cache: 'no-store' }).catch(() => []) || []);
    const seen = new Set(), logs = rows.filter(l => l && !seen.has(l.id) && seen.add(l.id));
    const xOf = l => (Array.isArray(l.changes) ? l.changes : []).find(y => y && (y.field === 'room_coord' || y.field === 'room_unavailable')) || {};
    const fresh = l => !String(l.acked_by || '').trim();
    const sessOf = x => (typeof cachedSessions !== 'undefined' ? cachedSessions : []).find(s => s.id === x.session_id);
    // 同一回只留最新一条（旧的重复记录不再显示）
    const latest = new Map();
    logs.filter(l => fresh(l) && l.action === 'room_coord').forEach(l => { const x = xOf(l); const k = String(x.session_id || (l.course_name + '|' + x.num)); if (!latest.has(k)) latest.set(k, l); });
    // 那一回已经改走（日期不是记录里的那天）/ 休讲了 → 不再显示
    const stillThere = x => { const s = sessOf(x); return !s || (!s.is_cancelled && s.session_date === x.date); };
    const pend = [...latest.values()].filter(l => stillThere(xOf(l)));
    // 总务反馈：看那一回现在是不是还没教室 / 还被占着
    if (!CRV.loaded) { try { await crvLoad(); } catch (e) { /* 读不到就按记录显示 */ } }
    const unav = [];
    const seenU = new Set();
    for (const l of logs.filter(l => fresh(l) && l.action === 'room_unavailable')) {
      const x = xOf(l), k = String(x.session_id || (l.course_name + '|' + x.num));
      if (seenU.has(k)) continue; seenU.add(k);
      const s = sessOf(x);
      if (s) {
        if (s.is_cancelled || s.session_date !== x.date) continue;                // 已经改走 / 休讲
        const cid = s.course_id, course = (typeof cachedCourses !== 'undefined' ? cachedCourses : []).find(c => c.id === cid);
        const sp = srmSpan(s.time_range, course && course.time_range);
        if (sp.start && x.time && sp.start !== String(x.time).split('-')[0]) continue;   // 时间改过了：旧反馈作废
        try {
          if (CRV.loaded) {
            const r = crvRoomOn(cid, s);
            if (!r.none && !r.cancelled) { const bl = await srmBlockers('room_id', r.roomId, s.session_date, sp, cid); if (!bl.length) continue; }   // 已有教室且没人占：解决了
          }
        } catch (e) { /* 判断不了就照常显示 */ }
      }
      unav.push(l);
    }
    const wk = Date.now() - 7 * 86400000;
    // 已处理的：还要核对那一回现在的状态（日期改回去 / 休讲 / 教室不是记录里那间 → 不显示）；管理员点过「知道了」（acked_by 里带 admin-read）的也不显示
    const sessOfDone = (l, x) => {
      const arr = typeof cachedSessions !== 'undefined' ? cachedSessions : [];
      let s = x.session_id ? arr.find(y => y.id === x.session_id) : null;
      if (s) return s;
      const cs = typeof cachedCourses !== 'undefined' ? cachedCourses : [];
      const c = (x.course_uuid && cs.find(y => String(y.id) === String(x.course_uuid))) || cs.find(y => y.name && y.name === l.course_name);
      if (c && x.num != null) s = arr.find(y => y.course_id === c.id && Number(y.session_number) === Number(x.num));
      return s || null;
    };
    const doneStillOk = l => {
      const x = xOf(l), s = sessOfDone(l, x);
      if (!s) return true;                                                   // 找不到那一回：按记录显示
      if (s.is_cancelled || s.session_date !== x.date) return false;          // 已改走 / 休讲
      try {
        if (CRV.loaded) {
          const r = crvRoomOn(s.course_id, s);
          const now = r.none ? '' : (r.cancelled ? null : crvRoomLabel(r.roomId));
          if (now === null) return false;
          if (String(now).trim() !== String(x.done_room || '').trim()) return false;   // 教室和记录里的不一致（含撤销后没教室）
        }
      } catch (e) { /* 判断不了就按记录显示 */ }
      return true;
    };
    const done = logs.filter(l => l.action === 'room_coord' && String(l.acked_by || '').trim() && !String(l.acked_by).split(',').map(t => t.trim()).includes('admin-read') && xOf(l).done_room && new Date(xOf(l).done_at || l.created_at).getTime() >= wk && doneStillOk(l));
    if (!pend.length && !done.length && !unav.length) { box.innerHTML = ''; return; }
    const md2 = d => d ? crvMDW(d) : '';
    const tm = x => ccEsc(String(x.time || '').split('-')[0]);
    // ---- 同一门课多回合并显示 ----
    const grp = (list, keyFn) => { const m = new Map(); list.forEach(l => { const k = keyFn(l, xOf(l)); if (!m.has(k)) m.set(k, []); m.get(k).push(l); }); return [...m.values()]; };
    const byDate = (a, b) => String(xOf(a).date || '').localeCompare(String(xOf(b).date || ''));
    const wkTxt = d => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? '周' + '日一二三四五六'[new Date(+m[1], +m[2] - 1, +m[3]).getDay()] : ''; };
    const mdOnly = d => { const p = String(d || '').split('-'); return p.length === 3 ? (+p[1]) + '/' + (+p[2]) : String(d || ''); };
    const numsTxt = items => {
      const xs = items.map(xOf), ns = [...new Set(xs.map(x => Number(x.num)).filter(n => n > 0))].sort((a, b) => a - b);
      if (ns.length !== xs.length) return [...new Set(xs.map(x => x.label || ''))].filter(Boolean).join('、') || (items.length + ' 回');
      if (ns.length === 1) return '第 ' + ns[0] + ' 回';
      return ns[ns.length - 1] - ns[0] + 1 === ns.length ? `第 ${ns[0]}–${ns[ns.length - 1]} 回` : '第 ' + ns.join('、') + ' 回';
    };
    const dateRange = items => { const ds = items.map(l => xOf(l).date).filter(Boolean).sort(); if (!ds.length) return ''; return ds[0] === ds[ds.length - 1] ? mdOnly(ds[0]) : mdOnly(ds[0]) + '–' + mdOnly(ds[ds.length - 1]); };
    const weekTxt = items => { const w = [...new Set(items.map(l => wkTxt(xOf(l).date)).filter(Boolean))]; return w.length === 1 ? w[0] : ''; };
    const doneBy = x => x.auto ? (x.done_by || '自动核对') : '总务 ' + (x.done_by || '');
    const doneLine = l => { const x = xOf(l); const dt = new Date(x.done_at || l.created_at); return `✓ ${ccEsc(md2(x.date))} ${ccEsc(x.label || '')} → ${ccEsc(x.done_room)}（${ccEsc(doneBy(x))}，${dt.getMonth() + 1}/${dt.getDate()}）`; };
    const doneGroups = grp(done, (l, x) => [l.course_name || '', String(x.done_room || '').trim(), doneBy(x)].join('\u0001'));
    window.__rcDoneIds = done.map(l => l.id);
    const doneHtml = doneGroups.map(g => {
      g = g.slice().sort(byDate);
      const ids = g.map(l => l.id).join(',');
      const ack = `<a href="javascript:void(0)" onclick="roomCoordAck('${ids}')" style="font-size:11px;color:var(--text-3)">知道了</a>`;
      if (g.length === 1) return `<div style="font-size:12px;margin-top:4px;color:#2a7a3a">${doneLine(g[0])}　<span style="color:var(--text-3)">${ccEsc(g[0].course_name || '')}</span>　${ack}</div>`;
      const x0 = xOf(g[0]);
      const latest = g.map(l => new Date(xOf(l).done_at || l.created_at)).sort((a, b) => b - a)[0];
      const wk = weekTxt(g);
      return `<div style="font-size:12px;margin-top:4px;color:#2a7a3a">✓ <b>${ccEsc(g[0].course_name || '')}</b>　${ccEsc(numsTxt(g))}（共 ${g.length} 回）　${ccEsc(dateRange(g))}${wk ? '　' + wk : ''} → ${ccEsc(x0.done_room)}（${ccEsc(doneBy(x0))}，${latest.getMonth() + 1}/${latest.getDate()}）　<a href="javascript:void(0)" onclick="var d=this.parentNode.querySelector('.rc-det');d.style.display=d.style.display==='none'?'block':'none';this.textContent=d.style.display==='none'?'展开':'收起'" style="font-size:11px;color:var(--text-3)">展开</a>　${ack}<div class="rc-det" style="display:none;margin-left:14px">${g.map(l => `<div>${doneLine(l)}</div>`).join('')}</div></div>`;
    }).join('');
    const pendReason = x => x.reason === 'no_room' ? '还没排教室' : x.reason === 'released' ? ccEsc('原 ' + (x.room_name || '') + ' 教室已释放') : x.reason === 'changed' ? ccEsc((x.note || '日期 / 时间有调整') + '，' + (x.room_name || '') + ' 待总务确认') : ccEsc((x.room_name || '') + ' 被' + (x.blocker || '别的课') + '占着');
    const pendGroups = grp(pend, (l, x) => [l.course_name || '', pendReason(x), x.room_name || ''].join('\u0001'));
    const pendHtml = pendGroups.map(g => {
      g = g.slice().sort(byDate);
      const memos = [...new Set(g.map(l => xOf(l).memo).filter(Boolean))];
      const one = l => { const x = xOf(l); return `${ccEsc(x.label || '')} → ${ccEsc(md2(x.date))}${tm(x)}`; };
      return `<div style="font-size:12px;margin-top:4px;color:#a33">${ccEsc(g[0].course_name || '')}　${g.length === 1 ? one(g[0]) : ccEsc(numsTxt(g)) + '（共 ' + g.length + ' 回）→ ' + ccEsc(g.map(l => mdOnly(xOf(l).date)).join('、'))}　${pendReason(xOf(g[0]))}${memos.length ? ccEsc('　备注：' + memos.join('；')) : ''}　<span style="color:var(--text-3)">等总务处理</span></div>`;
    }).join('');
    const unavWhy = x => x.why || (x.room_name ? '教室 ' + x.room_name + ' 被占用' : '没有可排的教室');
    const unavGroups = grp(unav, (l, x) => [l.course_name || '', unavWhy(x), x.advice_text || ''].join('\u0001'));
    const unavHtml = unavGroups.map(g => {
      g = g.slice().sort(byDate);
      const x0 = xOf(g[0]);
      const what = g.length === 1 ? `${ccEsc(x0.label || '')} ${ccEsc(md2(x0.date))}${tm(x0)}` : `${ccEsc(numsTxt(g))}（共 ${g.length} 回：${ccEsc(g.map(l => mdOnly(xOf(l).date) + (String(xOf(l).time || '').split('-')[0] ? ' ' + String(xOf(l).time).split('-')[0] : '')).join('、'))}）`;
      return `<div style="font-size:12px;margin-top:6px;padding:6px 8px;background:#fff4f1;border:1px solid #f0c8c0;border-radius:4px;color:#a33;line-height:1.6">
        <b>「${ccEsc(g[0].course_name || '')}」${what} 无法安排教室</b>（${ccEsc(unavWhy(x0))}）。${x0.advice_text ? ccEsc(x0.advice_text) : ''}请在课程安排里调整日期或时间（改好后这条提示会自动消失）。<span style="color:var(--text-3)">　${ccEsc(g[0].actor_label || '总务')} 反馈</span></div>`;
    }).join('');
    box.innerHTML = `<div style="border:1px solid var(--border);border-radius:6px;padding:8px 12px;margin-bottom:12px;background:var(--surface)">
      <div style="font-size:12px;font-weight:600;display:flex;justify-content:space-between;gap:8px"><span>教室协调${unav.length ? `　<span style="color:#c0392b">需要你调整 ${unav.length}</span>` : ''}${pend.length ? `　<span style="color:#c0392b">等总务处理 ${pend.length}</span>` : ''}</span>${done.length ? `<a href="javascript:void(0)" onclick="roomCoordAck(window.__rcDoneIds)" style="font-size:11px;font-weight:400;color:var(--text-3)">全部知道了</a>` : ''}</div>
      ${unavHtml}
      ${pendHtml}
      ${doneHtml}
    </div>`;
  } catch (e) { box.innerHTML = ''; }
}
// 「已处理」那行点「知道了」：在 acked_by 里追加 admin-read（不新建字段；不影响总务端的已处理判断）
async function roomCoordAck(ids) {
  try {
    const list = (Array.isArray(ids) ? ids : String(ids || '').split(',')).map(x => String(x).trim()).filter(Boolean);
    await Promise.all(list.map(async id => {
      const r = await sb(`/rest/v1/sched_change_log?id=eq.${encodeURIComponent(id)}&select=acked_by`, 'GET', null, { cache: 'no-store' });
      const acked = String((r && r[0] && r[0].acked_by) || '').split(',').map(x => x.trim()).filter(Boolean);
      if (!acked.includes('admin-read')) acked.push('admin-read');
      await sb(`/rest/v1/sched_change_log?id=eq.${encodeURIComponent(id)}`, 'PATCH', { acked_by: acked.join(',') });
    }));
    loadRoomCoordBox();
  } catch (e) { alert('操作失败：' + e.message); }
}
function crvHeadTag(course, sessions) {
  if (typeof crvFixed !== 'function' || !CRV.loaded) return '';
  const ids = [...new Set([course.id].concat(sessions.map(s => s.course_id)))];
  const txt = [...new Set(ids.map(id => crvFixed(id, course)).filter(Boolean))].join(' / ');
  return txt ? `<span style="font-size:10px;opacity:.85">🏫 ${ccEsc(txt)}</span>` : `<span style="font-size:10px;opacity:.55">未排教室</span>`;
}
function crvChangeLine(course, sessions) {
  if (typeof crvChangesFor !== 'function' || !CRV.loaded) return '';
  const list = [...new Set([course.id].concat(sessions.map(s => s.course_id)))].flatMap(id => crvChangesFor(id, sessions.filter(s => s.course_id === id), course));
  if (!list.length) return '';
  list.sort((a, b) => a.session.session_date.localeCompare(b.session.session_date));
  return `<div style="padding:3px 14px;font-size:10px;background:#fff7ec;color:#a05a00;border-bottom:1px solid var(--border-light)">教室变动：${list.map(x => `${ccEsc(crvMDW(x.session.session_date))}${x.kind === 'moved' ? '→ ' + ccEsc(x.label) : '<span style="color:#c0392b">⚠ 未排教室</span>'}`).join('；')}</div>`;
}
function crvSessLine(course, s) {
  if (typeof solIsOnline === 'function' && solIsOnline(s)) return `<div style="font-size:9px;color:#2a6fb0;margin-top:1px">${solNeedLink(s) ? `<span style="color:#c0392b">待补链接</span> <button onclick="csFillLink('${s.id}')" style="font-size:9px;background:none;border:none;cursor:pointer;color:#c0392b;padding:0;text-decoration:underline">补链接</button>` : '改成线上' + (s.meeting_url ? '（自备链接）' : '') + (s.meeting_url ? '' : ` <button onclick="csFillLink('${s.id}')" style="font-size:9px;background:none;border:none;cursor:pointer;color:#2a6fb0;padding:0;text-decoration:underline">补链接</button>`)}</div>`;
  if (typeof crvSessionState !== 'function' || !CRV.loaded) return '';
  const st = crvSessionState(s.course_id || course.id, s, course);
  if (st.kind === 'moved') return `<div style="font-size:9px;color:#d9822b;margin-top:1px">→ ${ccEsc(st.label)}</div>`;
  if (st.kind === 'none') return `<div style="font-size:9px;color:#c0392b;margin-top:1px">⚠ 未排教室</div>`;
  return '';
}

// ══════════ 排课里改过课程的提示（sched_change_log action='edit'）══════════
// 排课和管理端改的是同一份课程；排课改完会写一条记录，这里在课程卡片上显示小标签，管理员点「知道了」后消失
let SCHED_EDITS = null;   // { 课程id: [log, ...] }（只放管理员还没点「知道了」的）
async function loadSchedEdits() {
  try {
    const rows = (await sb('/rest/v1/sched_change_log?action=eq.edit&select=*&order=created_at.desc&limit=300', 'GET', null, { cache: 'no-store' })) || [];
    const map = {};
    rows.forEach(l => {
      if (String(l.acked_by || '').split(',').map(x => x.trim()).includes('admin')) return;
      const ids = new Set((Array.isArray(l.changes) ? l.changes : []).map(x => x && x.course_uuid).filter(Boolean));
      ids.forEach(id => { (map[id] = map[id] || []).push(l); });
    });
    const changed = JSON.stringify(Object.keys(map).map(k => [k, map[k].map(l => l.id)])) !== JSON.stringify(Object.keys(SCHED_EDITS || {}).map(k => [k, SCHED_EDITS[k].map(l => l.id)]));
    const first = SCHED_EDITS === null;
    SCHED_EDITS = map;
    if ((changed || first) && Object.keys(map).length) {
      const mc = document.getElementById('mainContent');
      if (mc && mc.querySelector('.section-title') && /课程安排/.test(mc.querySelector('.section-title').textContent)) renderCoursesPage(mc);
    }
  } catch (e) { if (SCHED_EDITS === null) SCHED_EDITS = {}; }
}
function schedEditTag(course) {
  const es = (SCHED_EDITS || {})[course.id];
  if (!es || !es.length) return '';
  const l = es[0], d = (l.created_at || '').slice(5, 10).replace('-', '/').replace(/^0/, '').replace('/0', '/');
  const labs = [...new Set(es.flatMap(x => (x.changes || []).filter(c => c && c.course_uuid === course.id).map(c => c.label)))].slice(0, 3).join('、');
  return `<span onclick="schedEditOpen('${course.id}')" title="排课里改过这门课，点开看改了什么" style="font-size:10px;background:#fff4d6;color:#7a5b00;border:1px solid #ecd48a;border-radius:2px;padding:1px 6px;cursor:pointer">排课 ${ccEsc(d)} 改过：${ccEsc(labs)}${es.length > 1 ? ` 等 ${es.length} 次` : ''}</span>`;
}
function schedEditOpen(courseId) {
  const es = (SCHED_EDITS || {})[courseId] || [];
  if (!es.length) return;
  const ov = ccOverlay('schedEditOv');
  const body = es.map(l => `<div style="border-bottom:1px solid var(--border-light,#eee);padding:6px 0"><div style="color:var(--text-3)">${ccEsc((l.created_at || '').slice(0, 16).replace('T', ' '))}　${ccEsc(l.actor_label || '排课')}</div>`
    + (l.changes || []).filter(c => c && c.course_uuid === courseId).map(c => `<div>· <b>${ccEsc(c.label || '')}</b>：${ccEsc(String(c.from == null ? '' : c.from))} → ${ccEsc(String(c.to == null ? '' : c.to))}</div>`).join('') + '</div>').join('');
  ov.innerHTML = `<div style="${CC_BOX}"><div style="padding:14px 18px;border-bottom:1px solid var(--border,#e2ded6);font-size:15px;font-weight:600">排课里改过这门课</div><div style="padding:12px 18px;overflow:auto;flex:1">${body}</div><div style="padding:10px 18px;border-top:1px solid var(--border,#e2ded6);display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn btn-outline btn-sm" id="seClose" style="padding:6px 16px;cursor:pointer">先放着</button><button type="button" class="btn btn-primary btn-sm" id="seAck" style="padding:6px 16px;cursor:pointer">知道了</button></div></div>`;
  ov.querySelector('#seClose').onclick = () => ov.remove();
  ov.querySelector('#seAck').onclick = async () => {
    try {
      for (const l of es) {
        const acked = String(l.acked_by || '').split(',').map(x => x.trim()).filter(Boolean);
        if (!acked.includes('admin')) acked.push('admin');
        await sb(`/rest/v1/sched_change_log?id=eq.${l.id}`, 'PATCH', { acked_by: acked.join(',') });
      }
      delete SCHED_EDITS[courseId];
      ov.remove();
      renderCoursesPage(document.getElementById('mainContent'));
    } catch (e) { alert('操作失败：' + e.message); }
  };
}

// ══════════ 定位到某一门课（?page=courses&course=ID，或提醒里的「去调整」）══════════
// 课程安排页的每张课卡带 data-cids（同一组合并的课 id 都在里面）；筛选放开由 renderCoursesPage 开头处理
let acFocusCid = '';
let acFocusView = null;        // 临时视图 {cid, over:{major,period,archive,type,campus}}：只含被放开的那几项
let acFocusSaved = null;       // 用户自己的筛选（进临时视图前存下，还原时放回去）
let acFocusNote = null;        // 页面顶部提示条 {text, btn:{label,cid,domain}}
let acFocusNoteTimer = 0;
let acFocusAfterSwitch = '';   // 点「切换到某视角」后，initApp 里接着定位的课 id
function acFocusCourse(cid) {
  acFocusCid = String(cid || '');
  if (!acFocusCid) return;
  if (typeof curPage !== 'undefined' && curPage === 'courses') renderCoursesPage(document.getElementById('mainContent'));
  else switchPage('courses');
}
// 还原用户自己的筛选，结束临时视图
function acFocusRestore() {
  if (acFocusSaved) {
    coursesMajorFilter = acFocusSaved.major; coursesPeriodFilter = acFocusSaved.period; coursesArchiveFilter = acFocusSaved.archive;
    coursesTypeFilter = acFocusSaved.type; coursesCampusFilter = acFocusSaved.campus;
  }
  acFocusSaved = null; acFocusView = null;
}
// renderCoursesPage 开头调用：算出这门课被哪几项筛选挡住，只放开那几项（放开成刚好能看到它）；之后每次重绘都按同一份临时视图
function acFocusApplyView() {
  if (acFocusCid && (!acFocusView || acFocusView.cid !== acFocusCid)) {
    const c = cachedCourses.find(y => String(y.id) === acFocusCid);
    if (!c || (typeof scopeCourse === 'function' && !scopeCourse(c))) return;   // 找不到 / 范围外：不动任何筛选，acFocusRun 里提示
    acFocusRestore();   // 先还原上一次的临时视图（如果有），再以用户自己的筛选为基准
    acFocusSaved = { major: coursesMajorFilter, period: coursesPeriodFilter, archive: coursesArchiveFilter, type: coursesTypeFilter, campus: coursesCampusFilter };
    const over = {};
    const ended = courseIsEnded(c);
    if (coursesArchiveFilter === 'active' && ended) over.archive = 'all';
    else if (coursesArchiveFilter === 'ended' && !ended) over.archive = 'all';
    if (!CURRENT_MAJOR) {
      const mOk = coursesMajorFilter !== 'none' && (coursesMajorFilter === 'all' || (Array.isArray(c.major) && c.major.some(m => expandMajorFilter(coursesMajorFilter).includes(m))));
      if (!mOk) { const k = Array.isArray(c.major) && c.major[0]; over.major = (k && majorFilterKeys({ includeAll: true }).includes(k)) ? k : 'all'; }
    }
    const pOk = coursesPeriodFilter === 'all' || (coursesPeriodFilter === 'current' ? courseInCurrentPeriod(c) : (periodKeyOf(c) === coursesPeriodFilter || effectivePeriod(c) === coursesPeriodFilter));
    if (!pOk) over.period = c.first_session_date ? periodKeyOf(c) : 'all';
    if (!courseTypeMatch(c, coursesTypeFilter)) over.type = 'all';
    if (coursesCampusFilter !== 'all' && (campusNormalize(c.campus) || c.campus || '') !== coursesCampusFilter) over.campus = 'all';
    acFocusView = { cid: acFocusCid, over };
  }
  if (!acFocusView) return;
  const o = acFocusView.over;
  if (o.major !== undefined) coursesMajorFilter = o.major;
  if (o.period !== undefined) coursesPeriodFilter = o.period;
  if (o.archive !== undefined) coursesArchiveFilter = o.archive;
  if (o.type !== undefined) coursesTypeFilter = o.type;
  if (o.campus !== undefined) coursesCampusFilter = o.campus;
}
// 提示条（页面内，不用 alert）
function acFocusNoteHtml() {
  const n = acFocusNote; if (!n) return '';
  const esc = t => String(t).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  return `<div style="border:1px solid #e8dcb8;border-radius:6px;padding:8px 12px;margin-bottom:12px;background:#fbf6e6;display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:12px">
    <span style="flex:1;min-width:160px">${esc(n.text)}</span>
    ${n.btn ? `<button class="btn btn-outline btn-sm" onclick="acFocusSwitchView()">${esc(n.btn.label)}</button>` : ''}
    <a href="javascript:void(0)" onclick="acFocusNoteClose()" style="color:var(--text-3)">关闭</a></div>`;
}
function acFocusNoteClose() {
  acFocusNote = null; clearTimeout(acFocusNoteTimer);
  const b = document.getElementById('courseFocusBox'); if (b) b.innerHTML = '';
}
function acFocusNoteShow(text, btn) {
  acFocusNote = { text, btn: btn || null };
  const b = document.getElementById('courseFocusBox'); if (b) b.innerHTML = acFocusNoteHtml();
  clearTimeout(acFocusNoteTimer);
  if (!btn) acFocusNoteTimer = setTimeout(acFocusNoteClose, 10000);
}
// 管理员点「切换到【X】视角」：用现有的 enterScope 切过去，initApp 里接着定位
function acFocusSwitchView() {
  const n = acFocusNote; if (!n || !n.btn) return;
  const cid = n.btn.cid, dom = n.btn.domain;
  acFocusNote = null;
  enterScopeFresh({ domains: [dom] }, cid);   // 整页重载后由 enterHubChecked 取出定位的课 id
}
// 定位完成 / 找不到：把网址里的 page、course 去掉（保留 k 等其他参数），并确认登录前记下的 txe_deeplink 已删
function acFocusCleanUrl() {
  try {
    const q = new URLSearchParams(location.search); q.delete('page'); q.delete('course');
    const qs = q.toString();
    history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  } catch (e) {}
  try { localStorage.removeItem('txe_deeplink'); } catch (e) {}
}
async function acFocusRun() {
  const cid = acFocusCid; acFocusCid = '';
  acFocusCleanUrl();
  if (!cid) return;
  if (acFocusView && acFocusView.cid === cid) {
    const card = [...document.querySelectorAll('[data-cids]')].find(e => e.dataset.cids.includes(',' + cid + ','));
    if (!card) { acFocusNoteShow('没能定位到这门课，请在列表里查找'); return; }
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const old = card.style.boxShadow; card.style.boxShadow = '0 0 0 3px #b8953a';
    setTimeout(() => { card.style.boxShadow = old; }, 4000);
    return;
  }
  // 缓存里没有 = 已删除，或不在当前视角范围内（缓存已按范围过滤）：到数据库确认是哪一种
  if (cachedCourses.find(y => String(y.id) === cid)) { acFocusNoteShow('没能定位到这门课，请在列表里查找'); return; }
  let row = null;
  try { row = ((await sb('/rest/v1/courses?id=eq.' + encodeURIComponent(cid) + '&select=id,domain,major', 'GET', null, { cache: 'no-store' })) || [])[0] || null; } catch (e) { row = null; }
  const isAdmin = !ACCESS_KEY || !!ACCESS_KEY.is_admin;
  if (!row) { acFocusNoteShow(isAdmin ? '这门课已不存在' : '这门课不在你的范围内'); return; }
  if (!isAdmin) { acFocusNoteShow('这门课不在你的范围内'); return; }
  const ms = Array.isArray(row.major) ? row.major : (row.major ? [row.major] : []);
  const dom = row.domain || (ms.length ? keyDomain(ms[0]) : '');
  if (!dom) { acFocusNoteShow('这门课不在当前视角的范围内'); return; }
  const cur = scopeAll() ? '总览' : scopeSummary(VIEW_SCOPE);
  acFocusNoteShow(`这门课属于【${dom}】，当前是【${cur}】视角`, { label: `切换到【${dom}】视角`, cid, domain: dom });
}

// ══════════ 排课「回数审查」通知（sched_change_log action='course_review'）══════════
// 排课「回数审查」里任何人点「记录调整」写进来的（含管理员）。显示在教室协调框上面：
//   · 没点「知道了」（acked_by 里没有 admin-read）的才显示
//   · 自动消失：这门课已经开课（有早于今天的单回）/ 已删除 / 重新核对后对得上了（courseReviewDetail，和排课同一套算法）
async function loadCourseReviewBox() {
  const box = document.getElementById('courseReviewBox'); if (!box) return;
  try {
    const rows = (await sb('/rest/v1/sched_change_log?action=eq.course_review&or=(acked_by.is.null,acked_by.eq.)&select=*&order=created_at.desc&limit=200', 'GET', null, { cache: 'no-store' })) || [];
    const xOf = l => (Array.isArray(l.changes) ? l.changes : []).find(y => y && y.field === 'course_review') || {};
    const today = localDateStr(), seen = new Set(), items = [];
    for (const l of rows) {
      const x = xOf(l), cid = String(x.course_uuid || ''); if (!cid || seen.has(cid)) continue; seen.add(cid);
      const c = cachedCourses.find(y => String(y.id) === cid); if (!c || (typeof scopeCourse === 'function' && !scopeCourse(c))) continue;   // 已删除 / 不在范围内
      const ses = cachedSessions.filter(y => y.course_id === c.id);
      if (ses.some(y => y.session_date < today)) continue;                                  // 已开课：以单回为准，不再审
      const det = courseReviewDetail(c, ses);
      if (det.err || !det.need) continue;                                                   // 重新核对后对得上了
      items.push({ l, x, c, det });
    }
    if (!items.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div style="border:1px solid #f0c8c0;border-radius:6px;padding:8px 12px;margin-bottom:12px;background:#fff4f1">
      <div style="font-size:12px;font-weight:600;color:#a33">回数 / 结课日提醒　<span style="font-weight:400;color:var(--text-3)">${items.length} 条（核对对得上后会自动消失）</span></div>
      ${items.map(({ l, x, c, det }) => `<div style="font-size:12px;margin-top:6px;line-height:1.6;display:flex;gap:10px;align-items:flex-start;justify-content:space-between">
        <div><b>${ccEsc(l.actor_label || '某账号')}</b> 提醒：「${ccEsc(c.name)}」回数 / 结课日对不上：${ccEsc(det.sources.join('；'))}（应有结课日 ${ccEsc(det.expectedEnd)}，现在 ${ccEsc(det.endNow || '空')}）</div>
        <div style="white-space:nowrap"><a href="javascript:void(0)" onclick="acFocusCourse('${c.id}')" style="color:var(--accent,#b8953a)">去调整</a>　<a href="javascript:void(0)" onclick="courseReviewAck('${l.id}')" style="color:var(--text-3)">知道了</a></div></div>`).join('')}
    </div>`;
  } catch (e) { box.innerHTML = ''; }
}
async function courseReviewAck(id) {
  try {
    const r = await sb(`/rest/v1/sched_change_log?id=eq.${encodeURIComponent(id)}&select=acked_by`, 'GET', null, { cache: 'no-store' });
    const acked = String((r && r[0] && r[0].acked_by) || '').split(',').map(x => x.trim()).filter(Boolean);
    if (!acked.includes('admin-read')) acked.push('admin-read');
    await sb(`/rest/v1/sched_change_log?id=eq.${encodeURIComponent(id)}`, 'PATCH', { acked_by: acked.join(',') });
    loadCourseReviewBox();
  } catch (e) { alert('操作失败：' + e.message); }
}
