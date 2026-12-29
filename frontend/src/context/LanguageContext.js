import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { trackOutcome } from '../utils/analytics';
import en from '../locales/en';
import nd from '../locales/nd';
import sn from '../locales/sn';

const LANG_STORAGE_KEY = 'crisis_preferred_lang_v1';
const GATE_COMPLETED_KEY = 'crisis_lang_gate_done_v1';

export const TRANSLATIONS = {
  en,
  nd,
  sn,
};

function resolvePath(obj, key) {
  if (!obj || typeof key !== 'string' || !key) return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, key)) {
    return obj[key];
  }
  const parts = key.split('.');
  let current = obj;
  for (let i = 0; i < parts.length; i += 1) {
    if (current && typeof current === 'object' && Object.prototype.hasOwnProperty.call(current, parts[i])) {
      current = current[parts[i]];
    } else {
      return undefined;
    }
  }
  return current;
}

function interpolate(template, params) {
  if (!params || typeof template !== 'string') return template;
  return template.replace(/\{(\w+)\}/g, (match, name) => {
    if (Object.prototype.hasOwnProperty.call(params, name) && params[name] !== undefined && params[name] !== null) {
      return String(params[name]);
    }
    return match;
  });
}

export function translateKey(langCode, key, params) {
  const activeDict = TRANSLATIONS[langCode] || TRANSLATIONS.en;
  let value = resolvePath(activeDict, key);
  if (typeof value !== 'string' || value.length === 0) {
    value = resolvePath(TRANSLATIONS.en, key);
  }
  if (typeof value !== 'string') {
    return key;
  }
  return interpolate(value, params);
}

const defaultTranslate = (key, params) => translateKey('en', key, params);

const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(() => {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    return saved && TRANSLATIONS[saved] ? saved : 'en';
  });

  const [isPortalOpen, setIsPortalOpen] = useState(() => {
    return localStorage.getItem(GATE_COMPLETED_KEY) !== 'true';
  });

  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = language;
    }
  }, [language]);

  const selectLanguage = useCallback((langCode) => {
    if (!TRANSLATIONS[langCode]) return;
    setLanguageState(langCode);
    localStorage.setItem(LANG_STORAGE_KEY, langCode);
    trackOutcome('portal_language_selected', { metadata: { language: langCode } });
  }, []);

  const completeGateAndEnter = useCallback((langCode) => {
    if (langCode && TRANSLATIONS[langCode]) {
      setLanguageState(langCode);
      localStorage.setItem(LANG_STORAGE_KEY, langCode);
      trackOutcome('portal_language_selected', { metadata: { language: langCode, entered_app: true } });
    }
    localStorage.setItem(GATE_COMPLETED_KEY, 'true');
    setIsPortalOpen(false);
  }, []);

  const openPortal = useCallback(() => setIsPortalOpen(true), []);
  const closePortal = useCallback(() => {
    localStorage.setItem(GATE_COMPLETED_KEY, 'true');
    setIsPortalOpen(false);
  }, []);

  const t = TRANSLATIONS[language] || TRANSLATIONS.en;

  const translate = useCallback(
    (key, params) => translateKey(language, key, params),
    [language]
  );

  return (
    <LanguageContext.Provider
      value={{
        language,
        selectLanguage,
        isPortalOpen,
        openPortal,
        closePortal,
        completeGateAndEnter,
        t,
        translate,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    return {
      language: 'en',
      selectLanguage: () => {},
      isPortalOpen: false,
      openPortal: () => {},
      closePortal: () => {},
      completeGateAndEnter: () => {},
      t: TRANSLATIONS.en,
      translate: defaultTranslate,
    };
  }
  return ctx;
}
