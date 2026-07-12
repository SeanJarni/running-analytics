import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { dbAll, dbBulkPut, dbDelete, dbGet, dbPut, newId } from './db.js';
import { parseGPX } from './gpx/parse.js';
import { deriveActivity, hrProfile } from './gpx/derive.js';
import {
  assignZones,
  classifyActivity,
  detectSegments,
} from './analysis/segments.js';
import { bestEfforts } from './analysis/efforts.js';
import { csvToRuns, buildManualActivity, matchShoe } from './import/manual.js';

export const DEFAULT_SETTINGS = {
  units: 'mi',
  speedFloor: 0.6, // m/s — configurable moving-time floor (§5)
  pauseGap: 30, // s
  hrLo: 130,
  hrHi: 150,
  thresholdSpeed: null, // m/s; null = estimate per-activity
  lastShoeId: null,
};

export const DEFAULT_SHOE_THRESHOLD_MI = 400;

const StoreCtx = createContext(null);
export const useStore = () => useContext(StoreCtx);

/** Everything derived+persisted for one parsed GPX file. */
function buildActivity(parsed, derived, filename, settings) {
  const segments = assignZones(
    detectSegments(derived.samples),
    settings.thresholdSpeed
  );
  const classification = classifyActivity(
    segments,
    derived.movingTime,
    derived.distance
  );
  const { cum, samples, ...summary } = derived;
  return {
    activity: {
      id: newId(),
      filename,
      name: parsed.name,
      sport: parsed.sport,
      source: 'gpx',
      notes: null,
      ...summary,
      segments,
      classification,
      classificationOverride: null,
      bests: bestEfforts(cum),
      hrProfile: hrProfile(samples),
      shoeId: null,
    },
    track: { points: parsed.points, samples },
  };
}

function isDuplicate(existing, startTime, distance) {
  if (startTime === null) return false; // timeless files can't be matched reliably
  for (const a of existing) {
    if (a.startTime === null) continue;
    if (
      Math.abs(a.startTime - startTime) < 60000 &&
      Math.abs(a.distance - distance) < Math.max(50, distance * 0.02)
    ) {
      return true;
    }
  }
  return false;
}

const yieldToUI = () => new Promise((r) => setTimeout(r, 0));

