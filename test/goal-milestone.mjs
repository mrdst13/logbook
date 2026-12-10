// ═══════════════════════════════════════════════════════════════════
// A GOAL THE PILOT SET IS HIS UNTIL HE CHANGES IT
//
// Martin 2026-12-10: "jai atteint les 1500 heures dans on type la barre que je
// trackait et tu as changer ca a 5000 sans raison et je peux pas le changer".
//
// The milestone card tracked a personal goal only while he was still short of
// it:
//
//     if (personalGoal > 0 && personalGoal > achievedInCategory) { ... }
//
// The moment he crossed 1500 h on the E2 the condition went false and the card
// fell back to the generic career ladder — his career total is past 3500, so it
// landed on 5000. The goal was never deleted; it just stopped being shown.
//
// And it could not be put back. Re-entering 1500 saved fine, but any target at
// or below the hours already flown failed the same test on the next render, so
// every attempt looked ignored. Reaching a goal turned it into something he was
// locked out of.
//
// Pinned here: a set goal is displayed whether or not it has been reached, a
// reached one says so with the hours that did it, the generic ladder is only
// for a pilot who set no goal, and a goal below what he has flown still sticks.
//
// Run:  node test/goal-milestone.mjs   (also part of `npm test`)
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

// His shape: 2781 h brought forward (career), 782.7 of it already on the E2,
// plus 400 logged legs on type. Career ends far past the goal, which is what
// used to drag the card onto the 5000 rung.
function render(goal, lang) {
  w.eval(`
    localStorage.clear();
    localStorage.setItem('cumulo_lang', ${JSON.stringify(lang || 'en')});
    DB.saveProfile({ fname:'T', lname:'P', rank:'F/O', fleet:'E195-E2',
      personalGoalKind: ${goal > 0 ? "'aircraft'" : "'total'"},
      personalGoalContext: ${goal > 0 ? "'E195-E2'" : "''"},
      personalGoalHrs: ${goal}, personalGoalBroughtForward: ${goal > 0 ? 782.7 : 0} });
    localStorage.setItem('cumulo_opening_balances_v1', JSON.stringify({
      balances:{ total:2781 }, cutoffDate:'2025-11-27', attestedBy:'T P',
      attestedAt:'2026-07-07T00:00:00Z', hash:'seed' }));
    var out=[];
    for (var i=0;i<400;i++){
      var d=new Date(Date.UTC(2026,0,1)+i*43200000).toISOString().slice(0,10);
      out.push({ id:'f'+i, date:d, flightNum:'PD'+(100+i), type:'E195-E2', reg:'C-GZQW',
        route:'YOW-YYZ', block:1.9, total:1.9, meDayCop:1.9, ldgDay:1, crewPosition:'SIC' });
    }
    localStorage.setItem('logbook_v1', JSON.stringify(out));
    flights = DB.load();
    if (!document.getElementById('dashNextColumn')) {
      document.body.insertAdjacentHTML('beforeend','<div id="dashNextColumn"></div>');
    }
    _dashRenderNextColumn();
  `);
  const html = w.eval("document.getElementById('dashNextColumn').innerHTML");
  const i = html.indexOf("openDashDrill('milestone')");
  const slice = i >= 0 ? html.slice(Math.max(0, i - 800), i + 800) : '';
  return slice.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

const hours = JSON.parse(w.eval(`(function(){
  var r=calcStats(); var m=totalsWithOpening(r);
  return JSON.stringify({ career:(m.total||m.block), onType:_dashGoalAchievedHours('aircraft','E195-E2',m) });
})()`));

// ── 1. The scenario is genuinely his: goal passed, career far beyond ────────
{
  render(1500, 'en');
  const h = JSON.parse(w.eval(`(function(){
    var r=calcStats(); var m=totalsWithOpening(r);
    return JSON.stringify({ career:(m.total||m.block), onType:_dashGoalAchievedHours('aircraft','E195-E2',m) });
  })()`));
  chk('1 the goal really is reached in this fixture', h.onType > 1500);
  chk('1 the career total really is past the next rungs', h.career > 2500);
}

// ── 2. A reached goal stays on the card, and says it is reached ─────────────
{
  const t = render(1500, 'en');
  chk('2 the goal he set is still the headline', /1,500 hrs on E195-E2/.test(t));
  chk('2 the generic ladder does not take over', !/5,000|5000 hrs/.test(t));
  chk('2 reaching it is stated', /REACHED/i.test(t) && /Goal reached/i.test(t));
  chk('2 the hours that did it are shown, not "0.0 to go"',
    /15\d\d\.\d hrs/.test(t) && !/0\.0 hrs to go/.test(t));
}

// ── 3. An unreached goal is unchanged by all this ───────────────────────────
{
  const t = render(2000, 'en');
  chk('3 an unreached goal still counts down', /2,000 hrs on E195-E2/.test(t));
  chk('3 it shows the remainder', /hrs to go/.test(t));
  chk('3 it is not marked reached', !/REACHED/i.test(t));
}

// ── 4. No goal set: the generic ladder is the right answer ──────────────────
{
  const t = render(0, 'en');
  chk('4 with no goal, the automatic milestone shows', /5,000 hrs/.test(t));
  chk('4 and it is not labelled as his goal', !/REACHED/i.test(t));
}

// ── 5. French reads as French ──────────────────────────────────────────────
{
  const t = render(1500, 'fr');
  chk('5 the unit is h, not hrs', /1 500 h sur E195-E2/.test(t));
  chk('5 reaching it is stated in French', /ATTEINT/.test(t) && /Objectif atteint/.test(t));
  const u = render(2000, 'fr');
  chk('5 the remainder is in French too', /Plus que .* h ·/.test(u) && !/hrs/.test(u));
}

// ── 6. The source keeps the guarantee ──────────────────────────────────────
{
  const data = readFileSync(join(root, 'src/js/02-data.js'), 'utf8');
  const drill = readFileSync(join(root, 'src/js/21-dash-drilldown.js'), 'utf8');
  chk('6 the card no longer drops a goal once it is met',
    data.indexOf('personalGoal > 0 && personalGoal > achievedInCategory') === -1);
  chk('6 the panel tracks the goal he set, reached or not',
    drill.indexOf('const activeTarget = (currentGoal > 0) ? currentGoal : nextAuto;') !== -1);
  chk('6 the panel says the next target is his to choose',
    drill.indexOf('will not change it on its own') !== -1);
}

if (failures.length) {
  console.error('goal-milestone: FAIL\n  - ' + failures.join('\n  - '));
  process.exit(1);
}
console.log('goal-milestone: all assertions passed (a set goal is never replaced, a reached one says so, the auto ladder is only for pilots who set none)');
process.exit(0);
