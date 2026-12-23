// ═══════════════════════════════════════════
// FEATURE 9 — YEAR RECAP
// ═══════════════════════════════════════════
let recapChartInst = null;

function initRecapYears() {
  const sel = document.getElementById('recapYear');
  if (!sel) return;
  const years = [...new Set(flights.map(f => f.date&&f.date.substring(0,4)).filter(Boolean))].sort().reverse();
  const thisYear = new Date().getFullYear().toString();
  if (!years.includes(thisYear)) years.unshift(thisYear);
  sel.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join('');
}

// A recap "visit" = a LANDING: count the ARRIVAL airport of each leg (the route
// destination), never both endpoints — so a round trip (YOW-LIR then LIR-YOW)
// counts LIR once, not twice. (Martin 2026-07-10 — was double-counting.)
function _recapAirportVisits(flightsArr) {
  const airports = {};
  (flightsArr || []).forEach(f => {
    const parts = (f.route || '').split(/[\s\-\/]+/)
      .map(a => a.trim().toUpperCase())
      .filter(a => a.length === 3 || a.length === 4);
    const arr = parts[parts.length - 1];   // final airport = where the pilot landed
    if (arr) airports[arr] = (airports[arr] || 0) + 1;
  });
  return airports;
}

function renderRecap() {
  const sel = document.getElementById('recapYear');
  if (!sel) return;
  const year = sel.value;
  const yFlights = flights.filter(f => f.date && f.date.startsWith(year));

  // Empty state — no flights logged for this year
  if (yFlights.length === 0) {
    const recapStats = document.getElementById('recapStats');
    const ff = document.getElementById('recapFunFacts');
    const canvas = document.getElementById('recapChart');
    const recapAirports = document.getElementById('recapAirports');
    const recapRoutes = document.getElementById('recapRoutes');
    if (recapStats) recapStats.innerHTML = `<p style="color:var(--text-muted);font-family:var(--font-mono);font-size:13px;grid-column:1/-1">${esc(t('recap.noFlights'))}</p>`;
    if (ff) ff.innerHTML = '';
    if (canvas && recapChartInst) { recapChartInst.destroy(); recapChartInst = null; }
    if (recapAirports) recapAirports.innerHTML = '';
    if (recapRoutes) recapRoutes.innerHTML = '';
    if (typeof renderRecapMap === 'function') renderRecapMap([]);
    return;
  }

  // The map goes first: a year of flying is a shape before it is a number.
  if (typeof renderRecapMap === 'function') renderRecapMap(yFlights);

  // Stats
  // A simulator session is not flight time. Without this the Total card
  // contradicted the Block card printed beside it and the chart below.
  const total = yFlights.reduce((s,f) => s + (f.isSim ? 0 : (+f.total||0)), 0);
  // flightTimeOf, not raw block: the Recap stat card used to print simulator
  // block time as flight hours while the chart beside it did not.
  const block = yFlights.reduce((s,f) => s + ((typeof flightTimeOf === 'function') ? flightTimeOf(f) : (+f.total || +f.block || 0)), 0);
  // Night time and landings used to sit here. Both are honest zeroes for a
  // line pilot: the roster feed carries neither, and the app refuses to
  // credit a landing it did not witness, because landings feed the
  // five-in-six-months passenger recency of CAR 401.05(2)(b) and a guessed
  // one would inflate it. So the card counted landings he happened to type,
  // not landings he made. Martin, 2026-12-23: "je comprend pas comment tu
  // calcul les landing mais ca fait pas de sens" — it did not, and the fix
  // is to stop stating it, not to start guessing.
  //
  // In their place, two figures the feed can always support.
  const legs = yFlights.filter(f => !f.isSim).length;
  const ports = (typeof recapNetwork === 'function')
    ? recapNetwork(yFlights).points.length : 0;
  document.getElementById('recapStats').innerHTML = [
    [t('recap.totalHoursLbl'), fmt(total), t('recap.hoursUnit')],
    [t('recap.blockHoursLbl'), fmt(block), t('recap.hoursUnit')],
    [t('recap.flightsLbl'),    legs,       t('recap.totalUnit')],
    [t('recap.airportsLbl'),   ports,      t('recap.totalUnit')],
  ].map(([lbl,val,unit]) => `
    <div class="stat-card">
      <div class="stat-label">${lbl}</div>
      <div class="stat-value">${val}</div>
      <div class="stat-unit">${unit}</div>
    </div>`).join('');

  // Monthly chart
  const locale = (typeof getLang === 'function' && getLang() === 'fr') ? 'fr-CA' : 'en-CA';
  const months = Array.from({length:12}, (_,i) => {
    const key = `${year}-${String(i+1).padStart(2,'0')}`;
    const d = new Date(+year, i, 1);
    return {
      label: d.toLocaleDateString(locale,{month:'short'}),
      val: parseFloat(yFlights.filter(f=>f.date&&f.date.startsWith(key)).reduce((s,f)=>s+flightTimeOf(f),0).toFixed(1))
    };
  });

  const canvas = document.getElementById('recapChart');
  if (canvas && typeof Chart !== 'undefined') {
    if (recapChartInst) { recapChartInst.destroy(); recapChartInst = null; }
    // Read chart colours from CSS variables so dark mode is handled correctly.
    const cs = getComputedStyle(document.documentElement);
    const accentRaw   = cs.getPropertyValue('--accent').trim();
    const textMuted   = cs.getPropertyValue('--text-muted').trim();
    const borderColor = cs.getPropertyValue('--border').trim();
    // Build semi-transparent fill from the accent variable.
    // CSS custom properties may already be hex (#3d7bc4) or rgb(...).
    // We create a temporary canvas pixel to convert to r,g,b for alpha layering.
    let barBg = accentRaw;
    try {
      const tmp = document.createElement('canvas'); tmp.width = 1; tmp.height = 1;
      const ctx2 = tmp.getContext('2d'); ctx2.fillStyle = accentRaw; ctx2.fillRect(0,0,1,1);
      const [r,g,b] = ctx2.getImageData(0,0,1,1).data;
      barBg = `rgba(${r},${g},${b},0.72)`;
    } catch(_) { /* fallback: use raw value at full opacity */ }
    recapChartInst = new Chart(canvas, {
      type:'bar',
      data:{
        labels: months.map(m=>m.label),
        datasets:[{
          label:t('chart.blockHours'),data:months.map(m=>m.val),
          backgroundColor:barBg,borderColor:accentRaw,borderWidth:1.5,borderRadius:4
        }]
      },
      options:{
        responsive:true,animation:{duration:600},
        plugins:{legend:{display:false},tooltip:{callbacks:{label:ctx=>ctx.parsed.y.toFixed(1)+' '+t('hero.unitHours')}}},
        scales:{y:{beginAtZero:true,grid:{color:borderColor},ticks:{font:{family:"'JetBrains Mono', ui-monospace, monospace",size:10},color:textMuted}},
                x:{grid:{display:false},ticks:{font:{family:"'JetBrains Mono', ui-monospace, monospace",size:10},color:textMuted}}}
      }
    });
  }

  // Fun facts — pilot's year in relatable units
  const ff = document.getElementById('recapFunFacts');
  if (ff) {
    if (total <= 0) {
      ff.innerHTML = '';
    } else {
      // Real great-circle distance — NO invented cruise-speed constant.
      // Sum the actual route distance of every flight whose dep + arr
      // airports are in AIRPORT_COORDS. Flights with unknown airports are
      // skipped (not estimated) so the number is honest, never fabricated.
      // (Rule: never assume/invent numbers — empty/partial > guessed.)
      let km = 0, measured = 0, unmeasured = 0;
      const haveGeo = (typeof haversineKM === 'function') && (typeof AIRPORT_COORDS !== 'undefined');
      if (haveGeo) {
        yFlights.forEach(f => {
          const depICAO = f.dep_icao || (typeof iataToIcao === 'function' ? iataToIcao((f.route||'').split('-')[0]) : null);
          const arrICAO = f.arr_icao || (typeof iataToIcao === 'function' ? iataToIcao((f.route||'').split('-')[1]) : null);
          // The curated table first, then the full airport set. Without the
          // second half every sun destination counted as unmeasured, so the
          // distance quietly left out his longest legs.
          const geo = (c) => c && (AIRPORT_COORDS[c] || (typeof airportLookup === 'function' ? airportLookup(c) : null));
          const dep = geo(depICAO);
          const arr = geo(arrICAO);
          if (dep && arr) { km += haversineKM(dep.lat, dep.lon, arr.lat, arr.lon); measured++; }
          else { unmeasured++; }
        });
      }
      const earthCircum = 40075;
      const earthTours = km / earthCircum;
      // Derived facts use BLOCK time (= Transport Canada flight time, CAR 101.01),
      // matching the dashboard hero and the monthly chart.
      const daysAir = block / 24;
      // "Different aircraft" was counted here, from distinct registrations.
      // It is gone for the same reason landings and night time are: the
      // roster feed publishes a tail only once one is assigned, so the
      // figure was an undercount dressed up as a fleet. Martin named all
      // three on 2026-12-23 ("il sont pas accurate anyway") and he was
      // describing the data, not the design.
      const flightsCount = yFlights.length;
      const avgLen = flightsCount > 0 ? block / flightsCount : 0;
      const kmFmt = Math.round(km).toLocaleString(locale);
      // Sub line is transparent : if some legs couldn't be measured (unknown
      // airport), say so rather than implying the figure covers everything.
      const earthSub = unmeasured > 0
        ? t('recap.fun.earthSubPartial', { km: kmFmt, measured, total: flightsCount })
        : t('recap.fun.earthSub', { km: kmFmt });
      const facts = [];
      // Only show the Earth-tours fact when we actually measured distance.
      if (measured > 0) {
        facts.push({ text: t('recap.fun.earth', { n: earthTours.toFixed(2) }), sub: earthSub });
      }
      facts.push(
        { text: t('recap.fun.days',     { n: daysAir.toFixed(1) }),    sub: t('recap.fun.daysSub') },
        { text: t('recap.fun.flights',  { n: flightsCount }),          sub: t('recap.fun.flightsSub',  { avg: avgLen.toFixed(1) }) }
      );
      ff.innerHTML = facts.map(f => `
        <div class="recap-fun-item">
          <div class="recap-fun-text">${esc(f.text)}</div>
          <div class="recap-fun-sub">${esc(f.sub)}</div>
        </div>`).join('');
    }
  }

  // Top airports — a visit = a landing (arrival), so a round trip counts a
  // destination once, not twice. See _recapAirportVisits.
  const airports = _recapAirportVisits(yFlights);
  const topAirports = Object.entries(airports).sort((a,b)=>b[1]-a[1]).slice(0,8);
  document.getElementById('recapAirports').innerHTML = topAirports.length
    ? topAirports.map(([a,n]) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border)">
        <span style="font-family:var(--font-mono);font-weight:600;color:var(--navy)">${esc(a)}</span>
        <span style="color:var(--text-muted);font-size:12px">${esc(t(n === 1 ? 'recap.visit' : 'recap.visitPl', { n }))}</span>
      </div>`).join('')
    : `<p style="color:var(--text-muted);font-family:var(--font-mono);font-size:12px">${esc(t('recap.noAirports'))}</p>`;

  // Top routes
  const routes = {};
  yFlights.forEach(f => {
    const r = (f.route||'').trim().toUpperCase();
    if (r) routes[r] = (routes[r]||0) + 1;
  });
  const topRoutes = Object.entries(routes).sort((a,b)=>b[1]-a[1]).slice(0,10);
  document.getElementById('recapRoutes').innerHTML = topRoutes.length
    ? `<div style="display:flex;flex-wrap:wrap;gap:8px">${topRoutes.map(([r,n]) =>
        `<div style="background:var(--bg-subtle);border-radius:6px;padding:5px 12px;font-family:var(--font-mono);font-size:11px;color:var(--navy)">
          ${esc(r)} <span style="color:var(--accent);margin-left:4px">×${n}</span>
        </div>`).join('')}</div>`
    : `<p style="color:var(--text-muted);font-family:var(--font-mono);font-size:12px">${esc(t('recap.noRoutes'))}</p>`;
}

