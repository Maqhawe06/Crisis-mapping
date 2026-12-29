import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { trackOutcome } from '../utils/analytics';
import en from '../locales/en.json';
import nd from '../locales/nd.json';
import sn from '../locales/sn.json';

const LANG_STORAGE_KEY = 'crisis_preferred_lang_v1';

export const TRANSLATIONS = {
  en,
  nd,
  sn,
};

export function formatText(template, params = {}) {
  if (typeof template !== 'string') return '';
  return template.replace(/\{(\w+)\}/g, (_, key) =>
    params[key] !== undefined && params[key] !== null ? String(params[key]) : `{${key}}`
  );
}

const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      return saved && TRANSLATIONS[saved] ? saved : 'en';
    } catch {
      return 'en';
    }
  });

  // Never block first-time visitors or deep links with a full-screen gate
  const [isPortalOpen, setIsPortalOpen] = useState(false);

  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = language;
    }
  }, [language]);

  const selectLanguage = useCallback((langCode) => {
    if (!TRANSLATIONS[langCode]) return;
    setLanguageState(langCode);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, langCode);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
    trackOutcome('portal_language_selected', { metadata: { language: langCode } });
  }, []);

  const completeGateAndEnter = useCallback((langCode) => {
    if (langCode && TRANSLATIONS[langCode]) {
      setLanguageState(langCode);
      try {
        localStorage.setItem(LANG_STORAGE_KEY, langCode);
      } catch {
        // Ignore storage errors
      }
      trackOutcome('portal_language_selected', { metadata: { language: langCode, entered_app: true } });
    }
    setIsPortalOpen(false);
  }, []);

  const openPortal = useCallback(() => setIsPortalOpen(true), []);
  const closePortal = useCallback(() => setIsPortalOpen(false), []);
  const togglePortal = useCallback(() => setIsPortalOpen((prev) => !prev), []);

  const t = TRANSLATIONS[language] || TRANSLATIONS.en;

  return (
    <LanguageContext.Provider
      value={{
        language,
        selectLanguage,
        isPortalOpen,
        openPortal,
        closePortal,
        togglePortal,
        completeGateAndEnter,
        t,
        formatText,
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
      togglePortal: () => {},
      completeGateAndEnter: () => {},
      t: TRANSLATIONS.en,
      formatText,
    };
  }
  return ctx;
}
