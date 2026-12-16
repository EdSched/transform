// 面谈时间槽：单个编辑 + 批量修改（老师端 teacher.js、管理端 booking.js 共用）
// 全部用 PATCH 原地修改（slot id 不变，预约靠它关联）；返回 0 行视为失败。
// 各页面通过 sleCtx() 提供环境，见 teacher/teacher.js 的 tsSleCtx() 和 admin/booking.js 的 bkSleCtx()。
//   ctx = { slots(), apply(id,row), rerender(), majorOptions(cur), allowedTypes[]|null, vipContent[]|null,
//           vipPanel:bool, fallbackBookings():[], canEdit(slot):bool }

const SLE_TYPES = ['daily', 'plan', 'mock', 'vip'];
const SLE_SHIFTS = [['早', '09:30', '18:30'], ['中', '11:00', '20:00'], ['晚', '13:00', '22:00'], ['半', '09:30', '14:00'], ['出差', '09:30', '18:30']];
const SLE_LOCS = [['online', '线上'], ['offline_takadanobaba', '线下 · 高田马场'], ['offline_ichigaya', '线下 · 市谷'], ['both_takadanobaba', '线上 · 线下均可（高田马场）'], ['both_ichigaya', '线上 · 线下均可（市谷）']];
const sleSel = new Set();      // 勾选的 slot id
let sleVisible = [];           // 当前列表可见的 slot id
let sleCtxFn = null;           // 页面登记的环境函数
let sleDraft = null;           // 弹窗里的临时状态

function sleTypesOf(s) { return (Array.isArray(s.type) ? s.type : [s.type]).filter(Boolean); }
function sleSortTypes(a) { return [...new Set(a)].sort((x, y) => SLE_TYPES.indexOf(x) - SLE_TYPES.indexOf(y)); }
function sleEsc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
function sleSplitRange(tr) { const p = String(tr || '').split(/[–—-]/); return [(p[0] || '').trim(), (p[1] || '').trim()]; }
function sleLabel(t) { return t === 'daily' ? '日常' : t === 'plan' ? '计划书' : t === 'mock' ? '模拟面试' : t === 'vip' ? 'VIP' : t; }
function sleKey(s) { return `${s.date}|${s.time_range}|${sleSortTypes(sleTypesOf(s)).join(',')}|${s.major}|${s.purpose || 'interview'}`; }
function sleSlotText(s) { return `${(s.date || '').slice(5)} ${s.time_range}${s.purpose === 'attendance' ? '（出勤）' : '（' + (sleTypesOf(s).map(sleLabel).join('・') || '—') + '）'}`; }

function sleRegister(fn) { sleCtxFn = fn; }

// ── 列表上的小部件 ──
// 页面渲染列表前调用，登记当前列表里有哪些槽
function sleSetVisible(ids) { sleVisible = ids.slice(); [...sleSel].forEach(id => { if (!sleVisible.includes(id)) sleSel.delete(id); }); }
function sleRowCheck(id) {
  return `<input type="checkbox" ${sleSel.has(id) ? 'checked' : ''} onclick="sleToggle('${id}',this.checked)" title="勾选后可批量修改" style="accent-color:var(--accent,#b8953a);width:15px;height:15px;flex-shrink:0;cursor:pointer">`;
}
function sleEditBtn(id) {
  return `<button onclick="sleOpenEdit('${id}')" style="font-size:10px;background:var(--bg,#f7f5f0);color:var(--text-2,#555);border:1px solid var(--border,#e2ded6);border-radius:2px;padding:1px 7px;cursor:pointer;font-family:inherit">编辑</button>`;
}
function sleBar() {
  const n = sleSel.size, all = sleVisible.length && sleVisible.every(id => sleSel.has(id));
  return `<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;font-size:11px;flex-wrap:wrap">
    <label style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" ${all ? 'checked' : ''} onclick="sleToggleAll(this.checked)" style="accent-color:var(--accent,#b8953a);width:15px;height:15px">全选当前列表</label>
    <button onclick="sleOpenBatch()" ${n ? '' : 'disabled'} style="font-size:11px;padding:3px 10px;border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;background:${n ? 'var(--btn-bg,#efe9e1)' : 'var(--bg,#f7f5f0)'};color:${n ? 'var(--btn-fg,#3a2e24)' : 'var(--text-3,#999)'};cursor:${n ? 'pointer' : 'not-allowed'};font-family:inherit">批量修改（${n}）</button>
  </div>`;
}
function sleToggle(id, on) { if (on) sleSel.add(id); else sleSel.delete(id); sleCtxFn && sleCtxFn().rerender(); }
function sleToggleAll(on) { sleVisible.forEach(id => { if (on) sleSel.add(id); else sleSel.delete(id); }); sleCtxFn && sleCtxFn().rerender(); }

