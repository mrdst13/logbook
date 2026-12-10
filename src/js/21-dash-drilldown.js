// ═══════════════════════════════════════════════════════════════════
// DASHBOARD DRILL-DOWN PANELS
// ─────────────────────────────────────────────────────────────────
// Every tile on the Dashboard is clickable. Click → modal opens
// showing the SOURCE data behind the number (which flights, which
// dates, which profile fields). Each panel also offers a one-click
// path to the page where the data is actually edited (Settings →
// Profile for the medical, Logbook for the flight list, etc.).
//
// Design intent: the Dashboard is a SUMMARY. Pilots want to know
// "where does that number come from?" — and the answer should be
// one tap away, not buried in a settings page or a debugger.
// ═══════════════════════════════════════════════════════════════════

function openDashDrill(key) {
  const overlay = document.getElementById('dashDrillOverlay');
  if (!overlay) return;
  const fr = (typeof getLang === 'function') && getLang() === 'fr';
  const titleEl = document.getElementById('dashDrillTitle');
  const eyebrowEl = document.getElementById('dashDrillEyebrow');
  const bodyEl = document.getElementById('dashDrillBody');
  const footEl = document.getElementById('dashDrillFoot');

  const ctx = _dashDrillBuild(key, fr);
  if (!ctx) return;

  if (eyebrowEl) eyebrowEl.textContent = ctx.eyebrow;
  if (titleEl)   titleEl.textContent   = ctx.title;
  if (bodyEl)    bodyEl.innerHTML      = ctx.body;
  if (footEl)    footEl.innerHTML      = ctx.foot || '';

  overlay.classList.add('show');
  document.body.style.overflow = 'hidden';
}

function closeDashDrill() {
  const overlay = document.getElementById('dashDrillOverlay');
  if (overlay) overlay.classList.remove('show');
  document.body.style.overflow = '';
}

// Build the eyebrow / title / body HTML for each drill-down key.
// Returns { eyebrow, title, body, foot } or null if key unknown.
function _dashDrillBuild(key, fr) {
  const rawS = (typeof calcStats === 'function') ? calcStats() : {};
  const s = (typeof totalsWithOpening === 'function') ? totalsWithOpening(rawS) : rawS;
  const profile = (typeof DB !== 'undefined' && DB.loadProfile) ? DB.loadProfile() : {};

  const F = (typeof fmt === 'function') ? fmt : (x => (Math.round((+x||0)*10)/10).toFixed(1));
  const settingsBtn = (label) => `<button class="btn btn-ghost" onclick="closeDashDrill();showPage('backup');setTimeout(()=>{if(typeof showSettingsTab==='function')showSettingsTab('profile');},0);">${label}</button>`;
  const logbookBtn = (label) => `<button class="btn btn-ghost" onclick="closeDashDrill();showPage('logbook');">${label}</button>`;
  const addBtn = (label) => `<button class="btn btn-primary" onclick="closeDashDrill();showPage('add');">${label}</button>`;

  switch (key) {
    case 'hero': return _drillHero(s, rawS, profile, F, fr, logbookBtn, settingsBtn);
    case 'ifr': return _drillIFR(fr, addBtn, logbookBtn);
    case 'ppc': return _drillPPC(profile, fr, settingsBtn);
    case 'recency': return _drillRecency(fr, addBtn, logbookBtn);
    case 'medical': return _drillMedical(profile, fr, settingsBtn);
    case 'milestone': return _drillMilestone(s, profile, fr, F);
    case 'pic':   return _drillStripHours('pic',   s.pic,   fr, profile, F, logbookBtn);
    case 'sic':   return _drillStripHours('sic',   s.sic,   fr, profile, F, logbookBtn);
    case 'night': return _drillStripHours('night', s.night, fr, profile, F, logbookBtn);
    case 'multi': return _drillStripHours('multi', s.me,    fr, profile, F, logbookBtn);
    case 'xc':    return _drillStripHours('xc',    s.xc,    fr, profile, F, logbookBtn);
    case 'ldg':   return _drillLanding(s, fr, addBtn);
    default: return null;
  }
}

