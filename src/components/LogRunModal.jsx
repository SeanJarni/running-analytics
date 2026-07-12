import React, { useState } from 'react';
import { useStore } from '../store.jsx';
import { shoeDisplayName } from '../util/shoes.js';
import { unitToMeters } from '../util/format.js';
import { parseDuration } from '../import/manual.js';
import { CLASSIFICATIONS, Modal } from './ui.jsx';

/** In-app entry for treadmill / watch-less runs. Summary-only: no ribbon. */
export default function LogRunModal({ onDone }) {
  const { shoes, settings, addManualRun } = useStore();
  const assignable = shoes.filter((s) => s.status !== 'retired');
  const today = new Date();
  const [form, setForm] = useState({
    name: '',
    date: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`,
    time: '',
    distance: '',
    units: settings.units,
    duration: '',
    type: 'easy',
    avgHr: '',
    elevGain: '',
    shoeId:
      assignable.find((s) => s.id === settings.lastShoeId)?.id ??
      assignable[0]?.id ??
      '',
    notes: '',
  });
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const dist = parseFloat(form.distance);
    if (!Number.isFinite(dist) || dist <= 0) {
      setError('Distance is required and must be positive.');
      return;
    }
    const movingSec = parseDuration(form.duration);
    if (form.duration && movingSec === null) {
      setError('Duration must look like 45:30 or 1:02:15.');
      return;
    }
    const timeStr = form.time || '12:00';
    const startTime = new Date(`${form.date}T${timeStr.padStart(5, '0')}:00`).getTime();
    if (!Number.isFinite(startTime)) {
      setError('Date is required.');
      return;
    }
    const hr = parseFloat(form.avgHr);
    const elev = parseFloat(form.elevGain);
    await addManualRun({
      name: form.name.trim() || null,
      startTime,
      distance: unitToMeters(dist, form.units),
      movingSec,
      type: form.type,
      avgHr: Number.isFinite(hr) && hr > 0 ? Math.round(hr) : null,
      elevGain: Number.isFinite(elev) ? Math.round(elev) : null,
      shoeId: form.shoeId || null,
      notes: form.notes.trim() || null,
    });
    onDone(true);
  };

  return (
    <Modal onClose={() => onDone(false)} label="Log a run">
      <form onSubmit={submit}>
        <h2>Log a run</h2>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label className="field">date
            <input type="date" required value={form.date} onChange={set('date')} />
          </label>
          <label className="field">start time
            <input type="time" value={form.time} onChange={set('time')} />
          </label>
          <label className="field">name (optional)
            <input value={form.name} onChange={set('name')} placeholder="Treadmill tempo" />
          </label>
        </div>
        <div className="row" style={{ alignItems: 'flex-end', marginTop: 10 }}>
          <label className="field">distance
            <input type="number" step="0.01" min="0.01" inputMode="decimal" required
              value={form.distance} onChange={set('distance')} style={{ width: 90 }} />
          </label>
          <label className="field">units
            <select value={form.units} onChange={set('units')}>
              <option value="mi">mi</option>
              <option value="km">km</option>
            </select>
          </label>
          <label className="field">duration (m:ss)
            <input value={form.duration} onChange={set('duration')}
              placeholder="45:30" style={{ width: 90 }} />
          </label>
          <label className="field">type
            <select value={form.type} onChange={set('type')}>
              {CLASSIFICATIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="row" style={{ alignItems: 'flex-end', marginTop: 10 }}>
          <label className="field">avg HR
            <input type="number" min="40" max="230" inputMode="numeric"
              value={form.avgHr} onChange={set('avgHr')} style={{ width: 80 }} />
          </label>
          <label className="field">climb (m)
            <input type="number" inputMode="numeric"
              value={form.elevGain} onChange={set('elevGain')} style={{ width: 80 }} />
          </label>
          <label className="field">shoe
            <select value={form.shoeId} onChange={set('shoeId')}>
              <option value="">unassigned</option>
              {assignable.map((s) => (
                <option key={s.id} value={s.id}>{shoeDisplayName(s)}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="field" style={{ marginTop: 10 }}>notes
          <textarea
            value={form.notes}
            onChange={set('notes')}
            rows={3}
            placeholder="How it felt, weather, niggles…"
            style={{
              background: 'var(--bg)',
              border: '1px solid var(--line-strong)',
              color: 'var(--text)',
              borderRadius: 3,
              padding: '6px 8px',
              font: 'inherit',
              fontSize: 13,
              resize: 'vertical',
            }}
          />
        </label>
        {error && (
          <p className="small" style={{ color: 'var(--danger)', margin: '10px 0 0' }}>{error}</p>
        )}
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn primary" type="submit">Save run</button>
          <button className="btn" type="button" onClick={() => onDone(false)}>Cancel</button>
        </div>
        <p className="tiny faint" style={{ margin: '10px 0 0' }}>
          Logged runs count toward shoe mileage and training load. Pace ribbon and
          splits need a GPX file from a watch.
        </p>
      </form>
    </Modal>
  );
}
