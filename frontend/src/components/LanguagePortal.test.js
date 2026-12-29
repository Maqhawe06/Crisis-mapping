import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { LanguageProvider } from '../context/LanguageContext';
import LanguagePortal from './LanguagePortal';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('../utils/analytics', () => ({
  trackOutcome: jest.fn(),
}));

const QUEUE_KEY = 'crisis_mapping_offline_queue_v1';

function setInputValue(input, value) {
  const prototype =
    input.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : input.tagName === 'SELECT'
        ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
  descriptor.set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function ReportRouteInspector() {
  const location = useLocation();
  return (
    <div data-testid="report-page">
      <pre data-testid="report-state">{JSON.stringify(location.state)}</pre>
    </div>
  );
}

const UNPINNED_DRAFT = {
  title: 'Flash flood near bridge',
  description: 'Water rising quickly near bridge, 12 people stranded.',
  category: 'flood',
  severity: 'critical',
  latitude: -20.15,
  longitude: 28.5833,
  location_name: 'Bulawayo (Unpinned - Verify on Map)',
  location_matched: false,
  affected_people: 12,
  affected_women: 4,
  affected_children: 3,
  affected_elderly: 1,
  affected_disabilities: 0,
};

const MATCHED_DRAFT = {
  ...UNPINNED_DRAFT,
  title: 'Khami Bridge Flood',
  location_name: 'Khami / Pumula South, Bulawayo',
  latitude: -20.1492,
  longitude: 28.4981,
  location_matched: true,
};

describe('LanguagePortal editable drafts, form handoff, offline recovery, and modal controls', () => {
  let container;
  let root;

  beforeEach(() => {
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    global.fetch = jest.fn();
    Object.defineProperty(window.navigator, 'onLine', {
      value: true,
      configurable: true,
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    jest.useRealTimers();
    jest.resetAllMocks();
  });

  async function renderPortal(props = {}) {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <LanguageProvider>
            <LanguagePortal {...props} />
            <Routes>
              <Route path="/" element={<div data-testid="home-page">Home</div>} />
              <Route path="/report" element={<ReportRouteInspector />} />
              <Route path="/incidents" element={<div data-testid="incidents-page">Incidents</div>} />
            </Routes>
          </LanguageProvider>
        </MemoryRouter>
      );
    });
  }

  async function triggerDraftResponse(draftReport = UNPINNED_DRAFT, reply = 'Draft ready.') {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        reply,
        engine: 'local_multilingual_assistant',
        model: null,
        draft_report: draftReport,
      }),
    });

    const sosBtn = container.querySelector('.portal-chip.urgent');
    await act(async () => {
      sosBtn.click();
    });
  }

  test('renders editable draft fields and shows unpinned location warning when location_matched is false', async () => {
    await renderPortal();
    await triggerDraftResponse(UNPINNED_DRAFT);

    expect(container.querySelector('.portal-location-warning')).not.toBeNull();
    expect(container.querySelector('input[name="title"]').value).toBe(UNPINNED_DRAFT.title);
    expect(container.querySelector('textarea[name="description"]').value).toBe(UNPINNED_DRAFT.description);
    expect(container.querySelector('select[name="category"]').value).toBe('flood');
    expect(container.querySelector('select[name="severity"]').value).toBe('critical');
    expect(container.querySelector('input[name="location_name"]').value).toBe(UNPINNED_DRAFT.location_name);
    expect(container.querySelector('input[name="latitude"]').value).toBe('-20.15');
    expect(container.querySelector('input[name="longitude"]').value).toBe('28.5833');
    expect(container.querySelector('input[name="affected_people"]').value).toBe('12');

    // Sending a matched draft hides the unpinned warning
    await triggerDraftResponse(MATCHED_DRAFT);
    expect(container.querySelector('.portal-location-warning')).toBeNull();
  });

  test('submits edited draft fields with source_channel set to ai_portal and clamps negative affected counts', async () => {
    jest.useFakeTimers();
    const onIncidentCreated = jest.fn();
    await renderPortal({ onIncidentCreated });
    await triggerDraftResponse(UNPINNED_DRAFT);

    await act(async () => {
      setInputValue(container.querySelector('input[name="title"]'), 'Updated Flood Alert');
      setInputValue(container.querySelector('textarea[name="description"]'), 'Updated field details');
      setInputValue(container.querySelector('select[name="category"]'), 'infrastructure');
      setInputValue(container.querySelector('select[name="severity"]'), 'high');
      setInputValue(container.querySelector('input[name="location_name"]'), 'Luveve, Bulawayo');
      setInputValue(container.querySelector('input[name="latitude"]'), '-20.1114');
      setInputValue(container.querySelector('input[name="longitude"]'), '28.5256');
      setInputValue(container.querySelector('input[name="affected_people"]'), '45');
      setInputValue(container.querySelector('input[name="affected_women"]'), '-5');
      setInputValue(container.querySelector('.portal-reporter-input'), 'Nomsa Dube');
    });

    // Negative affected count is clamped to 0
    expect(container.querySelector('input[name="affected_women"]').value).toBe('0');

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ id: 101 }),
    });

    const submitBtn = container.querySelector('.btn-submit-draft');
    await act(async () => {
      submitBtn.click();
    });

    expect(global.fetch).toHaveBeenCalledTimes(2);
    const [url, options] = global.fetch.mock.calls[1];
    expect(url).toBe('/api/incidents');
    expect(options.method).toBe('POST');
    expect(options.body).toBeInstanceOf(FormData);
    expect(options.body.get('title')).toBe('Updated Flood Alert');
    expect(options.body.get('description')).toBe('Updated field details');
    expect(options.body.get('category')).toBe('infrastructure');
    expect(options.body.get('severity')).toBe('high');
    expect(options.body.get('location_name')).toBe('Luveve, Bulawayo');
    expect(options.body.get('latitude')).toBe('-20.1114');
    expect(options.body.get('longitude')).toBe('28.5256');
    expect(options.body.get('affected_people')).toBe('45');
    expect(options.body.get('affected_women')).toBe('0');
    expect(options.body.get('reported_by')).toBe('Nomsa Dube');
    expect(options.body.get('source_channel')).toBe('ai_portal');
    expect(onIncidentCreated).toHaveBeenCalledTimes(1);

    act(() => {
      jest.advanceTimersByTime(950);
    });
    expect(container.querySelector('[data-testid="incidents-page"]')).not.toBeNull();
  });

  test('validates coordinate ranges before submission and blocks invalid draft without queueing', async () => {
    await renderPortal();
    await triggerDraftResponse(UNPINNED_DRAFT);

    await act(async () => {
      setInputValue(container.querySelector('input[name="latitude"]'), '120');
      setInputValue(container.querySelector('input[name="longitude"]'), '200');
    });

    await act(async () => {
      container.querySelector('.btn-submit-draft').click();
    });

    // Only the AI assistant call happened; /api/incidents was not called
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert.textContent).toContain('Latitude must be a number between -90 and 90');
    expect(alert.textContent).toContain('Longitude must be a number between -180 and 180');
    expect(localStorage.getItem(QUEUE_KEY)).toBeNull();
  });

  test('HTTP 400 validation error displays inline alert, preserves draft edits, does not queue offline, and clears on new draft', async () => {
    await renderPortal();
    await triggerDraftResponse(MATCHED_DRAFT);

    await act(async () => {
      setInputValue(container.querySelector('input[name="title"]'), 'Edited Title Preserved');
    });

    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({
        errors: [{ msg: 'Title is too short', path: 'title' }],
      }),
    });

    await act(async () => {
      container.querySelector('.btn-submit-draft').click();
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert.textContent).toContain('Title is too short');
    expect(alert.textContent).toContain('not queued offline');
    expect(localStorage.getItem(QUEUE_KEY)).toBeNull();
    // Active draft edits remain intact
    expect(container.querySelector('input[name="title"]').value).toBe('Edited Title Preserved');

    // A new AI draft clears submitError
    await triggerDraftResponse(UNPINNED_DRAFT);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  test('HTTP 500 server error shows Retry Submit and Save Offline Instead controls and preserves edits', async () => {
    await renderPortal();
    await triggerDraftResponse(MATCHED_DRAFT);

    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Database temporarily unavailable' }),
    });

    await act(async () => {
      container.querySelector('.btn-submit-draft').click();
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert.textContent).toContain('Database temporarily unavailable');
    expect(localStorage.getItem(QUEUE_KEY)).toBeNull();

    const retryBtn = container.querySelector('.btn-portal-retry');
    const saveOfflineBtn = container.querySelector('.btn-portal-save-offline');
    expect(retryBtn).not.toBeNull();
    expect(saveOfflineBtn).not.toBeNull();

    // Save Offline Instead queues the draft
    await act(async () => {
      saveOfflineBtn.click();
    });

    const queued = JSON.parse(localStorage.getItem(QUEUE_KEY));
    expect(queued).toHaveLength(1);
    expect(queued[0].title).toBe(MATCHED_DRAFT.title);
    expect(container.querySelector('[role="alert"]').textContent).toContain('Saved to Offline Queue');
  });

  test('queues automatically when offline or when network request fails', async () => {
    await renderPortal();
    await triggerDraftResponse(MATCHED_DRAFT);

    // 1. Offline mode
    Object.defineProperty(window.navigator, 'onLine', {
      value: false,
      configurable: true,
    });

    await act(async () => {
      container.querySelector('.btn-submit-draft').click();
    });

    expect(global.fetch).toHaveBeenCalledTimes(1); // Only the AI call
    expect(JSON.parse(localStorage.getItem(QUEUE_KEY))).toHaveLength(1);
    expect(container.querySelector('[role="alert"]').textContent).toContain('Offline Queue');

    // 2. Online but fetch rejects (network failure)
    Object.defineProperty(window.navigator, 'onLine', {
      value: true,
      configurable: true,
    });
    global.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await act(async () => {
      container.querySelector('.btn-submit-draft').click();
    });

    expect(JSON.parse(localStorage.getItem(QUEUE_KEY))).toHaveLength(2);
    expect(container.querySelector('[role="alert"]').textContent).toContain('Network unreachable');
  });

  test('Edit in Full Form closes portal and navigates to /report with prefillDraft and reporterName state', async () => {
    await renderPortal();
    await triggerDraftResponse(UNPINNED_DRAFT);

    await act(async () => {
      setInputValue(container.querySelector('input[name="title"]'), 'Custom Portal Draft');
      setInputValue(container.querySelector('.portal-reporter-input'), 'Thabo Moyo');
    });

    await act(async () => {
      container.querySelector('.btn-edit-full-form').click();
    });

    // Portal closed and navigated to /report
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    const stateNode = container.querySelector('[data-testid="report-state"]');
    expect(stateNode).not.toBeNull();
    const state = JSON.parse(stateNode.textContent);
    expect(state.reporterName).toBe('Thabo Moyo');
    expect(state.prefillDraft.title).toBe('Custom Portal Draft');
    expect(state.prefillDraft.source_channel).toBe('ai_portal');
  });

  test('dismisses modal via header close button and Escape key', async () => {
    await renderPortal();
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    const closeBtn = container.querySelector('.ai-portal-close-btn');
    expect(closeBtn).not.toBeNull();
    await act(async () => {
      closeBtn.click();
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    // Re-render fresh portal and test Escape dismissal
    localStorage.clear();
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await renderPortal();
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
});
