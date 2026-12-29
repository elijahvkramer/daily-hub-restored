/* Reminders tab, part 2: the screen. Four views:
   Radar     what needs a thought now: Claude's suggestions, credits about to lapse, rhythms that are due, to-dos sitting still
   Reminders the dated list (add, check off, edit), shared with Claude
   Rhythms   soft "it's been a while" habits (flowers, date night, filters...), each with its own pace
   Credits   Amex statement credits by period, marked used or skipped
   The Radar rules match scripts/reminders.py radar(), which the timed check uses to message Eli. */
(() => {
'use strict';
const R = window.DHRem;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const MS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const REPEAT = [['none', 'Does not repeat'], ['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month'], ['yearly', 'Every year']];
const LEADS = [[0, 'On the day'], [1, '1 day before'], [3, '3 days before'], [7, '1 week before'], [14, '2 weeks before'], [21, '3 weeks before']];
const CATS = [['love', 'Brooklyn'], ['home', 'Home'], ['car', 'Car'], ['dog', 'Dog'], ['health', 'Health'], ['money', 'Money'], ['work', 'Work'], ['other', 'Other']];
const PERK_SHOW = { monthly: 7, quarterly: 21, semiannual: 30, annual: 45 };
const STALE = { urgent: 7, chill: 21 };
const PERIOD_WORD = { monthly: 'a month', quarterly: 'a quarter', semiannual: 'every 6 months', annual: 'a year' };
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
  chev: 'M8 10l4 4 4-4',
  radar: 'M12 12l6-6M12 4a8 8 0 1 0 8 8M12 8a4 4 0 1 0 4 4',
  card: 'M3.5 6.5h17v11h-17zM3.5 10h17M7 14.5h4',
  list: 'M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01',
  stack: 'M8 4.5h11v12H8zM5 8v11.5h11',
  love: 'M12 20C6 15.5 3.5 12.5 3.5 9A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8.5 2c0 3.5-2.5 6.5-8.5 11z',
  home: 'M4 11.5 12 5l8 6.5M6 10v9h12v-9M10 19v-5h4v5',
  car: 'M4 16v-3.5L6 7.5h12l2 5V16zM4 12.5h16M7 16v2M17 16v2',
  dog: 'M12 12.5c-3 0-5.5 2.6-5.5 4.9 0 1.5 1.1 2.4 2.5 2.4 1.1 0 1.9-.6 3-.6s1.9.6 3 .6c1.4 0 2.5-.9 2.5-2.4 0-2.3-2.5-4.9-5.5-4.9zM5 12.6a1.5 1.9 0 1 0 0-3.8 1.5 1.9 0 0 0 0 3.8zM9.2 8.4a1.5 1.9 0 1 0 0-3.8 1.5 1.9 0 0 0 0 3.8zM14.8 8.4a1.5 1.9 0 1 0 0-3.8 1.5 1.9 0 0 0 0 3.8zM19 12.6a1.5 1.9 0 1 0 0-3.8 1.5 1.9 0 0 0 0 3.8z',
  health: 'M12 5v14M5 12h14M8.5 3.5h7v5h5v7h-5v5h-7v-5h-5v-7h5z',
  money: 'M4 7h16v10H4zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM7 12h.01M17 12h.01',
  work: 'M4 8h16v11H4zM9 8V5.5h6V8M4 13h16',
  other: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM8.5 12h.01M12 12h.01M15.5 12h.01',
  todo: 'M5 6.5l1.5 1.5L9 5.5M5 12.5l1.5 1.5L9 11.5M5 18.5l1.5 1.5L9 17.5M12 7h7M12 13h7M12 19h7'
};
const U = { view: localStorage.getItem('dh-rem-view') || 'radar', open: null, more: false, showDone: false, rhAdd: false, rhEdit: null,
  draft: { text: '', due: '', time: '', repeat: 'none', alerts: [0], note: '' } };
let root = null, shown = false, toastT = 0, lastUndo = null;

/* ---------- words ---------- */
const parts = s => { const [y, m, d] = s.split('-').map(Number); return { y, m, d, w: new Date(Date.UTC(y, m - 1, d)).getUTCDay() }; };
function dayWord(s){
  const t = R.today(); if (s === t) return 'Today'; if (s === R.addDays(t, 1)) return 'Tomorrow'; if (s === R.addDays(t, -1)) return 'Yesterday';
  const p = parts(s), yr = p.y !== +t.slice(0, 4) ? `, ${p.y}` : '';
  return `${WD[p.w]}, ${MS[p.m - 1]} ${p.d}${yr}`;
}
const lower = w => /^(Today|Tomorrow|Yesterday)$/.test(w) ? w.toLowerCase() : w;
const timeWord = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${(h % 12) || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const repWord = r => ({ daily: 'Every day', weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' }[r] || '');
function leadWord(a){
  const x = (a || []).map(Number).filter(n => n > 0).sort((p, q) => q - p); if (!x.length) return '';
  return 'Heads-up ' + x.map(n => n % 7 === 0 ? `${n / 7} wk` : `${n} d`).join(', ') + ' before';
}
const everyWord = n => n % 365 === 0 ? (n === 365 ? 'every year' : `every ${n / 365} years`) : n % 30 === 0 ? (n === 30 ? 'every month' : `every ${n / 30} months`) : n % 7 === 0 ? (n === 7 ? 'every week' : `every ${n / 7} weeks`) : `every ${n} days`;
const money = n => '$' + (Number.isInteger(+n) ? (+n).toLocaleString('en-US') : (+n).toFixed(2));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ---------- the radar (same rules as scripts/reminders.py) ---------- */
function rhythmState(r, t){
  if (r.on === false) return null;
  const every = +r.every || 30, last = r.last || '';
  const due = last ? R.addDays(last, every) : t;
  const snoozed = r.snoozeTo && r.snoozeTo > t;
  const soon = Math.max(1, Math.round(every * 0.15));
  const late = R.daysBetween(due, t), since = last ? R.daysBetween(last, t) : null;
  return { due, late, since, every, snoozed, show: !snoozed && late >= -soon, pct: last ? Math.max(0, Math.min(1, since / every)) : 1 };
}
function perkState(p, t){
  const per = R.period(p.period || 'monthly', t), used = !!(p.used && p.used[per.key]), skip = !!(p.skip && p.skip[per.key]);
  const left = R.daysBetween(t, per.end), len = R.daysBetween(per.start, per.end) + 1;
  return { ...per, used, skip, left, pct: 1 - (left + 1) / len, show: p.on !== false && !used && !skip && left <= (PERK_SHOW[p.period] || 7) };
}
function staleTodos(t){
  const snooze = Object.fromEntries(R.list('todo').map(s => [s.id, s]));
  /* a to-do with its own open reminder is covered by that reminder (same rule in scripts/reminders.py radar) */
  const linked = new Set(R.all().filter(r => r.link && r.link.t === 'todo' && !r.done).map(r => r.link.id));
  return R.todos().filter(td => !linked.has(td.id)).map(td => {
    const s = snooze[td.id] || {}, born = R.todoBorn(td.id), age = born ? R.daysBetween(born, t) : null;
    const lateDue = td.due && td.due < t;
    const stale = lateDue || (age !== null && age >= (STALE[td.kind] || 21));
    return { ...td, age, lateDue, show: stale && !(s.snoozeTo && s.snoozeTo > t) };
  }).filter(x => x.show).sort((a, b) => (b.age || 0) - (a.age || 0));
}
function radar(){
  const t = R.today();
  const smart = R.list('smart').filter(s => !['done', 'dismissed'].includes(s.state || 'new') && !(s.state === 'snoozed' && s.snoozeTo > t) && !(s.on && s.on > t) && !(s.until && s.until < t))
    .sort((a, b) => String(a.on || '').localeCompare(String(b.on || '')));
  const perks = R.list('perks').map(p => ({ p, s: perkState(p, t) })).filter(x => x.s.show).sort((a, b) => a.s.left - b.s.left || b.p.amount - a.p.amount);
  const rhythms = R.list('rhythms').map(r => ({ r, s: rhythmState(r, t) })).filter(x => x.s && x.s.show).sort((a, b) => b.s.late / b.s.every - a.s.late / a.s.every);
  const dated = R.all().filter(r => !r.done && r.due <= t).sort((a, b) => a.due.localeCompare(b.due));
  return { smart, perks, rhythms, todos: staleTodos(t), dated };
}
function radarCount(){ const r = radar(); return r.smart.length + r.perks.length + r.rhythms.filter(x => x.s.late >= 0).length + r.todos.length + r.dated.length; }

/* ---------- shared bits ---------- */
const btn = (act, label, cls = '', extra = '') => `<button type="button" class="rm-btn sm ${cls}" data-act="${act}" ${extra}>${label}</button>`;
function head(){
  const r = radar(), n = r.smart.length + r.perks.length + r.dated.length + r.rhythms.filter(x => x.s.late >= 0).length;
  const sub = n ? `${plural(n, 'thing')} worth a look today` : 'Nothing needs you right now';
  const tabs = [['radar', 'Radar', IC.radar], ['list', 'Reminders', IC.list], ['rhythms', 'Rhythms', IC.rep], ['perks', 'Credits', IC.card]];
  return `<div class="rm-head"><div><h1>Reminders</h1><p class="rm-st">${esc(sub)}</p></div><span class="rm-sync" data-s="${esc(R.status())}"><i></i>${esc(statusWord())}</span>
    <nav class="rm-tabs" aria-label="Reminders views">${tabs.map(([k, l, ic]) => `<button type="button" data-view="${k}"${U.view === k ? ' aria-current="page"' : ''}>${svg(ic, 'rm-i sm')}${l}</button>`).join('')}</nav></div>`;
}
function statusWord(){
  const s = R.status();
  return s === 'saving' ? 'Saving…' : s === 'device' ? 'Saved on this device, syncs when online' : s === 'refused' ? 'Sync was refused' : 'Synced';
}

/* ---------- Radar view ---------- */
function vRadar(){
  const r = radar(), t = R.today();
  const card = (key, title, icon, body, hint) => body ? `<section class="rm-card rm-sec rm-r-${key}"><header>${svg(icon, 'rm-i hd')}<h2>${title}</h2>${hint ? `<span class="rm-hint">${hint}</span>` : ''}</header><ul class="rm-list">${body}</ul></section>` : '';
  const nudge = (data, icon, title, why, actions, tone = '') => `<li class="rm-nudge ${tone}" ${data}><span class="rm-ndot">${svg(icon, 'rm-i sm')}</span><div class="rm-nb"><span class="rm-t">${esc(title)}</span>${why ? `<span class="rm-n">${esc(why)}</span>` : ''}</div><div class="rm-acts">${actions}</div></li>`;
  const smart = r.smart.map(s => nudge(`data-g="smart" data-id="${esc(s.id)}"`, IC.spark, s.text, s.why,
    btn('s-done', 'Done', 'on') + (s.link && s.link.t === 'tx' ? btn('s-budget', 'Open in Budget') : '') + btn('s-remind', 'Remind me') + btn('s-todo', 'Add to to-dos') + btn('s-later', 'Later') + btn('s-dismiss', 'Not useful', 'ghost'), 'cl')).join('');
  const dated = r.dated.map(d => nudge(`data-g="items" data-id="${esc(d.id)}"`, IC.bell, d.text,
    `${d.due < t ? 'Was due ' + lower(dayWord(d.due)) : 'Due today'}${d.time ? ' at ' + timeWord(d.time) : ''}`, btn('done', 'Done', 'on') + btn('edit', 'Edit'), d.due < t ? 'late' : '')).join('');
  const perkTotal = r.perks.reduce((n, x) => n + (+x.p.amount || 0), 0);
  const perks = r.perks.map(({ p, s }) => nudge(`data-g="perks" data-id="${esc(p.id)}"`, IC.card, `${p.card} ${p.name}: ${money(p.amount)}`,
    `${s.left === 0 ? 'Last day to use it' : plural(s.left, 'day') + ' left'}. ${p.note || ''}`, btn('p-used', 'Used it', 'on') + btn('p-skip', 'Skip this time'), s.left <= 3 ? 'late' : '')).join('');
  const rh = r.rhythms.map(({ r: x, s }) => nudge(`data-g="rhythms" data-id="${esc(x.id)}"`, IC[x.cat] || IC.other, x.text,
    (x.guess || s.since === null ? 'No date logged yet. Tap "Did it" once you have, and it keeps time from there.' : s.late > 0 ? `It's been ${s.since} days, ${plural(s.late, 'day')} past your ${everyWord(s.every)}.` : s.late === 0 ? `It's been ${s.since} days, right on your ${everyWord(s.every)}.` : `Coming up in ${plural(-s.late, 'day')} (${everyWord(s.every)}).`) + (x.note ? ' ' + x.note : ''),
    btn('r-did', 'Did it', 'on') + btn('r-snooze', 'In 3 days'), s.late > 0 ? 'warn' : s.late < 0 ? 'soft' : '')).join('');
  const td = r.todos.slice(0, 6).map(x => nudge(`data-g="todo" data-id="${esc(x.id)}"`, IC.todo, x.text,
    x.lateDue ? `It was due ${lower(dayWord(x.due))}.` : `On your ${x.list === 'work' ? 'work' : 'personal'} list for ${x.age} days.`, btn('t-still', 'Still on it') + btn('t-tmrw', 'Remind me tomorrow'))).join('');
  const any = smart || dated || perks || rh || td;
  return (any ? '' : `<section class="rm-card rm-empty">${svg(IC.radar, 'rm-i xl')}<h2>Radar is clear</h2><p>Claude looks at your calendar, to-dos, card credits and rhythms through the day. When something is worth a thought, it shows up here and Claude messages you.</p></section>`)
    + card('smart', 'Claude noticed', IC.spark, smart, 'From your calendar, mail and list')
    + card('dated', 'Due now', IC.bell, dated)
    + card('perks', 'Credits running out', IC.card, perks, perkTotal ? `${money(perkTotal)} unused` : '')
    + card('rhythms', 'Been a while', IC.rep, rh)
    + card('todos', 'Sitting on your list', IC.todo, td, r.todos.length > 6 ? `${r.todos.length} in all` : '')
    + `<p class="rm-foot on-sky">${svg(IC.spark, 'rm-i sm')}Claude checks this at 7:44 AM, 11:44 AM and 4:44 PM and messages you about what matters. "Not useful" teaches it what to skip.</p>`;
}

/* ---------- Reminders view (dated list) ---------- */
function groups(){
  const t = R.today(), all = R.all(), open = all.filter(r => !r.done);
  const by = (a, b) => a.due.localeCompare(b.due) || (a.time || '99').localeCompare(b.time || '99') || (a.created || 0) - (b.created || 0);
  const g = { over: [], today: [], week: [], later: [] };
  for (const r of open) { if (r.due < t) g.over.push(r); else if (r.due === t) g.today.push(r); else if (r.due <= R.addDays(t, 7)) g.week.push(r); else g.later.push(r); }
  Object.values(g).forEach(a => a.sort(by));
  const done = all.filter(r => r.done).sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || ''))).slice(0, 30);
  return { ...g, done };
}
function row(r){
  const meta = [r.due < R.today() && !r.done ? `<b class="rm-late">${esc(dayWord(r.due))}</b>` : esc(dayWord(r.due)), timeWord(r.time)].filter(Boolean).join(' · ');
  const extra = [r.repeat && r.repeat !== 'none' ? `<span class="rm-tag">${svg(IC.rep, 'rm-i sm')}${esc(repWord(r.repeat))}</span>` : '',
    leadWord(r.alerts) ? `<span class="rm-tag">${svg(IC.bell, 'rm-i sm')}${esc(leadWord(r.alerts))}</span>` : '',
    r.link && r.link.t === 'todo' ? `<span class="rm-tag rm-ln">${svg(IC.todo, 'rm-i sm')}On your to-do list</span>` : r.link && r.link.t === 'bill' ? `<span class="rm-tag rm-ln">${svg(IC.card, 'rm-i sm')}From Budget</span>` :
    r.by === 'claude' ? `<span class="rm-tag rm-cl">${svg(IC.spark, 'rm-i sm')}Added by Claude</span>` : ''].join('');
  return `<li class="rm-row${r.done ? ' is-done' : ''}" data-g="items" data-id="${esc(r.id)}">
    <button type="button" class="rm-chk" data-act="${r.done ? 'undo' : 'done'}" aria-label="${r.done ? 'Mark not done' : 'Mark done'}: ${esc(r.text)}">${svg(IC.tick, 'rm-i tk')}</button>
    <button type="button" class="rm-body" data-act="edit" aria-label="Edit ${esc(r.text)}">
      <span class="rm-t">${esc(r.text)}</span>
      <span class="rm-m">${meta}${extra ? `<span class="rm-tags">${extra}</span>` : ''}</span>
      ${r.note ? `<span class="rm-n">${esc(r.note)}</span>` : ''}
    </button></li>`;
}
function section(key, title, list){
  if (!list.length) return '';
  return `<section class="rm-card rm-sec rm-${key}"><header><h2>${title}</h2><span class="rm-count">${list.length}</span></header><ul class="rm-list">${list.map(row).join('')}</ul></section>`;
}
function chips(sel, name){
  return `<div class="rm-chips" role="group" aria-label="Heads-up">${LEADS.map(([n, l]) => `<button type="button" class="rm-chip" data-${name}="${n}" aria-pressed="${sel.includes(n)}">${l}</button>`).join('')}</div>`;
}
const repSel = (v, id) => `<select class="rm-in" id="${id}">${REPEAT.map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
function vList(){
  const g = groups(), d = U.draft;
  if (!d.due) d.due = R.today();
  const empty = !g.over.length && !g.today.length && !g.week.length && !g.later.length;
  return `<form class="rm-card rm-add" autocomplete="off">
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
      <p class="rm-foot">${svg(IC.spark, 'rm-i sm')}Claude messages you when these are due. You can also just tell Claude, and it lands here.</p>
    </form>
    ${empty ? `<section class="rm-card rm-empty">${svg(IC.bell, 'rm-i xl')}<h2>No dated reminders</h2><p>Add one above, or tell Claude something like "remind me to book date night Friday".</p></section>` : ''}
    ${section('past', 'Past due', g.over)}
    ${section('today', 'Today', g.today)}
    ${section('week', 'Next 7 days', g.week)}
    ${section('later', 'Later', g.later)}
    ${g.done.length ? `<section class="rm-card rm-sec rm-done"><header><button type="button" class="rm-fold" data-act="fold" aria-expanded="${U.showDone}"><h2>Done</h2><span class="rm-count">${g.done.length}</span>${svg(IC.chev, 'rm-i sm' + (U.showDone ? ' up' : ''))}</button></header>${U.showDone ? `<ul class="rm-list">${g.done.map(row).join('')}</ul>` : ''}</section>` : ''}`;
}

/* ---------- Rhythms view ---------- */
function vRhythms(){
  const t = R.today(), all = R.list('rhythms');
  const by = Object.fromEntries(CATS.map(([k]) => [k, []]));
  for (const r of all) (by[r.cat] || by.other).push(r);
  const item = r => {
    const s = rhythmState({ ...r, on: true }, t), off = r.on === false;
    const status = off ? 'Paused' : r.guess || !r.last ? 'Not logged yet' : s.late > 0 ? `${plural(s.late, 'day')} past due` : s.late === 0 ? 'Due today' : `Next ${lower(dayWord(s.due))}`;
    const editing = U.rhEdit === r.id;
    return `<li class="rm-rh${off ? ' is-off' : ''}${!off && s.late > 0 ? ' is-late' : ''}" data-g="rhythms" data-id="${esc(r.id)}">
      <div class="rm-rh-top"><span class="rm-ndot">${svg(IC[r.cat] || IC.other, 'rm-i sm')}</span>
        <div class="rm-nb"><span class="rm-t">${esc(r.text)}</span><span class="rm-n">${esc(everyWord(+r.every))} · ${esc(status)}${r.last && !r.guess ? ` · last ${esc(lower(dayWord(r.last)))}` : ''}</span></div>
        <div class="rm-acts">${off ? '' : btn('r-did', 'Did it', 'on')}${btn('r-edit', editing ? 'Close' : 'Edit', 'ghost')}</div></div>
      <div class="rm-bar" aria-hidden="true"><i style="width:${off ? 0 : Math.round((r.guess ? 0 : s.pct) * 100)}%"></i></div>
      ${editing ? `<form class="rm-rh-ed" data-id="${esc(r.id)}"><label class="rm-f col"><span class="rm-lab">What</span><input class="rm-in" name="text" maxlength="120" value="${esc(r.text)}"></label>
        <div class="rm-two"><label class="rm-f col"><span class="rm-lab">Every (days)</span><input class="rm-in" name="every" type="number" min="1" max="1095" value="${esc(r.every)}"></label>
        <label class="rm-f col"><span class="rm-lab">Last done</span><input class="rm-in" name="last" type="date" value="${esc(r.guess ? '' : r.last || '')}"></label></div>
        <label class="rm-f col"><span class="rm-lab">Note</span><input class="rm-in" name="note" maxlength="200" value="${esc(r.note || '')}"></label>
        <div class="rm-sh-f"><button type="button" class="rm-btn danger" data-act="r-del">Delete</button><button type="button" class="rm-btn" data-act="r-toggle">${off ? 'Turn on' : 'Pause'}</button><span></span><button type="submit" class="rm-btn on">Save</button></div></form>` : ''}
    </li>`;
  };
  const sections = CATS.map(([k, l]) => by[k].length ? `<section class="rm-card rm-sec"><header>${svg(IC[k], 'rm-i hd')}<h2>${l}</h2><span class="rm-count">${by[k].length}</span></header><ul class="rm-list">${by[k].sort((a, b) => (a.on === false) - (b.on === false) || (+a.every) - (+b.every)).map(item).join('')}</ul></section>` : '').join('');
  return `<section class="rm-card rm-intro"><p>Rhythms are the things with no due date that still matter: flowers, a card, a date night, filters and checkups. Set how often you want each one, tap "Did it" when you do, and it nudges you once it's been a while.</p>
    ${U.rhAdd ? `<form class="rm-rh-new" autocomplete="off"><div class="rm-two"><label class="rm-f col"><span class="rm-lab">What</span><input class="rm-in" name="text" maxlength="120" placeholder="Call Grandma" required></label>
      <label class="rm-f col"><span class="rm-lab">Every (days)</span><input class="rm-in" name="every" type="number" min="1" max="1095" value="30" required></label></div>
      <div class="rm-two"><label class="rm-f col"><span class="rm-lab">Kind</span><select class="rm-in" name="cat">${CATS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="rm-f col"><span class="rm-lab">Last done (optional)</span><input class="rm-in" name="last" type="date"></label></div>
      <div class="rm-sh-f"><span></span><button type="button" class="rm-btn" data-act="rh-add">Cancel</button><button type="submit" class="rm-btn on">Add rhythm</button></div></form>`
      : `<button type="button" class="rm-btn on" data-act="rh-add">${svg(IC.plus, 'rm-i sm')}New rhythm</button>`}</section>` + sections;
}

/* ---------- Credits view ---------- */
/* Platinum Uber Cash is $15 a month and $35 in December. */
const perkAmt = (p, key) => (p.decAmount != null || p.id === 'plat_uber') && /-12$/.test(key || '') ? +(p.decAmount != null ? p.decAmount : 35) : (+p.amount || 0);
function vPerks(){
  const t = R.today(), all = R.list('perks'), yr = t.slice(0, 4);
  const usedYear = all.reduce((n, p) => n + Object.keys(p.used || {}).filter(k => p.used[k] && k.slice(0, 4) === yr).reduce((m, k) => m + perkAmt(p, k), 0), 0);
  const cards = [...new Set(all.map(p => p.card))].sort();
  const open = all.filter(p => p.on !== false).map(p => ({ p, s: perkState(p, t) })).filter(x => !x.s.used && !x.s.skip);
  const openSum = open.reduce((n, x) => n + perkAmt(x.p, x.s.key), 0);
  const item = p => {
    const s = perkState(p, t), off = p.on === false;
    const seen = p.seenOn && p.seenOn[s.key];
    const state = off ? 'Not tracking' : s.used ? (seen ? `Used, seen on your statement ${new Date(seen + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : 'Used this period') : s.skip ? 'Skipped this period' : s.left === 0 ? 'Last day' : `${plural(s.left, 'day')} left`;
    return `<li class="rm-pk${off ? ' is-off' : ''}${s.used ? ' is-used' : ''}" data-g="perks" data-id="${esc(p.id)}">
      <div class="rm-rh-top"><span class="rm-amt">${money(perkAmt(p, s.key))}</span>
        <div class="rm-nb"><span class="rm-t">${esc(p.name)}</span><span class="rm-n">${esc(PERIOD_WORD[p.period] || p.period)} · ${esc(state)}${p.note ? ' · ' + esc(p.note) : ''}</span></div>
        <div class="rm-acts">${off ? btn('p-on', 'Track it') : (s.used || s.skip) ? btn('p-reopen', 'Undo', 'ghost') : btn('p-used', 'Used it', 'on') + btn('p-skip', 'Skip')}${off ? '' : btn('p-off', 'Stop tracking', 'ghost')}</div></div>
      ${off ? '' : `<div class="rm-bar ${s.used ? 'ok' : ''}" aria-hidden="true"><i style="width:${Math.round((s.used ? 1 : s.pct) * 100)}%"></i></div>`}</li>`;
  };
  return `<section class="rm-card rm-total" style="display:grid;gap:2px;justify-items:start"><span style="color:var(--muted);font-size:13px;letter-spacing:.02em">Credits used in ${yr}</span><b style="font:600 40px/1.1 var(--disp, var(--dh-font));font-variant-numeric:tabular-nums;color:var(--ink)">${money(usedYear)}</b></section>`
    + `<section class="rm-card rm-intro"><p><b>${money(openSum)}</b> in credits is still open this period across ${plural(open.length, 'credit')}. Mark each one used or skipped, and Claude stops asking until it resets. The list is as American Express showed it on Dec 22, 2026. Some need you to enroll first in the Amex app.</p></section>`
    + cards.map(c => `<section class="rm-card rm-sec"><header>${svg(IC.card, 'rm-i hd')}<h2>${esc(c)}</h2></header><ul class="rm-list">${all.filter(p => p.card === c).sort((a, b) => (a.on === false) - (b.on === false) || ['monthly', 'quarterly', 'semiannual', 'annual'].indexOf(a.period) - ['monthly', 'quarterly', 'semiannual', 'annual'].indexOf(b.period)).map(item).join('')}</ul></section>`).join('');
}

