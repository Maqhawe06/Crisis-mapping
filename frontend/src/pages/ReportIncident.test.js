import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import ReportIncident from './ReportIncident';
import { resetOfflineStoreForTests } from '../utils/offlineStore';
import { enqueueOfflineReport } from '../utils/offlineQueue';

jest.mock('./Map', () => function MockMap() {
  return <div data-testid="mock-map" />;
});

jest.mock('../utils/analytics', () => ({
  trackOutcome: jest.fn(),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function createInMemoryIndexedDB() {
  const stores = new Map();
  const makeReq = (fn) => {
    const req = {};
    Promise.resolve().then(() => fn(req));
    return req;
  };
  return {
    open(dbName) {
      const req = {};
      Promise.resolve().then(() => {
        if (!stores.has(dbName)) stores.set(dbName, new Map());
        const dbStores = stores.get(dbName);
        const db = {
          objectStoreNames: { contains: (n) => dbStores.has(n) },
          createObjectStore: (n) => {
            if (!dbStores.has(n)) dbStores.set(n, new Map());
            return {};
          },
          transaction: (storeName) => {
            if (!dbStores.has(storeName)) dbStores.set(storeName, new Map());
            const map = dbStores.get(storeName);
            const tx = {};
            const done = () => Promise.resolve().then(() => tx.oncomplete && tx.oncomplete());
            tx.objectStore = () => ({
              put: (val) =>
                makeReq((r) => {
                  map.set(val._local_id, val);
                  r.result = val._local_id;
                  if (r.onsuccess) r.onsuccess();
                  done();
                }),
              getAll: () =>
                makeReq((r) => {
                  r.result = Array.from(map.values());
                  if (r.onsuccess) r.onsuccess();
                  done();
                }),
              get: (k) =>
                makeReq((r) => {
                  r.result = map.get(k);
                  if (r.onsuccess) r.onsuccess();
                  done();
                }),
              delete: (k) =>
                makeReq((r) => {
                  map.delete(k);
                  if (r.onsuccess) r.onsuccess();
                  done();
                }),
            });
            return tx;
          },
        };
        if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: db } });
        req.result = db;
        if (req.onsuccess) req.onsuccess({ target: { result: db } });
      });
      return req;
    },
  };
}

async function flushPromises() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

