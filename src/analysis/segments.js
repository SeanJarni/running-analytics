/*
 * Structured-workout segmentation.
 *
 * Algorithm: recursive binary segmentation (a change-point method) on the
 * grade-adjusted speed series, smoothed over ~30 s.
 *   1. Smooth vGap so GPS jitter doesn't read as pace shifts.
 *   2. Recursively find the split point that minimizes within-segment
 *      sum-of-squared-error; accept a split only when the two halves' mean
 *      speeds differ by max(0.15 m/s, 7% of activity mean) AND both halves
 *      last >= 40 s. Watch laps are deliberately ignored (§6 of the brief).
 *   3. Merge pass: adjacent segments whose means re-converged get merged.
 *   4. Label segments relative to the duration-weighted median speed:
 *      work (>= +8%), then non-work runs become warmup (leading), cooldown
 *      (trailing), recovery (between work), steady (everything else).
 *
 * Thresholds (40 s min segment, 8% work threshold, 7% split threshold) were
 * tuned on synthetic interval/tempo/steady fixtures in test/ — see
 * ASSUMPTIONS.md for the reasoning.
 */

const MIN_SEG_SEC = 40;
const SPLIT_DIFF_FRAC = 0.07; // fraction of activity mean speed
const SPLIT_DIFF_MIN = 0.15; // m/s
const WORK_FRAC = 1.08; // segment is "work" at >= 108% of weighted median
const RECOVERY_FRAC = 0.95;

function smooth(values, times, winSec) {
  const out = new Array(values.length);
  let j0 = 0, j1 = 0;
  for (let i = 0; i < values.length; i++) {
    while (times[i] - times[j0] > winSec / 2) j0++;
    while (j1 < values.length - 1 && times[j1 + 1] - times[i] <= winSec / 2) j1++;
    let s = 0;
    for (let j = j0; j <= j1; j++) s += values[j];
    out[i] = s / (j1 - j0 + 1);
  }
  return out;
}

export function detectSegments(samples, opts = {}) {
  if (samples.length < 8) {
    return samples.length >= 2 ? [makeSegment(samples, 0, samples.length - 1, 'steady')] : [];
  }
  const times = samples.map((s) => s.t);
  const v = smooth(samples.map((s) => s.vGap), times, opts.smoothSec ?? 30);
  const nMax = v.length;

  // Prefix sums for O(1) segment statistics.
  const P = new Float64Array(nMax + 1);
  const P2 = new Float64Array(nMax + 1);
  for (let i = 0; i < nMax; i++) {
    P[i + 1] = P[i] + v[i];
    P2[i + 1] = P2[i] + v[i] * v[i];
  }
  const mean = (a, b) => (P[b + 1] - P[a]) / (b + 1 - a); // inclusive [a,b]
  const sse = (a, b) => {
    const m = mean(a, b);
    return P2[b + 1] - P2[a] - m * m * (b + 1 - a);
  };
  const overallMean = mean(0, nMax - 1);
  const diffThreshold = Math.max(SPLIT_DIFF_MIN, SPLIT_DIFF_FRAC * overallMean);

  // Minimum segment length in samples, derived from time spacing.
  const spacing = (times[nMax - 1] - times[0]) / (nMax - 1) || 1;
  const minLen = Math.max(3, Math.round(MIN_SEG_SEC / spacing));

  const bounds = []; // segment boundaries as inclusive [a, b] index pairs
  const splitRec = (a, b) => {
    if (b - a + 1 < 2 * minLen) {
      bounds.push([a, b]);
      return;
    }
    let bestI = -1;
    let bestCost = Infinity;
    for (let i = a + minLen; i <= b - minLen + 1; i++) {
      const c = sse(a, i - 1) + sse(i, b);
      if (c < bestCost) {
        bestCost = c;
        bestI = i;
      }
    }
    const gainOK = bestI >= 0 &&
      Math.abs(mean(a, bestI - 1) - mean(bestI, b)) >= diffThreshold;
    if (gainOK) {
      splitRec(a, bestI - 1);
      splitRec(bestI, b);
    } else {
      bounds.push([a, b]);
    }
  };
  splitRec(0, nMax - 1);
  bounds.sort((x, y) => x[0] - y[0]);

  // Merge pass, iterated to a fixed point. Two rules:
  //  a) Transition slivers: smoothing turns each pace change into a ~30 s
  //     ramp, and binary segmentation gives the ramp its own segment. A
  //     short segment whose mean lies strictly between its neighbors' means
  //     is such a ramp — absorb it into the closer-mean neighbor.
  //  b) Adjacent segments whose means re-converged get merged, with a
  //     relative threshold so 4.1 vs 4.4 m/s (same rep) merges while
  //     2.7 vs 2.2 (easy vs recovery jog) does not.
  const mergeThresh = (m1, m2) =>
    Math.max(SPLIT_DIFF_MIN, 0.12 * Math.min(m1, m2));
  let changed = true;
  while (changed && bounds.length > 1) {
    changed = false;
    for (let i = 1; i < bounds.length - 1; i++) {
      const dur = times[bounds[i][1]] - times[bounds[i][0]];
      if (dur >= 60) continue;
      const m = mean(bounds[i][0], bounds[i][1]);
      const mp = mean(bounds[i - 1][0], bounds[i - 1][1]);
      const mn = mean(bounds[i + 1][0], bounds[i + 1][1]);
      if (m > Math.min(mp, mn) && m < Math.max(mp, mn)) {
        if (Math.abs(m - mp) <= Math.abs(m - mn)) bounds[i - 1][1] = bounds[i][1];
        else bounds[i + 1][0] = bounds[i][0];
        bounds.splice(i, 1);
        changed = true;
        break;
      }
    }
    if (changed) continue;
    for (let i = 0; i < bounds.length - 1; i++) {
      const m1 = mean(bounds[i][0], bounds[i][1]);
      const m2 = mean(bounds[i + 1][0], bounds[i + 1][1]);
      if (Math.abs(m1 - m2) < mergeThresh(m1, m2)) {
        bounds[i][1] = bounds[i + 1][1];
        bounds.splice(i + 1, 1);
        changed = true;
        break;
      }
    }
  }

  // Build segment objects.
  const segs = bounds.map(([a, b]) => makeSegment(samples, a, b, null));

  // The activity's "home" (easy) pace: the duration-weighted 40th
  // percentile of segment speeds. A plain median fails on 50/50 runs —
  // 25 min tempo inside 25 min of easy running puts the median ON the
  // tempo pace, and nothing registers as work.
  const med = weightedPercentile(segs.map((s) => [s.vGap, s.dur]), 0.4);

  // Label: work first, then position-based labels for the rest.
  for (const s of segs) {
    s.label = s.vGap >= med * WORK_FRAC ? 'work' : null;
  }
  const hasWork = segs.some((s) => s.label === 'work');
  const firstWork = segs.findIndex((s) => s.label === 'work');
  const lastWork = segs.length - 1 - [...segs].reverse().findIndex((s) => s.label === 'work');
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s.label === 'work') continue;
    if (!hasWork) {
      s.label = 'steady';
    } else if (i < firstWork) {
      s.label = 'warmup';
    } else if (i > lastWork) {
      s.label = 'cooldown';
    } else {
      s.label = s.vGap <= med * RECOVERY_FRAC ? 'recovery' : 'steady';
    }
  }
  return segs;
}