/* ---------- draw ---------- */
function draw(){
  if (!root) return;
  const focus = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : '';
  const body = U.view === 'list' ? vList() : U.view === 'rhythms' ? vRhythms() : U.view === 'perks' ? vPerks() : vRadar();
  root.innerHTML = `<div class="rm-app">${head()}${body}</div>`;
  if (focus) { const el = document.getElementById(focus); if (el) { el.focus(); if (el.setSelectionRange && el.type === 'text') { const l = el.value.length; el.setSelectionRange(l, l); } } }
  if (U.open) sheet();
  badge();
}

/* ---------- edit sheet (dated reminders) ---------- */
function sheet(){
  closeSheet(true);
  const r = U.open; if (!r) return;
  const o = document.createElement('div'); o.className = 'rm-over'; o.id = 'rmOver';
  o.innerHTML = `<div class="rm-back" data-act="close"></div><form class="rm-sheet" role="dialog" aria-modal="true" aria-labelledby="rmSheetT" autocomplete="off">
    <div class="rm-sh-h"><h2 id="rmSheetT">${r.isNew ? 'New reminder' : 'Edit reminder'}</h2><button type="button" class="rm-x" data-act="close" aria-label="Close">${svg(IC.x)}</button></div>
    <label class="rm-f col"><span class="rm-lab">Reminder</span><input class="rm-in" id="rmEText" maxlength="200" value="${esc(r.text)}" required></label>
    <div class="rm-two"><label class="rm-f col"><span class="rm-lab">Date</span><input class="rm-in" type="date" id="rmEDue" value="${esc(r.due)}" required></label>
      <label class="rm-f col"><span class="rm-lab">Time</span><input class="rm-in" type="time" id="rmETime" value="${esc(r.time || '')}"></label></div>
    <label class="rm-f col"><span class="rm-lab">Repeat</span>${repSel(r.repeat || 'none', 'rmERep')}</label>
    <div class="rm-f col"><span class="rm-lab">Tell me</span>${chips((r.alerts || [0]).map(Number), 'elead')}</div>
    <label class="rm-f col"><span class="rm-lab">Note</span><input class="rm-in" id="rmENote" maxlength="300" value="${esc(r.note || '')}" placeholder="Optional"></label>
    ${r.by === 'claude' ? `<p class="rm-s">${svg(IC.spark, 'rm-i sm')}Claude added this one.</p>` : ''}
    <div class="rm-sh-f">${r.isNew ? '' : '<button type="button" class="rm-btn danger" data-act="del">Delete</button>'}<span></span><button type="button" class="rm-btn" data-act="close">Cancel</button><button type="submit" class="rm-btn on">Save</button></div>
  </form>`;
  document.body.appendChild(o); document.documentElement.classList.add('rm-lock');
  o.addEventListener('click', onSheetClick); o.querySelector('form').addEventListener('submit', onSheetSave);
  o.addEventListener('keydown', e => { if (e.key === 'Escape') { U.open = null; closeSheet(); } });
  setTimeout(() => { const i = document.getElementById('rmEText'); if (i) i.focus(); }, 30);
}
function closeSheet(quiet){ const o = document.getElementById('rmOver'); if (o) o.remove(); document.documentElement.classList.remove('rm-lock'); if (!quiet) draw(); }
function onSheetClick(e){
  const b = e.target.closest('[data-act],[data-elead]'); if (!b) return;
  if (b.dataset.elead !== undefined) { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); return; }
  if (b.dataset.act === 'close') { U.open = null; closeSheet(); }
  if (b.dataset.act === 'del') { const r = R.get(U.open.id); U.open = null; closeSheet(true); if (r) { R.remove(r.id); toast(`Deleted “${r.text}”`, ['items', r]); } draw(); }
}
function readLeads(scope, attr){ const v = [...scope.querySelectorAll(`[data-${attr}][aria-pressed="true"]`)].map(b => +b.getAttribute('data-' + attr)); return v.length ? v.sort((a, b) => b - a) : [0]; }
function onSheetSave(e){
  e.preventDefault(); const o = document.getElementById('rmOver'), cur = U.open; if (!cur) return;
  const r = cur.isNew ? cur : R.get(cur.id); if (!r) { U.open = null; closeSheet(); return; }
  const text = o.querySelector('#rmEText').value.trim(), due = o.querySelector('#rmEDue').value; if (!text || !due) return;
  const next = { ...r, text, due, time: o.querySelector('#rmETime').value || '', repeat: o.querySelector('#rmERep').value, alerts: readLeads(o, 'elead'), note: o.querySelector('#rmENote').value.trim() };
  delete next.isNew; if (next.due !== r.due) next.sent = [];
  R.put(next); U.open = null; closeSheet();
  if (cur.isNew) toast(`Added for ${lower(dayWord(next.due))}${next.time ? ' at ' + timeWord(next.time) : ''}`);
}

