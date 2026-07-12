import React, { useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import { shoeDisplayName } from '../util/shoes.js';
import {
  fmtDist,
  distUnit,
  fmtDur,
  fmtPace,
  fmtDateShort,
} from '../util/format.js';
import { Chip, Empty, Modal } from './ui.jsx';

function BulkAssign({ ids, onDone }) {
  const { shoes, assignShoe } = useStore();
  const assignable = shoes.filter((s) => s.status !== 'retired');
  const [shoeId, setShoeId] = useState(assignable[0]?.id ?? '');
  return (
    <Modal onClose={onDone} label="Bulk assign shoe">
      <h2>Assign {ids.length} run{ids.length > 1 ? 's' : ''}</h2>
      {assignable.length === 0 ? (
        <p className="dim">No active shoes. Add one on the <a href="#/shoes">Shoes</a> page first.</p>
      ) : (
        <div className="row">
          <select value={shoeId} onChange={(e) => setShoeId(e.target.value)}>
            {assignable.map((s) => (
              <option key={s.id} value={s.id}>{shoeDisplayName(s)}</option>
            ))}
          </select>
          <button
            className="btn primary"
            onClick={async () => {
              await assignShoe(ids, shoeId);
              onDone();
            }}
          >
            Assign
          </button>
          <button
            className="btn"
            onClick={async () => {
              await assignShoe(ids, null);
              onDone();
            }}
          >
            Clear shoe
          </button>
        </div>
      )}
    </Modal>
  );
}

export default function ActivityList() {
  const { activities, shoes, settings } = useStore();
  const { units } = settings;
  const initialFilter = window.location.hash.includes('filter=unassigned')
    ? 'unassigned'
    : 'all';
  const [filter, setFilter] = useState(initialFilter);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [bulk, setBulk] = useState(null);

  const shoeById = useMemo(() => new Map(shoes.map((s) => [s.id, s])), [shoes]);
  const shown = useMemo(
    () => (filter === 'unassigned' ? activities.filter((a) => !a.shoeId) : activities),
    [activities, filter]
  );
  const unassignedCount = useMemo(
    () => activities.filter((a) => !a.shoeId).length,
    [activities]
  );

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  if (activities.length === 0) {
    return (
      <Empty>
        Nothing here yet. <a href="#/import">Import GPX files</a> from your watch export.
      </Empty>
    );
  }

  return (
    <>
      <div className="spread" style={{ marginBottom: 10 }}>
        <div className="row">
          <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter">
            <option value="all">all runs ({activities.length})</option>
            <option value="unassigned">unassigned ({unassignedCount})</option>
          </select>
        </div>
        <div className="row">
          {selecting && selected.size > 0 && (
            <button className="btn primary" onClick={() => setBulk([...selected])}>
              Assign {selected.size}
            </button>
          )}
          <button
            className="btn"
            onClick={() => {
              setSelecting((s) => !s);
              setSelected(new Set());
            }}
          >
            {selecting ? 'Done' : 'Select'}
          </button>
        </div>
      </div>

      <div className="panel" style={{ padding: 0 }}>
        {shown.map((a) => {
          const label = a.classificationOverride ?? a.classification;
          const shoe = a.shoeId ? shoeById.get(a.shoeId) : null;
          const inner = (
            <>
              <span className="num small dim">{fmtDateShort(a.startTime)}</span>
              <span className="name">
                {!a.shoeId && <span className="unassigned-dot" title="no shoe assigned" />}
                {a.name || a.filename}
                {'  '}
                <Chip kind={label}>{label}</Chip>
              </span>
              <span className="num">
                {fmtDist(a.distance, units)} <span className="dim tiny">{distUnit(units)}</span>
              </span>
              <span className="num hide-sm">{fmtDur(a.movingTime)}</span>
              <span className="num hide-sm dim">{fmtPace(a.avgSpeed, units)}</span>
            </>
          );
          return selecting ? (
            <label className="act-row" key={a.id} style={{ cursor: 'pointer' }}>
              <span className="row" style={{ gap: 6 }}>
                <input
                  type="checkbox"
                  checked={selected.has(a.id)}
                  onChange={() => toggle(a.id)}
                />
                <span className="num small dim">{fmtDateShort(a.startTime)}</span>
              </span>
              <span className="name">
                {!a.shoeId && <span className="unassigned-dot" />}
                {a.name || a.filename} {shoe && <span className="dim small">· {shoeDisplayName(shoe)}</span>}
              </span>
              <span className="num">{fmtDist(a.distance, units)}</span>
            </label>
          ) : (
            <a className="act-row" href={`#/activity/${a.id}`} key={a.id}>
              {inner}
            </a>
          );
        })}
        {shown.length === 0 && <Empty>No runs match this filter.</Empty>}
      </div>

      {bulk && (
        <BulkAssign
          ids={bulk}
          onDone={() => {
            setBulk(null);
            setSelecting(false);
            setSelected(new Set());
          }}
        />
      )}
    </>
  );
}
