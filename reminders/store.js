/* Reminders tab, part 1: the record. Shared with Claude (scripts/reminders.py), so it is plain, not encrypted,
   like the to-do list. Firestore doc todos/main, field `reminders` = { v:1, items:{ <id>: reminder } }.
   Each reminder is its own field and the newest `updated` wins, so the phone, the computer and Claude never
   overwrite each other. Deleted reminders stay as { deleted:true } for 60 days so a stale copy can't bring them back.
   reminder = { id, text, due:"YYYY-MM-DD", time:"HH:MM"|"", repeat:none|daily|weekly|monthly|yearly,
                alerts:[days before, 0 = on the day], note, done, doneAt, by:eli|claude, created, updated, sent:[keys] } */
(() => {
'use strict';
const LS = 'dh-rem-v1', KEEP_DELETED = 60 * 864e5;
let server = {}, pending = {}, fire = null, unsub = null, busy = false, again = false, timer = 0, status = 'idle', seen = false;
const subs = new Set();
try { const j = JSON.parse(localStorage.getItem(LS) || '{}'); server = j.s || {}; pending = j.p || {}; } catch {}
const clone = o => JSON.parse(JSON.stringify(o));
const save = () => { try { localStorage.setItem(LS, JSON.stringify({ s: server, p: pending })); } catch {} };
const tell = why => subs.forEach(f => { try { f(why); } catch (e) { console.error('Reminders:', e); } });
const setStatus = s => { if (s !== status) { status = s; tell('status'); } };
const union = (a, b) => [...new Set([...(a || []), ...(b || [])])].slice(-20);

function view(){
  const out = {};
  for (const id in server) out[id] = server[id];
  for (const id in pending) if (!out[id] || (pending[id].updated || 0) > (out[id].updated || 0)) out[id] = { ...pending[id], sent: union(out[id] && out[id].sent, pending[id].sent) };
  return out;
}
function onServer(items){
  server = items || {}; seen = true;
  for (const id in pending) if (server[id] && (server[id].updated || 0) >= (pending[id].updated || 0)) delete pending[id];
  save(); tell('remote'); if (Object.keys(pending).length) queue(200); else setStatus('saved');
}
function attach(){
  fire = window.__dhFire || fire; if (!fire || unsub) return;
  const ref = fire.F.doc(fire.db, 'todos', 'main');
  unsub = fire.F.onSnapshot(ref, snap => {
    if (!snap.exists()) return;
    const r = snap.data().reminders; onServer(r && r.items ? clone(r.items) : {});
  }, err => { console.error('Reminders: listener', err); setStatus('device'); });
  queue(100);
}
const queue = (ms = 600) => { clearTimeout(timer); timer = setTimeout(flush, ms); };
async function flush(){
  if (busy) { again = true; return; }
  const ids = Object.keys(pending);
  const now = Date.now();
  const prune = Object.keys(server).filter(id => server[id].deleted && now - (server[id].updated || 0) > KEEP_DELETED && !pending[id]);
  if (!ids.length && !prune.length) return;
  if (!fire || !fire.user() || !navigator.onLine) { setStatus('device'); return; }
  busy = true; setStatus('saving');
  const sentAt = Object.fromEntries(ids.map(id => [id, pending[id].updated]));
  try {
    const ref = fire.F.doc(fire.db, 'todos', 'main');
    await fire.F.runTransaction(fire.db, async tr => {
      const snap = await tr.get(ref); if (!snap.exists()) throw Object.assign(new Error('missing'), { code: 'missing' });
      const r = snap.data().reminders, cur = (r && r.items) || {}, w = { 'reminders.v': 1 };
      for (const id of ids) {
        const mine = pending[id], theirs = cur[id];
        if (theirs && (theirs.updated || 0) >= (mine.updated || 0)) continue;   // a newer edit elsewhere wins
        w['reminders.items.' + id] = { ...mine, sent: union(theirs && theirs.sent, mine.sent) };
      }
      for (const id of prune) if (cur[id] && cur[id].deleted && now - (cur[id].updated || 0) > KEEP_DELETED) w['reminders.items.' + id] = fire.F.deleteField();
      if (Object.keys(w).length > 1) tr.update(ref, w);
    });
    for (const id of ids) if (pending[id] && pending[id].updated === sentAt[id]) { server[id] = { ...pending[id], sent: union(server[id] && server[id].sent, pending[id].sent) }; delete pending[id]; }
    for (const id of prune) delete server[id];
    save(); setStatus('saved');
  } catch (e) {
    console.error('Reminders: save', e && e.code);
    setStatus(e && e.code === 'permission-denied' ? 'refused' : 'device'); queue(15000);
  }
  busy = false; if (again) { again = false; queue(150); }
}
function put(item){
  const cur = view()[item.id];
  const next = clone(item); next.updated = Math.max(Date.now(), cur ? (cur.updated || 0) + 1 : 0);
  pending[next.id] = next; save(); tell('edit'); setStatus('saving'); queue();
  return next;
}
const genId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- dates (US Central, same rules as scripts/reminders.py) ---------- */
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const nowCT = () => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', hour12: false, hour: '2-digit', minute: '2-digit' }).format(new Date()); return p.replace(/^24/, '00'); };
const D = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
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
function advance(it){
  let d = nextDue(it.due, it.repeat); const t = today();
  while (d && d < t) d = nextDue(d, it.repeat);
  return d;
}

addEventListener('dh-fire', attach);
addEventListener('online', () => queue(300));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') queue(300); });
addEventListener('storage', e => { if (e.key !== LS || !e.newValue) return; try { const j = JSON.parse(e.newValue); server = j.s || server; pending = j.p || pending; tell('remote'); } catch {} });
if (window.__dhFire) attach();

window.DHRem = {
  all: () => Object.values(view()).filter(r => r && !r.deleted && r.text && r.due),
  get: id => { const r = view()[id]; return r && !r.deleted ? clone(r) : null; },
  put, genId, today, nowCT, addDays, advance,
  remove: id => { const r = view()[id]; if (r) put({ ...r, deleted: true }); },
  status: () => status, loaded: () => seen || Object.keys(server).length > 0,
  on: f => { subs.add(f); return () => subs.delete(f); }
};
})();