/* ---------- actions ---------- */
function add(){
  const d = U.draft, text = (root.querySelector('#rmText').value || '').trim(); if (!text) { root.querySelector('#rmText').focus(); return; }
  const due = root.querySelector('#rmDue').value || R.today();
  const it = { id: R.genId(), text, due, time: root.querySelector('#rmTime').value || '', repeat: U.more ? root.querySelector('#rmRep').value : d.repeat,
    alerts: U.more ? readLeads(root, 'lead') : d.alerts, note: U.more ? root.querySelector('#rmNote').value.trim() : d.note,
    done: false, doneAt: null, by: 'eli', created: Date.now(), sent: [] };
  R.put(it); U.draft = { text: '', due: '', time: '', repeat: 'none', alerts: [0], note: '' }; U.more = false; draw();
  toast(`Added for ${lower(dayWord(it.due))}${it.time ? ' at ' + timeWord(it.time) : ''}`);
  const i = root.querySelector('#rmText'); if (i) i.focus();
}
function complete(id){
  const r = R.get(id); if (!r) return; const before = { ...r };
  if (r.repeat && r.repeat !== 'none') {
    const nd = R.advance(r); R.put({ ...r, due: nd, lastDone: new Date().toISOString(), sent: [] });
    toast(`Next one: ${dayWord(nd)}`, ['items', before]);
  } else { R.put({ ...r, done: true, doneAt: new Date().toISOString() }); toast(`Done: ${r.text}`, ['items', before]); }
  draw();
}
function toast(msg, undo){
  let t = document.getElementById('rmToast'); if (!t) { t = document.createElement('div'); t.id = 'rmToast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  lastUndo = undo || null;
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ''}`; t.className = 'show';
  const b = t.querySelector('button'); if (b) b.onclick = () => { if (lastUndo) { const [g, prev] = lastUndo; const { updated, ...rest } = prev; R.put(g, { ...rest, deleted: false }); lastUndo = null; draw(); } t.className = ''; };
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, 6000);
}
function act(a, g, id, el){
  const t = R.today();
  const keep = (grp, x) => toast(x, grp);
  if (g === 'smart') {
    const s = R.get(id, 'smart'); if (!s) return; const before = ['smart', s];
    if (a === 's-done') { R.put('smart', { ...s, state: 'done' }); keep(before, 'Nice. Marked done'); }
    if (a === 's-budget') { if (window.DHLink) window.DHLink.openBudgetTx(s.link.id); return; }
    if (a === 's-todo') { const api = window.__todosApi; if (!api || !api.isReady()) { toast('The to-do list is still loading. Try again in a moment.'); return; }
      api.add(s.text, 'urgent', 'personal'); R.put('smart', { ...s, state: 'done' }); keep(before, 'Added to your to-do list'); }
    if (a === 's-later') { R.put('smart', { ...s, state: 'snoozed', snoozeTo: R.addDays(t, 3) }); keep(before, 'Back on Radar in 3 days'); }
    if (a === 's-dismiss') { R.put('smart', { ...s, state: 'dismissed' }); keep(before, 'Got it. Claude will skip ideas like this'); }
    if (a === 's-remind') { U.open = { id: R.genId(), isNew: true, text: s.text, due: s.until && s.until > t ? R.addDays(t, 1) : R.addDays(t, 1), time: '09:00', repeat: 'none', alerts: [0], note: s.why || '', done: false, doneAt: null, by: 'eli', created: Date.now(), sent: [] };
      R.put('smart', { ...s, state: 'done' }); sheet(); return; }
  } else if (g === 'perks') {
    const p = R.get(id, 'perks'); if (!p) return; const per = R.period(p.period, t), before = ['perks', p];
    if (a === 'p-used') { R.put('perks', { ...p, used: { ...(p.used || {}), [per.key]: true } }); keep(before, `${p.name} marked used`); }
    if (a === 'p-skip') { R.put('perks', { ...p, skip: { ...(p.skip || {}), [per.key]: true } }); keep(before, `Skipping ${p.name} this time`); }
    if (a === 'p-reopen') { const u = { ...(p.used || {}) }, k = { ...(p.skip || {}) }; delete u[per.key]; delete k[per.key]; R.put('perks', { ...p, used: u, skip: k }); }
    if (a === 'p-off') { R.put('perks', { ...p, on: false }); keep(before, `Stopped tracking ${p.name}`); }
    if (a === 'p-on') R.put('perks', { ...p, on: true });
  } else if (g === 'rhythms') {
    const r = R.get(id, 'rhythms'); if (!r) return; const before = ['rhythms', r];
    if (a === 'r-did') { R.put('rhythms', { ...r, last: t, guess: false, snoozeTo: '' }); keep(before, `Logged. Next one ${lower(dayWord(R.addDays(t, +r.every)))}`); }
    if (a === 'r-snooze') { R.put('rhythms', { ...r, snoozeTo: R.addDays(t, 3) }); keep(before, 'Back in 3 days'); }
    if (a === 'r-edit') { U.rhEdit = U.rhEdit === id ? null : id; }
    if (a === 'r-toggle') { R.put('rhythms', { ...r, on: r.on === false }); }
    if (a === 'r-del') { R.remove(id, 'rhythms'); U.rhEdit = null; keep(before, `Deleted “${r.text}”`); }
  } else if (g === 'todo') {
    const td = R.todos().find(x => x.id === id); const cur = R.get(id, 'todo') || { id };
    if (a === 't-still') { R.put('todo', { ...cur, snoozeTo: R.addDays(t, 14) }); toast('Okay, quiet on that one for 2 weeks'); }
    if (a === 't-tmrw' && td) { R.put({ id: R.genId(), text: td.text, due: R.addDays(t, 1), time: '09:00', repeat: 'none', alerts: [0], note: 'From your to-do list', done: false, doneAt: null, by: 'eli', created: Date.now(), sent: [] });
      R.put('todo', { ...cur, snoozeTo: R.addDays(t, 2) }); toast('Reminder set for tomorrow at 9:00 AM'); }
  } else if (g === 'items') {
    if (a === 'done') { if (el) el.classList.add('ticking'); setTimeout(() => complete(id), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260); return; }
    if (a === 'undo') { const r = R.get(id); if (r) R.put({ ...r, done: false, doneAt: null }); }
    if (a === 'edit') { U.open = R.get(id); sheet(); return; }
  }
  draw();
}
function onClick(e){
  const v = e.target.closest('[data-view]'); if (v) { keepDraft(); U.view = v.dataset.view; try { localStorage.setItem('dh-rem-view', U.view); } catch {} draw(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const lead = e.target.closest('[data-lead]'); if (lead) { lead.setAttribute('aria-pressed', lead.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); U.draft.alerts = readLeads(root, 'lead'); return; }
  const b = e.target.closest('[data-act]'); if (!b) return; const li = b.closest('[data-g]'), a = b.dataset.act;
  if (a === 'more') { keepDraft(); U.more = !U.more; draw(); return; }
  if (a === 'fold') { U.showDone = !U.showDone; draw(); return; }
  if (a === 'rh-add') { U.rhAdd = !U.rhAdd; draw(); return; }
  if (li) act(a, li.dataset.g, li.dataset.id, li);
}
function onSubmit(e){
  const f = e.target;
  if (f.closest('.rm-add')) { e.preventDefault(); add(); return; }
  if (f.classList.contains('rm-rh-ed')) {
    e.preventDefault(); const r = R.get(f.dataset.id, 'rhythms'); if (!r) return; const fd = new FormData(f);
    const last = fd.get('last') || '', every = Math.max(1, Math.min(1095, +fd.get('every') || r.every));
    R.put('rhythms', { ...r, text: String(fd.get('text') || r.text).trim() || r.text, every, note: String(fd.get('note') || '').trim(), ...(last ? { last, guess: false } : {}) });
    U.rhEdit = null; draw(); return;
  }
  if (f.classList.contains('rm-rh-new')) {
    e.preventDefault(); const fd = new FormData(f), text = String(fd.get('text') || '').trim(); if (!text) return;
    const every = Math.max(1, Math.min(1095, +fd.get('every') || 30)), last = fd.get('last') || '';
    R.put('rhythms', { id: R.genId('rh'), text, every, cat: fd.get('cat') || 'other', last: last || R.today(), guess: !last, on: true, note: '', snoozeTo: '', nudged: [], by: 'eli' });
    U.rhAdd = false; draw(); toast(`Added. First nudge ${lower(dayWord(R.addDays(last || R.today(), every)))}`);
  }
}
function keepDraft(){
  if (!root || U.view !== 'list') return;
  const g = s => { const el = root.querySelector(s); return el ? el.value : null; };
  const d = U.draft; d.text = g('#rmText') ?? d.text; d.due = g('#rmDue') ?? d.due; d.time = g('#rmTime') ?? d.time;
  if (U.more) { d.repeat = g('#rmRep') ?? d.repeat; d.note = g('#rmNote') ?? d.note; d.alerts = readLeads(root, 'lead'); }
}
function mount(p){
  root = p; p.innerHTML = '';
  p.addEventListener('click', onClick);
  p.addEventListener('submit', onSubmit);
  p.addEventListener('input', e => { if (e.target.closest('.rm-add')) keepDraft(); });
}

/* ---------- nav count ---------- */
function badge(){
  const el = document.getElementById('navRem'); if (!el) return;
  const n = radarCount();
  el.textContent = n ? `${n} on radar` : '';
  document.querySelectorAll('.tabbar button[data-tab="reminders"] .tb-dot').forEach(d => d.classList.toggle('rm-dot', n > 0));
}
const typing = () => root && root.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
R.on(why => {
  if (shown && root) {
    if (why === 'status') { const s = root.querySelector('.rm-sync'); if (s) { s.dataset.s = R.status(); s.innerHTML = `<i></i>${esc(statusWord())}`; } }
    else if (why === 'remote') { if (typing()) keepDraft(); if (!typing() || U.view === 'list') draw(); }
  }
  badge();
});
setInterval(() => { badge(); if (shown && !document.getElementById('rmOver') && !typing()) draw(); }, 60000);
badge();
window.renderReminders = p => { if (root !== p) mount(p); shown = true; document.documentElement.classList.add('dh-rem'); draw(); };
window.leaveReminders = () => { if (!shown) return; shown = false; U.open = null; closeSheet(true); document.documentElement.classList.remove('dh-rem'); };
})();
