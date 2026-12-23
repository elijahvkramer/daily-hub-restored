/* Daily Hub in a Claude artifact: a small stand-in for the Firebase calls the site makes.
   The page's code still calls doc / getDoc / onSnapshot / runTransaction / deleteField, but the data now
   lives in this artifact's own database (claude.use("db")).

   Layout (docs/ARTIFACT.md): one logical Firestore doc, such as todos/main, is a collection of small docs
   at todos/main/f/<id>. A top-level field that holds a map is stored one key per doc (id "field~key"),
   any other field as one doc (id "field"). Each doc is {v: value}, or, for a value too big for one
   doc, chunks {c, i, n} at "<id>+<i>". scripts/adb.py writes the same layout. */

const sleep = ms => new Promise(r => setTimeout(r, ms));
let dbP = null;
function getDb(){
  if(!dbP) dbP = (async () => {
    for(let i = 0; i < 200 && !(window.claude && window.claude.use); i++) await sleep(50);
    if(!(window.claude && window.claude.use)) return null;
    try{ return await window.claude.use("db"); }catch(e){ return null; }
  })();
  return dbP;
}

const DEL = Object.freeze({ __dhDeleteField: true });
const CHUNK = 180000;
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const isMap = v => v && typeof v === "object" && !Array.isArray(v);

const esc = s => String(s).replace(/[^A-Za-z0-9_-]/g, ch => { const c = ch.charCodeAt(0); return c < 256 ? "." + c.toString(16).padStart(2, "0") : ".u" + c.toString(16).padStart(4, "0"); });
const unesc = s => s.replace(/\.u([0-9a-f]{4})|\.([0-9a-f]{2})/g, (m, a, b) => String.fromCharCode(parseInt(a || b, 16)));

/* logical object -> {docId: body} */
function toDocs(obj){
  const out = {};
  const put = (id, v) => {
    const s = JSON.stringify(v);
    if(s.length <= CHUNK){ out[id] = { v }; return; }
    const n = Math.ceil(s.length / CHUNK);
    for(let i = 0; i < n; i++) out[id + "+" + i] = { c: s.slice(i * CHUNK, (i + 1) * CHUNK), i, n };
  };
  for(const f of Object.keys(obj || {})){
    const v = obj[f];
    if(v === undefined) continue;
    if(isMap(v) && Object.keys(v).length){ for(const k of Object.keys(v)) if(v[k] !== undefined) put(esc(f) + "~" + esc(k), v[k]); }
    else put(esc(f), v);
  }
  return out;
}

/* [{id, body}] -> logical object (incomplete chunk sets are left out) */
function fromDocs(list){
  const obj = {}, parts = {};
  for(const { id, body } of list){
    if(!body) continue;
    const plus = id.lastIndexOf("+");
    if(plus > 0 && body.c !== undefined){ const base = id.slice(0, plus); (parts[base] = parts[base] || []).push(body); continue; }
    place(obj, id, body.v);
  }
  for(const base of Object.keys(parts)){
    const ps = parts[base].sort((a, b) => a.i - b.i);
    if(!ps.length || ps.length !== ps[0].n) continue;
    try{ place(obj, base, JSON.parse(ps.map(p => p.c).join(""))); }catch(e){}
  }
  return obj;
}
function place(obj, id, v){
  const t = id.indexOf("~");
  if(t < 0){ const f = unesc(id); if(isMap(v) && isMap(obj[f])) Object.assign(obj[f], v); else obj[f] = v; return; }
  const f = unesc(id.slice(0, t)), k = unesc(id.slice(t + 1));
  if(!isMap(obj[f])) obj[f] = {};
  obj[f][k] = v;
}

/* Firestore update semantics: "a.b.c" paths, DEL removes */
function applyUpdate(base, w){
  const o = clone(base) || {};
  for(const path of Object.keys(w)){
    const val = w[path], keys = path.split(".");
    let cur = o;
    for(let i = 0; i < keys.length - 1; i++){ if(!isMap(cur[keys[i]])){ if(val === DEL) { cur = null; break; } cur[keys[i]] = {}; } cur = cur[keys[i]]; }
    if(!cur) continue;
    const last = keys[keys.length - 1];
    if(val === DEL) delete cur[last]; else cur[last] = stripDel(clone(val));
  }
  return o;
}
function stripDel(v){ if(isMap(v)) for(const k of Object.keys(v)){ if(v[k] === DEL) delete v[k]; else stripDel(v[k]); } return v; }

const fcol = ref => ref.path + "/f";
const wrap = (obj, exists, meta) => ({
  id: ref => ref, exists: () => exists, data: () => exists ? clone(obj) : undefined,
  metadata: { fromCache: !!(meta && meta.fromCache), hasPendingWrites: !!(meta && meta.hasPendingWrites) }
});

