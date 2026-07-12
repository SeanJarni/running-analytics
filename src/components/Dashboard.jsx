import React, { useMemo } from 'react';
import { useStore } from '../store.jsx';
import {
  acwrSeries,
  acwrStatus,
  weeklySeries,
  paceAtEffort,
} from '../analysis/load.js';
import { EFFORT_TARGETS } from '../analysis/efforts.js';
import { shoeStats, shoeDisplayName } from '../util/shoes.js';
import { ShoeBar } from './ShoesPage.jsx';
import { WeeklyChart, AcwrChart, EffortChart } from './charts.jsx';
import { Empty } from './ui.jsx';
import {
  fmtDur,
  fmtDist,
  distUnit,
  fmtDateShort,
  fmtMoney,
  metersToUnit,
} from '../util/format.js';

export default function Dashboard() {
  const { activities, shoes, settings } = useStore();
  const { units } = settings;

  const acwr = useMemo(() => acwrSeries(activities), [activities]);
  const weekly = useMemo(() => weeklySeries(activities), [activities]);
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
  const week = weekly.length ? weekly[weekly.length - 1] : null;

  return (
    <div className="dash-grid">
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
          <h2 id="wk-h">Weekly {units === 'km' ? 'kilometers' : 'mileage'}</h2>
          {week && (
            <span className="small dim">
              this week <span className="num">{fmtDist(week.meters, units)}</span> · 4-wk avg{' '}
              <span className="num">{fmtDist(week.avg4 ?? 0, units)}</span>
            </span>
          )}
        </div>
        <WeeklyChart series={weekly.slice(-26)} units={units} />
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
