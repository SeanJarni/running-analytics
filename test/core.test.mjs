import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGPX } from '../src/gpx/parse.js';
import { deriveActivity, gradeFactor, hrProfile } from '../src/gpx/derive.js';
import { detectSegments, assignZones, classifyActivity } from '../src/analysis/segments.js';
import { bestEfforts } from '../src/analysis/efforts.js';
import {
  acwrSeries,
  weeklySeries,
  mileageSeries,
  periodSummary,
  periodStartMs,
  paceAtEffort,
  dayIndex,
} from '../src/analysis/load.js';
import {
  parseCSV,
  parseDuration,
  csvToRuns,
  buildManualActivity,
  matchShoe,
  CSV_TEMPLATE,
  CSV_HEADER,
  AI_CONVERTER_PROMPT,
} from '../src/import/manual.js';
import { steadyRun, intervalRun, tempoRun, pausedRun, genTrack, toGPX } from './fixtures.mjs';

// ---------- parser ----------

test('parses a clean GPX file', () => {
  const { xml, points } = steadyRun();
  const parsed = parseGPX(xml, 'steady.gpx');
  assert.equal(parsed.points.length, points.length);
  assert.equal(parsed.name, 'Test Run');
  assert.equal(parsed.sport, 'running');
  const p = parsed.points[0];
  assert.ok(Math.abs(p.lat - points[0].lat) < 1e-6);
  assert.equal(p.hr, 140);
  assert.ok(p.t !== null);
  assert.ok(p.ele !== null);
});

test('parses points with missing elevation and missing time', () => {
  const { xml } = genTrack([
    { dur: 60, v: 3, noEle: true },
    { dur: 60, v: 3 },
    { dur: 30, v: 3, noTime: true, noEle: true },
  ]);
  const parsed = parseGPX(xml, 'gaps.gpx');
  assert.equal(parsed.points.filter((p) => p.ele === null).length, 90);
  assert.equal(parsed.points.filter((p) => p.t === null).length, 30);
});

test('drops malformed trackpoints, keeps the rest', () => {
  const { xml } = steadyRun();
  const mangled = xml.replace(
    '<trkseg>',
    `<trkseg><trkpt lat="not-a-number" lon="-105"><time>2026-06-01T06:09:59Z</time></trkpt>
     <trkpt lat="999" lon="-105"></trkpt><trkpt lon="-105.3"></trkpt>`
  );
  const parsed = parseGPX(mangled, 'mangled.gpx');
  assert.equal(parsed.dropped, 3);
  assert.equal(parsed.points.length, 1800);
});

test('rejects non-GPX garbage', () => {
  assert.throws(() => parseGPX('{"not": "gpx"}', 'x.json'));
  assert.throws(() => parseGPX('<gpx></gpx>', 'empty.gpx'));
});

test('handles namespaced hr extensions (ns3:, gpxtpx:)', () => {
  const { xml } = steadyRun();
  const swapped = xml.replaceAll('ns3:', 'gpxtpx:');
  const parsed = parseGPX(swapped, 'gpxtpx.gpx');
  assert.equal(parsed.points[0].hr, 140);
});

// ---------- derive ----------

test('derives distance/time for a steady run', () => {
  const { points } = steadyRun();
  const d = deriveActivity(points);
  // 1800 s at 2.78 m/s = 5004 m
  assert.ok(Math.abs(d.distance - 5004) < 30, `distance ${d.distance}`);
  assert.ok(Math.abs(d.elapsed - 1800) < 3);
  assert.ok(Math.abs(d.movingTime - 1800) < 5);
  assert.equal(d.avgHr, 140);
  assert.equal(d.splitsKm.length, 5); // 5 km, final partial too small to count
  assert.ok(Math.abs(d.splitsKm[0].sec - 360) < 5, `first km ${d.splitsKm[0].sec}`);
  assert.equal(d.splitsMi.length, 4); // 3 full miles + partial
  assert.ok(d.splitsMi[3].partial);
});

test('watch pause excluded from moving time, distance not double-counted', () => {
  const { points } = pausedRun();
  const d = deriveActivity(points);
  assert.ok(Math.abs(d.elapsed - 1500) < 5, `elapsed ${d.elapsed}`);
  assert.ok(Math.abs(d.movingTime - 1200) < 10, `moving ${d.movingTime}`);
  assert.ok(Math.abs(d.distance - 3600) < 40, `distance ${d.distance}`);
});

