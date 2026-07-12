import React from 'react';

/*
 * Zone palette: viridis samples Z1→Z5. Viridis is perceptually uniform and
 * monotonic in luminance, so intensity ordering survives red-green color
 * blindness AND grayscale. Decoration gets none of these colors.
 */
export const ZONE_COLORS = {
  1: 'var(--z1)',
  2: 'var(--z2)',
  3: 'var(--z3)',
  4: 'var(--z4)',
  5: 'var(--z5)',
};
export const ZONE_NAMES = {
  1: 'recovery',
  2: 'easy',
  3: 'steady',
  4: 'threshold',
  5: 'vo2',
};

export const CLASSIFICATIONS = ['easy', 'long', 'tempo', 'intervals', 'race'];

export function Chip({ kind, children }) {
  return <span className={`chip ${kind ?? ''}`}>{children}</span>;
}

export function Stat({ value, label, unit }) {
  return (
    <div>
      <div className="bignum">
        {value}
        {unit ? <span className="dim" style={{ fontSize: 14 }}> {unit}</span> : null}
      </div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function ZoneLegend() {
  return (
    <div className="zone-legend">
      {[1, 2, 3, 4, 5].map((z) => (
        <span className="z" key={z}>
          <span className="swatch" style={{ background: ZONE_COLORS[z] }} />
          Z{z} {ZONE_NAMES[z]}
        </span>
      ))}
    </div>
  );
}

export function Modal({ onClose, children, label }) {
  return (
    <div
      className="modal-scrim"
      onClick={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>
  );
}
