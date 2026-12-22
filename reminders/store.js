/* Reminders tab, part 1: the record. Shared with Claude (scripts/reminders.py), so it is plain, not encrypted,
   like the to-do list. Firestore doc todos/main, field `reminders`:
     { v:2, items:{..dated reminders..}, rhythms:{..}, perks:{..}, smart:{..Claude's suggestions..}, todo:{..per-to-do snooze..} }
   Every entry is its own field (reminders.<group>.<id>) and the newest `updated` wins, so the phone, the computer
   and Claude never overwrite each other. Deleted entries stay as { deleted:true } for 60 days so a stale copy can't
   bring them back. Field shapes: docs/REMINDERS.md. `sent` and `nudged` lists are merged, never dropped. */
(() => {
'use strict';
const LS = 'dh-rem-v2', KEEP = 60 * 864e5;
const GROUPS = ['items', 'rhythms', 'perks', 'smart', 'todo'];
const empty = () => Object.fromEntries(GROUPS.map(g => [g, {}]));
let server = empty(), pending = empty(), todos = [], fire = null, unsub = null, busy = false, again = false, timer = 0, status = 'idle', seen = false, confirmed = false;
const subs = new Set();
try {
  const j = JSON.parse(localStorage.getItem(LS) || 'null');
  if (j) { for (const g of GROUPS) { server[g] = (j.s && j.s[g]) || {}; pending[g] = (j.p && j.p[g]) || {}; } todos = j.t || []; }
  else { const o = JSON.parse(localStorage.getItem('dh-rem-v1') || '{}'); server.items = o.s || {}; pending.items = o.p || {}; }
} catch {}
const clone = o => JSON.parse(JSON.stringify(o));
const save = () => { try { localStorage.setItem(LS, JSON.stringify({ s: server, p: pending, t: todos })); } catch {} };
const tell = why => subs.forEach(f => { try { f(why); } catch (e) { console.error('Reminders:', e); } });
const setStatus = s => { if (s !== status) { status = s; tell('status'); } };
const union = (a, b) => [...new Set([...(a || []), ...(b || [])])].slice(-30);
function mergeOne(theirs, mine){
  if (!theirs) return mine; if (!mine) return theirs;
  const win = (mine.updated || 0) > (theirs.updated || 0) ? mine : theirs, other = win === mine ? theirs : mine;
  const out = { ...win };
  if (win.sent || other.sent) out.sent = union(other.sent, win.sent);
  if (win.nudged || other.nudged) out.nudged = union(other.nudged, win.nudged);
  return out;
}
function view(g){ const out = { ...server[g] }; for (const id in pending[g]) out[id] = mergeOne(out[id], pending[g][id]); return out; }
const hasPending = () => GROUPS.some(g => Object.keys(pending[g]).length);
const stale = (g, e, now) => e && now - (e.updated || 0) > KEEP && (e.deleted || (g === 'smart' && (e.state === 'done' || e.state === 'dismissed')) || (g === 'todo' && e.gone));
function onServer(r, items){
  for (const g of GROUPS) server[g] = (r && r[g]) ? clone(r[g]) : {};
  if (Array.isArray(items)) todos = clone(items).filter(t => t && t.id && !t.done).map(t => ({ id: t.id, text: t.text, kind: t.kind, list: t.list, due: t.due || '' }));
  seen = true;
  for (const g of GROUPS) for (const id in pending[g]) if (server[g][id] && (server[g][id].updated || 0) >= (pending[g][id].updated || 0)) delete pending[g][id];
  save(); tell('remote'); if (hasPending()) queue(200); else setStatus('saved');
}
function attach(){
  fire = window.__dhFire || fire; if (!fire || unsub) return;
  const ref = fire.F.doc(fire.db, 'todos', 'main');
  /* metadata changes too, so we hear when a copy from this device's cache is confirmed by the server (link/hub.js
     only acts on a confirmed copy: a stale cached to-do list must never close a reminder) */
  unsub = fire.F.onSnapshot(ref, { includeMetadataChanges: true }, snap => { if (!snap.exists()) return; confirmed = !snap.metadata.fromCache; const d = snap.data(); onServer(d.reminders, d.items); },
    err => { console.error('Reminders: listener', err); setStatus('device'); });
  queue(100);
}
const queue = (ms = 600) => { clearTimeout(timer); timer = setTimeout(flush, ms); };
async function flush(){
  if (busy) { again = true; return; }
  const now = Date.now(), work = [], prune = [];
  for (const g of GROUPS) for (const id in pending[g]) work.push([g, id, pending[g][id].updated]);
  for (const g of GROUPS) for (const id in server[g]) if (!pending[g][id] && stale(g, server[g][id], now)) prune.push([g, id]);
  if (!work.length && !prune.length) return;
  if (!fire || !fire.user() || !navigator.onLine) { setStatus('device'); return; }
  busy = true; setStatus('saving');
  try {
    const ref = fire.F.doc(fire.db, 'todos', 'main');
    await fire.F.runTransaction(fire.db, async tr => {
      const snap = await tr.get(ref); if (!snap.exists()) throw Object.assign(new Error('missing'), { code: 'missing' });
      const r = snap.data().reminders || {}, w = { 'reminders.v': 2 };
      for (const [g, id] of work) {
        const mine = pending[g][id], theirs = r[g] && r[g][id];
        if (theirs && (theirs.updated || 0) >= (mine.updated || 0)) continue;   // a newer edit elsewhere wins
        w[`reminders.${g}.${id}`] = mergeOne(theirs, mine);
      }
      for (const [g, id] of prune) if (stale(g, r[g] && r[g][id], now)) w[`reminders.${g}.${id}`] = fire.F.deleteField();
      if (Object.keys(w).length > 1) tr.update(ref, w);
    });
    for (const [g, id, up] of work) if (pending[g][id] && pending[g][id].updated === up) { server[g][id] = mergeOne(server[g][id], pending[g][id]); delete pending[g][id]; }
    for (const [g, id] of prune) delete server[g][id];
    save(); setStatus('saved');
  } catch (e) {
    console.error('Reminders: save', e && e.code);
    setStatus(e && e.code === 'permission-denied' ? 'refused' : 'device'); queue(15000);
  }
  busy = false; if (again) { again = false; queue(150); }
}
function put(g, item){
  if (!GROUPS.includes(g)) throw new Error('group ' + g);
  const cur = view(g)[item.id];
  const next = clone(item); next.updated = Math.max(Date.now(), cur ? (cur.updated || 0) + 1 : 0);
  pending[g][next.id] = next; save(); tell('edit'); setStatus('saving'); queue();
  return next;
}
const genId = (p = 'r') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- dates (US Central, same rules as scripts/reminders.py) ---------- */
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const D = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const daysBetween = (a, b) => Math.round((D(b) - D(a)) / 864e5);
function addMonths(s, n){
  const d = D(s), y = d.getUTCFullYear(), m = d.getUTCMonth() + n, day = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m, Math.min(day, last))));
}
function nextDue(s, repeat){
  if (repeat === 'daily') return addDays(s, 1);
  if (repeat === 'weekly') return addDays(s, 7);
  if (repeat === 'monthly') return addMonths(s, 1);
  if (repeat === 'yearly') return addMonths(s, 12);
  return null;
}
function advance(it){ let d = nextDue(it.due, it.repeat); const t = today(); while (d && d < t) d = nextDue(d, it.repeat); return d; }
/* a perk's current period: key, first day, last day */
function period(kind, t = today()){
  const y = +t.slice(0, 4), m = +t.slice(5, 7), pad = n => String(n).padStart(2, '0');
  const lastDay = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  if (kind === 'monthly') return { key: `${y}-${pad(m)}`, start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(lastDay(y, m))}` };
  if (kind === 'quarterly') { const q = Math.ceil(m / 3), s = (q - 1) * 3 + 1, e = s + 2; return { key: `${y}-Q${q}`, start: `${y}-${pad(s)}-01`, end: `${y}-${pad(e)}-${pad(lastDay(y, e))}` }; }
  if (kind === 'semiannual') { const h = m <= 6 ? 1 : 2; return { key: `${y}-H${h}`, start: `${y}-${h === 1 ? '01' : '07'}-01`, end: `${y}-${h === 1 ? '06-30' : '12-31'}` }; }
  return { key: `${y}`, start: `${y}-01-01`, end: `${y}-12-31` };
}
/* a to-do's age: its id starts with the base-36 time it was made (genId on the page and in todo_lib.py) */
function todoBorn(id){ const m = /^([0-9a-z]{8})/.exec(id || ''); if (!m) return null; const ms = parseInt(m[1], 36); return ms > 1.5e12 && ms < 4e12 ? new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }) : null; }

addEventListener('dh-fire', attach);
addEventListener('online', () => queue(300));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') queue(300); });
addEventListener('storage', e => { if (e.key !== LS || !e.newValue) return; try { const j = JSON.parse(e.newValue); for (const g of GROUPS) { server[g] = (j.s && j.s[g]) || server[g]; pending[g] = (j.p && j.p[g]) || pending[g]; } todos = j.t || todos; tell('remote'); } catch {} });
if (window.__dhFire) attach();

const live = g => Object.values(view(g)).filter(r => r && !r.deleted);
window.DHRem = {
  all: () => live('items').filter(r => r.text && r.due),
  list: g => live(g),
  get: (id, g = 'items') => { const r = view(g)[id]; return r && !r.deleted ? clone(r) : null; },
  put: (a, b) => b === undefined ? put('items', a) : put(a, b),
  todos: () => todos.slice(),
  genId, today, addDays, daysBetween, advance, period, todoBorn,
  remove: (id, g = 'items') => { const r = view(g)[id]; if (r) put(g, { ...r, deleted: true }); },
  status: () => status, loaded: () => seen || Object.keys(server.items).length > 0,
  /* every entry of a group, deleted ones included (link/hub.js needs to see what he deleted) */
  raw: g => clone(view(g)), synced: () => confirmed,
  on: f => { subs.add(f); return () => subs.delete(f); }
};
})();
