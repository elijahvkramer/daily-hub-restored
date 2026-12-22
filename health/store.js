/* Health tab, part 1: the record.
   One last-write-wins map (key -> [value, time]). It is encrypted with the site passphrase before it is saved
   on this device or synced, so nothing readable is ever stored in this repo or in Firestore. */
(() => {
'use strict';
const LS = 'dh-health-v1', SALT = Uint8Array.from([151,22,203,64,9,118,240,37,88,171,5,226,73,132,199,14]);
const chunkOf = k => /^(day|mind)\//.test(k) ? 'm' + k.split('/')[1].slice(0, 7).replace('-', '') : 'base';
const M = new Map(), seen = {}, dirty = new Set(), subs = new Set();
let key = null, ver = 0, status = 'idle', local = {}, fire = null, busy = false, again = false, timer = 0, ready = false, chain = Promise.resolve();
const b64e = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const pipe = async (u, S) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(S)).arrayBuffer());
const canZip = typeof CompressionStream === 'function';
async function setKey(pass){
  const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  key = await crypto.subtle.deriveKey({ name:'PBKDF2', salt:SALT, iterations:300000, hash:'SHA-256' }, km, { name:'AES-GCM', length:256 }, false, ['encrypt', 'decrypt']);
}
async function enc(o){
  let u = new TextEncoder().encode(JSON.stringify(o)); if (canZip) u = await pipe(u, new CompressionStream('gzip'));
  const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name:'AES-GCM', iv }, key, u)), r = new Uint8Array(12 + c.length);
  r.set(iv); r.set(c, 12); return (canZip ? 'z' : 'r') + b64e(r);
}
async function dec(s){
  const r = b64d(s.slice(1)); let u = new Uint8Array(await crypto.subtle.decrypt({ name:'AES-GCM', iv:r.subarray(0, 12) }, key, r.subarray(12)));
  if (s[0] === 'z') u = await pipe(u, new DecompressionStream('gzip')); return JSON.parse(new TextDecoder().decode(u));
}
const slice = c => { const o = {}; for (const [k, v] of M) if (chunkOf(k) === c) o[k] = v; return o; };
const tell = why => { ver++; subs.forEach(f => f(why)); };
const set = s => { if (s !== status) { status = s; subs.forEach(f => f('status')); } };
/* newest time wins, key by key, so a phone and a computer never overwrite each other's day */
function merge(o){ let ch = false; for (const k in o) { const a = M.get(k); if (!a || o[k][1] > a[1]) { M.set(k, o[k]); ch = true; } } return ch; }
const behind = (o, c) => { for (const [k, v] of M) if (chunkOf(k) === c && (!o[k] || o[k][1] < v[1])) return true; return false; };
function persist(cs){ chain = chain.then(async () => {
  if (!key) return; for (const c of cs) local[c] = await enc(slice(c));
  try { localStorage.setItem(LS, JSON.stringify({ c:local, d:[...dirty] })); } catch { set('full'); }
}).catch(e => console.error('Health: local save failed', e)); return chain; }
async function start(pass){
  if (ready) return; await setKey(pass);
  try { const j = JSON.parse(localStorage.getItem(LS) || '{}'); (j.d || []).forEach(c => dirty.add(c));
    for (const c in j.c || {}) { try { merge(await dec(j.c[c])); local[c] = j.c[c]; } catch { console.warn('Health: a saved piece on this device needs a different passphrase'); } } } catch {}
  ready = true; tell('load'); if (window.__dhHealthRemote) await pull(window.__dhHealthRemote); push();
}
async function pull(h){
  if (!ready || !h) return; let ch = false; const upd = [];
  for (const c in h) { if (typeof h[c] !== 'string' || seen[c] === h[c]) continue;
    try { const o = await dec(h[c]); seen[c] = h[c]; if (merge(o)) { ch = true; upd.push(c); } if (behind(o, c)) dirty.add(c); }
    catch { set('locked'); return; } }
  if (upd.length) persist(upd); if (ch) tell('remote'); if (dirty.size) queue(); else if (status !== 'refused') set('saved');
}
const queue = (ms = 900) => { clearTimeout(timer); timer = setTimeout(push, ms); };
async function push(){
  if (busy) { again = true; return; } if (!ready || !dirty.size) return;
  if (!fire || !fire.user() || !navigator.onLine) { set('device'); return; }
  busy = true; set('saving'); const cs = [...dirty], at = Object.fromEntries(cs.map(c => [c, ver])); let out = {}, got = {}, gone = false;
  try {
    await fire.F.runTransaction(fire.db, async tr => {
      out = {}; got = {}; gone = false; const s = await tr.get(fire.ref); if (!s.exists()) { gone = true; return; }
      const h = s.data().health || {}, w = {};
      for (const c of cs) { let o = {}; if (h[c]) { try { o = await dec(h[c]); } catch { const e = new Error('locked'); e.code = 'locked'; throw e; } } got[c] = o;
        const mine = slice(c); for (const k in o) if (!mine[k] || o[k][1] > mine[k][1]) mine[k] = o[k]; out[c] = await enc(mine); w['health.' + c] = out[c]; }
      tr.update(fire.ref, w);
    });
    if (gone) { set('device'); } else {
      let ch = false; for (const c of cs) { seen[c] = out[c]; if (merge(got[c])) ch = true; if (ver === at[c] || !again) dirty.delete(c); }
      persist(cs); set('saved'); if (ch) tell('remote');
    }
  } catch (e) { console.error('Health: sync', e && e.code); set(e && e.code === 'locked' ? 'locked' : e && e.code === 'permission-denied' ? 'refused' : 'device'); if (e && e.code !== 'locked' && e.code !== 'permission-denied') queue(15000); }
  busy = false; if (again) { again = false; queue(200); }
}
function put(k, v){ putAll({ [k]: v }); }
function putAll(o){ const cs = new Set(); for (const k in o) { const a = M.get(k), v = o[k] === undefined ? null : JSON.parse(JSON.stringify(o[k])); if (a && JSON.stringify(a[0]) === JSON.stringify(v)) continue;
    M.set(k, [v, Math.max(Date.now(), a ? a[1] + 1 : 0)]); cs.add(chunkOf(k)); dirty.add(chunkOf(k)); }
  if (!cs.size) return; if (busy) again = true; tell('edit'); persist(cs); set('saving'); queue(); }
