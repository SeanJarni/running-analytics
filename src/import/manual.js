/*
 * Manual and CSV-based run entry.
 *
 * These runs have no GPS track, so they carry summary fields only: they
 * count fully toward shoe mileage, weekly load, and ACWR, but produce no
 * pace ribbon, splits, or best efforts (LIMITATIONS.md). `source` marks
 * where a run came from: 'gpx' | 'csv' | 'manual'.
 */

export const CSV_COLUMNS = [
  'date', 'start_time', 'distance', 'units', 'duration',
  'type', 'avg_hr', 'elev_gain_m', 'shoe', 'notes',
];

export const CSV_TEMPLATE =
  CSV_COLUMNS.join(',') +
  '\n' +
  [
    '2026-07-10', '06:45', '5.2', 'mi', '45:30', 'easy', '142', '120',
    'Saucony Ride 17', '"Felt smooth, slight headwind on the way back"',
  ].join(',') +
  '\n' +
  [
    '2026-07-11', '', '10', 'km', '52:10', 'tempo', '', '',
    '', 'Treadmill — 3x10min at threshold',
  ].join(',') +
  '\n';

const TYPES = ['easy', 'long', 'tempo', 'intervals', 'race'];
const MI = 1609.344;

/** The exact header row the parser expects. Single source of truth. */
export const CSV_HEADER = CSV_COLUMNS.join(',');

/*
 * Portable, model-agnostic instructions for turning screenshots of run data
 * (Nike Run Club, Strava, a treadmill console, anything) into a CSV this app
 * imports. Written to work in any AI chat — ChatGPT, Gemini, Claude — so the
 * format stays identical no matter who screenshots what. Built from
 * CSV_COLUMNS so it can never drift from the real parser.
 */
export const AI_CONVERTER_PROMPT = `You convert screenshots of running activities (Nike Run Club, Strava, treadmill consoles, etc.) into CSV for a running-log app called RUNLOG.

Output ONLY a CSV code block — no prose before or after it. The first line must be EXACTLY:

${CSV_HEADER}

Then one row per run. Rules for each column:
- date: YYYY-MM-DD. If a screenshot says "Today"/"Yesterday"/a weekday with no year, ASK me for the date instead of guessing.
- start_time: 24-hour HH:MM if shown, otherwise leave blank.
- distance: the number only (no unit). units: "mi" or "km" — read the app's own label, do not assume.
- duration: total elapsed run time as m:ss or h:mm:ss (e.g. 45:30 or 1:02:15).
- type: one of easy, long, tempo, intervals, race. If it's not obvious, use easy.
- avg_hr: whole number of beats per minute, blank if not shown.
- elev_gain_m: elevation gain in METERS, blank if not shown. If the app shows feet, convert (feet x 0.3048, rounded).
- shoe: leave blank unless I tell you the shoe name.
- notes: any free text; if the text contains a comma, wrap the whole field in "double quotes".
- If any value is unreadable or you had to guess it, write "CHECK: <what>" in the notes column so I can verify. Never silently invent a number.

A single screenshot may show a LIST of several runs — output every run you can see, one row each.`;

