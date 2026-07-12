import React, { useState } from 'react';
import { useStore } from '../store.jsx';
import { fmtPace, parsePace } from '../util/format.js';

export default function SettingsPage() {
  const { settings, saveSettings, reprocessAll, activities } = useStore();
  const [form, setForm] = useState(() => ({
    units: settings.units,
    speedFloor: settings.speedFloor,
    pauseGap: settings.pauseGap,
    hrLo: settings.hrLo,
    hrHi: settings.hrHi,
    thresholdPace: settings.thresholdSpeed
      ? fmtPace(settings.thresholdSpeed, settings.units)
      : '',
  }));
  const [saved, setSaved] = useState(false);
  const [reproc, setReproc] = useState(null); // {done, total}
  const set = (k) => (e) => {
    setSaved(false);
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  const derivedChanged = (next) =>
    next.speedFloor !== settings.speedFloor ||
    next.pauseGap !== settings.pauseGap ||
    next.thresholdSpeed !== settings.thresholdSpeed;

  const save = async () => {
    const thresholdSpeed = form.thresholdPace ? parsePace(form.thresholdPace, form.units) : null;
    const next = {
      units: form.units,
      speedFloor: Math.min(2, Math.max(0.1, parseFloat(form.speedFloor) || 0.6)),
      pauseGap: Math.min(300, Math.max(5, parseFloat(form.pauseGap) || 30)),
      hrLo: Math.round(Math.min(220, Math.max(60, parseFloat(form.hrLo) || 130))),
      hrHi: Math.round(Math.min(230, Math.max(65, parseFloat(form.hrHi) || 150))),
      thresholdSpeed,
    };
    if (next.hrHi <= next.hrLo) next.hrHi = next.hrLo + 10;
    const needReprocess = derivedChanged(next) && activities.length > 0;
    await saveSettings(next);
    setSaved(true);
    if (needReprocess) {
      setReproc({ done: 0, total: activities.length });
      await reprocessAll(next, (done, total) => setReproc({ done, total }));
      setReproc(null);
    }
  };

  return (
    <div style={{ maxWidth: 560 }}>
      <section className="panel">
        <h2>Display</h2>
        <label className="field" style={{ maxWidth: 160 }}>units
          <select value={form.units} onChange={set('units')}>
            <option value="mi">miles</option>
            <option value="km">kilometers</option>
          </select>
        </label>
      </section>

      <section className="panel">
        <h2>Moving-time detection</h2>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label className="field">speed floor (m/s)
            <input type="number" step="0.1" min="0.1" max="2" inputMode="decimal"
              value={form.speedFloor} onChange={set('speedFloor')} style={{ width: 90 }} />
          </label>
          <label className="field">pause gap (s)
            <input type="number" step="5" min="5" max="300" inputMode="numeric"
              value={form.pauseGap} onChange={set('pauseGap')} style={{ width: 90 }} />
          </label>
        </div>
        <p className="tiny faint" style={{ margin: '8px 0 0' }}>
          Deltas slower than the floor don't count as moving; gaps longer than the
          pause gap are treated as the watch being paused.
        </p>
      </section>

      <section className="panel">
        <h2>Effort tracking</h2>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label className="field">HR band low
            <input type="number" min="60" max="220" inputMode="numeric"
              value={form.hrLo} onChange={set('hrLo')} style={{ width: 80 }} />
          </label>
          <label className="field">HR band high
            <input type="number" min="65" max="230" inputMode="numeric"
              value={form.hrHi} onChange={set('hrHi')} style={{ width: 80 }} />
          </label>
          <label className="field">threshold pace (m:ss /{form.units})
            <input placeholder="auto" value={form.thresholdPace}
              onChange={set('thresholdPace')} style={{ width: 90 }} />
          </label>
        </div>
        <p className="tiny faint" style={{ margin: '8px 0 0' }}>
          The HR band drives the pace-at-effort trend. Threshold pace anchors the
          intensity zones; leave blank to estimate per-activity.
        </p>
      </section>

      <div className="row">
        <button className="btn primary" onClick={save} disabled={reproc !== null}>
          Save
        </button>
        {reproc && (
          <span className="small dim num">
            reprocessing {reproc.done}/{reproc.total}…
          </span>
        )}
        {saved && !reproc && <span className="small" style={{ color: 'var(--ok)' }}>saved</span>}
      </div>
      <p className="tiny faint" style={{ marginTop: 10 }}>
        Changing detection or threshold settings re-derives every stored run from
        its raw track — nothing is lost.
      </p>
    </div>
  );
}