// ── 数据：预约 ──
async function sleLoadBookings(ids, ctx) {
  const map = {};   // slot_id → [{type}]
  const add = b => { if (b && b.slot_id && b.status !== 'cancelled') (map[b.slot_id] = map[b.slot_id] || []).push(b); };
  let ok = true;
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    try {
      const rows = await sb(`/rest/v1/bookings?select=id,slot_id,type,status&status=neq.cancelled&slot_id=in.(${chunk.map(x => `"${x}"`).join(',')})`, 'GET', null, { cache: 'no-store' });
      (rows || []).forEach(add);
    } catch (e) { ok = false; }
  }
  if (!ok) {   // 读不到就退回页面缓存，宁可保守
    Object.keys(map).forEach(k => delete map[k]);
    (ctx.fallbackBookings() || []).filter(b => ids.includes(b.slot_id)).forEach(add);
  }
  return map;
}

// ── 弹窗外壳 ──
function sleModal(title, body, okText) {
  const old = document.getElementById('sleOverlay'); if (old) old.remove();   // 不能调 sleClose()：它会把刚设好的 sleDraft 清掉
  const el = document.createElement('div');
  el.id = 'sleOverlay';
  el.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:3000;display:flex;align-items:center;justify-content:center;padding:16px';
  el.innerHTML = `<div style="background:#fff;border:1px solid var(--border,#e2ded6);border-radius:4px;padding:18px;width:520px;max-width:100%;max-height:90vh;overflow-y:auto;font-size:12px;color:var(--text,#1a1814)">
    <div style="font-family:'Noto Serif SC',serif;font-size:15px;font-weight:600;margin-bottom:10px">${title}</div>
    <div id="sleBody">${body}</div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
      <button onclick="sleClose()" style="padding:6px 14px;border:1px solid var(--border,#e2ded6);border-radius:3px;background:var(--bg,#f7f5f0);cursor:pointer;font-family:inherit">取消</button>
      <button id="sleOk" onclick="sleSubmit()" style="padding:6px 14px;border:1px solid var(--btn-bd,#d5c9bb);border-radius:3px;background:var(--btn-bg,#efe9e1);color:var(--btn-fg,#3a2e24);cursor:pointer;font-family:inherit">${okText}</button>
    </div>
  </div>`;
  document.body.appendChild(el);
}
function sleClose() { const o = document.getElementById('sleOverlay'); if (o) o.remove(); sleDraft = null; }
function sleChip(label, active, onclick, extra) {
  return `<span onclick="${onclick}" style="display:inline-block;padding:4px 11px;border:1px solid ${active ? 'var(--pick-bd,#f2a93b)' : 'var(--border,#e2ded6)'};border-radius:3px;cursor:pointer;background:${active ? 'var(--pick-bg,#f8eac2)' : 'var(--bg,#f7f5f0)'};color:${active ? 'var(--pick-fg,#3a342e)' : 'var(--text-2,#555)'};${active ? 'font-weight:600;' : ''}${extra || ''}">${label}</span>`;
}
function sleField(label, html) { return `<div style="margin-bottom:10px"><div style="font-size:11px;color:var(--text-3,#888);margin-bottom:4px">${label}</div>${html}</div>`; }
const SLE_INPUT = 'style="padding:5px 7px;border:1px solid var(--border,#e2ded6);border-radius:3px;font-family:inherit;font-size:12px"';

