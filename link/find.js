/* Find + Today, across every tab (Dec 2026). Opens from the Find button, Cmd/Ctrl+K or "/".
   Empty: today across tabs (calendar, what's due, the week ahead with bills, Radar). Typing: one search over to-dos,
   reminders, rhythms, credits, Radar ideas, calendar events, Budget bills and charges (only when Budget is unlocked)
   and friends. Each hit opens where it lives. Calendar events show the to-dos and reminders that look like the same
   thing. Reads only what the tabs already hold on this device; writes nothing. */
(() => {
'use strict';
const L = () => window.DHLink, R = () => window.DHRem;
const h = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayWord = s => { const t = today(); if (s === t) return 'Today'; if (s === addDays(t, 1)) return 'Tomorrow'; if (s === addDays(t, -1)) return 'Yesterday';
  return new Date(s + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };
const clock = m => m == null ? '' : (typeof fmtClock === 'function' ? fmtClock(m) : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`);
const money = c => '$' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: Math.abs(c) % 100 ? 2 : 0, maximumFractionDigits: 2 });
const IC = {
  find: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5 20 20',
  todo: 'M5 6.5l1.5 1.5L9 5.5M5 12.5l1.5 1.5L9 11.5M12 7h7M12 13h7M5 18.5h.01M12 19h7',
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.8h-15zM10 20.5a2.2 2.2 0 0 0 4 0',
  cal: 'M4 6.5h16v13H4zM4 10h16M8 4v4M16 4v4',
  money: 'M4 7.5A2.5 2.5 0 0 1 6.5 5H17v3M4 7.5V17a2.5 2.5 0 0 0 2.5 2.5H20V8H4.5M16.3 13.7h.01',
  rep: 'M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4',
  card: 'M3.5 6.5h17v11h-17zM3.5 10h17M7 14.5h4',
  spark: 'M12 3.5l1.9 5.2 5.1 1.8-5.1 1.9L12 17.6l-1.9-5.2L5 10.5l5.1-1.8z',
  people: 'M9 8a3.3 3.3 0 1 0 0 .01M2.8 20.2c0-3.4 2.8-5.7 6.2-5.7s6.2 2.3 6.2 5.7M17.4 9.3a2.5 2.5 0 1 0 0 .01M16.5 14.6c2.6.3 4.7 2.3 4.7 5.2',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'
};
const svg = (p, c = 'lk-i') => `<svg class="${c}" viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg>`;

/* ---------------- what every tab holds, as one list ---------------- */
function budget(){
  const S = window.DHBudget, E = window.DHBudgetEngine, UI = window.DHBudgetUI;
  if (!S || !E || !S.ready() || !S.count() || (UI && UI.U && UI.U.demo)) return null;
  try { const b = E.build(S.dump(), today()); return b.tx.length ? b : null; } catch { return null; }
}
function events(){
  let d = null; try { d = typeof nowLastDay !== 'undefined' ? nowLastDay : null; } catch {}
  if (!d) return [];
  const out = [], seen = new Set(), t = d.date || today();
  const push = (ev, fallback) => {
    if (!ev || typeof ev === 'string' || ev.isTodo) return;
    let p = {}; try { p = typeof parseEventLead === 'function' ? parseEventLead(ev.lead, ev.body, fallback) : {}; } catch {}
    const title = (p.title || (ev.body || '').split(' · ')[0] || ev.lead || 'Event').replace(/\s*—\s*$/, '');
    const date = p.dateStr || fallback || ''; if (!date) return;
    const k = date + '|' + title; if (seen.has(k)) return; seen.add(k);
    out.push({ kind: 'event', title, date, start: p.startMin ?? null, where: (ev.body || '').split(' · ').slice(1).join(' · ') });
  };
  (d.today || []).forEach(ev => push(ev, t));
  (d.radar || []).forEach(ev => push(ev, null));
  (d.past || []).forEach(ev => push(ev, null));
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? -1) - (b.start ?? -1));
}
function todos(){ const a = window.__todosApi; return a && a.isReady() ? (a.getState().items || []).filter(x => !x.done) : (R() ? R().todos() : []); }
function pool(){
  const r = R(), out = [];
  todos().forEach(x => out.push({ kind: 'todo', id: x.id, title: x.text, date: x.due || '', sub: `${x.kind === 'chill' ? 'Chill' : 'Urgent'} · ${x.list === 'work' ? 'Work' : 'Personal'}${x.due ? ' · due ' + dayWord(x.due).toLowerCase() : ''}`, text: `${x.text} ${x.note || ''}` }));
  if (r) {
    const tdIds = new Set(out.filter(x => x.kind === 'todo').map(x => x.id));     // a to-do's own reminder would only repeat it
    r.all().filter(x => !x.done && !(x.link && x.link.t === 'todo' && tdIds.has(x.link.id))).forEach(x => out.push({ kind: 'rem', id: x.id, title: x.text, date: x.due, link: x.link, sub: `${dayWord(x.due)}${x.link && x.link.t === 'todo' ? ' · on your to-do list' : x.link && x.link.t === 'bill' ? ' · from Budget' : ''}`, text: `${x.text} ${x.note || ''}` }));
    r.list('rhythms').filter(x => x.on !== false).forEach(x => out.push({ kind: 'rhythm', id: x.id, title: x.text, sub: `Every ${x.every} days`, text: `${x.text} ${x.note || ''}` }));
    r.list('perks').filter(x => x.on !== false).forEach(x => out.push({ kind: 'perk', id: x.id, title: `${x.card} ${x.name}`, sub: `$${x.amount} credit`, text: `${x.card} ${x.name} amex credit` }));
    r.list('smart').filter(x => !['done', 'dismissed'].includes(x.state || 'new')).forEach(x => out.push({ kind: 'idea', id: x.id, title: x.text, sub: x.why || 'On Radar', text: `${x.text} ${x.why || ''}`, link: x.link }));
  }
  events().forEach(e => out.push({ ...e, sub: `${dayWord(e.date)}${e.start != null ? ' · ' + clock(e.start) : ''}${e.where ? ' · ' + e.where : ''}`, text: `${e.title} ${e.where}` }));
  const f = window.__friendsApi; if (f && f.isReady()) (f.getState().people || []).forEach(p => out.push({ kind: 'friend', id: p.id, title: p.name, sub: 'Friends', text: p.name }));
  return out;
}
/* looks like the same thing: shares a distinctive word (4+ letters) with the title */
function related(item, all){
  const ws = (L() ? L().words(item.title) : []).filter(w => w.length >= 4); if (!ws.length) return [];
  return all.filter(x => x !== item && (x.kind === 'todo' || x.kind === 'rem') && !(x.kind === 'rem' && x.link && x.link.t === 'todo' && all.some(y => y.kind === 'todo' && y.id === x.link.id))
    && (L() ? L().words(x.title) : []).some(w => ws.includes(w))).slice(0, 3);
}

/* ---------------- opening something where it lives ---------------- */
function flash(sel, tries = 12){
  const el = document.querySelector(sel);
  if (!el) { if (tries) setTimeout(() => flash(sel, tries - 1), 200); return; }
  el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('lk-flash'); setTimeout(() => el.classList.remove('lk-flash'), 2400);
}
function remView(v, then){
  const go = (n = 12) => { const b = document.querySelector(`#panel-reminders [data-view="${v}"]`); if (b) { if (b.getAttribute('aria-current') !== 'page') b.click(); if (then) setTimeout(then, 80); } else if (n) setTimeout(() => go(n - 1), 150); };
  if (typeof switchTab === 'function') switchTab('reminders'); setTimeout(go, 250);
}
function open(x){
  close();
  if (x.kind === 'todo') { if (typeof switchTab === 'function') switchTab('calendar'); setTimeout(() => flash(`.todo-item[data-id="${CSS.escape(x.id)}"]`), 450); }
  else if (x.kind === 'rem') remView('list', () => flash(`#panel-reminders [data-g="items"][data-id="${CSS.escape(x.id)}"]`));
  else if (x.kind === 'rhythm') remView('rhythms', () => flash(`#panel-reminders [data-g="rhythms"][data-id="${CSS.escape(x.id)}"]`));
  else if (x.kind === 'perk') remView('perks', () => flash(`#panel-reminders [data-g="perks"][data-id="${CSS.escape(x.id)}"]`));
  else if (x.kind === 'idea') { if (x.link && x.link.t === 'tx' && L()) L().openBudgetTx(x.link.id); else remView('radar', () => flash(`#panel-reminders [data-g="smart"][data-id="${CSS.escape(x.id)}"]`)); }
  else if (x.kind === 'event') { if (typeof switchTab === 'function') switchTab('calendar'); setTimeout(() => flash(x.date === today() ? '#todayCardSlot' : '.cal-card'), 450); }
  else if (x.kind === 'tx' && L()) L().openBudgetTx(x.id);
  else if (x.kind === 'bill') { const UI = window.DHBudgetUI; if (UI && UI.U) UI.U.tab = 'overview'; if (typeof switchTab === 'function') switchTab('budget'); setTimeout(() => flash('.bd-up'), 600); }
  else if (x.kind === 'friend' && typeof goFriends === 'function') goFriends();
}

/* ---------------- drawing ---------------- */
const KIND = { todo: ['To-do', IC.todo], rem: ['Reminder', IC.bell], rhythm: ['Rhythm', IC.rep], perk: ['Credit', IC.card], idea: ['Radar', IC.spark],
  event: ['Calendar', IC.cal], tx: ['Budget', IC.money], bill: ['Bill', IC.money], friend: ['Friend', IC.people] };
let items = [], sel = 0, root = null;
function rowHTML(x, i, all){
  const rel = x.kind === 'event' ? related(x, all) : [];
  items[i] = x;
  return `<li><button type="button" class="lk-row${i === sel ? ' on' : ''}" data-i="${i}">${svg(KIND[x.kind][1])}<span class="lk-b"><span class="lk-t">${h(x.title)}</span><span class="lk-s">${h(x.sub || '')}</span></span>${x.right ? `<b class="lk-r">${h(x.right)}</b>` : `<span class="lk-k">${KIND[x.kind][0]}</span>`}</button>
    ${rel.length ? `<div class="lk-rel">${rel.map(y => { const j = items.length; items[j] = y; return `<button type="button" class="lk-chip" data-i="${j}">${svg(IC.link, 'lk-i sm')}${KIND[y.kind][0]}: ${h(y.title)}</button>`; }).join('')}</div>` : ''}</li>`;
}
function section(title, list, all){ if (!list.length) return ''; return `<section class="lk-sec"><h3>${h(title)}</h3><ul>${list.map(x => rowHTML(x, items.length, all)).join('')}</ul></section>`; }
function todayView(){
  const t = today(), wk = addDays(t, 7), all = pool(), b = budget(), out = [];
  const cal = all.filter(x => x.kind === 'event' && x.date === t).map(x => ({ ...x, sub: [x.start != null ? clock(x.start) : 'All day', x.where].filter(Boolean).join(' · ') }));
  const due = all.filter(x => (x.kind === 'rem' || x.kind === 'todo') && x.date && x.date <= t && !(x.kind === 'rem' && x.link && x.link.t === 'todo'));
  const billsSoon = b && L() ? L().bills(b, t).filter(r => r.next <= wk).map(r => ({ kind: 'bill', title: r.n, date: r.next, sub: dayWord(r.next) + (r.steady ? '' : ' · about'), right: money(r.a) })) : [];
  const week = all.filter(x => (x.kind === 'rem' || x.kind === 'todo' || x.kind === 'event') && x.date > t && x.date <= wk
    && !(x.kind === 'rem' && x.link && (x.link.t === 'todo' || (x.link.t === 'bill' && billsSoon.length)))).concat(billsSoon).sort((a, c) => a.date.localeCompare(c.date));
  const r = R(), ideas = r ? all.filter(x => x.kind === 'idea' && (!x.on || x.on <= t)) : [];
  out.push(section('On your calendar today', cal, all));
  out.push(section('Due', due, all));
  out.push(section('The next 7 days', week, all));
  out.push(section('Claude noticed', ideas.slice(0, 4), all));
  const body = out.join('');
  return body || `<p class="lk-empty">Nothing on the calendar or due this week. Type to search every tab.</p>`;
}
function searchView(q){
  const all = pool(), b = budget(), ql = q.toLowerCase(), words = ql.split(/\s+/).filter(Boolean);
  const score = x => { const s = (x.text || x.title || '').toLowerCase(); if (!words.every(w => s.includes(w))) return -1; return (s.startsWith(ql) ? 3 : 0) + (new RegExp('\\b' + words[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(s) ? 2 : 0); };
  const hits = all.map(x => [x, score(x)]).filter(([, s]) => s >= 0).sort((a, c) => c[1] - a[1]).map(([x]) => x);
  if (b) {
    const t = today(); if (L()) L().bills(b, t).forEach(r => { if (words.every(w => r.n.toLowerCase().includes(w))) hits.push({ kind: 'bill', title: r.n, date: r.next, sub: 'Next ' + dayWord(r.next).toLowerCase(), right: money(r.a) }); });
    b.tx.filter(x => words.every(w => `${x.n} ${x.raw || ''} ${x.no || ''}`.toLowerCase().includes(w))).sort((a, c) => c.d.localeCompare(a.d)).slice(0, 6)
      .forEach(x => hits.push({ kind: 'tx', id: x.key, title: x.n, sub: dayWord(x.d), right: (x.a < 0 ? '+' : '') + money(x.a) }));
  }
  const groups = [['To-dos', ['todo']], ['Reminders', ['rem', 'rhythm', 'perk', 'idea']], ['Calendar', ['event']], ['Budget', ['bill', 'tx']], ['Friends', ['friend']]];
  const body = groups.map(([n, ks]) => section(n, hits.filter(x => ks.includes(x.kind)).slice(0, 8), all)).join('');
  return body || `<p class="lk-empty">Nothing matches “${h(q)}”.${b ? '' : ' Budget charges show here once the site is unlocked.'}</p>`;
}
function draw(){
  if (!root) return; const q = root.querySelector('#lkQ').value.trim(); items = [];
  root.querySelector('.lk-body').innerHTML = q ? searchView(q) : `<p class="lk-day">${h(new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Chicago' }))}</p>` + todayView();
  if (sel >= items.length) sel = Math.max(0, items.length - 1);
}
function show(){
  if (root) { root.querySelector('#lkQ').focus(); return; }
  sel = 0; root = document.createElement('div'); root.id = 'dhFind'; root.className = 'lk-over';
  root.innerHTML = `<div class="lk-box" role="dialog" aria-modal="true" aria-label="Find and today"><div class="lk-top">${svg(IC.find)}<label class="lk-hid" for="lkQ">Find</label><input id="lkQ" type="search" autocomplete="off" placeholder="Find a to-do, reminder, event, charge or friend"><button type="button" class="lk-x" data-x>Close</button></div><div class="lk-body"></div><p class="lk-foot">Press ⌘K or / anywhere to open this</p></div>`;
  document.body.appendChild(root); document.documentElement.classList.add('lk-lock');
  root.addEventListener('click', e => { if (e.target === root || e.target.closest('[data-x]')) { close(); return; } const b = e.target.closest('[data-i]'); if (b) open(items[+b.dataset.i]); });
  const q = root.querySelector('#lkQ'); q.addEventListener('input', () => { sel = 0; draw(); });
  q.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const rows = [...root.querySelectorAll('.lk-row')]; if (!rows.length) return; const cur = rows.findIndex(r => r.classList.contains('on')); const n = Math.max(0, Math.min(rows.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)));
      rows.forEach(r => r.classList.remove('on')); rows[n].classList.add('on'); rows[n].scrollIntoView({ block: 'nearest' }); sel = +rows[n].dataset.i; }
    else if (e.key === 'Enter') { const on = root.querySelector('.lk-row.on') || root.querySelector('.lk-row'); if (on) { e.preventDefault(); open(items[+on.dataset.i]); } }
  });
  draw(); setTimeout(() => q.focus(), 30);
}
function close(){ if (!root) return; root.remove(); root = null; document.documentElement.classList.remove('lk-lock'); }

/* ---------------- the Find button and keys ---------------- */
function button(){
  if (document.getElementById('findBtn')) return; const brief = document.getElementById('briefBtn'); if (!brief) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'lock-btn lk-btn'; b.id = 'findBtn'; b.title = 'Find anything, or see today across every tab (⌘K)'; b.setAttribute('aria-label', 'Find and today');
  b.innerHTML = `${svg(IC.find, 'lk-i')}<span>Find</span>`; b.addEventListener('click', show); brief.before(b);
}
addEventListener('keydown', e => {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '') || (document.activeElement && document.activeElement.isContentEditable);
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); root ? close() : show(); }
  else if (e.key === '/' && !typing && !root && !e.metaKey && !e.ctrlKey) { e.preventDefault(); show(); }
});
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', button); else button();
window.DHFind = { show, close };
})();
