/* Daily Brief (Dec 28, 2026). Replaces the full-screen Morning Brief in index.html (mbOpen and friends now hand off here).
   Eli, Dec 28: "Make it much more succinct and useful and brief ... it opens every time I open it on my phone, which it
   shouldn't. I actually only ever want it opening on my computer ... one pop up (computer only) that pops up when I first
   appear to be on my daily hub for the first time that day." He picked design A4 on the preview page: a sky header with
   three glass tiles (calendar, weather, market), what needs him with Done and Snooze, then the next few days as cards.

   When: on a computer only (never a phone), the first time the unlocked Hub is on screen each day (the day turns at 4 AM,
   mbDay()). The day it showed is kept in localStorage and in this artifact's database (brief/seen), so a reload or a
   second window doesn't bring it back. The "Brief" button in the top bar opens it again on any device.

   Done and Snooze write the Reminders record (reminders/store.js, window.DHRem), like the Reminders tab:
     dated reminder  Done = done (a repeating one moves to its next date); Snooze = due tomorrow
                     (a repeating one keeps its date and is only hidden here until tomorrow: field briefSnooze)
     Amex credit     Done = used this period; Snooze = hidden here until tomorrow (briefSnooze)
     rhythm          Done = logged today; Snooze = snoozeTo tomorrow
   Empty parts are left out. Prices are live (CNBC) and refresh every minute while it is open. */
(() => {
'use strict';
const UA = navigator.userAgent || '';
const isPhone = () => /iPhone|iPod|Android.+Mobile/.test(UA) || !!(window.matchMedia && matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) <= 500);
const KEY = typeof MB_KEY !== 'undefined' ? MB_KEY : 'dh-brief-day';
const dayKey = () => typeof mbDay === 'function' ? mbDay() : new Date(Date.now() - 4 * 36e5).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const E = s => typeof esc === 'function' ? esc(s) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(test, ms){ const t0 = Date.now(); while (!test()) { if (Date.now() - t0 > ms) return false; await sleep(120); } return true; }
const ICON = {
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .5-7.97A5.5 5.5 0 0 0 6.8 9.2 4.4 4.4 0 0 0 7 18z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
  down: '<path d="M3 7l6 6 4-4 8 8"/><path d="M15 17h6v-6"/>',
  up: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>'
};
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

/* ---------- once a day, computer only ---------- */
let dbP = null, shownDay = null, busy = false;
function theDb(){
  if (!dbP) dbP = (async () => {
    await until(() => window.claude && window.claude.use, 6000);
    return window.claude && window.claude.use ? await window.claude.use('db') : null;
  })().catch(() => null);
  return dbP;
}
async function seenToday(day){
  if (shownDay === day) return true;
  try { if (localStorage.getItem(KEY) === day) return true; } catch (e) {}
  try { const db = await theDb(); if (db) { const s = await db.doc('brief/seen').get(); if (s.exists && s.data().day === day) return true; } } catch (e) {}
  return false;
}
function markSeen(day){
  shownDay = day;
  try { localStorage.setItem(KEY, day); } catch (e) {}
  theDb().then(db => db && db.doc('brief/seen').set({ day, at: new Date().toISOString(), w: innerWidth })).catch(() => {});
}
function ready(){
  if (document.hidden || typeof PASS === 'undefined' || !PASS) return false;
  const g = document.getElementById('gate'); if (g && g.style.display !== 'none') return false;
  const a = document.activeElement;   // never cover something being typed or an open window
  if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.value) return false;
  if ([...document.querySelectorAll(".modal-overlay, [aria-modal='true']")].some(el => el.id !== 'dhb' && el.getClientRects().length)) return false;
  return true;
}
async function auto(){
  if (document.getElementById('dhb')) return;
  const forced = /[?&]brief=1\b/.test(location.search) && shownDay !== dayKey();
  if (!forced && isPhone()) return;
  if (busy || !ready()) return;
  busy = true;
  try {
    const day = dayKey();
    if (forced || !(await seenToday(day))) { if (ready() && !document.getElementById('dhb')) { markSeen(day); open(); } }
  } finally { busy = false; }
}

