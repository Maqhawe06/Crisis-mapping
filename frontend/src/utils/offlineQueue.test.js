import {
  getOfflineQueue,
  enqueueOfflineReport,
  removeOfflineReport,
  syncOfflineQueue,
  parseApiErrorResponse,
  isClientErrorStatus,
} from './offlineQueue';

const QUEUE_KEY = 'crisis_mapping_offline_queue_v1';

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
    const entry = enqueueOfflineReport(
      { title: 'Bridge collapse', location_name: 'Khami' },
      { hadPhoto: true }
    );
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
});
