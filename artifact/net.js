/* Daily Hub in a Claude artifact: outside requests.
   An artifact page can't reach other websites itself, so this wraps window.fetch:
   - api.anthropic.com  -> Claude, through the artifact's own `sample` capability (no API key needed)
   - every other site   -> the Parallel Search connector's web_fetch, which reads the exact address live
     (CNBC quotes, open-meteo weather, news, sports, rates). Public CORS proxies the site used are
     unwrapped to their target first.
   - the page's own files stay ordinary fetches.
   Requests that can't work this way (Yahoo charts, CNBC intraday charts, picture searches) fail fast,
   so the page falls back to its saved copies, as it already did when a source was down. */
(function(){
  "use strict";
  const ORIG = window.fetch.bind(window);
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // The site's Claude features look for a saved key; here Claude comes with the artifact.
  try{
    const K = "dh-anthropic-key";
    if(!localStorage.getItem(K)) localStorage.setItem(K, "claude-in-artifact");
    localStorage.removeItem("dh-anthropic-key-bad");
  }catch(e){}

  const cap = {};
  const use = name => cap[name] || (cap[name] = (async () => {
    for(let i = 0; i < 200 && !(window.claude && window.claude.use); i++) await sleep(50);
    if(!(window.claude && window.claude.use)) return null;
    try{ return await window.claude.use(name); }catch(e){ return null; }
  })());

  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
  const fail = (status, msg) => json({ error: { type: "unavailable", message: msg || "not available in the artifact" } }, status);
  const abortable = (p, signal) => !signal ? p : new Promise((res, rej) => {
    if(signal.aborted) return rej(new DOMException("Aborted", "AbortError"));
    const on = () => rej(new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", on, { once: true });
    p.then(v => { signal.removeEventListener("abort", on); res(v); }, e => { signal.removeEventListener("abort", on); rej(e); });
  });

  /* ---------------- live web data through Parallel Search ---------------- */
  const PROXIES = [
    [/^https:\/\/api\.allorigins\.win\/raw\?url=/, u => u.searchParams.get("url")],
    [/^https:\/\/api\.codetabs\.com\/v1\/proxy/, u => u.searchParams.get("quest")],
    [/^https:\/\/cors-get-proxy\.sirjosh\.workers\.dev\//, u => u.searchParams.get("url")],
    [/^https:\/\/corsproxy\.io\//, u => u.searchParams.get("url") || decodeURIComponent(u.search.slice(1))]
  ];
  function unwrap(u){
    for(const [re, get] of PROXIES) if(re.test(u.href)){ try{ return new URL(get(u)); }catch(e){ return null; } }
    return u;
  }
  /* Yahoo's chart API answers whole through Parallel (tested Dec 23, 2026: quote, prior close and 5-minute bars),
     so a one- or five-day chart goes through; anything bigger or any other Yahoo path still fails fast. */
  /* Dec 29, 2026: the spark service (daily closes only, no open/high/low/volume) also comes back whole, up to 5y for one
     symbol; the Portfolio value history fills the days since its saved file from it. */
  const yahooOk = u => (/^\/v8\/finance\/chart\//.test(u.pathname) && /^(1d|5d)$/.test(u.searchParams.get("range") || "1d")) || /^\/v7\/finance\/spark$/.test(u.pathname);
  const SKIP = [/^ts-api\.cnbc\.com$/, /(^|\.)google\.com$/, /(^|\.)duckduckgo\.com$/, /clearbit\.com$/];
  const isPictureSearch = u => /wikipedia\.org$/.test(u.hostname) && /pageimages/.test(u.search) && !/extracts/.test(u.search);

  const LS_DAY = "dh-parallel-day";
  function budgetOk(){
    try{
      const today = new Date().toDateString(), s = JSON.parse(localStorage.getItem(LS_DAY) || "{}");
      if(s.cool && Date.now() < s.cool) return false;
      if(s.d !== today) return true;
      return (s.n || 0) < 900;
    }catch(e){ return true; }
  }
  function countCall(cool){
    try{
      const today = new Date().toDateString(), s = JSON.parse(localStorage.getItem(LS_DAY) || "{}");
      const o = s.d === today ? s : { d: today, n: 0 };
      o.n = (o.n || 0) + 1; if(cool) o.cool = Date.now() + 10 * 60000;
      localStorage.setItem(LS_DAY, JSON.stringify(o));
    }catch(e){}
  }

  const memo = new Map();          // url -> {at, text}
  const MEMO_MS = 20000;
  let queue = [], timer = null;

  function stamp(href){ const u = new URL(href); u.searchParams.set("_dh", String(Math.floor(Date.now() / 20000))); return u.href; }

  function resultText(r){
    if(!r) return null;
    if(r.full_content) return r.full_content;
    if(Array.isArray(r.excerpts) && r.excerpts.length) return r.excerpts.join("\n");
    return null;
  }
  function toolResults(res){
    let p = res && res.payload;
    if(typeof p === "string"){ try{ p = JSON.parse(p); }catch(e){ p = null; } }
    if(p && Array.isArray(p.results)) return p.results;
    const blocks = (res && res.result && res.result.content) || (res && res.content) || [];
    for(const b of blocks) if(b && b.type === "text"){ try{ const j = JSON.parse(b.text); if(j && Array.isArray(j.results)) return j.results; }catch(e){} }
    return [];
  }

  async function flushQueue(){
    timer = null;
    const batch = queue.splice(0, 20);
    if(queue.length) timer = setTimeout(flushQueue, 0);
    if(!batch.length) return;
    const fail = e => batch.forEach(q => q.rej(e));
    const mcp = await use("mcp");
    if(!mcp || !budgetOk()) return fail(new Error("live data unavailable"));
    const urls = [...new Set(batch.map(q => q.url))];
    let res;
    try{ countCall(); res = await mcp.callTool("Parallel Search", "web_fetch", { urls, full_content: true }); }
    catch(e){ if(e && /rate|limit|quota|429/i.test(String(e.code || "") + " " + String(e.message || ""))) countCall(true); return fail(e); }
    const byUrl = new Map();
    toolResults(res).forEach(r => byUrl.set(r.url, resultText(r)));
    batch.forEach(q => { const t = byUrl.get(q.url); if(t == null) q.rej(new Error("no content")); else { memo.set(q.key, { at: Date.now(), text: t }); q.res(t); } });
  }
  function webFetch(href){
    const key = href, hit = memo.get(key);
    if(hit && Date.now() - hit.at < MEMO_MS) return Promise.resolve(hit.text);
    return new Promise((res, rej) => {
      queue.push({ url: stamp(href), key, res, rej });
      if(!timer) timer = setTimeout(flushQueue, 120);
    });
  }

  /* CNBC's quote service: one symbol per address (the reader trims long answers), fields picked out */
  const field = (t, k) => { const m = t.replace(/\n/g, "").match(new RegExp('\\\\?"' + k + '\\\\?"\\s*:\\s*\\\\?"([^"\\\\]*)\\\\?"')); return m ? m[1] : null; };
  /* CNBC symbol -> Yahoo symbol. The reader cuts CNBC's long answer into pieces (a price can lose its last digits),
     while Yahoo's chart answer comes back whole, so each quote asks Yahoo first and CNBC only if Yahoo fails. */
  const YAHOO = { ".SPX": "^GSPC", ".IXIC": "^IXIC", ".DJI": "^DJI", ".NDX": "^NDX", ".RUT": "^RUT", ".VIX": "^VIX", ".DXY": "DX-Y.NYB",
    "@GC.1": "GC=F", "@SI.1": "SI=F", "@CL.1": "CL=F", "@LCO.1": "BZ=F", "@NG.1": "NG=F", "@ES.1": "ES=F", "@NQ.1": "NQ=F", "@DJ.1": "YM=F",
    "US3M": "^IRX", "US2Y": "2YY=F", "US5Y": "^FVX", "US10Y": "^TNX", "US30Y": "^TYX", "BTC.CM=": "BTC-USD", "ETH.CM=": "ETH-USD" };
  const yahooSym = s => YAHOO[s] || YAHOO[s.toUpperCase()] || (/^[A-Z][A-Z0-9.\-]{0,9}$/i.test(s) ? s.toUpperCase().replace(/\./g, "-") : null);
  async function yahooQuote(s){
    const y = yahooSym(s); if(!y) return null;
    const t = await webFetch("https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(y) + "?range=1d&interval=1d");
    const m = JSON.parse(t).chart.result[0].meta;
    const L = m.regularMarketPrice, P = m.chartPreviousClose ?? m.previousClose;
    if(typeof L !== "number" || typeof P !== "number") return null;
    const when = new Date((m.regularMarketTime || Date.now() / 1000) * 1000).toISOString().replace("Z", "+0000");
    return { symbol: s, last: String(L), last_time: when, change: String(+(L - P).toFixed(6)), change_pct: (P ? ((L - P) / P * 100).toFixed(2) : "0.00") + "%",
      previous_day_closing: String(P), name: m.shortName || s, src: "yahoo" };
  }
  async function cnbcQuotes(u){
    const syms = (u.searchParams.get("symbols") || "").split("|").filter(Boolean);
    const out = await Promise.all(syms.map(async s => {
      const one = new URL("https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol");
      one.searchParams.set("symbols", s); ["requestMethod", "noform", "partnerId", "output"].forEach(k => one.searchParams.set(k, u.searchParams.get(k) || { requestMethod: "itv", noform: "1", partnerId: "2", output: "json" }[k]));
      try{ const y = await yahooQuote(s); if(y) return y; }catch(e){ /* CNBC below */ }
      try{
        const t = await webFetch(one.href);
        const last = field(t, "last"); if(last == null) return null;
        const q = { symbol: field(t, "symbol") || s, last, last_time: field(t, "last_time") || "", change: field(t, "change") || "", change_pct: field(t, "change_pct") || "", name: field(t, "name") || s };
        const L = parseFloat(String(last).replace(/[,%$]/g, "")), C = parseFloat(String(q.change).replace(/[,%$+]/g, ""));
        const pct = parseFloat(String(q.change_pct).replace(/[,%+]/g, ""));
        if(isFinite(L) && isFinite(C)){ q.previous_day_closing = String(+(L - C).toFixed(4)); q.change_pct = (L - C ? (C / (L - C) * 100).toFixed(2) : "0.00") + "%"; }
        else if(isFinite(L) && isFinite(pct)){ const P = L / (1 + pct / 100); q.previous_day_closing = String(+P.toFixed(4)); q.change = String(+(L - P).toFixed(4)); }
        else q.change_pct = "";
        if(!q.symbol || q.symbol.toUpperCase() !== s.toUpperCase()) q.symbol = s;
        return q;
      }catch(e){ return null; }
    }));
    const rows = out.filter(Boolean);
    if(!rows.length) return fail(503, "quotes unavailable");
    return json({ FormattedQuoteResult: { FormattedQuote: rows } });
  }

  async function viaParallel(u){
    if(SKIP.some(re => re.test(u.hostname)) || isPictureSearch(u) || (/finance\.yahoo\.com$/.test(u.hostname) && !yahooOk(u))) return fail(503, "not available in the artifact");
    if(u.hostname === "quote.cnbc.com" && /restQuote/.test(u.pathname)) return cnbcQuotes(u);
    try{
      const text = await webFetch(u.href);
      const t = text.trim();
      const looksJson = /^[\[{]/.test(t);
      if(looksJson){ try{ JSON.parse(t); }catch(e){ return fail(502, "partial answer"); } }
      return new Response(t, { status: 200, headers: { "content-type": looksJson ? "application/json" : "text/plain" } });
    }catch(e){ return fail(503, String(e && e.message || e)); }
  }

  /* ---------------- Claude through the artifact ---------------- */
  function flatten(content){
    if(typeof content === "string") return { text: content, images: [], docs: 0 };
    let text = "", images = [], docs = 0;
    for(const b of content || []){
      if(b.type === "text") text += (text ? "\n" : "") + b.text;
      else if(b.type === "image" && b.source && b.source.data){ const bin = atob(b.source.data), a = new Uint8Array(bin.length); for(let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); images.push(new Blob([a], { type: b.source.media_type || "image/png" })); }
      else if(b.type === "document") docs++;
    }
    return { text, images, docs };
  }
  async function anthropic(u, init){
    if(/\/v1\/models/.test(u.pathname)) return json({ data: [{ id: "claude", type: "model" }] });
    const sample = await use("sample");
    if(!sample) return fail(403, "Claude isn't available in this view of the artifact.");
    let body = {}; try{ body = JSON.parse(init && init.body || "{}"); }catch(e){}
    const msgs = [], images = [];
    let docs = 0;
    for(const m of body.messages || []){ const f = flatten(m.content); images.push(...f.images); docs += f.docs; msgs.push({ role: m.role === "assistant" ? "assistant" : "user", content: f.text || "(no text)" }); }
    if(docs && !images.length) return fail(400, "PDFs can't be read here yet. Add a photo or screenshot of the page instead.");
    const sys = Array.isArray(body.system) ? body.system.map(b => b.text || "").join("\n") : (body.system || "");
    if(sys && msgs.length) msgs[0] = { role: msgs[0].role, content: "<instructions>\n" + sys + "\n</instructions>\n\n" + msgs[0].content };
    while(msgs.length && msgs[msgs.length - 1].role !== "user") msgs.pop();
    if(!msgs.length) return fail(400, "nothing to ask");
    const opts = { modelTier: /opus/.test(body.model || "") ? "complex" : "default", cache: false };
    if((body.tools || []).some(t => /web_search/.test(t.type || t.name || ""))){ try{ const lim = await sample.limits(); if(lim && lim.webSearch) opts.webSearch = true; }catch(e){} }
    if(images.length){ try{ const lim = await sample.limits(); if(lim && lim.images) opts.images = images; }catch(e){} }
    const errOut = e => fail(e && e.code === "rate_limited" ? 429 : e && e.code === "not_granted" ? 403 : 500, (e && e.message) || "Claude could not answer");

    if(!body.stream){
      try{ const a = await sample(msgs, opts); return json({ type: "message", role: "assistant", content: [{ type: "text", text: a.text || "" }], stop_reason: a.truncated ? "max_tokens" : "end_turn" }); }
      catch(e){ return errOut(e); }
    }
    const enc = new TextEncoder();
    const ev = (o) => enc.encode("event: " + o.type + "\ndata: " + JSON.stringify(o) + "\n\n");
    let ctrl;
    const stream = new ReadableStream({ start(c){ ctrl = c; } });
    (async () => {
      ctrl.enqueue(ev({ type: "message_start", message: { role: "assistant", content: [] } }));
      if(opts.webSearch) ctrl.enqueue(ev({ type: "content_block_start", index: 0, content_block: { type: "server_tool_use", name: "web_search" } }));
      ctrl.enqueue(ev({ type: "content_block_start", index: 1, content_block: { type: "text", text: "" } }));
      try{
        const a = await sample(msgs, { ...opts, onText: ({ delta }) => { if(delta) ctrl.enqueue(ev({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: delta } })); } });
        (a.sources || []).slice(0, 5).forEach(s => { if(/^https?:\/\//.test(s.url || "")) ctrl.enqueue(ev({ type: "content_block_delta", index: 1, delta: { type: "citations_delta", citation: { url: s.url, title: s.title || s.url } } })); });
        ctrl.enqueue(ev({ type: "message_stop" }));
      }catch(e){ ctrl.enqueue(ev({ type: "error", error: { message: (e && e.message) || "Claude could not answer" } })); }
      ctrl.close();
    })();
    return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
  }

  window.fetch = function(input, init){
    const href = typeof input === "string" ? input : (input && input.url) || String(input);
    let u; try{ u = new URL(href, location.href); }catch(e){ return ORIG(input, init); }
    if(u.origin === location.origin || !/^https?:$/.test(u.protocol)) return ORIG(input, init);
    const signal = init && init.signal;
    if(u.hostname === "api.anthropic.com") return abortable(anthropic(u, init), signal);
    const target = unwrap(u);
    if(!target) return Promise.resolve(fail(400, "bad address"));
    return abortable(viaParallel(target), signal);
  };
  // Files the page offers (budget CSV, backups) go through the artifact's downloads capability.
  try{
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function(){
      if(this.download && /^(blob|data):/.test(this.href)){
        const name = this.download, href = this.href;
        (async () => {
          const d = await use("downloads"); if(!d) return;
          const blob = await (await ORIG(href)).blob();
          try{ await d.save({ filename: name, data: blob }); }catch(e){ try{ await d.save({ filename: name, data: await blob.text() }); }catch(_){} }
        })();
        return;
      }
      return click.call(this);
    };
  }catch(e){}
  // Dialogs are switched off inside an artifact; the one confirm() left (removing a countdown chip) goes ahead.
  try{ window.confirm = () => true; }catch(e){}
  window.__dhNet = { webFetch, budget: () => { try{ return JSON.parse(localStorage.getItem(LS_DAY) || "{}"); }catch(e){ return {}; } } };
})();
