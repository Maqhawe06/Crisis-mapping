import {
  getOfflineQueue,
  enqueueOfflineReport,
  enqueueOfflineReportWithPhoto,
  getOfflinePhoto,
  restoreOfflinePhotoFile,
  removeOfflineReport,
  syncOfflineQueue,
  parseApiErrorResponse,
  isClientErrorStatus,
} from './offlineQueue';
import { validatePhotoFile, formatFileSize, formatPhotoType } from './photoValidation';

const QUEUE_KEY = 'crisis_mapping_offline_queue_v1';

function createMockIndexedDB({ failPutError = null } = {}) {
  const storeData = new Map();

  function makeRequest(executor) {
    const req = {};
    Promise.resolve().then(() => executor(req));
    return req;
  }

  return {
    storeData,
    open: jest.fn(() => {
      const db = {
        objectStoreNames: { contains: () => true },
        createObjectStore: jest.fn(),
        close: jest.fn(),
        transaction: () => {
          const tx = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            error: null,
            objectStore: () => ({
              put: (record) =>
                makeRequest((req) => {
                  if (failPutError) {
                    req.error = failPutError;
                    tx.error = failPutError;
                    if (req.onerror) req.onerror();
                    if (tx.onerror) tx.onerror();
                    return;
                  }
                  storeData.set(record.localId, record);
                  if (req.onsuccess) req.onsuccess();
                  if (tx.oncomplete) tx.oncomplete();
                }),
              get: (key) =>
                makeRequest((req) => {
                  req.result = storeData.get(key) || undefined;
                  if (req.onsuccess) req.onsuccess();
                  if (tx.oncomplete) tx.oncomplete();
                }),
              delete: (key) =>
                makeRequest((req) => {
                  storeData.delete(key);
                  if (req.onsuccess) req.onsuccess();
                  if (tx.oncomplete) tx.oncomplete();
                }),
            }),
          };
          return tx;
        },
      };

      return makeRequest((req) => {
        req.result = db;
        if (req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      });
    }),
  };
}

