import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ZONE_COLORS, ZONE_NAMES } from './ui.jsx';
import { fmtDur, fmtPace, fmtDist, distUnit, MI } from '../util/format.js';

/*
 * The pace ribbon (§6). One SVG, no chart library:
 *   x — time or distance (toggle handled by parent)
 *   color — intensity zone (viridis: CVD-safe, luminance-ordered)
 *   height — grade-adjusted speed, normalized within the activity
 * Tap/click or hover a segment to pin it in the detail strip below; the
 * whole ribbon is one keyboard tab stop, arrows walk segments.
 */

const W = 1000;
const H = 150;
const AXIS = 16; // px reserved at bottom for tick marks

export default function PaceRibbon({ segments, xMode, units }) {
  const [sel, setSel] = useState(0);
  const svgRef = useRef(null);

  // Bound natively (not via React's delegated onKeyDown) so arrow keys work
  // regardless of how the event reaches the SVG element.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const n = segments.length;
    const onKey = (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        setSel((s) => Math.min(n - 1, s + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        setSel((s) => Math.max(0, s - 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setSel(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setSel(n - 1);
      }
    };
    el.addEventListener('keydown', onKey);
    return () => el.removeEventListener('keydown', onKey);
  }, [segments.length]);

  const { rects, ticks, totalX } = useMemo(() => {
    if (!segments.length) return { rects: [], ticks: [], totalX: 1 };
    const x0 = xMode === 'time' ? segments[0].t0 : segments[0].d0;
    const xEnd = xMode === 'time' ? segments[segments.length - 1].t1 : segments[segments.length - 1].d1;
    const span = Math.max(1, xEnd - x0);
    const vals = segments.map((s) => s.vGap);
    const vMin = Math.min(...vals);
    const vMax = Math.max(...vals);
    const hFor = (v) =>
      vMax > vMin ? 0.28 + 0.72 * ((v - vMin) / (vMax - vMin)) : 0.75;
    const rects = segments.map((s, i) => {
      const a = xMode === 'time' ? s.t0 : s.d0;
      const b = xMode === 'time' ? s.t1 : s.d1;
      const h = hFor(s.vGap) * (H - AXIS - 6);
      return {
        i,
        x: ((a - x0) / span) * W,
        w: Math.max(1.5, ((b - a) / span) * W),
        y: H - AXIS - h,
        h,
        fill: ZONE_COLORS[s.zone] ?? ZONE_COLORS[3],
      };
    });
    // ticks: whole mi/km in distance mode; 5/10/30-min in time mode
    const ticks = [];
    if (xMode === 'dist') {
      const unit = units === 'km' ? 1000 : MI;
      for (let k = 1; k * unit < span; k++) {
        ticks.push({ x: ((k * unit) / span) * W, label: String(k) });
      }
    } else {
      const step = span > 7200 ? 1800 : span > 2400 ? 600 : 300;
      for (let k = 1; k * step < span; k++) {
        ticks.push({ x: ((k * step) / span) * W, label: `${(k * step) / 60}m` });
      }
    }
    // thin ticks if crowded
    const maxTicks = 24;
    const shown =
      ticks.length > maxTicks
        ? ticks.filter((_, i) => i % Math.ceil(ticks.length / maxTicks) === 0)
        : ticks;
    return { rects, ticks: shown, totalX: span };
  }, [segments, xMode, units]);

  if (!segments.length) {
    return <p className="dim small">Not enough data to segment this run.</p>;
  }

  const seg = segments[Math.min(sel, segments.length - 1)];

  return (
    <div className="ribbon-wrap">
      <svg
        ref={svgRef}
        className="ribbon-svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="application"
        aria-roledescription="pace ribbon"
        aria-label={`Run segments, ${segments.length} total. Arrow keys walk segments. Selected: segment ${sel + 1}, ${seg.label}`}
        tabIndex={0}
      >
        {/* baseline */}
        <line x1="0" y1={H - AXIS} x2={W} y2={H - AXIS} stroke="var(--line-strong)" strokeWidth="1" />
        {ticks.map((t, i) => (
          <line
            key={i}
            x1={t.x}
            y1={H - AXIS}
            x2={t.x}
            y2={H - AXIS + 5}
            stroke="var(--faint)"
            strokeWidth="1"
          />
        ))}
        {rects.map((r) => (
          <rect
            key={r.i}
            className={`seg ${r.i === sel ? 'sel' : ''}`}
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.h}
            fill={r.fill}
            fillOpacity={r.i === sel ? 1 : 0.88}
            onClick={() => setSel(r.i)}
            onMouseEnter={() => setSel(r.i)}
          />
        ))}
      </svg>
      {/* tick labels live in HTML so preserveAspectRatio="none" can't distort glyphs */}
      <div style={{ position: 'relative', height: 14 }} aria-hidden="true">
        {ticks.map((t, i) => (
          <span
            key={i}
            className="tiny faint num"
            style={{
              position: 'absolute',
              left: `${(t.x / W) * 100}%`,
              transform: 'translateX(-50%)',
            }}
          >
            {t.label}
          </span>
        ))}
      </div>

      <div className="seg-detail" role="status" aria-live="polite">
        <div className="spread">
          <span>
            <span className="chip" style={{ borderColor: ZONE_COLORS[seg.zone], color: 'var(--text)' }}>
              {seg.label} · Z{seg.zone} {ZONE_NAMES[seg.zone]}
            </span>
            <span className="dim small">
              {'  '}segment {sel + 1}/{segments.length}
            </span>
          </span>
        </div>
        <div className="row num small" style={{ gap: 18, marginTop: 6 }}>
          <span title="duration">{fmtDur(seg.dur)}</span>
          <span title="distance">
            {fmtDist(seg.dist, units)} {distUnit(units)}
          </span>
          <span title="average pace">{fmtPace(seg.v, units)} /{distUnit(units)}</span>
          <span title="grade-adjusted pace" className="dim">
            GAP {fmtPace(seg.vGap, units)}
          </span>
          {seg.hr !== null && <span title="average heart rate">{seg.hr} bpm</span>}
        </div>
      </div>
    </div>
  );
}
