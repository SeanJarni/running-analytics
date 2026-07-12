/*
 * Best efforts: fastest window covering each target distance anywhere inside
 * an activity, found with a two-pointer sweep over the full-resolution
 * cumulative arrays (O(n) per target). Boundary times are linearly
 * interpolated so a 5k found mid-run isn't quantized to GPS point spacing.
 *
 * Times are elapsed (wall-clock) across the window — standing at a traffic
 * light mid-window counts against you, same as it would in a race. See
 * LIMITATIONS.md.
 */

export const EFFORT_TARGETS = [
  { key: 'mi1', label: '1 mi', meters: 1609.344 },
  { key: 'k5', label: '5 km', meters: 5000 },
  { key: 'k10', label: '10 km', meters: 10000 },
  { key: 'half', label: 'Half', meters: 21097.5 },
];

/**
 * cum: { t: Float64Array (sec), d: Float64Array (m) } from deriveActivity.
 * Returns { mi1: sec|null, k5: ..., k10: ..., half: ... }
 */
export function bestEfforts(cum) {
  const { t, d } = cum;
  const n = t.length;
  const out = {};
  for (const { key, meters } of EFFORT_TARGETS) {
    if (d[n - 1] < meters) {
      out[key] = null;
      continue;
    }
    let best = Infinity;
    let j = 0;
    for (let i = 0; i < n; i++) {
      while (j < n && d[j] - d[i] < meters) j++;
      if (j >= n) break;
      // interpolate the exact time the window reaches `meters` from i
      const over = d[j] - d[i] - meters;
      const segD = d[j] - d[j - 1];
      const segT = t[j] - t[j - 1];
      const tEnd = segD > 0 ? t[j] - segT * (over / segD) : t[j];
      const dt = tEnd - t[i];
      if (dt < best) best = dt;
    }
    out[key] = Number.isFinite(best) ? best : null;
  }
  return out;
}
