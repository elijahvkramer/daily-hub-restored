/* Budget tab, part 1: the record (same design as health/store.js).
   One last-write-wins map (key -> [value, time]). It is encrypted with the site passphrase before it is saved
   on this device or synced, so nothing readable is ever stored in this repo or in Firestore. */
(() => {
'use strict';
const LS = 'dh-budget-v1', SALT = Uint8Array.from([44,201,87,163,12,250,139,66,31,178,94,7,215,120,58,233]);
/* Firestore allows 1 MiB per document and this one is shared with Friends and Health: stop well short of it */
const DOC_MAX = 960000;
const chunkOf = k => k.startsWith('tx/') ? 't' + k.split('/')[1] : 'base';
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
}).catch(e => console.error('Budget: local save failed', e)); return chain; }
async function start(pass){
  if (ready) return; await setKey(pass);
  try { const j = JSON.parse(localStorage.getItem(LS) || '{}'); (j.d || []).forEach(c => dirty.add(c));
    for (const c in j.c || {}) { try { merge(await dec(j.c[c])); local[c] = j.c[c]; } catch { console.warn('Budget: a saved piece on this device needs a different passphrase'); } } } catch {}
  ready = true; tell('load'); if (window.__dhBudgetRemote) await pull(window.__dhBudgetRemote); push();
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
      const h = s.data().budget || {}, w = {};
      for (const c of cs) { let o = {}; if (h[c]) { try { o = await dec(h[c]); } catch { const e = new Error('locked'); e.code = 'locked'; throw e; } } got[c] = o;
        const mine = slice(c); for (const k in o) if (!mine[k] || o[k][1] > mine[k][1]) mine[k] = o[k]; out[c] = await enc(mine); w['budget.' + c] = out[c]; }
      const size = JSON.stringify(s.data()).length + cs.reduce((n, c) => n + out[c].length - (h[c] || '').length, 0);
      if (size > DOC_MAX) { const e = new Error('toobig'); e.code = 'toobig'; throw e; }
      tr.update(fire.ref, w);
    });
    if (gone) { set('device'); } else {
      let ch = false; for (const c of cs) { seen[c] = out[c]; if (merge(got[c])) ch = true; if (ver === at[c] || !again) dirty.delete(c); }
      persist(cs); set('saved'); if (ch) tell('remote');
    }
  } catch (e) { console.error('Budget: sync', e && e.code); set(e && (e.code === 'locked' || e.code === 'toobig') ? e.code : e && e.code === 'permission-denied' ? 'refused' : 'device'); if (e && !['locked', 'toobig', 'permission-denied'].includes(e.code)) queue(15000); }
  busy = false; if (again) { again = false; queue(200); }
}
function put(k, v){ putAll({ [k]: v }); }
function putAll(o){ const cs = new Set(); for (const k in o) { const a = M.get(k), v = o[k] === undefined ? null : JSON.parse(JSON.stringify(o[k])); if (a && JSON.stringify(a[0]) === JSON.stringify(v)) continue;
    M.set(k, [v, Math.max(Date.now(), a ? a[1] + 1 : 0)]); cs.add(chunkOf(k)); dirty.add(chunkOf(k)); }
  if (!cs.size) return; if (busy) again = true; tell('edit'); persist(cs); set('saving'); queue(); }
const get = k => { const a = M.get(k); return a ? a[0] : null; };
addEventListener('dh-budget-remote', () => { fire = window.__dhFire || fire; pull(window.__dhBudgetRemote); });
addEventListener('dh-fire', () => { fire = window.__dhFire; queue(50); });
addEventListener('online', () => queue(300));
addEventListener('storage', async e => { if (e.key !== LS || !e.newValue || !ready) return; let ch = false; try { const j = JSON.parse(e.newValue); for (const c in j.c) if (j.c[c] !== local[c] && merge(await dec(j.c[c]))) ch = true; } catch {} if (ch) tell('remote'); });
if (window.__dhFire) fire = window.__dhFire;
const wait = setInterval(() => { let p = null; try { p = PASS; } catch {} if (p) { clearInterval(wait); start(p); } }, 400);
/* Claude's drop-off key: statements sent from a chat are sealed with the public half, and only this
   record (so only the passphrase) can open them. Made once, then synced like everything else. */
async function pub(){
  let k = get('key/rsa');
  if (!k) { const p = await crypto.subtle.generateKey({ name:'RSA-OAEP', modulusLength:3072, publicExponent:new Uint8Array([1, 0, 1]), hash:'SHA-256' }, true, ['encrypt', 'decrypt']);
    k = { priv:b64e(new Uint8Array(await crypto.subtle.exportKey('pkcs8', p.privateKey))), pub:b64e(new Uint8Array(await crypto.subtle.exportKey('spki', p.publicKey))) }; put('key/rsa', k); }
  return k.pub;
}
async function open(env){
  const k = get('key/rsa'); if (!k) throw new Error('nokey');
  const p = await crypto.subtle.importKey('pkcs8', b64d(k.priv), { name:'RSA-OAEP', hash:'SHA-256' }, false, ['decrypt']);
  const a = await crypto.subtle.importKey('raw', await crypto.subtle.decrypt({ name:'RSA-OAEP' }, p, b64d(env.wk)), { name:'AES-GCM' }, false, ['decrypt']);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name:'AES-GCM', iv:b64d(env.iv) }, a, b64d(env.ct))));
}
window.DHBudget = { start, get, put, putAll, on:f => subs.add(f), status:() => status, ready:() => ready, ver:() => ver, count:() => M.size, flush:push, pub, open,
  dump:() => { const o = {}; for (const [k, v] of M) if (v[0] != null) o[k] = v[0]; return o; } };
})();
