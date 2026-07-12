import React from 'react';
import { dayIndexToDate } from '../analysis/load.js';
import { fmtPace, metersToUnit, distUnit } from '../util/format.js';

/*
 * Hand-rolled SVG charts. Justification (§3 "charting: your choice"):
 * the signature visualization (pace ribbon) has no off-the-shelf equivalent,
 * so a chart library would only serve these three simple panels — at the
 * cost of ~100 KB in a bundle that must work offline, plus a second visual
 * language fighting the ribbon's. Three small SVG components keep the
 * styling in one system and the bundle at zero chart dependencies.
 */

const CW = 640;
const CH = 190;
const PAD = { l: 40, r: 10, t: 10, b: 24 };

// Axis labels differ per granularity: weeks label the first week of each
// month; months label each month (year shown at January); years label each bar.
function mileageLabels(series, gran) {
  const out = [];
  let lastMonth = null;
  series.forEach((s, i) => {
    const d = new Date(s.startMs);
    let text = null;
    if (gran === 'year') {
      text = String(d.getFullYear());
    } else if (gran === 'month') {
      text =
        d.getMonth() === 0
          ? String(d.getFullYear())
          : d.toLocaleDateString(undefined, { month: 'short' });
    } else {
      const m = d.toLocaleDateString(undefined, { month: 'short' });
      if (m !== lastMonth) {
        text = m;
        lastMonth = m;
      }
    }
    if (text) out.push({ i, text });
  });
  const maxLabels = 13;
  return out.length > maxLabels
    ? out.filter((_, k) => k % Math.ceil(out.length / maxLabels) === 0)
    : out;
}

function periodTitle(startMs, gran, units) {
  const d = new Date(startMs);
  const u = distUnit(units);
  if (gran === 'year') return `${d.getFullYear()}`;
  if (gran === 'month')
    return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  return `week of ${d.toLocaleDateString()}`;
}

export function MileageChart({ series, units, granularity = 'week' }) {
  if (series.length === 0) return null;
  const w = CW - PAD.l - PAD.r;
  const h = CH - PAD.t - PAD.b;
  const max = Math.max(...series.map((s) => Math.max(s.meters, s.avg ?? 0)), 1);
  const bw = Math.min(granularity === 'year' ? 44 : 26, (w / series.length) * 0.72);
  const x = (i) => PAD.l + (w * (i + 0.5)) / series.length;
  const y = (m) => PAD.t + h * (1 - m / max);
  const hasAvg = series.some((s) => s.avg != null);
  const avgPath = hasAvg
    ? series
        .map((s, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(s.avg ?? s.meters).toFixed(1)}`)
        .join(' ')
    : null;
  const maxLbl = Math.round(metersToUnit(max, units));
  const labels = mileageLabels(series, granularity);

  return (
    <svg className="chart-svg" viewBox={`0 0 ${CW} ${CH}`} role="img" aria-label={`${granularity} mileage, peak ${maxLbl} ${distUnit(units)}`}>
      <text x={PAD.l - 6} y={PAD.t + 8} textAnchor="end" fill="var(--faint)" fontSize="10" fontFamily="var(--mono)">{maxLbl}</text>
      <text x={PAD.l - 6} y={PAD.t + h} textAnchor="end" fill="var(--faint)" fontSize="10" fontFamily="var(--mono)">0</text>
      <line x1={PAD.l} y1={PAD.t + h} x2={CW - PAD.r} y2={PAD.t + h} stroke="var(--line-strong)" />
      {series.map((s, i) => (
        <rect
          key={s.startMs}
          x={x(i) - bw / 2}
          y={y(s.meters)}
          width={bw}
          height={Math.max(0, PAD.t + h - y(s.meters))}
          fill="var(--z2)"
        >
          <title>{`${periodTitle(s.startMs, granularity, units)}: ${metersToUnit(s.meters, units).toFixed(1)} ${distUnit(units)}`}</title>
        </rect>
      ))}
      {avgPath && <path d={avgPath} fill="none" stroke="var(--accent)" strokeWidth="1.8" />}
      {labels.map(({ i, text }) => (
        <text key={i} x={x(i)} y={CH - 8} textAnchor="middle" fill="var(--faint)" fontSize="10">{text}</text>
      ))}
    </svg>
  );
}

export function AcwrChart({ series }) {
  const pts = series.filter((p) => p.ratio !== null);
  if (pts.length < 2) return <p className="dim small">Needs ≥3 weeks of history.</p>;
  const w = CW - PAD.l - PAD.r;
  const h = CH - PAD.t - PAD.b;
  const d0 = series[0].day;
  const span = Math.max(1, series[series.length - 1].day - d0);
  const maxR = Math.max(2, ...pts.map((p) => p.ratio)) * 1.05;
  const x = (day) => PAD.l + (w * (day - d0)) / span;
  const y = (r) => PAD.t + h * (1 - r / maxR);
  const path = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.day).toFixed(1)},${y(p.ratio).toFixed(1)}`)
    .join(' ');
  const labels = [];
  let lastMonth = null;
  for (const p of series) {
    const m = dayIndexToDate(p.day).toLocaleDateString(undefined, { month: 'short' });
    if (m !== lastMonth) {
      labels.push({ day: p.day, m });
      lastMonth = m;
    }
  }
  const thinned = labels.length > 7 ? labels.filter((_, k) => k % 2 === 0) : labels;

  return (
    <svg className="chart-svg" viewBox={`0 0 ${CW} ${CH}`} role="img" aria-label="Acute to chronic workload ratio over time">
      {/* sweet spot band */}
      <rect x={PAD.l} y={y(1.3)} width={w} height={y(0.8) - y(1.3)} fill="var(--ok)" opacity="0.10" />
      <line x1={PAD.l} y1={y(1.5)} x2={CW - PAD.r} y2={y(1.5)} stroke="var(--danger)" strokeDasharray="4 3" strokeWidth="1" />
      <text x={CW - PAD.r} y={y(1.5) - 4} textAnchor="end" fill="var(--danger)" fontSize="10" fontFamily="var(--mono)">1.5</text>
      {[0.8, 1.0, 1.3].map((r) => (
        <text key={r} x={PAD.l - 6} y={y(r) + 3} textAnchor="end" fill="var(--faint)" fontSize="10" fontFamily="var(--mono)">{r.toFixed(1)}</text>
      ))}
      <line x1={PAD.l} y1={PAD.t + h} x2={CW - PAD.r} y2={PAD.t + h} stroke="var(--line-strong)" />
      <path d={path} fill="none" stroke="var(--text)" strokeWidth="1.6" />
      {thinned.map(({ day, m }) => (
        <text key={day} x={x(day)} y={CH - 8} textAnchor="middle" fill="var(--faint)" fontSize="10">{m}</text>
      ))}
    </svg>
  );
}

