// Calcolo locale di fase lunare, alba e tramonto della Luna (algoritmo astronomico semplificato)
const RAD = Math.PI / 180;
const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const J1970 = 2440588;
const J2000 = 2451545;
const OBLIQUITY = RAD * 23.4397;
const MOON_HORIZON_ALT = 0.133 * RAD;

const toDays = (ms) => ms / DAY_MS - 0.5 + J1970 - J2000;
const rightAscension = (l, b) => Math.atan2(Math.sin(l) * Math.cos(OBLIQUITY) - Math.tan(b) * Math.sin(OBLIQUITY), Math.cos(l));
const declination = (l, b) => Math.asin(Math.sin(b) * Math.cos(OBLIQUITY) + Math.cos(b) * Math.sin(OBLIQUITY) * Math.sin(l));

function moonCoords(d) {
  const L = RAD * (218.316 + 13.176396 * d);
  const M = RAD * (134.963 + 13.064993 * d);
  const F = RAD * (93.272 + 13.22935 * d);
  const l = L + RAD * 6.289 * Math.sin(M);
  const b = RAD * 5.128 * Math.sin(F);
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: 385001 - 20905 * Math.cos(M) };
}

function sunCoords(d) {
  const M = RAD * (357.5291 + 0.98560028 * d);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  return { ra: rightAscension(L, 0), dec: declination(L, 0), dist: 149598000 };
}

function moonAltitude(ms, lat, lon) {
  const d = toDays(ms);
  const c = moonCoords(d);
  const H = RAD * (280.16 + 360.9856235 * d) + RAD * lon - c.ra;
  const phi = RAD * lat;
  let h = Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H));
  const hh = Math.max(h, 0);
  h += 0.0002967 / Math.tan(hh + 0.00312536 / (hh + 0.08901179));
  return h;
}

/**
 * Fase lunare e illuminazione a un istante dato
 * @param {number} ms - Timestamp UTC in millisecondi
 * @returns {{phase:number, fraction:number}} phase 0..1 (0 nuova, 0.5 piena), fraction 0..1 porzione illuminata
 */
export function getMoonPhase(ms) {
  const d = toDays(ms);
  const s = sunCoords(d);
  const m = moonCoords(d);
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(s.dist * Math.sin(phi), m.dist - s.dist * Math.cos(phi));
  const angle = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra), Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
  return { phase: 0.5 + (0.5 * inc * (angle < 0 ? -1 : 1)) / Math.PI, fraction: (1 + Math.cos(inc)) / 2 };
}

/**
 * Alba e tramonto della Luna nelle 24h successive a startMs
 * @param {number} startMs - Inizio giornata (UTC ms)
 * @param {number} lat
 * @param {number} lon
 * @returns {{rise:number|null, set:number|null}} timestamp UTC in ms (null se l'evento non avviene)
 */
export function getMoonRiseSet(startMs, lat, lon) {
  const alt = (hours) => moonAltitude(startMs + hours * HOUR_MS, lat, lon) - MOON_HORIZON_ALT;
  let rise = null, set = null;
  let h0 = alt(0);
  for (let i = 1; i <= 24; i += 2) {
    const h1 = alt(i), h2 = alt(i + 1);
    const a = (h0 + h2) / 2 - h1;
    const b = (h2 - h0) / 2;
    const xe = -b / (2 * a);
    const ye = (a * xe + b) * xe + h1;
    const disc = b * b - 4 * a * h1;
    let roots = 0, x1, x2;
    if (disc >= 0) {
      const dx = Math.sqrt(disc) / (Math.abs(a) * 2);
      x1 = xe - dx; x2 = xe + dx;
      if (Math.abs(x1) <= 1) roots++;
      if (Math.abs(x2) <= 1) roots++;
      if (x1 < -1) x1 = x2;
    }
    if (roots === 1) {
      if (h0 < 0) rise = i + x1; else set = i + x1;
    } else if (roots === 2) {
      rise = i + (ye < 0 ? x2 : x1);
      set = i + (ye < 0 ? x1 : x2);
    }
    if (rise !== null && set !== null) break;
    h0 = h2;
  }
  return {
    rise: rise === null ? null : startMs + rise * HOUR_MS,
    set: set === null ? null : startMs + set * HOUR_MS
  };
}

// Offset (ms) del fuso orario rispetto a UTC all'istante dato
function tzOffsetMs(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms));
  const v = {};
  parts.forEach(p => { v[p.type] = Number(p.value); });
  return Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute, v.second) - Math.floor(ms / 1000) * 1000;
}

// Timestamp UTC dell'ora locale indicata per la data 'YYYY-MM-DD' nel fuso dato
function localToUtcMs(dateStr, hour, timeZone) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hour);
  return guess - tzOffsetMs(guess - tzOffsetMs(guess, timeZone), timeZone);
}

const PHASE_ICON_STEPS = 28;
const PHASE_ICON_NAMES = (() => {
  const names = ['new'];
  ['waxing-crescent', 'first-quarter', 'waxing-gibbous', 'full', 'waning-gibbous', 'third-quarter', 'waning-crescent'].forEach(n => {
    if (n.endsWith('quarter') || n === 'full') names.push(n); else for (let i = 1; i <= 6; i++) names.push(`${n}-${i}`);
  });
  return names;
})();

// Etichetta coerente con l'icona scelta (indice 0..27)
function phaseLabel(idx) {
  if (idx === 0) return 'Luna nuova';
  if (idx < 7) return 'Luna crescente';
  if (idx === 7) return 'Primo quarto';
  if (idx < 14) return 'Gibbosa crescente';
  if (idx === 14) return 'Luna piena';
  if (idx < 21) return 'Gibbosa calante';
  if (idx === 21) return 'Ultimo quarto';
  return 'Luna calante';
}

/**
 * Dati lunari per un giorno locale
 * @param {string} dateStr - Data locale 'YYYY-MM-DD'
 * @param {number} lat
 * @param {number} lon
 * @param {string} timeZone - Fuso IANA (es. 'Europe/Rome')
 * @returns {{iconClass:string, label:string, illumination:number, rise:string, set:string, riseHour:number|null, setHour:number|null}}
 * riseHour/setHour sono ore decimali locali (0..24) per il posizionamento sui grafici
 */
export function getMoonInfo(dateStr, lat, lon, timeZone = 'UTC') {
  const startMs = localToUtcMs(dateStr, 0, timeZone);
  const { phase, fraction } = getMoonPhase(localToUtcMs(dateStr, 12, timeZone));
  const { rise, set } = getMoonRiseSet(startMs, lat, lon);
  const fmt = new Intl.DateTimeFormat('it-IT', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const toHour = (s) => { const [h, m] = s.split(':').map(Number); return h + m / 60; };
  const riseStr = rise === null ? '--:--' : fmt.format(rise);
  const setStr = set === null ? '--:--' : fmt.format(set);
  const idx = Math.round(phase * PHASE_ICON_STEPS) % PHASE_ICON_STEPS;
  return {
    iconClass: `wi wi-moon-alt-${PHASE_ICON_NAMES[idx]}`,
    label: phaseLabel(idx),
    illumination: Math.round(fraction * 100),
    rise: riseStr,
    set: setStr,
    riseHour: rise === null ? null : toHour(riseStr),
    setHour: set === null ? null : toHour(setStr)
  };
}