describe('ReportIncident validation, server errors, offline photos, and queue drawer', () => {
  let container;
  let root;
  const originalFetch = global.fetch;
  const originalIndexedDB = window.indexedDB;

  beforeEach(() => {
    localStorage.clear();
    resetOfflineStoreForTests();
    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      writable: true,
      value: createInMemoryIndexedDB(),
    });
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    resetOfflineStoreForTests();
    global.fetch = originalFetch;
    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      writable: true,
      value: originalIndexedDB,
    });
    jest.restoreAllMocks();
  });

  async function renderPage(props = {}) {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <ReportIncident {...props} />
        </MemoryRouter>
      );
      await flushPromises();
    });
  }

  function setInputValue(input, value) {
    const prototype = Object.getPrototypeOf(input);
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
    act(() => {
      descriptor.set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  test('HTTP 400 marks invalid fields inline, shows role="alert" above Submit Report, does not queue offline, and leaves parseNotice empty', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        errors: [
          { path: 'location_name', msg: 'Invalid value' },
          { path: 'reporter_email', msg: 'Invalid value' },
        ],
      }),
    });

    await renderPage();

    setInputValue(container.querySelector('#incident-title'), 'Bridge washout');
    setInputValue(container.querySelector('#reported-by'), 'Nomsa Dube');
    setInputValue(container.querySelector('#reporter-email'), 'not-an-email');

    const form = container.querySelector('form.report-form');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flushPromises();
    });

    const locInput = container.querySelector('#location-name');
    expect(locInput.getAttribute('aria-invalid')).toBe('true');
    expect(container.querySelector('#location_name-error').textContent).toBe(
      'Location name is required.'
    );
    expect(container.querySelector('#reporter_email-error').textContent).toBe(
      'Email address is invalid.'
    );

    const alertBox = container.querySelector('.submit-feedback[role="alert"]');
    expect(alertBox).not.toBeNull();
    expect(alertBox.textContent).toContain('Location Name');

    // Must NOT enqueue offline and must NOT write to WhatsApp parseNotice
    expect(container.querySelector('.offline-queue-banner')).toBeNull();
    expect(container.querySelector('.whatsapp-ingest-card .parse-notice')).toBeNull();
  });

  test('HTTP 500 shows server error above form-actions with Retry Submit and Save Offline Instead actions', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Internal database failure' }),
    });

    await renderPage();

    setInputValue(container.querySelector('#incident-title'), 'Power substation fire');
    setInputValue(container.querySelector('#location-name'), 'Cowdray Park');
    setInputValue(container.querySelector('#reported-by'), 'Sipho Moyo');

    const form = container.querySelector('form.report-form');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flushPromises();
    });

    const alertBox = container.querySelector('.submit-feedback.server_error[role="alert"]');
    expect(alertBox).not.toBeNull();
    expect(alertBox.textContent).toContain('Internal database failure');

    const retryBtn = container.querySelector('.btn-feedback-retry');
    const saveOfflineBtn = container.querySelector('.btn-feedback-offline');
    expect(retryBtn).not.toBeNull();
    expect(saveOfflineBtn).not.toBeNull();
    expect(container.querySelector('.offline-queue-banner')).toBeNull();

    // Clicking "Save Offline Instead" enqueues locally and displays the Offline Queue Banner
    await act(async () => {
      saveOfflineBtn.click();
      await flushPromises();
    });

    expect(container.querySelector('.offline-queue-banner')).not.toBeNull();
    expect(container.querySelector('.offline-queue-banner').textContent).toContain(
      '1 Report Queued Offline'
    );
  });

  test('opens OfflineQueueDrawer from banner and supports Edit in Form, Retry, and Delete', async () => {
    const photo = new File(['image-data'], 'tsholotsho.jpg', { type: 'image/jpeg' });
    await enqueueOfflineReport(
      {
        title: 'Flash flood near Tsholotsho bridge',
        category: 'flood',
        severity: 'high',
        location_name: 'Tsholotsho Bridge',
        reported_by: 'Nomsa Dube',
        reporter_email: 'invalid',
      },
      photo,
      {
        localId: 'item_needs_fix',
        status: 'needs_fix',
        lastError: 'Email address is invalid.',
        fieldErrors: { reporter_email: 'Email address is invalid.' },
      }
    );

    await enqueueOfflineReport(
      {
        title: 'Burst water main in Cowdray Park',
        category: 'infrastructure',
        severity: 'medium',
        location_name: 'Cowdray Park',
        reported_by: 'Thabo Ncube',
      },
      null,
      { localId: 'item_pending', status: 'pending' }
    );

    await renderPage();

    const banner = container.querySelector('.offline-queue-banner');
    expect(banner).not.toBeNull();
    expect(banner.textContent).toContain('2 Reports Queued Offline');
    expect(banner.textContent).toContain('1 needs attention');

    // Open Review Queue drawer
    const reviewBtn = container.querySelector('.btn-review-queue');
    await act(async () => {
      reviewBtn.click();
      await flushPromises();
    });

    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('Offline Queue (2)');
    expect(dialog.textContent).toContain('Needs Fix');
    expect(dialog.textContent).toContain('Pending Sync');
    expect(dialog.textContent).toContain('Photo attached');
    expect(dialog.textContent).toContain('Email address is invalid.');

    // Delete the pending item
    const pendingCard = dialog.querySelector('[data-local-id="item_pending"]');
    await act(async () => {
      pendingCard.querySelector('.btn-drawer-delete').click();
      await flushPromises();
    });

    expect(container.querySelector('[role="dialog"]').textContent).toContain('Offline Queue (1)');

    // Edit the needs_fix item in form — restores fields, photo, and inline field error
    const needsFixCard = container.querySelector('[data-local-id="item_needs_fix"]');
    await act(async () => {
      needsFixCard.querySelector('.btn-drawer-edit').click();
      await flushPromises();
    });

    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector('#incident-title').value).toBe(
      'Flash flood near Tsholotsho bridge'
    );
    expect(container.querySelector('#reporter_email-error').textContent).toBe(
      'Email address is invalid.'
    );
    expect(container.querySelector('.attached-photo-pill').textContent).toContain(
      'tsholotsho.jpg'
    );
  });
});
