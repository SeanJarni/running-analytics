export const MI = 1609.344;

export function fmtDist(meters, units) {
  if (meters === null || meters === undefined) return '—';
  const v = units === 'km' ? meters / 1000 : meters / MI;
  return v >= 100 ? v.toFixed(0) : v.toFixed(v >= 10 ? 1 : 2);
}

export function distUnit(units) {
  return units === 'km' ? 'km' : 'mi';
}

export function fmtDur(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '—';
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** speed m/s -> "m:ss" per mile or km */
export function fmtPace(speed, units) {
  if (!speed || speed <= 0 || !Number.isFinite(speed)) return '—';
  const secPer = (units === 'km' ? 1000 : MI) / speed;
  if (secPer > 3600) return '—'; // slower than 60 min/unit: not a pace worth printing
  const m = Math.floor(secPer / 60);
  const s = Math.round(secPer % 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
}

/** "m:ss" or "h:mm:ss" pace string -> speed m/s, else null */
export function parsePace(str, units) {
  if (!str) return null;
  const m = String(str).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const sec = Number(m[1]) * 60 + Number(m[2]);
  if (sec <= 0) return null;
  return (units === 'km' ? 1000 : MI) / sec;
}

export function fmtDate(ms) {
  if (ms === null || ms === undefined) return '—';
  return new Date(ms).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function fmtDateShort(ms) {
  if (ms === null || ms === undefined) return '—';
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function fmtTime(ms) {
  if (ms === null || ms === undefined) return '';
  return new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function fmtMoney(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `$${v.toFixed(2)}`;
}

export function metersToUnit(meters, units) {
  return units === 'km' ? meters / 1000 : meters / MI;
}

export function unitToMeters(v, units) {
  return units === 'km' ? v * 1000 : v * MI;
}
