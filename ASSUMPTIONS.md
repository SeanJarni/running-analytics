# Assumptions

Every judgment call made where GPX data, running physiology, or the brief was
ambiguous. Numbered so LIMITATIONS.md can refer back.

## GPX parsing

1. **Tolerant tag scanning, not strict XML.** The parser extracts `<trkpt>`
   blocks with a scanner rather than a validating XML parser. Real exports
   differ in namespace prefixes (`gpxtpx:`, `ns3:`, `ns2:`), attribute order,
   and nesting of extensions; we only consume six fields, and rejecting a
   file over XML pedantry helps nobody. HR and cadence are matched by local
   element name (`hr`, `cad`, `cadence`) under any prefix, which covers
   Garmin, Coros, and Apple Watch (via exporters) styles.
2. **Invalid points are dropped, counted, and reported** (lat/lon missing,
   non-numeric, or out of range). A file yielding fewer than 2 usable points
   is a failure with a reason shown in the import panel.
3. **Points without `<time>` are tolerated.** If fewer than 2 points have
   timestamps the activity is "timeless": distance still counts (shoe
   mileage works), but pace, splits, and segments are unavailable.
4. **Timestamps must be strictly increasing.** A point whose time is ≤ the
   previous kept point is a watch clock jump; it is dropped rather than
   producing negative paces.
5. **Speed > 12.5 m/s between adjacent points is a GPS glitch** (faster than
   the 100 m world record) and the point is dropped — unless the time gap is
   longer than the pause gap, in which case it's a pause relocation.
6. **A gap > 30 s (configurable) between points is a watch pause.** It adds
   nothing to moving time and, crucially, nothing to distance — auto-pause
   often "teleports" you from where you stopped to where you resumed, and
   counting that line segment would inflate every coffee-stop run.

## Derived metrics

7. **Moving time** counts only inter-point deltas at ≥ 0.6 m/s (configurable
   speed floor; a slow shuffle is ~1 m/s, so 0.6 separates "moving badly"
   from "standing at a light").
8. **Missing elevation is linearly interpolated** between known values (and
   edge-extended). If no point has elevation, gain/loss are null — shown as
   "—", never fabricated as 0 gain.
9. **Elevation gain uses a 5-point moving average + 2 m hysteresis.**
   Raw barometric/GPS elevation noise, summed naively, credits a flat run
   with hundreds of meters of climb. Hysteresis means you must climb 2 m net
   before any gain registers.
10. **Grade-adjusted pace (GAP) uses the Minetti (2002) energy-cost
    polynomial**, normalized to flat running and clamped to ±30% grade.
    Grade is measured over ~20 s windows against smoothed elevation.
11. **Pace series** uses a centered ±10 s window over cumulative distance —
    point-to-point speed at 1 s recording is mostly GPS jitter.

## Segment detection (§6)

12. **Change-point detection via recursive binary segmentation** on the
    smoothed (30 s) grade-adjusted speed series, minimizing within-segment
    variance. Watch laps are deliberately ignored per the brief.
13. **A split is accepted** when the two halves' mean speeds differ by
    max(0.15 m/s, 7% of activity mean) and both halves last ≥ 40 s. Shorter
    surges (a traffic-light sprint) are noise, not structure.
14. **Merge rules:** a short (< 60 s) segment whose mean lies between its
    neighbors' means is a smoothing ramp and is absorbed into the closer
    neighbor; adjacent segments whose means differ by < max(0.15 m/s, 12%)
    re-merge. Iterated to a fixed point.
15. **"Home pace" is the duration-weighted 40th percentile** of segment
    speeds, not the median: a 50/50 easy/tempo run puts the median on the
    tempo pace and nothing would register as work (found by test, kept as a
    regression test).
16. **Labels:** work ≥ 108% of home pace; with work present, leading
    non-work = warmup, trailing = cooldown, slower-than-95% between reps =
    recovery, rest = steady.
