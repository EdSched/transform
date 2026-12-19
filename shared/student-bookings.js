// 学生端「面谈预约」全列表（study.html 的「面谈记录」标签 + student/index.html 顶部「我的预约」共用）
// 全局名一律 sbk 前缀；studyRecPay / studyRecLate 原在 student/study.js，挪到这里（study.js 里不再声明）。

// 面谈记录按「填写记录的日期」排（补填的排在填写那个时间点），并注明补填（同 shared/payroll-core.js 的 interviewLateNote；学生端不加载该文件，这里单独写）
const studyRecPay = b => b.record_done_at ? new Date(new Date(b.record_done_at).getTime() + 9 * 3600e3).toISOString().slice(0, 10) : (b.slot_date || '');
function studyRecLate(b) {
  const pay = b.record_done_at ? studyRecPay(b) : '', iv = (b.slot_date || '').slice(0, 10);
  if (!pay || !iv || pay === iv) return '';
  const md = d => +d.slice(5, 7) + '月' + +d.slice(8, 10) + '日';
  return md(iv) + '的面谈，' + md(pay) + '补填记录';
}

function sbkEsc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }
function sbkToday() { return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); }   // 日本时间的今天

// 拉该学生全部非 VIP 预约（不按状态过滤）。RLS 下学生读不到别人的；同名兜底只是兼容还没补 student_id 的旧数据
async function sbkLoad(student) {
  if (!student) return [];
  const idPart = student.id ? `student_id.eq.${encodeURIComponent(student.id)}` : '';
  const namePart = student.name ? `name.eq.${encodeURIComponent(student.name)}` : '';
  const who = [idPart, namePart].filter(Boolean).join(',');
  if (!who) return [];
  const path = `/rest/v1/bookings?and=(or(${who}),or(type.is.null,type.neq.vip))&select=*&order=slot_date.desc`;
  return typeof sbAll === 'function' ? await sbAll(path) : await sb(path);
}

// 分三组：待确认 / 已确认（待进行）/ 历史（其余，含未知状态）
function sbkGroup(list) {
  const today = sbkToday();
  const g = { pending: [], upcoming: [], history: [] };
  (list || []).forEach(b => {
    if (b.status === 'pending') g.pending.push(b);
    else if (b.status === 'confirmed' && (b.slot_date || '') >= today) g.upcoming.push(b);
    else g.history.push(b);
  });
  g.pending.sort((x, y) => (x.slot_date || '').localeCompare(y.slot_date || ''));
  g.upcoming.sort((x, y) => (x.slot_date || '').localeCompare(y.slot_date || ''));
  g.history.sort((x, y) => (y.slot_date || '').localeCompare(x.slot_date || ''));
  return g;
}

function sbkLoc(loc) {
  if (!loc || loc === 'online') return '线上';
  if (loc === 'offline_takadanobaba') return '线下 · 高田马场';
  if (loc === 'offline_ichigaya') return '线下 · 市谷';
  if (loc === 'both_takadanobaba') return '线上 / 线下均可 · 高田马场';
  if (loc === 'both_ichigaya') return '线上 / 线下均可 · 市谷';
  return '';
}
function sbkHasRecord(b) { return !!(b.daily_record && Object.values(b.daily_record).some(v => v)); }
function sbkStatus(b) {
  const m = { pending: ['待老师确认', '#b87820', '#fdf2dc'], confirmed: ['已确认', '#2a7a4a', '#e6f3ea'], completed: ['已完成', '#555', '#eee'], cancelled: ['已取消', '#999', '#f0f0f0'] };
  const x = m[b.status] || [b.status || '未知', '#555', '#eee'];
  return `<span style="font-size:10px;color:${x[1]};background:${x[2]};border-radius:2px;padding:0 6px;margin-left:6px;font-weight:500;white-space:nowrap">${sbkEsc(x[0])}</span>`;
}