export function StoreProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [activities, setActivities] = useState([]);
  const [shoes, setShoes] = useState([]);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);

  useEffect(() => {
    (async () => {
      const [acts, sh, st] = await Promise.all([
        dbAll('activities'),
        dbAll('shoes'),
        dbGet('settings', 'app'),
      ]);
      acts.sort((a, b) => (b.startTime ?? 0) - (a.startTime ?? 0));
      setActivities(acts);
      setShoes(sh);
      if (st) setSettings({ ...DEFAULT_SETTINGS, ...st.value });
      setReady(true);
    })().catch((e) => {
      console.error('store init failed', e);
      setReady(true);
    });
  }, []);

  /**
   * Chunked import: one file per macrotask so a bulk import of hundreds of
   * files never blocks the UI thread for long. Returns per-file outcomes.
   */
  const importFiles = useCallback(
    async (files, onProgress) => {
      const imported = [];
      const duplicates = [];
      const failures = [];
      const warnings = [];
      // snapshot; extended as we import so an intra-batch duplicate is caught
      let known = activities.map((a) => ({
        startTime: a.startTime,
        distance: a.distance,
      }));
      const list = Array.from(files);
      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        try {
          const text = await file.text();
          if (file.name.toLowerCase().endsWith('.csv')) {
            // Filled-in template: each row becomes a summary-only run.
            const { runs, errors } = csvToRuns(text);
            for (const err of errors) {
              failures.push({ file: file.name, error: err });
            }
            for (const run of runs) {
              if (isDuplicate(known, run.startTime, run.distance)) {
                duplicates.push(`${file.name} (${new Date(run.startTime).toLocaleDateString()})`);
                continue;
              }
              const shoe = matchShoe(run.shoeName, shoes);
              if (run.shoeName && !shoe) {
                warnings.push(
                  `${file.name}: shoe "${run.shoeName}" not found — run imported unassigned`
                );
              }
              const activity = buildManualActivity(run, {
                id: newId(),
                source: 'csv',
                filename: file.name,
                shoeId: shoe?.id ?? null,
              });
              await dbPut('activities', activity);
              imported.push(activity);
              known.push({ startTime: activity.startTime, distance: activity.distance });
            }
          } else {
            const parsed = parseGPX(text, file.name);
            const derived = deriveActivity(parsed.points, settings);
            if (!derived) throw new Error('fewer than 2 usable points after cleaning');
            if (isDuplicate(known, derived.startTime, derived.distance)) {
              duplicates.push(file.name);
            } else {
              const { activity, track } = buildActivity(
                parsed,
                derived,
                file.name,
                settings
              );
              await dbPut('activities', activity);
              await dbPut('tracks', { id: activity.id, ...track });
              imported.push(activity);
              known.push({ startTime: activity.startTime, distance: activity.distance });
            }
          }
        } catch (e) {
          failures.push({ file: file.name, error: e.message });
        }
        onProgress?.(i + 1, list.length);
        await yieldToUI();
      }
      if (imported.length) {
        setActivities((prev) =>
          [...imported, ...prev].sort(
            (a, b) => (b.startTime ?? 0) - (a.startTime ?? 0)
          )
        );
      }
      return { imported, duplicates, failures, warnings };
    },
    [activities, settings, shoes]
  );

  /** "Log a run" form: build, persist, insert. No dedupe — explicit intent. */
  const addManualRun = useCallback(
    async (run) => {
      const activity = buildManualActivity(run, {
        id: newId(),
        source: 'manual',
        shoeId: run.shoeId ?? null,
      });
      await dbPut('activities', activity);
      setActivities((prev) =>
        [activity, ...prev].sort((a, b) => (b.startTime ?? 0) - (a.startTime ?? 0))
      );
      if (run.shoeId) {
        const next = { ...settings, lastShoeId: run.shoeId };
        setSettings(next);
        await dbPut('settings', { key: 'app', value: next });
      }
      return activity;
    },
    [settings]
  );

  const updateActivities = useCallback(async (updated) => {
    await dbBulkPut('activities', updated);
    const byId = new Map(updated.map((a) => [a.id, a]));
    setActivities((prev) => prev.map((a) => byId.get(a.id) ?? a));
  }, []);

  const assignShoe = useCallback(
    async (activityIds, shoeId) => {
      const byId = new Map(activities.map((a) => [a.id, a]));
      const updated = activityIds
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((a) => ({ ...a, shoeId }));
      await updateActivities(updated);
      if (shoeId) {
        const next = { ...settings, lastShoeId: shoeId };
        setSettings(next);
        await dbPut('settings', { key: 'app', value: next });
      }
    },
    [activities, settings, updateActivities]
  );

  const setClassification = useCallback(
    async (id, label) => {
      const a = activities.find((x) => x.id === id);
      if (!a) return;
      await updateActivities([
        { ...a, classificationOverride: label === a.classification ? null : label },
      ]);
    },
    [activities, updateActivities]
  );

  /** Shallow field update (notes, name, …) on one activity. */
  const patchActivity = useCallback(
    async (id, patch) => {
      const a = activities.find((x) => x.id === id);
      if (!a) return;
      await updateActivities([{ ...a, ...patch }]);
    },
    [activities, updateActivities]
  );

  const deleteActivity = useCallback(async (id) => {
    await dbDelete('activities', id);
    await dbDelete('tracks', id);
    setActivities((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const saveShoe = useCallback(async (shoe) => {
    const record = shoe.id ? shoe : { ...shoe, id: newId() };
    await dbPut('shoes', record);
    setShoes((prev) => {
      const i = prev.findIndex((s) => s.id === record.id);
      if (i === -1) return [...prev, record];
      const next = [...prev];
      next[i] = record;
      return next;
    });
    return record;
  }, []);

  // Deleting a shoe never deletes activities: they revert to unassigned (§4).
  const deleteShoe = useCallback(
    async (id) => {
      await dbDelete('shoes', id);
      setShoes((prev) => prev.filter((s) => s.id !== id));
      const orphaned = activities
        .filter((a) => a.shoeId === id)
        .map((a) => ({ ...a, shoeId: null }));
      if (orphaned.length) await updateActivities(orphaned);
    },
    [activities, updateActivities]
  );

  const saveSettings = useCallback(
    async (patch) => {
      const next = { ...settings, ...patch };
      setSettings(next);
      await dbPut('settings', { key: 'app', value: next });
      return next;
    },
    [settings]
  );

  const loadTrack = useCallback((id) => dbGet('tracks', id), []);

  /**
   * Re-derive every activity from its stored raw points — used when the
   * speed floor / pause gap / threshold pace settings change. Chunked.
   */
  const reprocessAll = useCallback(
    async (nextSettings, onProgress) => {
      const s = { ...settings, ...nextSettings };
      const updated = [];
      for (let i = 0; i < activities.length; i++) {
        const a = activities[i];
        const track = await dbGet('tracks', a.id);
        if (track) {
          const derived = deriveActivity(track.points, s);
          if (derived) {
            const parsed = { name: a.name, sport: a.sport, points: track.points };
            const { activity, track: newTrack } = buildActivity(
              parsed,
              derived,
              a.filename,
              s
            );
            const merged = {
              ...activity,
              id: a.id,
              shoeId: a.shoeId,
              classificationOverride: a.classificationOverride,
              notes: a.notes ?? null, // user text survives reprocessing
            };
            await dbPut('activities', merged);
            await dbPut('tracks', { id: a.id, ...newTrack });
            updated.push(merged);
          }
        }
        onProgress?.(i + 1, activities.length);
        await yieldToUI();
      }
      const byId = new Map(updated.map((a) => [a.id, a]));
      setActivities((prev) => prev.map((a) => byId.get(a.id) ?? a));
    },
    [activities, settings]
  );

  const value = useMemo(
    () => ({
      ready,
      activities,
      shoes,
      settings,
      importFiles,
      addManualRun,
      patchActivity,
      assignShoe,
      setClassification,
      deleteActivity,
      saveShoe,
      deleteShoe,
      saveSettings,
      loadTrack,
      reprocessAll,
    }),
    [
      ready,
      activities,
      shoes,
      settings,
      importFiles,
      addManualRun,
      patchActivity,
      assignShoe,
      setClassification,
      deleteActivity,
      saveShoe,
      deleteShoe,
      saveSettings,
      loadTrack,
      reprocessAll,
    ]
  );

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}
