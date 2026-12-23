// ═══════════════════════════════════════════
// FEATURE 9b — YEAR RECAP: ROUTE MAP + SHAREABLE CARD
// ═══════════════════════════════════════════
//  The Recap page already counted the year well. What it had no way to do was
//  SHOW it: a pilot's year is a shape on a map, and the one thing he might
//  actually want to post is a picture of it.
//
//  Everything here is drawn from the logbook and nothing else. A leg whose two
//  airports are not both in AIRPORT_COORDS is not placed, not estimated, and
//  not quietly dropped either — the count of unplaced legs is reported under
//  the map, the same way the distance fact already reports what it could not
//  measure. Empty beats guessed, and a map that lies about where someone flew
//  is worse than no map.
//
//  The share card carries NO pilot name: it is made to leave the device.
// ═══════════════════════════════════════════

// ─── The network behind the map ────────────────────────────────────────────
// A leg contributes ONE arc between its two endpoints; repeats thicken it.
// Airport weight counts LANDINGS, matching _recapAirportVisits — a round trip
// weighs its destination once, not twice, so the map agrees with the list
// beside it instead of telling a second story.
function recapNetwork(flightsArr) {
  const pts = {};        // icao -> { icao, iata, lat, lon, visits }
  const legs = {};       // "A|B" (sorted) -> { a, b, n }
  let unplaced = 0, placed = 0;

  const coords = (typeof AIRPORT_COORDS !== 'undefined') ? AIRPORT_COORDS : {};
  // Where each resolved airport actually is. The curated table answers first
  // because it carries Cumulo's own naming, then the full OurAirports set.
  //
  // Grand Cayman showed up in "new airports" at the foot of the card — that
  // list reads route codes and needs no position — while the map drew neither
  // a dot nor a line for it, because nothing knew where GCM was. One source of
  // truth for "can this be placed" ends that split. (Martin 2026-12-23: "tu la
  // mis en bas dans new airport mais tu as pas mis la ligne ces tout".)
  const place = {};
  const toIcao = (code) => {
    if (!code) return '';
    const c = String(code).trim().toUpperCase();
    if (coords[c]) { place[c] = coords[c]; return c; }
    if (typeof iataToIcao === 'function') {
      const i = iataToIcao(c);
      if (i && coords[i]) { place[i] = coords[i]; return i; }
    }
    if (typeof airportLookup === 'function') {
      const a = airportLookup(c);
      if (a) { place[a.icao] = { lat: a.lat, lon: a.lon, name: a.name }; return a.icao; }
    }
    return '';
  };

  (flightsArr || []).forEach(f => {
    if (!f || f.isSim) return;                  // a simulator session flies nowhere
    const parts = String(f.route || '').split(/[\s\-\/]+/).map(s => s.trim()).filter(Boolean);
    const depRaw = f.dep_icao || parts[0] || '';
    const arrRaw = f.arr_icao || parts[parts.length - 1] || '';
    const a = toIcao(depRaw), b = toIcao(arrRaw);
    if (!a || !b || a === b) { unplaced++; return; }
    placed++;

    [[a, false], [b, true]].forEach(([icao, isArrival]) => {
      if (!pts[icao]) {
        const c = place[icao] || coords[icao];
        pts[icao] = { icao: icao, lat: c.lat, lon: c.lon, name: c.name || '', visits: 0 };
      }
      if (isArrival) pts[icao].visits++;
    });

    const key = a < b ? a + '|' + b : b + '|' + a;
    if (!legs[key]) legs[key] = { a: a < b ? a : b, b: a < b ? b : a, n: 0 };
    legs[key].n++;
  });

  return {
    points: Object.keys(pts).map(k => pts[k]).sort((x, y) => y.visits - x.visits),
    legs: Object.keys(legs).map(k => legs[k]).sort((x, y) => y.n - x.n),
    placed: placed,
    unplaced: unplaced,
  };
}