// ─── PPC drill-down (705 line ops — CASS 725.106) ──────────────────
function _drillPPC(profile, fr, settingsBtn) {
  const ppcDate = profile.ppcDueDate || '';
  const today = localTodayStr();   // local civil date, never the UTC date

  let ppcDays = null;
  if (ppcDate) {
    const ms = (new Date(ppcDate).getTime() - new Date(today).getTime()) / 86400000;
    ppcDays = Math.round(ms);
  }

  const statusLabel = ppcDays === null ? (fr ? 'NON DÉFINI' : 'NOT SET')
    : ppcDays > 60 ? (fr ? 'À JOUR' : 'CURRENT')
    : ppcDays > 0 ? (fr ? 'BIENTÔT' : 'EXPIRES SOON')
    : (fr ? 'EXPIRÉ' : 'EXPIRED');

  const statusClass = ppcDays === null ? 'warn'
    : ppcDays > 60 ? 'ok' : ppcDays > 0 ? 'warn' : 'bad';

  const rows = [
    { k: fr ? 'PPC dû' : 'PPC due',
      v: esc(ppcDate || (fr ? 'non défini' : 'not set')) },
    { k: fr ? 'Jours restants' : 'Days remaining',
      v: ppcDays === null ? '—' : (ppcDays > 0 ? ppcDays : (fr ? 'expiré' : 'expired')) },
    { k: fr ? 'État' : 'Status',
      v: `<span class="dash-drill-pill ${statusClass}">${statusLabel}</span>` },
  ];

  return {
    eyebrow: fr ? 'CONTRÔLE RÉCURRENT · 705 MULTI-ÉQUIPAGE' : 'RECURRENT CHECK · 705 MULTI-CREW',
    title: fr ? 'Contrôle de compétence pilote (PPC)' : 'Pilot Proficiency Check (PPC)',
    body: _drillRowsHtml(rows) + `<div class="dash-drill-note">${fr
      ? 'Le PPC est le contrôle de compétence requis sous CAR 705.106 pour les opérations 705 multi-pilotes. Cumulo l\'affiche comme la validité principale au lieu du compteur d\'approches générique IFR. L\'intervalle exact et la façon dont le PPC interagit avec les autres règles de validité (IPC, formation récurrente) sont définis par le programme de formation approuvé de votre exploitant — référez-vous-y pour les détails.'
      : 'The PPC is the proficiency check required under CAR 705.106 for multi-pilot 705 operations. Cumulo surfaces it as your primary validity instead of the generic IFR-approach counter. The exact interval and how the PPC interacts with other currency rules (IPC, recurrent training) are defined by your operator\'s approved training program — refer to it for the specifics.'}</div>`,
    foot: settingsBtn(fr ? 'Modifier dans Profil' : 'Update in Profile')
  };
}

// LOFT panel intentionally removed — see _drillPPC() and feedback file for
// why LOFT isn't a separate Cumulo field. Operators define how training
// events relate to PPC currency in their approved training program.

// ─── Hero (career total) drill-down ────────────────────────────────
function _drillHero(s, rawS, profile, F, fr, logbookBtn, settingsBtn) {
  const hasBF = (typeof hasOpeningBalances === 'function') && hasOpeningBalances();
  const bfTotal = (() => {
    if (!hasBF) return 0;
    // DERIVED, like the PDF cover (pdfBroughtForwardTotal): a grid-only
    // attestation stores no total/block key, and the raw read returned 0 —
    // the drill-down then presented the whole 2781 h paper career as
    // \"logged in Cumulo\". (Final audit r2, 2026-08-02.)
    if (typeof totalsWithOpening === 'function') {
      const d = totalsWithOpening({});
      const v = +d.total || +d.block || 0;
      if (v) return v;
    }
    if (typeof loadOpeningBalances !== 'function') return 0;
    const ob = loadOpeningBalances();
    return (+ob.balances.total || +ob.balances.block || 0);
  })();
  const loggedHere = Math.max(0, (s.total || s.block || 0) - bfTotal);
  const flightCount = Array.isArray(flights) ? flights.length : 0;

  const rows = [
    { k: fr ? 'Total carrière (bloc)'        : 'Career total (block)',         v: `<strong>${F(s.total || s.block)}</strong> ${fr ? 'h' : 'hrs'}` },
    { k: fr ? 'dont reportées (papier)'      : 'of which brought-forward',     v: hasBF ? `${F(bfTotal)} ${fr ? 'h' : 'hrs'}` : '—' },
    { k: fr ? 'dont enregistrées dans Cumulo': 'of which logged in Cumulo',    v: `${F(loggedHere)} ${fr ? 'h' : 'hrs'} (${flightCount} ${fr ? 'vol' : 'flight'}${flightCount !== 1 ? 's' : ''})` },
    { k: fr ? 'Dernier 30 jours'             : 'Last 30 days',                 v: `${F(rawS.block30 || 0)} ${fr ? 'h' : 'hrs'}` },
  ];

  return {
    eyebrow: fr ? 'TOTAL CARRIÈRE · DÉTAIL' : 'CAREER TOTAL · BREAKDOWN',
    title: fr ? 'D’où vient ce chiffre ?' : 'Where does this number come from?',
    body: _drillRowsHtml(rows) + (hasBF
      ? `<div class="dash-drill-note">${fr
          ? 'Heures reportées de votre carnet papier — attestation conservée (CAR 401.08(3)).'
          : 'Carried over from your paper logbook — attestation kept on file (CAR 401.08(3)).'}</div>`
      : `<div class="dash-drill-note">${fr
          ? 'Vous n’avez pas déclaré d’heures reportées. Si vous avez un carnet papier, déclarez vos totaux une fois dans Profil → Heures reportées.'
          : 'No brought-forward hours declared. If you have a paper logbook, declare cumulative totals once in Profile → Brought-forward.'}</div>`),
    foot: `${logbookBtn(fr ? 'Voir tous les vols' : 'See all flights')} ${settingsBtn(fr ? 'Heures reportées' : 'Brought-forward')}`
  };
}

