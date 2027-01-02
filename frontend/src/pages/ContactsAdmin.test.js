import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ContactsAdmin from './ContactsAdmin';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('ContactsAdmin page', () => {
  let container;
  let root;
  const originalFetch = global.fetch;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function setInputValue(input, value) {
    const prototype = Object.getPrototypeOf(input);
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
    act(() => {
      descriptor.set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  test('filters subscribers, toggles active status, and previews/sends targeted alert', async () => {
    const sampleContacts = [
      {
        id: 1,
        name: 'Alice Ndlovu',
        email: 'alice@example.com',
        area_filter: 'Cowdray Park',
        categories: ['flood'],
        min_severity: 'high',
        is_active: true,
        created_at: '2026-01-10T00:00:00Z',
      },
      {
        id: 2,
        name: 'Bheki Sibanda',
        email: 'bheki@example.com',
        area_filter: 'Khami',
        categories: ['fire'],
        min_severity: 'low',
        is_active: false,
        created_at: '2026-01-11T00:00:00Z',
      },
    ];

    const fetchMock = jest.fn((url, options = {}) => {
      if (url.startsWith('/api/contacts?status=all')) {
        return Promise.resolve({
          ok: true,
          json: async () => sampleContacts,
        });
      }
      if (url === '/api/contacts/1' && options.method === 'PATCH') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ ...sampleContacts[0], is_active: false }),
        });
      }
      if (url === '/api/contacts/alerts/preview') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matched_count: 1, sample_recipients: [sampleContacts[0]] }),
        });
      }
      if (url === '/api/contacts/alerts/send') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            matched_count: 1,
            sent_count: 1,
            failed_count: 0,
            channel: 'dry-run',
            message: 'Recorded dry-run alert for 1 matched subscriber(s).',
          }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    global.fetch = fetchMock;

    await act(async () => {
      root.render(<ContactsAdmin />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelectorAll('tbody tr').length).toBe(2);

    // Filter by area text
    const searchInput = container.querySelector(
      'input[aria-label="Filter subscribers by name, email, or area"]'
    );
    setInputValue(searchInput, 'Cowdray');
    expect(container.querySelectorAll('tbody tr').length).toBe(1);
    expect(container.textContent).toContain('Alice Ndlovu');

    // Toggle active status on Alice
    const toggleBtn = container.querySelector('.status-toggle-btn');
    await act(async () => {
      toggleBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/contacts/1',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ is_active: false }),
      })
    );

    // Open Send Targeted Alert composer and verify preview + dispatch
    const composerBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Send Targeted Alert')
    );
    await act(async () => {
      composerBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Matched recipients: 1');

    setInputValue(container.querySelector('#alert-subject'), 'Flood Warning');
    setInputValue(container.querySelector('#alert-message'), 'Move to higher ground.');

    const alertForm = container.querySelector('form.targeted-alert-form');
    await act(async () => {
      alertForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Recorded dry-run alert for 1 matched subscriber(s).');
  });
});