// ─── Projection ────────────────────────────────────────────────────────────
// Web Mercator, then fitted to the points actually flown. Fitting to the data
// rather than to a fixed window means a year spent between Ottawa and Halifax
// fills the frame as well as one that reaches Mexico.
function _recapProject(points, w, h, pad) {
  // BOTH axes in the same units. x was degrees of longitude while y was
  // Mercator units built from radians — a factor of about 57 between them, so
  // every network was squashed into a horizontal stripe and the coast with it.
  // (Martin 2026-12-22: 'des ligne tout croche' — the bend was not the cause.)
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI / 180) / 2));
  const lonR = (lon) => lon * Math.PI / 180;
  if (!points.length) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  points.forEach(p => {
    const x = lonR(p.lon), y = merc(p.lat);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  });
  // A single airport, or a perfectly vertical/horizontal pair, would divide by
  // zero: give it a minimum span so the frame stays sane.
  const spanX = Math.max(maxX - minX, 0.02);
  const spanY = Math.max(maxY - minY, 0.012);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const innerW = w - pad * 2, innerH = h - pad * 2;
  const scale = Math.min(innerW / spanX, innerH / spanY);
  return function (lat, lon) {
    return {
      x: w / 2 + (lonR(lon) - cx) * scale,
      y: h / 2 - (merc(lat) - cy) * scale,
    };
  };
}

// The path a leg actually takes, sampled along the great circle and projected
// point by point.
//
// The first version bent every leg by a fixed perpendicular offset in SCREEN
// space. On a wide, shallow map that produced arcs bowing in arbitrary
// directions, crossing each other at random: Martin, 2026-12-22, "des ligne
// tout croche", and he was right. A great circle drawn on Mercator curves on
// its own, the way a route on a wall map does — short legs read almost
// straight, long ones lean north the way the aeroplane actually flies. It is
// both the better drawing and the truer one.
function _recapGreatCircle(lat1, lon1, lat2, lon2, steps) {
  const toR = (d) => d * Math.PI / 180, toD = (r) => r * 180 / Math.PI;
  const f1 = toR(lat1), l1 = toR(lon1), f2 = toR(lat2), l2 = toR(lon2);
  const sinHalfLat = Math.sin((f2 - f1) / 2), sinHalfLon = Math.sin((l2 - l1) / 2);
  const d = 2 * Math.asin(Math.sqrt(sinHalfLat * sinHalfLat + Math.cos(f1) * Math.cos(f2) * sinHalfLon * sinHalfLon));
  if (!isFinite(d) || d === 0) return [[lat1, lon1], [lat2, lon2]];
  const n = Math.max(2, steps || 48);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = Math.sin((1 - t) * d) / Math.sin(d);
    const b = Math.sin(t * d) / Math.sin(d);
    const x = a * Math.cos(f1) * Math.cos(l1) + b * Math.cos(f2) * Math.cos(l2);
    const y = a * Math.cos(f1) * Math.sin(l1) + b * Math.cos(f2) * Math.sin(l2);
    const z = a * Math.sin(f1) + b * Math.sin(f2);
    pts.push([toD(Math.atan2(z, Math.sqrt(x * x + y * y))), toD(Math.atan2(y, x))]);
  }
  return pts;
}

// ─── The map, as SVG (screen) ──────────────────────────────────────────────
// The bounding box of the network, in projected units. A transcontinental
// year is wide and shallow; a north-south one is tall. Sizing the frame to
// the data beats a fixed box that leaves a thin band floating in the middle.
function recapAspect(points) {
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI / 180) / 2));
  if (!points || !points.length) return 0.45;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  points.forEach(p => {
    const x = p.lon * Math.PI / 180, y = merc(p.lat);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  });
  const sx = Math.max(maxX - minX, 0.02), sy = Math.max(maxY - minY, 0.012);
  return sy / sx;
}

