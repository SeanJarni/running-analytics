import React, { useMemo, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { shoeDisplayName } from '../util/shoes.js';
import { fmtDist, distUnit, fmtDur, fmtDate } from '../util/format.js';
import { CSV_TEMPLATE, AI_CONVERTER_PROMPT } from '../import/manual.js';
import LogRunModal from './LogRunModal.jsx';
import { Modal } from './ui.jsx';

function downloadTemplate() {
  const blob = new Blob([CSV_TEMPLATE], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'runlog-template.csv';
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Screenshot → any-AI → CSV path (for apps like Nike Run Club that don't
 * export GPX). The prompt is copyable so the format stays identical no
 * matter whose AI produces it.
 */
function ScreenshotHelp() {
  const [copied, setCopied] = useState(false);
  const taRef = useRef(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(AI_CONVERTER_PROMPT);
    } catch {
      // clipboard blocked (e.g. insecure context): fall back to selecting it
      taRef.current?.select();
      try { document.execCommand('copy'); } catch { /* user can copy manually */ }
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <details className="panel">
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
        No GPX export? Turn screenshots into runs with any AI
      </summary>
      <p className="small dim" style={{ marginTop: 10 }}>
        Some apps (Nike Run Club) won't export GPX. Screenshot your run — or a
        whole list of runs — paste the instructions below into any AI chat
        (ChatGPT, Gemini, Claude), attach the screenshot, and it returns a CSV
        you save and drop above. Anyone can use the same instructions to get the
        same format.
      </p>
      <div className="row" style={{ margin: '4px 0 6px' }}>
        <button className="btn primary" onClick={copy}>
          {copied ? 'Copied ✓' : 'Copy AI instructions'}
        </button>
        <span className="tiny faint">paste into your AI chat, then attach a screenshot</span>
      </div>
      <textarea
        ref={taRef}
        readOnly
        value={AI_CONVERTER_PROMPT}
        rows={8}
        aria-label="AI converter instructions"
        onFocus={(e) => e.target.select()}
        style={{
          width: '100%',
          background: 'var(--bg)',
          border: '1px solid var(--line-strong)',
          color: 'var(--dim)',
          borderRadius: 3,
          padding: '8px',
          font: 'inherit',
          fontFamily: 'var(--mono)',
          fontSize: 11,
          lineHeight: 1.5,
          resize: 'vertical',
        }}
      />
      <p className="tiny faint" style={{ margin: '8px 0 0' }}>
        These become summary runs: they count toward shoe mileage and training
        load, but a screenshot has no GPS track, so there's no pace ribbon or
        splits. Double-check the numbers — anything the AI flags with "CHECK:"
        lands in that run's notes.
      </p>
    </details>
  );
}

/**
 * Post-import shoe prompt (§5): one dialog for the whole batch, defaulting
 * to the last-used shoe. Per-run override, or skip entirely — skipped runs
 * stay visible and flagged as unassigned, never dropped.
 */
function AssignModal({ imported, onDone }) {
  const { shoes, settings, assignShoe } = useStore();
  const assignable = shoes.filter((s) => s.status !== 'retired');
  const defaultShoe =
    assignable.find((s) => s.id === settings.lastShoeId)?.id ??
    assignable[0]?.id ??
    '';
  const [choices, setChoices] = useState(() =>
    Object.fromEntries(imported.map((a) => [a.id, defaultShoe]))
  );
  const { units } = settings;

  const setAll = (shoeId) =>
    setChoices(Object.fromEntries(imported.map((a) => [a.id, shoeId])));

  const save = async () => {
    const byShoe = new Map();
    for (const [actId, shoeId] of Object.entries(choices)) {
      if (!shoeId) continue;
      if (!byShoe.has(shoeId)) byShoe.set(shoeId, []);
      byShoe.get(shoeId).push(actId);
    }
    for (const [shoeId, ids] of byShoe) await assignShoe(ids, shoeId);
    onDone();
  };

  return (
    <Modal onClose={onDone} label="Assign shoes">
      <h2>Assign shoes — {imported.length} run{imported.length > 1 ? 's' : ''}</h2>
      {assignable.length === 0 ? (
        <p className="dim">
          No shoes to assign to yet. Add one on the <a href="#/shoes">Shoes</a> page —
          these runs will wait as unassigned.
        </p>
      ) : (
        <>
          <div className="row small" style={{ marginBottom: 10 }}>
            <span className="dim">all runs:</span>
            <select value="" onChange={(e) => e.target.value && setAll(e.target.value)}>
              <option value="">pick shoe…</option>
              {assignable.map((s) => (
                <option key={s.id} value={s.id}>{shoeDisplayName(s)}</option>
              ))}
              <option value="">leave unassigned</option>
            </select>
          </div>
          <table className="data small">
            <tbody>
              {imported.map((a) => (
                <tr key={a.id}>
                  <td className="num">{fmtDate(a.startTime)}</td>
                  <td className="r num">{fmtDist(a.distance, units)} {distUnit(units)}</td>
                  <td className="r num hide-sm">{fmtDur(a.movingTime)}</td>
                  <td className="r">
                    <select
                      value={choices[a.id] ?? ''}
                      onChange={(e) =>
                        setChoices((c) => ({ ...c, [a.id]: e.target.value }))
                      }
                    >
                      <option value="">unassigned</option>
                      {assignable.map((s) => (
                        <option key={s.id} value={s.id}>{shoeDisplayName(s)}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <div className="row" style={{ marginTop: 14 }}>
        {assignable.length > 0 && (
          <button className="btn primary" onClick={save}>Assign</button>
        )}
        <button className="btn" onClick={onDone}>
          {assignable.length > 0 ? 'Skip' : 'Close'}
        </button>
      </div>
    </Modal>
  );
}

export default function ImportPage() {
  const { importFiles } = useStore();
  const [drag, setDrag] = useState(false);
  const [progress, setProgress] = useState(null); // {done, total}
  const [result, setResult] = useState(null);
  const [assigning, setAssigning] = useState(null);
  const [logging, setLogging] = useState(false);
  const [loggedFlash, setLoggedFlash] = useState(false);
  const inputRef = useRef(null);
  const busy = progress !== null && result === null;

  const run = async (fileList) => {
    const files = Array.from(fileList).filter((f) =>
      /\.(gpx|csv)$/i.test(f.name)
    );
    const skippedNonGpx = fileList.length - files.length;
    if (files.length === 0) {
      setResult({ imported: [], duplicates: [], failures: [], warnings: [], skippedNonGpx });
      return;
    }
    setResult(null);
    setProgress({ done: 0, total: files.length });
    const res = await importFiles(files, (done, total) =>
      setProgress({ done, total })
    );
    setResult({ ...res, skippedNonGpx });
    setProgress(null);
    // CSV rows may arrive with a shoe already matched — only prompt for the rest.
    const needShoe = res.imported.filter((a) => !a.shoeId);
    if (needShoe.length > 0) setAssigning(needShoe);
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDrag(false);
    if (!busy) run(e.dataTransfer.files);
  };

  const pct = useMemo(
    () => (progress ? Math.round((progress.done / progress.total) * 100) : 0),
    [progress]
  );

  return (
    <>
      <div
        className={`dropzone ${drag ? 'over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        onClick={() => !busy && inputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !busy) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        role="button"
        tabIndex={0}
        aria-label="Import GPX files"
      >
        {busy ? (
          <>
            <p className="num" style={{ margin: '0 0 10px' }}>
              {progress.done} / {progress.total} files
            </p>
            <div className="progress-track" style={{ maxWidth: 380, margin: '0 auto' }}>
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </>
        ) : (
          <>
            <p style={{ margin: 0 }}>Drop GPX or CSV files here — or tap to pick</p>
            <p className="tiny faint" style={{ margin: '6px 0 0' }}>
              Bulk exports welcome. Re-importing a file is a no-op, not a double-count.
            </p>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept=".gpx,.csv,text/csv"
          multiple
          hidden
          onChange={(e) => {
            run(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      <div className="panel" style={{ marginTop: 12 }}>
        <h2>No GPS file?</h2>
        <div className="row">
          <button className="btn primary" onClick={() => setLogging(true)}>
            Log a run
          </button>
          <button className="btn" onClick={downloadTemplate}>
            Download CSV template
          </button>
          {loggedFlash && <span className="small" style={{ color: 'var(--ok)' }}>run saved</span>}
        </div>
        <p className="tiny faint" style={{ margin: '8px 0 0' }}>
          Log treadmill or watch-less runs directly, or fill the CSV template in a
          spreadsheet (date, distance, duration, type, shoe, notes…) and drop it
          above. These runs count toward shoe mileage and training load; the pace
          ribbon needs a GPX track.
        </p>
      </div>

      <ScreenshotHelp />

      {result && (
        <div className="panel" style={{ marginTop: 12 }}>
          <h2>Import result</h2>
          <p className="small" style={{ margin: '0 0 4px' }}>
            <span className="num">{result.imported.length}</span> imported
            {result.duplicates.length > 0 && (
              <> · <span className="num">{result.duplicates.length}</span> duplicates skipped</>
            )}
            {result.skippedNonGpx > 0 && (
              <> · <span className="num">{result.skippedNonGpx}</span> unsupported files ignored</>
            )}
          </p>
          {result.warnings?.length > 0 && (
            <ul className="small" style={{ color: 'var(--warn)', margin: '6px 0 0', paddingLeft: 18 }}>
              {result.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          {result.failures.length > 0 && (
            <>
              <p className="small" style={{ color: 'var(--danger)', margin: '8px 0 4px' }}>
                {result.failures.length} failed:
              </p>
              <ul className="small dim" style={{ margin: 0, paddingLeft: 18 }}>
                {result.failures.map((f) => (
                  <li key={f.file}>
                    <span className="num">{f.file}</span> — {f.error}
                  </li>
                ))}
              </ul>
            </>
          )}
          {result.imported.length > 0 && !assigning && (
            <p className="small" style={{ margin: '8px 0 0' }}>
              <a href="#/activities">View activities</a>
            </p>
          )}
        </div>
      )}

      {assigning && (
        <AssignModal imported={assigning} onDone={() => setAssigning(null)} />
      )}
      {logging && (
        <LogRunModal
          onDone={(saved) => {
            setLogging(false);
            if (saved) {
              setLoggedFlash(true);
              setTimeout(() => setLoggedFlash(false), 2500);
            }
          }}
        />
      )}
    </>
  );
}