/* ---------- the pop-up ---------- */
let tick = 0;
function close(){
  const root = document.getElementById('dhb'); if (!root) return;
  clearInterval(tick); document.removeEventListener('keydown', onKey, true);
  root.classList.remove('on'); document.documentElement.classList.remove('dhb-lock');
  setTimeout(() => root.remove(), 220);
}
function onKey(e){ if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }
function sky(h){ return h < 7 ? 'dawn' : h < 11 ? 'morning' : h < 17 ? 'day' : h < 20 ? 'evening' : 'night'; }
function nowCT(){
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return (+p.hour % 24) * 60 + +p.minute;
}
function open(){
  if (document.getElementById('dhb')) return;
  if (typeof mbClose === 'function') { try { mbClose(); } catch (e) {} }
  const m = nowCT(), h = Math.floor(m / 60);
  const greet = h < 12 ? 'Good morning, Eli' : h < 18 ? 'Good afternoon, Eli' : 'Good evening, Eli';
  const dt = new Date().toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/ at /, ' · ');
  const root = document.createElement('div');
  root.id = 'dhb'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Daily brief');
  root.innerHTML = `<div class="b-card">
    <div class="b-hd" data-sky="${sky(h)}"><button class="b-x" type="button" aria-label="Close">${svg('x')}</button>
      <div class="b-dt">${E(dt)}</div><div class="b-gr">${E(greet)}</div>
      <div class="b-glass">
        <div class="b-gs ld" id="dhbCal"><small>${svg('cal')}Calendar</small><b>…</b><span></span></div>
        <div class="b-gs ld" id="dhbWx"><small>${svg('cloud')}Weather</small><b>…</b><span></span></div>
        <div class="b-gs ld" id="dhbMk"><small>${svg('down')}S&amp;P 500</small><b>…</b><span></span></div>
      </div></div>
    <div class="b-bd"><div id="dhbNeeds"></div><div id="dhbWeek"></div><div id="dhbOld"></div></div>
    <div class="b-ft"><span>Esc to close · once a day, on your computer</span><button class="b-go" type="button">Start my day</button></div></div>`;
  document.body.appendChild(root);
  document.documentElement.classList.add('dhb-lock');
  requestAnimationFrame(() => root.classList.add('on'));
  root.addEventListener('click', e => {
    if (e.target === root || e.target.closest('.b-x, .b-go')) { close(); return; }
    const b = e.target.closest('[data-act]'); if (b) act(b);
  });
  document.addEventListener('keydown', onKey, true);
  setTimeout(() => { const g = root.querySelector('.b-go'); if (g) g.focus({ preventScroll: true }); }, 60);
  loadCal(); loadWx(); loadMk(); loadNeeds();
  tick = setInterval(() => { if (!document.getElementById('dhb')) return clearInterval(tick); loadMk(); }, 60000);
}
const tile = (id, big, sub, cls) => {
  const el = document.getElementById(id); if (!el) return;
  if (big == null) { el.remove(); const g = document.querySelector('#dhb .b-glass'); if (g && !g.children.length) g.remove(); return; }
  el.classList.remove('ld'); el.querySelector('b').innerHTML = big; el.querySelector('b').className = cls || ''; el.querySelector('span').textContent = sub || '';
};