test('clock jumps and GPS teleports are dropped, not crashed on', () => {
  const { points } = steadyRun();
  // clock jump: 5 points going back in time
  const jumped = [...points];
  for (let i = 900; i < 905; i++) {
    jumped[i] = { ...jumped[i], t: jumped[i].t - 600000 };
  }
  // teleport: one point 5 km away
  jumped[1200] = { ...jumped[1200], lat: jumped[1200].lat + 0.05 };
  const d = deriveActivity(jumped);
  assert.ok(d.cleaning.clockJumps >= 5);
  assert.ok(d.cleaning.glitches >= 1);
  assert.ok(Math.abs(d.distance - 5004) < 60, `distance ${d.distance}`);
});

test('missing elevation -> null gain, no crash', () => {
  const { points } = genTrack([{ dur: 300, v: 3, noEle: true }]);
  const d = deriveActivity(points);
  assert.equal(d.elevGain, null);
  assert.equal(d.elevLoss, null);
  assert.ok(d.samples.every((s) => s.ele === null));
});

test('elevation gain from a climb, noise does not inflate it', () => {
  // 10 min at 3 m/s up a 5% grade = 1800 m distance, 90 m gain
  const { points } = genTrack([
    { dur: 600, v: 3, slope: 0.05 },
    { dur: 600, v: 3, slope: -0.05 },
  ]);
  const noisy = points.map((p, i) => ({ ...p, ele: p.ele + Math.sin(i * 2.1) * 0.7 }));
  const d = deriveActivity(noisy);
  assert.ok(Math.abs(d.elevGain - 90) < 15, `gain ${d.elevGain}`);
  assert.ok(Math.abs(d.elevLoss - 90) < 15, `loss ${d.elevLoss}`);
});

test('grade factor sane: uphill costs more, flat is 1', () => {
  assert.equal(gradeFactor(0), 1);
  assert.ok(gradeFactor(0.1) > 1.4);
  assert.ok(gradeFactor(-0.1) < 0.8);
  assert.ok(gradeFactor(-0.1) > 0.3);
});

test('GAP faster than raw pace uphill', () => {
  const { points } = genTrack([{ dur: 600, v: 3, slope: 0.08 }]);
  const d = deriveActivity(points);
  assert.ok(d.avgGapSpeed > d.avgSpeed * 1.2, `gap ${d.avgGapSpeed} vs ${d.avgSpeed}`);
});

// ---------- segments ----------

test('interval workout: detects work/recovery structure and classifies as intervals', () => {
  const { points } = intervalRun();
  const d = deriveActivity(points);
  const segs = assignZones(detectSegments(d.samples), null);
  const work = segs.filter((s) => s.label === 'work');
  assert.ok(work.length >= 5 && work.length <= 7, `work segments: ${work.length}`);
  assert.equal(segs[0].label, 'warmup');
  assert.equal(segs[segs.length - 1].label, 'cooldown');
  assert.ok(segs.some((s) => s.label === 'recovery'));
  // work pace should be near 4.4 m/s
  assert.ok(Math.abs(work[0].vGap - 4.4) < 0.3, `work pace ${work[0].vGap}`);
  assert.equal(classifyActivity(segs, d.movingTime, d.distance), 'intervals');
});

test('tempo run classified as tempo with one big work block', () => {
  const { points } = tempoRun();
  const d = deriveActivity(points);
  const segs = assignZones(detectSegments(d.samples), null);
  const work = segs.filter((s) => s.label === 'work');
  assert.ok(work.length >= 1 && work.length <= 2, `work segments: ${work.length}`);
  const main = work.reduce((m, s) => (s.dur > m.dur ? s : m));
  assert.ok(main.dur > 1000, `main block ${main.dur}s`);
  assert.equal(classifyActivity(segs, d.movingTime, d.distance), 'tempo');
});

test('50/50 tempo run still registers work (weighted-median regression)', () => {
  // 15 min easy / 25 min tempo / 10 min easy: work is ~half the run, which
  // put the duration-weighted MEDIAN on the tempo pace and made the whole
  // run read as steady/easy. The 40th-percentile home pace fixes it.
  const { points } = genTrack([
    { dur: 900, v: 2.9, hr: 140 },
    { dur: 1500, v: 3.7, hr: 164 },
    { dur: 600, v: 2.9, hr: 142 },
  ], { dt: 3 });
  const d = deriveActivity(points);
  const segs = assignZones(detectSegments(d.samples), null);
  assert.ok(segs.some((s) => s.label === 'work'), 'tempo block must be work');
  assert.equal(classifyActivity(segs, d.movingTime, d.distance), 'tempo');
});

