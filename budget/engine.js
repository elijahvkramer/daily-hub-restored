/* Budget tab, part 2: the money engine. Pure functions, no screen and no storage, so it is tested in Node
   (scripts/test_budget.js). Money is whole cents. A positive amount is money going out. */
(root => {
'use strict';
const CATS = [ // id, name, group
  ['housing', 'Rent & home', 'home'], ['utilities', 'Bills & utilities', 'home'], ['insurance', 'Insurance', 'home'], ['debt', 'Loans', 'home'],
  ['groceries', 'Groceries', 'daily'], ['gas', 'Gas & charging', 'daily'], ['auto', 'Car & transit', 'daily'], ['medical', 'Medical', 'daily'], ['health', 'Fitness & wellness', 'daily'], ['personal', 'Personal care', 'daily'], ['pets', 'Pets', 'daily'],
  ['dining', 'Dining out', 'fun'], ['shopping', 'Shopping', 'fun'], ['entertainment', 'Entertainment', 'fun'], ['subs', 'Subscriptions', 'fun'], ['travel', 'Travel', 'fun'], ['betting', 'Betting', 'fun'], ['wedding', 'Wedding', 'fun'],
  ['giving', 'Giving', 'other'], ['gifts', 'Gifts', 'other'], ['education', 'Education', 'other'], ['people', 'Friends & paybacks', 'other'], ['cash', 'Cash', 'other'], ['fees', 'Card fees & credits', 'other'], ['other', 'Other', 'other'], ['uncat', 'Needs a category', 'other']
].map(([id, name, group], order) => ({ id, name, group, order }));
const GROUPS = [['home', 'Home & bills'], ['daily', 'Everyday'], ['fun', 'Fun & lifestyle'], ['other', 'Everything else']];

/* merchant text -> [name, category]. First match wins, so narrow names sit above broad ones. */
const BRANDS = [
  [/usaa fsb/i, 'USAA loan', 'debt'], [/usaa p&c/i, 'USAA insurance', 'insurance'], [/tesla (insurance|property)/i, 'Tesla Insurance', 'insurance'], [/tesla motors.*tesla moto/i, 'Tesla subscription', 'subs'], [/draft\s?kings/i, 'DraftKings', 'betting'], [/fanduel|fd sptsbk/i, 'FanDuel', 'betting'], [/fanatics sportsbook/i, 'Fanatics Sportsbook', 'betting'], [/prizepicks/i, 'PrizePicks', 'betting'], [/twinspires/i, 'TwinSpires', 'betting'], [/kalshi/i, 'Kalshi', 'betting'],
  [/workout anytime|abc\*p.*workout/i, 'Workout Anytime', 'health'], [/uber one/i, 'Uber One', 'subs'], [/\bgrab\*/i, 'Grab', 'travel'], [/club champion/i, 'Club Champion', 'shopping'], [/timtebow|tim tebow/i, 'Tim Tebow Foundation', 'giving'], [/conduit mission/i, 'Conduit Mission', 'giving'], [/^focus [•\d]/i, 'FOCUS', 'giving'], [/cornerstone presby/i, 'Cornerstone Presbyterian', 'giving'], [/churchsource/i, 'ChurchSource', 'giving'], [/veteran tickets/i, 'Veteran Tickets', 'giving'], [/go\s?f(u)?ndme/i, 'GoFundMe', 'giving'],
  [/williamson clk|dept (of )?safety/i, 'Vehicle & license fees', 'auto'], [/williamson county an/i, 'Williamson County Animal Center', 'pets'], [/genova diag/i, 'Genova Diagnostics', 'medical'], [/cornea and cat/i, 'Cornea & Cataract Consultants', 'medical'], [/surin life/i, 'Surin Life Clinic', 'medical'], [/dermatolog/i, null, 'medical'], [/ascension rx/i, 'Ascension Rx', 'medical'], [/turbotax/i, 'TurboTax', 'other'], [/commissa/i, 'Commissary', 'groceries'], [/aafes.*gas/i, 'AAFES Gas', 'gas'], [/verizon victra/i, 'Verizon store', 'shopping'], [/nicotine product/i, 'Nicotine Product', 'shopping'], [/kaplan/i, 'Kaplan', 'education'], [/lg electronics/i, 'LG', 'housing'],
  [/walmart\+/i, 'Walmart Plus', 'subs'], [/\bcanva\b/i, 'Canva', 'subs'], [/apple\.com\/us/i, 'Apple Store', 'shopping'], [/onequince/i, 'Quince', 'shopping'], [/transparent labs/i, 'Transparent Labs', 'health'], [/\bsubway\b/i, 'Subway', 'dining'], [/homegoods/i, 'HomeGoods', 'housing'], [/abercrombie/i, 'Abercrombie & Fitch', 'shopping'], [/adidas/i, 'Adidas', 'shopping'], [/\bh&m\b|^hm\.com/i, 'H&M', 'shopping'], [/old\s?navy/i, 'Old Navy', 'shopping'], [/montana su/i, 'Montana Supply', 'shopping'], [/mahina/i, 'Mahina', 'shopping'], [/ooni /i, 'Ooni', 'shopping'], [/fwd\*west side/i, 'West Side Wine', 'dining'],
  [/premium parki/i, 'Premium Parking', 'auto'], [/circle\s?k\b/i, 'Circle K', 'gas'], [/love'?s (outside|inside|travel|#)/i, "Love's", 'gas'], [/blue lagoon/i, 'Blue Lagoon', 'travel'], [/getyourguide/i, 'GetYourGuide', 'travel'], [/eg\*trvl/i, 'Expedia', 'travel'], [/etihad/i, 'Etihad Airways', 'travel'], [/cathay/i, 'Cathay Pacific', 'travel'], [/chase travel/i, 'Chase Travel', 'travel'], [/amex hotel/i, 'Amex Hotel Collection', 'travel'], [/koh yao noi/i, 'Koh Yao Noi Resort', 'travel'], [/nashville oktoberfest|aplpay the nashville|^the nashville/i, 'Nashville Oktoberfest', 'entertainment'], [/mccrearys/i, "McCreary's", 'dining'], [/waldos chicke/i, "Waldo's Chicken", 'dining'], [/^leipers fork dis/i, "Leiper's Fork Distillery", 'dining'],
  [/uber\s*\*?\s*eats/i, 'Uber Eats', 'dining'], [/door\s?dash/i, 'DoorDash', 'dining'], [/grubhub/i, 'Grubhub', 'dining'], [/\buber\b/i, 'Uber', 'auto'], [/\blyft\b/i, 'Lyft', 'auto'],
  [/whole\s?foods|wholefds/i, 'Whole Foods', 'groceries'], [/trader joe/i, "Trader Joe's", 'groceries'], [/kroger fuel/i, 'Kroger Fuel', 'gas'], [/\bkroger\b/i, 'Kroger', 'groceries'], [/\bpublix\b/i, 'Publix', 'groceries'], [/\baldi\b/i, 'Aldi', 'groceries'], [/sprouts farm/i, 'Sprouts', 'groceries'], [/costco gas/i, 'Costco Gas', 'gas'], [/costco/i, 'Costco', 'groceries'], [/sam'?s ?club/i, "Sam's Club", 'groceries'], [/instacart/i, 'Instacart', 'groceries'], [/h\s?g hill/i, 'H.G. Hill', 'groceries'], [/commissary/i, 'Commissary', 'groceries'],
  [/chick-?\s?fil-?\s?a/i, 'Chick-fil-A', 'dining'], [/starbucks/i, 'Starbucks', 'dining'], [/chipotle/i, 'Chipotle', 'dining'], [/mcdonald/i, "McDonald's", 'dining'], [/dunkin/i, 'Dunkin', 'dining'], [/panera/i, 'Panera', 'dining'], [/taco bell/i, 'Taco Bell', 'dining'], [/wendy'?s/i, "Wendy's", 'dining'], [/five guys/i, 'Five Guys', 'dining'], [/shake shack/i, 'Shake Shack', 'dining'], [/sweetgreen/i, 'Sweetgreen', 'dining'], [/\bcava\b/i, 'Cava', 'dining'], [/waffle house/i, 'Waffle House', 'dining'], [/domino'?s/i, "Domino's", 'dining'], [/\bresy\b/i, 'Resy', 'dining'],
  [/tesla.*supercharg|supercharger/i, 'Tesla Supercharger', 'gas'], [/tesla insurance/i, 'Tesla Insurance', 'insurance'], [/tesla/i, 'Tesla', 'auto'], [/\bshell\b/i, 'Shell', 'gas'], [/\bexxon/i, 'Exxon', 'gas'], [/\bmapco\b/i, 'Mapco', 'gas'], [/thornton'?s/i, 'Thorntons', 'gas'], [/\bbp#|\bbp\b/i, 'BP', 'gas'], [/chevron/i, 'Chevron', 'gas'], [/twice daily/i, 'Twice Daily', 'gas'], [/speedway/i, 'Speedway', 'gas'], [/electrify america/i, 'Electrify America', 'gas'], [/chargepoint/i, 'ChargePoint', 'gas'], [/buc-?ee/i, "Buc-ee's", 'gas'],
  [/amazon prime|amzn prime|prime video/i, 'Amazon Prime', 'subs'], [/amazon|amzn/i, 'Amazon', 'shopping'], [/\btarget\b/i, 'Target', 'shopping'], [/wal-?mart|wm supercenter/i, 'Walmart', 'shopping'], [/best buy/i, 'Best Buy', 'shopping'], [/home depo/i, 'Home Depot', 'housing'], [/lowe'?s/i, "Lowe's", 'housing'], [/\bikea\b/i, 'IKEA', 'shopping'], [/\bnike\b/i, 'Nike', 'shopping'], [/lululemon/i, 'Lululemon', 'shopping'], [/nordstrom/i, 'Nordstrom', 'shopping'], [/saks/i, 'Saks', 'shopping'], [/\betsy\b/i, 'Etsy', 'shopping'], [/\bebay\b/i, 'eBay', 'shopping'], [/dick'?s sporting/i, "Dick's Sporting Goods", 'shopping'], [/pga tour superstore|golf galaxy/i, 'Golf shop', 'shopping'],
  [/netflix/i, 'Netflix', 'subs'], [/spotify/i, 'Spotify', 'subs'], [/\bhulu\b/i, 'Hulu', 'subs'], [/disney\s?plus|disney\+/i, 'Disney+', 'subs'], [/\bhbo\b|help\.max|\bmax\.com/i, 'Max', 'subs'], [/youtube\s?(tv|premium)|google \*youtube/i, 'YouTube', 'subs'], [/peacock/i, 'Peacock', 'subs'], [/paramount/i, 'Paramount+', 'subs'], [/apple\.com\/bill|itunes/i, 'Apple', 'subs'], [/apple store|apple online/i, 'Apple Store', 'shopping'], [/anthropic|claude\.ai/i, 'Claude', 'subs'], [/openai|chatgpt/i, 'OpenAI', 'subs'], [/google \*(one|storage|workspace|gsuite)/i, 'Google', 'subs'], [/new york times|nytimes/i, 'New York Times', 'subs'], [/wsj|wall street journal/i, 'Wall Street Journal', 'subs'], [/\bespn\b/i, 'ESPN', 'subs'], [/audible/i, 'Audible', 'subs'], [/strava/i, 'Strava', 'subs'],
  [/ticketmaster/i, 'Ticketmaster', 'entertainment'], [/stubhub/i, 'StubHub', 'entertainment'], [/seatgeek/i, 'SeatGeek', 'entertainment'], [/\bamc\b.*(theat|\d)|regal cinema/i, 'Movies', 'entertainment'], [/steam(games| purchase)/i, 'Steam', 'entertainment'], [/\bgolf\b|glf\*|country club|topgolf|popstroke/i, null, 'entertainment'], [/oktoberfest/i, null, 'entertainment'],
  [/delta air/i, 'Delta', 'travel'], [/american air(?!.*express)/i, 'American Airlines', 'travel'], [/united air/i, 'United', 'travel'], [/southwest/i, 'Southwest', 'travel'], [/jetblue/i, 'JetBlue', 'travel'], [/marriott/i, 'Marriott', 'travel'], [/hilton|hampton inn/i, 'Hilton', 'travel'], [/hyatt/i, 'Hyatt', 'travel'], [/airbnb/i, 'Airbnb', 'travel'], [/vrbo/i, 'Vrbo', 'travel'], [/expedia/i, 'Expedia', 'travel'], [/booking\.com/i, 'Booking.com', 'travel'], [/\bhertz\b/i, 'Hertz', 'travel'], [/enterprise rent/i, 'Enterprise', 'travel'], [/clear \*?clearme|clearme/i, 'CLEAR', 'travel'],
  [/\bcvs\b/i, 'CVS', 'medical'], [/walgreens/i, 'Walgreens', 'medical'], [/planet fitness/i, 'Planet Fitness', 'health'], [/\bymca\b/i, 'YMCA', 'health'], [/equinox/i, 'Equinox', 'health'], [/orangetheory/i, 'Orangetheory', 'health'], [/pharmacy|dental|dentist|medical|clinic|hospital|physician|optical|diagnostics/i, null, 'medical'], [/\bgym\b|fitness|crossfit/i, null, 'health'], [/\bgnc\b|vitamin shoppe/i, null, 'health'],
  [/great clips|sport clips|barber|salon|\bspa\b/i, null, 'personal'], [/sephora/i, 'Sephora', 'personal'], [/ulta /i, 'Ulta', 'personal'],
  [/petsmart/i, 'PetSmart', 'pets'], [/petco/i, 'Petco', 'pets'], [/chewy/i, 'Chewy', 'pets'], [/veterinar|animal hosp|\bvet\b/i, null, 'pets'],
  [/verizon/i, 'Verizon', 'utilities'], [/at&?t\b|att\*/i, 'AT&T', 'utilities'], [/t-?mobile/i, 'T-Mobile', 'utilities'], [/comcast|xfinity/i, 'Xfinity', 'utilities'], [/google fiber/i, 'Google Fiber', 'utilities'], [/spectrum/i, 'Spectrum', 'utilities'], [/middle tennessee electric|\bmte(mc)?\b/i, 'Middle Tennessee Electric', 'utilities'], [/nashville electric|\bnes\b/i, 'Nashville Electric', 'utilities'], [/atmos energy/i, 'Atmos Energy', 'utilities'], [/piedmont natural/i, 'Piedmont Natural Gas', 'utilities'], [/water (dept|district|util)|utility|utilities|electric|\benergy\b|natural gas|internet|wireless/i, null, 'utilities'],
  [/geico/i, 'GEICO', 'insurance'], [/state farm/i, 'State Farm', 'insurance'], [/progressive/i, 'Progressive', 'insurance'], [/\busaa\b/i, 'USAA', 'insurance'], [/allstate/i, 'Allstate', 'insurance'], [/insurance/i, null, 'insurance'],
  [/student ln|student loan|nelnet|mohela|sallie mae|navient|aidvantage/i, 'Student loan', 'debt'], [/mortgage|rocket mtg|mr cooper|\brent\b|property mgmt|apartments|bilt /i, null, 'housing'],
  [/parking|parkmobile|\btoll|wash n roll|o'reilly auto|lazgo|car wash|auto parts|autozone|jiffy lube|\bdmv\b/i, null, 'auto'], [/church|ministries|tithe|donation|red cross|goodwill/i, null, 'giving'], [/1-?800-?flowers|hallmark/i, null, 'gifts'], [/university|tuition|udemy|coursera|kaplan/i, null, 'education'],
  [/coffee|cafe|espresso|bakery|donut|pizza|grill|restaurant|bbq|barbecue|taqueria|sushi|tavern|brewing|brewery|\bbar\b|kitchen|diner|burger|steakhouse|eatery|cantina|bistro|smoothie/i, null, 'dining'], [/market|grocery|foods\b/i, null, 'groceries'],
  [/hotel|resort|airlines|airport/i, null, 'travel'], [/liquor|wine/i, null, 'dining']
];
const BANKCAT = [[/restaurant|food & drink|dining|bar & caf/i, 'dining'], [/printing/i, ''], [/charit/i, 'giving'], [/telephone/i, 'utilities'], [/attraction|theatrical|associations/i, 'entertainment'], [/groceries/i, 'groceries'], [/fuel|^gas/i, 'gas'], [/airline|lodging|travel/i, 'travel'], [/transportation|automotive/i, 'auto'], [/health|pharmac/i, 'medical'], [/bills|communications|utilit/i, 'utilities'], [/entertainment/i, 'entertainment'], [/fees|adjustment/i, 'fees'], [/gifts|donation|charit/i, 'gifts'], [/education/i, 'education'], [/insurance/i, 'insurance'], [/personal/i, 'personal'], [/^home$/i, 'housing'], [/shopping|merchandise|retail/i, 'shopping']];
/* Dec 23, 2026: "Gifts & giving" split into Giving (church, charity, fundraisers) and Gifts (presents, cards,
   flowers). A category picked before the split (no cv mark) that says gifts moves to Giving when the merchant
   reads like giving; a pick made after the split carries cv:2 and is kept exactly. */
const GIVE = /church|ministr|tithe|donat|charit|red cross|goodwill|foundation|mission\b|presby|baptist|methodist|lutheran|catholic|parish|fellowship|tebow|focus [•\d]|^focus\b|gofundme|go\s?fndme|veteran tickets|salvation army|st\.? jude|united way|pushpay|tithe\.ly|givelify|planning center/i;
const split = (c, x, txt) => c === 'gifts' && !(x && x.cv) && GIVE.test(txt || '') ? 'giving' : c;
const bankCat = c => { const m = c && BANKCAT.find(([r]) => r.test(c)); return m ? m[1] : ''; };

const STATES = 'AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC';
const TOWNS = /\s+(franklin|nashville|brentwood|oak hill|cool springs|spring hill|nolensville|murfreesboro|thompsons station|columbia|smyrna|hendersonville|antioch|new york|atlanta|louisville|lexington|chicago|los angeles|san francisco|seattle|austin|dallas)$/i;
const title = s => s.toLowerCase().replace(/(^|[\s\-/&(.])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Llc|Usa|Tn|Bbq|Atm|Kfc|Ihop)\b/g, m => m.toUpperCase()).replace(/'S\b/g, "'s");
const nameCache = new Map();
/* Amex prints the merchant in the first 20 characters and the city in the next 20 */
const wide = s => s.length > 34 && /^.{20}\S.{18,}/.test(s) && /\s{4,}\S+$/.test(s) ? s.slice(0, 20).trim() + '  ' + s.slice(20).replace(/\s+/g, ' ') : s;
function clean(raw){
  const c0 = nameCache.get(raw); if (c0) return c0;
  let s = String(raw || '').replace(/\s*\n\s*/g, '  ').trim(), hit = null, m;
  if ((m = s.match(/zelle (?:instant )?(?:payment|transfer)?\s*(?:to|from)\s+(.+)/i))) hit = { n:title(m[1].replace(/\s+(?=[A-Z0-9]*\d)[A-Z0-9]{6,}$/i, '').replace(/\s+(on|conf).*$/i, '').replace(/[#\d•]+/g, '').trim()) || 'Zelle', c:'people' };
  if (!hit) {
    if ((m = s.match(/ORIG CO NAME:\s*(.+?)\s+(?:ORIG ID|DESC DATE|CO ENTRY)/i))) s = m[1];
    s = s.replace(/^(aplpay|apple pay|google pay|gglpay|sq \*|sq\*|tst\*\s?|tst-?\s|sp \*?|py \*|paypal \*|pp\*|pos (debit|purchase)|debit card purchase|checkcard( \d+)?|recurring (card )?(payment|purchase)|card purchase( with pin)?|purchase authorized on \d\d\/\d\d)\s*/i, '').replace(/^(sq \*|tst\*\s?|sp )/i, '');
    const b = BRANDS.find(([r]) => r.test(s));
    let n = b && b[1];
    if (!n) {
      let t = s.replace(/\s+(PPD|WEB|CCD|TEL) ID:.*$/i, ''); const parts = t.split(/\s{2,}/); if (parts[0].replace(/[^a-z]/gi, '').length >= 3) t = parts[0];
      t = t.replace(/\s+(bill ?pay(ment)?|web pmts?|online pmt|ach pmt|e-?payment|autopay|payment)$/i, '');
      t = t.replace(/\+?1?[-. (]*\d{3}[-. )]+\d{3}[-. ]?\d{4}/g, ' ').replace(/https?:\/\/|www\./gi, '').replace(/\*\s*[A-Z0-9]*\d[A-Z0-9]*/gi, ' ').replace(/#\s*\d+/g, ' ').replace(/\b(?=\w*\d)\w{4,}\b/g, ' ').replace(/\b\d+\b\s*$/g, ' ').replace(/\s+/g, ' ').trim()
        .replace(new RegExp('\\s+(' + STATES + ')(\\s+USA?)?$'), '').replace(TOWNS, '').replace(/[\s*#\-,.]+$/, '').replace(/\s*•\d*$/, '').trim();
      n = title(t) || title(s.slice(0, 40)) || 'Unknown';
    }
    hit = { n:n.slice(0, 48), c:b ? b[2] : '' };
  }
  nameCache.set(raw, hit); return hit;
}
const mkey = n => String(n).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'x';
const mask = s => String(s || '').replace(/\s*\n\s*/g, ' ').replace(/\d{5,}/g, m => '•' + m.slice(-3)).replace(/\s{2,}/g, '  ').trim().slice(0, 90);   // never keep long account or card numbers

/* ---- dates ---- */
const p2 = n => String(n).padStart(2, '0');
const isoD = d => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
const D = s => new Date(s + 'T00:00:00Z'), addD = (s, n) => isoD(new Date(D(s).getTime() + n * 864e5)), gap = (a, b) => Math.round((D(b) - D(a)) / 864e5);
const addM = (ym, n) => { const t = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1 + n; return `${Math.floor(t / 12)}-${p2(t % 12 + 1)}`; };
const dim = ym => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
function parseDate(s){
  s = String(s || '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d\d)-(\d\d)/))) return ok(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})\b/))) return ok(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2]);
  return null;
  function ok(y, mo, d){ const x = new Date(Date.UTC(y, mo - 1, d)); return y > 1990 && y < 2100 && x.getUTCMonth() === mo - 1 && x.getUTCDate() === d ? isoD(x) : null; }
}
function cents(s){
  if (typeof s === 'number') return Math.round(s * 100);
  s = String(s ?? '').trim(); if (!/\d/.test(s)) return null;
  const neg = /^\(.*\)$/.test(s) || /^[^\d]*[-\u2212]/.test(s) || /-$/.test(s) || /\bCR$/i.test(s), n = parseFloat(s.replace(/[^\d.]/g, ''));
  return isFinite(n) ? Math.round(n * 100) * (neg ? -1 : 1) : null;
}

/* ---- csv ---- */
function csv(text){
  text = String(text).replace(/^\uFEFF/, ''); const head = text.slice(0, 4000), sep = (head.match(/\t/g) || []).length > (head.match(/,/g) || []).length ? '\t' : ',';
  const R = []; let r = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"' && f.trim() === '') { q = true; f = ''; } else if (c === sep) { r.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; r.push(f); f = ''; if (r.some(x => x.trim())) R.push(r); r = []; } else f += c; }
  r.push(f); if (r.some(x => x.trim())) R.push(r); return R;
}
/* file text -> { kind, name, last4, rows:[{ d, desc, a, type, cat, who }], skipped } or { error } */
function readCsv(text, file = ''){
  const R = csv(text), low = R.map(r => r.map(x => x.trim().toLowerCase()));
  const at = low.findIndex(r => r.some(x => /date/.test(x)) && r.some(x => /amount|debit|credit|withdraw/.test(x)));
  if (at < 0) return { error:'No date and amount columns in this file. Export it as CSV from the bank site and try again.' };
  const h = low[at], col = (...n) => { for (const x of n) { const i = h.findIndex(y => typeof x === 'string' ? y === x : x.test(y)); if (i >= 0) return i; } return -1; }, body = R.slice(at + 1), g = (r, i) => i < 0 ? '' : (r[i] || '').trim();
  const out = { rows:[], skipped:0, last4:(file.match(/chase(\d{4})/i) || [])[1] || '' };
  if (h.includes('amount (total)')) { Object.assign(out, { kind:'p2p', name:'Venmo', bank:'venmo' });
    const c = { id:col('id'), d:col('datetime'), t:col('type'), s:col('status'), n:col('note'), f:col('from'), to:col('to'), a:col('amount (total)') };
    const tally = {}; body.forEach(r => [g(r, c.f), g(r, c.to)].forEach(x => { if (x) tally[x] = (tally[x] || 0) + 1; })); const me = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0];
    for (const r of body) { const d = parseDate(g(r, c.d)), a = cents(g(r, c.a)); if (!d || a == null) continue; if (g(r, c.s) && !/complete|issued/i.test(g(r, c.s))) { out.skipped++; continue; }
      const who = [g(r, c.to), g(r, c.f)].find(x => x && x !== me) || 'Venmo'; out.rows.push({ d, a:-a, desc:/transfer/i.test(g(r, c.t)) ? 'Venmo ' + g(r, c.t) : who, note:g(r, c.n), type:g(r, c.t), ref:g(r, c.id).replace(/"/g, '') }); }
    return out; }
  if (h.includes('transaction id') && h.includes('net amount')) { Object.assign(out, { kind:'p2p', name:'Cash App', bank:'cashapp' });
    const c = { id:col('transaction id'), d:col('date'), t:col('transaction type'), a:col('net amount'), s:col('status'), n:col('notes'), w:col(/name of sender/) };
    for (const r of body) { const d = parseDate(g(r, c.d)), a = cents(g(r, c.a)); if (!d || a == null) continue; if (/fail|cancel|declin/i.test(g(r, c.s))) { out.skipped++; continue; } out.rows.push({ d, a:-a, desc:g(r, c.w) || 'Cash App ' + g(r, c.t), note:g(r, c.n), type:g(r, c.t), ref:g(r, c.id) }); }
    return out; }
  if (h.includes('details') && h.includes('posting date')) { Object.assign(out, { kind:'checking', name:'Chase Checking', bank:'chase' });
    const c = { d:col('posting date'), n:col('description'), a:col('amount'), t:col('type') };
    for (const r of body) { const d = parseDate(g(r, c.d)), a = cents(g(r, c.a)); if (!d || a == null) { out.skipped++; continue; } out.rows.push({ d, a:-a, desc:g(r, c.n), type:g(r, c.t) }); }
    return out; }
  if (h.includes('transaction date') && h.includes('post date') && h.includes('type')) { Object.assign(out, { kind:'card', name:'Chase Freedom Unlimited', bank:'chase' });
    const c = { d:col('transaction date'), n:col('description'), a:col('amount'), t:col('type'), k:col('category') };
    for (const r of body) { const d = parseDate(g(r, c.d)), a = cents(g(r, c.a)); if (!d || a == null) { out.skipped++; continue; } out.rows.push({ d, a:-a, desc:g(r, c.n), type:g(r, c.t), cat:g(r, c.k) }); }
    return out; }
  const c = { d:col('date', 'transaction date', /date/), n:col('description', 'merchant', 'payee', 'name', /descr|merchant|payee|details|memo/), a:col('amount', /^amount/), k:col('category'), db:col('debit', /debit|withdraw/), cr:col('credit', /credit|deposit/), no:col('account #') };
  if (c.n < 0) return { error:'No description column in this file.' };
  const amex = h.includes('card member') || h.includes('extended details') || (h.length <= 6 && h[0] === 'date' && h.includes('amount') && c.db < 0 && !h.includes('type')) || /activity.*\.csv/i.test(file) && !/chase/i.test(file); const nm = x => amex ? wide(x) : x;
  let flip = 1;
  if (c.a >= 0 && !amex) { const v = body.map(r => cents(g(r, c.a))).filter(x => x); flip = v.filter(x => x < 0).length > v.length / 2 ? -1 : 1; }
  for (const r of body) { const d = parseDate(g(r, c.d)), a = c.a >= 0 ? cents(g(r, c.a)) : (Math.abs(cents(g(r, c.db)) || 0) - Math.abs(cents(g(r, c.cr)) || 0)); if (!d || a == null) { out.skipped++; continue; }
    out.rows.push({ d, a:a * flip, desc:nm(g(r, c.n)), cat:g(r, c.k) }); if (c.no >= 0 && !out.last4) out.last4 = g(r, c.no).replace(/\D/g, '').slice(-4); }
  return Object.assign(out, amex ? { kind:'card', name:'', bank:'amex' } : { kind:c.db >= 0 ? 'checking' : 'card', name:'', bank:'', unsure:1 });
}

/* ---- what a line is: s spending (refunds are negative), i income, t moving my own money ---- */
function classify(r, kind){
  const s = `${r.desc} ${r.type || ''}`, inn = r.a < 0;
  if (kind === 'card') {
    if (inn && (/^payment$/i.test(r.type || '') || /payment.{0,12}thank you|auto\s?pay|mobile payment|online payment|electronic payment|payment received/i.test(r.desc))) return { k:'t', g:'pay' };
    if (/interest charge|late fee|annual.{0,8}fee|membership fee|foreign trans/i.test(s)) return { k:'s', g:'fees' };
    if (inn && /\bcredit\b/i.test(r.desc) && /amex|platinum|gold|streaming|uber|saks|walmart|digital|airline|hotel|resy|dining|clear|equinox|statement|entertainment|dunkin/i.test(r.desc)) { const m = [[/resy|dining|dunkin/i, 'dining'], [/entertainment|streaming|digital|uber one|walmart/i, 'subs'], [/uber/i, 'auto'], [/lululemon|saks/i, 'shopping'], [/clear|hotel|airline/i, 'travel'], [/equinox/i, 'health']].find(([x]) => x.test(r.desc)); return { k:'s', g:m ? 'credit:' + m[1] : 'fees' }; }
    return { k:'s', g:'' };
  }
  if (kind === 'p2p') return /transfer|cash\s?out|add(ed)?\s?cash|deposit/i.test(r.type || '') ? { k:'t', g:'move' } : { k:'s', g:'people' };
  if (/chase credit c(ar?|r)?d|payment to chase card|american express|amex\s?(epay|e-pay|ach|pmt)|applecard|capital one.{0,14}(pmt|pymt|card)|citi (card|autopay)|discover.{0,8}(e-?pay|pay)|barclaycard|bk of amer.{0,8}(visa|mc)/i.test(s)) return { k:'t', g:'pay' };
  if (/online transfer|transfer (to|from) (chk|sav|check|x|\.)|acct_xfer|real ?time transfer|account transfer|recurring transfer/i.test(s)) return { k:'t', g:'move' };
  if (/zelle|quickpay/i.test(s)) return { k:'s', g:'people' };
  if (/venmo/i.test(s)) return { k:'s', g:'people', p:'venmo' };
  if (/cash\s?app|square cash/i.test(s)) return { k:'s', g:'people', p:'cashapp' };
  if (/national financial services|fidelity|fid bkg|schwab|vanguard|robinhood|coinbase|\blpl\b|acorns|wealthfront|betterment|e\*?trade/i.test(s)) return { k:'t', g:'invest' };
  if (inn && /draft\s?kings|fanduel|fd sptsbk|fanatics|prizepicks|twinspires|kalshi/i.test(s)) return { k:'s', g:'' };
  if (/apple cash/i.test(s)) return /xfer/i.test(s) ? { k:'t', g:'move' } : { k:'s', g:'people' };
  if (inn) { if (/interest/i.test(s)) return { k:'i', g:'Interest' }; if (/dfas|army|fed(eral)? sal/i.test(s)) return { k:'i', g:'Army' }; if (/depop/i.test(s)) return { k:'i', g:'Depop sales' }; if (/\birs\b|tax ?re?f|casttaxrfd/i.test(s)) return { k:'i', g:'Tax refund' }; if (/payroll|dir(ect)? ?dep|salary|\bpay\b/i.test(s)) return { k:'i', g:'Pay' };
    if (/debit_card|refund|reversal|return/i.test(s)) return { k:'s', g:'' }; return { k:'i', g:'Other income', q:1 }; }
  if (/\batm\b|cash withdraw/i.test(s)) return { k:'s', g:'cash' }; if (/service fee|overdraft|wire fee|monthly fee/i.test(s)) return { k:'s', g:'fees' };
  return { k:'s', g:'' };
}
const hash = s => { let a = 2166136261, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b, 33) ^ c; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };

/* rows + account -> transactions ready to save. The id comes from the line itself, so the same file twice adds nothing.
   A line that matches one already saved (same account and amount, same day, or within 3 days inside a period already
   covered) is marked dup, one saved line per new line, so two real identical charges both survive. */
function prepare(rows, acct, data){
  const seen = {}, have = [], cover = [];
  for (const k in data) { if (k.startsWith('tx/') && data[k] && data[k].ac === acct.id) have.push({ k, d:data[k].d, a:data[k].a, m:mkey(clean(data[k].m).n) }); if (k.startsWith('stmt/') && data[k] && data[k].ac === acct.id) cover.push([data[k].from, data[k].to]); }
  const used = new Set(), byKey = new Set(have.map(h => h.k)), out = rows.map(r => {
    const base = [acct.id, r.d, r.a, r.ref || r.desc.replace(/\s+/g, ' ').trim().toUpperCase()].join('|'), n = seen[base] = (seen[base] || 0) + 1, key = `tx/${r.d.slice(0, 7).replace('-', '')}/${hash(base + '|' + n)}`, c = classify(r, acct.kind), v = { d:r.d, a:r.a, m:mask(r.desc), ac:acct.id, k:c.k };
    if (c.g) v.g = c.g; else { const b = bankCat(r.cat); if (b) v.g = b; } if (c.p) v.p = c.p; if (c.q) v.q = 1; if (r.note) v.no = String(r.note).slice(0, 120); if (r.g !== undefined) { if (r.g) v.g = r.g; else delete v.g; } if (r.k) { v.k = r.k; delete v.q; } if (r.c) v.c = r.c; if (r.b) v.b = r.b; if (r.name) v.n = String(r.name).slice(0, 48);
    return { key, v, dup:false }; });
  out.forEach(o => { if (byKey.has(o.key)) { o.dup = true; used.add(o.key); } });
  const pass = f => out.forEach(o => { if (o.dup) return; const m = have.find(h => !used.has(h.k) && h.a === o.v.a && f(h, o)); if (m) { used.add(m.k); o.dup = true; } });
  pass((h, o) => h.d === o.v.d && (cover.some(([f, t]) => o.v.d >= f && o.v.d <= t) || h.m === mkey(clean(o.v.m).n)));
  pass((h, o) => Math.abs(gap(h.d, o.v.d)) <= 3 && h.m === mkey(clean(o.v.m).n) && cover.some(([f, t]) => o.v.d >= f && o.v.d <= t));
  return out;
}

/* ---- the picture: every saved record -> what the screens show ---- */
function build(data, today){
  const by = p => Object.keys(data).filter(k => k.startsWith(p + '/') && data[k] != null).map(k => ({ id:k.slice(p.length + 1), ...data[k] }));
  const cats = [...CATS.map(c => ({ ...c, ...(data['cat/' + c.id] || {}), id:c.id })), ...by('cat').filter(c => !CATS.some(x => x.id === c.id)).map((c, i) => ({ group:'other', order:50 + i, ...c }))], cat = Object.fromEntries(cats.map(c => [c.id, c]));
  const accts = by('acct').sort((a, b) => (a.order ?? 9) - (b.order ?? 9) || a.name.localeCompare(b.name)), acct = Object.fromEntries(accts.map(a => [a.id, a])), stmts = by('stmt').sort((a, b) => b.to.localeCompare(a.to));
  // Venmo and Cash App lines on a bank statement stand in for the app's own history until that history is imported
  const p2p = {}; stmts.forEach(s => { const a = acct[s.ac]; if (a && a.kind === 'p2p' && a.bank) (p2p[a.bank] ??= []).push([s.from, s.to]); });
  const tx = [];
  for (const k in data) { if (!k.startsWith('tx/') || !data[k]) continue; const t = data[k], cl = clean(t.m), key = mkey(t.n || cl.n), rule = data['rule/' + key] || {}, n = t.n || rule.n || cl.n, cr = (t.g || '').startsWith('credit:') ? t.g.slice(7) : '';
    let kind = t.uk || rule.k || t.k, why = ''; if (!t.uk && t.p && (p2p[t.p] || []).some(([f, e]) => t.d >= f && t.d <= addD(e, 4))) { kind = 't'; why = 'Counted from your ' + (t.p === 'venmo' ? 'Venmo' : 'Cash App') + ' history instead'; }
    const gtx = `${t.m || ''} ${t.n || ''} ${rule.n || ''}`, own = t.c && t.c !== 'uncat' ? split(t.c, t, gtx) : '', rc = rule.c ? split(rule.c, rule, gtx) : ''; let c = own || cr || rc || (t.c ? 'uncat' : t.g === 'people' || t.g === 'fees' || t.g === 'cash' ? t.g : cl.c || (t.g === 'gifts' && !t.cv ? 'giving' : t.g)) || 'uncat'; if (!cat[c]) c = kind === 's' ? 'uncat' : 'other';
    tx.push({ key:k, d:t.d, ym:t.d.slice(0, 7), a:t.a, n, mk:key, c:kind === 's' ? c : '', b:t.b !== undefined ? t.b : rule.b || '', k:kind, ac:t.ac, no:t.no || '', raw:t.m, g:t.g || '', why, s:t.s || '', review:kind === 's' && c === 'uncat' || !!t.q && !t.uk && !rule.k, sure:!!(own || rc) }); }
  tx.sort((a, b) => b.d.localeCompare(a.d) || a.n.localeCompare(b.n) || a.key.localeCompare(b.key));
  const yms = [...new Set(tx.map(t => t.ym))].sort(), first = tx.length ? tx[tx.length - 1].d : '', last = tx.length ? tx[0].d : '';
  const byYm = {}; tx.forEach(t => (byYm[t.ym] ??= []).push(t));
  const mine = t => t.k === 's' && !t.b, sum = a => a.reduce((n, t) => n + t.a, 0);
  const upTo = (ym, day) => (byYm[ym] || []).filter(t => +t.d.slice(8) <= day);
  const cache = {};
  function month(ym, day = 31){ const id = ym + day; if (cache[id]) return cache[id]; const L = upTo(ym, day), sp = L.filter(mine), inc = -sum(L.filter(t => t.k === 'i')), o = {}; sp.forEach(t => o[t.c] = (o[t.c] || 0) + t.a);
    const cum = []; let r = 0; const per = {}; sp.forEach(t => { const x = +t.d.slice(8); per[x] = (per[x] || 0) + t.a; }); for (let i = 1; i <= Math.min(day, dim(ym)); i++) cum.push(r += per[i] || 0);
    return cache[id] = { ym, spent:sum(sp), income:inc, cats:o, n:sp.length, cum, biz:sum(L.filter(t => t.k === 's' && t.b)) }; }
  /* a month still in progress is compared only through its latest day, never against a full month */
  const through = ym => { const L = byYm[ym] || []; if (ym < today.slice(0, 7)) return dim(ym); const c = stmts.filter(s => s.to.startsWith(ym)).map(s => +s.to.slice(8)); return L.length ? Math.max(...c, ...L.map(t => +t.d.slice(8))) : 0; };
  const has = ym => !!byYm[ym] && first.slice(0, 7) <= ym && (ym > first.slice(0, 7) || +first.slice(8) <= 5);   // a first month that starts late is not a fair base
  function compare(ym, back){ const o = addM(ym, back); if (!has(o)) return null; const day = through(ym), full = day >= dim(ym), a = month(ym, day), b = month(o, full ? 31 : day); return { ym:o, day, full, now:a.spent, was:b.spent, d:a.spent - b.spent, pct:b.spent > 0 ? (a.spent - b.spent) / b.spent * 100 : null, a, b }; }
  function year(y){ const ms = yms.filter(m => m.startsWith(y)), t = { spent:0, income:0, cats:{}, biz:0, n:0 }; ms.forEach(m => { const x = month(m); t.spent += x.spent; t.income += x.income; t.biz += x.biz; t.n += x.n; for (const c in x.cats) t.cats[c] = (t.cats[c] || 0) + x.cats[c]; });
    const both = ms.filter(m => has(addM(m, -12)) && has(m)), now = { spent:0, cats:{}, income:0 }, was = { spent:0, cats:{}, income:0 }; let part = '';
    both.forEach(m => { const c = compare(m, -12); if (!c) return; if (!c.full) part = `${m}-${p2(c.day)}`; [[now, c.a], [was, c.b]].forEach(([o, x]) => { o.spent += x.spent; o.income += x.income; for (const k in x.cats) o.cats[k] = (o.cats[k] || 0) + x.cats[k]; }); });
    return { y, months:ms, ...t, yoy:both.length ? { months:both, now, was, part, d:now.spent - was.spent, pct:was.spent > 0 ? (now.spent - was.spent) / was.spent * 100 : null } : null }; }
  const limits = by('bud'), limit = (c, ym) => { const h = (data['bud/' + c] || {}).h || {}, k = Object.keys(h).filter(m => m <= ym).sort().pop(); return k ? h[k] || 0 : 0; };
  const avg = (c, ym, n = 3) => { const v = []; for (let i = 1; i <= n; i++) { const m = addM(ym, -i); if (has(m)) v.push(month(m).cats[c] || 0); } return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
  /* days of a month each account's statements cover */
  const cover = ym => accts.filter(a => a.kind !== 'cash' && stmts.some(s => s.ac === a.id)).map(a => { const n = dim(ym), set = new Set(); stmts.filter(s => s.ac === a.id).forEach(s => { for (let i = 1; i <= n; i++) { const d = `${ym}-${p2(i)}`; if (d >= s.from && d <= s.to) set.add(i); } }); return { a, days:set.size, of:n, pct:set.size / n }; });
  /* same merchant, steady gap, steady amount */
  const recurring = (() => { const g = {}; tx.filter(t => t.k === 's' && t.a > 0 && !['groceries', 'dining', 'gas', 'people', 'cash'].includes(t.c)).forEach(t => (g[t.mk] ??= []).push(t)); const o = [];
    for (const k in g) { const L = g[k].slice().reverse(), end = (data['rule/' + k] || {}).end; if (L.length < 2 || end && L[L.length - 1].d <= end) continue; const gaps = L.slice(1).map((t, i) => gap(L[i].d, t.d)).slice(-4), r = L.slice(-5), med = gaps.slice().sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
      const f = [['month', 26, 35, 12, 3], ['2weeks', 12, 16, 26, 3], ['year', 350, 380, 1, 2], ['week', 6, 8, 52, 4], ['quarter', 85, 97, 4, 3]].find(x => med >= x[1] && med <= x[2] && L.length >= x[4] && gaps.every(y => y >= x[1] - 3 && y <= x[2] + 3)); if (!f) continue;
      const am = r.map(t => t.a), hi = Math.max(...am), lo = Math.min(...am); if (hi > lo * 1.6) continue; const z = L[L.length - 1], p = L[L.length - 2];
      o.push({ mk:k, n:z.n, c:z.c, b:z.b, every:f[0], a:z.a, was:p.a, year:z.a * f[3], last:z.d, next:addD(z.d, med), up:z.a - p.a, jump:L.length > 2 && z.a - p.a >= 50 && Math.abs(p.a - L[L.length - 3].a) <= 1, steady:hi - lo <= hi * .03 || z.a === p.a, active:gap(z.d, last) <= med + 12, count:L.length }); }
    /* bills he told us about (or that an email confirmed) win over the guess for the same merchant */
    const per = { month:12, year:1, week:52, '2weeks':26, quarter:4 };
    by('bill').forEach(x => { const i = x.mk ? o.findIndex(q => q.mk === x.mk && (!x.only || Math.abs(q.a - x.a) < 100)) : -1; if (i >= 0) o.splice(i, 1); let d = x.on; const step = () => x.every === 'week' ? addD(d, 7) : x.every === '2weeks' ? addD(d, 14) : (() => { const m = addM(d.slice(0, 7), 12 / per[x.every]); return `${m}-${p2(Math.min(+x.on.slice(8), dim(m)))}`; })(); while (d < today) d = step();
      o.push({ mk:x.mk || 'bill-' + x.id, bill:x.id, n:x.n, c:split(x.c, x, x.n), b:x.b || '', every:x.every, a:x.a, was:x.a, year:x.a * per[x.every], last:'', next:d, up:0, steady:!x.about, active:true, count:0, note:x.no || '' }); });
    return o.sort((a, b) => b.year - a.year); })();
  const loans = by('loan').map(l => { const paid = tx.filter(t => t.mk === l.mk && t.d > l.at && t.a > 0).reduce((n, t) => n + t.a, 0), left = Math.max(0, l.bal - paid), all = tx.filter(t => t.mk === l.mk && t.a > 0).reduce((n, t) => n + t.a, 0); return { ...l, left, months:l.pay ? Math.ceil(left / l.pay) : 0, end:l.pay && left ? addM(today.slice(0, 7), Math.ceil(left / l.pay)) : '', ytd:tx.filter(t => t.mk === l.mk && t.a > 0 && t.ym.slice(0, 4) === today.slice(0, 4)).reduce((n, t) => n + t.a, 0), all }; });
  function movers(c){ if (!c) return []; const ks = new Set([...Object.keys(c.a.cats), ...Object.keys(c.b.cats)]); return [...ks].map(k => ({ c:k, now:c.a.cats[k] || 0, was:c.b.cats[k] || 0, d:(c.a.cats[k] || 0) - (c.b.cats[k] || 0) })).filter(x => Math.abs(x.d) >= 500).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)); }
  const twice = ym => { const o = [], g = {}; (byYm[ym] || []).filter(t => t.k === 's' && t.a >= 500).forEach(t => (g[[t.mk, t.a, t.d, t.ac].join('|')] ??= []).push(t)); for (const k in g) if (g[k].length > 1) o.push(g[k]); return o; };
  const unusual = ym => { const o = []; (byYm[ym] || []).filter(t => mine(t) && t.a >= 10000).forEach(t => { const h = tx.filter(x => mine(x) && x.c === t.c && x.a > 0 && x.d < t.d).map(x => x.a).sort((a, b) => a - b); if (h.length >= 8) { const m = h[Math.floor(h.length / 2)], top = h[Math.floor(h.length * .95)]; if (t.a > m * 3 && t.a > top) o.push({ t, x:t.a / m }); } }); return o.sort((a, b) => b.t.a - a.t.a); };
  const merchants = L => { const g = {}; L.filter(mine).forEach(t => { const m = g[t.mk] ??= { mk:t.mk, n:t.n, c:t.c, a:0, count:0 }; m.a += t.a; m.count++; }); return Object.values(g).sort((a, b) => b.a - a.a); };
  const goals = by('goal').sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(g => { const adds = by('gadd').filter(x => x.id.startsWith(g.id + '/')).sort((a, b) => b.d.localeCompare(a.d)), saved = (g.start || 0) + adds.reduce((n, x) => n + x.a, 0), left = Math.max(0, g.t - saved), rec = adds.filter(x => gap(x.d, today) <= 92), span = rec.length ? Math.max(1, Math.min(3, gap(rec[rec.length - 1].d, today) / 30.4)) : 0, rate = span ? rec.reduce((n, x) => n + x.a, 0) / span : 0, mo = g.due ? Math.max(1, gap(today, g.due) / 30.4) : 0;
    return { ...g, adds, saved, left, pct:g.t ? Math.max(0, Math.min(100, saved / g.t * 100)) : 0, rate, need:g.due ? Math.ceil(left / mo) : 0, eta:left && rate > 0 ? addD(today, Math.min(36500, Math.round(left / rate * 30.4))) : '' }; });
  return { today, cats, cat, accts, acct, stmts, tx, yms, first, last, byYm, month, through, has, compare, year, limits, limit, avg, cover, recurring, loans, movers, twice, unusual, merchants, goals, mine, review:tx.filter(t => t.review) };
}
const API = { CATS, GROUPS, clean, mkey, mask, parseDate, cents, csv, readCsv, classify, prepare, build, addM, addD, gap, dim, isoD, hash, wide };
if (typeof module === 'object' && module.exports) module.exports = API; else root.DHBudgetEngine = API;
})(typeof window !== 'undefined' ? window : globalThis);