// ─── IFR currency drill-down ───────────────────────────────────────
function _drillIFR(fr, addBtn, logbookBtn) {
  // CAR 401.05(3.1), raw current text re-read 2026-08-12: SIX INSTRUMENT
  // APPROACHES in the six months before the flight. The "6 hours of instrument
  // time" this panel used to demand is NOT in the regulation any more.
  const ifr = (typeof _dashIFRCurrency === 'function')
    ? _dashIFRCurrency()
    : { approaches: 0, hours: 0, current: false };
  const count = ifr.approaches;
  const need = Math.max(0, 6 - count);
  const status = ifr.current
    ? (fr ? 'À JOUR' : 'CURRENT')
    : count >= 4 ? (fr ? 'BIENTÔT' : 'EXPIRES SOON') : (fr ? 'EXPIRÉ' : 'NOT CURRENT');

  // Last 6 months of approaches, grouped by date — gives the pilot a visual
  // confirmation of which flights count toward the 6-in-6 minimum. Same
  // bounds + device filter as _dashApproachesIn6mo, so this list can never
  // show a flight the counter above it doesn't count.
  const cutoff = sixMonthCutoffStr(), today = localTodayStr();
  const contributing = (Array.isArray(flights) ? flights : [])
    .filter(f => f.date >= cutoff && f.date <= today && countsTowardRecency(f) && (+f.approaches || 0) > 0)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 10);

  const rows = [
    { k: fr ? 'Approches IFR (6 mois)' : 'IFR approaches (6 months)', v: `<strong>${count}</strong> / 6` },
    { k: fr ? 'Manquant pour être à jour' : 'Needed to be current', v: need > 0 ? `${need}${fr ? ' appr.' : ' appr'}` : (fr ? 'aucune' : 'none') },
    { k: fr ? 'État' : 'Status', v: `<span class="dash-drill-pill ${ifr.current ? 'ok' : count >= 4 ? 'warn' : 'bad'}">${status}</span>` },
  ];

  let list = '';
  if (contributing.length) {
    list = `<div class="dash-drill-sub">${fr ? 'Vols qui comptent (10 plus récents)' : 'Contributing flights (most recent 10)'}</div>
      <ul class="dash-drill-list">${contributing.map(f =>
        `<li>${esc(f.date || '—')} · ${esc(f.flightNum || '')} · ${esc(f.route || '—')} · <span class="mono">${+f.approaches || 0} appr.</span></li>`
      ).join('')}</ul>`;
  } else {
    list = `<div class="dash-drill-note">${fr
      ? 'Aucune approche logguée dans les 6 derniers mois.'
      : 'No approaches logged in the past 6 months.'}</div>`;
  }

  return {
    eyebrow: fr ? 'VALIDITÉ AUX INSTRUMENTS' : 'INSTRUMENT CURRENCY',
    title: fr ? 'Validité IFR' : 'IFR Currency',
    body: _drillRowsHtml(rows) + list + `<div class="dash-drill-note">${fr
      ? 'Règle (RAC 401.05(3.1)) : 6 approches aux instruments dans les 6 mois précédant le vol. Elle ne s\'applique qu\'à partir du 1er jour du 7e mois suivant votre test ou contrôle de 401.05(3) — pour un pilote 705, votre PPC (norme 725.106).'
      : 'Rule (CAR 401.05(3.1)): 6 instrument approaches in the six months before the flight. It only applies from the first day of the seventh month after your 401.05(3) test or check — for a 705 pilot, your PPC (Standard 725.106).'}</div>`,
    foot: `${logbookBtn(fr ? 'Voir le carnet' : 'See logbook')} ${addBtn(fr ? 'Enregistrer un vol' : 'Log a flight')}`
  };
}

