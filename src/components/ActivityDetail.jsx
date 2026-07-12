import React, { useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import PaceRibbon from './PaceRibbon.jsx';
import { CLASSIFICATIONS, Stat, ZoneLegend } from './ui.jsx';
import { shoeDisplayName } from '../util/shoes.js';
import {
  fmtDist,
  distUnit,
  fmtDur,
  fmtPace,
  fmtDate,
  fmtTime,
  MI,
} from '../util/format.js';

/** Free-text comments on any run; saved on blur. Keyed by activity id. */
function NotesPanel({ activity }) {
  const { patchActivity } = useStore();
  const [text, setText] = useState(activity.notes ?? '');
  const [saved, setSaved] = useState(false);

  const save = async () => {
    const trimmed = text.trim() || null;
    if (trimmed === (activity.notes ?? null)) return;
    await patchActivity(activity.id, { notes: trimmed });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <section className="panel">
      <div className="spread">
        <h2>Notes</h2>
        {saved && <span className="tiny" style={{ color: 'var(--ok)' }}>saved</span>}
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        rows={3}
        placeholder="How it felt, weather, niggles, who you ran with…"
        aria-label="Run notes"
        style={{
          width: '100%',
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
    </section>
  );
}

export default function ActivityDetail({ id }) {
  const {
    activities,
    shoes,
    settings,
    assignShoe,
    setClassification,
    deleteActivity,
  } = useStore();
  const { units } = settings;
  const [xMode, setXMode] = useState('dist');
  const [splitUnits, setSplitUnits] = useState(units);

  const a = useMemo(() => activities.find((x) => x.id === id), [activities, id]);
  if (!a) return <p className="dim">Run not found. <a href="#/activities">Back to activities</a></p>;

  const label = a.classificationOverride ?? a.classification;
  const hasTrack = (a.segments?.length ?? 0) > 0;
  const splits = splitUnits === 'km' ? a.splitsKm : a.splitsMi;
  const fullSplits = splits.filter((s) => !s.partial);
  const fastest = fullSplits.length
    ? Math.min(...fullSplits.map((s) => s.sec))
    : null;
  const assignable = shoes.filter((s) => s.status !== 'retired' || s.id === a.shoeId);

  return (
    <>
      <div className="spread" style={{ marginBottom: 4 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 18 }}>{a.name || a.filename}</h1>
          <p className="dim small" style={{ margin: '2px 0 0' }}>
            {fmtDate(a.startTime)} {fmtTime(a.startTime)}
            {a.sport ? ` · ${a.sport}` : ''} · <span className="num">{a.filename}</span>
          </p>
        </div>
        <div className="row small">
          <label className="field">type
            <select
              value={label}
              onChange={(e) => setClassification(a.id, e.target.value)}
            >
              {CLASSIFICATIONS.map((c) => (
                <option key={c} value={c}>
                  {c}{c === a.classification ? ' (auto)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="field">shoe
            <select
              value={a.shoeId ?? ''}
              onChange={(e) => assignShoe([a.id], e.target.value || null)}
            >
              <option value="">unassigned</option>
              {assignable.map((s) => (
                <option key={s.id} value={s.id}>
                  {shoeDisplayName(s)}{s.status === 'retired' ? ' (retired)' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="panel">
        <div className="row" style={{ gap: 26 }}>
          <Stat value={fmtDist(a.distance, units)} unit={distUnit(units)} label="distance" />
          <Stat value={fmtDur(a.movingTime)} label="moving" />
          <Stat value={fmtPace(a.avgSpeed, units)} label={`pace /${distUnit(units)}`} />
          <Stat value={fmtPace(a.avgGapSpeed, units)} label="grade adj" />
          {a.elevGain !== null && (
            <Stat value={`+${a.elevGain}`} unit="m" label="climb" />
          )}
          {a.avgHr !== null && <Stat value={a.avgHr} unit="bpm" label="avg hr" />}
        </div>
        {a.elapsed !== null && a.movingTime !== null && a.elapsed - a.movingTime > 60 && (
          <p className="tiny faint" style={{ margin: '8px 0 0' }}>
            {fmtDur(a.elapsed - a.movingTime)} stopped (elapsed {fmtDur(a.elapsed)})
          </p>
        )}
      </div>

      <NotesPanel key={a.id} activity={a} />

      {!hasTrack && (
        <section className="panel">
          <p className="dim small" style={{ margin: 0 }}>
            {a.source === 'csv' ? 'Imported from a CSV template' : 'Logged manually'} —
            no GPS track, so there's no pace ribbon or splits. This run still counts
            toward shoe mileage and training load.
          </p>
        </section>
      )}

      {hasTrack && (
      <section className="panel">
        <div className="spread">
          <h2>Pace ribbon</h2>
          <div className="row tiny">
            <button
              className={`btn small ${xMode === 'dist' ? 'primary' : ''}`}
              onClick={() => setXMode('dist')}
              aria-pressed={xMode === 'dist'}
            >
              distance
            </button>
            <button
              className={`btn small ${xMode === 'time' ? 'primary' : ''}`}
              onClick={() => setXMode('time')}
              aria-pressed={xMode === 'time'}
            >
              time
            </button>
          </div>
        </div>
        <PaceRibbon segments={a.segments} xMode={xMode} units={units} />
        <ZoneLegend />
      </section>
      )}

      {hasTrack && (
      <section className="panel">
        <div className="spread">
          <h2>Splits</h2>
          <div className="row tiny">
            <button
              className={`btn small ${splitUnits === 'mi' ? 'primary' : ''}`}
              onClick={() => setSplitUnits('mi')}
            >
              mi
            </button>
            <button
              className={`btn small ${splitUnits === 'km' ? 'primary' : ''}`}
              onClick={() => setSplitUnits('km')}
            >
              km
            </button>
          </div>
        </div>
        {splits.length === 0 ? (
          <p className="dim small">No time data — splits unavailable.</p>
        ) : (
          <table className="data small">
            <thead>
              <tr>
                <th>#</th>
                <th className="r">pace</th>
                <th></th>
                <th className="r">elev</th>
                <th className="r">hr</th>
              </tr>
            </thead>
            <tbody>
              {splits.map((s) => {
                const pace = s.dist > 0 ? s.dist / s.sec : 0;
                const barPct = fastest ? Math.min(1, fastest / s.sec) : 0;
                return (
                  <tr key={s.n}>
                    <td className="num dim">
                      {s.partial ? `${(s.dist / (splitUnits === 'km' ? 1000 : MI)).toFixed(2)}` : s.n}
                    </td>
                    <td className="r num">{fmtPace(pace * (s.partial ? 1 : 1), splitUnits)}</td>
                    <td style={{ width: '38%' }}>
                      {!s.partial && (
                        <div
                          style={{
                            height: 8,
                            width: `${barPct * 100}%`,
                            background: 'var(--line-strong)',
                            borderRadius: 1,
                          }}
                        />
                      )}
                    </td>
                    <td className="r num dim">{s.dEle !== null ? (s.dEle > 0 ? `+${s.dEle}` : s.dEle) : '—'}</td>
                    <td className="r num dim">{s.avgHr ?? '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      )}

      <div className="spread small dim" style={{ padding: '0 2px' }}>
        <span className="tiny faint">
          {a.cleaning &&
            `${a.cleaning.kept} points kept` +
              (a.cleaning.clockJumps ? `, ${a.cleaning.clockJumps} clock jumps dropped` : '') +
              (a.cleaning.glitches ? `, ${a.cleaning.glitches} GPS glitches dropped` : '')}
        </span>
        <button
          className="btn ghost small"
          onClick={async () => {
            if (window.confirm('Delete this run? This cannot be undone.')) {
              await deleteActivity(a.id);
              window.location.hash = '#/activities';
            }
          }}
        >
          delete run
        </button>
      </div>
    </>
  );
}
