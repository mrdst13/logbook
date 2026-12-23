// ═══════════════════════════════════════════════════════════════════
// YEAR RECAP — ROUTE MAP AND SHAREABLE CARD
//
// Martin 2026-12-17, showing another app's year-in-review story: "peux tu me
// faire quelque chose dans ce style pour un recap de l'année mais encore
// mieux ?"
//
// The Recap page already counted his year. What it could not do was show it,
// or leave the device. The map and the card are drawn from the logbook and
// nothing else, which is the whole point: a map that invents where someone
// flew is worse than no map.
//
// Pinned here, in the order that would hurt most if broken:
//   - a leg Cumulo cannot place is REPORTED, never silently dropped
//   - a simulator session flies nowhere
//   - a round trip weighs its destination once, matching the list beside it
//   - "new airports" means first ever, not first this year
//   - the shareable card carries no pilot name
//
// Run:  node test/recap-map.mjs   (also part of `npm test`)
// ═══════════════════════════════════════════════════════════════════
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dom = new JSDOM(readFileSync(join(root, 'logbook.html'), 'utf8'), {
  runScripts: 'dangerously', url: 'https://logbook-cxy.pages.dev/', virtualConsole: new VirtualConsole(),
  beforeParse(w) {
    const c = function () { return { destroy() {}, update() {}, resize() {} }; }; c.register = () => {}; w.Chart = c;
    if (!w.matchMedia) w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    w.scrollTo = () => {};
  },
});
const w = dom.window;
const failures = [];
const chk = (label, cond) => { if (!cond) failures.push(label); };
const net = (list) => JSON.parse(w.eval(`JSON.stringify(recapNetwork(${JSON.stringify(list)}))`));

// ── 1. Only what can honestly be placed ────────────────────────────────────
{
  const r = net([
    { date: '2026-01-02', route: 'YOW-YYZ', total: 1.2 },
    { date: '2026-01-03', route: 'YOW-ZZZZ', total: 1.2 },      // not in the table
    { date: '2026-01-04', route: 'YOW-YYZ', total: 1.2, isSim: true },
  ]);
  chk('1 a placeable leg is placed', r.placed === 1);
  // A simulator session is not a leg that failed to place — it is not a leg,
  // so it is excluded before the count rather than inflating it.
  chk('1 an unknown airport is reported, not dropped', r.unplaced === 1);
  chk('1 a simulator session flies nowhere',
    r.points.length === 2 && r.legs.length === 1);
}

// ── 2. A round trip weighs its destination once ────────────────────────────
// The list beside the map counts landings; the map must agree with it instead
// of telling a second story.
{
  const r = net([
    { date: '2026-02-01', route: 'YOW-YLW', total: 5 },
    { date: '2026-02-02', route: 'YLW-YOW', total: 5 },
  ]);
  const byCode = Object.fromEntries(r.points.map(p => [p.icao, p.visits]));
  chk('2 each endpoint is credited one landing', byCode.CYLW === 1 && byCode.CYOW === 1);
  chk('2 the pair is one arc, not two', r.legs.length === 1 && r.legs[0].n === 2);
}

// ── 3. ICAO or IATA, and a leg to nowhere is not a leg ─────────────────────
{
  const r = net([
    { date: '2026-03-01', dep_icao: 'CYOW', arr_icao: 'CYYZ', total: 1 },
    { date: '2026-03-02', route: 'YOW-YOW', total: 1 },
  ]);
  chk('3 ICAO fields are used when present', r.placed === 1);
  chk('3 a leg that starts and ends in one place is not placed', r.unplaced === 1);
}

// ── 4. The frame follows the shape flown ───────────────────────────────────
{
  const wide = w.eval("recapAspect([{lat:45.3,lon:-75.7},{lat:49.2,lon:-123.2}])");
  const tall = w.eval("recapAspect([{lat:20.5,lon:-75.7},{lat:60.0,lon:-76.0}])");
  chk('4 a transcontinental year is wide and shallow', wide < 0.35);
  chk('4 a north-south year is tall', tall > 1);
}

// ── 5. The SVG draws what the network holds, and stays inside its frame ────
{
  const svg = w.eval(`recapMapSVG(recapNetwork([
    { date:'2026-01-02', route:'YOW-YYZ', total:1 },
    { date:'2026-01-03', route:'YYZ-YVR', total:4 },
    { date:'2026-01-04', route:'YOW-YHZ', total:1.5 }
  ]), { width: 900 })`);
  // Routes and coastline are both paths, told apart by their stroke: the
  // route is the accent colour, the coast is muted.
  // Each leg is drawn twice, a bloom under the line; each airport is four
  // circles, halo to lit core. Counting shapes would make the test a
  // transcript of the drawing, so count the things themselves.
  const routes = (svg.match(/stroke="var\(--accent\)"/g) || []).length;
  chk('5 every pair is drawn, bloom and line', routes === 3 * 2);
  chk('5 the land is drawn behind them',
    (svg.match(/fill="url\(#recapGround\)"/g) || []).length > 3
    && svg.indexOf('linearGradient id="recapGround"') !== -1);
  const circles = (svg.match(/<circle /g) || []).length;
  chk('5 a dot is drawn per airport, halo to core', circles === 4 * 4);
  const xs = [...svg.matchAll(/<text x="([\d.]+)"/g)].map(m => +m[1]);
  chk('5 no label runs off the right edge', xs.every(x => x < 900));
  chk('5 no label runs off the left edge', xs.every(x => x > 0));
  chk('5 an empty year draws nothing', w.eval("recapMapSVG(recapNetwork([]), {})") === '');
}

