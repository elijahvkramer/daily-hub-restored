/* Daily Hub live data in Firestore (Dec 2026). See docs/HUB_DATA.md.

   Cloud jobs (Claude scheduled tasks, no computer needed) publish data files into Firestore
   instead of committing them to GitHub. Each file sits in doc todos/hub (or todos/hubhist for the
   big price history) under files.<key>, as {at: ISO time, env: JSON string}. env is the same
   envelope the file on GitHub Pages would hold, except cloud jobs seal with the hub public key
   ({v:"pk1", kid:"hub", k, iv, ct}: RSA-OAEP-SHA256 wrapping an AES-256-GCM key), so no passphrase
   ever lives in the cloud. The private key is in todos/hubkey, locked with the site passphrase;
   this page makes the key pair the first time it is unlocked.

   fetchDataFile() asks DHHub.pick(path, fileResult): the hub copy wins when there is one, else the
   GitHub copy. So moving a job to the hub is just: start publishing there. */
(function(){
  const DOCS = ["hub", "hubhist"];
  const keyOf = p => p.replace(/[^A-Za-z0-9]/g, "_");
  let snap = null, snapAt = 0, loading = null, privP = null;

  const fire = () => new Promise(res => {
    if(window.__dhFire) return res(window.__dhFire);
    const t = setTimeout(() => res(null), 5000);
    window.addEventListener("dh-fire", () => { clearTimeout(t); res(window.__dhFire); }, { once:true });
  });

  async function load(){
    if(snap && Date.now() - snapAt < 60000) return snap;
    if(loading) return loading;
    loading = (async () => {
      const fx = await fire(); if(!fx) return snap || {};
      const out = {};
      for(const id of DOCS){
        try{
          const s = await fx.F.getDoc(fx.F.doc(fx.db, "todos", id));
          const f = (s.exists() && s.data().files) || {};
          Object.keys(f).forEach(k => { out[k] = f[k]; });
        }catch(e){ /* offline or denied: the GitHub copy still works */ }
      }
      snap = out; snapAt = Date.now(); return out;
    })().finally(() => { loading = null; });
    return loading;
  }

  const union = (a, b) => [...new Set([...(a || []), ...(b || [])])].sort().reverse();
  function mergeManifest(file, hub){
    if(!file) return hub; if(!hub) return file;
    const m = { ...file };
    Object.keys(hub).forEach(k => { if(Array.isArray(hub[k])) m[k] = union(file[k], hub[k]); });
    if(hub.updated && (!file.updated || hub.updated > file.updated)) m.updated = hub.updated;
    return m;
  }

  /* The dates that really have a hub file. Several jobs rewrite the manifest on their own schedules, and one
     that knew nothing about news dropped every news date (Dec 23-28, 2026: the News tab sat on Dec 22 while
     new editions arrived daily). So the files themselves are the record, whatever the manifest says. */
  const DATED = /^data_(market|news|calendar)_(\d{4})_(\d\d)_(\d\d)_json_enc$/;
  function datesFromFiles(files){
    const out = { market: [], news: [], calendar: [] }; let at = "";
    Object.keys(files).forEach(k => {
      const m = DATED.exec(k); if(!m) return;
      out[m[1]].push(`${m[2]}-${m[3]}-${m[4]}`);
      if((files[k].at || "") > at) at = files[k].at;
    });
    if(at) out.updated = at;
    return out;
  }

  /* file = {json, at} from GitHub Pages (or null if missing). Returns the JSON to use. */
  async function pick(path, file){
    // before Firebase is up (the lock screen), never hold the page: use the file, warm the cache
    if(file && !window.__dhFire && !snap && path !== "data/manifest.json"){ load().catch(() => {}); return file.json; }
    let hub = null;
    try{ hub = (await load())[keyOf(path)] || null; }catch(e){}
    let hj = null; try{ hj = hub ? JSON.parse(hub.env) : null; }catch(e){}
    if(path === "data/manifest.json") return mergeManifest(mergeManifest(file && file.json, hj), datesFromFiles(await load()));
    // the hub copy wins whenever it exists: GitHub Pages stamps every file with the last deploy time,
    // so a file's date says nothing about its data. Only jobs that run reliably publish to the hub.
    if(hj) return hj;
    if(file) return file.json;
    throw new Error("missing");
  }

  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const b64e = u => { let s = ""; u = new Uint8Array(u); for(let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };

  async function lockWithPass(obj, pass){
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const km = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
    const k = await crypto.subtle.deriveKey({ name:"PBKDF2", salt, iterations:300000, hash:"SHA-256" }, km, { name:"AES-GCM", length:256 }, false, ["encrypt"]);
    const ct = await crypto.subtle.encrypt({ name:"AES-GCM", iv }, k, new TextEncoder().encode(JSON.stringify(obj)));
    return { v:1, kdf:"PBKDF2-SHA256", iter:300000, salt:b64e(salt), iv:b64e(iv), ct:b64e(ct) };
  }

  /* Called once the passphrase is known: load the private key, or make the pair if none exists. */
  function unlock(pass){
    if(privP) return privP;
    privP = (async () => {
      const fx = await fire(); if(!fx) throw new Error("no firestore");
      const ref = fx.F.doc(fx.db, "todos", "hubkey");
      let s = await fx.F.getDoc(ref);
      if(!s.exists()){
        const p = await crypto.subtle.generateKey({ name:"RSA-OAEP", modulusLength:3072, publicExponent:new Uint8Array([1,0,1]), hash:"SHA-256" }, true, ["encrypt","decrypt"]);
        const pub = b64e(await crypto.subtle.exportKey("spki", p.publicKey));
        const priv = await lockWithPass({ pkcs8: b64e(await crypto.subtle.exportKey("pkcs8", p.privateKey)) }, pass);
        await fx.F.runTransaction(fx.db, async tr => {
          const cur = await tr.get(ref);
          if(!cur.exists()) tr.set(ref, { pub, priv: JSON.stringify(priv), made: new Date().toISOString() });
        });
        s = await fx.F.getDoc(ref);
      }
      const kf = await window.decryptEntry(JSON.parse(s.data().priv), pass);
      return crypto.subtle.importKey("pkcs8", b64(kf.pkcs8), { name:"RSA-OAEP", hash:"SHA-256" }, false, ["decrypt"]);
    })().catch(e => { privP = null; throw e; });
    return privP;
  }

  async function open(env, pass){
    const priv = await unlock(pass);
    const raw = await crypto.subtle.decrypt({ name:"RSA-OAEP" }, priv, b64(env.k));
    const aes = await crypto.subtle.importKey("raw", raw, { name:"AES-GCM" }, false, ["decrypt"]);
    const pt = await crypto.subtle.decrypt({ name:"AES-GCM", iv:b64(env.iv) }, aes, b64(env.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  }

  /* when each file was last published to the hub, for "updated" notes */
  async function stamp(path){ try{ const h = (await load())[keyOf(path)]; return h ? h.at : null; }catch(e){ return null; } }

  /* story link -> picture, written by the photo job (scripts/story_photos.py), one entry per photo */
  async function photos(){
    const out = {};
    try{
      const files = await load();
      Object.keys(files).filter(k => /^news_photo_\d+$/.test(k)).forEach(k => {
        try{ const e = JSON.parse(files[k].env); if(/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(e.img)) out[e.url] = e.img; }catch(err){}
      });
    }catch(e){}
    return out;
  }

  window.DHHub = { pick, open, unlock, stamp, photos, refresh(){ snapAt = 0; } };
  // the page may have unlocked before this file loaded (saved passphrase): make or load the key now
  const curPass = () => { try{ return (typeof PASS !== "undefined" && PASS) || null; }catch(e){ return null; } };
  if(curPass()) unlock(curPass()).catch(() => {});
  window.addEventListener("dh-fire", () => { if(curPass()) unlock(curPass()).catch(() => {}); });
  document.addEventListener("visibilitychange", () => { if(document.visibilityState === "visible") snapAt = 0; });
})();