test('steady run stays one steady segment, classified easy', () => {
  const { points } = steadyRun();
  const d = deriveActivity(points);
  const segs = assignZones(detectSegments(d.samples), null);
  assert.ok(segs.length <= 2, `segments: ${segs.length}`);
  assert.ok(segs.every((s) => s.label === 'steady'));
  assert.equal(classifyActivity(segs, d.movingTime, d.distance), 'easy');
});

test('long run classified long', () => {
  const { points } = genTrack([{ dur: 6000, v: 3.2, hr: 145 }], { dt: 2 });
  const d = deriveActivity(points);
  const segs = assignZones(detectSegments(d.samples), null);
  assert.equal(classifyActivity(segs, d.movingTime, d.distance), 'long');
});

// ---------- best efforts ----------

test('best 1 mi found inside an interval session beats overall pace', () => {
  const { points } = intervalRun();
  const d = deriveActivity(points);
  const b = bestEfforts(d.cum);
  assert.ok(b.mi1 !== null);
  const overallPacePerMile = (d.elapsed / d.distance) * 1609.344;
  assert.ok(b.mi1 < overallPacePerMile, `${b.mi1} vs ${overallPacePerMile}`);
  assert.equal(b.half, null); // run is far shorter than a half
});

test('best 5k on a steady run ≈ total time', () => {
  const { points } = steadyRun();
  const d = deriveActivity(points);
  const b = bestEfforts(d.cum);
  assert.ok(b.k5 !== null);
  assert.ok(Math.abs(b.k5 - 5000 / 2.78) < 15, `5k ${b.k5}`);
});

// ---------- load ----------

test('ACWR: steady training gives ratio ~1.0, spike pushes it over 1.5', () => {
  const day0 = Date.parse('2026-03-02T07:00:00Z');
  const acts = [];
  for (let i = 0; i < 28; i++) {
    acts.push({ id: `a${i}`, startTime: day0 + i * 86400000, distance: 10000 });
  }
  let series = acwrSeries(acts, day0 + 27 * 86400000);
  let last = series[series.length - 1];
  assert.ok(Math.abs(last.ratio - 1.0) < 0.01, `ratio ${last.ratio}`);

  // next 5 days at 30 km/day
  for (let i = 28; i < 33; i++) {
    acts.push({ id: `a${i}`, startTime: day0 + i * 86400000, distance: 30000 });
  }
  series = acwrSeries(acts, day0 + 32 * 86400000);
  last = series[series.length - 1];
  assert.ok(last.ratio > 1.5, `spiked ratio ${last.ratio}`);
});

test('ACWR suppressed before 21 days of history', () => {
  const day0 = Date.parse('2026-03-02T07:00:00Z');
  const acts = [
    { id: 'x', startTime: day0, distance: 10000 },
    { id: 'y', startTime: day0 + 86400000, distance: 10000 },
  ];
  const series = acwrSeries(acts, day0 + 5 * 86400000);
  assert.ok(series.every((p) => p.ratio === null));
});

test('weekly series: rolling 4-week average, weeks are Monday-based', () => {
  const monday = Date.parse('2026-03-02T12:00:00Z'); // a Monday
  const acts = [];
  for (let w = 0; w < 4; w++) {
    acts.push({ id: `w${w}`, startTime: monday + w * 7 * 86400000, distance: (w + 1) * 10000 });
  }
  const series = weeklySeries(acts, monday + 21 * 86400000);
  assert.equal(series.length, 4);
  assert.equal(series[3].meters, 40000);
  assert.ok(Math.abs(series[3].avg4 - 25000) < 1);
  // sunday of week 1 lands in the same week bucket as its monday
  const sundayAct = [{ id: 's', startTime: monday + 6 * 86400000, distance: 5000 }];
  const s2 = weeklySeries(sundayAct, monday + 6 * 86400000);
  assert.equal(s2.length, 1);
});

test('mileageSeries buckets by month and year with adaptive rolling avg', () => {
  const at = (y, m, d) => new Date(y, m, d, 12).getTime();
  const acts = [
    { id: '1', startTime: at(2026, 0, 5), distance: 10000 }, // Jan
    { id: '2', startTime: at(2026, 0, 20), distance: 20000 }, // Jan
    { id: '3', startTime: at(2026, 1, 3), distance: 30000 }, // Feb
    { id: '4', startTime: at(2026, 2, 15), distance: 40000 }, // Mar
  ];
  const months = mileageSeries(acts, 'month', at(2026, 2, 20));
  assert.equal(months.length, 3); // Jan, Feb, Mar (continuous)
  assert.equal(months[0].meters, 30000);
  assert.equal(months[1].meters, 30000);
  assert.equal(months[2].meters, 40000);
  // 3-month rolling average at March = (30+30+40)/3 = 33.33k
  assert.ok(Math.abs(months[2].avg - 100000 / 3) < 1);

  const years = mileageSeries(acts, 'year', at(2026, 2, 20));
  assert.equal(years.length, 1);
  assert.equal(years[0].meters, 100000);
  assert.equal(years[0].avg, null); // no rolling line for years
});

