# Limitations

What this app gets wrong, approximates, or deliberately doesn't do.
Numbers in parentheses refer to ASSUMPTIONS.md.

## Data & metrics

- **Distance is GPS distance.** No track-smoothing/map-matching; GPS wander
  adds roughly 0.5–2% versus a calibrated footpod, more in urban canyons or
  dense tree cover. Everything downstream (pace, shoe mileage, ACWR)
  inherits that error.
- **Elevation is only as good as the file.** GPS-derived elevation (no
  barometer) is noisy even after smoothing (9); gain on rolling terrain can
  be off by tens of meters. There is no DEM correction — that would need a
  network service, and this app is offline-first.
- **GAP is a model, not a measurement.** Minetti's polynomial (10) comes
  from treadmill oxygen-cost data; it knows nothing about terrain, wind, or
  descending skill. Steep-trail GAP is directionally right, not precise.
- **Moving-time detection is threshold-based** (7): a slow uphill grind near
  the speed floor can read as stopped, and very slow running inflates
  "stopped" time. Tune the floor in Settings if your easy pace is unusual.
- **Best efforts use elapsed time** (25): a mid-interval standing rest
  inside your fastest 5k window counts against it. Also, efforts are only
  found *within* a single activity — a race split across two files won't be
  stitched.

## Segments & classification

- **Segment detection needs sustained shifts** (13): strides, 30/30s, and
  sub-40 s reps get absorbed into neighboring segments. The thresholds are
  tuned for the common cases (steady runs, tempos, cruise intervals, 2–5 min
  reps), not track ladders.
- **Zone colors without a set threshold pace are per-activity estimates**
  (17): an all-out race and a recovery jog will both show mid-zone colors
  until you set your real threshold pace in Settings.
- **Race auto-detection is weak** (19). Without a trustworthy threshold
  pace, a hard wire-to-wire effort looks like a fast steady run; expect to
  override the label to "race" by hand. The override is remembered.
- **Cadence is parsed but unused.** It's stored per-point for the future;
  no dashboard consumes it yet.

## Training load

- **Load = distance, not physiological stress** (22). A hilly interval hour
  counts the same as a flat easy hour of equal length. HR-weighted load
  (TRIMP) would be better science but silently degrades when runs lack HR —
  a load metric that changes meaning per-run is worse than a simple one that
  never lies. The ACWR bands (20) also come from team-sport cohorts;
  treat 1.5 as a strong hint, not a diagnosis.
- **ACWR assumes the imported history is complete.** If you only import
  last month, your chronic load is understated and early ratios read high —
  import your full export, or ignore the flag for the first month.
- **Pace-at-effort ignores cardiac drift, heat, and caffeine** (24): a hot
  long run scores worse at the same fitness. The trend line is honest over
  months, noisy over weeks.

## Product scope

- **No GPS recording, by design.** The watch does that job better (brief §2).
- **Data lives in one browser's IndexedDB.** No sync, no backup, no
  cross-device: clearing site data deletes your history (the GPX files on
  disk remain the source of truth — re-import is cheap and dedupe makes it
  safe). A JSON export/backup would be a sensible next feature; it was left
  out to hold the §2 scope line.
- **GPX, CSV template, or manual entry only.** No FIT/TCX; convert first
  (most watch platforms export GPX directly). CSV/manual runs are
  summary-only: they count toward mileage and training load but can't have
  a pace ribbon, splits, or best efforts — that data doesn't exist without
  a track.
- **Timeless GPX** (3) contributes mileage but no analytics.
- **The service worker caches the app shell, not your files** — offline
  works after the first successful load of a given deploy.
