/*
 * Synthetic GPX generation for tests. Tracks run due north from a base
 * coordinate; 1 degree latitude ≈ 111,320 m, so meters -> degrees is exact
 * enough for fixtures.
 */

// Must match haversine with R = 6371 km (R * π/180), or fixture distances
// come out ~0.1% short and "exactly 5 km" fixtures fail 5k-effort checks.
const M_PER_DEG_LAT = 111194.9266;

/**
 * plan: array of phases { dur (s), v (m/s), hr?, noEle?, noTime?, gapBefore? (s) }
 * Returns { xml, points } — points also returned raw for direct derive tests.
 */
export function genTrack(plan, opts = {}) {
  const start = opts.start ?? Date.parse('2026-06-01T06:10:00Z');
  const dt = opts.dt ?? 1;
  let lat = opts.lat ?? 40.0;
  const lon = opts.lon ?? -105.3;
  let t = start;
  let ele = opts.ele ?? 1600;
  const points = [];
  for (const phase of plan) {
    if (phase.gapBefore) t += phase.gapBefore * 1000;
    const steps = Math.round(phase.dur / dt);
    for (let i = 0; i < steps; i++) {
      lat += (phase.v * dt) / M_PER_DEG_LAT;
      t += dt * 1000;
      if (phase.slope) ele += phase.slope * phase.v * dt;
      points.push({
        lat,
        lon,
        ele: phase.noEle ? null : ele,
        t: phase.noTime ? null : t,
        hr: phase.hr ?? null,
        cad: null,
      });
    }
  }
  return { points, xml: toGPX(points, opts) };
}

export function toGPX(points, opts = {}) {
  const pts = points
    .map((p) => {
      const kids = [
        p.ele !== null && p.ele !== undefined ? `<ele>${p.ele.toFixed(1)}</ele>` : '',
        p.t !== null && p.t !== undefined ? `<time>${new Date(p.t).toISOString()}</time>` : '',
        p.hr !== null && p.hr !== undefined
          ? `<extensions><ns3:TrackPointExtension><ns3:hr>${p.hr}</ns3:hr></ns3:TrackPointExtension></extensions>`
          : '',
      ].join('');
      return `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">${kids}</trkpt>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:ns3="http://www.garmin.com/xmlschemas/TrackPointExtension/v1" creator="TestWatch" version="1.1">
<metadata><time>${new Date(points.find((p) => p.t)?.t ?? 0).toISOString()}</time></metadata>
<trk><name>${opts.name ?? 'Test Run'}</name><type>running</type>
<trkseg>
${pts}
</trkseg></trk></gpx>`;
}

/** Steady 5 km in 30 min (2.78 m/s ≈ 6:00/km), hr 140. */
export function steadyRun() {
  return genTrack([{ dur: 1800, v: 2.78, hr: 140 }]);
}

/** 10 min warmup, 6 × (3 min @ 4.4 m/s + 2 min jog @ 2.2), 8 min cooldown. */
export function intervalRun() {
  const plan = [{ dur: 600, v: 2.7, hr: 130 }];
  for (let i = 0; i < 6; i++) {
    plan.push({ dur: 180, v: 4.4, hr: 172 });
    plan.push({ dur: 120, v: 2.2, hr: 145 });
  }
  plan.push({ dur: 480, v: 2.7, hr: 135 });
  return genTrack(plan);
}

/** 15 min easy, 20 min @ threshold, 10 min easy. */
export function tempoRun() {
  return genTrack([
    { dur: 900, v: 2.8, hr: 138 },
    { dur: 1200, v: 3.9, hr: 165 },
    { dur: 600, v: 2.8, hr: 140 },
  ]);
}

/** 10 min run, 5 min stop (watch pause: single big time gap), 10 min run. */
export function pausedRun() {
  return genTrack([
    { dur: 600, v: 3.0, hr: 145 },
    { dur: 600, v: 3.0, hr: 145, gapBefore: 300 },
  ]);
}
