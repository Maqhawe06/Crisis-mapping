import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider, useLanguage, TRANSLATIONS, translateKey } from './LanguageContext';
import Navbar from '../components/Navbar';
import ReportIncident from '../pages/ReportIncident';
import en from '../locales/en';
import nd from '../locales/nd';
import sn from '../locales/sn';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('../pages/Map', () => () => <div data-testid="mock-map" />);

jest.mock('../utils/analytics', () => ({
  trackOutcome: jest.fn(),
}));

jest.mock('../utils/offlineQueue', () => ({
  enqueueOfflineReport: () => {},
  getOfflineQueue: () => [],
  removeOfflineReport: () => {},
  syncOfflineQueue: () => Promise.resolve({ synced: 0, failed: 0 }),
  parseApiErrorResponse: () => Promise.resolve({}),
  isClientErrorStatus: () => false,
}));

function flattenKeys(obj, prefix = '') {
  const result = {};
  Object.keys(obj).forEach((key) => {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    const value = obj[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, flattenKeys(value, fullKey));
    } else {
      result[fullKey] = value;
    }
  });
  return result;
}

function extractPlaceholders(str) {
  const matches = str.match(/\{(\w+)\}/g) || [];
  return [...new Set(matches)].sort();
}

describe('Locale dictionary parity', () => {
  const flatEn = flattenKeys(en);
  const flatNd = flattenKeys(nd);
  const flatSn = flattenKeys(sn);
  const enKeys = Object.keys(flatEn).sort();

  test('en, nd, and sn have identical key sets', () => {
    expect(Object.keys(flatNd).sort()).toEqual(enKeys);
    expect(Object.keys(flatSn).sort()).toEqual(enKeys);
  });

  test('every translation value in en, nd, and sn is a non-empty string', () => {
    [
      ['en', flatEn],
      ['nd', flatNd],
      ['sn', flatSn],
    ].forEach(([locale, dict]) => {
      Object.entries(dict).forEach(([key, val]) => {
        expect({ locale, key, valid: typeof val === 'string' && val.trim().length > 0 }).toEqual({
          locale,
          key,
          valid: true,
        });
      });
    });
  });

  test('interpolation placeholders match between en, nd, and sn', () => {
    enKeys.forEach((key) => {
      const expected = extractPlaceholders(flatEn[key]);
      expect({ locale: 'nd', key, placeholders: extractPlaceholders(flatNd[key]) }).toEqual({
        locale: 'nd',
        key,
        placeholders: expected,
      });
      expect({ locale: 'sn', key, placeholders: extractPlaceholders(flatSn[key]) }).toEqual({
        locale: 'sn',
        key,
        placeholders: expected,
      });
    });
  });
});

describe('translateKey helper', () => {
  test('resolves nested dot-keys and flat keys across locales', () => {
    expect(translateKey('en', 'report.pageTitle')).toBe(en.report.pageTitle);
    expect(translateKey('nd', 'report.pageTitle')).toBe(nd.report.pageTitle);
    expect(translateKey('sn', 'report.pageTitle')).toBe(sn.report.pageTitle);
    expect(translateKey('nd', 'navDashboard')).toBe(nd.navDashboard);
  });

  test('interpolates named placeholders', () => {
    expect(translateKey('en', 'report.queuedPlural', { count: 4 })).toContain('4');
    expect(translateKey('nd', 'report.queuedPlural', { count: 4 })).toContain('4');
    expect(translateKey('sn', 'report.queuedPlural', { count: 4 })).toContain('4');
  });

  test('falls back to English when a key is missing or empty in target locale', () => {
    const original = TRANSLATIONS.nd.report.pageTitle;
    TRANSLATIONS.nd.report.pageTitle = '';
    try {
      expect(translateKey('nd', 'report.pageTitle')).toBe(en.report.pageTitle);
    } finally {
      TRANSLATIONS.nd.report.pageTitle = original;
    }

    expect(translateKey('xx', 'report.pageTitle')).toBe(en.report.pageTitle);
    expect(translateKey('nd', 'nonexistent.key.path')).toBe('nonexistent.key.path');
  });
});

