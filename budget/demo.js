/* Budget tab, part 3: made-up sample data for the "See it with sample data" button and the tests. Never saved. */
(root => {
'use strict';
function demo(today, E){
  let s = 20261222; const R = () => (s = Math.imul(s ^ (s >>> 15), 2246822519) + 1 | 0, ((s ^ (s >>> 13)) >>> 0) / 4294967296), rr = (a, b) => a + R() * (b - a), pick = a => a[Math.floor(R() * a.length)];
  const o = { 'acct/freedom':{ name:'Chase Freedom Unlimited', kind:'card', bank:'chase', order:0 }, 'acct/gold':{ name:'Amex Gold', kind:'card', bank:'amex', order:1 }, 'acct/plat':{ name:'Amex Platinum', kind:'card', bank:'amex', order:2 }, 'acct/check':{ name:'Chase Checking', kind:'checking', bank:'chase', order:3 }, 'acct/save':{ name:'Chase Savings', kind:'savings', bank:'chase', order:4 } };
  const cur = today.slice(0, 7), end = E.addD(today, -1), rows = {}; const add = (ac, d, a, desc, x = {}) => { if (d <= end) (rows[ac + d.slice(0, 7)] ??= []).push({ d, a:Math.round(a * 100), desc, ...x }); };
  for (let i = -25; i <= 0; i++) { const ym = E.addM(cur, i), n = E.dim(ym), day = x => `${ym}-${String(Math.min(n, Math.max(1, Math.round(x)))).padStart(2, '0')}`, mo = +ym.slice(5), gr = 1 + (i + 25) * .004;
    add('check', day(1), 1850, 'OAKWOOD APARTMENTS RENT  WEB PMTS'); add('check', day(12), rr(88, 168) * (mo > 5 && mo < 10 ? 1.3 : 1), 'NASHVILLE ELECTRIC BILL PAY'); add('check', day(17), 74.99, 'XFINITY INTERNET'); add('check', day(9), 118.4 + (i > -8 ? 14 : 0), 'STATE FARM INSURANCE'); add('check', day(22), 286.12, 'NELNET STUDENT LN');
    add('check', day(15), -3150 * gr, 'ACME CO PAYROLL', { type:'ACH_CREDIT' }); add('check', day(n), -3150 * gr, 'ACME CO PAYROLL', { type:'ACH_CREDIT' }); add('save', day(n), -(18 + i * .3), 'INTEREST PAYMENT');
    add('check', day(16), 500, 'Online Transfer to SAV ...0000'); add('save', day(16), -500, 'Online Transfer from CHK ...0000'); add('check', day(6), rr(900, 1500), 'AMERICAN EXPRESS ACH PMT'); add('gold', day(5), -rr(900, 1500), 'AUTOPAY PAYMENT - THANK YOU');
    for (let k = 0; k < 7; k++) add('gold', day(2 + k * 4 + R() * 2), rr(38, 142) * gr, pick(['KROGER #0512 FRANKLIN TN', "TRADER JOE'S #664 NASHVILLE TN", 'PUBLIX #1188', 'WHOLEFDS FRK 10232']));
    for (let k = 0; k < 11; k++) add(R() > .3 ? 'gold' : 'freedom', day(1 + R() * (n - 1)), rr(8, 74) * gr, pick(['CHICK-FIL-A #02113', 'TST* RIVERSIDE GRILL', 'SQ *HONEST COFFEE', 'CHIPOTLE 1877', 'STARBUCKS STORE 08112', 'SQ *FIVE POINTS PIZZA', 'DOORDASH*TACO PLACE']));
    for (let k = 0; k < 4; k++) add('freedom', day(3 + k * 7), rr(14, 46), pick(['TESLA SUPERCHARGER US', 'SHELL OIL 5744', 'TWICE DAILY #6120']));
    for (let k = 0; k < 4; k++) add(pick(['freedom', 'plat']), day(1 + R() * (n - 1)), rr(16, 190) * (mo === 12 ? 1.9 : mo === 11 ? 1.4 : 1), pick(['AMAZON MKTPL*2K4', 'TARGET 00018', 'BEST BUY 0412', 'NIKE.COM']));
    add('freedom', day(4), 11.99 + (i > -6 ? 1 : 0), 'SPOTIFY USA'); add('freedom', day(8), i > -4 ? 19.99 : 17.99, 'NETFLIX.COM'); add('plat', day(11), 20, 'ANTHROPIC CLAUDE'); add('freedom', day(20), 39.99, 'ORANGETHEORY FITNESS'); add('freedom', day(19), rr(24, 48), 'CVS/PHARMACY #07'); add('plat', day(14), rr(20, 38), 'SPORT CLIPS TN');
    if (mo % 3 === 0) add('freedom', day(18), rr(52, 96), 'CHEWY.COM'); if ([3, 6, 7, 10, 12].includes(mo)) { add('plat', day(10), rr(220, 480), 'DELTA AIR LINES ATLANTA'); add('plat', day(13), rr(260, 720), 'MARRIOTT CHARLESTON'); } if (mo === 7) add('plat', day(12), 895, 'RENEWAL MEMBERSHIP FEE');
    if (mo % 2) add('plat', day(21), rr(60, 190), 'TICKETMASTER'); add('check', day(23), rr(20, 90), 'Zelle payment to Sample Friend JPM99x1y2z3'); add('freedom', day(7), rr(25, 80), 'CLIENT LUNCH PLACE GRILL', { biz:'KFG' }); }
  const byA = {}; for (const k in rows) { const a = k.slice(0, -7), ym = k.slice(-7); const acct = { id:a, ...o['acct/' + a] }, sid = `${a}-${ym}`; const L = rows[k]; E.prepare(L, acct, {}).forEach((p, i) => { if (L[i].biz) p.v.b = L[i].biz; o[p.key] = { ...p.v, s:sid }; }); const to = ym === cur ? end : `${ym}-${E.dim(ym)}`; o['stmt/' + sid] = { ac:a, from:ym + '-01', to, n:L.length, name:'Sample' }; byA[a] = 1; }
  const st = E.addM(cur, -8); Object.entries({ groceries:65000, dining:42000, shopping:40000, subs:6000, gas:14000, travel:60000 }).forEach(([c, a]) => o['bud/' + c] = { h:{ [st]:a } });
  o['goal/trip'] = { n:'Trip fund', t:400000, start:60000, due:E.addD(today, 190), order:0 }; o['goal/safety'] = { n:'Emergency fund', t:1500000, start:700000, order:1 };
  [20, 50, 80].forEach((d, i) => { o['gadd/trip/' + i] = { d:E.addD(today, -d), a:30000 }; o['gadd/safety/' + i] = { d:E.addD(today, -d), a:50000 }; });
  return o;
}
if (typeof module === 'object' && module.exports) module.exports = demo; else root.DHBudgetDemo = demo;
})(typeof window !== 'undefined' ? window : globalThis);