export function EffortChart({ points, trend, units }) {
  if (points.length < 2) {
    return (
      <p className="dim small">
        Needs runs with heart-rate data (≥10 min inside the HR band, set in Settings).
      </p>
    );
  }
  const w = CW - PAD.l - PAD.r;
  const h = CH - PAD.t - PAD.b;
  const t0 = points[0].t;
  const span = Math.max(1, points[points.length - 1].t - t0);
  const vs = points.map((p) => p.v);
  let vMin = Math.min(...vs);
  let vMax = Math.max(...vs);
  const padV = Math.max(0.05, (vMax - vMin) * 0.15);
  vMin -= padV;
  vMax += padV;
  const x = (t) => PAD.l + (w * (t - t0)) / span;
  const y = (v) => PAD.t + h * (1 - (v - vMin) / (vMax - vMin)); // faster = higher
  let trendLine = null;
  if (trend) {
    const DAY = 86400000;
    const vA = trend.intercept;
    const vB = trend.intercept + trend.slope * (span / DAY);
    trendLine = { x1: x(t0), y1: y(vA), x2: x(t0 + span), y2: y(vB) };
  }
  return (
    <svg className="chart-svg" viewBox={`0 0 ${CW} ${CH}`} role="img" aria-label="Pace at fixed heart rate over time">
      {[vMax, (vMax + vMin) / 2, vMin].map((v, i) => (
        <text key={i} x={PAD.l - 6} y={y(v) + 3} textAnchor="end" fill="var(--faint)" fontSize="10" fontFamily="var(--mono)">
          {fmtPace(v, units)}
        </text>
      ))}
      <line x1={PAD.l} y1={PAD.t + h} x2={CW - PAD.r} y2={PAD.t + h} stroke="var(--line-strong)" />
      {trendLine && (
        <line {...trendLine} stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="5 3" />
      )}
      {points.map((p) => (
        <circle key={p.id} cx={x(p.t)} cy={y(p.v)} r="3.2" fill="var(--z3)">
          <title>{`${new Date(p.t).toLocaleDateString()}: ${fmtPace(p.v, units)} /${distUnit(units)}`}</title>
        </circle>
      ))}
      <text x={PAD.l} y={CH - 8} fill="var(--faint)" fontSize="10">
        {new Date(t0).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })}
      </text>
      <text x={CW - PAD.r} y={CH - 8} textAnchor="end" fill="var(--faint)" fontSize="10">
        {new Date(t0 + span).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })}
      </text>
    </svg>
  );
}