// ─── Recency drill-down (5 landings / 6 months) ────────────────────
function _drillRecency(fr, addBtn, logbookBtn) {
  const to = (typeof _dashTakeoffsIn6mo === 'function') ? _dashTakeoffsIn6mo() : 0;
  const ldg = (typeof _dashLandingsIn6mo === 'function') ? _dashLandingsIn6mo() : 0;
  const count = Math.min(to, ldg);
  const need = Math.max(0, 5 - count);
  const status = count >= 5 ? (fr ? 'À JOUR' : 'CURRENT')
                : count >= 3 ? (fr ? 'BIENTÔT' : 'EXPIRES SOON')
                : (fr ? 'EXPIRÉ' : 'NOT CURRENT');

  // Same bounds as _dashTakeoffsIn6mo/_dashLandingsIn6mo (upper bound: a
  // future-dated flight never counts — registre §401.05) so the night
  // counters can never disagree with the day counters on the same panel.
  const cutoff = sixMonthCutoffStr(), today = localTodayStr();
  const eligible = (Array.isArray(flights) ? flights : [])
    .filter(f => f.date >= cutoff && f.date <= today && (typeof countsTowardRecency !== 'function' || countsTowardRecency(f)));

  // Night passenger recency (CAR 401.05(2)(b)(i)(B)): 5 night take-offs + 5
  // night landings in 6 months if the flight is wholly or partly by night.
  // Only EXPLICIT night take-offs/landings count — never inferred (a day take-off
  // can precede a night landing). Sim gated to FFS by countsTowardRecency.
  const nightTO  = eligible.reduce((s, f) => s + (+f.toNight  || 0), 0);
  const nightLdg = eligible.reduce((s, f) => s + (+f.ldgNight || 0), 0);
  const nightCount = Math.min(nightTO, nightLdg);
  const nightStatus = nightCount >= 5 ? (fr ? 'À JOUR' : 'CURRENT')
                    : nightCount >= 3 ? (fr ? 'BIENTÔT' : 'EXPIRES SOON')
                    : (fr ? 'À CONFIRMER' : 'CHECK');

  const contributing = eligible
    .filter(f => ((+f.ldgDay || 0) + (+f.ldgNight || 0)) > 0)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 10);

  const rows = [
    { k: fr ? 'Décollages jour/nuit (6 mois)' : 'Take-offs day/night (6 months)', v: `<strong>${to}</strong> / 5` },
    { k: fr ? 'Atterrissages jour/nuit (6 mois)' : 'Landings day/night (6 months)',  v: `<strong>${ldg}</strong> / 5` },
    { k: fr ? 'Manquants pour être à jour' : 'Needed to be current', v: need > 0 ? `${need}` : (fr ? 'aucun' : 'none') },
    { k: fr ? 'État (jour)' : 'Status (day)', v: `<span class="dash-drill-pill ${count >= 5 ? 'ok' : count >= 3 ? 'warn' : 'bad'}">${status}</span>` },
    { k: fr ? 'Décollages de NUIT (6 mois)' : 'NIGHT take-offs (6 months)', v: `<strong>${nightTO}</strong> / 5` },
    { k: fr ? 'Atterrissages de NUIT (6 mois)' : 'NIGHT landings (6 months)', v: `<strong>${nightLdg}</strong> / 5` },
    { k: fr ? 'État (nuit)' : 'Status (night)', v: `<span class="dash-drill-pill ${nightCount >= 5 ? 'ok' : nightCount >= 3 ? 'warn' : 'bad'}">${nightStatus}</span>` },
  ];

  let list = '';
  if (contributing.length) {
    list = `<div class="dash-drill-sub">${fr ? 'Vols qui comptent' : 'Contributing flights'}</div>
      <ul class="dash-drill-list">${contributing.map(f => {
        const d = +f.ldgDay || 0, n = +f.ldgNight || 0;
        return `<li>${esc(f.date || '—')} · ${esc(f.flightNum || '')} · ${esc(f.route || '—')} · <span class="mono">${d}D ${n}N</span></li>`;
      }).join('')}</ul>`;
  }

  return {
    eyebrow: fr ? 'TRANSPORT DE PASSAGERS · 6 MOIS' : 'PASSENGER-CARRYING · 6 MONTHS',
    title: fr ? 'Expérience récente' : 'Recent experience',
    body: _drillRowsHtml(rows) + list + `<div class="dash-drill-note">${fr
      ? 'Règle (CAR 401.05(2)(b)) : 5 décollages + 5 atterrissages dans les 6 derniers mois pour transporter des passagers ; de NUIT, ce sont 5 décollages de nuit + 5 atterrissages de nuit. Sim de vol complet niveau B/C/D admissible. Des exemptions peuvent s’appliquer selon l’exploitation — référez-vous à votre exploitant.'
      : 'Rule (CAR 401.05(2)(b)): 5 takeoffs + 5 landings in the past 6 months to carry passengers; at NIGHT, 5 night takeoffs + 5 night landings. A Level B/C/D full-flight simulator is eligible. Exemptions may apply depending on the operation — refer to your operator.'}</div>`,
    foot: `${logbookBtn(fr ? 'Voir le carnet' : 'See logbook')} ${addBtn(fr ? 'Enregistrer un vol' : 'Log a flight')}`
  };
}

// ─── Medical drill-down ─────────────────────────────────────────────
function _drillMedical(profile, fr, settingsBtn) {
  const med = profile.medical || '';
  const ecg = profile.ecg || '';
  const today = localTodayStr();   // local civil date, never the UTC date

  let medDays = null;
  if (med) {
    const ms = (new Date(med).getTime() - new Date(today).getTime()) / 86400000;
    medDays = Math.round(ms);
  }
  let ecgDays = null;
  if (ecg) {
    const ms = (new Date(ecg).getTime() - new Date(today).getTime()) / 86400000;
    ecgDays = Math.round(ms);
  }

  const statusLabel = medDays === null ? (fr ? 'NON DÉFINI' : 'NOT SET')
    : medDays > 60 ? (fr ? 'À JOUR' : 'CURRENT')
    : medDays > 0 ? (fr ? 'BIENTÔT' : 'EXPIRES SOON')
    : (fr ? 'EXPIRÉ' : 'EXPIRED');

  const statusClass = medDays === null ? 'warn'
    : medDays > 60 ? 'ok' : medDays > 0 ? 'warn' : 'bad';

  const rows = [
    { k: fr ? 'Date d’expiration' : 'Expiry date', v: esc(med || (fr ? 'non définie' : 'not set')) },
    { k: fr ? 'Jours restants'     : 'Days remaining', v: medDays === null ? '—' : (medDays > 0 ? medDays : (fr ? 'expiré' : 'expired')) },
    { k: fr ? 'État' : 'Status', v: `<span class="dash-drill-pill ${statusClass}">${statusLabel}</span>` },
    { k: fr ? 'ECG dû'             : 'ECG due', v: ecg ? `${esc(ecg)}${ecgDays !== null ? ` (${ecgDays > 0 ? ecgDays + (fr ? ' j' : ' d') : (fr ? 'dépassé' : 'overdue')})` : ''}` : '—' },
  ];

  return {
    eyebrow: fr ? 'CERTIFICAT MÉDICAL · TC' : 'TRANSPORT CANADA · CAT 1',
    title: fr ? 'Validité médicale' : 'Medical Validity',
    body: _drillRowsHtml(rows) + `<div class="dash-drill-note">${fr
      ? 'CAT 1 (vol commercial) : valide 12 mois, réduit à 6 mois dès 60 ans (ou à 40 ans et plus en monopilote avec passagers). L’ECG accompagne le médical selon la norme médicale de TC.'
      : 'Category 1 (commercial flight): valid 12 months, reduced to 6 months from age 60 (or at 40 and older if single-pilot with passengers). ECG accompanies the medical per the TC medical standard.'}</div>`,
    foot: settingsBtn(fr ? 'Mettre à jour dans Profil' : 'Update in Profile')
  };
}

