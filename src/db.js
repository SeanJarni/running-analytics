/*
 * IndexedDB layer. Two stores for activities on purpose:
 *   activities — summaries only (what lists/dashboards need). All loaded
 *                into memory at startup; a few KB each.
 *   tracks     — raw points + sample series, keyed by activity id. Loaded
 *                on demand (activity detail view, reprocessing). Hundreds
 *                of activities × ~0.5 MB would be too heavy to hold in
 *                React state.
 */

const DB_NAME = 'runlog';
const DB_VERSION = 1;

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('activities')) {
        const s = db.createObjectStore('activities', { keyPath: 'id' });
        s.createIndex('startTime', 'startTime');
        s.createIndex('dedupeKey', 'dedupeKey');
      }
      if (!db.objectStoreNames.contains('tracks')) {
        db.createObjectStore('tracks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('shoes')) {
        db.createObjectStore('shoes', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(db, store, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const result = fn(t.objectStore(store));
    t.oncomplete = () => resolve(result?.result ?? result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('transaction aborted'));
  });
}

export async function dbGet(store, key) {
  const db = await open();
  return tx(db, store, 'readonly', (s) => s.get(key));
}

export async function dbAll(store) {
  const db = await open();
  return tx(db, store, 'readonly', (s) => s.getAll());
}

export async function dbPut(store, value) {
  const db = await open();
  return tx(db, store, 'readwrite', (s) => s.put(value));
}

export async function dbBulkPut(store, values) {
  const db = await open();
  return tx(db, store, 'readwrite', (s) => {
    for (const v of values) s.put(v);
  });
}

export async function dbDelete(store, key) {
  const db = await open();
  return tx(db, store, 'readwrite', (s) => s.delete(key));
}

export function newId() {
  return crypto.randomUUID();
}
