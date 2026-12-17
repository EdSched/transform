// ══════════════════════════════════
// shared/study-roadmap.js — 备考规划（月度甘特表 + 节点对标表）
// 学生端学习页（student/study.js）与管理端/老师端考学进度卡片的「学生端进度表」弹窗共用同一套逻辑。
// 用法：renderStudyRoadmap(student, data, { readOnly })
//   data = { timeline, schoolPlans, planDraft, bookings, matItems, matRows, interviewText }
//   readOnly：不渲染「考试路线」下拉（切换会写库，只留在学生端），banner 去掉「请切换路线」
// 依赖：shared/constants.js（getLatestProgress、PROGRESS_DONE）、shared/progress-card.js（pgcExamPlan）、shared/materials.js（matIsDoc）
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

function studyPrepModelKey(s, data) {
  if (STUDY_PREP_MODELS[s && s.prep_model]) return s.prep_model;
  // 未手动选择时：按面谈预约里填写的出愿时期推导（夏季/冬季/次年）
  const bs = (data && data.bookings) || [];
  for (const b of bs) {
    if (b.exam_period === '次年出愿') return 'next_summer';
    if (b.exam_period === '冬季出愿') return 'winter';
    if (b.exam_period === '夏季出愿') return 'summer';
  }
  return 'summer';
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

function buildStudyRoadmap(s, data, opts) {
  data = data || {}; opts = opts || {};
  const latest = getLatestProgress(data.timeline);
  const plans = data.schoolPlans || [];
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
  const modelKey = ep ? ep.season : studyPrepModelKey(s, data);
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
  try { refsCount = data.planDraft && data.planDraft.prior_research_list ? JSON.parse(data.planDraft.prior_research_list).length : 0; } catch(e) {}
  // 逐校推进与计划书填写实况（与考学进度卡片同一套推导，保证两处一致）
  const dObj = data.planDraft || {};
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
      const mi = (data.matItems || []).filter(it => !matIsDoc(it)), mr = data.matRows || [];
      const stOf = it => ((mr.find(x => x.item_id === it.id) || {}).status) || 'todo';
      const rd = mi.filter(it => stOf(it) === 'ready').length, ap = mi.filter(it => stOf(it) === 'applying').length;
      return { done: mi.length > 0 && rd === mi.length, active: rd + ap > 0,
               cur: mi.length ? `已准备 ${rd}/${mi.length} 项` + (ap ? ` · 申请中 ${ap} 项` : '') : '材料清单未录入' };
    })(),
    kakomon:  { done: isDone('exam', exam), active: !!exam || kakomonN > 0 || interviewN > 0,
                cur: [(kakomonN ? `过去问已开始 ${kakomonN} 校` : ''), (interviewN ? `面试稿完成 ${interviewN} 校` : ''), (data.interviewText || ''), exam || ''].filter(Boolean).join(' · ') || '未开始' },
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
  (data.bookings || []).filter(b => b.status !== 'cancelled' && b.slot_date).forEach(b => {
    const m2 = /^(\d{4})-(\d{2})/.exec(b.slot_date); if (!m2) return;
    const i = (+m2[1]) * 12 + (+m2[2]) - 1; if (i >= dispS && i <= dispE) meetDots[i] = (meetDots[i] || 0) + 1;
  });

  // 错过本轮时推荐更近的考试时间点
  let banner = '';
  if (altExamIdx < examIdx) {
    banner = `💡 距离所选路线的下一次考试（${ymStr(examIdx)}）还有 ${examIdx - nowIdx} 个月；更近的考试机会是${STUDY_PREP_MODELS[otherKey].label}——${ymStr(altExamIdx - 1)}出愿・${ymStr(altExamIdx)}考试。${opts.readOnly ? '' : '如需转换请在右上角切换路线。'}`;
  }

  return { ws, we, total, contractKnown, signupIdx, examLabel, dispS, dispE, nowIdx, examIdx, rows, meetDots, ymStr, modelKey, banner };
}

function renderStudyRoadmap(s, data, opts) {
  opts = opts || {};
  const R = buildStudyRoadmap(s, data, opts);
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
      ${opts.readOnly
        ? `<span style="font-size:10px;color:var(--text-secondary)">考试路线：${STUDY_PREP_MODELS[R.modelKey].label}</span>`
        : `<label style="font-size:10px;color:var(--text-secondary)">考试路线：<select onchange="studySetPrepModel(this.value)" style="font-size:10px;padding:2px 6px;border:1px solid var(--border);border-radius:2px;background:var(--surface);width:auto">
        ${Object.entries(STUDY_PREP_MODELS).map(([k,m]) => `<option value="${k}" ${R.modelKey===k?'selected':''}>${m.label}</option>`).join('')}
      </select></label>`}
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