test('mileageSeries fills empty periods with zero bars', () => {
  const at = (y, m, d) => new Date(y, m, d, 12).getTime();
  const acts = [
    { id: '1', startTime: at(2026, 0, 10), distance: 10000 }, // Jan
    { id: '2', startTime: at(2026, 3, 10), distance: 10000 }, // Apr (Feb, Mar empty)
  ];
  const months = mileageSeries(acts, 'month', at(2026, 3, 15));
  assert.equal(months.length, 4);
  assert.deepEqual(months.map((m) => m.meters), [10000, 0, 0, 10000]);
});

test('periodSummary respects the selected window', () => {
  const now = new Date(2026, 6, 15, 12).getTime(); // Jul 15 2026
  const acts = [
    { id: 'a', startTime: new Date(2026, 6, 14, 7).getTime(), distance: 10000, movingTime: 3000, elevGain: 50 },
    { id: 'b', startTime: new Date(2026, 5, 20, 7).getTime(), distance: 8000, movingTime: 2400, elevGain: null },
    { id: 'c', startTime: new Date(2025, 11, 1, 7).getTime(), distance: 5000, movingTime: 1500, elevGain: 20 },
  ];
  const thisMonth = periodSummary(acts, 'month', now);
  assert.equal(thisMonth.runs, 1); // only Jul 14
  assert.equal(thisMonth.meters, 10000);
  assert.equal(thisMonth.elevGain, 50);

  const thisYear = periodSummary(acts, 'year', now);
  assert.equal(thisYear.runs, 2); // Jul + Jun, not last Dec
  assert.equal(thisYear.meters, 18000);

  const all = periodSummary(acts, 'all', now);
  assert.equal(all.runs, 3);
  assert.ok(Math.abs(all.avgSpeed - 23000 / 6900) < 1e-9);
});

test('periodStartMs boundaries land on local midnight', () => {
  const now = new Date(2026, 6, 15, 15, 30).getTime(); // Wed Jul 15
  assert.equal(periodStartMs('month', now), new Date(2026, 6, 1).getTime());
  assert.equal(periodStartMs('year', now), new Date(2026, 0, 1).getTime());
  assert.equal(periodStartMs('week', now), new Date(2026, 6, 13).getTime()); // Monday
  assert.equal(periodStartMs('all', now), null);
});

test('pace-at-effort uses hr profile buckets and finds improvement', () => {
  const mk = (startTime, v) => {
    const { points } = genTrack(
      [{ dur: 1500, v, hr: 142 }],
      { start: startTime }
    );
    const d = deriveActivity(points);
    return { id: `${startTime}`, startTime, distance: d.distance, hrProfile: hrProfile(d.samples) };
  };
  const day = 86400000;
  const t0 = Date.parse('2026-01-05T07:00:00Z');
  const acts = [mk(t0, 2.8), mk(t0 + 30 * day, 2.95), mk(t0 + 60 * day, 3.1)];
  const { points: pts, trend } = paceAtEffort(acts, [135, 150]);
  assert.equal(pts.length, 3);
  assert.ok(trend && trend.slope > 0, 'speed at fixed HR should trend up');
  // out-of-band request finds nothing
  const none = paceAtEffort(acts, [100, 120]);
  assert.equal(none.points.length, 0);
});

// ---------- CSV / manual entry ----------

test('CSV parser handles quoted fields with commas and CRLF', () => {
  const rows = parseCSV('a,b,c\r\n1,"hello, world","he said ""hi"""\n');
  assert.deepEqual(rows, [
    ['a', 'b', 'c'],
    ['1', 'hello, world', 'he said "hi"'],
  ]);
});

test('duration parser: minutes, m:ss, h:mm:ss, junk', () => {
  assert.equal(parseDuration('45'), 2700);
  assert.equal(parseDuration('45:30'), 2730);
  assert.equal(parseDuration('1:02:15'), 3735);
  assert.equal(parseDuration(''), null);
  assert.equal(parseDuration('abc'), null);
  assert.equal(parseDuration('1:2:3:4'), null);
});