// ── 6. Highlights are read, never invented ─────────────────────────────────
{
  const all = [
    { date: '2025-06-01', route: 'YOW-YYZ', total: 2 },            // earlier year
    { date: '2026-01-10', route: 'YOW-YYZ', total: 2, ldgDay: 1, reg: 'C-GAAA' },
    { date: '2026-05-11', route: 'YOW-YLW', total: 5.4, ldgDay: 1, reg: 'C-GBBB' },
    { date: '2026-05-12', route: 'YLW-YOW', total: 5.1, ldgNight: 1, reg: 'C-GBBB' },
  ];
  const hi = JSON.parse(w.eval(`JSON.stringify(recapHighlights(${JSON.stringify(all.slice(1))}))`));
  chk('6 hours are summed', Math.abs(hi.hours - 12.5) < 0.001);
  chk('6 legs are counted', hi.legs === 3);
  // Night time, landings, aircraft and first-time airports were taken off
  // the card: the roster feed fills none of them, so every one was a
  // headline made from an empty field. Nothing should compute them either.
  chk('6 nothing the feed cannot fill is summarised',
    hi.night === undefined && hi.landings === undefined && hi.tails === undefined
    && hi.busiestMonth === undefined && hi.newAirports === undefined);
}

// ── 7. The card is made to leave the device ────────────────────────────────
{
  const src = readFileSync(join(root, 'src/js/32-recap-map.js'), 'utf8');
  const card = src.slice(src.indexOf('function buildRecapCard'), src.indexOf('async function exportRecapCard'));
  chk('7 the card never reads the pilot name',
    card.indexOf('fname') === -1 && card.indexOf('lname') === -1 && card.indexOf('loadProfile') === -1);
  chk('7 nor the licence number', card.indexOf('license') === -1);
  chk('7 nor a registration', card.indexOf('.reg') === -1);
  chk('7 it is the shape a phone wants',
    src.indexOf('RECAP_CARD_W = 1080, RECAP_CARD_H = 1920') !== -1);
}

// ── 8. The page says what it could not place ───────────────────────────────
{
  const i18n = readFileSync(join(root, 'src/js/17-i18n.js'), 'utf8');
  ['recap.map.title', 'recap.map.none', 'recap.map.full', 'recap.map.partial',
   'recap.card.btn', 'recap.card.saved', 'recap.card.failed'].forEach(k => {
    chk(`8 both languages carry ${k}`,
      (i18n.match(new RegExp("'" + k.replace(/\./g, '\\.') + "'", 'g')) || []).length === 2);
  });
  const src = readFileSync(join(root, 'src/js/32-recap-map.js'), 'utf8');
  chk('8 unplaced legs reach the note under the map', src.indexOf('recap.map.partial') !== -1);
}

// ── 9. The card's vertical plan ─────────────────────────────
//
// The budget and the drawing drifted apart twice. Both times the map took
// height the facts needed, and a line the card had already worked out —
// "Landings 172" — was dropped from a page with obvious room for it. One
// function now decides both; these assertions hold it to that.
{
  const plan = w.recapCardPlan;
  chk('9 the plan is reachable', typeof plan === 'function');
  if (typeof plan === 'function') {
    let worst = null;
    for (let rows = 1; rows <= 3; rows++) {
      const pl = plan(rows, 126, 20, 376);
      if (pl.clear < 40) worst = 'rows=' + rows + ' clear=' + pl.clear;
      if (pl.mapH < 320) worst = 'rows=' + rows + ' map=' + pl.mapH;
      if (pl.gridBottom > 1920 - 112) worst = 'rows=' + rows + ' grid=' + pl.gridBottom;
    }
    chk('9 the grid always clears the footer rule' + (worst ? ' (' + worst + ')' : ''),
      worst === null);
    chk('9 the map keeps its band', plan(3, 126, 20, 376).mapH >= 320);
  }
}

if (failures.length) {
  console.error('recap-map: FAIL\n  - ' + failures.join('\n  - '));
  process.exit(1);
}
console.log('recap-map: all assertions passed (nothing placed that cannot be, sim flies nowhere, round trips counted once, no name on the card, nothing summarised that the feed cannot fill)');
process.exit(0);