/* ---------- calendar ---------- */
let CAL = null;   // { today:[items], radar:[items] } from the published calendar file
async function calData(){
  if (CAL) return CAL;
  if (typeof fetchDay !== 'function' || typeof agendaItems !== 'function') return null;
  const t = todayCT();
  let d = null;
  try { d = await fetchDay('calendar', t); }
  catch (e) {
    await until(() => typeof S !== 'undefined' && S.manifest, 6000);
    const latest = typeof S !== 'undefined' && S.manifest && (S.manifest.calendar || [])[0];
    if (latest) { try { d = await fetchDay('calendar', latest); } catch (e2) {} }
  }
  if (!d) return null;
  const radar = agendaItems(d.radar || [], d.date).filter(a => !a.isTodo);
  const today = d.date === t ? agendaItems(d.today || [], d.date).filter(a => !a.isTodo) : radar.filter(a => a.dateStr === t);
  CAL = { today, radar: radar.filter(a => a.dateStr && a.dateStr > t) };
  return CAL;
}
const shortDay = ds => new Date(ds + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
async function loadCal(){
  const c = await calData().catch(() => null);
  if (!c) return tile('dhbCal', null);
  const m = nowCT(), t = todayCT(), tm = addDays(t, 1);
  const timed = c.today.filter(a => a.start != null);
  const live = timed.find(a => a.start <= m && m < (a.end != null ? a.end : a.start + 30));
  const next = timed.find(a => a.start > m);
  const tmw = c.radar.filter(a => a.dateStr === tm && a.start != null);
  const after = c.radar.find(a => a.start != null && a.dateStr > tm);
  const later = timed.filter(a => a.start > m).length;
  if (live) return tile('dhbCal', 'Now: ' + E(live.title), `Until ${fmtClock(live.end != null ? live.end : live.start + 30)}` + (next ? ` · then ${fmtClock(next.start)}` : ''));
  if (next) return tile('dhbCal', E(fmtClock(next.start)), next.title + (later > 1 ? ` · ${later - 1} more today` : ''));
  const tail = tmw.length ? `Tomorrow ${fmtClock(tmw[0].start)}: ${tmw[0].title}` : after ? `Next: ${shortDay(after.dateStr)}, ${fmtClock(after.start)}` : 'Nothing timed in the next two weeks';
  if (timed.length) return tile('dhbCal', 'Done for today', tail);
  return tile('dhbCal', 'Clear', (tmw.length ? 'Nothing today. ' : 'Today and tomorrow. ') + tail);
}

/* ---------- weather ---------- */
async function loadWx(){
  await until(() => typeof S !== 'undefined' && S.wx && S.wx.curTemp != null && S.wx.curTemp !== '—', 6000);
  const w = typeof S !== 'undefined' && S.wx;
  if (!w || w.curTemp == null || w.curTemp === '—') return tile('dhbWx', null);
  const el = document.getElementById('dhbWx');
  if (el) { el.querySelector('small').innerHTML = (/clear|sun/i.test(w.curCond || '') && w.curDay !== false ? svg('sun') : svg('cloud')) + E(w.label ? String(w.label).split(',')[0] : 'Weather'); }
  const cond = (w.curCond || '').toLowerCase();
  const rain = w.rainMax != null ? (w.rainMax >= 30 ? ` · ${w.rainMax}% rain` : w.rainMax < 15 ? ' · dry' : '') : '';
  tile('dhbWx', `${E(w.curTemp)}°${cond ? ', ' + E(cond) : ''}`, (w.hi != null && isFinite(w.hi) ? `High ${w.hi}° · low ${w.lo}°` : '') + rain);
}

/* ---------- market (live) ---------- */
async function loadMk(){
  if (typeof cnbcQuotes !== 'function') return tile('dhbMk', null);
  let q = null; try { q = await cnbcQuotes(['^GSPC', '^DJI', '^IXIC'], 8000); } catch (e) {}
  const el = document.getElementById('dhbMk'); if (!el) return;
  const pct = s => q && q[s] && q[s].prev ? (q[s].price - q[s].prev) / q[s].prev * 100 : null;
  const f = p => (p >= 0 ? '+' : '−') + Math.abs(p).toFixed(2) + '%';
  const sp = pct('^GSPC');
  if (sp == null) { if (el.classList.contains('ld')) tile('dhbMk', null); return; }
  const live = typeof quoteIsToday === 'function' && quoteIsToday(q['^GSPC'].time);
  el.querySelector('small').innerHTML = svg(sp >= 0 ? 'up' : 'down') + (live ? 'S&amp;P 500' : 'S&amp;P 500 · last close');
  const rest = [['Dow', pct('^DJI')], ['Nasdaq', pct('^IXIC')]].filter(x => x[1] != null).map(x => `${x[0]} ${f(x[1])}`).join(' · ');
  tile('dhbMk', f(sp), rest || q['^GSPC'].price.toLocaleString('en-US', { maximumFractionDigits: 2 }), sp >= 0 ? 'pos' : 'neg');
}

/* ---------- what needs him ---------- */
const R = () => window.DHRem;
const D = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const addDays = (s, n) => new Date(D(s) + n * 864e5).toISOString().slice(0, 10);
const between = (a, b) => Math.round((D(b) - D(a)) / 864e5);
const money = n => '$' + (Math.round(n * 100) % 100 ? n.toFixed(2) : Math.round(n).toLocaleString('en-US'));
const amtIn = s => { const m = /\$\s?([\d,]+(?:\.\d{1,2})?)/.exec(s || ''); return m ? parseFloat(m[1].replace(/,/g, '')) : 0; };
const periodOf = (p, t) => R().period(p.period || 'monthly', t);
let ROWS = [];
function buildRows(){
  const r = R(), t = r.today(), rows = [];
  const hidden = x => x && x.briefSnooze && x.briefSnooze > t;
  // Amex (and other) credits that end within a week, not used or skipped this period
  const perks = r.list('perks').map(p => ({ p, per: periodOf(p, t) }))
    .filter(({ p, per }) => p.on !== false && !(p.used && p.used[per.key]) && !(p.skip && p.skip[per.key]) && between(t, per.end) <= 7 && !hidden(p))
    .map(x => ({ ...x, left: between(t, x.per.end) }));
  const name = p => `${p.card ? p.card + ' ' : ''}${p.name}`.replace(/\s+credit$/i, '');
  const leftWord = n => n <= 0 ? 'Ends today' : n === 1 ? 'Ends tomorrow' : `${n} days left`;
  const big = perks.filter(x => +x.p.amount >= 50 || perks.length === 1), small = perks.filter(x => !big.includes(x));
  big.forEach(x => rows.push({ g: 'perks', ids: [x.p.id], tone: x.left <= 1 ? 'red' : 'amb', title: `Use the ${name(x.p)} credit`, sub: x.p.note || '', amt: +x.p.amount || 0, when: leftWord(x.left), rank: 1 + x.left / 10 }));
  if (small.length === 1) { const x = small[0]; rows.push({ g: 'perks', ids: [x.p.id], tone: x.left <= 1 ? 'red' : 'amb', title: `Use the ${name(x.p)} credit`, sub: x.p.note || '', amt: +x.p.amount || 0, when: leftWord(x.left), rank: 1.5 + x.left / 10 }); }
  else if (small.length) {
    const left = Math.min(...small.map(x => x.left)), amt = small.reduce((s, x) => s + (+x.p.amount || 0), 0);
    rows.push({ g: 'perks', ids: small.map(x => x.p.id), tone: left <= 1 ? 'red' : 'amb', title: `Use ${small.length} smaller credits`, sub: small.map(x => `${name(x.p)} ${money(+x.p.amount || 0)}`).join(' · '), amt, when: leftWord(left), rank: 1.5 + left / 10 });
  }
  // dated reminders due today or late. One that only says to use credits is covered by the credit rows above.
  r.all().filter(x => !x.done && x.due <= t && !hidden(x)).forEach(x => {
    if (perks.length && /\bcredits?\b/i.test(x.text) && !amtIn(x.text)) { rows.push({ g: 'items', ids: [x.id], silent: true }); return; }
    const late = between(x.due, t);
    rows.push({ g: 'items', ids: [x.id], tone: 'red', title: x.text.replace(/\s*\(\$[\d.,]+\)/, ''), sub: late ? `Was due ${shortDay(x.due)}` : (x.time ? `Today at ${fmtClock(+x.time.slice(0, 2) * 60 + +x.time.slice(3, 5))}` : 'Your reminder for today'),
      amt: amtIn(x.text), when: late ? `${late} day${late === 1 ? '' : 's'} late` : 'Due today', rank: 0 - late / 100 });
  });
  // rhythms that are due (flowers, card, date night, filters ...)
  r.list('rhythms').filter(x => x.on !== false && !(x.snoozeTo && x.snoozeTo > t)).forEach(x => {
    const every = +x.every || 30, due = x.last ? addDays(x.last, every) : t, late = between(due, t);
    if (late < 0) return;
    rows.push({ g: 'rhythms', ids: [x.id], tone: late > 3 ? 'amb' : '', title: x.text, sub: x.last && !x.guess ? `Last done ${shortDay(x.last)}` : 'No date logged yet', amt: 0, when: late ? `${late} days late` : 'Due today', rank: 3 - Math.min(late, 30) / 100 });
  });
  return rows.sort((a, b) => (a.rank ?? 9) - (b.rank ?? 9));
}
function drawNeeds(){
  const box = document.getElementById('dhbNeeds'); if (!box || !R()) return;
  ROWS = buildRows();
  const vis = ROWS.filter(x => !x.silent).slice(0, 5);
  const total = vis.reduce((s, x) => s + (x.amt || 0), 0);
  if (!vis.length) { box.innerHTML = `<div class="b-lab">Needs you</div><div class="b-clear">Nothing needs you today.</div>`; return; }
  box.innerHTML = `<div class="b-lab">Needs you${total ? ` · ${money(total)} at stake` : ''}</div>` + vis.map(x => {
    const i = ROWS.indexOf(x);
    return `<div class="b-rail ${x.tone}" data-i="${i}"><i></i><span><b>${E(x.title)}</b>${x.sub ? `<small>${E(x.sub)}</small>` : ''}
      <span class="b-acts"><button type="button" class="do" data-act="done" data-i="${i}">Done</button><button type="button" data-act="snooze" data-i="${i}">Snooze</button></span></span>
      <span class="b-rt">${x.amt ? `<b>${E(money(x.amt))}</b>` : ''}<span>${E(x.when)}</span></span></div>`;
  }).join('');
}
function act(btn){
  const x = ROWS[+btn.dataset.i], r = R(); if (!x || !r) return;
  const t = r.today(), tm = addDays(t, 1), done = btn.dataset.act === 'done';
  x.ids.forEach(id => {
    const it = r.get(id, x.g); if (!it) return;
    if (x.g === 'items') {
      if (done) { if (it.repeat && it.repeat !== 'none') r.put({ ...it, due: r.advance(it), lastDone: new Date().toISOString(), sent: [] }); else r.put({ ...it, done: true, doneAt: new Date().toISOString() }); }
      else if (it.repeat && it.repeat !== 'none') r.put({ ...it, briefSnooze: tm }); else r.put({ ...it, due: tm });
    } else if (x.g === 'perks') {
      const key = periodOf(it, t).key;
      r.put('perks', done ? { ...it, used: { ...(it.used || {}), [key]: true } } : { ...it, briefSnooze: tm });
    } else if (x.g === 'rhythms') {
      r.put('rhythms', done ? { ...it, last: t, guess: false, snoozeTo: '' } : { ...it, snoozeTo: tm });
    }
  });
  // with every credit row cleared, the "use your credits" reminder they stood in for is finished (or snoozed) too
  if (x.g === 'perks' && !buildRows().some(y => y.g === 'perks')) ROWS.filter(y => y.silent).forEach(y => y.ids.forEach(id => {
    const it = r.get(id); if (!it) return;
    const waiting = r.list('perks').some(p => { const per = periodOf(p, t); return p.on !== false && !(p.used && p.used[per.key]) && !(p.skip && p.skip[per.key]) && between(t, per.end) <= 7; });
    if (!waiting) r.put(it.repeat && it.repeat !== 'none' ? { ...it, due: r.advance(it), sent: [] } : { ...it, done: true, doneAt: new Date().toISOString() });
    else r.put(it.repeat && it.repeat !== 'none' ? { ...it, briefSnooze: tm } : { ...it, due: tm });
  }));
  const row = btn.closest('.b-rail'); if (row) row.classList.add('gone');
  setTimeout(() => { drawNeeds(); drawWeek(); }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 230);
}

/* ---------- the next few days ---------- */
async function drawWeek(){
  const box = document.getElementById('dhbWeek'); if (!box || !R()) return;
  const r = R(), t = r.today(), days = {};
  const add = (ds, txt, hot) => { if (!ds || ds <= t || ds > addDays(t, 8)) return; (days[ds] = days[ds] || { l: [], hot: 0 }).l.push(txt); if (hot) days[ds].hot++; };
  r.all().filter(x => !x.done).forEach(x => add(x.due, x.text.replace(/\s*\(about this date\)/i, ''), amtIn(x.text) > 0));
  const ends = {};
  r.list('perks').forEach(p => { if (p.on === false) return; const per = periodOf(p, t); if ((p.used && p.used[per.key]) || (p.skip && p.skip[per.key])) return; ends[per.end] = (ends[per.end] || 0) + 1; });
  Object.entries(ends).forEach(([ds, n]) => add(ds, n === 1 ? 'A credit ends' : `${n} credits end`, true));
  (r.todos() || []).forEach(td => td.due && add(td.due, td.text));
  const c = await calData().catch(() => null);
  if (c) c.radar.forEach(a => add(a.dateStr, a.start != null ? `${fmtClock(a.start).replace(':00', '')} ${a.title}` : a.title));
  if (!document.getElementById('dhbWeek')) return;
  const list = Object.keys(days).sort().slice(0, 4);
  if (!list.length) { box.innerHTML = ''; return; }
  const most = Math.max(...list.map(ds => days[ds].hot * 10 + days[ds].l.length));
  box.innerHTML = `<div class="b-lab">Coming up</div><div class="b-days">` + list.map(ds => {
    const d = days[ds], score = d.hot * 10 + d.l.length, dt = new Date(ds + 'T12:00:00');
    const hot = d.hot && score === most && d.l.length >= 2;
    return `<div class="b-dy${hot ? ' hot' : ''}"><b>${E(dt.toLocaleDateString('en-US', { weekday: 'short' }))} <span>${dt.getDate()}</span></b><p>${E([...new Set(d.l)].slice(0, 4).join(' · '))}</p></div>`;
  }).join('') + '</div>';
}

/* ---------- oldest open to-do ---------- */
function drawOld(){
  const box = document.getElementById('dhbOld'); if (!box || !R()) return;
  const r = R(), t = r.today();
  const old = (r.todos() || []).map(td => ({ td, born: r.todoBorn(td.id) })).filter(x => x.born).sort((a, b) => a.born.localeCompare(b.born))[0];
  const age = old ? between(old.born, t) : 0;
  box.innerHTML = old && age >= 21 ? `<div class="b-old">Oldest to-do: ${E(old.td.text)}, ${age} days</div>` : '';
}
async function loadNeeds(){
  await until(() => R() && R().loaded(), 5000);
  if (!R()) { const b = document.getElementById('dhbNeeds'); if (b) b.innerHTML = ''; return; }
  drawNeeds(); drawWeek(); drawOld();
  const off = R().on(why => { if (!document.getElementById('dhb')) return off(); if (why === 'remote') { drawNeeds(); drawWeek(); drawOld(); } });
}

/* ---------- wiring ---------- */
document.addEventListener('visibilitychange', () => { if (!document.hidden) auto(); });
addEventListener('pageshow', () => auto()); addEventListener('focus', () => auto());
setInterval(auto, 60000);
window.DHBrief = { open, close, auto, isPhone };
})();
