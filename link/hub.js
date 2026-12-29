/* Links between the tabs (Dec 2026). Eli: "I want it to be interconnected and intuitive."
   Everything here works on records the tabs already keep; it adds no store of its own.
   - To-dos <-> Reminders: a to-do with a due date gets a reminder (id t_<to-do id>, heads-up the day before and on the
     day). It follows the to-do, and checking the reminder off finishes the to-do. Same rules as scripts/links.py.
   - Budget -> Reminders (only here, because Budget is encrypted): bills become repeating reminders (id b_<hash>),
     charges that look off become a Radar idea (s_bg-<hash>), and an Amex credit line on a statement marks that
     credit used. The shared record is readable with the site's public key, so nothing goes in but a bill's name
     (or a plain "A bill is due" for loans, medical and betting) and a date: never an amount or an account number.
   A link is a field on the reminder: link = { t:'todo'|'bill'|'tx', id, auto }. Shapes: docs/LINKS.md */
(() => {
'use strict';

/* ---------------- small helpers ---------------- */
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const D = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const gap = (a, b) => Math.round((D(b) - D(a)) / 864e5);
const isDay = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s);
const STOP = new Set('the and for with from your that this pay paid payment bill bills due renew renews renewal about date get got call check need make book send set up out off into onto over than then them they have has had will just more some time next last week month year today tomorrow'.split(' '));
const words = s => String(s || '').toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
const mday = s => new Date(s + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/* ---------------- to-dos <-> reminders (keep in step with scripts/links.py todo_rules) ---------------- */
const AUTO_ALERTS = [1, 0], TODO_NOTE = 'From your to-do list';
/* items: every reminder by id, tombstones included. Returns { puts:[entry], finish:[to-do id] } */
function todoRules(items, todos, t, now){
  const puts = [], finish = [], open = new Map(todos.map(td => [td.id, td]));
  for (const td of todos) {
    const due = td.due || ''; if (!isDay(due)) continue;
    const id = 't_' + td.id; let r = items[id];
    if (r && r.deleted) { if (r.due === due && !r.autoGone) continue; r = null; }
    if (!r) { puts.push({ id, text: td.text, due, time: '', repeat: 'none', alerts: AUTO_ALERTS, note: TODO_NOTE, done: false, doneAt: null, by: 'link', created: now, sent: [], link: { t: 'todo', id: td.id, auto: true } }); continue; }
    const lk = r.link || {}, n = { ...r }; let ch = false;
    if (r.text !== td.text) { n.text = td.text; ch = true; }
    if (lk.auto !== false && r.due !== due) { n.due = due; n.sent = []; ch = true; if (r.done && due >= t) { n.done = false; n.doneAt = null; } }
    else if (r.done && !lk.finished && r.doneAt && now - Date.parse(r.doneAt) > 8000 && now - Date.parse(r.doneAt) < 3 * 864e5) {
      finish.push(td.id); n.link = { ...lk, finished: true }; ch = true;          // he checked the reminder off: finish the to-do
    }
    if (ch) puts.push(n);
  }
  for (const id in items) {
    const r = items[id]; if (!r || r.deleted || !r.link || r.link.t !== 'todo') continue;
    const td = open.get(r.link.id);
    if (!td) { if (!r.done) puts.push({ ...r, done: true, doneAt: new Date(now).toISOString() }); }
    else if (r.link.auto !== false && !isDay(td.due || '') && !r.done) puts.push({ ...r, deleted: true, autoGone: true });
    else if (r.link.auto === false && r.done && !r.link.finished && r.doneAt && now - Date.parse(r.doneAt) > 8000 && now - Date.parse(r.doneAt) < 3 * 864e5 && !finish.includes(td.id)) {
      finish.push(td.id); puts.push({ ...r, link: { ...r.link, finished: true } });
    }
  }
  return { puts, finish };
}

/* ---------------- Budget -> Reminders ---------------- */
const QUIET = new Set(['debt', 'medical', 'betting']);           // name never leaves Budget
const BILL_CATS = new Set(['housing', 'debt', 'insurance']);     // guessed bills worth a heads-up (subscriptions are not)
const REPEAT = { month: 'monthly', year: 'yearly', week: 'weekly' };
const billText = r => QUIET.has(r.c) ? (r.c === 'debt' ? 'Loan payment due' : 'A bill is due') : /^rent\b/i.test(r.n) ? 'Pay rent' : `Pay ${r.n}`;
/* Eli, Dec 29 2026: every bill and subscription is on autopay (loans, renters insurance, Tesla...); only rent is paid by
   hand. So only rent becomes a "pay" reminder. */
const PAID_BY_HAND = r => r.c === 'housing' || /\brent\b/i.test(r.n || '');
function bills(b, t){
  return b.recurring.filter(r => r.active && isDay(r.next) && gap(t, r.next) >= 0 && gap(t, r.next) <= 31
    && (r.bill || (BILL_CATS.has(r.c) && r.steady && r.count >= 2)) && PAID_BY_HAND(r));
}
/* credit lines on an Amex statement -> which tracked credit they are */
const PERK_RX = { resy: /resy/i, digital: /digital ent/i, dining: /dining/i, walmart: /walmart/i, oura: /oura/i, clear: /\bclear\b/i,
  lulu: /lululemon/i, dunkin: /dunkin/i, hotel: /hotel|\bfhr\b/i, airline: /airline|incidental/i, uberone: /uber one/i };
const CARD_AC = { Gold: 'gold', Platinum: 'plat' };
/* raw: { items, smart, perks } with tombstones. Returns puts: [[group, entry]] */
function budgetRules(b, t, raw, R, now){
  const puts = [], its = raw.items, linked = {};
  for (const id in its) { const r = its[id]; if (r && r.link && r.link.t === 'bill') linked[r.link.id] = r; }
  for (const r of bills(b, t)) {
    const h = hash(r.mk), cur = linked[h] || its['b_' + h];
    if (cur && cur.deleted) continue;                                            // he deleted it: stays deleted
    if (cur) {
      if ((cur.due < t || cur.done) && r.next > cur.due) puts.push(['items', { ...cur, due: r.next, done: false, doneAt: null, sent: [] }]);
      continue;
    }
    const want = words(r.n);
    const twin = Object.values(its).find(x => x && !x.deleted && !x.done && !x.link && isDay(x.due) && Math.abs(gap(x.due, r.next)) <= 4 && want.some(w => words(x.text).includes(w)));
    if (twin) { puts.push(['items', { ...twin, link: { t: 'bill', id: h, auto: true } }]); continue; }  // "Pay rent" he already had
    puts.push(['items', { id: 'b_' + h, text: billText(r), due: r.next, time: '', repeat: REPEAT[r.every] || 'none', alerts: [2, 0],
      note: 'From Budget, where the amount is.', done: false, doneAt: null, by: 'link', created: now, sent: [], link: { t: 'bill', id: h, auto: true } }]);
  }
  /* charges that look off: one idea each, never repeated (dismissed or deleted ones stay gone) */
  const ym = t.slice(0, 7), prev = (() => { const d = D(t.slice(0, 8) + '01'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
  const odd = [];
  for (const m of [ym, prev]) {
    (b.unusual(m) || []).forEach(({ t: x, x: times }) => odd.push({ x, text: 'Look over a charge in Budget that is much bigger than usual',
      why: `A charge on ${mday(x.d)} is about ${Math.round(times)} times your usual ${QUIET.has(x.c) || !(b.cat[x.c] || {}).name ? 'charge of that kind' : (b.cat[x.c].name.toLowerCase() + ' charge')}.` }));
    (b.twice(m) || []).forEach(g => odd.push({ x: g[0], text: 'Check a charge in Budget that may have gone through twice', why: `${g.length} matching charges went through on ${mday(g[0].d)}.` }));
  }
  for (const o of odd) {
    if (o.x.d < addDays(t, -21)) continue;
    const id = 's_bg-' + hash(o.x.key + o.text); if (raw.smart[id]) continue;
    puts.push(['smart', { id, text: o.text, why: o.why, on: t, until: addDays(t, 14), source: 'budget', kind: 'money', state: 'new', snoozeTo: '', sentAt: '', created: now, by: 'link', link: { t: 'tx', id: o.x.key } }]);
  }
  /* Amex credit lines: mark the credit used for the period the line falls in */
  for (const id in raw.perks) {
    const p = raw.perks[id]; if (!p || p.deleted) continue;
    const rx = PERK_RX[id.split('_').slice(1).join('_')], ac = CARD_AC[p.card]; if (!rx || !ac) continue;
    const hit = b.tx.filter(x => x.ac === ac && x.a < 0 && x.k !== 't' && ((x.g || '').startsWith('credit:') || /credit/i.test(`${x.raw || ''} ${x.n || ''}`)) && rx.test(`${x.raw || ''} ${x.n || ''}`)
      && !(id.endsWith('_dining') && /resy/i.test(x.raw || '')));
    let n = null;
    for (const x of hit) { const k = R.period(p.period || 'monthly', x.d).key; if ((p.used && p.used[k]) || (p.skip && p.skip[k]) || (n && n.used[k])) continue;
      n = n || { ...p, used: { ...(p.used || {}) }, seenOn: { ...(p.seenOn || {}) } }; n.used[k] = true; n.seenOn[k] = x.d; }
    if (n) puts.push(['perks', n]);
  }
  return puts;
}

/* ---------------- running it in the page ---------------- */
let fresh = false, busy = false, lastBudget = '', timer = 0;
const R = () => window.DHRem;
function budget(){
  const S = window.DHBudget, E = window.DHBudgetEngine, UI = window.DHBudgetUI;
  if (!S || !E || !S.ready() || !S.count() || (UI && UI.U && UI.U.demo)) return null;
  try { const b = E.build(S.dump(), R().today()); return b.tx.length ? b : null; } catch (e) { console.error('Links: budget', e); return null; }
}
function run(){
  const r = R(); if (!r || !r.raw || !r.synced() || !fresh || busy) return; busy = true;
  try {
    const t = r.today(), now = Date.now(), items = r.raw('items');
    const { puts, finish } = todoRules(items, r.todos(), t, now);
    puts.forEach(x => r.put('items', x));
    const api = window.__todosApi;
    if (finish.length && api && api.isReady()) finish.forEach(id => { const s = api.getState(); if (s.items.some(x => x.id === id)) api.remove(id); });
    const S = window.DHBudget, v = S && S.ready() ? `${S.ver()}|${t}` : '';
    if (v && v !== lastBudget) {
      const b = budget();
      if (b) { lastBudget = v; budgetRules(b, t, { items: r.raw('items'), smart: r.raw('smart'), perks: r.raw('perks') }, r, now).forEach(([g, x]) => r.put(g, x)); }
    }
  } catch (e) { console.error('Links:', e); }
  busy = false;
}
const soon = (ms = 1500) => { clearTimeout(timer); timer = setTimeout(run, ms); };

/* what the other tabs ask */
function forTodo(id){ const r = R(); if (!r) return null; const x = r.get('t_' + id); return x && !x.deleted ? x : null; }
function forBill(mk){ const r = R(); if (!r) return null; const h = hash(mk); return r.all().find(x => x.link && x.link.t === 'bill' && x.link.id === h) || null; }
/* the bell beside a to-do's due chip and a Budget bill that has a reminder: a tap opens that reminder */
const BELL = '<svg class="lk-i sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/></svg>';
function bell(x, attr){
  if (!x) return '';
  const when = x.due ? ` on ${mday(x.due)}` : '';
  return `<button type="button" class="lk-bell${x.done ? ' done' : ''}" ${attr} data-rem="${String(x.id).replace(/[^\w-]/g, '')}" title="Reminder${when}. Tap to open it." aria-label="Open the reminder${when}">${BELL}</button>`;
}
function openRem(id){
  const sel = `#panel-reminders [data-g="items"][data-id="${CSS.escape(id)}"]`;
  const flash = (n = 12) => { const el = document.querySelector(sel); if (!el) { if (n) setTimeout(() => flash(n - 1), 200); return; }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('lk-flash'); setTimeout(() => el.classList.remove('lk-flash'), 2400); };
  const go = (n = 12) => { const b = document.querySelector('#panel-reminders [data-view="list"]'); if (b) { if (b.getAttribute('aria-current') !== 'page') b.click(); setTimeout(flash, 80); } else if (n) setTimeout(() => go(n - 1), 150); };
  if (typeof switchTab === 'function') switchTab('reminders'); setTimeout(go, 250);
}
/* once reminders arrive, draw the to-do bells (the list may have been drawn before them) */
function redrawTodos(){
  const w = document.getElementById('todosInlineWrap');
  if (!w || w.contains(document.activeElement) || typeof rerenderTodoWrap !== 'function') return;
  try { rerenderTodoWrap(document); } catch (e) {}
}
function openBudgetTx(key){
  const UI = window.DHBudgetUI, b = budget(), x = b && b.tx.find(t => t.key === key);
  if (UI && UI.U) { UI.U.tab = 'activity'; UI.U.scope = 'all'; UI.U.q = x ? x.n : ''; UI.U.fc = UI.U.fa = UI.U.fb = ''; }
  if (typeof switchTab === 'function') switchTab('budget');
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const hook = () => { const r = R(); if (!r || hook.done) return; hook.done = true;
    r.on(why => { if (why === 'remote') { fresh = !!(r.synced && r.synced()); if (fresh) soon(800); redrawTodos(); } else if (why === 'edit') soon(9000); }); };
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.lk-bell[data-rem]'); if (!b) return; e.preventDefault(); e.stopPropagation(); openRem(b.dataset.rem); }, true);
  hook(); addEventListener('load', hook);
  const bh = () => { const S = window.DHBudget; if (!S || bh.done) return; bh.done = true; S.on(why => { if (why === 'load' || why === 'remote' || why === 'edit') soon(2500); }); };
  bh(); addEventListener('load', bh);
  setInterval(() => { hook(); bh(); run(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon(1200); });
}

const API = { hash, words, todoRules, budgetRules, bills, billText, forTodo, forBill, bell, openRem, openBudgetTx, run };
if (typeof module === 'object' && module.exports) module.exports = API; else window.DHLink = API;
})();