// ════════ 单个编辑 ════════
async function sleOpenEdit(id) {
  const ctx = sleCtxFn(); const s = ctx.slots().find(x => x.id === id);
  if (!s) { alert('找不到这个时间槽，请刷新页面'); return; }
  if (!ctx.canEdit(s)) { alert('只能修改自己建的时间槽'); return; }
  const bk = (await sleLoadBookings([id], ctx))[id] || [];
  const [ts, te] = sleSplitRange(s.time_range);
  const att = s.purpose === 'attendance';
  const allowed = ctx.allowedTypes || SLE_TYPES;
  const cur = sleTypesOf(s);
  sleDraft = {
    mode: 'edit', id, att, bk,
    types: new Set(cur.filter(t => allowed.includes(t))),
    locked: cur.filter(t => !allowed.includes(t)),     // 权限外的原有类型：原样保留
    vipMode: s.vip_exclusive ? 'pure' : 'combo',
    vipContent: new Set(s.vip_content || []),
    shift: s.shift || ''
  };
  const dis = bk.length ? 'disabled' : '';
  let h = '';
  if (bk.length) h += `<div style="background:#fff6e5;border:1px solid #e6c97a;border-radius:3px;padding:7px 9px;margin-bottom:10px;color:#7a5a10">这个时间槽已有 ${bk.length} 个预约：日期和时间不能改，其他修改请注意会影响这些预约的学生。</div>`;
  h += sleField('日期', `<input type="date" id="sleDate" value="${sleEsc(s.date)}" ${dis} ${SLE_INPUT}>`);
  h += sleField('时间段', `<span style="display:inline-flex;align-items:center;gap:6px"><input type="time" id="sleTs" value="${ts}" ${dis} ${SLE_INPUT}>—<input type="time" id="sleTe" value="${te}" ${dis} ${SLE_INPUT}></span>`);
  if (att) {
    h += sleField('班次（点选自动填时间）', `<div id="sleShiftRow" style="display:flex;flex-wrap:wrap;gap:6px">${sleShiftChips(bk.length)}</div>`);
  } else {
    h += sleField('类型（可多选）', `<div id="sleTypeRow" style="display:flex;flex-wrap:wrap;gap:6px">${sleTypeChips()}</div>`);
    if (ctx.vipPanel) h += `<div id="sleVipBox"></div>`;
    h += sleField('专业', `<select id="sleMajor" ${SLE_INPUT}>${ctx.majorOptions(s.major)}</select>`);
    h += sleField('面谈地点', `<select id="sleLoc" ${SLE_INPUT}>${SLE_LOCS.map(([v, l]) => `<option value="${v}" ${v === (s.location || 'online') ? 'selected' : ''}>${l}</option>`).join('')}</select>`);
  }
  sleModal('编辑时间槽', h, '保存');
  sleRenderVip();
}
function sleShiftChips(locked) {
  return SLE_SHIFTS.map(([n, a, b]) => sleChip(n === '半' ? '半天' : n, sleDraft.shift === n, `sleShiftPick('${n}','${a}','${b}')`, locked ? 'opacity:.6' : '')).join('');
}
function sleShiftPick(n, a, b) {
  sleDraft.shift = n;
  if (!sleDraft.bk.length) { document.getElementById('sleTs').value = a; document.getElementById('sleTe').value = b; }
  document.getElementById('sleShiftRow').innerHTML = sleShiftChips(sleDraft.bk.length);
}
function sleTypeChips() {
  const ctx = sleCtxFn(), allowed = ctx.allowedTypes || SLE_TYPES;
  let h = allowed.filter(t => SLE_TYPES.includes(t)).map(t => sleChip(typeLabel(t), sleDraft.types.has(t), `sleTypePick('${t}')`)).join('');
  h += sleDraft.locked.map(t => sleChip(typeLabel(t) + '（无权限，保持）', true, '', 'opacity:.55;cursor:default;background:#999;border-color:#999')).join('');
  return h;
}
function sleTypePick(t) {
  if (sleDraft.types.has(t)) sleDraft.types.delete(t); else sleDraft.types.add(t);
  document.getElementById('sleTypeRow').innerHTML = sleTypeChips();
  sleRenderVip();
}
function sleRenderVip() {
  const box = document.getElementById('sleVipBox'); if (!box || !sleDraft) return;
  const ctx = sleCtxFn();
  if (!sleDraft.types.has('vip')) { box.innerHTML = ''; return; }
  const pure = sleDraft.vipMode === 'pure';
  let h = sleField('这个 VIP 时间槽面向哪种学生？（两种学生的槽是分开的，请务必选对）',
    `<div style="display:flex;gap:6px;flex-wrap:wrap">${sleChip('大课 + VIP 学生', !pure, "sleVipMode('combo')")}${sleChip('纯 VIP 学生', pure, "sleVipMode('pure')")}</div>`);
  if (pure) h += `<div style="font-size:11px;color:var(--text-3,#888);margin-bottom:10px">上课内容按该学生的 VIP 规划自动带出，无需勾选。</div>`;
  else {
    const opts = ctx.vipContent || [];
    h += sleField('VIP内容（本次提供的指导内容，可多选）', opts.length
      ? `<div style="display:flex;flex-wrap:wrap;gap:6px">${opts.map(c => sleChip(sleEsc(c), sleDraft.vipContent.has(c), `sleVipContent(this.dataset.c)" data-c="${sleEsc(c)}`)).join('')}</div>`
      : '<div style="color:var(--text-3,#888)">尚未被分配可指导的VIP内容，请联系管理员设置</div>');
  }
  box.innerHTML = h;
}
function sleVipMode(m) { sleDraft.vipMode = m; sleRenderVip(); }
function sleVipContent(c) { if (sleDraft.vipContent.has(c)) sleDraft.vipContent.delete(c); else sleDraft.vipContent.add(c); sleRenderVip(); }

