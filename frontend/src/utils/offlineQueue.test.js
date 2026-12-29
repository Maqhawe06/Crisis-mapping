import {
  getOfflineQueue,
  enqueueOfflineReport,
  removeOfflineReport,
  syncOfflineQueue,
  syncSingleOfflineReport,
  parseServerErrors,
  MAX_PHOTO_SIZE_BYTES,
  LEGACY_QUEUE_KEY,
} from './offlineQueue';
import { resetOfflineStoreForTests } from './offlineStore';

function createMockIndexedDB({ failPutWithQuota = false } = {}) {
  const stores = new Map();

  const makeRequest = (executor) => {
    const req = {};
    Promise.resolve().then(() => executor(req));
    return req;
  };

  return {
    _stores: stores,
    open(dbName) {
      const req = {};
      Promise.resolve().then(() => {
        if (!stores.has(dbName)) {
          stores.set(dbName, new Map());
        }
        const dbStores = stores.get(dbName);
        const db = {
          objectStoreNames: {
            contains: (name) => dbStores.has(name),
          },
          createObjectStore: (name) => {
            if (!dbStores.has(name)) {
              dbStores.set(name, new Map());
            }
            return {};
          },
          transaction: (storeName) => {
            if (!dbStores.has(storeName)) {
              dbStores.set(storeName, new Map());
            }
            const map = dbStores.get(storeName);
            const tx = {};
            const completeLater = () => {
              Promise.resolve().then(() => {
                if (tx.oncomplete) tx.oncomplete();
              });
            };
            const failLater = (error) => {
              Promise.resolve().then(() => {
                tx.error = error;
                if (tx.onerror) tx.onerror();
              });
            };

            tx.objectStore = () => ({
              put: (value) =>
                makeRequest((r) => {
                  if (failPutWithQuota && value._photo_blob) {
                    const quotaErr = new Error('Storage quota exceeded');
                    quotaErr.name = 'QuotaExceededError';
                    r.error = quotaErr;
                    if (r.onerror) r.onerror();
                    failLater(quotaErr);
                    return;
                  }
                  map.set(value._local_id, value);
                  r.result = value._local_id;
                  if (r.onsuccess) r.onsuccess();
                  completeLater();
                }),
              getAll: () =>
                makeRequest((r) => {
                  r.result = Array.from(map.values());
                  if (r.onsuccess) r.onsuccess();
                  completeLater();
                }),
              get: (key) =>
                makeRequest((r) => {
                  r.result = map.get(key) || undefined;
                  if (r.onsuccess) r.onsuccess();
                  completeLater();
                }),
              delete: (key) =>
                makeRequest((r) => {
                  map.delete(key);
                  if (r.onsuccess) r.onsuccess();
                  completeLater();
                }),
            });

            return tx;
          },
        };

        if (req.onupgradeneeded) {
          req.onupgradeneeded({ target: { result: db } });
        }
        req.result = db;
        if (req.onsuccess) {
          req.onsuccess({ target: { result: db } });
        }
      });
      return req;
    },
  };
}

