const QUEUE_KEY = 'crisis_mapping_offline_queue_v1';
const PHOTO_DB_NAME = 'crisis_mapping_offline_media_v1';
const PHOTO_DB_VERSION = 1;
const PHOTO_STORE_NAME = 'photos';

function getIndexedDB() {
  if (typeof window !== 'undefined' && window.indexedDB) {
    return window.indexedDB;
  }
  if (typeof indexedDB !== 'undefined') {
    return indexedDB;
  }
  return null;
}

function openPhotoDb() {
  return new Promise((resolve, reject) => {
    const idb = getIndexedDB();
    if (!idb) {
      const err = new Error('IndexedDB is unavailable in this browser.');
      err.code = 'IDB_UNAVAILABLE';
      reject(err);
      return;
    }

    let request;
    try {
      request = idb.open(PHOTO_DB_NAME, PHOTO_DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PHOTO_STORE_NAME)) {
        db.createObjectStore(PHOTO_STORE_NAME, { keyPath: 'localId' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB.'));
  });
}

function generateLocalId() {
  return `offline_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export async function saveOfflinePhoto(localId, file) {
  if (!localId || !file) {
    throw new Error('localId and file are required to save an offline photo.');
  }
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      try {
        db.close();
      } catch {
        // ignore close errors
      }
      fn(value);
    };

    try {
      const tx = db.transaction(PHOTO_STORE_NAME, 'readwrite');
      const store = tx.objectStore(PHOTO_STORE_NAME);
      const record = {
        localId,
        blob: file,
        name: file.name || 'incident-photo.jpg',
        type: file.type || 'image/jpeg',
        size: typeof file.size === 'number' ? file.size : 0,
        savedAt: new Date().toISOString(),
      };
      const req = store.put(record);
      req.onerror = () => finish(reject, req.error || new Error('Failed to store offline photo.'));
      tx.oncomplete = () => finish(resolve, record);
      tx.onerror = () => finish(reject, tx.error || new Error('Failed to commit offline photo.'));
      tx.onabort = () => finish(reject, tx.error || new Error('Offline photo storage aborted.'));
    } catch (err) {
      finish(reject, err);
    }
  });
}

export async function getOfflinePhoto(localId) {
  if (!localId) return null;
  let db;
  try {
    db = await openPhotoDb();
  } catch {
    return null;
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      try {
        db.close();
      } catch {
        // ignore close errors
      }
      resolve(value);
    };

    try {
      const tx = db.transaction(PHOTO_STORE_NAME, 'readonly');
      const store = tx.objectStore(PHOTO_STORE_NAME);
      const req = store.get(localId);
      req.onsuccess = () => finish(req.result || null);
      req.onerror = () => finish(null);
      tx.onerror = () => finish(null);
      tx.onabort = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

export async function restoreOfflinePhotoFile(localId) {
  const record = await getOfflinePhoto(localId);
  if (!record || !record.blob) return null;

  const { blob, name = 'incident-photo.jpg', type = 'image/jpeg' } = record;
  if (typeof File === 'function') {
    if (blob instanceof File && blob.name === name && blob.type === type) {
      return blob;
    }
    try {
      return new File([blob], name, { type: type || blob.type || 'image/jpeg' });
    } catch {
      return blob;
    }
  }
  return blob;
}

export async function deleteOfflinePhoto(localId) {
  if (!localId) return;
  let db;
  try {
    db = await openPhotoDb();
  } catch {
    return;
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        db.close();
      } catch {
        // ignore close errors
      }
      resolve();
    };

    try {
      const tx = db.transaction(PHOTO_STORE_NAME, 'readwrite');
      const store = tx.objectStore(PHOTO_STORE_NAME);
      const req = store.delete(localId);
      req.onerror = () => finish();
      tx.oncomplete = () => finish();
      tx.onerror = () => finish();
      tx.onabort = () => finish();
    } catch {
      finish();
    }
  });
}

const FIELD_LABELS = {
  title: 'Incident Title',
  category: 'Category',
  severity: 'Severity',
  latitude: 'Latitude',
  longitude: 'Longitude',
  location_name: 'Location Name',
  reported_by: 'Reported By',
  reporter_type: 'Reporter Type',
  reporter_organization: 'Organization',
  reporter_contact: 'Contact Number',
  reporter_email: 'Email',
};

function formatFieldLabel(field) {
  if (!field) return '';
  if (FIELD_LABELS[field]) return FIELD_LABELS[field];
  return field
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function isClientErrorStatus(status) {
  return typeof status === 'number' && status >= 400 && status < 500;
}

export async function parseApiErrorResponse(response) {
  const status = response?.status ?? 0;
  let data = null;

  try {
    data = await response.json();
  } catch {
    data = null;
  }

  const messages = [];

  if (Array.isArray(data?.errors) && data.errors.length > 0) {
    for (const item of data.errors) {
      if (typeof item === 'string' && item.trim()) {
        messages.push(item.trim());
        continue;
      }
      if (item && typeof item === 'object') {
        const rawMsg = typeof item.msg === 'string' ? item.msg.trim() : typeof item.message === 'string' ? item.message.trim() : '';
        const field = item.path || item.param || '';
        const label = formatFieldLabel(field);

        if (rawMsg && rawMsg.toLowerCase() !== 'invalid value') {
          messages.push(rawMsg);
        } else if (label) {
          messages.push(`${label} is invalid`);
        } else if (rawMsg) {
          messages.push(rawMsg);
        }
      }
    }
  } else if (typeof data?.error === 'string' && data.error.trim()) {
    messages.push(data.error.trim());
  } else if (typeof data?.message === 'string' && data.message.trim()) {
    messages.push(data.message.trim());
  }

  const uniqueMessages = Array.from(new Set(messages));
  if (uniqueMessages.length === 0) {
    const fallback = status
      ? `Server returned HTTP ${status}${response?.statusText ? ` (${response.statusText})` : ''}`
      : 'Submission rejected by server';
    uniqueMessages.push(fallback);
  }

  return {
    status,
    messages: uniqueMessages,
    summary: uniqueMessages.join('; '),
  };
}

export function getOfflineQueue() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineReport(reportData, options = {}) {
  const queue = getOfflineQueue();
  const localId = options.localId || generateLocalId();
  const entry = {
    ...reportData,
    source_channel: 'offline_sync',
    _queued_at: new Date().toISOString(),
    _local_id: localId,
    ...(options.hadPhoto ? { _had_photo: true } : {}),
    ...(options.photoSaved
      ? {
          _photo_saved: true,
          _photo_name: options.photoName || 'incident-photo.jpg',
          _photo_type: options.photoType || 'image/jpeg',
          _photo_size: typeof options.photoSize === 'number' ? options.photoSize : 0,
        }
      : {}),
  };
  queue.push(entry);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  return entry;
}

export async function enqueueOfflineReportWithPhoto(reportData, photoFile = null) {
  const localId = generateLocalId();
  if (!photoFile) {
    const entry = enqueueOfflineReport(reportData, { localId });
    return { entry, photoSaved: false, photoWarning: null };
  }

  try {
    await saveOfflinePhoto(localId, photoFile);
    const entry = enqueueOfflineReport(reportData, {
      localId,
      hadPhoto: true,
      photoSaved: true,
      photoName: photoFile.name || 'incident-photo.jpg',
      photoType: photoFile.type || 'image/jpeg',
      photoSize: typeof photoFile.size === 'number' ? photoFile.size : 0,
    });
    return { entry, photoSaved: true, photoWarning: null };
  } catch (err) {
    const isQuotaError =
      err?.name === 'QuotaExceededError' ||
      err?.code === 22 ||
      /quota/i.test(String(err?.message || ''));
    const entry = enqueueOfflineReport(reportData, {
      localId,
      hadPhoto: true,
      photoSaved: false,
    });
    const photoWarning = isQuotaError
      ? 'Photo not saved offline: Browser storage quota was exceeded, so only text fields were queued. Please re-attach your photo when you are back online.'
      : 'Photo not saved offline: Offline photo storage is unavailable in this browser, so only text fields were queued. Please re-attach your photo when you are back online.';
    return { entry, photoSaved: false, photoWarning };
  }
}

export function removeOfflineReport(localId) {
  const next = getOfflineQueue().filter((item) => item._local_id !== localId);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(next));
  if (localId) {
    deleteOfflinePhoto(localId).catch(() => {});
  }
  return next;
}

export async function syncOfflineQueue(options = {}) {
  const { skipClientErrors = false } = options;
  const queue = getOfflineQueue();
  if (queue.length === 0) return { synced: 0, failed: 0, remaining: 0 };

  let synced = 0;
  let failed = 0;
  const remaining = [];

  for (const item of queue) {
    if (skipClientErrors && isClientErrorStatus(item._last_status)) {
      remaining.push(item);
      continue;
    }

    try {
      const formData = new FormData();
      Object.entries(item).forEach(([key, val]) => {
        if (!key.startsWith('_') && val !== undefined && val !== null) {
          formData.append(key, val);
        }
      });

      if (item._local_id && (item._photo_saved || item._had_photo)) {
        const storedPhoto = await getOfflinePhoto(item._local_id);
        if (storedPhoto && storedPhoto.blob) {
          formData.append(
            'photo',
            storedPhoto.blob,
            storedPhoto.name || item._photo_name || 'incident-photo.jpg'
          );
        }
      }

      const response = await fetch('/api/incidents', {
        method: 'POST',
        body: formData,
      });

      if (response.ok) {
        synced += 1;
        if (item._local_id) {
          await deleteOfflinePhoto(item._local_id).catch(() => {});
        }
      } else {
        const parsedError = await parseApiErrorResponse(response);
        failed += 1;
        remaining.push({
          ...item,
          _last_status: response.status,
          _last_error: parsedError.summary,
        });
      }
    } catch {
      failed += 1;
      remaining.push({
        ...item,
        _last_status: null,
        _last_error: 'Network unreachable — will retry when online',
      });
    }
  }

  localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  return { synced, failed, remaining: remaining.length };
}