// Meridians and parallels behind the routes.
//
// Correct arcs on a bare field still read as a flat scribble: Martin's network
// spans 55 degrees of longitude against 10 of latitude, so with nothing behind
// it the whole year collapses onto one line — "extremement laid", 2026-12-22.
// A graticule is real geography, costs no data, and turns a plot into a map:
// the lines bend with the projection, so the eye reads latitude at a glance.
// Returned as [{x1,y1,x2,y2}] in frame coordinates, already clipped.
function recapGraticule(proj, w, h, bounds) {
  const out = [];
  const inside = (q) => q.x >= -40 && q.x <= w + 40 && q.y >= -40 && q.y <= h + 40;
  const latStep = 10, lonStep = 15;
  const lat0 = Math.floor(bounds.minLat / latStep) * latStep - latStep;
  const lat1 = Math.ceil(bounds.maxLat / latStep) * latStep + latStep;
  const lon0 = Math.floor(bounds.minLon / lonStep) * lonStep - lonStep;
  const lon1 = Math.ceil(bounds.maxLon / lonStep) * lonStep + lonStep;
  for (let lat = lat0; lat <= lat1; lat += latStep) {
    const pts = [];
    for (let lon = lon0; lon <= lon1; lon += 2) pts.push(proj(lat, lon));
    for (let i = 1; i < pts.length; i++) {
      if (inside(pts[i - 1]) || inside(pts[i])) out.push({ x1: pts[i - 1].x, y1: pts[i - 1].y, x2: pts[i].x, y2: pts[i].y });
    }
  }
  for (let lon = lon0; lon <= lon1; lon += lonStep) {
    const pts = [];
    for (let lat = lat0; lat <= lat1; lat += 2) pts.push(proj(lat, lon));
    for (let i = 1; i < pts.length; i++) {
      if (inside(pts[i - 1]) || inside(pts[i])) out.push({ x1: pts[i - 1].x, y1: pts[i - 1].y, x2: pts[i].x, y2: pts[i].y });
    }
  }
  return out;
}

// The degrees the network spans, for the graticule to cover.
function recapBounds(points) {
  let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
  (points || []).forEach(p => {
    if (p.lat < minLat) minLat = p.lat; if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon; if (p.lon > maxLon) maxLon = p.lon;
  });
  return { minLat, maxLat, minLon, maxLon };
}

// Land, projected into frame coordinates as closed rings.
//
// Outlines made a wireframe; filled ground makes a map. A polygon is kept when
// any part of it could touch the frame, which at continental zoom is a handful
// of them, and dropped whole otherwise — cheaper than clipping, and the fill
// rule does the rest.
function recapLandPaths(proj, w, h) {
  if (typeof landPolygons !== 'function') return [];
  const pad = 140;
  const out = [];
  landPolygons().forEach(poly => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const pts = new Array(poly.length);
    for (let i = 0; i < poly.length; i++) {
      const q = proj(poly[i][1], poly[i][0]);
      pts[i] = q;
      if (q.x < minX) minX = q.x; if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y; if (q.y > maxY) maxY = q.y;
    }
    if (maxX < -pad || minX > w + pad || maxY < -pad || minY > h + pad) return;
    out.push(pts);
  });
  return out;
}

// Where a code can sit next to its dot.
//
// One position — to the right — meant a label was dropped whenever that spot
// was busy, which on a hub network silently hid half the names (Martin,
// 2026-12-22: "pourquoi certrain aeroport on voit pas le nom"). Eight are
// tried in order of preference, so a code only goes missing when its dot is
// genuinely boxed in.
//
// `taken` accumulates the boxes already used. Returns {x, y, anchor} or null.
function recapPlaceLabel(q, r, textW, textH, taken, frameW, frameH) {
  const gap = r + 6;
  const half = textH / 2;
  const cands = [
    { dx:  gap,        dy: half - 1,          anchor: 'start'  },
    { dx: -gap,        dy: half - 1,          anchor: 'end'    },
    { dx:  0,          dy: -gap - 1,          anchor: 'middle' },
    { dx:  0,          dy:  gap + textH - 2,  anchor: 'middle' },
    { dx:  gap * 0.75, dy: -gap * 0.75,       anchor: 'start'  },
    { dx: -gap * 0.75, dy: -gap * 0.75,       anchor: 'end'    },
    { dx:  gap * 0.75, dy:  gap * 0.9 + half, anchor: 'start'  },
    { dx: -gap * 0.75, dy:  gap * 0.9 + half, anchor: 'end'    },
  ];
  for (const c of cands) {
    const x = q.x + c.dx, y = q.y + c.dy;
    const x1 = c.anchor === 'start' ? x : c.anchor === 'end' ? x - textW : x - textW / 2;
    const box = { x1: x1 - 3, y1: y - textH, x2: x1 + textW + 3, y2: y + 4 };
    if (box.x1 < 2 || box.x2 > frameW - 2 || box.y1 < 2 || box.y2 > frameH - 2) continue;
    let clash = false;
    for (const b of taken) {
      if (box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1) { clash = true; break; }
    }
    if (clash) continue;
    taken.push(box);
    return { x: x, y: y, anchor: c.anchor };
  }
  return null;
}

