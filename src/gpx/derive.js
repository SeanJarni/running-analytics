/*
 * Derivations from a parsed GPX track.
 *
 * Assumptions (full list in ASSUMPTIONS.md):
 * - Timestamps must be strictly increasing; a point whose time is <= the
 *   previous kept point is a watch clock jump and is dropped.
 * - A point implying speed > maxSpeed (default 12.5 m/s, faster than a world
 *   record sprint) is a GPS glitch and is dropped.
 * - A gap between points longer than pauseGap (default 30 s) is a watch
 *   pause; it contributes zero to moving time and zero to distance
 *   (auto-pause teleports would otherwise count as distance covered).
 * - Moving time counts only deltas where speed >= speedFloor (default
 *   0.6 m/s — below a slow shuffle).
 * - Missing elevation is linearly interpolated between known values;
 *   if no point has elevation, gain/loss are null, and grade-adjusted pace
 *   degrades to raw pace.
 * - Elevation gain/loss uses a 5-point moving average plus 2 m hysteresis,
 *   otherwise barometric noise inflates gain enormously.
 * - Grade-adjusted pace uses the Minetti (2002) energy-cost polynomial
 *   normalized to flat running, grade clamped to ±30%.
 */

const R_EARTH = 6371000;

export const DERIVE_DEFAULTS = {
  speedFloor: 0.6, // m/s
  maxSpeed: 12.5, // m/s
  pauseGap: 30, // s
};

export function haversine(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Minetti (2002) metabolic cost of running C(i) in J/kg/m, normalized so
// flat = 1. Input is grade as a fraction (0.05 = 5%).
export function gradeFactor(g) {
  if (!Number.isFinite(g)) return 1;
  g = Math.max(-0.3, Math.min(0.3, g));
  const c = ((((155.4 * g - 30.4) * g - 43.3) * g + 46.3) * g + 19.5) * g + 3.6;
  return Math.max(0.2, c / 3.6);
}

function movingAverage(arr, w) {
  const out = new Array(arr.length);
  const half = Math.floor(w / 2);
  for (let i = 0; i < arr.length; i++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(arr.length - 1, i + half); j++) {
      s += arr[j];
      n++;
    }
    out[i] = s / n;
  }
  return out;
}

/**
 * Clean a raw point array and compute everything the app stores.
 * Returns null-safe summary + per-second-ish sample series.
 */