// ─── Milestone drill-down — typed personal career goal ──────────
// Pilots care about SPECIFIC milestones, not just total hours.
// E.g. Martin's case: "1500 hrs on E195-E2" — that's the upgrade-to-
// captain threshold at Porter. Generic "1500 hrs total" misses
// what actually matters.
//
// Goal data model (profile fields):
//   personalGoalHrs:     numeric target (e.g. 1500)
//   personalGoalKind:    one of 'total' | 'pic' | 'sic' | 'night' |
//                        'xc' | 'me' | 'aircraft'
//   personalGoalContext: aircraft type string when kind === 'aircraft'
//                        (e.g. 'E195-E2', 'B737'). Empty for other kinds.
//
// Progress is computed against the matching counter — so a "1500 hrs
// on E195-E2" goal accumulates only flights where flight.type matches
// the context (case-insensitive substring).
function _drillMilestone(s, profile, fr, F) {
  const totalHrs       = +s.total || +s.block || 0;
  const currentGoal    = +profile.personalGoalHrs || 0;
  const currentKind    = profile.personalGoalKind || 'total';
  const currentContext = profile.personalGoalContext || '';
  const currentBf      = +profile.personalGoalBroughtForward || 0;

  // Compute "achieved hours" for the chosen kind
  const achieved = _dashGoalAchievedHours(currentKind, currentContext, s);

  const defaultMilestones = [50, 100, 250, 500, 750, 1000, 1500, 2500, 5000, 10000, 15000, 20000];
  const nextAuto = defaultMilestones.find(m => totalHrs < m) || (defaultMilestones[defaultMilestones.length - 1] + 5000);

  // Active target: the goal he SET, whether or not he has passed it. Tying it
  // to `currentGoal > achieved` meant a reached goal vanished behind the
  // generic ladder here too, so the panel disagreed with nothing he had typed
  // and re-entering the same number changed nothing. (Martin 2026-12-10.)
  const goalReached = currentGoal > 0 && achieved >= currentGoal;
  const activeTarget = (currentGoal > 0) ? currentGoal : nextAuto;
  const activeAchieved = (currentGoal > 0) ? achieved : totalHrs;
  const remain = Math.max(0, activeTarget - activeAchieved);
  const pct = activeTarget > 0 ? Math.min(100, (activeAchieved / activeTarget) * 100) : 0;

  // Friendly category labels
  const kindLabel = (k) => ({
    'total':    fr ? 'Total carrière'    : 'Career total',
    'pic':      fr ? 'PIC seulement'     : 'PIC only',
    'sic':      fr ? 'SIC seulement'     : 'SIC only',
    'night':    fr ? 'Nuit seulement'    : 'Night only',
    'xc':       fr ? 'Vol-voyage seulement'  : 'Cross-country only',
    'me':       fr ? 'Multi-moteur'      : 'Multi-engine',
    'aircraft': fr ? 'Par aéronef'       : 'By aircraft type',
  })[k] || k;

  const goalDisplay = currentGoal > 0
    ? `${currentGoal.toLocaleString()} ${fr ? 'h' : 'hrs'} · ${kindLabel(currentKind)}${currentKind === 'aircraft' && currentContext ? ` (${esc(currentContext)})` : ''}`
    : (fr ? 'non défini' : 'not set');

  const rows = [
    { k: fr ? 'Heures dans la catégorie' : 'Hours in this category',
      v: `<strong>${F(activeAchieved)}</strong> ${fr ? 'h' : 'hrs'}` },
    { k: fr ? 'Objectif personnel' : 'Personal goal', v: goalDisplay },
    { k: fr ? 'Restant pour la cible' : 'Remaining to target',
      v: goalReached ? (fr ? 'atteint' : 'reached') : `${F(remain)} ${fr ? 'h' : 'hrs'}` },
    { k: fr ? 'Progression' : 'Progress', v: `<strong>${pct.toFixed(0)}%</strong>` },
  ];

  const kindOptions = [
    ['total',    fr ? 'Heures totales (carrière)'         : 'Total hours (career)'],
    ['pic',      fr ? 'Heures PIC seulement'              : 'PIC hours only'],
    ['sic',      fr ? 'Heures SIC seulement'              : 'SIC hours only'],
    ['night',    fr ? 'Heures de nuit seulement'          : 'Night hours only'],
    ['xc',       fr ? 'Heures de vol-voyage seulement'    : 'Cross-country hours only'],
    ['me',       fr ? 'Heures multimoteur'               : 'Multi-engine hours'],
    ['aircraft', fr ? 'Heures sur un type d’aéronef'      : 'Hours on a specific aircraft type'],
  ].map(([v, lbl]) => `<option value="${v}" ${v === currentKind ? 'selected' : ''}>${esc(lbl)}</option>`).join('');

  const editor = `
    ${goalReached ? `<div class="dash-drill-note" style="margin-bottom:var(--s-2);">${esc(fr
      ? 'Objectif atteint. Il reste affiché tel quel : à vous de fixer la prochaine cible quand vous voudrez, Cumulo ne la changera pas tout seul.'
      : 'Goal reached. It stays as you set it: the next target is yours to choose, and Cumulo will not change it on its own.')}</div>` : ''}
    <div class="dash-drill-sub">${esc(fr ? 'Fixer un objectif personnel' : 'Set a personal goal')}</div>
    <div style="display:flex; flex-direction:column; gap:var(--s-2);">
      <select id="dashGoalKind" onchange="(function(){const ac=document.getElementById('dashGoalContextWrap');ac.style.display=document.getElementById('dashGoalKind').value==='aircraft'?'block':'none';})()" style="height:38px; padding:0 12px; font-size:14px; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--bg-surface); color:var(--text);">
        ${kindOptions}
      </select>
      <div id="dashGoalContextWrap" style="display:${currentKind === 'aircraft' ? 'block' : 'none'};">
        <input type="text" id="dashGoalContext" placeholder="${esc(fr ? 'p.ex. E195-E2, B737, DH4' : 'e.g. E195-E2, B737, DH4')}"
               value="${esc(currentContext)}"
               style="width:100%; height:38px; padding:0 12px; font-family:var(--font-mono); font-size:14px; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--bg-surface); color:var(--text);" />
        <input type="number" id="dashGoalBf" min="0" step="0.1"
               placeholder="${esc(fr ? 'Heures déjà sur ce type (reportées) · p.ex. 782,7' : 'Hours already on this type (brought-forward) · e.g. 782.7')}"
               value="${currentBf || ''}"
               style="width:100%; height:38px; margin-top:var(--s-2); padding:0 12px; font-family:var(--font-mono); font-variant-numeric:tabular-nums; font-size:14px; text-align:right; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--bg-surface); color:var(--text);" />
      </div>
      <div style="display:flex; gap:var(--s-2); align-items:center;">
        <input type="number" id="dashGoalInput" min="0" step="50"
               placeholder="${esc(fr ? 'Heures cible · p.ex. 1500' : 'Target hours · e.g. 1500')}"
               value="${currentGoal || ''}"
               style="flex:1; height:38px; padding:0 12px; font-family:var(--font-mono); font-variant-numeric:tabular-nums; font-size:14px; text-align:right; border:1px solid var(--border); border-radius:var(--r-sm); background:var(--bg-surface); color:var(--text);" />
        <button class="btn btn-primary btn-sm" onclick="saveMilestoneGoal()">${esc(fr ? 'Enregistrer' : 'Save')}</button>
        ${currentGoal > 0 ? `<button class="btn btn-ghost btn-sm" onclick="clearMilestoneGoal()">${esc(fr ? 'Effacer' : 'Clear')}</button>` : ''}
      </div>
    </div>
    <div class="dash-drill-note" style="margin-top:var(--s-2);padding-top:var(--s-2);border-top:none;">${
      fr
        ? 'Exemple : <strong>1500 h sur E195-E2</strong> — minimum pour la promotion au poste de capitaine sur ce type. Cumulo compte les heures bloc des vols dont le type contient « E195-E2 » (insensible à la casse).'
        : 'Example: <strong>1500 hrs on E195-E2</strong> — minimum for captain upgrade on that type. Cumulo counts block hours from flights whose aircraft type contains "E195-E2" (case-insensitive match).'
    }</div>
  `;

  return {
    eyebrow: fr ? 'JALON · OBJECTIF' : 'MILESTONE · GOAL',
    title: fr ? 'Votre prochain jalon' : 'Your next milestone',
    body: _drillRowsHtml(rows) + editor,
    foot: ''
  };
}