// 一张预约卡片。opts: { withRecord, nameOf(真名)→显示名 }
function sbkCardHtml(b, opts) {
  opts = opts || {};
  const nameOf = opts.nameOf || (n => n);
  const at = String(b.actual_time || '').replace('T', ' ');
  const time = at ? (at.includes('-') && at.length >= 16 ? at.slice(11, 16) : at) : (b.slot_time_range || '');
  const loc = sbkLoc(b.location);
  const dim = b.status === 'cancelled' ? 'opacity:.6;' : '';
  const hasRec = sbkHasRecord(b);
  const late = hasRec ? studyRecLate(b) : '';
  const parts = [];
  if (b.assigned_teacher) parts.push(sbkEsc(nameOf(b.assigned_teacher)) + '老师');
  if (loc) parts.push(sbkEsc(loc));
  let h = `<div style="background:var(--surface);border:1px solid var(--border-light);border-radius:3px;padding:12px;margin-bottom:8px;${dim}">`;
  h += `<div style="font-size:11px;color:var(--text-muted);margin-bottom:${(b.needs || opts.withRecord) ? 8 : 0}px">
    <span style="color:var(--text-primary,#1a1814);font-weight:600">${sbkEsc(b.slot_date)}${time ? ' ' + sbkEsc(time) : ''}</span>
    · ${sbkEsc(typeLabel(b.type))}${sbkStatus(b)}${manualEntryTag(b)}${b.actual_duration ? ' · ' + sbkEsc(b.actual_duration) + 'min' : ''}
    ${parts.length ? '<div style="margin-top:3px">' + parts.join(' · ') + '</div>' : ''}</div>`;
  if (b.needs) h += `<div style="font-size:11px;color:var(--text-secondary);line-height:1.7;margin-bottom:6px;white-space:pre-wrap">需求：${sbkEsc(b.needs)}</div>`;
  if (opts.withRecord && hasRec) {
    h += `${late ? `<div style="font-size:10px;color:var(--text-muted);margin-bottom:6px">（${sbkEsc(late)}）</div>` : ''}
    <pre style="font-size:11px;line-height:1.8;white-space:pre-wrap;font-family:inherit;margin:0;color:var(--text-secondary)">${buildRecordText(b)}</pre>`;
  } else if (opts.withRecord && b.status === 'confirmed' && (b.slot_date || '') < sbkToday()) {
    h += `<div style="font-size:11px;color:var(--text-muted)">面谈记录待老师填写</div>`;
  }
  return h + '</div>';
}

// 三组分块显示。opts: { withRecord, nameOf, groups（默认全部三组）, emptyText }
function sbkListHtml(list, opts) {
  opts = opts || {};
  const g = sbkGroup(list);
  const want = opts.groups || ['pending', 'upcoming', 'history'];
  const titles = { pending: '待确认', upcoming: '已确认（待进行）', history: '历史' };
  const title = k => `<div style="font-size:11px;font-weight:600;margin:12px 0 8px">${titles[k]}（${g[k].length}）</div>`;
  const cards = arr => arr.map(b => sbkCardHtml(b, opts)).join('');
  let out = '';
  want.forEach(k => {
    let arr = g[k];
    if (!arr.length) return;
    if (k === 'history' && opts.withRecord) arr = arr.slice().sort((x, y) => studyRecPay(y).localeCompare(studyRecPay(x)));
    let body;
    if (k === 'history' && arr.length > 6) {
      // 较长时按月份折叠（details，最近一个月默认展开）
      const months = [];
      arr.forEach(b => {
        const m = (b.slot_date || '').slice(0, 7) || '未知';
        let grp = months.find(x => x.m === m);
        if (!grp) months.push(grp = { m, items: [] });
        grp.items.push(b);
      });
      body = months.map((x, i) => `<details ${i === 0 ? 'open' : ''} style="margin-bottom:8px"><summary style="cursor:pointer;font-size:11px;color:var(--text-secondary);padding:4px 0">${sbkEsc(x.m.replace('-', '年') + (x.m.includes('-') ? '月' : ''))}（${x.items.length}）</summary><div class="study-cols2" style="gap:0 20px;margin-top:6px">${cards(x.items)}</div></details>`).join('');
    } else {
      body = `<div class="study-cols2" style="gap:0 20px">${cards(arr)}</div>`;
    }
    out += title(k) + body;
  });
  return out || `<div style="text-align:center;padding:30px;color:var(--text-muted);font-size:12px">${sbkEsc(opts.emptyText || '暂无面谈预约')}</div>`;
}
