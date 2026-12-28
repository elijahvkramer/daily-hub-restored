/* Daily Hub on a phone (Dec 28, 2026). See docs/PHONE.md.
   1. "More" in the tab row: the tabs that don't fit there (Portfolio, Weather, Friends), and Lock on narrow screens.
   2. A 4-digit PIN for phones. The computer keeps the typed passphrase. Nothing saved on an iPhone survives closing
      the app (WebKit keeps a framed page's storage in memory only), so the passphrase, sealed with a key made from
      the PIN, is kept in this artifact's database (pin/phone). Five wrong PINs erase it. Four digits are only
      10,000 guesses: whoever can read that record can open it. Eli asked for this, told so (Dec 28).
      On iPhone and iPad, "Remember me" is hidden: the box never did anything there.
   3. A note of how each phone open looked, in this artifact's database. */
(function(){
  "use strict";
  var $id = function(id){ return document.getElementById(id); };
  var UA = navigator.userAgent || "";
  var IOS = /iPhone|iPad|iPod/.test(UA);
  function isPhone(){
    if(/iPhone|iPod|Android.+Mobile/.test(UA)) return true;
    return !!(window.matchMedia && matchMedia("(pointer:coarse)").matches && Math.min(screen.width, screen.height) <= 500);
  }

  /* ---------- look ---------- */
  var css = document.createElement("style");
  css.textContent = [
    "#tabBar #tbMore svg circle{fill:currentColor;stroke:none}",
    "@media(max-width:820px){html body #tabBar button{min-width:0;padding-left:0;padding-right:0;font-size:10px;letter-spacing:-.01em;text-transform:none}}",
    /* narrow phones: Theme and Lock were pushed off the right edge of the top bar */
    "@media(max-width:520px){html body .topbar .wordmark .name{display:none}html body .topbar .top-right{gap:8px;margin-left:auto}html body #siteLock{display:none}}",
    ".ph-back{position:fixed;inset:0;z-index:140;background:rgba(10,12,18,.45);display:flex;align-items:flex-start;justify-content:center;overflow:auto}",
    ".ph-sheet{width:100%;max-width:440px;margin-bottom:auto;border-radius:0 0 24px 24px;padding:calc(14px + env(safe-area-inset-top)) 14px 14px;",
    "background:color-mix(in srgb,var(--paper) 96%,transparent);color:var(--ink);border:1px solid var(--hairline);box-shadow:0 18px 50px -18px rgba(0,0,0,.45);",
    "-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px)}",
    ".ph-row{display:flex;align-items:center;gap:12px;width:100%;appearance:none;border:0;background:transparent;color:inherit;font:inherit;",
    "font-size:16px;font-weight:700;text-align:left;padding:13px 8px;border-radius:14px;cursor:pointer}",
    ".ph-row:active,.ph-row.on{background:color-mix(in srgb,var(--ink) 9%,transparent)}",
    ".ph-row svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}",
    ".ph-sep{height:1px;background:var(--hairline);margin:8px 4px}",
    ".ph-pad{color:var(--ink);text-align:center}",
    ".ph-title{font-size:16px;font-weight:800;margin:2px 0 4px}",
    ".ph-msg{font-size:13px;font-weight:600;color:var(--muted);min-height:19px}",
    ".ph-warn{font-size:12.5px;line-height:1.5;color:var(--muted);margin:2px 12px 10px;text-align:center}",
    ".ph-dots{display:flex;justify-content:center;gap:16px;margin:12px 0 16px}",
    ".ph-dots i{width:14px;height:14px;border-radius:50%;border:1.6px solid var(--ink)}",
    ".ph-dots i.on{background:var(--ink)}",
    ".ph-keys{display:grid;grid-template-columns:repeat(3,68px);justify-content:center;gap:12px 22px}",
    ".ph-keys button{width:68px;height:68px;border-radius:50%;appearance:none;border:0;cursor:pointer;font:inherit;font-size:27px;font-weight:600;",
    "color:var(--ink);background:color-mix(in srgb,var(--ink) 9%,transparent);touch-action:manipulation;-webkit-tap-highlight-color:transparent}",
    ".ph-keys button:active{background:color-mix(in srgb,var(--ink) 22%,transparent)}",
    ".ph-keys button.ph-plain{background:transparent;font-size:14px;font-weight:800}",
    ".ph-keys button:disabled{opacity:.4}",
    ".ph-link{appearance:none;border:0;background:transparent;color:var(--muted);font:inherit;font-size:13.5px;font-weight:800;margin-top:14px;padding:8px 12px;cursor:pointer;text-decoration:underline}",
    "#gate.ph-on{overflow:auto}#gate.ph-on .gate-box{margin:auto}#gate.ph-on .gate-box>p{display:none}",
    "@media(max-height:700px){.ph-keys{grid-template-columns:repeat(3,58px);gap:8px 20px}.ph-keys button{width:58px;height:58px;font-size:23px}}"
  ].join("\n");
  document.head.appendChild(css);

  if(IOS){
    var rem = document.querySelector(".gate-remember");
    if(rem) rem.style.display = "none";
  }
  try{ ["dh-pin", "dh-pin-tries"].forEach(function(k){ localStorage.removeItem(k); }); }catch(e){}   // left over from the PIN

  /* ---------- the PIN: sealed passphrase in this artifact's database, the only storage that outlasts the app ---------- */
  var MAX = 5, ROUNDS = 600000, LEN = 4;
  var known = null;                       // is a PIN set? null until the database has answered
  var enc = function(buf){ var b = new Uint8Array(buf), t = ""; for(var i = 0; i < b.length; i++) t += String.fromCharCode(b[i]); return btoa(t); };
  var dec = function(t){ return Uint8Array.from(atob(t), function(c){ return c.charCodeAt(0); }); };

  async function theDb(){
    for(var i = 0; i < 200 && !(window.claude && window.claude.use); i++) await new Promise(function(r){ setTimeout(r, 50); });
    var db = window.claude && window.claude.use && await window.claude.use("db");
    if(!db) throw new Error("no database");
    return db;
  }
  async function record(){
    var ref = (await theDb()).doc("pin/phone"), snap = await ref.get();
    var rec = snap.exists ? Object.assign({}, snap.data()) : null;
    known = !!rec;
    return { ref: ref, rec: rec };
  }
  async function pinKey(pin, salt){
    var base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: ROUNDS }, base,
      { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function save(pin, pass){
    var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, await pinKey(pin, salt), new TextEncoder().encode(pass));
    var ref = (await theDb()).doc("pin/phone");
    await ref.set({ v: 2, salt: enc(salt), iv: enc(iv), ct: enc(ct), tries: 0, at: new Date().toISOString() });
    known = true;
  }
  async function forget(){ var r = await record(); if(r.rec) await r.ref.delete(); known = false; }

  /* -> {pass} | {wrong: tries left} | {gone: true}; throws if the database can't be reached */
  async function open(pin){
    var r = await record(), rec = r.rec;
    if(!rec) return { gone: true };
    var n = (rec.tries || 0) + 1;
    if(n > MAX){ await r.ref.delete(); known = false; return { gone: true }; }
    await r.ref.set(Object.assign({}, rec, { tries: n }));          // counted before the check, so closing can't reset it
    try{
      var bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: dec(rec.iv) }, await pinKey(pin, dec(rec.salt)), dec(rec.ct));
      await r.ref.set(Object.assign({}, rec, { tries: 0 }));
      return { pass: new TextDecoder().decode(bytes) };
    }catch(e){
      if(n >= MAX){ await r.ref.delete(); known = false; return { gone: true }; }
      return { wrong: MAX - n };
    }
  }

  /* dots + number pad; onFull(pin) runs when four digits are in */
  function pad(title, onFull){
    var el = document.createElement("div"); el.className = "ph-pad";
    el.innerHTML = '<div class="ph-title"></div><div class="ph-msg" role="status" aria-live="polite"></div>' +
      '<div class="ph-dots" aria-hidden="true">' + new Array(LEN + 1).join("<i></i>") + '</div><div class="ph-keys">' +
      [1,2,3,4,5,6,7,8,9].map(function(n){ return '<button type="button" data-k="' + n + '">' + n + '</button>'; }).join("") +
      '<span></span><button type="button" data-k="0">0</button><button type="button" class="ph-plain" data-k="del" aria-label="Delete a digit">Delete</button></div>';
    var v = "", busy = false;
    var dots = el.querySelectorAll(".ph-dots i"), t = el.querySelector(".ph-title"), m = el.querySelector(".ph-msg");
    function paint(){ dots.forEach(function(d, i){ d.classList.toggle("on", i < v.length); }); }
    function hold(on){ busy = on; el.querySelectorAll(".ph-keys button").forEach(function(b){ b.disabled = on; }); }
    t.textContent = title;
    el.addEventListener("click", function(e){
      var b = e.target.closest("button[data-k]"); if(!b || busy) return;
      var k = b.getAttribute("data-k");
      if(k === "del") v = v.slice(0, -1); else if(v.length < LEN) v += k;
      paint();
      if(v.length === LEN){ hold(true); var pin = v; setTimeout(async function(){ try{ await onFull(pin); } finally { v = ""; paint(); hold(false); } }, 80); }
    });
    return { el: el, say: function(x){ m.textContent = x || ""; }, title: function(x){ t.textContent = x; } };
  }

  /* the lock screen on a phone. check(pass) opens the hub and throws if that passphrase no longer works */
  function gate(check){
    if(!isPhone()) return;
    var g = $id("gate"), box = g.querySelector(".gate-box"), form = $id("gateForm"), err = $id("gateErr"), field = $id("gatePass");
    var wait = document.createElement("div"); wait.className = "ph-msg"; wait.textContent = "Checking for your PIN…"; wait.style.marginTop = "12px";
    box.appendChild(wait);
    record().then(function(r){
      wait.remove();
      if(!r.rec || g.style.display === "none") return;
      var wrap = document.createElement("div"), swap = document.createElement("button");
      swap.type = "button"; swap.className = "ph-link";
      var p = pad("Enter your PIN", async function(pin){
        p.say("Checking…");
        var got;
        try{ got = await open(pin); }catch(e){ p.say("Couldn't reach your Hub's storage. Try again or use your passphrase."); return; }
        if(got.wrong){ p.say("Wrong PIN. " + got.wrong + (got.wrong === 1 ? " try left." : " tries left.")); return; }
        if(got.gone){ toPassphrase("The PIN was turned off. Use your passphrase, then set a new PIN under More."); return; }
        try{ await check(got.pass); }
        catch(e){
          if(e && e.name === "OperationError"){ try{ await forget(); }catch(_){} toPassphrase("Your passphrase changed. Type the new one, then set a new PIN under More."); }
          else p.say("Couldn't open the data. Try again.");
        }
      });
      wrap.appendChild(p.el); wrap.appendChild(swap); box.insertBefore(wrap, form);
      function show(usePin){
        p.el.style.display = usePin ? "" : "none"; form.style.display = usePin ? "none" : "";
        g.classList.toggle("ph-on", usePin);
        swap.textContent = usePin ? "Use passphrase instead" : "Use PIN instead";
        swap.style.display = known ? "" : "none";
        err.style.display = "none";
      }
      function toPassphrase(msg){ show(false); err.textContent = msg; err.style.display = "block"; }
      swap.addEventListener("click", function(){ var toPin = p.el.style.display === "none"; show(toPin); if(!toPin) field.focus(); });
      show(!field.value);                                        // already typing: leave the field, offer the PIN
    }).catch(function(){ wait.remove(); });
  }

  /* setting it up, from inside the unlocked hub */
  function setup(){
    var o = overlay("Set a PIN"), first = null;
    var warn = document.createElement("div"); warn.className = "ph-warn";
    warn.textContent = "This keeps a copy of your passphrase, locked with these 4 digits, in your Hub's private storage. Anyone who got into your Claude account could crack it quickly.";
    var p = pad("Choose a 4-digit PIN", async function(pin){
      if(first === null){ first = pin; p.title("Type it again"); p.say(""); return; }
      if(pin !== first){ first = null; p.title("Choose a 4-digit PIN"); p.say("Those didn't match. Start again."); return; }
      p.say("Saving…");
      try{ if(!PASS) throw new Error("locked"); await save(pin, PASS); }
      catch(e){ first = null; p.title("Choose a 4-digit PIN"); p.say("That didn't save. Try again."); return; }
      warn.remove();
      p.el.innerHTML = '<div class="ph-title">PIN is on</div><div class="ph-msg">Next time, unlock your phone with it. Your computer still uses the passphrase.</div>';
      done.textContent = "Done";
    });
    var done = document.createElement("button"); done.type = "button"; done.className = "ph-link"; done.textContent = "Cancel";
    done.addEventListener("click", o.close);
    var foot = document.createElement("div"); foot.style.textAlign = "center"; foot.appendChild(done);
    o.sheet.appendChild(warn); o.sheet.appendChild(p.el); o.sheet.appendChild(foot);
  }
  function turnOff(){
    var o = overlay("Turn off PIN");
    o.sheet.innerHTML = '<div class="ph-pad"><div class="ph-title">Turning the PIN off…</div></div>';
    var t = o.sheet.querySelector(".ph-title");
    forget().then(function(){ t.textContent = "PIN is off"; setTimeout(o.close, 1800); },
                  function(){ t.textContent = "That didn't work. Try again."; setTimeout(o.close, 2500); });
  }
  window.DHPin = { gate: gate };

  /* ---------- "More" ---------- */
  var EXTRA = [
    ["portfolio", "Portfolio", function(){ goPortfolio(); }],
    ["weather", "Weather", function(){ goWeather(); }],
    ["friends", "Friends", function(){ switchTab("friends"); }]
  ];
  var LOCK_ICON = '<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="3"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>';

  var KEYPAD_ICON = '<svg viewBox="0 0 24 24"><path d="M6 5h.01M12 5h.01M18 5h.01M6 10h.01M12 10h.01M18 10h.01M6 15h.01M12 15h.01M18 15h.01M12 20h.01" stroke-width="2.8"/></svg>';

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
    if(!needLock && !isPhone()) return;
    var sep = document.createElement("div"); sep.className = "ph-sep"; o.sheet.appendChild(sep);
    if(needLock) row(o, LOCK_ICON, "Lock now", function(){ lock.click(); });
    if(!isPhone()) return;
    var set = row(o, KEYPAD_ICON, known ? "Change PIN" : "Set a 4-digit PIN", setup);
    var off = row(o, KEYPAD_ICON, "Turn off PIN", turnOff);
    off.style.display = known ? "" : "none";
    record().then(function(){
      set.querySelector("span").textContent = known ? "Change PIN" : "Set a 4-digit PIN";
      off.style.display = known ? "" : "none";
    }).catch(function(){});
  }
  var btn = $id("tbMore"); if(btn) btn.addEventListener("click", more);

  /* ---------- a note of how this phone showed the page ----------
     The Claude iPhone app can't be tested from outside, so each open on a phone leaves screen sizes and whether
     an earlier open's mark was still there in this artifact's own database (diag/phone, last 10). */
  (function note(){
    if(!isPhone()) return;
    var rec = { at: new Date().toISOString(), ua: UA, mark: null, inner: innerHeight, screen: screen.height };
    try{ rec.mark = localStorage.getItem("dh-mark"); if(!rec.mark) localStorage.setItem("dh-mark", rec.at); }catch(e){ rec.mark = "blocked"; }
    var probe = document.createElement("div");
    probe.style.cssText = "position:fixed;left:0;top:0;bottom:0;width:1px;pointer-events:none;visibility:hidden";
    function start(){
      document.body.appendChild(probe);
      if(window.IntersectionObserver){
        var io = new IntersectionObserver(function(es){
          var r = es[es.length - 1].intersectionRect; rec.seen = [Math.round(r.top), Math.round(r.bottom)]; io.disconnect(); probe.remove();
        });
        io.observe(probe);
      }
      setTimeout(send, 2500);
    }
    async function send(){
      var v = window.visualViewport; if(v) rec.vv = [Math.round(v.offsetTop), Math.round(v.height)];
      try{
        for(var i = 0; i < 200 && !(window.claude && window.claude.use); i++) await new Promise(function(r){ setTimeout(r, 50); });
        var db = window.claude && window.claude.use && await window.claude.use("db"); if(!db) return;
        var ref = db.doc("diag/phone"), snap = await ref.get(), old = snap.exists ? (snap.data().opens || []) : [];
        await ref.set({ opens: old.concat([rec]).slice(-10) });
      }catch(e){}
    }
    if(document.body) start(); else document.addEventListener("DOMContentLoaded", start);
  })();
})();