// ════════ 批量修改 ════════
function sleOpenBatch() {
  const ctx = sleCtxFn();
  const slots = ctx.slots().filter(s => sleSel.has(s.id));
  if (!slots.length) { alert('请先勾选要修改的时间槽'); return; }
  const allowed = (ctx.allowedTypes || SLE_TYPES).filter(t => t !== 'vip' && SLE_TYPES.includes(t));
  sleDraft = { mode: 'batch', tmode: 'add', types: new Set(), allowed };
  const nAtt = slots.filter(s => s.purpose === 'attendance').length;
  let h = `<div style="color:var(--text-3,#888);margin-bottom:10px">已选 ${slots.length} 个时间槽。没填的项保持原值；不处理 VIP 类型${nAtt ? `；其中 ${nAtt} 个出勤槽只改时间段` : ''}。</div>`;
  h += sleField('类型', `<div id="sleBMode" style="display:flex;gap:6px;margin-bottom:6px">${sleBModeChips()}</div><div id="sleBTypes" style="display:flex;flex-wrap:wrap;gap:6px">${sleBTypeChips()}</div><div style="font-size:10px;color:var(--text-3,#888);margin-top:4px">不选类型 = 不修改类型</div>`);
  h += sleField('面谈地点', `<select id="sleBLoc" ${SLE_INPUT}><option value="">不修改</option>${SLE_LOCS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`);
  h += sleField('时间段（两个都留空 = 不修改）', `<span style="display:inline-flex;align-items:center;gap:6px"><input type="time" id="sleBTs" ${SLE_INPUT}>—<input type="time" id="sleBTe" ${SLE_INPUT}></span>`);
  sleModal(`批量修改（${slots.length}）`, h, '下一步：确认改动');
}
function sleBModeChips() { return [['add', '追加'], ['remove', '移除'], ['replace', '替换']].map(([m, l]) => sleChip(l, sleDraft.tmode === m, `sleBMode('${m}')`)).join(''); }
function sleBTypeChips() { return sleDraft.allowed.map(t => sleChip(typeLabel(t), sleDraft.types.has(t), `sleBType('${t}')`)).join(''); }
function sleBMode(m) { sleDraft.tmode = m; document.getElementById('sleBMode').innerHTML = sleBModeChips(); }
function sleBType(t) { if (sleDraft.types.has(t)) sleDraft.types.delete(t); else sleDraft.types.add(t); document.getElementById('sleBTypes').innerHTML = sleBTypeChips(); }

