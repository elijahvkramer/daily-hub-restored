/* Daily Hub on a phone (Dec 28, 2026). See docs/PHONE.md.
   1. "More" in the bottom bar: the tabs that don't fit there (Portfolio, Weather, Friends), and Lock on narrow screens.
   2. A 6-digit PIN for this phone only. The computer keeps the typed passphrase.
   The PIN never leaves the device and is never stored. The passphrase is sealed with a key made from the PIN,
   then sealed again with a random key that this browser won't hand out (IndexedDB, non-extractable).
   Five wrong PINs erase the sealed copy and the passphrase is needed again. */
(function(){
  "use strict";
  var KEY = "dh-pin", TRIES = "dh-pin-tries", MAX = 5, ROUNDS = 600000, LEN = 6;
  var $id = function(id){ return document.getElementById(id); };

  function isPhone(){
    if(/iPhone|iPod|Android.+Mobile/.test(navigator.userAgent || "")) return true;
    return !!(window.matchMedia && matchMedia("(pointer:coarse)").matches && Math.min(screen.width, screen.height) <= 500);
  }
  function read(){ try{ return JSON.parse(localStorage.getItem(KEY) || "null"); }catch(e){ return null; } }
  function has(){ return isPhone() && !!read(); }
  function tries(){ return +localStorage.getItem(TRIES) || 0; }

  var enc = function(buf){ var b = new Uint8Array(buf), s = ""; for(var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); };
  var dec = function(s){ return Uint8Array.from(atob(s), function(c){ return c.charCodeAt(0); }); };

  /* the device key: made here, usable here, not exportable */
  function idb(mode, run){
    return new Promise(function(res, rej){
      var open = indexedDB.open("dh-pin", 1);
      open.onupgradeneeded = function(){ open.result.createObjectStore("k"); };
      open.onerror = function(){ rej(open.error); };
      open.onsuccess = function(){
        var db = open.result, tx = db.transaction("k", mode), req = run(tx.objectStore("k"));
        tx.oncomplete = function(){ db.close(); res(req && req.result); };
        tx.onerror = tx.onabort = function(){ db.close(); rej(tx.error); };
      };
    });
  }
  async function pinKey(pin, salt){
    var base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: ROUNDS }, base,
      { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function seal(key, bytes){
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, bytes));
    var out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out;
  }
  async function unseal(key, box){
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.slice(0, 12) }, key, box.slice(12)));
  }

  async function save(pin, pass){
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var box = await seal(await pinKey(pin, salt), new TextEncoder().encode(pass));
    var dk = false;
    try{
      var key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await idb("readwrite", function(s){ return s.put(key, "device"); });
      box = await seal(key, box); dk = true;
    }catch(e){ /* no IndexedDB here: the PIN layer alone */ }
    localStorage.setItem(KEY, JSON.stringify({ v: 1, salt: enc(salt), box: enc(box), dk: dk }));
    localStorage.removeItem(TRIES);
    localStorage.removeItem("dh-pass");                 // no readable copy left behind: the PIN is asked every time
  }

  function forget(){
    localStorage.removeItem(KEY); localStorage.removeItem(TRIES);
    try{ idb("readwrite", function(s){ return s.delete("device"); }).catch(function(){}); }catch(e){}
  }

  /* -> {pass} | {wrong: tries left} | {gone: true} */
  async function open(pin){
    var rec = read(); if(!rec || tries() >= MAX){ forget(); return { gone: true }; }
    var box = dec(rec.box);
    if(rec.dk){
      var key;
      try{ key = await idb("readonly", function(s){ return s.get("device"); }); }
      catch(e){ throw new Error("storage"); }
      if(!key){ forget(); return { gone: true }; }
      try{ box = await unseal(key, box); }catch(e){ forget(); return { gone: true }; }
    }
    var n = tries() + 1; localStorage.setItem(TRIES, n);   // counted before the check, so closing the page can't reset it
    try{
      var bytes = await unseal(await pinKey(pin, dec(rec.salt)), box);
      localStorage.removeItem(TRIES);
      return { pass: new TextDecoder().decode(bytes) };
    }catch(e){
      if(n >= MAX){ forget(); return { gone: true }; }
      return { wrong: MAX - n };
    }
  }

  /* ---------- look ---------- */
  var css = document.createElement("style");
  css.textContent = [
    "#tabBar #tbMore svg circle{fill:currentColor;stroke:none}",
    "@media(max-width:820px){html body #tabBar button{min-width:0;padding-left:0;padding-right:0;font-size:10px;letter-spacing:-.01em;text-transform:none}}",
    /* narrow phones: Theme and Lock were pushed off the right edge of the top bar */
    "@media(max-width:520px){html body .topbar .wordmark .name{display:none}html body .topbar .top-right{gap:8px;margin-left:auto}html body #siteLock{display:none}}",
    ".ph-back{position:fixed;inset:0;z-index:140;background:rgba(10,12,18,.45);display:flex;align-items:flex-end;justify-content:center;overflow:auto}",
    ".ph-sheet{width:100%;max-width:440px;margin-top:auto;border-radius:24px 24px 0 0;padding:14px 14px calc(16px + env(safe-area-inset-bottom));",
    "background:color-mix(in srgb,var(--paper) 96%,transparent);color:var(--ink);border:1px solid var(--hairline);box-shadow:0 -18px 50px -18px rgba(0,0,0,.45);",
    "-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px)}",
    ".ph-sheet h4{margin:4px 4px 10px;font-size:12px;font-weight:800;color:var(--muted)}",
    ".ph-row{display:flex;align-items:center;gap:12px;width:100%;appearance:none;border:0;background:transparent;color:inherit;font:inherit;",
    "font-size:16px;font-weight:700;text-align:left;padding:13px 8px;border-radius:14px;cursor:pointer}",
    ".ph-row:active,.ph-row.on{background:color-mix(in srgb,var(--ink) 9%,transparent)}",
    ".ph-row svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}",
    ".ph-sep{height:1px;background:var(--hairline);margin:8px 4px}",
    ".ph-pad{color:var(--ink);text-align:center}",
    ".ph-title{font-size:16px;font-weight:800;margin:2px 0 4px}",
    ".ph-msg{font-size:13px;font-weight:600;color:var(--muted);min-height:19px}",
    ".ph-dots{display:flex;justify-content:center;gap:14px;margin:14px 0 18px}",
    ".ph-dots i{width:13px;height:13px;border-radius:50%;border:1.6px solid var(--ink)}",
    ".ph-dots i.on{background:var(--ink)}",
    ".ph-keys{display:grid;grid-template-columns:repeat(3,68px);justify-content:center;gap:12px 22px}",
    ".ph-keys button{width:68px;height:68px;border-radius:50%;appearance:none;border:0;cursor:pointer;font:inherit;font-size:27px;font-weight:600;",
    "color:var(--ink);background:color-mix(in srgb,var(--ink) 9%,transparent);touch-action:manipulation;-webkit-tap-highlight-color:transparent}",
    ".ph-keys button:active{background:color-mix(in srgb,var(--ink) 22%,transparent)}",
    ".ph-keys button.ph-plain{background:transparent;font-size:14px;font-weight:800}",
    ".ph-keys button:disabled{opacity:.4}",
    ".ph-link{appearance:none;border:0;background:transparent;color:var(--muted);font:inherit;font-size:13.5px;font-weight:800;margin-top:16px;padding:8px 12px;cursor:pointer;text-decoration:underline}",
    "#gate.ph-on{overflow:auto}#gate.ph-on .gate-box{margin:auto}#gate.ph-on .gate-box>p{display:none}",
    "@media(max-height:700px){.ph-keys{grid-template-columns:repeat(3,58px);gap:8px 20px}.ph-keys button{width:58px;height:58px;font-size:23px}}"
  ].join("\n");
  document.head.appendChild(css);

  /* dots + number pad; onFull(pin) runs when six digits are in */
  function pad(title, onFull){
    var el = document.createElement("div"); el.className = "ph-pad";
    el.innerHTML = '<div class="ph-title"></div><div class="ph-msg" role="status" aria-live="polite"></div>' +
      '<div class="ph-dots" aria-hidden="true">' + new Array(LEN + 1).join("<i></i>") + '</div><div class="ph-keys">' +
      [1,2,3,4,5,6,7,8,9].map(function(n){ return '<button type="button" data-k="' + n + '">' + n + '</button>'; }).join("") +
      '<span></span><button type="button" data-k="0">0</button><button type="button" class="ph-plain" data-k="del" aria-label="Delete a digit">Delete</button></div>';
    var v = "", busy = false;
    var dots = el.querySelectorAll(".ph-dots i"), t = el.querySelector(".ph-title"), m = el.querySelector(".ph-msg");
    function paint(){ dots.forEach(function(d, i){ d.classList.toggle("on", i < v.length); }); }
    function lock(on){ busy = on; el.querySelectorAll(".ph-keys button").forEach(function(b){ b.disabled = on; }); }
    t.textContent = title;
    el.addEventListener("click", function(e){
      var b = e.target.closest("button[data-k]"); if(!b || busy) return;
      var k = b.getAttribute("data-k");
      if(k === "del") v = v.slice(0, -1); else if(v.length < LEN) v += k;
      paint();
      if(v.length === LEN){ lock(true); var pin = v; setTimeout(async function(){ try{ await onFull(pin); } finally { v = ""; paint(); lock(false); } }, 80); }
    });
    return { el: el, say: function(s){ m.textContent = s || ""; }, title: function(s){ t.textContent = s; } };
  }

  /* ---------- the lock screen ---------- */
  /* check(pass) opens the hub and throws if that passphrase no longer works */
  function gate(check){
    var g = $id("gate"), box = g.querySelector(".gate-box"), form = $id("gateForm"), rem = box.querySelector(".gate-remember"), err = $id("gateErr");
    var wrap = document.createElement("div"), swap = document.createElement("button");
    swap.type = "button"; swap.className = "ph-link";
    var p = pad("Enter your PIN", async function(pin){
      p.say("Checking…");
      var got;
      try{ got = await open(pin); }catch(e){ p.say("This phone's storage didn't answer. Try again or use your passphrase."); return; }
      if(got.wrong){ p.say("Wrong PIN. " + got.wrong + (got.wrong === 1 ? " try left." : " tries left.")); return; }
      if(got.gone){ toPassphrase("The PIN was turned off. Use your passphrase, then set a new PIN under More."); return; }
      try{ await check(got.pass); }
      catch(e){
        if(e && e.name === "OperationError"){ forget(); toPassphrase("Your passphrase changed. Type the new one, then set a new PIN under More."); }
        else p.say("Couldn't open the data. Try again.");
      }
    });
    wrap.appendChild(p.el); wrap.appendChild(swap);
    box.insertBefore(wrap, form);
    function show(usePin){
      wrap.style.display = ""; p.el.style.display = usePin ? "" : "none";
      form.style.display = usePin ? "none" : ""; rem.style.display = "none";   // "Remember me" would skip the PIN
      g.classList.toggle("ph-on", usePin);
      swap.textContent = usePin ? "Use passphrase instead" : "Use PIN instead";
      swap.style.display = read() ? "" : "none";
      err.style.display = "none";
    }
    function toPassphrase(msg){ show(false); if(!read()) rem.style.display = ""; err.textContent = msg; err.style.display = "block"; }
    swap.addEventListener("click", function(){ var toPin = p.el.style.display === "none"; show(toPin); if(!toPin) $id("gatePass").focus(); });
    show(true);
  }

  /* ---------- setting it up, from inside the hub ---------- */
  function overlay(label){
    var back = document.createElement("div"); back.className = "ph-back";
    var sheet = document.createElement("div"); sheet.className = "ph-sheet";
    sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", label);
    back.appendChild(sheet); document.body.appendChild(back);
    function close(){ back.remove(); document.removeEventListener("keydown", esc); }
    function esc(e){ if(e.key === "Escape") close(); }
    back.addEventListener("click", function(e){ if(e.target === back) close(); });
    document.addEventListener("keydown", esc);
    return { sheet: sheet, close: close };
  }
  function tooEasy(pin){ return /^(\d)\1+$/.test(pin) || "01234567890".indexOf(pin) >= 0 || "09876543210".indexOf(pin) >= 0; }

  function setup(){
    var o = overlay("Set a PIN"), first = null;
    var p = pad("Choose a 6-digit PIN", async function(pin){
      if(first === null){
        if(tooEasy(pin)){ p.say("That one is easy to guess. Pick another."); return; }
        first = pin; p.title("Type it again"); p.say(""); return;
      }
      if(pin !== first){ first = null; p.title("Choose a 6-digit PIN"); p.say("Those didn't match. Start again."); return; }
      p.say("Saving…");
      try{ await save(pin, PASS); }catch(e){ first = null; p.title("Choose a 6-digit PIN"); p.say("This phone wouldn't save it. Try again."); return; }
      p.el.innerHTML = '<div class="ph-title">PIN is on</div><div class="ph-msg">Next time, unlock this phone with your PIN. Your computer still uses the passphrase.</div>';
      var ok = document.createElement("button"); ok.type = "button"; ok.className = "ph-link"; ok.textContent = "Done";
      ok.addEventListener("click", o.close); p.el.appendChild(ok);
    });
    o.sheet.appendChild(p.el);
    var cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "ph-link"; cancel.textContent = "Close";
    cancel.addEventListener("click", o.close);
    var foot = document.createElement("div"); foot.style.textAlign = "center"; foot.appendChild(cancel); o.sheet.appendChild(foot);
  }

  /* ---------- "More" ---------- */
  var EXTRA = [
    ["portfolio", "Portfolio", function(){ goPortfolio(); }],
    ["weather", "Weather", function(){ goWeather(); }],
    ["friends", "Friends", function(){ switchTab("friends"); }]
  ];
  var LOCK_ICON = '<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="3"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>';

  var KEYPAD_ICON = '<svg viewBox="0 0 24 24"><path d="M6 5h.01M12 5h.01M18 5h.01M6 10h.01M12 10h.01M18 10h.01M6 15h.01M12 15h.01M18 15h.01M12 20h.01" stroke-width="2.8"/></svg>';

  function row(o, icon, text, run){
    var b = document.createElement("button"); b.type = "button"; b.className = "ph-row";
    b.innerHTML = icon + "<span></span>"; b.querySelector("span").textContent = text;
    b.addEventListener("click", function(){ o.close(); run(); });
    o.sheet.appendChild(b); return b;
  }
  function more(){
    var o = overlay("More tabs");
    EXTRA.forEach(function(t){
      var src = document.querySelector('.tab[data-go="' + t[0] + '"] svg');   // same icons as the computer's sidebar
      var b = row(o, src ? src.outerHTML : "", t[1], t[2]);
      if(typeof S !== "undefined" && S.tab === t[0]) b.classList.add("on");
    });
    var lock = $id("siteLock"), needLock = lock && !lock.getClientRects().length;   // hidden from the top bar on narrow screens
    if(!isPhone() && !needLock) return;
    var sep = document.createElement("div"); sep.className = "ph-sep"; o.sheet.appendChild(sep);
    if(needLock) row(o, LOCK_ICON, "Lock now", function(){ lock.click(); });
    if(!isPhone()) return;
    row(o, KEYPAD_ICON, read() ? "Change phone PIN" : "Set a PIN for this phone", setup);
    if(read()) row(o, KEYPAD_ICON, "Turn off PIN", function(){
      forget();
      var n = overlay("PIN off");
      n.sheet.innerHTML = '<div class="ph-pad"><div class="ph-title">PIN is off</div><div class="ph-msg">This phone asks for your passphrase again.</div></div>';
      setTimeout(n.close, 2200);
    });
  }
  var btn = $id("tbMore"); if(btn) btn.addEventListener("click", more);

  window.DHPin = { has: has, gate: gate, forget: forget };
})();