export function deriveActivity(rawPoints, opts = {}) {
  const { speedFloor, maxSpeed, pauseGap } = { ...DERIVE_DEFAULTS, ...opts };

  // --- 1. Clean: require time, strictly increasing, no teleports. ---------
  const timed = rawPoints.filter((p) => p.t !== null);
  const timeless = timed.length < 2;
  const pts = [];
  let clockJumps = 0;
  let glitches = 0;
  const source = timeless ? rawPoints : timed;
  for (const p of source) {
    const prev = pts[pts.length - 1];
    if (prev && !timeless) {
      const dt = (p.t - prev.t) / 1000;
      if (dt <= 0) {
        clockJumps++;
        continue;
      }
      const d = haversine(prev.lat, prev.lon, p.lat, p.lon);
      if (d / dt > maxSpeed && dt <= pauseGap) {
        glitches++;
        continue;
      }
    }
    pts.push(p);
  }
  if (pts.length < 2) return null;

  const n = pts.length;
  const t0 = timeless ? 0 : pts[0].t;

  // --- 2. Cumulative time/distance arrays. --------------------------------
  const t = new Float64Array(n); // seconds since start
  const d = new Float64Array(n); // cumulative meters
  for (let i = 1; i < n; i++) {
    t[i] = timeless ? i : (pts[i].t - t0) / 1000;
    const dt = t[i] - t[i - 1];
    let step = haversine(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
    // A long gap is a watch pause; movement across it is not running.
    if (!timeless && dt > pauseGap) step = 0;
    d[i] = d[i - 1] + step;
  }
  const distance = d[n - 1];
  const elapsed = timeless ? null : t[n - 1];

  // --- 3. Moving time. -----------------------------------------------------
  let movingTime = null;
  if (!timeless) {
    movingTime = 0;
    for (let i = 1; i < n; i++) {
      const dt = t[i] - t[i - 1];
      if (dt > pauseGap) continue;
      if ((d[i] - d[i - 1]) / dt >= speedFloor) movingTime += dt;
    }
  }

  // --- 4. Elevation: interpolate gaps, smooth, hysteresis gain/loss. ------
  let ele = pts.map((p) => p.ele);
  const known = ele.map((e, i) => (e !== null ? i : -1)).filter((i) => i >= 0);
  let elevGain = null;
  let elevLoss = null;
  let smoothEle = null;
  if (known.length >= 2) {
    // extend edges, interpolate interior
    for (let i = 0; i < known[0]; i++) ele[i] = ele[known[0]];
    for (let i = known[known.length - 1] + 1; i < n; i++) ele[i] = ele[known[known.length - 1]];
    for (let k = 0; k < known.length - 1; k++) {
      const a = known[k], b = known[k + 1];
      for (let i = a + 1; i < b; i++) {
        ele[i] = ele[a] + ((ele[b] - ele[a]) * (i - a)) / (b - a);
      }
    }
    smoothEle = movingAverage(ele, 5);
    elevGain = 0;
    elevLoss = 0;
    let ref = smoothEle[0];
    for (let i = 1; i < n; i++) {
      const diff = smoothEle[i] - ref;
      if (diff >= 2) {
        elevGain += diff;
        ref = smoothEle[i];
      } else if (diff <= -2) {
        elevLoss -= diff;
        ref = smoothEle[i];
      }
    }
  }

  // --- 5. Sample series: windowed speed, grade, GAP speed, HR. ------------
  // Speed at each point over a centered ±10 s window (kills GPS jitter that
  // point-to-point speed would amplify), then decimated to <= 2400 samples.
  const HALF_WIN = 10; // seconds
  const samples = [];
  let eqDist = 0; // grade-adjusted equivalent flat distance
  let hrSum = 0, hrN = 0, hrMax = null;
  let j0 = 0, j1 = 0;
  const stride = Math.max(1, Math.ceil(n / 2400));
  for (let i = 0; i < n; i++) {
    // window bounds (indices into t)
    while (j0 < i && t[i] - t[j0 + 1] > HALF_WIN) j0++;
    while (j1 < n - 1 && t[j1] - t[i] < HALF_WIN) j1++;
    const dt = t[j1] - t[j0];
    const v = dt > 0 ? (d[j1] - d[j0]) / dt : 0;
    let grade = 0;
    if (smoothEle && d[j1] - d[j0] > 5) {
      grade = (smoothEle[j1] - smoothEle[j0]) / (d[j1] - d[j0]);
    }
    const vGap = v * gradeFactor(grade);
    if (i > 0) {
      const stepDt = t[i] - t[i - 1];
      if (timeless || stepDt <= pauseGap) {
        eqDist += (d[i] - d[i - 1]) * gradeFactor(grade);
      }
    }
    const hr = pts[i].hr;
    if (hr !== null && hr !== undefined) {
      hrSum += hr;
      hrN++;
      if (hrMax === null || hr > hrMax) hrMax = hr;
    }
    if (i % stride === 0 || i === n - 1) {
      samples.push({
        t: t[i],
        d: d[i],
        v,
        vGap,
        grade,
        ele: smoothEle ? smoothEle[i] : null,
        hr: hr ?? null,
        cad: pts[i].cad ?? null,
      });
    }
  }

  // --- 6. Splits (per mile and per km), interpolated crossings. -----------
  const splitsMi = timeless ? [] : computeSplits(t, d, pts, smoothEle, 1609.344);
  const splitsKm = timeless ? [] : computeSplits(t, d, pts, smoothEle, 1000);

  const avgSpeed = movingTime > 0 ? distance / movingTime : null;
  const avgGapSpeed = movingTime > 0 ? eqDist / movingTime : avgSpeed;

  return {
    startTime: timeless ? null : t0,
    distance,
    elapsed,
    movingTime,
    elevGain: elevGain === null ? null : Math.round(elevGain),
    elevLoss: elevLoss === null ? null : Math.round(elevLoss),
    avgHr: hrN > 0 ? Math.round(hrSum / hrN) : null,
    maxHr: hrMax,
    avgSpeed,
    avgGapSpeed,
    samples,
    splitsMi,
    splitsKm,
    timeless,
    cleaning: { clockJumps, glitches, kept: n, raw: rawPoints.length },
    // arrays for best-effort search at full resolution (not persisted)
    cum: { t, d },
  };
}

function computeSplits(t, d, pts, smoothEle, unit) {
  const splits = [];
  const total = d[d.length - 1];
  let i = 1;
  let prevT = t[0];
  let prevIdx = 0;
  for (let k = 1; k * unit <= total + 1; k++) {
    const target = k * unit;
    while (i < d.length && d[i] < target) i++;
    if (i >= d.length) break;
    // interpolate crossing time within segment [i-1, i]
    const segD = d[i] - d[i - 1];
    const frac = segD > 0 ? (target - d[i - 1]) / segD : 0;
    const crossT = t[i - 1] + (t[i] - t[i - 1]) * frac;
    let hrSum = 0, hrN = 0;
    for (let j = prevIdx; j <= i; j++) {
      if (pts[j].hr !== null && pts[j].hr !== undefined) {
        hrSum += pts[j].hr;
        hrN++;
      }
    }
    splits.push({
      n: k,
      sec: crossT - prevT,
      dist: unit,
      dEle: smoothEle ? Math.round(smoothEle[i] - smoothEle[prevIdx]) : null,
      avgHr: hrN > 0 ? Math.round(hrSum / hrN) : null,
    });
    prevT = crossT;
    prevIdx = i;
  }
  // trailing partial split
  const done = splits.length * unit;
  if (total - done > unit * 0.05) {
    splits.push({
      n: splits.length + 1,
      sec: t[t.length - 1] - prevT,
      dist: total - done,
      dEle: smoothEle
        ? Math.round(smoothEle[smoothEle.length - 1] - smoothEle[prevIdx])
        : null,
      avgHr: null,
      partial: true,
    });
  }
  return splits;
}

/**
 * Compact HR→pace profile so pace-at-effort can be recomputed for any HR
 * band later without reloading track data. Buckets of 5 bpm, each holding
 * total moving seconds and grade-adjusted equivalent distance.
 */
export function hrProfile(samples, pauseGap = DERIVE_DEFAULTS.pauseGap) {
  const buckets = {};
  for (let i = 1; i < samples.length; i++) {
    const s = samples[i];
    if (s.hr === null) continue;
    const dt = s.t - samples[i - 1].t;
    if (dt <= 0 || dt > pauseGap * 2) continue; // decimated stride can exceed pauseGap slightly
    if (s.v < 0.6) continue; // standing around doesn't measure fitness
    const key = Math.floor(s.hr / 5) * 5;
    const b = (buckets[key] ??= { sec: 0, eqDist: 0 });
    b.sec += dt;
    b.eqDist += s.vGap * dt;
  }
  return { bucketSize: 5, buckets };
}