// Compute how many hours the pilot has accumulated in the goal category.
// `s` is the totalsWithOpening object (Dashboard already merges brought-
// forward into the aggregate keys). For 'aircraft' goals we iterate
// flights because there's no per-type aggregate in s.
function _dashGoalAchievedHours(kind, context, s) {
  if (!kind || kind === 'total') return +s.total || +s.block || 0;
  if (kind === 'pic')   return +s.pic   || 0;
  if (kind === 'sic')   return +s.sic   || 0;
  if (kind === 'night') return +s.night || 0;
  if (kind === 'xc')    return +s.xc    || 0;
  if (kind === 'me')    return +s.me    || 0;
  if (kind === 'aircraft') {
    if (!context || !Array.isArray(flights)) return 0;
    const needle = context.toUpperCase().trim();
    const logged = flights.reduce((sum, f) => {
      const type = (f.type || '').toUpperCase();
      // Through flightTimeOf like every other total: a raw block read counted
      // simulator sessions into an aircraft-type goal and gave zero credit to
      // a total-only row. (Final audit 2026-08-02.)
      return type.includes(needle) ? sum + flightTimeOf(f) : sum;
    }, 0);
    // Hours already flown on this type BEFORE Cumulo (from the paper logbook).
    // Without it a type goal starts at zero and ignores a career already flown
    // on type. (Martin: 782.7 h on E195-E2 as of 2025-11-27.)
    const bf = (typeof DB !== 'undefined' && DB.loadProfile)
      ? (+DB.loadProfile().personalGoalBroughtForward || 0) : 0;
    return logged + bf;
  }
  return 0;
}