17. **Zones** are % of threshold speed: Z1 < 70, Z2 70–84, Z3 84–94,
    Z4 94–104, Z5 > 104. If the user hasn't set a threshold pace in
    Settings, it's estimated as 120% of home pace — crude but stable within
    a run; set your real threshold pace for meaningful cross-run zones.
18. **Zone colors are viridis samples.** Viridis is perceptually uniform and
    monotonic in luminance, so the intensity ordering survives
    deuteranopia/protanopia and even grayscale. No red/green semantics
    anywhere in the ribbon.
19. **Activity classification:** race = ≥ 85% of time at Z4+ for ≥ 12 min;
    intervals = ≥ 3 work segments; tempo = a ≥ 10 min work block that isn't
    most of the run; long = ≥ 90 min moving or ≥ 21 km; else easy. The auto
    label is shown as "(auto)" and a manual override is remembered.

## Training load (§7)

20. **ACWR uses true rolling day windows**: acute = trailing 7-day distance,
    chronic = trailing 28-day distance ÷ 4, both ending today — not calendar
    weeks. Bands: < 0.8 detraining, 0.8–1.3 sweet spot, 1.3–1.5 caution,
    > 1.5 flagged as injury risk (Gabbett 2016).
21. **ACWR is suppressed for the first 21 days of history** — with a
    near-empty chronic window every early run looks like a dangerous spike.
22. **Load = distance.** See LIMITATIONS.md for why not TRIMP.
23. **Weekly mileage buckets are Monday-based weeks**; the 4-week average is
    the mean of the current + 3 prior weeks (weeks before your first run are
    excluded from the mean rather than counted as zeros).
24. **Pace-at-effort** aggregates grade-adjusted speed inside the configured
    HR band (default 130–150 bpm) from a per-activity histogram of 5-bpm
    buckets; an activity needs ≥ 10 min in-band to produce a point. Trend is
    ordinary least squares over time.
25. **Best efforts use elapsed time** across the window (a mid-window stop
    counts against you, as it would in a race) and linear interpolation at
    the window boundaries.

## Import / dedupe (§5)

26. **Duplicates match on start time within 60 s AND distance within
    max(50 m, 2%)** against everything already imported (including earlier
    files in the same batch). This catches the same run exported twice by
    different tools with slightly different trimming — exact-key matching
    would not. Timeless activities can't be matched reliably and are never
    treated as duplicates.
27. **Bulk import processes one file per macrotask** with a progress bar —
    hundreds of files never lock the UI thread.

## CSV template & manual entry

30. **Summary-only runs.** CSV rows and in-app logged runs have no GPS
    track: they count fully toward shoe mileage, weekly load, and ACWR, but
    produce no ribbon, splits, best efforts, or pace-at-effort points.
31. **CSV columns are matched by header name**, case-insensitive and
    order-free, so users can reorder or add their own columns. `date` and
    `distance` are the only required fields.
32. **A missing start_time defaults to 12:00 local** — midday keeps the run
    on its intended calendar day in any timezone.
33. **Unknown `type` values fall back to easy** (with the row still
    imported); a `shoe` name that matches no shoe (by nickname or
    "brand model", case-insensitive) imports the run unassigned and warns.
34. **Dedupe applies to CSV rows too** (same 60 s / 2% rule), so logging a
    treadmill run and later importing its GPX won't double-count — whichever
    arrives second is skipped.
35. **In-app "Log a run" skips dedupe** — an explicit form submission is
    taken at its word.

## Shoes (§4)

28. Mileage accrues only from assigned activities; unassigned runs are
    flagged (amber dot, banner on the Shoes page) and filterable, never
    dropped. Deleting a shoe unassigns its runs. Retiring blocks new
    assignments in the UI (existing history untouched), which freezes its
    mileage without rewriting anything.
29. **Projected retirement** extrapolates the last 30 days of assigned
    mileage; with no recent mileage there is no projection ("—"), because a
    made-up date is worse than none.