test('the shipped template parses into valid runs', () => {
  const { runs, errors } = csvToRuns(CSV_TEMPLATE);
  assert.deepEqual(errors, []);
  assert.equal(runs.length, 2);
  assert.ok(Math.abs(runs[0].distance - 5.2 * 1609.344) < 1);
  assert.equal(runs[0].movingSec, 2730);
  assert.equal(runs[0].type, 'easy');
  assert.equal(runs[0].avgHr, 142);
  assert.equal(runs[0].shoeName, 'Saucony Ride 17');
  assert.ok(runs[0].notes.includes('headwind'));
  assert.equal(runs[1].distance, 10000); // km row
  assert.equal(runs[1].shoeName, null);
});

test('CSV bad rows error with line numbers, good rows survive', () => {
  const csv =
    'date,distance,units,duration,type\n' +
    '2026-07-01,5,mi,40:00,easy\n' +
    'not-a-date,5,mi,40:00,easy\n' +
    '2026-07-03,-2,mi,40:00,easy\n' +
    '2026-07-04,5,furlongs,40:00,easy\n' +
    '2026-07-05,5,mi,40:xx,easy\n' +
    '2026-07-06,5,mi,,unknown-type\n';
  const { runs, errors } = csvToRuns(csv);
  assert.equal(runs.length, 2);
  assert.equal(errors.length, 4);
  assert.ok(errors[0].includes('line 3'));
  assert.equal(runs[1].type, 'easy'); // unknown type defaults
  assert.equal(runs[1].movingSec, null); // empty duration allowed
});

test('CSV without a template header is rejected with guidance', () => {
  const { runs, errors } = csvToRuns('foo,bar\n1,2\n');
  assert.equal(runs.length, 0);
  assert.ok(errors[0].includes('template'));
});

test('manual activity: sane summary, no track artifacts', () => {
  const a = buildManualActivity(
    {
      startTime: Date.parse('2026-07-01T12:00:00Z'),
      distance: 8046.72, // 5 mi
      movingSec: 2400,
      type: 'tempo',
      avgHr: 155,
      elevGain: null,
      notes: 'treadmill',
    },
    { id: 'x1', source: 'manual', shoeId: 'shoe1' }
  );
  assert.equal(a.classification, 'tempo');
  assert.ok(Math.abs(a.avgSpeed - 8046.72 / 2400) < 1e-9);
  assert.equal(a.segments.length, 0);
  assert.deepEqual(a.bests, {});
  assert.equal(a.hrProfile, null);
  assert.equal(a.shoeId, 'shoe1');
  assert.equal(a.notes, 'treadmill');
});

test('shoe matching by nickname or brand+model, case-insensitive', () => {
  const shoes = [
    { id: 'a', brand: 'Saucony', model: 'Ride 17', nickname: '' },
    { id: 'b', brand: 'Nike', model: 'Vaporfly 3', nickname: 'racers' },
  ];
  assert.equal(matchShoe('saucony ride 17', shoes)?.id, 'a');
  assert.equal(matchShoe('RACERS', shoes)?.id, 'b');
  assert.equal(matchShoe('hoka clifton', shoes), null);
  assert.equal(matchShoe(null, shoes), null);
});

test('AI converter prompt embeds the exact parser header (no drift)', () => {
  // The whole "same output for anyone" guarantee rests on this: the prompt
  // must carry the literal header the parser matches on.
  assert.ok(AI_CONVERTER_PROMPT.includes(CSV_HEADER));
  assert.equal(
    CSV_HEADER,
    'date,start_time,distance,units,duration,type,avg_hr,elev_gain_m,shoe,notes'
  );
  // A CSV the prompt tells the AI to produce must actually parse.
  const sample =
    CSV_HEADER +
    '\n2026-05-01,06:30,5,mi,42:00,easy,145,60,,"Read from a screenshot"\n';
  const { runs, errors } = csvToRuns(sample);
  assert.deepEqual(errors, []);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].avgHr, 145);
});

test('dayIndex is stable across a day boundary', () => {
  const noon = new Date(2026, 5, 15, 12, 0, 0).getTime();
  const lateNight = new Date(2026, 5, 15, 23, 59, 0).getTime();
  const nextDay = new Date(2026, 5, 16, 0, 1, 0).getTime();
  assert.equal(dayIndex(noon), dayIndex(lateNight));
  assert.equal(dayIndex(nextDay), dayIndex(noon) + 1);
});
