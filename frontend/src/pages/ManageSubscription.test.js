import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ManageSubscription from './ManageSubscription';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('ManageSubscription page', () => {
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

  async function renderAt(initialEntry) {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/subscriptions/manage/:token" element={<ManageSubscription />} />
            <Route path="/" element={<div>Home</div>} />
          </Routes>
        </MemoryRouter>
      );
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  test('loads subscriber filters, saves edits, and unsubscribes in one click', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          contact: {
            id: 1,
            name: 'Nomsa Dube',
            email: 'nomsa@example.com',
            area_filter: 'Ward 14',
            categories: ['flood'],
            min_severity: 'high',
            is_active: true,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          message: 'Your alert preferences have been updated.',
          contact: {
            id: 1,
            name: 'Nomsa Dube',
            email: 'nomsa@example.com',
            area_filter: 'Ward 14',
            categories: ['flood', 'fire'],
            min_severity: 'medium',
            is_active: true,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          message: 'You have been unsubscribed from crisis alerts.',
          contact: {
            id: 1,
            name: 'Nomsa Dube',
            email: 'nomsa@example.com',
            area_filter: 'Ward 14',
            categories: ['flood', 'fire'],
            min_severity: 'medium',
            is_active: false,
          },
        }),
      });
    global.fetch = fetchMock;

    await renderAt('/subscriptions/manage/test-token-123');

    expect(container.textContent).toContain('Nomsa Dube');
    expect(container.querySelector('#manage-area-filter').value).toBe('Ward 14');

    // Toggle Fire category and select Medium severity
    const firePill = Array.from(container.querySelectorAll('.manage-category-pill')).find(
      (btn) => btn.textContent.trim() === 'Fire'
    );
    const mediumBtn = Array.from(container.querySelectorAll('.manage-severity-btn')).find(
      (btn) => btn.textContent.trim() === 'Medium'
    );
    act(() => {
      firePill.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      mediumBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // Save preferences
    const form = container.querySelector('form.manage-form');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/contacts/manage/test-token-123',
      expect.objectContaining({ method: 'PATCH' })
    );
    expect(container.textContent).toContain('Your alert preferences have been updated.');

    // Click Unsubscribe
    const unsubBtn = container.querySelector('.btn-unsubscribe');
    await act(async () => {
      unsubBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    const unsubBody = JSON.parse(fetchMock.mock.calls[2][1].body);
    expect(unsubBody).toEqual({ is_active: false });
    expect(container.textContent).toContain('You have been unsubscribed from crisis alerts.');
    expect(container.textContent).toContain('Unsubscribed');
  });
});
