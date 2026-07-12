import React, { useMemo, useState } from 'react';
import { useStore, DEFAULT_SHOE_THRESHOLD_MI } from '../store.jsx';
import { shoeStats, shoeDisplayName } from '../util/shoes.js';
import { fmtDate, fmtMoney, MI } from '../util/format.js';
import { Empty, Modal } from './ui.jsx';

const BLANK = {
  brand: '',
  model: '',
  nickname: '',
  purchaseDate: '',
  price: '',
  thresholdMi: DEFAULT_SHOE_THRESHOLD_MI,
  status: 'active',
};

export function ShoeBar({ stats }) {
  const pct = Math.min(1, stats.pct);
  const cls = stats.pct >= 1 ? 'over' : stats.pct >= 0.8 ? 'warn' : '';
  return (
    <div
      className="shoe-bar-track"
      role="meter"
      aria-valuemin={0}
      aria-valuemax={stats.thresholdMi}
      aria-valuenow={Math.round(stats.miles)}
      aria-label={`${Math.round(stats.miles)} of ${stats.thresholdMi} miles`}
    >
      <div className={`shoe-bar-fill ${cls}`} style={{ width: `${pct * 100}%` }} />
    </div>
  );
}

function ShoeForm({ initial, onSave, onCancel, onDelete }) {
  const [form, setForm] = useState(() => ({
    ...BLANK,
    ...initial,
    price: initial?.price ?? '',
    purchaseDate: initial?.purchaseDate
      ? new Date(initial.purchaseDate).toISOString().slice(0, 10)
      : '',
  }));
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (e) => {
    e.preventDefault();
    onSave({
      ...initial,
      brand: form.brand.trim(),
      model: form.model.trim(),
      nickname: form.nickname.trim(),
      purchaseDate: form.purchaseDate ? Date.parse(form.purchaseDate + 'T12:00:00') : null,
      price: form.price === '' ? null : Math.max(0, parseFloat(form.price) || 0),
      thresholdMi: Math.max(1, parseFloat(form.thresholdMi) || DEFAULT_SHOE_THRESHOLD_MI),
      status: form.status,
    });
  };

  return (
    <form onSubmit={submit}>
      <h2>{initial?.id ? 'Edit shoe' : 'Add shoe'}</h2>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label className="field">brand
          <input value={form.brand} onChange={set('brand')} placeholder="Saucony" />
        </label>
        <label className="field">model
          <input value={form.model} onChange={set('model')} placeholder="Endorphin Speed 4" />
        </label>
        <label className="field">nickname
          <input value={form.nickname} onChange={set('nickname')} placeholder="racers" />
        </label>
      </div>
      <div className="row" style={{ alignItems: 'flex-end', marginTop: 10 }}>
        <label className="field">purchased
          <input type="date" value={form.purchaseDate} onChange={set('purchaseDate')} />
        </label>
        <label className="field">price ($)
          <input type="number" min="0" step="0.01" inputMode="decimal" value={form.price} onChange={set('price')} style={{ width: 90 }} />
        </label>
        <label className="field">retire at (mi)
          <input type="number" min="1" inputMode="numeric" value={form.thresholdMi} onChange={set('thresholdMi')} style={{ width: 90 }} />
        </label>
        <label className="field">status
          <select value={form.status} onChange={set('status')}>
            <option value="active">active</option>
            <option value="rotation">rotation</option>
            <option value="retired">retired</option>
          </select>
        </label>
      </div>
      <div className="spread" style={{ marginTop: 14 }}>
        <div className="row">
          <button className="btn primary" type="submit">Save</button>
          <button className="btn" type="button" onClick={onCancel}>Cancel</button>
        </div>
        {initial?.id && (
          <button className="btn danger" type="button" onClick={onDelete}>
            Delete shoe
          </button>
        )}
      </div>
      {initial?.id && (
        <p className="tiny faint" style={{ marginBottom: 0 }}>
          Deleting keeps every run — they just become unassigned.
        </p>
      )}
    </form>
  );
}