describe('offlineQueue utilities', () => {
  beforeEach(() => {
    localStorage.clear();
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  test('parseApiErrorResponse parses express-validator errors array and formats generic field messages', async () => {
    const response = {
      status: 400,
      statusText: 'Bad Request',
      json: async () => ({
        errors: [
          { msg: 'Title is required', path: 'title' },
          { msg: 'Invalid value', path: 'reporter_email' },
          { msg: 'Invalid value', path: 'location_name' },
        ],
      }),
    };

    const parsed = await parseApiErrorResponse(response);
    expect(parsed.status).toBe(400);
    expect(parsed.messages).toEqual([
      'Title is required',
      'Email is invalid',
      'Location Name is invalid',
    ]);
    expect(parsed.summary).toBe('Title is required; Email is invalid; Location Name is invalid');
  });

  test('parseApiErrorResponse parses server error string and falls back when JSON fails', async () => {
    const serverRes = {
      status: 500,
      statusText: 'Internal Server Error',
      json: async () => ({ error: 'Database connection lost' }),
    };
    const parsedServer = await parseApiErrorResponse(serverRes);
    expect(parsedServer.messages).toEqual(['Database connection lost']);
    expect(parsedServer.summary).toBe('Database connection lost');

    const badJsonRes = {
      status: 502,
      statusText: 'Bad Gateway',
      json: async () => {
        throw new Error('Unexpected token');
      },
    };
    const parsedBadJson = await parseApiErrorResponse(badJsonRes);
    expect(parsedBadJson.summary).toBe('Server returned HTTP 502 (Bad Gateway)');
  });

  test('isClientErrorStatus identifies 4xx status codes only', () => {
    expect(isClientErrorStatus(400)).toBe(true);
    expect(isClientErrorStatus(422)).toBe(true);
    expect(isClientErrorStatus(499)).toBe(true);
    expect(isClientErrorStatus(500)).toBe(false);
    expect(isClientErrorStatus(200)).toBe(false);
    expect(isClientErrorStatus(null)).toBe(false);
    expect(isClientErrorStatus(undefined)).toBe(false);
  });

  test('enqueueOfflineReport preserves backward-compatible key and records optional photo flag', () => {
    const entry = enqueueOfflineReport({ title: 'Bridge collapse', location_name: 'Khami' }, { hadPhoto: true });
    const stored = JSON.parse(localStorage.getItem(QUEUE_KEY));

    expect(stored).toHaveLength(1);
    expect(stored[0]._local_id).toBe(entry._local_id);
    expect(stored[0].source_channel).toBe('offline_sync');
    expect(stored[0]._had_photo).toBe(true);
  });

  test('syncOfflineQueue attaches _last_status and _last_error on non-OK responses and returns counts', async () => {
    enqueueOfflineReport({ title: 'Valid Report', location_name: 'Bulawayo' });
    enqueueOfflineReport({ title: 'Invalid Email Report', reporter_email: 'bad-email' });
    enqueueOfflineReport({ title: 'Server Failure Report', location_name: 'Harare' });

    global.fetch
      .mockResolvedValueOnce({ ok: true, status: 201 })
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({
          errors: [{ msg: 'Invalid value', path: 'reporter_email' }],
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ error: 'SQLITE_BUSY: database is locked' }),
      });

    const result = await syncOfflineQueue();

    expect(result).toEqual({ synced: 1, failed: 2, remaining: 2 });

    const remaining = getOfflineQueue();
    expect(remaining).toHaveLength(2);
    expect(remaining[0].title).toBe('Invalid Email Report');
    expect(remaining[0]._last_status).toBe(400);
    expect(remaining[0]._last_error).toBe('Email is invalid');

    expect(remaining[1].title).toBe('Server Failure Report');
    expect(remaining[1]._last_status).toBe(500);
    expect(remaining[1]._last_error).toBe('SQLITE_BUSY: database is locked');
  });

  test('syncOfflineQueue skips 4xx items when skipClientErrors is true', async () => {
    localStorage.setItem(
      QUEUE_KEY,
      JSON.stringify([
        {
          _local_id: 'legacy_400',
          title: 'Bad 400 Item',
          _last_status: 400,
          _last_error: 'Email is invalid',
        },
        {
          _local_id: 'pending_item',
          title: 'Pending Item',
        },
      ])
    );

    global.fetch.mockResolvedValueOnce({ ok: true, status: 201 });

    const result = await syncOfflineQueue({ skipClientErrors: true });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ synced: 1, failed: 0, remaining: 1 });

    const remaining = getOfflineQueue();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]._local_id).toBe('legacy_400');
    expect(remaining[0]._last_status).toBe(400);
    expect(remaining[0]._last_error).toBe('Email is invalid');
  });

  test('removeOfflineReport removes only the targeted queued report', () => {
    const first = enqueueOfflineReport({ title: 'First' });
    const second = enqueueOfflineReport({ title: 'Second' });

    const next = removeOfflineReport(first._local_id);
    expect(next).toHaveLength(1);
    expect(next[0]._local_id).toBe(second._local_id);
  });

  test('enqueueOfflineReportWithPhoto persists photo in IndexedDB, syncOfflineQueue attaches photo to FormData and deletes blob on success', async () => {
    const mockIdb = createMockIndexedDB();
    const originalIdb = window.indexedDB;
    Object.defineProperty(window, 'indexedDB', { value: mockIdb, configurable: true });

    try {
      const photo = new File(['jpeg-bytes'], 'culvert.jpg', { type: 'image/jpeg' });
      const { entry, photoSaved, photoWarning } = await enqueueOfflineReportWithPhoto(
        { title: 'Collapsed culvert', location_name: 'Cowdray Park', reported_by: 'Thandi' },
        photo
      );

      expect(photoSaved).toBe(true);
      expect(photoWarning).toBeNull();
      expect(entry._photo_saved).toBe(true);
      expect(entry._photo_name).toBe('culvert.jpg');
      expect(entry._photo_type).toBe('image/jpeg');
      expect(entry._photo_size).toBe(photo.size);

      const storedRecord = await getOfflinePhoto(entry._local_id);
      expect(storedRecord).not.toBeNull();
      expect(storedRecord.name).toBe('culvert.jpg');
      expect(storedRecord.type).toBe('image/jpeg');

      const restoredFile = await restoreOfflinePhotoFile(entry._local_id);
      expect(restoredFile).not.toBeNull();
      expect(restoredFile.name).toBe('culvert.jpg');
      expect(restoredFile.type).toBe('image/jpeg');

      global.fetch.mockResolvedValueOnce({ ok: true, status: 201 });
      const syncResult = await syncOfflineQueue();
      expect(syncResult).toEqual({ synced: 1, failed: 0, remaining: 0 });

      expect(global.fetch).toHaveBeenCalledTimes(1);
      const [, fetchOptions] = global.fetch.mock.calls[0];
      expect(fetchOptions.body).toBeInstanceOf(FormData);
      const uploadedPhoto = fetchOptions.body.get('photo');
      expect(uploadedPhoto).not.toBeNull();
      expect(uploadedPhoto.name).toBe('culvert.jpg');

      // Blob deleted after successful sync
      expect(mockIdb.storeData.size).toBe(0);
    } finally {
      Object.defineProperty(window, 'indexedDB', { value: originalIdb, configurable: true });
    }
  });

  test('removeOfflineReport deletes the stored IndexedDB photo blob', async () => {
    const mockIdb = createMockIndexedDB();
    const originalIdb = window.indexedDB;
    Object.defineProperty(window, 'indexedDB', { value: mockIdb, configurable: true });

    try {
      const photo = new File(['png-bytes'], 'bridge.png', { type: 'image/png' });
      const { entry } = await enqueueOfflineReportWithPhoto({ title: 'Bridge washout' }, photo);
      expect(mockIdb.storeData.has(entry._local_id)).toBe(true);

      removeOfflineReport(entry._local_id);
      // Allow microtask delete to settle
      await new Promise((r) => setTimeout(r, 10));
      expect(mockIdb.storeData.has(entry._local_id)).toBe(false);
    } finally {
      Object.defineProperty(window, 'indexedDB', { value: originalIdb, configurable: true });
    }
  });

  test('enqueueOfflineReportWithPhoto falls back to text-only queuing with warning on QuotaExceededError', async () => {
    const quotaError = new Error('Storage quota exceeded');
    quotaError.name = 'QuotaExceededError';
    const mockIdb = createMockIndexedDB({ failPutError: quotaError });
    const originalIdb = window.indexedDB;
    Object.defineProperty(window, 'indexedDB', { value: mockIdb, configurable: true });

    try {
      const photo = new File(['webp-bytes'], 'large.webp', { type: 'image/webp' });
      const { entry, photoSaved, photoWarning } = await enqueueOfflineReportWithPhoto(
        { title: 'Flooded school' },
        photo
      );

      expect(photoSaved).toBe(false);
      expect(entry._had_photo).toBe(true);
      expect(entry._photo_saved).toBeUndefined();
      expect(photoWarning).toContain('Photo not saved offline');
      expect(photoWarning).toMatch(/quota/i);
    } finally {
      Object.defineProperty(window, 'indexedDB', { value: originalIdb, configurable: true });
    }
  });

  test('validatePhotoFile enforces JPEG/PNG/WebP and 5 MB limit', () => {
    const validJpg = new File(['abc'], 'a.jpg', { type: 'image/jpeg' });
    expect(validatePhotoFile(validJpg).valid).toBe(true);

    const invalidType = new File(['abc'], 'a.gif', { type: 'image/gif' });
    expect(validatePhotoFile(invalidType).valid).toBe(false);
    expect(validatePhotoFile(invalidType).error).toContain('JPEG, PNG, or WebP');

    const oversized = { name: 'big.png', type: 'image/png', size: 6 * 1024 * 1024 };
    expect(validatePhotoFile(oversized).valid).toBe(false);
    expect(validatePhotoFile(oversized).error).toContain('5 MB');

    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.0 MB');
    expect(formatPhotoType('image/webp')).toBe('WebP');
  });
});