// ════════ 提交 ════════
async function sleSubmit() {
  if (!sleDraft) return;
  const btn = document.getElementById('sleOk'); if (btn) { btn.disabled = true; btn.textContent = '处理中…'; }
  try { if (sleDraft.mode === 'edit') await sleSubmitEdit(); else await sleSubmitBatch(); }
  catch (e) { alert('操作失败：' + e.message); }
  finally { const b = document.getElementById('sleOk'); if (b) { b.disabled = false; b.textContent = sleDraft && sleDraft.mode === 'batch' ? '下一步：确认改动' : '保存'; } }
}
async function slePatch(id, patch) {
  const rows = await sb(`/rest/v1/slots?id=eq.${encodeURIComponent(id)}`, 'PATCH', patch);
  if (Array.isArray(rows) && rows.length === 0) throw new Error('数据库没有允许修改这个时间槽（0 行被更新），多半是权限（RLS）不允许，请联系管理员');
  return rows;
}
function sleDup(ctx, id, cand) { const k = sleKey(cand); return ctx.slots().some(o => o.id !== id && sleKey(o) === k); }

async function sleSubmitEdit() {
  const ctx = sleCtxFn(), d = sleDraft, s = ctx.slots().find(x => x.id === d.id);
  if (!s) throw new Error('找不到这个时间槽，请刷新页面');
  const date = document.getElementById('sleDate').value, a = document.getElementById('sleTs').value, b = document.getElementById('sleTe').value;
  if (!date) { alert('请选择日期'); return; }
  if (!a || !b) { alert('请填写时间段'); return; }
  if (a >= b) { alert('结束时间需晚于开始时间'); return; }
  const tr = `${a}–${b}`;
  if (d.bk.length && (date !== s.date || tr !== s.time_range)) { alert('这个时间槽已有预约，不能改日期和时间'); return; }
  const patch = {};
  if (date !== s.date) patch.date = date;
  if (tr !== s.time_range) patch.time_range = tr;
  const cand = { ...s, date, time_range: tr };
  if (d.att) {
    if ((d.shift || '') !== (s.shift || '')) patch.shift = d.shift;
  } else {
    const types = sleSortTypes([...d.types, ...d.locked]);
    if (!types.length) { alert('类型不能为空，请至少选择一个'); return; }
    const removed = sleTypesOf(s).filter(t => !types.includes(t));
    const blocked = removed.filter(t => d.bk.some(x => x.type === t));
    if (blocked.length) { alert(`类型「${blocked.map(sleLabel).join('、')}」已有预约，不能移除`); return; }
    const major = document.getElementById('sleMajor').value;
    if (!major) { alert('请选择专业'); return; }
    const loc = document.getElementById('sleLoc').value || 'online';
    if (sleSortTypes(sleTypesOf(s)).join(',') !== types.join(',')) patch.type = types;
    if (major !== s.major) patch.major = major;
    if (loc !== (s.location || 'online')) patch.location = loc;
    // VIP
    if (types.includes('vip')) {
      const pure = d.vipMode === 'pure';
      let content = pure ? [] : [...d.vipContent];
      if (ctx.vipPanel) {
        if (!pure && !content.length) { alert('已选择VIP类型，请至少勾选一项本次提供的VIP指导内容'); return; }
        if (pure !== !!s.vip_exclusive) patch.vip_exclusive = pure;
        if (JSON.stringify(content) !== JSON.stringify(s.vip_content || [])) patch.vip_content = content.length ? content : null;
      }
    } else if (sleTypesOf(s).includes('vip')) { patch.vip_exclusive = false; patch.vip_content = null; }
    cand.type = types; cand.major = major;
  }
  if (!Object.keys(patch).length) { alert('没有任何改动'); return; }
  if (sleDup(ctx, s.id, cand) && !confirm('已有另一个完全相同的时间槽（日期、时间、类型、专业都一样），仍要保存吗？')) return;
  if (d.bk.length && !confirm(`这个时间槽已有 ${d.bk.length} 个预约，修改会影响这些学生看到的信息。确认保存？`)) return;
  if (!d.bk.length && !confirm('确认保存对这 1 个时间槽的修改？')) return;
  const rows = await slePatch(s.id, patch);
  ctx.apply(s.id, (Array.isArray(rows) && rows[0]) || { ...s, ...patch });
  sleClose(); ctx.rerender();
}

