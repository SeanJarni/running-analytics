import React, { useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import {
  acwrSeries,
  acwrStatus,
  mileageSeries,
  periodSummary,
  paceAtEffort,
} from '../analysis/load.js';
import { EFFORT_TARGETS } from '../analysis/efforts.js';
import { shoeStats, shoeDisplayName } from '../util/shoes.js';
import { ShoeBar } from './ShoesPage.jsx';
import { MileageChart, AcwrChart, EffortChart } from './charts.jsx';
import { Empty, Stat } from './ui.jsx';
import {
  fmtDur,
  fmtDist,
  distUnit,
  fmtPace,
  fmtDateShort,
  fmtMoney,
  metersToUnit,
} from '../util/format.js';

const GRANS = [
  ['week', 'Weekly'],
  ['month', 'Monthly'],
  ['year', 'Yearly'],
];
const PERIODS = [
  ['week', 'This week'],
  ['month', 'This month'],
  ['year', 'This year'],
  ['all', 'All-time'],
];
const AVG_LABEL = { week: '4-wk avg', month: '3-mo avg', year: null };
const CHART_SLICE = { week: 26, month: 24, year: 8 };

/** Totals for a chosen period; every stat respects the selection. */
function PeriodSummary({ activities, units }) {
  const [period, setPeriod] = useState('week');
  const s = useMemo(() => periodSummary(activities, period), [activities, period]);
  return (
    <section className="panel full" aria-labelledby="per-h">
      <div className="spread">
        <h2 id="per-h">Totals</h2>
        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          aria-label="Summary period"
        >
          {PERIODS.map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
      </div>
      <div className="row" style={{ gap: 26 }}>
        <Stat value={fmtDist(s.meters, units)} unit={distUnit(units)} label="distance" />
        <Stat value={s.runs} label={s.runs === 1 ? 'run' : 'runs'} />
        <Stat value={fmtDur(s.movingSec)} label="moving" />
        <Stat value={fmtPace(s.avgSpeed, units)} label={`pace /${distUnit(units)}`} />
        {s.elevGain > 0 && <Stat value={`+${s.elevGain}`} unit="m" label="climb" />}
      </div>
    </section>
  );
}

export default function Dashboard() {
  const { activities, shoes, settings } = useStore();
  const { units } = settings;
  const [gran, setGran] = useState('week');

  const acwr = useMemo(() => acwrSeries(activities), [activities]);
  const mileage = useMemo(() => mileageSeries(activities, gran), [activities, gran]);
  const effort = useMemo(
    () => paceAtEffort(activities, [settings.hrLo, settings.hrHi]),
    [activities, settings.hrLo, settings.hrHi]
  );
  const bests = useMemo(() => {
    const out = [];
    for (const { key, label } of EFFORT_TARGETS) {
      let best = null;
      for (const a of activities) {
        const v = a.bests?.[key];
        if (v != null && (best === null || v < best.sec)) {
          best = { sec: v, activity: a };
        }
      }
      if (best) out.push({ key, label, ...best });
    }
    return out;
  }, [activities]);
  const shoeRows = useMemo(
    () =>
      shoes
        .filter((s) => s.status !== 'retired')
        .map((s) => ({ shoe: s, stats: shoeStats(s, activities) }))
        .sort((a, b) => b.stats.pct - a.stats.pct),
    [shoes, activities]
  );

  if (activities.length === 0) {
    return (
      <Empty>
        <p>No data yet.</p>
        <a className="btn primary" href="#/import" style={{ textDecoration: 'none' }}>
          Import GPX files
        </a>
      </Empty>
    );
  }

  const current = acwr.length ? acwr[acwr.length - 1] : null;
  const status = acwrStatus(current?.ratio ?? null);
  const shownMileage = mileage.slice(-CHART_SLICE[gran]);
  const latest = mileage.length ? mileage[mileage.length - 1] : null;
  const avgLabel = AVG_LABEL[gran];
  const periodWord = gran === 'week' ? 'week' : gran === 'month' ? 'month' : 'year';
  const mileageTitle =
    (gran === 'week' ? 'Weekly' : gran === 'month' ? 'Monthly' : 'Yearly') +
    (units === 'km' ? ' kilometers' : ' mileage');

  return (
    <div className="dash-grid">
      <PeriodSummary activities={activities} units={units} />

      {/* ACWR is the most useful number in the app — it goes first and big. */}
      <section className="panel full" aria-labelledby="acwr-h">
        <h2 id="acwr-h">Training load — acute : chronic</h2>
        <div className="acwr-hero">
          <div className="gaugeish">
            <div
              className="bignum"
              style={{
                fontSize: 44,
                color:
                  status.key === 'danger'
                    ? 'var(--danger)'
                    : status.key === 'caution'
                      ? 'var(--warn)'
                      : 'var(--text)',
              }}
            >
              {current?.ratio !== null && current !== null ? current.ratio.toFixed(2) : '—'}
            </div>
            <div className={`acwr-status ${status.key}`}>{status.label}</div>
            <div className="tiny faint" style={{ marginTop: 4 }}>
              7-day {fmtDist(current?.acute ?? 0, units)} / 28-day avg{' '}
              {fmtDist((current?.chronic ?? 0), units)} {distUnit(units)}·wk
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 240 }}>
            <AcwrChart series={acwr.slice(-120)} />
          </div>
        </div>
        {status.key === 'danger' && (
          <p className="small" style={{ color: 'var(--danger)', margin: '8px 0 0' }}>
            Load is {'>'}1.5× your 4-week norm — this is the injury-risk zone. Back off.
          </p>
        )}
      </section>

      <section className="panel" aria-labelledby="wk-h">
        <div className="spread">
          <h2 id="wk-h">{mileageTitle}</h2>
          <div className="row tiny" role="group" aria-label="Mileage granularity">
            {GRANS.map(([v, l]) => (
              <button
                key={v}
                className={`btn small ${gran === v ? 'primary' : ''}`}
                onClick={() => setGran(v)}
                aria-pressed={gran === v}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        {latest && (
          <div className="small dim" style={{ margin: '0 0 6px' }}>
            this {periodWord} <span className="num">{fmtDist(latest.meters, units)}</span>
            {avgLabel && (
              <> · {avgLabel} <span className="num">{fmtDist(latest.avg ?? 0, units)}</span></>
            )}{' '}
            {distUnit(units)}
          </div>
        )}
        <MileageChart series={shownMileage} units={units} granularity={gran} />
      </section>

      <section className="panel" aria-labelledby="eff-h">
        <div className="spread">
          <h2 id="eff-h">Pace @ {settings.hrLo}–{settings.hrHi} bpm</h2>
          {effort.trend && (
            <span className="small dim">
              {effort.trend.slope > 0 ? 'improving' : 'declining'}{' '}
              <span className="num">
                {(Math.abs(effort.trend.slope) * 30 * 100 /
                  Math.max(0.1, effort.points[effort.points.length - 1].v)).toFixed(1)}
                %/mo
              </span>
            </span>
          )}
        </div>
        <EffortChart points={effort.points} trend={effort.trend} units={units} />
        <p className="tiny faint" style={{ margin: '6px 0 0' }}>
          Grade-adjusted pace at a fixed heart rate — the honest fitness signal.
        </p>
      </section>

      <section className="panel" aria-labelledby="be-h">
        <h2 id="be-h">Best efforts <span className="faint">(found inside any run)</span></h2>
        {bests.length === 0 ? (
          <p className="dim small">No qualifying distances yet.</p>
        ) : (
          <table className="data">
            <tbody>
              {bests.map((b) => (
                <tr key={b.key}>
                  <td>{b.label}</td>
                  <td className="r num">{fmtDur(b.sec)}</td>
                  <td className="r small">
                    <a href={`#/activity/${b.activity.id}`} className="dim">
                      {fmtDateShort(b.activity.startTime)}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="panel" aria-labelledby="sh-h">
        <div className="spread">
          <h2 id="sh-h">Shoes</h2>
          <a href="#/shoes" className="small dim">manage</a>
        </div>
        {shoeRows.length === 0 ? (
          <p className="dim small">
            No shoes yet — <a href="#/shoes">add your rotation</a> to track mileage.
          </p>
        ) : (
          shoeRows.map(({ shoe, stats }) => (
            <div key={shoe.id} style={{ marginBottom: 10 }}>
              <div className="spread small">
                <span>{shoeDisplayName(shoe)}</span>
                <span className="num dim">
                  {Math.round(stats.miles)}/{stats.thresholdMi} mi
                  {stats.costPerMile !== null && ` · ${fmtMoney(stats.costPerMile)}/mi`}
                </span>
              </div>
              <ShoeBar stats={stats} />
            </div>
          ))
        )}
      </section>
    </div>
  );
}