export default function ShoesPage() {
  const { shoes, activities, saveShoe, deleteShoe } = useStore();
  const [editing, setEditing] = useState(null); // null | 'new' | shoe

  const rows = useMemo(() => {
    const withStats = shoes.map((s) => ({ shoe: s, stats: shoeStats(s, activities) }));
    const active = withStats
      .filter((r) => r.shoe.status !== 'retired')
      .sort((a, b) => b.stats.pct - a.stats.pct); // closest to retirement first
    const retired = withStats
      .filter((r) => r.shoe.status === 'retired')
      .sort((a, b) => b.stats.miles - a.stats.miles);
    return { active, retired };
  }, [shoes, activities]);

  const unassignedMeters = useMemo(
    () => activities.filter((a) => !a.shoeId).reduce((s, a) => s + a.distance, 0),
    [activities]
  );

  const save = async (record) => {
    await saveShoe(
      record.status === 'retired' && !record.retiredAt
        ? { ...record, retiredAt: Date.now() }
        : record
    );
    setEditing(null);
  };

  const remove = async () => {
    if (!window.confirm(`Delete ${shoeDisplayName(editing)}? Its runs stay, unassigned.`)) return;
    await deleteShoe(editing.id);
    setEditing(null);
  };

  return (
    <>
      <div className="spread" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15, textTransform: 'none', letterSpacing: 0 }}>
          Shoes
        </h2>
        <button className="btn primary" onClick={() => setEditing('new')}>Add shoe</button>
      </div>

      {unassignedMeters > 0 && (
        <div className="panel small" style={{ borderColor: 'var(--warn)' }}>
          <span className="unassigned-dot" />
          {(unassignedMeters / MI).toFixed(1)} mi across unassigned runs isn't counted
          against any shoe. <a href="#/activities?filter=unassigned">Assign them</a>.
        </div>
      )}

      {rows.active.length === 0 && rows.retired.length === 0 && (
        <Empty>
          No shoes yet. Add your rotation, then assign runs to shoes on import.
        </Empty>
      )}

      {rows.active.map(({ shoe, stats }) => (
        <div className="panel" key={shoe.id}>
          <div className="spread">
            <div>
              <strong>{shoeDisplayName(shoe)}</strong>{' '}
              {shoe.nickname && (shoe.brand || shoe.model) && (
                <span className="dim small">{[shoe.brand, shoe.model].filter(Boolean).join(' ')}</span>
              )}{' '}
              <span className="chip">{shoe.status}</span>
            </div>
            <button className="btn ghost small" onClick={() => setEditing(shoe)}>edit</button>
          </div>
          <div className="row" style={{ margin: '8px 0 6px' }}>
            <div style={{ flex: 1, minWidth: 160 }}>
              <ShoeBar stats={stats} />
            </div>
            <span className="num small">
              {Math.round(stats.miles)} / {stats.thresholdMi} mi
            </span>
          </div>
          <div className="row small dim" style={{ gap: 16 }}>
            <span>cost/mi <span className="num">{stats.costPerMile !== null ? fmtMoney(stats.costPerMile) : '—'}</span></span>
            <span>
              projected retirement{' '}
              <span className="num">
                {stats.pct >= 1
                  ? 'now'
                  : stats.projectedRetirement
                    ? fmtDate(stats.projectedRetirement)
                    : '—'}
              </span>
            </span>
            {stats.lastUsed && <span>last run <span className="num">{fmtDate(stats.lastUsed)}</span></span>}
          </div>
          {stats.pct >= 1 ? (
            <p className="small" style={{ color: 'var(--danger)', margin: '6px 0 0' }}>
              Past its {stats.thresholdMi} mi threshold — time to retire it.
            </p>
          ) : stats.pct >= 0.8 ? (
            <p className="small" style={{ color: 'var(--warn)', margin: '6px 0 0' }}>
              {Math.round(stats.thresholdMi - stats.miles)} mi left — start breaking in a successor.
            </p>
          ) : null}
        </div>
      ))}

      {rows.retired.length > 0 && (
        <section style={{ marginTop: 20 }}>
          <h2>Retired</h2>
          <div className="panel">
            <table className="data">
              <thead>
                <tr>
                  <th>shoe</th>
                  <th className="r">miles</th>
                  <th className="r">cost/mi</th>
                  <th className="r">retired</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.retired.map(({ shoe, stats }) => (
                  <tr key={shoe.id}>
                    <td>{shoeDisplayName(shoe)}</td>
                    <td className="r num">{Math.round(stats.miles)}</td>
                    <td className="r num">{stats.costPerMile !== null ? fmtMoney(stats.costPerMile) : '—'}</td>
                    <td className="r num">{shoe.retiredAt ? fmtDate(shoe.retiredAt) : '—'}</td>
                    <td className="r">
                      <button className="btn ghost small" onClick={() => setEditing(shoe)}>edit</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {editing && (
        <Modal onClose={() => setEditing(null)} label="Shoe editor">
          <ShoeForm
            initial={editing === 'new' ? null : editing}
            onSave={save}
            onCancel={() => setEditing(null)}
            onDelete={remove}
          />
        </Modal>
      )}
    </>
  );
}