describe('offlineQueue & IndexedDB offlineStore', () => {
  const originalIndexedDB = window.indexedDB;
  const originalFetch = global.fetch;

  beforeEach(() => {
    localStorage.clear();
    resetOfflineStoreForTests();
    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      writable: true,
      value: createMockIndexedDB(),
    });
  });

  afterEach(() => {
    localStorage.clear();
    resetOfflineStoreForTests();
    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      writable: true,
      value: originalIndexedDB,
    });
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('persists incident payload and photo blob in IndexedDB and reconstructs FormData on sync', async () => {
    const photo = new File(['fake-image-bytes'], 'bridge-flood.jpg', { type: 'image/jpeg' });

    const { entry, photoDropped } = await enqueueOfflineReport(
      {
        title: 'Flash flood near Tsholotsho bridge',
        category: 'flood',
        severity: 'high',
        location_name: 'Tsholotsho Bridge',
        latitude: -19.77,
        longitude: 27.75,
        reported_by: 'Nomsa Dube',
      },
      photo
    );

    expect(photoDropped).toBe(false);
    expect(entry._photo_blob).toBe(photo);
    expect(entry._photo_meta).toEqual({
      name: 'bridge-flood.jpg',
      type: 'image/jpeg',
      size: photo.size,
    });

    let capturedBody = null;
    global.fetch = jest.fn().mockImplementation(async (url, opts) => {
      capturedBody = opts.body;
      return {
        ok: true,
        status: 201,
        json: async () => ({ id: 42, photo_url: '/uploads/mock123' }),
      };
    });

    const syncRes = await syncOfflineQueue();
    expect(syncRes.synced).toBe(1);
    expect(syncRes.remaining).toBe(0);
    expect(capturedBody).toBeInstanceOf(FormData);
    expect(capturedBody.get('title')).toBe('Flash flood near Tsholotsho bridge');
    expect(capturedBody.get('photo')).toBeInstanceOf(File);
    expect(capturedBody.get('photo').name).toBe('bridge-flood.jpg');
  });

  test('migrates legacy localStorage queue entries into IndexedDB and clears legacy key', async () => {
    const legacyEntries = [
      {
        title: 'Legacy offline outage',
        category: 'infrastructure',
        severity: 'medium',
        location_name: 'Nkulumane',
        reported_by: 'Sipho Moyo',
        _local_id: 'legacy_1',
        _queued_at: '2026-01-01T10:00:00.000Z',
      },
      {
        title: 'Legacy 400 validation failure',
        category: 'flood',
        severity: 'high',
        location_name: 'Tsholotsho',
        reported_by: 'Nomsa Dube',
        _local_id: 'legacy_400',
        _queued_at: '2026-01-01T10:05:00.000Z',
        _last_status: 400,
        _last_error: 'Email address is invalid',
      },
      {
        title: 'Legacy 503 server failure',
        category: 'fire',
        severity: 'critical',
        location_name: 'Bulawayo',
        reported_by: 'Thabo Ncube',
        _local_id: 'legacy_503',
        _queued_at: '2026-01-01T10:10:00.000Z',
        _last_status: 503,
        _last_error: 'Service temporarily unavailable',
      },
    ];
    localStorage.setItem(LEGACY_QUEUE_KEY, JSON.stringify(legacyEntries));

    const items = await getOfflineQueue();
    expect(items).toHaveLength(3);
    expect(items[0]._local_id).toBe('legacy_1');
    expect(items[0].title).toBe('Legacy offline outage');
    expect(items[0]._status).toBe('pending');
    expect(items[1]._local_id).toBe('legacy_400');
    expect(items[1]._status).toBe('needs_fix');
    expect(items[1]._last_error).toBe('Email address is invalid');
    expect(items[2]._local_id).toBe('legacy_503');
    expect(items[2]._status).toBe('server_error');
    expect(items[2]._last_error).toBe('Service temporarily unavailable');
    expect(localStorage.getItem(LEGACY_QUEUE_KEY)).toBeNull();
  });

  test('enforces 5 MB photo size cap and saves report as text-only', async () => {
    const hugePhoto = {
      name: 'huge-photo.png',
      type: 'image/png',
      size: MAX_PHOTO_SIZE_BYTES + 1024,
    };

    const { entry, photoDropped, photoDropReason } = await enqueueOfflineReport(
      { title: 'Large photo report', location_name: 'Bulawayo', reported_by: 'Tester' },
      hugePhoto
    );

    expect(photoDropped).toBe(true);
    expect(photoDropReason).toContain('5 MB');
    expect(entry._photo_blob).toBeNull();
    expect(entry._photo_meta).toBeNull();
  });

  test('falls back to text-only storage in IndexedDB when QuotaExceededError occurs', async () => {
    resetOfflineStoreForTests();
    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      writable: true,
      value: createMockIndexedDB({ failPutWithQuota: true }),
    });

    const photo = new File(['abc'], 'evidence.jpg', { type: 'image/jpeg' });
    const { entry, photoDropped, photoDropReason } = await enqueueOfflineReport(
      { title: 'Quota test report', location_name: 'Cowdray Park', reported_by: 'Tester' },
      photo
    );

    expect(photoDropped).toBe(true);
    expect(photoDropReason).toContain('quota');
    expect(entry._photo_blob).toBeNull();

    const stored = await getOfflineQueue();
    expect(stored).toHaveLength(1);
    expect(stored[0].title).toBe('Quota test report');
  });

  test('falls back to localStorage text-only queue when IndexedDB is unavailable', async () => {
    resetOfflineStoreForTests();
    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    const photo = new File(['abc'], 'private-mode.jpg', { type: 'image/jpeg' });
    const { entry, photoDropped } = await enqueueOfflineReport(
      { title: 'Private browsing report', location_name: 'Khami', reported_by: 'Tester' },
      photo
    );

    expect(photoDropped).toBe(true);
    expect(entry._photo_blob).toBeNull();

    const stored = await getOfflineQueue();
    expect(stored).toHaveLength(1);
    expect(stored[0].title).toBe('Private browsing report');
    expect(localStorage.getItem(LEGACY_QUEUE_KEY)).not.toBeNull();

    const afterDelete = await removeOfflineReport(entry._local_id);
    expect(afterDelete).toHaveLength(0);
  });

  test('marks HTTP 400 failures as needs_fix with parsed error and skips them during automatic sync', async () => {
    await enqueueOfflineReport({
      title: 'Invalid email report',
      location_name: 'Tsholotsho',
      reported_by: 'Nomsa',
      reporter_email: 'bad-email',
    });

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        errors: [{ path: 'reporter_email', msg: 'Invalid value' }],
      }),
    });

    const firstSync = await syncOfflineQueue();
    expect(firstSync.synced).toBe(0);
    expect(firstSync.failed).toBe(1);
    expect(firstSync.queue[0]._status).toBe('needs_fix');
    expect(firstSync.queue[0]._last_error).toBe('Email address is invalid.');
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Automatic sync must skip needs_fix items without making another network call
    const secondSync = await syncOfflineQueue();
    expect(secondSync.skippedNeedsFix).toBe(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Manual single-item retry still attempts submission
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ id: 99 }),
    });
    const retryRes = await syncSingleOfflineReport(firstSync.queue[0]._local_id);
    expect(retryRes.ok).toBe(true);
    expect(retryRes.queue).toHaveLength(0);
  });

  test('parseServerErrors maps express-validator arrays and server error objects cleanly', () => {
    const parsed400 = parseServerErrors(400, {
      errors: [
        { path: 'location_name', msg: 'Invalid value' },
        { path: 'title', msg: 'Title is required' },
      ],
    });
    expect(parsed400.fieldErrors.location_name).toBe('Location name is required.');
    expect(parsed400.fieldErrors.title).toBe('Title is required');
    expect(parsed400.summaryMessage).toContain('Location Name');
    expect(parsed400.summaryMessage).toContain('Incident Title');

    const parsed500 = parseServerErrors(500, { error: 'Database connection lost' });
    expect(parsed500.summaryMessage).toBe('Database connection lost');
  });
});