// Save handler — called from the milestone drill-down editor.
function saveMilestoneGoal() {
  const valEl  = document.getElementById('dashGoalInput');
  const kindEl = document.getElementById('dashGoalKind');
  const ctxEl  = document.getElementById('dashGoalContext');
  if (!valEl) return;
  const v       = +valEl.value || 0;
  const kind    = (kindEl && kindEl.value) || 'total';
  const context = kind === 'aircraft' ? (ctxEl ? ctxEl.value.trim() : '') : '';
  const fr = (typeof getLang === 'function') && getLang() === 'fr';
  if (kind === 'aircraft' && !context) {
    if (typeof showToast === 'function') {
      showToast(fr ? 'Indiquez le type d\'aéronef (ex. E195-E2)' : 'Enter the aircraft type (e.g. E195-E2)', 'error');
    }
    return;
  }
  const bfEl = document.getElementById('dashGoalBf');
  const bf = (kind === 'aircraft' && bfEl) ? (parseFloat(String(bfEl.value).replace(',', '.')) || 0) : 0;
  const profile = DB.loadProfile();
  profile.personalGoalHrs = v > 0 ? v : 0;
  profile.personalGoalKind = v > 0 ? kind : 'total';
  profile.personalGoalContext = v > 0 ? context : '';
  // Hours already on this type before Cumulo (paper-logbook brought-forward),
  // added to the milestone's achieved count. Only meaningful for aircraft goals.
  profile.personalGoalBroughtForward = (v > 0 && kind === 'aircraft') ? bf : 0;
  DB.saveProfile(profile);
  if (typeof showToast === 'function') {
    const label = kind === 'aircraft' && context ? ` ${fr ? 'sur' : 'on'} ${context}` : '';
    showToast(v > 0
      ? (fr ? `Objectif : ${v.toLocaleString()} h${label}` : `Goal set: ${v.toLocaleString()} hrs${label}`)
      : (fr ? 'Objectif effacé' : 'Goal cleared'),
      'success');
  }
  closeDashDrill();
  if (typeof renderDashboard === 'function') renderDashboard();
}

function clearMilestoneGoal() {
  const profile = DB.loadProfile();
  profile.personalGoalHrs = 0;
  profile.personalGoalKind = 'total';
  profile.personalGoalContext = '';
  profile.personalGoalBroughtForward = 0;
  DB.saveProfile(profile);
  if (typeof showToast === 'function') {
    const fr = (typeof getLang === 'function') && getLang() === 'fr';
    showToast(fr ? 'Objectif effacé · retour mode auto' : 'Goal cleared · back to auto mode', 'success');
  }
  closeDashDrill();
  if (typeof renderDashboard === 'function') renderDashboard();
}

// ─── Stat strip hours drill-down (PIC / SIC / Night / Multi / XC) ──
function _drillStripHours(kind, value, fr, profile, F, logbookBtn) {
  const labels = {
    pic:   { fr: 'Heures PIC',         en: 'PIC hours',         desc: { fr: 'Pilote aux commandes — capitaine pour 705, instructeur pour FTO, vol solo pour student.', en: 'Pilot-in-command time — captain for 705 ops, instructor for FTO, solo for student.' } },
    sic:   { fr: 'Heures SIC',         en: 'SIC hours',         desc: { fr: 'Co-pilote / Second-In-Command — F/O pour 705.', en: 'Second-in-command / co-pilot time — F/O for 705 ops.' } },
    night: { fr: 'Heures de nuit',     en: 'Night hours',       desc: { fr: 'Temps de vol entre la fin du crépuscule civil du soir et le début du crépuscule civil du matin (RAC 101.01).', en: 'Flight time between the end of evening civil twilight and the beginning of morning civil twilight (CAR 101.01).' } },
    multi: { fr: 'Heures multimoteur',en: 'Multi-engine hours',desc: { fr: 'Temps de vol sur avion multimoteur (ME). Toutes catégories : PIC + SIC + Dual.', en: 'Flight time on multi-engine aircraft. All categories: PIC + SIC + Dual.' } },
    xc:    { fr: 'Heures de vol-voyage',en: 'Cross-country hours', desc: { fr: 'Vol d\'au moins 25 NM depuis le point de départ (RAC 101.01). Calculé automatiquement.', en: 'Flight at least 25 NM from departure point (CAR 101.01). Auto-calculated.' } },
  };
  const meta = labels[kind] || { fr: kind, en: kind, desc: { fr: '', en: '' } };
  const title = fr ? meta.fr : meta.en;

  // Source flights: top 5 most recent flights contributing > 0 to this metric.
  const cont = _topContributing(kind, 8);

  const rows = [
    { k: fr ? 'Total carrière' : 'Career total', v: `<strong>${F(value)}</strong> ${fr ? 'h' : 'hrs'}` },
  ];
  // PICUS is ATPL-creditable but kept separate from PIC — surface it on the
  // PIC drill-down so those hours don't appear to vanish. (Opus audit.)
  if (kind === 'pic' && typeof calcStats === 'function') {
    const picusH = +calcStats().picus || 0;
    if (picusH > 0) rows.push({ k: fr ? 'dont PICUS' : 'of which PICUS', v: `${F(picusH)} ${fr ? 'h' : 'hrs'}` });
  }
  // Show brought-forward portion if any
  if (typeof getOpening === 'function') {
    const openingKey = kind === 'multi' ? null : kind;  // me/multi has no single opening key
    if (openingKey) {
      const op = getOpening(openingKey);
      if (op > 0) rows.push({ k: fr ? 'dont reportées' : 'of which brought-forward', v: `${F(op)} ${fr ? 'h' : 'hrs'}` });
    }
  }

  let list = '';
  if (cont.length) {
    list = `<div class="dash-drill-sub">${fr ? 'Vols les plus récents qui contribuent' : 'Most recent contributing flights'}</div>
      <ul class="dash-drill-list">${cont.map(c =>
        `<li>${esc(c.date || '—')} · ${esc(c.label || '')} · <span class="mono">+${F(c.hrs)} ${fr ? 'h' : 'hrs'}</span></li>`
      ).join('')}</ul>`;
  } else {
    list = `<div class="dash-drill-note">${fr ? 'Aucun vol ne contribue actuellement.' : 'No flights currently contribute.'}</div>`;
  }

  return {
    eyebrow: title.toUpperCase(),
    title: title,
    body: rows.length ? _drillRowsHtml(rows) + list + `<div class="dash-drill-note">${fr ? meta.desc.fr : meta.desc.en}</div>` : list,
    foot: logbookBtn(fr ? 'Voir le carnet' : 'See logbook')
  };
}