const get = k => { const a = M.get(k); return a ? a[0] : null; };
let cache = {}, cv = -1; const memo = (n, f) => { if (cv !== ver) { cache = {}; cv = ver; } return n in cache ? cache[n] : (cache[n] = f()); };
const all = p => memo('all:' + p, () => { const o = []; for (const [k, v] of M) if (k.startsWith(p + '/') && v[0] != null) o.push({ id:k.slice(p.length + 1), ...v[0] }); return o.sort((a, b) => (a.order ?? 99) - (b.order ?? 99)); });
const days = () => memo('days', () => { const o = {}; for (const [k, v] of M) if (k.startsWith('day/') && v[0] != null) { const p = k.split('/'); (o[p[1]] ??= { date:p[1] })[p.slice(2).join('/')] = v[0]; } return o; });
addEventListener('dh-health-remote', () => { fire = window.__dhFire || fire; pull(window.__dhHealthRemote); });
addEventListener('dh-fire', () => { fire = window.__dhFire; queue(50); });
addEventListener('online', () => queue(300));
addEventListener('storage', async e => { if (e.key !== LS || !e.newValue || !ready) return; let ch = false; try { const j = JSON.parse(e.newValue); for (const c in j.c) if (j.c[c] !== local[c] && merge(await dec(j.c[c]))) ch = true; } catch {} if (ch) tell('remote'); });
if (window.__dhFire) fire = window.__dhFire;
const wait = setInterval(() => { let p = null; try { p = PASS; } catch {} if (p) { clearInterval(wait); start(p); } }, 400);
window.DHHealth = { start, get, put, putAll, all, days, memo, on:f => subs.add(f), status:() => status, ready:() => ready, count:() => M.size, flush:push,
  dump:() => { const o = {}; for (const [k, v] of M) if (v[0] != null) o[k] = v[0]; return o; } };
})();