function LanguageProbe() {
  const { language, selectLanguage, completeGateAndEnter, isPortalOpen, translate } = useLanguage();
  return (
    <div>
      <span id="probe-lang">{language}</span>
      <span id="probe-portal-open">{String(isPortalOpen)}</span>
      <span id="probe-title">{translate('report.pageTitle')}</span>
      <button type="button" id="btn-set-nd" onClick={() => selectLanguage('nd')}>
        set-nd
      </button>
      <button type="button" id="btn-enter-sn" onClick={() => completeGateAndEnter('sn')}>
        enter-sn
      </button>
    </div>
  );
}

describe('LanguageProvider and Navbar integration', () => {
  let container;
  let root;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = '';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  function renderUi(ui) {
    act(() => {
      root.render(ui);
    });
  }

  test('defaults to en and updates document.documentElement.lang on language changes', () => {
    renderUi(
      <LanguageProvider>
        <LanguageProbe />
      </LanguageProvider>
    );

    expect(container.querySelector('#probe-lang').textContent).toBe('en');
    expect(document.documentElement.lang).toBe('en');

    act(() => {
      container.querySelector('#btn-set-nd').click();
    });
    expect(container.querySelector('#probe-lang').textContent).toBe('nd');
    expect(document.documentElement.lang).toBe('nd');
    expect(localStorage.getItem('crisis_preferred_lang_v1')).toBe('nd');
    expect(container.querySelector('#probe-title').textContent).toBe(nd.report.pageTitle);

    act(() => {
      container.querySelector('#btn-enter-sn').click();
    });
    expect(container.querySelector('#probe-lang').textContent).toBe('sn');
    expect(document.documentElement.lang).toBe('sn');
    expect(localStorage.getItem('crisis_preferred_lang_v1')).toBe('sn');
    expect(localStorage.getItem('crisis_lang_gate_done_v1')).toBe('true');
    expect(container.querySelector('#probe-portal-open').textContent).toBe('false');
  });

  test('initializes document.documentElement.lang from persisted localStorage value', () => {
    localStorage.setItem('crisis_preferred_lang_v1', 'sn');
    localStorage.setItem('crisis_lang_gate_done_v1', 'true');

    renderUi(
      <LanguageProvider>
        <LanguageProbe />
      </LanguageProvider>
    );

    expect(container.querySelector('#probe-lang').textContent).toBe('sn');
    expect(document.documentElement.lang).toBe('sn');
  });

  test('Navbar direct language switcher updates copy and html lang without opening portal while preserving canonical values', () => {
    localStorage.setItem('crisis_lang_gate_done_v1', 'true');

    renderUi(
      <MemoryRouter initialEntries={['/report']}>
        <LanguageProvider>
          <Navbar role="responder" onToggleRole={() => {}} onOpenContact={() => {}} />
          <ReportIncident />
        </LanguageProvider>
      </MemoryRouter>
    );

    const h1 = () => container.querySelector('h1');
    expect(h1().textContent).toContain(en.report.pageTitle);
    expect(document.documentElement.lang).toBe('en');

    const langButtons = Array.from(container.querySelectorAll('.lang-switch-btn'));
    const ndButton = langButtons.find((btn) => btn.textContent.trim() === 'ND');
    const snButton = langButtons.find((btn) => btn.textContent.trim() === 'SN');
    expect(ndButton).toBeTruthy();
    expect(snButton).toBeTruthy();

    act(() => {
      ndButton.click();
    });

    expect(document.documentElement.lang).toBe('nd');
    expect(localStorage.getItem('crisis_preferred_lang_v1')).toBe('nd');
    expect(ndButton.getAttribute('aria-pressed')).toBe('true');
    expect(h1().textContent).toContain(nd.report.pageTitle);

    const floodOptionNd = container.querySelector('select[name="category"] option[value="flood"]');
    expect(floodOptionNd).toBeTruthy();
    expect(floodOptionNd.textContent).toContain(nd.common.categories.flood);

    act(() => {
      snButton.click();
    });

    expect(document.documentElement.lang).toBe('sn');
    expect(localStorage.getItem('crisis_preferred_lang_v1')).toBe('sn');
    expect(snButton.getAttribute('aria-pressed')).toBe('true');
    expect(h1().textContent).toContain(sn.report.pageTitle);

    const floodOptionSn = container.querySelector('select[name="category"] option[value="flood"]');
    expect(floodOptionSn).toBeTruthy();
    expect(floodOptionSn.textContent).toContain(sn.common.categories.flood);
  });
});
