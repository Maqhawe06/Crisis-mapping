import React, { createContext, useContext, useState, useCallback } from 'react';
import { trackOutcome } from '../utils/analytics';

const LANG_STORAGE_KEY = 'crisis_preferred_lang_v1';
const GATE_COMPLETED_KEY = 'crisis_lang_gate_done_v1';

export const TRANSLATIONS = {
  en: {
    code: 'en',
    label: 'English',
    shortLabel: 'EN',
    tagline: 'Emergency Reporting & Coordination',
    portalBadge: 'AI Multilingual Emergency Portal',
    portalWelcomeTitle: 'Choose Your Preferred Language',
    portalWelcomeSub: 'Select your language to access the Crisis Mapping platform or report an emergency directly through our AI Assistant.',
    enterAppBtn: 'Enter Crisis Mapping App →',
    askAiHeading: 'Or Chat / Report Directly via AI Assistant',
    aiPlaceholder: 'Describe an emergency or ask about active alerts in English...',
    sendBtn: 'Send',
    sendingBtn: 'Thinking...',
    quickAskStatus: 'What active emergencies are happening right now?',
    quickSampleReport: 'URGENT: Flash flood at Khami bridge, 35 families stranded with 18 children!',
    draftDetectedTitle: 'Structured Emergency Draft Ready',
    submitDraftBtn: 'Submit Emergency Report to EOC',
    submittingDraftBtn: 'Submitting...',
    draftSubmittedMsg: 'Emergency report submitted! Opening incident list...',
    editInFullFormBtn: 'Edit in Full Form',
    closePortalLabel: 'Close AI Portal',
    unpinnedLocationWarning: 'Location was not matched to a known place — defaulting to Bulawayo (-20.1500, 28.5833). Please verify coordinates below or open the full form to pin on the map.',
    navDashboard: 'Dashboard',
    navMap: 'Map',
    nav3W: '3W & SitRep',
    navForecast: 'Growth Forecast',
    navIncidents: 'Incidents',
    navAdmin: 'Admin',
    navContacts: 'Contacts',
    navReport: 'Report',
    navContact: 'Contact',
    navAiPortal: 'AI Portal',
    rolePublic: 'Public (Redacted)',
    roleEoc: 'EOC Commander',
  },
  nd: {
    code: 'nd',
    label: 'IsiNdebele',
    shortLabel: 'ND',
    tagline: 'Ukubika Izehlakalo Zesimo Esiphuthumayo',
    portalBadge: 'Isango le-AI lezimo Eziphuthumayo',
    portalWelcomeTitle: 'Khetha Ulimi Oluncamelayo',
    portalWelcomeSub: 'Khetha ulimi lwakho ukuze ungene kuhlelo lwe-Crisis Mapping kumbe ubike ingozi masinyane ngomsizi wethu we-AI.',
    enterAppBtn: 'Ngena Kuhlelo Lwe-Crisis Mapping →',
    askAiHeading: 'Kumbe Khuluma / Bika NgoMsizi we-AI Khathesi',
    aiPlaceholder: 'Chaza ingozi eyenzakalayo kumbe ubuze ngezigameko ngesiNdebele...',
    sendBtn: 'Thumela',
    sendingBtn: 'Iacabanga...',
    quickAskStatus: 'Yiziphi izehlakalo eziphuthumayo ezikhona khathesi?',
    quickSampleReport: 'PHUTHUMA: Impophoma zamanzi eKhami River zivale ibholoho, imuli ezingu-40 labantwana abangu-22 bavalelwe!',
    draftDetectedTitle: 'Umbiko Wesimo Esiphuthumayo Usulungile',
    submitDraftBtn: 'Thumela Umbiko Ku-EOC Manje',
    submittingDraftBtn: 'Iyathumela...',
    draftSubmittedMsg: 'Umbiko uthunyelwe! Ivula uhlu lwezehlakalo...',
    editInFullFormBtn: 'Lungisa Efomini Egcweleyo',
    closePortalLabel: 'Vala Isango le-AI',
    unpinnedLocationWarning: 'Indawo ayitholakalanga emephini — isebenzisa iBulawayo (-20.1500, 28.5833). Sicela uhlole izinombolo zendawo ngaphansi kumbe uvule ifomu egcweleyo.',
    navDashboard: 'Ideshibhodi',
    navMap: 'Imephu',
    nav3W: '3W & SitRep',
    navForecast: 'Ukukhula Kwabantu',
    navIncidents: 'Izehlakalo',
    navAdmin: 'Abaphathi',
    navContacts: 'Abathintwayo',
    navReport: 'Bika Ingozi',
    navContact: 'Thintana',
    navAiPortal: 'Isango le-AI',
    rolePublic: 'Umphakathi (Kufihliwe)',
    roleEoc: 'Umholi we-EOC',
  },
  sn: {
    code: 'sn',
    label: 'ChiShona',
    shortLabel: 'SN',
    tagline: "Kumhan'ara Njodzi Nekubatsirana",
    portalBadge: ' Gedhi re-AI reNjodzi Nekukurumidza',
    portalWelcomeTitle: 'Sarudza Mutauro Waunoda Kushandisa',
    portalWelcomeSub: 'Sarudza mutauro wako kuti upinde muCrisis Mapping kana kumhan’ara njodzi ipapo ipapo kuburikidza neMubatsiri we-AI.',
    enterAppBtn: 'Pinda MuCrisis Mapping →',
    askAiHeading: 'Kana Taura / Mhan’ara Njodzi neMubatsiri we-AI',
    aiPlaceholder: 'Tsanangura njodzi iri kuitika kana kubvunza mamiriro ezvinhu neChiShona...',
    sendBtn: 'Tumira',
    sendingBtn: 'Kufunga...',
    quickAskStatus: 'Ndedzipi njodzi dziri kuitika parizvino?',
    quickSampleReport: 'CHIMBI CHIMBI: Mvura yakawanda yaputsa pombi kuCowdray Park, vanhu 300 nevana 70 havana mvura yakachena!',
    draftDetectedTitle: 'Chiziviso Chekukurumidza Chagadzirirwa',
    submitDraftBtn: 'Tumira Chiziviso Ku-EOC Ikozvino',
    submittingDraftBtn: 'Kutumira...',
    draftSubmittedMsg: 'Chiziviso chatumirwa! Kuvhura rondedzero yenjodzi...',
    editInFullFormBtn: 'Gadzirisa Mufomu Yakazara',
    closePortalLabel: 'Vhara AI Portal',
    unpinnedLocationWarning: 'Nzvimbo haina kuwanikwa pamepu — iri kushandisa Bulawayo (-20.1500, 28.5833). Ndapota ongororai macoordinates pazasi kana kuvhura fomu yakazara.',
    navDashboard: 'Dheshibhodhi',
    navMap: 'Mepu',
    nav3W: '3W & SitRep',
    navForecast: 'Huwandu & Fungidziro',
    navIncidents: 'Njodzi',
    navAdmin: 'Vatungamiri',
    navContacts: 'Nhare/ero',
    navReport: 'Mhan’ara',
    navContact: 'Bata Nesu',
    navAiPortal: 'AI Portal',
    rolePublic: 'Veruzhinji (Yakadzivirirwa)',
    roleEoc: 'Mutungamiri we-EOC',
  },
};

const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(() => {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    return saved && TRANSLATIONS[saved] ? saved : 'en';
  });

  const [isPortalOpen, setIsPortalOpen] = useState(() => {
    return localStorage.getItem(GATE_COMPLETED_KEY) !== 'true';
  });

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
    };
  }
  return ctx;
}