// Helper: pick the most-recent flights contributing > 0 to a given metric.
function _topContributing(kind, limit) {
  if (!Array.isArray(flights)) return [];
  const out = [];
  for (let i = flights.length - 1; i >= 0; i--) {
    const f = flights[i];
    let hrs = 0;
    switch (kind) {
      case 'pic':   hrs = (+f.meDayPic||0)+(+f.meNightPic||0)+(+f.heliDayPic||0)+(+f.heliNightPic||0)+(+f.seDay||0)+(+f.seNight||0); break;
      case 'sic':   hrs = (+f.meDayCop||0)+(+f.meNightCop||0)+(+f.heliDayCop||0)+(+f.heliNightCop||0); break;
      case 'night': hrs = nightHoursOf(f); break;
      case 'multi': hrs = (+f.meDayPic||0)+(+f.meNightPic||0)+(+f.meDayCop||0)+(+f.meNightCop||0)+(+f.meDayDual||0)+(+f.meNightDual||0); break;
      case 'xc':    hrs = (+f.xcDayPic||0)+(+f.xcNightPic||0)+(+f.xcDayCop||0)+(+f.xcNightCop||0)+(+f.xcDayDual||0)+(+f.xcNightDual||0); break;
    }
    if (hrs > 0) {
      out.push({
        date: f.date,
        label: `${f.flightNum || ''} ${f.route || ''}`.trim() || (f.type || '—'),
        hrs
      });
      if (out.length >= limit) break;
    }
  }
  return out;
}

// ─── Landings drill-down ────────────────────────────────────────────
function _drillLanding(s, fr, addBtn) {
  const day = (Array.isArray(flights) ? flights : []).reduce((a, f) => a + (+f.ldgDay || 0), 0);
  const night = (Array.isArray(flights) ? flights : []).reduce((a, f) => a + (+f.ldgNight || 0), 0);
  const opDay = (typeof getOpening === 'function') ? getOpening('ldgDay') : 0;
  const opNight = (typeof getOpening === 'function') ? getOpening('ldgNight') : 0;

  const rows = [
    { k: fr ? 'Atterrissages totaux'    : 'Total landings', v: `<strong>${s.ldg || 0}</strong>` },
    { k: fr ? 'Jour'                     : 'Day',           v: `${day + opDay}${opDay > 0 ? ` (${opDay} ${fr ? 'reportés' : 'brought-fwd'})` : ''}` },
    { k: fr ? 'Nuit'                     : 'Night',         v: `${night + opNight}${opNight > 0 ? ` (${opNight} ${fr ? 'reportés' : 'brought-fwd'})` : ''}` },
  ];

  return {
    eyebrow: fr ? 'ATTERRISSAGES' : 'LANDINGS',
    title: fr ? 'Atterrissages — détail' : 'Landings — breakdown',
    body: _drillRowsHtml(rows),
    foot: addBtn(fr ? 'Enregistrer un vol' : 'Log a flight')
  };
}

// ─── Shared HTML helpers ────────────────────────────────────────────
function _drillRowsHtml(rows) {
  return `<dl class="dash-drill-rows">${rows.map(r =>
    `<div class="dash-drill-row"><dt>${esc(r.k)}</dt><dd>${r.v}</dd></div>`
  ).join('')}</dl>`;
}

// Close on Escape — symmetric with flight-detail modal behavior.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const ov = document.getElementById('dashDrillOverlay');
  if (ov && ov.classList.contains('show')) closeDashDrill();
});
