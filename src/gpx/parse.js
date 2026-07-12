/*
 * GPX parser — tolerant by design.
 *
 * Assumptions (full list in ASSUMPTIONS.md):
 * - We scan for <trkpt> blocks with a tag scanner instead of a strict XML
 *   parse. Real-world GPX varies wildly in namespaces (gpxtpx:, ns3:, ns2:)
 *   and attribute order; we only consume a handful of elements, and a strict
 *   parser would reject files that watches actually produce. This also makes
 *   the parser identical in Node (tests) and the browser.
 * - Points with missing/invalid lat or lon are dropped, counted in `dropped`.
 * - Points may lack <ele> (Apple Watch exports often do) or <time>.
 * - HR and cadence are matched by local element name (hr, cad, cadence)
 *   regardless of namespace prefix, which covers Garmin TPX, Coros, and
 *   Apple Watch extension styles.
 * - Multiple <trkseg> and <trk> blocks are concatenated in file order;
 *   segment boundaries show up naturally as time gaps (handled downstream
 *   by the pause detection in derive.js).
 */

const TRKPT_RE = /<trkpt\b([^>]*?)\/>|<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g;

function attrNum(attrs, name) {
  const m =
    attrs.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`)) ||
    attrs.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`));
  if (!m) return NaN;
  return parseFloat(m[1]);
}

// Matches a child element by local name, ignoring any namespace prefix.
function childText(block, localName) {
  const m = block.match(
    new RegExp(`<(?:[\\w.-]+:)?${localName}\\b[^>]*>([^<]*)</`)
  );
  return m ? m[1].trim() : null;
}

function childNum(block, localName) {
  const t = childText(block, localName);
  if (t === null || t === '') return null;
  const v = parseFloat(t);
  return Number.isFinite(v) ? v : null;
}

function parseTime(s) {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

/**
 * Parse a GPX document string.
 * Returns { name, sport, points, dropped }
 *   points: [{ lat, lon, ele|null, t|null (epoch ms), hr|null, cad|null }]
 * Throws only if the text contains no usable track points at all.
 */
export function parseGPX(text, filename = '') {
  if (typeof text !== 'string' || text.indexOf('<') === -1) {
    throw new Error(`${filename}: not an XML/GPX document`);
  }
  // Strip BOM
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const points = [];
  let dropped = 0;
  let m;
  TRKPT_RE.lastIndex = 0;
  while ((m = TRKPT_RE.exec(text)) !== null) {
    const attrs = m[1] ?? m[2] ?? '';
    const body = m[3] ?? '';
    const lat = attrNum(attrs, 'lat');
    const lon = attrNum(attrs, 'lon');
    if (
      !Number.isFinite(lat) || !Number.isFinite(lon) ||
      Math.abs(lat) > 90 || Math.abs(lon) > 180
    ) {
      dropped++;
      continue;
    }
    points.push({
      lat,
      lon,
      ele: childNum(body, 'ele'),
      t: parseTime(childText(body, 'time')),
      hr: childNum(body, 'hr'),
      cad: childNum(body, 'cad') ?? childNum(body, 'cadence'),
    });
  }

  if (points.length < 2) {
    throw new Error(
      `${filename}: no usable track points (${points.length} valid, ${dropped} dropped)`
    );
  }

  // Activity name: first <name> inside <trk>, else metadata <name>.
  const trkMatch = text.match(/<trk\b[^>]*>([\s\S]*?)<\/trk>/);
  const name =
    (trkMatch && childText(trkMatch[1], 'name')) ||
    childText(text, 'name') ||
    null;
  const sport = (trkMatch && childText(trkMatch[1], 'type')) || null;

  return { name, sport, points, dropped };
}
