# RUNLOG

Local-first running analytics and shoe manager. Drop GPX files exported from
your watch; get shoe mileage/retirement tracking, a structured-workout pace
ribbon, and progression dashboards (weekly load, acute:chronic ratio,
pace-at-HR trend, best efforts). Treadmill or watch-less runs can be logged
in-app or bulk-imported via a downloadable CSV template; every run takes
free-text notes. Everything runs client-side — no backend, no account,
works offline after first load. Data persists in IndexedDB.

## Run it

```sh
npm install
npm run dev        # dev server
npm test           # core-logic tests (node --test, no browser needed)
npm run build      # production build to dist/
npm run preview    # serve the production build
```

> This machine has no system Node install; a portable Node 24 lives at
> `%USERPROFILE%\tools\node-v24.18.0-win-x64`. Either add it to PATH or
> prefix commands, e.g.
> `%USERPROFILE%\tools\node-v24.18.0-win-x64\npm.cmd run dev`.

## Architecture

```
src/gpx/parse.js        tolerant GPX → points        (pure, node-testable)
src/gpx/derive.js       cleaning, moving time, GAP, splits, samples
src/analysis/segments.js change-point segmentation, labels, zones, classification
src/analysis/efforts.js  fastest 1mi/5k/10k/half inside any run (two-pointer)
src/analysis/load.js     rolling ACWR, weekly series, pace-at-effort
src/import/manual.js     CSV template parsing + manual/summary-only runs
src/db.js               IndexedDB: activity summaries / raw tracks split
src/store.jsx           React context: import pipeline, shoe + settings actions
src/components/         UI (ribbon, dashboards, shoe manager, import)
test/                   fixtures (synthetic GPX) + 24 tests over the core
```

All analysis is in dependency-free ES modules, tested in Node directly —
the UI is a thin layer over them. Raw tracks are stored separately from
summaries so a multi-year history doesn't have to fit in React state.

**Charting** is hand-rolled SVG: the signature pace ribbon has no
off-the-shelf equivalent, so a chart library would only serve three simple
panels at the cost of ~100 KB in an offline-first bundle and a second visual
language. Zone colors are viridis samples — perceptually ordered, legible
with red-green color blindness (details in ASSUMPTIONS.md §18).

See **ASSUMPTIONS.md** for every judgment call on messy GPX data, detection
thresholds, and zone boundaries; **LIMITATIONS.md** for what this app gets
wrong or approximates; **NIKE-IMPORT.md** for getting runs in from apps that
don't export GPX (screenshot → any AI chat → CSV).
