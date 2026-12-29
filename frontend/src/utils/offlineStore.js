export const DB_NAME = 'crisis_mapping_offline_db';
export const DB_VERSION = 1;
export const STORE_NAME = 'queued_reports';
export const LEGACY_QUEUE_KEY = 'crisis_mapping_offline_queue_v1';
export const MAX_PHOTO_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

let dbPromise = null;
let migrationPromise = null;
let idbUnavailable = false;

export function isQuotaExceededError(err) {
  if (!err) return false;
  const name = err.name || '';
  const message = String(err.message || '').toLowerCase();
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err.code === 22 ||
    err.code === 1014 ||
    message.includes('quota')
  );
}

function getIndexedDB() {
  if (typeof window !== 'undefined' && window.indexedDB) {
    return window.indexedDB;
  }
  return null;
}

function openDatabase() {
  if (idbUnavailable) {
    return Promise.resolve(null);
  }
  if (dbPromise) {
    return dbPromise;
  }

  const idb = getIndexedDB();
  if (!idb) {
    idbUnavailable = true;
    return Promise.resolve(null);
  }

  dbPromise = new Promise((resolve) => {
    try {
      const request = idb.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: '_local_id' });
        }
      };
      request.onsuccess = (event) => {
        resolve(event.target.result);
      };
      request.onerror = () => {
        idbUnavailable = true;
        dbPromise = null;
        resolve(null);
      };
      request.onblocked = () => {
        resolve(null);
      };
    } catch {
      idbUnavailable = true;
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function readLocalStorageQueue() {
  try {
    const raw = localStorage.getItem(LEGACY_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalStorageQueue(items) {
  try {
    const serializable = items.map((item) => {
      const copy = { ...item };
      delete copy._photo_blob;
      if (!copy._photo_blob) {
        copy._photo_meta = null;
      }
      return copy;
    });
    localStorage.setItem(LEGACY_QUEUE_KEY, JSON.stringify(serializable));
    return true;
  } catch {
    return false;
  }
}

export function normalizeQueuedEntry(rawItem, index = 0) {
  const localId =
    rawItem._local_id ||
    `offline_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 7)}`;
  const validStatuses = ['pending', 'needs_fix', 'server_error'];
  let status = validStatuses.includes(rawItem._status) ? rawItem._status : 'pending';
  if (!validStatuses.includes(rawItem._status) && typeof rawItem._last_status === 'number') {
    if (rawItem._last_status >= 400 && rawItem._last_status < 500) {
      status = 'needs_fix';
    } else if (rawItem._last_status >= 500) {
      status = 'server_error';
    }
  }

  return {
    ...rawItem,
    _local_id: localId,
    _queued_at: rawItem._queued_at || new Date().toISOString(),
    _status: status,
    _last_error: rawItem._last_error ?? null,
    _field_errors: rawItem._field_errors ?? null,
    _photo_blob: rawItem._photo_blob ?? null,
    _photo_meta: rawItem._photo_meta ?? null,
    _photo_dropped_reason: rawItem._photo_dropped_reason ?? null,
  };
}

function idbPut(db, entry) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(entry);
      req.onerror = () => reject(req.error || new Error('IndexedDB put failed'));
      tx.oncomplete = () => resolve(entry);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    } catch (err) {
      reject(err);
    }
  });
}

function idbGetAll(db) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error || new Error('IndexedDB getAll failed'));
    } catch (err) {
      reject(err);
    }
  });
}

function idbGet(db, localId) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(localId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('IndexedDB get failed'));
    } catch (err) {
      reject(err);
    }
  });
}

function idbDelete(db, localId) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(localId);
      req.onerror = () => reject(req.error || new Error('IndexedDB delete failed'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete transaction failed'));
    } catch (err) {
      reject(err);
    }
  });
}

export async function migrateLegacyQueue() {
  if (migrationPromise) {
    return migrationPromise;
  }

  migrationPromise = (async () => {
    const db = await openDatabase();
    if (!db) {
      return { migrated: 0, usingIndexedDB: false };
    }

    const legacyItems = readLocalStorageQueue();
    if (legacyItems.length === 0) {
      // Clean up empty legacy key if it exists as "[]"
      try {
        if (localStorage.getItem(LEGACY_QUEUE_KEY) !== null) {
          localStorage.removeItem(LEGACY_QUEUE_KEY);
        }
      } catch {
        // Ignore storage errors
      }
      return { migrated: 0, usingIndexedDB: true };
    }

    let migrated = 0;
    for (let i = 0; i < legacyItems.length; i += 1) {
      const normalized = normalizeQueuedEntry(legacyItems[i], i);
      await idbPut(db, normalized);
      migrated += 1;
    }

    try {
      localStorage.removeItem(LEGACY_QUEUE_KEY);
    } catch {
      // Ignore storage errors
    }

    return { migrated, usingIndexedDB: true };
  })().catch((err) => {
    migrationPromise = null;
    throw err;
  });

  return migrationPromise;
}

function sortEntries(entries) {
  return [...entries].sort((a, b) => {
    const tA = new Date(a._queued_at || 0).getTime();
    const tB = new Date(b._queued_at || 0).getTime();
    return tA - tB;
  });
}

