import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import LanguagePortal from './LanguagePortal';
import { LanguageProvider, useLanguage } from '../context/LanguageContext';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function PortalHarness() {
  const { openPortal, selectLanguage } = useLanguage();
  return (
    <div>
      <button type="button" id="open-assistant-trigger" onClick={openPortal}>
        Open Assistant Trigger
      </button>
      <button type="button" id="switch-nd" onClick={() => selectLanguage('nd')}>
        Switch ND
      </button>
      <button type="button" id="switch-sn" onClick={() => selectLanguage('sn')}>
        Switch SN
      </button>
      <LanguagePortal />
    </div>
  );
}

function renderPortal() {
  return (
    <MemoryRouter>
      <LanguageProvider>
        <PortalHarness />
      </LanguageProvider>
    </MemoryRouter>
  );
}

describe('LanguagePortal AI Assistant drawer', () => {
  let container;
  let root;
  const originalFetch = global.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    global.fetch = jest.fn();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function render(ui) {
    act(() => {
      root.render(ui);
    });
  }

  function click(element) {
    act(() => {
      element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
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

  async function flushPromises() {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  test('stays closed by default with no blocking first-run modal', () => {
    render(renderPortal());

    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  test('opens as accessible slide-over dialog and closes via Escape with focus restoration', () => {
    render(renderPortal());

    const trigger = container.querySelector('#open-assistant-trigger');
    trigger.focus();
    click(trigger);

    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('ai-drawer-title');

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });

    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  test('localizes all drawer UI strings in IsiNdebele and ChiShona with no double arrows', () => {
    render(renderPortal());

    click(container.querySelector('#switch-nd'));
    click(container.querySelector('#open-assistant-trigger'));

    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('Umsizi we-AI');
    expect(dialog.textContent).not.toContain('AI Assistant');
    expect(dialog.textContent).not.toContain('→→');
    const ndInput = dialog.querySelector('.portal-chat-form input[type="text"]');
    expect(ndInput.getAttribute('placeholder')).toMatch(/Chaza ingozi ngesiNdebele/i);

    click(container.querySelector('#switch-sn'));
    expect(dialog.textContent).toContain('Mubatsiri we-AI');
    expect(dialog.textContent).not.toContain('→→');
    const snInput = dialog.querySelector('.portal-chat-form input[type="text"]');
    expect(snInput.getAttribute('placeholder')).toMatch(/Tsanangura njodzi iri kuitika neChiShona/i);
  });

  test('shows visible error with retry on failed draft submission and sends web_ai_portal source_channel on retry', async () => {
    const draftReport = {
      title: 'Flash Flood in Mzilikazi',
      description: 'Water rising rapidly',
      category: 'flood',
      severity: 'critical',
      location_name: 'Mzilikazi',
      latitude: -20.15,
      longitude: 28.58,
      affected_people: 30,
    };

    let incidentAttempts = 0;
    global.fetch.mockImplementation(async (url) => {
      const target = String(url);
      if (target.includes('/api/ai/assistant')) {
        return {
          ok: true,
          json: async () => ({
            reply: 'Extracted draft report.',
            draft_report: draftReport,
          }),
        };
      }
      if (target.includes('/api/incidents')) {
        incidentAttempts += 1;
        if (incidentAttempts === 1) {
          return {
            ok: false,
            status: 500,
            json: async () => ({ error: 'Database unavailable' }),
          };
        }
        return {
          ok: true,
          json: async () => ({ id: 99 }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });

    render(renderPortal());

    click(container.querySelector('#open-assistant-trigger'));

    const input = container.querySelector('.portal-chat-form input[type="text"]');
    setInputValue(input, 'SOS flood in Mzilikazi');
    const form = input.closest('form');
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    const submitBtn = container.querySelector('button.btn-submit-draft');
    expect(submitBtn).not.toBeNull();
    expect(submitBtn.textContent).toContain('Submit Emergency Report to EOC');

    click(submitBtn);
    await flushPromises();

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert.textContent).toContain('Could not submit the emergency report');

    const retryBtn = alert.querySelector('button');
    expect(retryBtn).not.toBeNull();
    click(retryBtn);
    await flushPromises();

    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog.textContent).toMatch(/Emergency report submitted/i);

    const incidentCall = global.fetch.mock.calls.find(([url]) => String(url).includes('/api/incidents'));
    expect(incidentCall).toBeDefined();
    expect(incidentCall[1].body).toBeInstanceOf(FormData);
    expect(incidentCall[1].body.get('source_channel')).toBe('web_ai_portal');
  });
});