function recapMapSVG(net, opts) {
  const o = opts || {};
  const w = o.width || 920, pad = o.pad || 46;
  // A floor on the aspect: the projection stays isotropic, so this adds
  // margin rather than stretching anything, and the map stops being a slit.
  // A floor on the aspect: the projection stays isotropic, so this adds
  // margin rather than stretching anything, and leaves room for the coast
  // above and below a network that happens to sit in one latitude band.
  const h = o.height || Math.round(Math.max(300, Math.min(560, (w - pad * 2) * Math.max(0.52, recapAspect(net && net.points)) + pad * 2)));
  const label = o.labelCount == null ? 30 : o.labelCount;   // collision skipping thins them
  if (!net || !net.points.length) return '';
  const proj = _recapProject(net.points, w, h, pad);
  const maxLeg = net.legs.reduce((m, l) => Math.max(m, l.n), 1);
  const maxVis = net.points.reduce((m, p) => Math.max(m, p.visits), 1);

  const grat = recapLandPaths(proj, w, h)
    .map(ring => `<path d="${ring.map((q, i) => (i ? 'L' : 'M') + q.x.toFixed(1) + ' ' + q.y.toFixed(1)).join(' ')}Z" fill="url(#recapGround)" stroke="var(--recap-coast)" stroke-width="0.7" stroke-linejoin="round"/>`)
    .join('');

  const arcs = net.legs.map(l => {
    const A = net.points.find(p => p.icao === l.a), B = net.points.find(p => p.icao === l.b);
    if (!A || !B) return '';
    const path = _recapGreatCircle(A.lat, A.lon, B.lat, B.lon, 40)
      .map(c => proj(c[0], c[1]))
      .map((q, i) => (i ? 'L' : 'M') + q.x.toFixed(1) + ' ' + q.y.toFixed(1))
      .join(' ');
    const t = l.n / maxLeg;
    const sw = (0.9 + t * 2.6).toFixed(2);
    const op = (0.3 + t * 0.55).toFixed(2);
    // Bloom under the line: a single flat stroke reads as wiring, two read
    // as light carried over distance.
    return `<path d="${path}" fill="none" stroke="var(--accent)" stroke-width="${(+sw * 4).toFixed(2)}" stroke-opacity="${(+op * 0.16).toFixed(3)}" stroke-linecap="round" stroke-linejoin="round"/>`
         + `<path d="${path}" fill="none" stroke="var(--accent)" stroke-width="${sw}" stroke-opacity="${op}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }).join('');

  // Busiest first, so the airports that matter most keep the best positions.
  const taken = [];
  const dots = net.points.map((p, i) => {
    const q = proj(p.lat, p.lon);
    const r = (2.4 + (p.visits / maxVis) * 4.2).toFixed(1);
    let lab = '';
    if (i < label) {
      const place = recapPlaceLabel(q, +r, p.icao.length * 6.6, 11, taken, w, h);
      if (place) {
        lab = `<text x="${place.x.toFixed(1)}" y="${place.y.toFixed(1)}" text-anchor="${place.anchor}" font-family="var(--font-mono)" font-size="11" font-weight="600" fill="var(--text)" paint-order="stroke" stroke="var(--bg-surface)" stroke-width="3">${esc(p.icao)}</text>`;
      }
    }
    const X = q.x.toFixed(1), Y = q.y.toFixed(1);
    return `<circle cx="${X}" cy="${Y}" r="${(+r + 5).toFixed(1)}" fill="var(--accent)" fill-opacity="0.10"/>`
         + `<circle cx="${X}" cy="${Y}" r="${(+r + 2.4).toFixed(1)}" fill="var(--accent)" fill-opacity="0.20"/>`
         + `<circle cx="${X}" cy="${Y}" r="${r}" fill="var(--accent)"/>`
         + `<circle cx="${X}" cy="${Y}" r="${Math.max(1, +r * 0.4).toFixed(1)}" fill="var(--recap-core)"/>`
         + lab;
  }).join('');

  const defs = `<defs><linearGradient id="recapGround" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--recap-land-lit)"/><stop offset="1" stop-color="var(--recap-land)"/></linearGradient></defs>`;
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" preserveAspectRatio="xMidYMid meet" style="display:block;width:100%;height:auto">${defs}${grat}${arcs}${dots}</svg>`;
}

// ─── The facts worth putting on a card ─────────────────────────────────────
// Each one is read from the logbook or left out. `allFlights` is the whole
// book, needed to tell a FIRST visit from a repeat — an airport is new only if
// it appears nowhere before this year.
function recapHighlights(yearFlights) {
  const ys = (yearFlights || []).filter(f => f && !f.isSim);
  const out = {};
  const hoursOf = (f) => (typeof flightTimeOf === 'function') ? flightTimeOf(f) : (+f.total || +f.block || 0);

  out.hours = ys.reduce((s, f) => s + hoursOf(f), 0);
  out.legs = ys.length;

  // Hours and legs only.
  //
  // Night time, landings, aircraft flown, busiest month and first-time
  // airports all used to appear on the card. Martin, 2026-12-23: "enleve les
  // landing et aircraft flown et night hours il sont pas accurate anyway" —
  // and he is right about the cause, not only the look. The roster feed
  // carries no night time and no landing counts, and a tail is missing
  // wherever the feed published the leg before one was assigned. Those
  // fields are honestly empty, so a headline made from them would be a
  // headline made from nothing. Empty beats guessed, on the card as in the
  // logbook.
  return out;
}

// ─── Screen rendering ──────────────────────────────────────────────────────
function renderRecapMap(yearFlights) {
  const host = document.getElementById('recapMap');
  if (!host) return;
  const fr = (typeof getLang === 'function') && getLang() === 'fr';
  const net = recapNetwork(yearFlights);
  const note = document.getElementById('recapMapNote');

  if (!net.points.length) {
    host.innerHTML = `<p style="color:var(--text-muted);font-family:var(--font-mono);font-size:12px;margin:0">${esc(t('recap.map.none'))}</p>`;
    if (note) note.textContent = '';
    return;
  }
  host.innerHTML = recapMapSVG(net, { width: 920 });   // height follows the shape flown
  if (note) {
    note.textContent = net.unplaced > 0
      ? t('recap.map.partial', { placed: net.placed, airports: net.points.length, unplaced: net.unplaced })
      : t('recap.map.full', { placed: net.placed, airports: net.points.length });
  }
}

// The code a person reads, which is not the code a logbook files under.
//
// A certifiable logbook is kept in ICAO - CYYZ, MWCR, MRLB - and the
// entries, the PDF and the regulator keep it that way. A card meant to
// leave the device is read by people, and people, Martin included, say
// GCM and LIR. His own roster feed speaks IATA too: the iCal summary
// reads "PD325 YOW-YLW", never CYOW-CYLW. So the card translates, and
// falls back to ICAO for any field the airport table does not cover.
function recapCode(icao) {
  if (typeof airportLookup !== 'function') return icao;
  const a = airportLookup(icao);
  return (a && a.iata) ? a.iata : icao;
}

// ─── The shareable card ─────────────────────────────────────────────
//  A 1080x1920 PNG, the shape a phone wants. Drawn on a canvas rather than
//  screenshotted so the type stays crisp.
//
//  Set on paper, not on a dark slab. The first version was deep navy with
//  glowing routes and nine translucent rounded tiles, and Martin named it
//  exactly: "ca fait un peu cheap chatgpt comme image". He was right. Glow,
//  glass and a grid of identical soft boxes are the house style of generated
//  pictures, and no amount of polish inside that style escapes it.
//
//  So the card is built the way a good annual report is: paper, ink, hairline
//  rules, one accent used sparingly, and type doing the work. The map is the
//  only picture on it and it is drawn quietly - thin routes, flat ground, no
//  bloom. Everything aligns to one margin and one set of rules. That reads as
//  made by someone, which is the whole point.
//
//  It carries no name, no licence number and no registration: this image is
//  made to leave the device, and nothing on it should identify the pilot.
const RECAP_CARD_W = 1080, RECAP_CARD_H = 1920;

// Paper, ink, and one accent. The accent is the app's own --accent, so the
// card and the app are plainly the same thing.
const RC = {
  margin: 88,
  paperTop: '#FFFFFF',
  paperBot: '#F1F5FA',
  ink: '#0A0E1A',
  muted: '#5E6678',
  rule: '#E1E5EC',
  ruleStrong: '#C9D2E0',
  accent: '#2E63D8',
  land: '#DEE7F3',
  landLit: '#EAF0F8',
  coast: '#B9C8DE',
};

function _rcRound(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// A hairline the full width of the text column.
function _rcRule(ctx, y, strong) {
  ctx.strokeStyle = strong ? RC.ruleStrong : RC.rule;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(RC.margin, y + 0.5);
  ctx.lineTo(RECAP_CARD_W - RC.margin, y + 0.5);
  ctx.stroke();
}

// Letter-spacing, which canvas has no property for.
function _rcTrack(s) {
  return String(s).split('').join('\u2009');
}

function _rcDrawMap(ctx, net, x, y, w, h) {
  if (!net.points.length) return;
  const proj = _recapProject(net.points, w, h, 54);
  const maxLeg = net.legs.reduce((m, l) => Math.max(m, l.n), 1);
  const maxVis = net.points.reduce((m, p) => Math.max(m, p.visits), 1);

  // The ground is drawn on its own surface: the polygons run far past the
  // frame, the map has to stop where the type begins, and its edges are
  // erased into the paper so it ends softly rather than on a cut line.
  const off = document.createElement('canvas');
  off.width = w; off.height = h;
  const g = off.getContext('2d');

  const rings = recapLandPaths(proj, w, h);
  const lg = g.createLinearGradient(0, 0, 0, h);
  lg.addColorStop(0, RC.landLit);
  lg.addColorStop(1, RC.land);
  g.fillStyle = lg;
  rings.forEach(ring => {
    g.beginPath();
    ring.forEach((q, i) => { if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
    g.closePath();
    g.fill();
  });
  g.strokeStyle = RC.coast;
  g.lineWidth = 1.2;
  g.lineJoin = 'round';
  rings.forEach(ring => {
    g.beginPath();
    ring.forEach((q, i) => { if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
    g.closePath();
    g.stroke();
  });

  const fadeTop = Math.min(56, h * 0.08), fadeBot = Math.min(88, h * 0.13);
  g.globalCompositeOperation = 'destination-out';
  let gr = g.createLinearGradient(0, 0, 0, fadeTop);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, fadeTop);
  gr = g.createLinearGradient(0, h - fadeBot, 0, h);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = gr; g.fillRect(0, h - fadeBot, w, fadeBot);
  g.globalCompositeOperation = 'source-over';

  ctx.save();
  ctx.drawImage(off, x, y);
  // Routes and airports are clipped to the frame but never faded: the ground
  // may dissolve into the paper, the data may not.
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x, y);

  // Thin, even lines. Weight carries how often he flies a pair; nothing
  // glows. A route map is a drawing, not a light show.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  net.legs.forEach(l => {
    const A = net.points.find(p => p.icao === l.a), B = net.points.find(p => p.icao === l.b);
    if (!A || !B) return;
    const tt = l.n / maxLeg;
    ctx.strokeStyle = 'rgba(37,86,196,' + (0.30 + tt * 0.58).toFixed(2) + ')';
    ctx.lineWidth = 1.2 + tt * 2.9;
    ctx.beginPath();
    _recapGreatCircle(A.lat, A.lon, B.lat, B.lon, 48).forEach((c, i) => {
      const q = proj(c[0], c[1]);
      if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
    });
    ctx.stroke();
  });

  // Two passes, and every dot reserved before any label is placed.
  //
  // Drawing each airport whole, one after another, let a later dot land on
  // top of an earlier label - MWCR came out with a dot through the middle
  // of its own name. Dots first, then labels, and the placer treats the
  // dots as occupied ground so a code never sits on one.
  const marks = net.points.map(p => {
    const q = proj(p.lat, p.lon);
    return { p: p, q: q, r: 4.5 + (p.visits / maxVis) * 6.5 };
  });

  marks.forEach(m => {
    // A paper ring separates the dot from whatever is under it.
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(m.q.x, m.q.y, m.r + 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = RC.accent;
    ctx.beginPath(); ctx.arc(m.q.x, m.q.y, m.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(m.q.x, m.q.y, Math.max(1.4, m.r * 0.36), 0, Math.PI * 2); ctx.fill();
  });

  const taken = marks.map(m => ({
    x1: m.q.x - m.r - 3, y1: m.q.y - m.r - 3,
    x2: m.q.x + m.r + 3, y2: m.q.y + m.r + 3,
  }));
  ctx.font = '600 22px "JetBrains Mono", ui-monospace, monospace';
  ctx.lineJoin = 'round';
  marks.forEach((m, i) => {
    if (i >= 26) return;
    const code = recapCode(m.p.icao);
    const place = recapPlaceLabel(m.q, m.r + 3, ctx.measureText(code).width, 22, taken, w, h);
    if (!place) return;
    ctx.textAlign = place.anchor === 'middle' ? 'center' : place.anchor === 'end' ? 'right' : 'left';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.strokeText(code, place.x, place.y);
    ctx.fillStyle = RC.ink;
    ctx.fillText(code, place.x, place.y);
    ctx.textAlign = 'left';
  });
  ctx.restore();
}

// The card's vertical plan, worked out from the offsets the drawing uses.
//
// Kept separate and pure because the budget and the layout drifted apart
// twice: each time the map took height the type needed, and a line the card
// had already worked out vanished from a page with obvious room for it.
// recap-map.mjs holds the two together.
function recapCardPlan(gridRows, ch, gap, mapTop) {
  const below =
      96                              // map to the headline baseline
    + 152                             // headline to the section heading
    + 40 + gridRows * (ch + gap)      // heading to the foot of the grid
    + 96                              // clearance above the footer rule
    + 54;                             // footer baseline to the bottom edge
  const mapH = Math.max(320, Math.min(920, RECAP_CARD_H - mapTop - below));
  const headline = mapTop + mapH + 96;
  const heading = headline + 152;
  const gridBottom = heading + 40 + gridRows * (ch + gap);
  return { mapH: mapH, headline: headline, heading: heading,
           gridBottom: gridBottom, clear: RECAP_CARD_H - 54 - gridBottom };
}

// Builds the card and hands back a canvas. Pure drawing: no download, no DOM
// insertion, so it can be exercised without a browser dialog.
function buildRecapCard(year, yearFlights) {
  const fr = (typeof getLang === 'function') && getLang() === 'fr';
  const cv = document.createElement('canvas');
  cv.width = RECAP_CARD_W; cv.height = RECAP_CARD_H;
  const ctx = cv.getContext('2d');
  const net = recapNetwork(yearFlights);
  const hi = recapHighlights(yearFlights);
  const nf = (n, d) => (+n || 0).toLocaleString(fr ? 'fr-CA' : 'en-CA', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  const M = RC.margin, RIGHT = RECAP_CARD_W - RC.margin;

  // Paper: a near-white sheet with the faintest settling toward the foot. No
  // vignette, no coloured light. Paper does not glow.
  const paper = ctx.createLinearGradient(0, 0, 0, RECAP_CARD_H);
  paper.addColorStop(0, RC.paperTop);
  paper.addColorStop(1, RC.paperBot);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, RECAP_CARD_W, RECAP_CARD_H);

  ctx.textAlign = 'left';

  // A short accent rule, then the label, then the year. One accent mark on
  // the whole sheet, at the top, where the eye starts.
  ctx.fillStyle = RC.accent;
  ctx.fillRect(M, 112, 96, 5);

  ctx.font = '600 25px "Hanken Grotesk", system-ui, sans-serif';
  ctx.fillStyle = RC.muted;
  ctx.fillText(_rcTrack(fr ? 'BILAN DE L\u2019ANNÉE' : 'YEAR IN REVIEW'), M, 168);

  ctx.font = '800 152px "Hanken Grotesk", system-ui, sans-serif';
  ctx.fillStyle = RC.ink;
  ctx.fillText(String(year), M - 6, 300);

  _rcRule(ctx, 344, true);

  const mapTop = 376;
  const cols = 3, gap = 20;
  const cw = Math.floor((RECAP_CARD_W - M * 2 - gap * (cols - 1)) / cols);
  const ch = 126;
  const gridRows = Math.max(1, Math.ceil(Math.min(9, net.points.length) / cols));
  const plan = recapCardPlan(gridRows, ch, gap, mapTop);
  _rcDrawMap(ctx, net, 0, mapTop, RECAP_CARD_W, plan.mapH);

  // Headline figures, on a rule, in three even columns.
  const statTop = plan.headline - 86;
  _rcRule(ctx, statTop);
  const stats = [
    [nf(hi.hours, 1), fr ? 'heures' : 'hours'],
    [nf(hi.legs), fr ? 'vols' : 'flights'],
    [nf(net.points.length), fr ? 'aéroports' : 'airports'],
  ];
  const colW = Math.floor((RECAP_CARD_W - M * 2) / 3);
  stats.forEach(([v, l], i) => {
    const sx = M + i * colW;
    ctx.font = '800 82px "Hanken Grotesk", system-ui, sans-serif';
    ctx.fillStyle = RC.ink;
    ctx.fillText(v, sx, plan.headline);
    ctx.font = '600 23px "Hanken Grotesk", system-ui, sans-serif';
    ctx.fillStyle = RC.muted;
    ctx.fillText(_rcTrack(l.toUpperCase()), sx, plan.headline + 40);
  });

  // The airports, set as a table: a column head, then ruled rows of three.
  ctx.font = '600 23px "Hanken Grotesk", system-ui, sans-serif';
  ctx.fillStyle = RC.accent;
  ctx.fillText(_rcTrack(fr ? 'AÉROPORTS LES PLUS FRÉQUENTÉS' : 'MOST-LOGGED AIRPORTS'), M, plan.heading);
  ctx.textAlign = 'right';
  ctx.fillStyle = RC.muted;
  ctx.fillText(_rcTrack(fr ? 'ATTERRISSAGES' : 'LANDINGS'), RIGHT, plan.heading);
  ctx.textAlign = 'left';

  net.points.slice(0, 9).forEach((p, i) => {
    const cx = M + (i % cols) * (cw + gap);
    const cy = plan.heading + 40 + Math.floor(i / cols) * (ch + gap);

    ctx.strokeStyle = RC.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 0.5); ctx.lineTo(cx + cw, cy + 0.5);
    ctx.stroke();

    ctx.font = '500 18px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = RC.accent;
    ctx.fillText(String(i + 1).padStart(2, '0'), cx, cy + 34);

    // The count sits at the right of its own column, like a figure in a table.
    ctx.font = '600 30px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = RC.ink;
    ctx.textAlign = 'right';
    const cntW = ctx.measureText(String(p.visits)).width;
    ctx.fillText(String(p.visits), cx + cw, cy + 76);
    ctx.textAlign = 'left';

    ctx.font = '700 34px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = RC.ink;
    ctx.fillText(recapCode(p.icao), cx, cy + 76);

    // The place, not just the code: what he remembers of a year is Liberia,
    // not MRLB. Trimmed to its column rather than spilling out of it.
    if (p.name) {
      ctx.font = '500 20px "Hanken Grotesk", system-ui, sans-serif';
      ctx.fillStyle = RC.muted;
      let nm = p.name;
      const room = cw - cntW - 16;
      while (nm.length > 4 && ctx.measureText(nm).width > room) nm = nm.slice(0, -1);
      ctx.fillText(nm === p.name ? nm : nm.trim() + String.fromCharCode(8230), cx, cy + 108);
    }
  });

  _rcRule(ctx, RECAP_CARD_H - 112);
  ctx.font = '700 26px "Hanken Grotesk", system-ui, sans-serif';
  ctx.fillStyle = RC.ink;
  ctx.fillText('Cumulo', M, RECAP_CARD_H - 56);
  ctx.font = '500 22px "Hanken Grotesk", system-ui, sans-serif';
  ctx.fillStyle = RC.muted;
  ctx.textAlign = 'right';
  ctx.fillText(fr ? 'Carnet de vol' : 'Pilot logbook', RIGHT, RECAP_CARD_H - 56);
  ctx.textAlign = 'left';

  return cv;
}

async function exportRecapCard() {
  const sel = document.getElementById('recapYear');
  if (!sel) return;
  const year = sel.value;
  const yFlights = flights.filter(f => f.date && f.date.startsWith(year));
  if (!yFlights.length) { showToast(t('recap.noFlights'), 'error'); return; }
  try {
    // Wait for the web fonts, or the card renders in a fallback face.
    if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} }
    const cv = buildRecapCard(year, yFlights);
    cv.toBlob(function (blob) {
      if (!blob) { showToast(t('recap.card.failed'), 'error'); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'cumulo-' + year + '.png';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(t('recap.card.saved'), 'success');
    }, 'image/png');
  } catch (e) {
    console.error('[Recap] card failed', e);
    showToast(t('recap.card.failed'), 'error');
  }
}