/** RFC-4180-ish CSV: quoted fields, embedded commas/newlines, CRLF. */
export function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQ = false;
      } else field += c;
    } else if (c === '"') {
      inQ = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

/** "45", "45:30", or "1:02:15" -> seconds; null if empty/invalid. */
export function parseDuration(s) {
  if (!s || !String(s).trim()) return null;
  const parts = String(s).trim().split(':').map((p) => p.trim());
  if (parts.some((p) => p === '' || !/^\d+$/.test(p)) || parts.length > 3) return null;
  const nums = parts.map(Number);
  if (parts.length === 1) return nums[0] * 60; // bare minutes
  if (parts.length === 2) return nums[0] * 60 + nums[1];
  return nums[0] * 3600 + nums[1] * 60 + nums[2];
}

/**
 * Parse a filled-in template. Header row is matched by name
 * (case-insensitive, order-free) so column reordering doesn't break files.
 * Returns { runs, errors } — errors carry the 1-based line number.
 */
export function csvToRuns(text) {
  const rows = parseCSV(text);
  if (rows.length === 0) return { runs: [], errors: ['file is empty'] };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = {};
  for (const name of CSV_COLUMNS) col[name] = header.indexOf(name);
  if (col.date === -1 || col.distance === -1) {
    return {
      runs: [],
      errors: [`header must include at least "date" and "distance" (found: ${header.join(', ')}) — download the template`],
    };
  }
  const runs = [];
  const errors = [];
  for (let i = 1; i < rows.length; i++) {
    const get = (name) => (col[name] >= 0 ? (rows[i][col[name]] ?? '').trim() : '');
    const line = i + 1;
    const dateStr = get('date');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      errors.push(`line ${line}: date "${dateStr}" must be YYYY-MM-DD`);
      continue;
    }
    const timeStr = get('start_time') || '12:00'; // midday: keeps the run on the intended day in any timezone
    if (!/^\d{1,2}:\d{2}$/.test(timeStr)) {
      errors.push(`line ${line}: start_time "${timeStr}" must be HH:MM`);
      continue;
    }
    const startTime = new Date(`${dateStr}T${timeStr.padStart(5, '0')}:00`).getTime();
    if (!Number.isFinite(startTime)) {
      errors.push(`line ${line}: invalid date/time`);
      continue;
    }
    const dist = parseFloat(get('distance'));
    if (!Number.isFinite(dist) || dist <= 0) {
      errors.push(`line ${line}: distance "${get('distance')}" must be a positive number`);
      continue;
    }
    const units = (get('units') || 'mi').toLowerCase();
    if (units !== 'mi' && units !== 'km') {
      errors.push(`line ${line}: units "${get('units')}" must be mi or km`);
      continue;
    }
    const durStr = get('duration');
    const movingSec = parseDuration(durStr);
    if (durStr && movingSec === null) {
      errors.push(`line ${line}: duration "${durStr}" must be m:ss or h:mm:ss`);
      continue;
    }
    let type = (get('type') || 'easy').toLowerCase();
    if (!TYPES.includes(type)) type = 'easy';
    const hr = parseFloat(get('avg_hr'));
    const elev = parseFloat(get('elev_gain_m'));
    runs.push({
      startTime,
      distance: dist * (units === 'km' ? 1000 : MI),
      movingSec,
      type,
      avgHr: Number.isFinite(hr) && hr > 0 ? Math.round(hr) : null,
      elevGain: Number.isFinite(elev) ? Math.round(elev) : null,
      shoeName: get('shoe') || null,
      notes: get('notes') || null,
    });
  }
  return { runs, errors };
}

/** Turn a manual/CSV run into a full activity record (no track stored). */
export function buildManualActivity(run, { id, source, filename, shoeId }) {
  const v = run.movingSec > 0 ? run.distance / run.movingSec : null;
  return {
    id,
    filename: filename ?? 'logged in app',
    name: run.name || null,
    sport: 'running',
    source,
    startTime: run.startTime,
    distance: run.distance,
    elapsed: run.movingSec ?? null,
    movingTime: run.movingSec ?? null,
    elevGain: run.elevGain ?? null,
    elevLoss: null,
    avgHr: run.avgHr ?? null,
    maxHr: null,
    avgSpeed: v,
    avgGapSpeed: v,
    samples: undefined,
    splitsMi: [],
    splitsKm: [],
    segments: [],
    classification: run.type,
    classificationOverride: null,
    bests: {},
    hrProfile: null,
    shoeId: shoeId ?? null,
    notes: run.notes ?? null,
    timeless: false,
    cleaning: null,
  };
}

/** Case-insensitive shoe lookup by nickname or "brand model". */
export function matchShoe(name, shoes) {
  if (!name) return null;
  const q = name.trim().toLowerCase();
  return (
    shoes.find((s) => (s.nickname ?? '').toLowerCase() === q) ??
    shoes.find(
      (s) => [s.brand, s.model].filter(Boolean).join(' ').toLowerCase() === q
    ) ??
    null
  );
}