async function readRaw(ref){
  const db = await getDb(); if(!db) throw Object.assign(new Error("database unavailable"), { code: "unavailable" });
  const qs = await db.collection(fcol(ref)).get();
  const list = qs.docs.map(d => ({ id: d.id, body: d.data() }));
  return { list, obj: fromDocs(list), exists: qs.size > 0 };
}

async function writeObj(ref, before, after, beforeList){
  const db = await getDb();
  const want = toDocs(after), have = {};
  (beforeList || []).forEach(d => { have[d.id] = d.body; });
  const sets = Object.keys(want).filter(id => JSON.stringify(want[id]) !== JSON.stringify(have[id]));
  const dels = Object.keys(have).filter(id => !(id in want));
  for(const id of sets) await withRetry(() => db.doc(fcol(ref) + "/" + id).set(want[id]));
  for(const id of dels) await withRetry(() => db.doc(fcol(ref) + "/" + id).delete());
}
async function withRetry(fn){
  try{ return await fn(); }
  catch(e){ if(e && (e.code === "unavailable" || e.code === "resource_exhausted")){ await sleep(400 + Math.random() * 600); return fn(); } throw e; }
}

const holder = "tab-" + Math.random().toString(36).slice(2, 10);
async function lease(ref){
  const db = await getDb(); if(!db) return;
  const l = db.doc(ref.path + "/l/lock");
  for(let i = 0; i < 24; i++){
    try{ const r = await l.acquire({ holder, ttlMs: 4000 }); if(r && r.acquired) return; }catch(e){ return; }
    await sleep(250);
  }
}

export const F = {
  initializeFirestore: () => ({ kind: "artifact-db" }),
  getFirestore: () => ({ kind: "artifact-db" }),
  persistentLocalCache: () => ({}),
  persistentMultipleTabManager: () => ({}),
  doc: (db, col, id) => ({ path: col + "/" + id, id }),
  deleteField: () => DEL,
  async getDoc(ref){ const r = await readRaw(ref); return wrap(r.obj, r.exists, { fromCache: false }); },
  onSnapshot(ref, a, b, c){
    const next = typeof a === "function" ? a : b, err = typeof a === "function" ? b : c;
    let unsub = null, dead = false;
    getDb().then(db => {
      if(dead) return;
      if(!db){ if(err) err(Object.assign(new Error("database unavailable"), { code: "unavailable" })); return; }
      unsub = db.collection(fcol(ref)).onSnapshot(qs => {
        const list = qs.docs.map(d => ({ id: d.id, body: d.data() }));
        try{ next(wrap(fromDocs(list), qs.size > 0, qs.metadata)); }catch(e){ console.error("Daily Hub: snapshot handler failed", e); }
      }, e => { if(err) err(e); });
    });
    return () => { dead = true; if(unsub) unsub(); };
  },
  async runTransaction(db, fn){
    const reads = new Map(), writes = new Map();
    const tr = {
      async get(ref){ await lease(ref); const r = await readRaw(ref); reads.set(ref.path, { ref, ...r }); return wrap(r.obj, r.exists, { fromCache: false }); },
      update(ref, w){ const cur = writes.get(ref.path) || { ref, ops: [] }; cur.ops.push({ t: "update", w }); writes.set(ref.path, cur); return tr; },
      set(ref, d){ const cur = writes.get(ref.path) || { ref, ops: [] }; cur.ops.push({ t: "set", d }); writes.set(ref.path, cur); return tr; },
      delete(ref){ const cur = writes.get(ref.path) || { ref, ops: [] }; cur.ops.push({ t: "del" }); writes.set(ref.path, cur); return tr; }
    };
    const result = await fn(tr);
    for(const { ref, ops } of writes.values()){
      let r = reads.get(ref.path);
      if(!r){ await lease(ref); r = { ref, ...(await readRaw(ref)) }; }
      let obj = r.exists ? r.obj : null;
      for(const op of ops){
        if(op.t === "set") obj = stripDel(clone(op.d));
        else if(op.t === "del") obj = {};
        else { if(!obj) throw Object.assign(new Error("No document to update: " + ref.path), { code: "not-found" }); obj = applyUpdate(obj, op.w); }
      }
      await writeObj(ref, r.obj, obj || {}, r.list);
    }
    return result;
  }
};

export const A = { initializeApp: () => ({ kind: "artifact-app" }) };

export const AU = {
  getAuth: () => ({ currentUser: null }),
  onAuthStateChanged(auth, cb){
    let live = true;
    getDb().then(db => { if(!live) return; auth.currentUser = db ? { uid: "artifact-owner", isAnonymous: false } : null; cb(auth.currentUser); });
    return () => { live = false; };
  },
  async signInAnonymously(auth){ const db = await getDb(); if(!db) throw Object.assign(new Error("Sign in to Claude to sync"), { code: "auth/unavailable" }); auth.currentUser = { uid: "artifact-owner" }; return { user: auth.currentUser }; }
};

export const _test = { toDocs, fromDocs, applyUpdate, DEL };
