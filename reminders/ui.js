/* Reminders tab, part 2: the screen. Eli and Claude both add here; Claude checks the list through the day
   and messages Eli about anything due (scripts/reminders.py check). */
(() => {
'use strict';
const R = window.DHRem;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const MS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const REPEAT = [['none', 'Does not repeat'], ['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month'], ['yearly', 'Every year']];
const LEADS = [[0, 'On the day'], [1, '1 day before'], [3, '3 days before'], [7, '1 week before'], [14, '2 weeks before'], [21, '3 weeks before']];
const svg = (d, c = 'rm-i') => `<svg class="${c}" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const IC = {
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.8h-15zM10 20.5a2.2 2.2 0 0 0 4 0',
  tick: 'M6 12.5l4 4 8-9',
  rep: 'M4.5 11.5a7 7 0 0 1 12.2-4.7M19.5 12.5a7 7 0 0 1-12.2 4.7M16.5 3.5v3.5H13M7.5 20.5V17H11',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.2l2.8 1.8',
  cal: 'M5 6.5h14v13H5zM5 10.5h14M9 4v4M15 4v4',
  plus: 'M12 5v14M5 12h14',
  spark: 'M12 3.5l1.9 5.2 5.1 1.8-5.1 1.9L12 17.6l-1.9-5.2L5 10.5l5.1-1.8z',
  x: 'M6 6l12 12M18 6 6 18',
  chev: 'M8 10l4 4 4-4'
};
const U = { open: null, more: false, showDone: false, draft: { text: '', due: '', time: '', repeat: 'none', alerts: [0], note: '' } };
let root = null, shown = false, toastT = 0, lastUndo = null;

/* ---------- words ---------- */
const parts = s => { const [y, m, d] = s.split('-').map(Number); return { y, m, d, w: new Date(Date.UTC(y, m - 1, d)).getUTCDay() }; };
function dayWord(s){
  const t = R.today(); if (s === t) return 'Today'; if (s === R.addDays(t, 1)) return 'Tomorrow'; if (s === R.addDays(t, -1)) return 'Yesterday';
  const p = parts(s), yr = p.y !== +t.slice(0, 4) ? `, ${p.y}` : '';
  return `${WD[p.w]}, ${MS[p.m - 1]} ${p.d}${yr}`;
}
const timeWord = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${(h % 12) || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const repWord = r => ({ daily: 'Every day', weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' }[r] || '');
function leadWord(a){
  const x = (a || []).map(Number).filter(n => n > 0).sort((p, q) => q - p); if (!x.length) return '';
  return 'Heads-up ' + x.map(n => n % 7 === 0 ? `${n / 7} wk` : `${n} d`).join(', ') + ' before';
}
function daysUntil(s){ return Math.round((Date.parse(s + 'T12:00:00Z') - Date.parse(R.today() + 'T12:00:00Z')) / 864e5); }

/* ---------- grouping ---------- */
function groups(){
  const t = R.today(), all = R.all(), open = all.filter(r => !r.done);
  const by = (a, b) => a.due.localeCompare(b.due) || (a.time || '99').localeCompare(b.time || '99') || (a.created || 0) - (b.created || 0);
  const g = { over: [], today: [], week: [], later: [] };
  for (const r of open) { if (r.due < t) g.over.push(r); else if (r.due === t) g.today.push(r); else if (r.due <= R.addDays(t, 7)) g.week.push(r); else g.later.push(r); }
  Object.values(g).forEach(a => a.sort(by));
  const done = all.filter(r => r.done).sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || ''))).slice(0, 30);
  return { ...g, done };
}

/* ---------- drawing ---------- */
function row(r){
  const meta = [r.due < R.today() && !r.done ? `<b class="rm-late">${esc(dayWord(r.due))}</b>` : esc(dayWord(r.due)), timeWord(r.time)].filter(Boolean).join(' · ');
  const extra = [r.repeat && r.repeat !== 'none' ? `<span class="rm-tag">${svg(IC.rep, 'rm-i sm')}${esc(repWord(r.repeat))}</span>` : '',
    leadWord(r.alerts) ? `<span class="rm-tag">${svg(IC.bell, 'rm-i sm')}${esc(leadWord(r.alerts))}</span>` : '',
    r.by === 'claude' ? `<span class="rm-tag rm-cl">${svg(IC.spark, 'rm-i sm')}Added by Claude</span>` : ''].join('');
  return `<li class="rm-row${r.done ? ' is-done' : ''}" data-id="${esc(r.id)}">
    <button type="button" class="rm-chk" data-act="${r.done ? 'undo' : 'done'}" aria-label="${r.done ? 'Mark not done' : 'Mark done'}: ${esc(r.text)}">${svg(IC.tick, 'rm-i tk')}</button>
    <button type="button" class="rm-body" data-act="edit" aria-label="Edit ${esc(r.text)}">
      <span class="rm-t">${esc(r.text)}</span>
      <span class="rm-m">${meta}${extra ? `<span class="rm-tags">${extra}</span>` : ''}</span>
      ${r.note ? `<span class="rm-n">${esc(r.note)}</span>` : ''}
    </button></li>`;
}
function section(key, title, list, hint){
  if (!list.length) return '';
  return `<section class="rm-card rm-sec rm-${key}"><header><h2>${title}</h2><span class="rm-count">${list.length}</span>${hint ? `<span class="rm-hint">${hint}</span>` : ''}</header><ul class="rm-list">${list.map(row).join('')}</ul></section>`;
}
function chips(sel, name){
  return `<div class="rm-chips" role="group" aria-label="Heads-up">${LEADS.map(([n, l]) => `<button type="button" class="rm-chip" data-${name}="${n}" aria-pressed="${sel.includes(n)}">${l}</button>`).join('')}</div>`;
}
const repSel = (v, id) => `<select class="rm-in" id="${id}">${REPEAT.map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
function statusWord(){
  const s = R.status();
  return s === 'saving' ? 'Saving…' : s === 'device' ? 'Saved on this device, syncs when online' : s === 'refused' ? 'Sync was refused' : 'Synced';
}
function draw(){
  if (!root) return;
  const g = groups(), d = U.draft, n = g.over.length + g.today.length;
  if (!d.due) d.due = R.today();
  const sub = n ? `${n} need${n === 1 ? 's' : ''} you today` : g.week.length ? `${g.week.length} coming up this week` : 'Nothing due right now';
  const empty = !g.over.length && !g.today.length && !g.week.length && !g.later.length;
  const focus = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : '';
  root.innerHTML = `<div class="rm-app">
    <div class="rm-head"><div><h1>Reminders</h1><p class="rm-st">${esc(sub)}</p></div><span class="rm-sync" data-s="${esc(R.status())}"><i></i>${esc(statusWord())}</span></div>
    <form class="rm-card rm-add" autocomplete="off">
      <label class="rm-hid" for="rmText">New reminder</label>
      <div class="rm-addrow">${svg(IC.plus, 'rm-i lg')}<input class="rm-in rm-big" id="rmText" maxlength="200" placeholder="Remind me to…" value="${esc(d.text)}"></div>
      <div class="rm-fields">
        <label class="rm-f">${svg(IC.cal)}<span class="rm-hid">Date</span><input class="rm-in" type="date" id="rmDue" value="${esc(d.due)}" required></label>
        <label class="rm-f">${svg(IC.clock)}<span class="rm-hid">Time</span><input class="rm-in" type="time" id="rmTime" value="${esc(d.time)}"></label>
        <button type="button" class="rm-btn ghost" data-act="more" aria-expanded="${U.more}">${svg(IC.chev, 'rm-i sm' + (U.more ? ' up' : ''))}Repeat &amp; heads-up</button>
        <button type="submit" class="rm-btn on">Add reminder</button>
      </div>
      ${U.more ? `<div class="rm-more"><label class="rm-f wide">${svg(IC.rep)}<span class="rm-hid">Repeat</span>${repSel(d.repeat, 'rmRep')}</label>
        <div class="rm-f wide col"><span class="rm-lab">Tell me</span>${chips(d.alerts, 'lead')}</div>
        <label class="rm-f wide col"><span class="rm-lab">Note</span><input class="rm-in" id="rmNote" maxlength="300" placeholder="Optional" value="${esc(d.note)}"></label></div>` : ''}
      <p class="rm-foot">${svg(IC.spark, 'rm-i sm')}Claude checks this list through the day and messages you when something is due. You can also just tell Claude, and it lands here.</p>
    </form>
    ${empty ? `<section class="rm-card rm-empty">${svg(IC.bell, 'rm-i xl')}<h2>You're all clear</h2><p>Add a reminder above, or tell Claude something like "remind me to book date night Friday".</p></section>` : ''}
    ${section('past', 'Past due', g.over)}
    ${section('today', 'Today', g.today)}
    ${section('week', 'Next 7 days', g.week)}
    ${section('later', 'Later', g.later)}
    ${g.done.length ? `<section class="rm-card rm-sec rm-done"><header><button type="button" class="rm-fold" data-act="fold" aria-expanded="${U.showDone}"><h2>Done</h2><span class="rm-count">${g.done.length}</span>${svg(IC.chev, 'rm-i sm' + (U.showDone ? ' up' : ''))}</button></header>${U.showDone ? `<ul class="rm-list">${g.done.map(row).join('')}</ul>` : ''}</section>` : ''}
  </div>`;
  if (focus) { const el = document.getElementById(focus); if (el) { el.focus(); if (el.setSelectionRange && el.type === 'text') { const l = el.value.length; el.setSelectionRange(l, l); } } }
  if (U.open) sheet();
  badge();
}

/* ---------- edit sheet ---------- */
function sheet(){
  closeSheet(true);
  const r = U.open; if (!r) return;
  const o = document.createElement('div'); o.className = 'rm-over'; o.id = 'rmOver';
  o.innerHTML = `<div class="rm-back" data-act="close"></div><form class="rm-sheet" role="dialog" aria-modal="true" aria-labelledby="rmSheetT" autocomplete="off">
    <div class="rm-sh-h"><h2 id="rmSheetT">${r.id ? 'Edit reminder' : 'New reminder'}</h2><button type="button" class="rm-x" data-act="close" aria-label="Close">${svg(IC.x)}</button></div>
    <label class="rm-f col"><span class="rm-lab">Reminder</span><input class="rm-in" id="rmEText" maxlength="200" value="${esc(r.text)}" required></label>
    <div class="rm-two"><label class="rm-f col"><span class="rm-lab">Date</span><input class="rm-in" type="date" id="rmEDue" value="${esc(r.due)}" required></label>
      <label class="rm-f col"><span class="rm-lab">Time</span><input class="rm-in" type="time" id="rmETime" value="${esc(r.time || '')}"></label></div>
    <label class="rm-f col"><span class="rm-lab">Repeat</span>${repSel(r.repeat || 'none', 'rmERep')}</label>
    <div class="rm-f col"><span class="rm-lab">Tell me</span>${chips((r.alerts || [0]).map(Number), 'elead')}</div>
    <label class="rm-f col"><span class="rm-lab">Note</span><input class="rm-in" id="rmENote" maxlength="300" value="${esc(r.note || '')}" placeholder="Optional"></label>
    ${r.by === 'claude' ? `<p class="rm-s">${svg(IC.spark, 'rm-i sm')}Claude added this one.</p>` : ''}
    <div class="rm-sh-f"><button type="button" class="rm-btn danger" data-act="del">Delete</button><span></span><button type="button" class="rm-btn" data-act="close">Cancel</button><button type="submit" class="rm-btn on">Save</button></div>
  </form>`;
  document.body.appendChild(o); document.documentElement.classList.add('rm-lock');
  o.addEventListener('click', onSheetClick); o.querySelector('form').addEventListener('submit', onSheetSave);
  o.addEventListener('keydown', e => { if (e.key === 'Escape') { U.open = null; closeSheet(); } });
  setTimeout(() => { const i = document.getElementById('rmEText'); if (i && !i.value) i.focus(); else if (o.querySelector('.rm-x')) o.querySelector('.rm-x').focus(); }, 30);
}
function closeSheet(quiet){ const o = document.getElementById('rmOver'); if (o) o.remove(); document.documentElement.classList.remove('rm-lock'); if (!quiet) draw(); }
function onSheetClick(e){
  const b = e.target.closest('[data-act],[data-elead]'); if (!b) return;
  if (b.dataset.elead !== undefined) { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); return; }
  if (b.dataset.act === 'close') { U.open = null; closeSheet(); }
  if (b.dataset.act === 'del') { const r = R.get(U.open.id); U.open = null; closeSheet(true); if (r) { R.remove(r.id); toast(`Deleted “${r.text}”`, r); } draw(); }
}
function readLeads(scope, attr){ const v = [...scope.querySelectorAll(`[data-${attr}][aria-pressed="true"]`)].map(b => +b.dataset[attr === 'lead' ? 'lead' : 'elead']); return v.length ? v.sort((a, b) => b - a) : [0]; }
function onSheetSave(e){
  e.preventDefault(); const o = document.getElementById('rmOver'), r = R.get(U.open.id); if (!r) { U.open = null; closeSheet(); return; }
  const text = o.querySelector('#rmEText').value.trim(), due = o.querySelector('#rmEDue').value; if (!text || !due) return;
  const next = { ...r, text, due, time: o.querySelector('#rmETime').value || '', repeat: o.querySelector('#rmERep').value, alerts: readLeads(o, 'elead'), note: o.querySelector('#rmENote').value.trim() };
  if (next.due !== r.due) next.sent = [];
  R.put(next); U.open = null; closeSheet();
}

/* ---------- actions ---------- */
function add(){
  const d = U.draft, text = (root.querySelector('#rmText').value || '').trim(); if (!text) { root.querySelector('#rmText').focus(); return; }
  const due = root.querySelector('#rmDue').value || R.today();
  const it = { id: R.genId(), text, due, time: root.querySelector('#rmTime').value || '', repeat: U.more ? root.querySelector('#rmRep').value : d.repeat,
    alerts: U.more ? readLeads(root, 'lead') : d.alerts, note: U.more ? root.querySelector('#rmNote').value.trim() : d.note,
    done: false, doneAt: null, by: 'eli', created: Date.now(), sent: [] };
  R.put(it); U.draft = { text: '', due: '', time: '', repeat: 'none', alerts: [0], note: '' }; U.more = false; draw();
  const w = dayWord(it.due); toast(`Added for ${/^(Today|Tomorrow|Yesterday)$/.test(w) ? w.toLowerCase() : w}${it.time ? ' at ' + timeWord(it.time) : ''}`);
  const i = root.querySelector('#rmText'); if (i) i.focus();
}
function complete(id){
  const r = R.get(id); if (!r) return; const before = { ...r };
  if (r.repeat && r.repeat !== 'none') {
    const nd = R.advance(r); R.put({ ...r, due: nd, lastDone: new Date().toISOString(), sent: [] });
    toast(`Next one: ${dayWord(nd)}`, before);
  } else { R.put({ ...r, done: true, doneAt: new Date().toISOString() }); toast(`Done: ${r.text}`, before); }
  draw();
}
function toast(msg, undo){
  let t = document.getElementById('rmToast'); if (!t) { t = document.createElement('div'); t.id = 'rmToast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  lastUndo = undo || null;
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ''}`; t.className = 'show';
  const b = t.querySelector('button'); if (b) b.onclick = () => { if (lastUndo) { const { updated, ...prev } = lastUndo; R.put({ ...prev, deleted: false }); lastUndo = null; draw(); } t.className = ''; };
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, 6000);
}
function onClick(e){
  const lead = e.target.closest('[data-lead]'); if (lead) { lead.setAttribute('aria-pressed', lead.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); U.draft.alerts = readLeads(root, 'lead'); return; }
  const b = e.target.closest('[data-act]'); if (!b) return; const li = b.closest('.rm-row'), id = li && li.dataset.id;
  const a = b.dataset.act;
  if (a === 'more') { keepDraft(); U.more = !U.more; draw(); }
  else if (a === 'fold') { U.showDone = !U.showDone; draw(); }
  else if (a === 'done' && id) { li.classList.add('ticking'); setTimeout(() => complete(id), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260); }
  else if (a === 'undo' && id) { const r = R.get(id); if (r) R.put({ ...r, done: false, doneAt: null }); draw(); }
  else if (a === 'edit' && id) { U.open = R.get(id); sheet(); }
}
function keepDraft(){
  const g = s => { const el = root.querySelector(s); return el ? el.value : null; };
  const d = U.draft; d.text = g('#rmText') ?? d.text; d.due = g('#rmDue') ?? d.due; d.time = g('#rmTime') ?? d.time;
  if (U.more) { d.repeat = g('#rmRep') ?? d.repeat; d.note = g('#rmNote') ?? d.note; d.alerts = readLeads(root, 'lead'); }
}
function mount(p){
  root = p; p.innerHTML = '';
  p.addEventListener('click', onClick);
  p.addEventListener('submit', e => { if (e.target.closest('.rm-add')) { e.preventDefault(); add(); } });
  p.addEventListener('input', e => { if (e.target.closest('.rm-add')) keepDraft(); });
}

/* ---------- nav count ---------- */
function badge(){
  const el = document.getElementById('navRem'); if (!el) return;
  const t = R.today(), n = R.all().filter(r => !r.done && r.due <= t).length;
  el.textContent = n ? `${n} due` : '';
  document.querySelectorAll('.tabbar button[data-tab="reminders"] .tb-dot').forEach(d => d.classList.toggle('rm-dot', n > 0));
}

R.on(why => {
  if (shown && (why === 'remote' || why === 'status')) {
    if (why === 'status') { const s = root && root.querySelector('.rm-sync'); if (s) { s.dataset.s = R.status(); s.innerHTML = `<i></i>${esc(statusWord())}`; } }
    else if (!root.contains(document.activeElement) || document.activeElement === document.body) draw();
    else { keepDraft(); draw(); }
  }
  badge();
});
setInterval(() => { badge(); if (shown && !document.getElementById('rmOver') && !(root && root.contains(document.activeElement) && document.activeElement.tagName === 'INPUT')) draw(); }, 60000);
badge();
window.renderReminders = p => { if (root !== p) mount(p); shown = true; document.documentElement.classList.add('dh-rem'); draw(); };
window.leaveReminders = () => { if (!shown) return; shown = false; U.open = null; closeSheet(true); document.documentElement.classList.remove('dh-rem'); };
})();
