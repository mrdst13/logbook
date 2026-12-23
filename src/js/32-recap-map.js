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
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="auto" role="img" preserveAspectRatio="xMidYMid meet" style="display:block">${defs}${grat}${arcs}${dots}</svg>`;
}

// ─── The facts worth putting on a card ─────────────────────────────────────
// Each one is read from the logbook or left out. `allFlights` is the whole
// book, needed to tell a FIRST visit from a repeat — an airport is new only if
// it appears nowhere before this year.
function recapHighlights(yearFlights, allFlights, year) {
  const ys = (yearFlights || []).filter(f => f && !f.isSim);
  const out = {};
  const hoursOf = (f) => (typeof flightTimeOf === 'function') ? flightTimeOf(f) : (+f.total || +f.block || 0);

  out.hours = ys.reduce((s, f) => s + hoursOf(f), 0);
  out.legs = ys.length;
  out.night = ys.reduce((s, f) => s + ((typeof nightHoursOf === 'function') ? nightHoursOf(f) : 0), 0);
  out.landings = ys.reduce((s, f) => s + (+f.ldgDay || 0) + (+f.ldgNight || 0), 0);
  out.tails = [...new Set(ys.map(f => String(f.reg || '').trim().toUpperCase()).filter(Boolean))].length;

  // Busiest month, by hours.
  const byMonth = {};
  ys.forEach(f => {
    const m = String(f.date || '').slice(0, 7);
    if (m) byMonth[m] = (byMonth[m] || 0) + hoursOf(f);
  });
  const top = Object.keys(byMonth).sort((a, b) => byMonth[b] - byMonth[a])[0];
  out.busiestMonth = top ? { month: top, hours: byMonth[top] } : null;

  // Longest single leg, by flight time.
  let longest = null;
  ys.forEach(f => { const h = hoursOf(f); if (h > 0 && (!longest || h > longest.hours)) longest = { hours: h, route: f.route || '', date: f.date || '' }; });
  out.longest = longest;

  // Airports seen for the first time THIS year: in the year's arrivals, and in
  // no earlier flight at all.
  const codesOf = (f) => String(f.route || '').split(/[\s\-\/]+/).map(s => s.trim().toUpperCase()).filter(s => s.length === 3 || s.length === 4);
  const before = new Set();
  (allFlights || []).forEach(f => {
    if (!f || f.isSim) return;
    if (String(f.date || '') < String(year) + '-01-01') codesOf(f).forEach(c => before.add(c));
  });
  const seenThisYear = new Set();
  ys.forEach(f => codesOf(f).forEach(c => seenThisYear.add(c)));
  out.newAirports = [...seenThisYear].filter(c => !before.has(c)).sort();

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

// ─── The shareable card ────────────────────────────────────────────────────
//  A 1080x1920 PNG, the shape a phone wants. Drawn on a canvas rather than
//  screenshotted so the type stays crisp, and drawn dark because that is what
//  a route map wants to be.
//
//  It carries no name, no licence number and no registration: this image is
//  made to leave the device, and nothing on it should identify the pilot.
const RECAP_CARD_W = 1080, RECAP_CARD_H = 1920;

function _rcRound(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function _rcDrawMap(ctx, net, x, y, w, h) {
  if (!net.points.length) return;
  const proj = _recapProject(net.points, w, h, 72);
  const maxLeg = net.legs.reduce((m, l) => Math.max(m, l.n), 1);
  const maxVis = net.points.reduce((m, p) => Math.max(m, p.visits), 1);

  // Drawn on its own surface and then placed, for two reasons: the land is
  // whole polygons that run far past the frame, and the map has to stop where
  // the numbers begin — it was painting a continent behind the heading and
  // under the airport grid. Its own surface also lets the edges be erased into
  // a fade, so the map ends softly instead of at a ruled line.
  const off = document.createElement('canvas');
  off.width = w; off.height = h;
  const g = off.getContext('2d');

  // Lit from above and casting a shadow, so the ground sits under the routes
  // instead of beside them. Flat fill plus hairline read as a diagram.
  const rings = recapLandPaths(proj, w, h);
  const lg = g.createLinearGradient(0, 0, 0, h);
  lg.addColorStop(0, '#24406e');
  lg.addColorStop(0.55, '#1c3156');
  lg.addColorStop(1, '#152541');
  const trace = () => rings.forEach(ring => {
    g.beginPath();
    ring.forEach((q, i) => { if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
    g.closePath();
    g.fill();
  });
  g.save();
  g.fillStyle = lg;
  g.shadowColor = 'rgba(2,7,18,0.55)';
  g.shadowBlur = 26;
  g.shadowOffsetY = 7;
  trace();
  g.restore();

  // A lit edge where the land meets the water.
  g.strokeStyle = 'rgba(150,196,250,0.42)';
  g.lineWidth = 1.2;
  g.lineJoin = 'round';
  rings.forEach(ring => {
    g.beginPath();
    ring.forEach((q, i) => { if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
    g.closePath();
    g.stroke();
  });

  // Erase into transparency at the edges so the ground dissolves into the card
  // instead of ending on a ruled line.
  const fadeTop = Math.min(90, h * 0.14), fadeBot = Math.min(150, h * 0.22);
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
  // Routes and dots are clipped to the frame but never faded.
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x, y);

  // Light centred on the airport he flies most, so the card is lit by his own
  // year rather than by an arbitrary corner.
  const hub = net.points.reduce((m, p) => (p.visits > m.visits ? p : m), net.points[0]);
  const hq = proj(hub.lat, hub.lon);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const halo = ctx.createRadialGradient(hq.x, hq.y, 0, hq.x, hq.y, Math.max(w, h) * 0.55);
  halo.addColorStop(0, 'rgba(58,132,226,0.26)');
  halo.addColorStop(0.45, 'rgba(42,98,180,0.10)');
  halo.addColorStop(1, 'rgba(32,76,150,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // Two passes per route: a wide, faint bloom, then the line itself. One flat
  // stroke per leg gave a wiring diagram; the bloom is what makes a route map
  // read as light over distance.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  net.legs.forEach(l => {
    const A = net.points.find(p => p.icao === l.a), B = net.points.find(p => p.icao === l.b);
    if (!A || !B) return;
    const tt = l.n / maxLeg;
    const path = _recapGreatCircle(A.lat, A.lon, B.lat, B.lon, 48).map(c => proj(c[0], c[1]));
    const lay = (style, width) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      path.forEach((q, i) => { if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
      ctx.stroke();
    };
    lay('rgba(78,164,255,' + (0.05 + tt * 0.09).toFixed(3) + ')', (1.6 + tt * 4.2) * 4.5);
    lay('rgba(120,190,255,' + (0.14 + tt * 0.18).toFixed(3) + ')', (1.6 + tt * 4.2) * 2);
    lay('rgba(186,225,255,' + (0.52 + tt * 0.44).toFixed(2) + ')', 1.3 + tt * 3.1);
  });

  // Busiest first, trying each position around the dot before giving up.
  const taken = [];
  ctx.font = '600 23px "JetBrains Mono", ui-monospace, monospace';
  net.points.forEach((p, i) => {
    const q = proj(p.lat, p.lon);
    const r = 4 + (p.visits / maxVis) * 7;
    const gl = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, r + 18);
    gl.addColorStop(0, 'rgba(130,200,255,0.46)');
    gl.addColorStop(0.5, 'rgba(110,180,255,0.14)');
    gl.addColorStop(1, 'rgba(100,170,255,0)');
    ctx.fillStyle = gl;
    ctx.beginPath(); ctx.arc(q.x, q.y, r + 18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8fc9ff';
    ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(1.6, r * 0.42), 0, Math.PI * 2); ctx.fill();
    if (i >= 24) return;
    const place = recapPlaceLabel(q, r, ctx.measureText(p.icao).width, 23, taken, w, h);
    if (!place) return;
    ctx.textAlign = place.anchor === 'middle' ? 'center' : place.anchor === 'end' ? 'right' : 'left';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(7,13,28,0.82)';
    ctx.strokeText(p.icao, place.x, place.y);
    ctx.fillStyle = 'rgba(236,244,255,0.97)';
    ctx.fillText(p.icao, place.x, place.y);
    ctx.textAlign = 'left';
  });
  ctx.restore();
}

// The card’s vertical plan, worked out from the offsets the drawing uses.
//
// Kept separate and pure because the budget and the layout drifted apart
// twice: each time the map took height the facts needed, and a line like
// "Landings 172" silently vanished from a card with obvious room for it.
// recap-map.mjs asserts that everything budgeted for actually fits.
function recapCardPlan(gridRows, factCount, ch, gap, mapTop) {
  const row = 62;
  const below =
      86                              // map to the headline baseline
    + 143                             // headline to the section heading
    + 38 + gridRows * (ch + gap)      // heading to the foot of the grid
    + factCount * row                 // the facts
    + 70                              // clearance above the wordmark
    + 54;                             // wordmark to the bottom edge
  const mapH = Math.max(300, Math.min(820, RECAP_CARD_H - mapTop - below));
  const headline = mapTop + mapH + 86;
  const heading = headline + 143;
  const firstFact = heading + 38 + gridRows * (ch + gap) + row;
  const lastAllowed = RECAP_CARD_H - 124;
  const fits = Math.max(0, Math.floor((lastAllowed - firstFact) / row) + 1);
  return { row: row, mapH: mapH, headline: headline, heading: heading,
           firstFact: firstFact, fits: fits };
}
// Builds the card and hands back a canvas. Pure drawing: no download, no DOM
// insertion, so it can be exercised without a browser dialog.
function buildRecapCard(year, yearFlights, allFlights) {
  const fr = (typeof getLang === 'function') && getLang() === 'fr';
  const cv = document.createElement('canvas');
  cv.width = RECAP_CARD_W; cv.height = RECAP_CARD_H;
  const ctx = cv.getContext('2d');
  const net = recapNetwork(yearFlights);
  const hi = recapHighlights(yearFlights, allFlights, year);
  const nf = (n, d) => (+n || 0).toLocaleString(fr ? 'fr-CA' : 'en-CA', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });

  // Three layers instead of one flat gradient: a deep base, a cool light from
  // the upper left, and a vignette that closes the corners. A single vertical
  // ramp reads as a slide background.
  const g = ctx.createLinearGradient(0, 0, 0, RECAP_CARD_H);
  g.addColorStop(0, '#081220');
  g.addColorStop(0.42, '#0c1a2f');
  g.addColorStop(0.78, '#0b182c');
  g.addColorStop(1, '#070f1c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, RECAP_CARD_W, RECAP_CARD_H);

  const sky = ctx.createRadialGradient(240, 140, 0, 240, 140, 1180);
  sky.addColorStop(0, 'rgba(60,128,220,0.20)');
  sky.addColorStop(0.5, 'rgba(44,96,178,0.07)');
  sky.addColorStop(1, 'rgba(30,70,140,0)');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, RECAP_CARD_W, RECAP_CARD_H);

  const vig = ctx.createRadialGradient(
    RECAP_CARD_W / 2, RECAP_CARD_H * 0.46, RECAP_CARD_H * 0.28,
    RECAP_CARD_W / 2, RECAP_CARD_H * 0.46, RECAP_CARD_H * 0.78);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, RECAP_CARD_W, RECAP_CARD_H);

  ctx.textAlign = 'left';
  ctx.font = '600 26px "Hanken Grotesk", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(159,212,255,0.75)';
  ctx.fillText((fr ? 'VOTRE ANNÉE EN VOL' : 'YOUR YEAR IN THE AIR').split('').join('\u2009'), 72, 128);

  ctx.font = '800 150px "Hanken Grotesk", system-ui, sans-serif';
  const yg = ctx.createLinearGradient(0, 150, 0, 276);
  yg.addColorStop(0, '#ffffff');
  yg.addColorStop(1, '#a9ccf4');
  ctx.save();
  ctx.shadowColor = 'rgba(60,140,240,0.45)';
  ctx.shadowBlur = 44;
  ctx.fillStyle = yg;
  ctx.fillText(String(year), 68, 268);
  ctx.restore();

  // The map band takes the height the network actually needs. A fixed 700 px
  // left a transcontinental year as a thin strip adrift in dead space.
  // Everything below the map is measured first, and the map takes what is
  // left. Giving the map a floor and anchoring the facts to the bottom edge
  // put the two through each other as soon as a tall network pushed the grid
  // down the page.
  const mapTop = 288;
  const cols = 3, cw = 300, ch = 132, gap = 18;
  const gridRows = Math.max(1, Math.ceil(Math.min(9, net.points.length) / cols));
  // Busiest month and new airports are gone at his request (2026-12-23:
  // "eneleve busy month et new airport").
  const factCount = (hi.night > 0 ? 1 : 0) + (hi.landings > 0 ? 1 : 0) + (hi.tails > 0 ? 1 : 0);
  const plan = recapCardPlan(gridRows, factCount, ch, gap, mapTop);
  const ROW = plan.row;
  const mapH = plan.mapH;
  _rcDrawMap(ctx, net, 0, mapTop, RECAP_CARD_W, mapH);
  let yy = mapTop + mapH + 86;

  // Headline figures
  const stats = [
    [nf(hi.hours, 1), fr ? 'heures' : 'hours'],
    [nf(hi.legs), fr ? 'vols' : 'flights'],
    [nf(net.points.length), fr ? 'aéroports' : 'airports'],
  ];
  let sx = 72;
  stats.forEach(([v, l]) => {
    ctx.font = '800 84px "Hanken Grotesk", system-ui, sans-serif';
    const sg = ctx.createLinearGradient(0, yy - 66, 0, yy + 6);
    sg.addColorStop(0, '#ffffff');
    sg.addColorStop(1, '#b3d2f6');
    ctx.fillStyle = sg;
    ctx.fillText(v, sx, yy);
    ctx.font = '500 27px "Hanken Grotesk", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(200,220,245,0.72)';
    ctx.fillText(l, sx, yy + 41);
    sx += 320;
  });

  // Most-logged airports, the grid the reference got right
  ctx.font = '600 25px "Hanken Grotesk", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(159,212,255,0.75)';
  yy += 143;
  ctx.fillText((fr ? 'AÉROPORTS LES PLUS FRÉQUENTÉS' : 'MOST-LOGGED AIRPORTS').split('').join('\u2009'), 72, yy);

  net.points.slice(0, 9).forEach((p, i) => {
    const cx = 72 + (i % cols) * (cw + gap);
    const cy = yy + 38 + Math.floor(i / cols) * (ch + gap);
    const cg = ctx.createLinearGradient(0, cy, 0, cy + ch);
    cg.addColorStop(0, 'rgba(255,255,255,0.105)');
    cg.addColorStop(1, 'rgba(255,255,255,0.028)');
    ctx.save();
    ctx.shadowColor = 'rgba(2,8,20,0.5)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 7;
    ctx.fillStyle = cg;
    _rcRound(ctx, cx, cy, cw, ch, 20); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(159,212,255,0.17)'; ctx.lineWidth = 1.5;
    _rcRound(ctx, cx, cy, cw, ch, 20); ctx.stroke();
    // A lit top edge: the one line that makes a panel look raised.
    ctx.strokeStyle = 'rgba(255,255,255,0.20)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + 20, cy + 0.75); ctx.lineTo(cx + cw - 20, cy + 0.75);
    ctx.stroke();

    ctx.font = '600 22px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(159,212,255,0.6)';
    ctx.fillText(String(i + 1), cx + 22, cy + 42);
    ctx.font = '700 38px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(p.icao, cx + 22, cy + 80);
    // The place, not just the code: what he actually remembers about a year is
    // Liberia, not MRLB. Trimmed to the cell rather than spilling out of it.
    if (p.name) {
      ctx.font = '500 20px "Hanken Grotesk", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(214,230,250,0.8)';
      let nm = p.name;
      while (nm.length > 4 && ctx.measureText(nm).width > cw - 44) nm = nm.slice(0, -1);
      ctx.fillText(nm === p.name ? nm : nm.trim() + String.fromCharCode(8230), cx + 22, cy + 104);
    }
    ctx.font = '500 19px "Hanken Grotesk", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(200,220,245,0.6)';
    ctx.fillText(p.visits + (fr ? (p.visits === 1 ? ' atterrissage' : ' atterrissages') : (p.visits === 1 ? ' landing' : ' landings')), cx + 22, cy + 124);
  });

  // Two facts that the reference never shows, and only when real
  const facts = [];
  if (hi.night > 0) facts.push([fr ? 'Heures de nuit' : 'Night hours', nf(hi.night, 1) + ' h']);
  if (hi.landings > 0) facts.push([fr ? 'Atterrissages' : 'Landings', nf(hi.landings)]);
  if (hi.tails > 0) facts.push([fr ? 'Appareils différents' : 'Aircraft flown', nf(hi.tails)]);

  // A ledger, not a leftover: each fact on its own ruled line, label tracked
  // like the section heads, value weighted at the right margin. Clamped so the
  // last rule never lands on the wordmark.
  const rowH = ROW;
  let fy = yy + 38 + gridRows * (ch + gap) + rowH;
  const room = Math.floor((RECAP_CARD_H - 124 - fy) / rowH) + 1;
  const shown = facts.slice(0, Math.max(0, Math.min(facts.length, room)));
  shown.forEach(([k, v]) => {
    ctx.strokeStyle = 'rgba(159,212,255,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(72, fy - 34); ctx.lineTo(RECAP_CARD_W - 72, fy - 34);
    ctx.stroke();

    ctx.font = '600 21px "Hanken Grotesk", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(159,212,255,0.72)';
    ctx.fillText(k.toUpperCase().split('').join('\u2009'), 72, fy);

    ctx.font = '700 31px "Hanken Grotesk", system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'right';
    ctx.fillText(v, RECAP_CARD_W - 72, fy + 1);
    ctx.textAlign = 'left';
    fy += rowH;
  });

  ctx.font = '600 24px "Hanken Grotesk", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(159,212,255,0.5)';
  ctx.fillText('Cumulo', 72, RECAP_CARD_H - 54);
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
    const cv = buildRecapCard(year, yFlights, flights);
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