async function sleSubmitBatch() {
  const ctx = sleCtxFn(), d = sleDraft;
  const slots = ctx.slots().filter(s => sleSel.has(s.id));
  const typeSel = [...d.types];
  const loc = document.getElementById('sleBLoc').value;
  const a = document.getElementById('sleBTs').value, b = document.getElementById('sleBTe').value;
  if ((a && !b) || (!a && b)) { alert('时间段请把开始和结束都填上，或都留空'); return; }
  if (a && a >= b) { alert('结束时间需晚于开始时间'); return; }
  if (!typeSel.length && !loc && !a) { alert('没有选择任何要修改的项'); return; }
  const tr = a ? `${a}–${b}` : '';
  const bkMap = await sleLoadBookings(slots.map(s => s.id), ctx);
  const plan = [], skipped = [];
  const manage = ctx.allowedTypes ? ctx.allowedTypes.filter(t => t !== 'vip') : ['daily', 'plan', 'mock'];
  const virtual = new Map(ctx.slots().map(s => [s.id, s]));   // 按计划后的状态检查重复
  for (const s of slots) {
    const bk = bkMap[s.id] || [], att = s.purpose === 'attendance', patch = {};
    const fail = r => skipped.push({ s, r });
    if (!ctx.canEdit(s)) { fail('不是你的时间槽'); continue; }
    if (tr && tr !== s.time_range) { if (bk.length) { fail('已有预约，不能改时间'); continue; } patch.time_range = tr; }
    if (!att) {
      if (loc && loc !== (s.location || 'online')) patch.location = loc;
      if (typeSel.length) {
        const cur = sleTypesOf(s), keep = cur.filter(t => !manage.includes(t));   // vip、权限外类型不动
        const mine = cur.filter(t => manage.includes(t));
        let next;
        if (d.tmode === 'add') next = [...mine, ...typeSel];
        else if (d.tmode === 'remove') next = mine.filter(t => !typeSel.includes(t));
        else next = typeSel.slice();
        next = sleSortTypes([...keep, ...next.filter(t => manage.includes(t))]);
        if (!next.length) { fail('类型会变成空'); continue; }
        const removed = cur.filter(t => !next.includes(t)), blocked = removed.filter(t => bk.some(x => x.type === t));
        if (blocked.length) { fail(`「${blocked.map(sleLabel).join('、')}」已有预约，不能移除`); continue; }
        if (next.join(',') !== sleSortTypes(cur).join(',')) patch.type = next;
      }
    }
    if (!Object.keys(patch).length) { fail('无需改动'); continue; }
    const cand = { ...s, ...patch };
    if ([...virtual.values()].some(o => o.id !== s.id && sleKey(o) === sleKey(cand))) { fail('改完会和另一个槽完全重复'); continue; }
    virtual.set(s.id, cand);
    plan.push({ s, patch, bk: bk.length });
  }
  if (!plan.length) { alert('没有可修改的时间槽：\n' + skipped.map(x => `${sleSlotText(x.s)} — ${x.r}`).slice(0, 15).join('\n')); return; }
  const withBk = plan.filter(p => p.bk).length;
  let msg = `将修改 ${plan.length} 个时间槽`;
  if (withBk) msg += `（其中 ${withBk} 个已有预约，预约本身不受影响）`;
  if (skipped.length) msg += `\n\n跳过 ${skipped.length} 个：\n` + skipped.slice(0, 10).map(x => `${sleSlotText(x.s)} — ${x.r}`).join('\n') + (skipped.length > 10 ? `\n…… 还有 ${skipped.length - 10} 个` : '');
  if (!confirm(msg + '\n\n确认执行？')) return;
  const failed = []; let done = 0;
  for (const p of plan) {
    try { const rows = await slePatch(p.s.id, p.patch); ctx.apply(p.s.id, (Array.isArray(rows) && rows[0]) || { ...p.s, ...p.patch }); done++; }
    catch (e) { failed.push(`${sleSlotText(p.s)} — ${e.message}`); }
  }
  sleClose(); sleSel.clear(); ctx.rerender();
  if (failed.length) alert(`成功 ${done} 条，失败 ${failed.length} 条：\n` + failed.slice(0, 15).join('\n'));
  else alert(`已修改 ${done} 个时间槽`);
}
