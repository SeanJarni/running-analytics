/*
 * Training-load math.
 *
 * ACWR uses true rolling windows over days, NOT calendar weeks:
 *   acute(d)   = total distance in the 7 days ending on d (inclusive)
 *   chronic(d) = total distance in the 28 days ending on d, divided by 4
 *   ratio      = acute / chronic
 * The ratio is suppressed (null) until there are >= 21 days of history,
 * because a near-empty chronic window makes every early run look like a
 * dangerous spike. Flag thresholds: sweet spot 0.8–1.3, caution 1.3–1.5,
 * danger > 1.5 (Gabbett 2016).
 *
 * Load is distance-based. Duration- or HR-weighted load (TRIMP) would be
 * better science but requires HR on every run; see LIMITATIONS.md.
 */

const DAY = 86400000;

// Local-midnight day index for an epoch-ms timestamp.
export function dayIndex(ms) {
  const d = new Date(ms);
  return Math.floor(
    (d.getTime() - d.getTimezoneOffset() * 60000) / DAY
  );
}

export function dayIndexToDate(idx) {
  const utcMidnight = new Date(idx * DAY);
  return new Date(
    utcMidnight.getUTCFullYear(),
    utcMidnight.getUTCMonth(),
    utcMidnight.getUTCDate()
  );
}

/** Map of dayIndex -> meters, from activity summaries. */
export function dailyLoads(activities) {
  const loads = new Map();
  for (const a of activities) {
    if (a.startTime === null || a.startTime === undefined) continue;
    const k = dayIndex(a.startTime);
    loads.set(k, (loads.get(k) ?? 0) + a.distance);
  }
  return loads;
}

/**
 * Rolling ACWR series, one entry per day from first activity to `endMs`
 * (default: today). ratio is null until 21 days of history exist.
 */
export function acwrSeries(activities, endMs = Date.now()) {
  const loads = dailyLoads(activities);
  if (loads.size === 0) return [];
  const first = Math.min(...loads.keys());
  const last = Math.max(dayIndex(endMs), Math.max(...loads.keys()));
  const out = [];
  for (let day = first; day <= last; day++) {
    let acute = 0;
    let chronicSum = 0;
    for (let k = 0; k < 28; k++) {
      const v = loads.get(day - k) ?? 0;
      chronicSum += v;
      if (k < 7) acute += v;
    }
    const chronic = chronicSum / 4;
    const history = day - first + 1;
    const ratio = history >= 21 && chronic > 0 ? acute / chronic : null;
    out.push({ day, acute, chronic, ratio });
  }
  return out;
}

export function acwrStatus(ratio) {
  if (ratio === null || ratio === undefined) return { key: 'na', label: 'insufficient history' };
  if (ratio > 1.5) return { key: 'danger', label: 'injury-risk zone' };
  if (ratio > 1.3) return { key: 'caution', label: 'ramping fast' };
  if (ratio < 0.8) return { key: 'low', label: 'detraining' };
  return { key: 'ok', label: 'sweet spot' };
}

/**
 * Weekly mileage (Monday-based weeks) with a rolling 4-week average that
 * includes the week itself and the 3 prior weeks.
 */
export function weeklySeries(activities, endMs = Date.now()) {
  const loads = dailyLoads(activities);
  if (loads.size === 0) return [];
  const weekOf = (day) => day - ((((day + 3) % 7) + 7) % 7); // day 0 = Thu → Monday alignment
  const weeks = new Map();
  for (const [day, m] of loads) {
    const w = weekOf(day);
    weeks.set(w, (weeks.get(w) ?? 0) + m);
  }
  const first = Math.min(...weeks.keys());
  const last = Math.max(weekOf(dayIndex(endMs)), Math.max(...weeks.keys()));
  const out = [];
  for (let w = first; w <= last; w += 7) {
    const meters = weeks.get(w) ?? 0;
    let sum = 0, cnt = 0;
    for (let k = 0; k < 4; k++) {
      const prev = weeks.get(w - k * 7);
      if (w - k * 7 >= first) {
        sum += prev ?? 0;
        cnt++;
      }
    }
    out.push({ weekStart: w, meters, avg4: cnt > 0 ? sum / cnt : null });
  }
  return out;
}

/**
 * Pace-at-effort: for each activity with an HR profile, the grade-adjusted
 * speed accumulated in the given HR band. Only activities with >= 10 min in
 * band count. Returns points plus a least-squares trend over time.
 */
export function paceAtEffort(activities, [hrLo, hrHi]) {
  const pts = [];
  for (const a of activities) {
    const prof = a.hrProfile;
    if (!prof || a.startTime === null) continue;
    let sec = 0, eqDist = 0;
    for (const [k, b] of Object.entries(prof.buckets)) {
      const lo = Number(k);
      const hi = lo + prof.bucketSize;
      if (hi <= hrLo || lo > hrHi) continue; // bucket outside band
      sec += b.sec;
      eqDist += b.eqDist;
    }
    if (sec >= 600 && eqDist > 0) {
      pts.push({ t: a.startTime, v: eqDist / sec, id: a.id });
    }
  }
  pts.sort((x, y) => x.t - y.t);
  let trend = null;
  if (pts.length >= 3) {
    // least squares on (days since first, v)
    const t0 = pts[0].t;
    const xs = pts.map((p) => (p.t - t0) / DAY);
    const ys = pts.map((p) => p.v);
    const nP = xs.length;
    const mx = xs.reduce((s, x) => s + x, 0) / nP;
    const my = ys.reduce((s, y) => s + y, 0) / nP;
    let num = 0, den = 0;
    for (let i = 0; i < nP; i++) {
      num += (xs[i] - mx) * (ys[i] - my);
      den += (xs[i] - mx) ** 2;
    }
    if (den > 0) {
      const slope = num / den; // m/s per day
      trend = { slope, intercept: my - slope * mx, t0 };
    }
  }
  return { points: pts, trend };
}