export async function getAllQueuedReports() {
  await migrateLegacyQueue();
  const db = await openDatabase();
  if (!db) {
    return sortEntries(readLocalStorageQueue().map((item, idx) => normalizeQueuedEntry(item, idx)));
  }

  try {
    const rows = await idbGetAll(db);
    return sortEntries(rows.map((item, idx) => normalizeQueuedEntry(item, idx)));
  } catch {
    return sortEntries(readLocalStorageQueue().map((item, idx) => normalizeQueuedEntry(item, idx)));
  }
}

export async function getQueuedReport(localId) {
  await migrateLegacyQueue();
  const db = await openDatabase();
  if (!db) {
    const found = readLocalStorageQueue().find((item) => item._local_id === localId);
    return found ? normalizeQueuedEntry(found) : null;
  }

  try {
    const row = await idbGet(db, localId);
    return row ? normalizeQueuedEntry(row) : null;
  } catch {
    const found = readLocalStorageQueue().find((item) => item._local_id === localId);
    return found ? normalizeQueuedEntry(found) : null;
  }
}

export async function putQueuedReport(entry, photoFile = undefined) {
  await migrateLegacyQueue();

  let photoBlob = entry._photo_blob ?? null;
  let photoMeta = entry._photo_meta ?? null;
  let photoDropped = false;
  let photoDropReason = entry._photo_dropped_reason ?? null;

  if (photoFile !== undefined) {
    if (photoFile) {
      if (photoFile.size > MAX_PHOTO_SIZE_BYTES) {
        photoBlob = null;
        photoMeta = null;
        photoDropped = true;
        photoDropReason = 'Photo exceeds the 5 MB offline storage limit and was not saved locally.';
      } else {
        photoBlob = photoFile;
        photoMeta = {
          name: photoFile.name || 'incident-photo.jpg',
          type: photoFile.type || 'image/jpeg',
          size: photoFile.size || 0,
        };
        photoDropReason = null;
      }
    } else {
      photoBlob = null;
      photoMeta = null;
      photoDropReason = null;
    }
  }

  const record = normalizeQueuedEntry({
    ...entry,
    _photo_blob: photoBlob,
    _photo_meta: photoMeta,
    _photo_dropped_reason: photoDropReason,
  });

  const db = await openDatabase();
  if (!db) {
    const hadPhoto = Boolean(record._photo_blob);
    if (hadPhoto) {
      photoDropped = true;
      photoDropReason =
        'IndexedDB is unavailable in this browser mode; report saved as text only without photo.';
    }
    const textRecord = {
      ...record,
      _photo_blob: null,
      _photo_meta: null,
      _photo_dropped_reason: photoDropReason,
    };
    const list = readLocalStorageQueue();
    const idx = list.findIndex((item) => item._local_id === textRecord._local_id);
    if (idx >= 0) {
      list[idx] = textRecord;
    } else {
      list.push(textRecord);
    }
    writeLocalStorageQueue(list);
    return { entry: textRecord, photoDropped, photoDropReason };
  }

  try {
    await idbPut(db, record);
    return { entry: record, photoDropped, photoDropReason };
  } catch (err) {
    if (isQuotaExceededError(err) && record._photo_blob) {
      photoDropped = true;
      photoDropReason =
        'Browser storage quota exceeded; report saved locally without the attached photo.';
      const textOnlyRecord = {
        ...record,
        _photo_blob: null,
        _photo_meta: null,
        _photo_dropped_reason: photoDropReason,
      };
      try {
        await idbPut(db, textOnlyRecord);
        return { entry: textOnlyRecord, photoDropped, photoDropReason };
      } catch {
        // Fall through to localStorage fallback
      }
    }

    const hadPhoto = Boolean(record._photo_blob);
    if (hadPhoto && !photoDropReason) {
      photoDropped = true;
      photoDropReason =
        'Could not store photo in IndexedDB; report saved as text only without photo.';
    }
    const fallbackRecord = {
      ...record,
      _photo_blob: null,
      _photo_meta: null,
      _photo_dropped_reason: photoDropReason,
    };
    const list = readLocalStorageQueue();
    const idx = list.findIndex((item) => item._local_id === fallbackRecord._local_id);
    if (idx >= 0) {
      list[idx] = fallbackRecord;
    } else {
      list.push(fallbackRecord);
    }
    writeLocalStorageQueue(list);
    return { entry: fallbackRecord, photoDropped, photoDropReason };
  }
}

export async function deleteQueuedReport(localId) {
  await migrateLegacyQueue();
  const db = await openDatabase();
  if (!db) {
    const next = readLocalStorageQueue().filter((item) => item._local_id !== localId);
    writeLocalStorageQueue(next);
    return sortEntries(next.map((item, idx) => normalizeQueuedEntry(item, idx)));
  }

  try {
    await idbDelete(db, localId);
  } catch {
    const next = readLocalStorageQueue().filter((item) => item._local_id !== localId);
    writeLocalStorageQueue(next);
  }
  return getAllQueuedReports();
}

export function resetOfflineStoreForTests() {
  dbPromise = null;
  migrationPromise = null;
  idbUnavailable = false;
}