function makeSegment(samples, a, b, label) {
  const s0 = samples[a];
  const s1 = samples[b];
  const dur = s1.t - s0.t;
  const dist = s1.d - s0.d;
  let hrSum = 0, hrN = 0, vGapSum = 0, vSum = 0;
  for (let i = a; i <= b; i++) {
    vGapSum += samples[i].vGap;
    vSum += samples[i].v;
    if (samples[i].hr !== null) {
      hrSum += samples[i].hr;
      hrN++;
    }
  }
  const cnt = b - a + 1;
  return {
    i0: a,
    i1: b,
    t0: s0.t,
    t1: s1.t,
    d0: s0.d,
    d1: s1.d,
    dur,
    dist,
    v: dur > 0 ? dist / dur : vSum / cnt,
    vGap: vGapSum / cnt,
    hr: hrN > 0 ? Math.round(hrSum / hrN) : null,
    label,
  };
}

function weightedPercentile(pairs, q) {
  const sorted = [...pairs].sort((x, y) => x[0] - y[0]);
  const total = sorted.reduce((s, p) => s + p[1], 0);
  let acc = 0;
  for (const [val, w] of sorted) {
    acc += w;
    if (acc >= total * q) return val;
  }
  return sorted.length ? sorted[sorted.length - 1][0] : 0;
}

/*
 * Intensity zones, as a fraction of threshold speed (vT):
 *   Z1 recovery  < 70%       Z2 easy 70–84%      Z3 steady 84–94%
 *   Z4 threshold 94–104%     Z5 vo2  > 104%
 * When the user hasn't set a threshold pace, vT is estimated as 120% of the
 * activity's "home" (40th-percentile) grade-adjusted speed — crude, but it
 * keeps zone colors meaningful within a single run. See ASSUMPTIONS.md.
 */
export function zoneFor(vGap, vT) {
  const r = vGap / vT;
  if (r < 0.7) return 1;
  if (r < 0.84) return 2;
  if (r < 0.94) return 3;
  if (r < 1.04) return 4;
  return 5;
}

export function estimateVT(segments) {
  const home = weightedPercentile(segments.map((s) => [s.vGap, s.dur]), 0.4);
  return home * 1.2;
}

export function assignZones(segments, vT) {
  const t = vT || estimateVT(segments);
  for (const s of segments) s.zone = zoneFor(s.vGap, t);
  return segments;
}

/*
 * Whole-activity classification.
 *   intervals — >= 3 work segments separated by recovery
 *   tempo     — a sustained work block >= 10 min (but not most of the run)
 *   race      — >= 85% of duration at Z4+ and >= 12 min (hard wire-to-wire)
 *   long      — >= 90 min moving or >= 21 km (only if not one of the above)
 *   easy      — everything else
 */
export function classifyActivity(segments, movingTime, distance) {
  const total = segments.reduce((s, x) => s + x.dur, 0) || 1;
  const work = segments.filter((s) => s.label === 'work');
  const workDur = work.reduce((s, x) => s + x.dur, 0);
  const z4Dur = segments
    .filter((s) => s.zone >= 4)
    .reduce((s, x) => s + x.dur, 0);

  if (z4Dur / total >= 0.85 && total >= 12 * 60) return 'race';
  if (work.length >= 3) return 'intervals';
  const maxWork = work.reduce((m, s) => Math.max(m, s.dur), 0);
  if (maxWork >= 10 * 60 && workDur / total <= 0.75) return 'tempo';
  if ((movingTime ?? 0) >= 90 * 60 || distance >= 21000) return 'long';
  return 'easy';
}
