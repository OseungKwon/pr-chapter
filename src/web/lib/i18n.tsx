import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { resolveLanguage, translate, type Language, type LanguagePreference, type Translate } from './messages';

export type { Translate } from './messages';

const LANGUAGE_KEY = 'pr-chapter:language';
const LanguageContext = createContext<{
  language: Language;
  preference: LanguagePreference;
  setPreference: (value: LanguagePreference) => void;
  t: Translate;
} | null>(null);

function readPreference(): LanguagePreference {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (saved === 'ko' || saved === 'en') return saved;
  } catch {
    // Browser storage may be unavailable.
  }
  return 'system';
}

function readBrowserLanguage(): Language {
  return resolveLanguage(navigator.languages.length ? navigator.languages : [navigator.language]);
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(readPreference);
  const [browserLanguage, setBrowserLanguage] = useState(readBrowserLanguage);
  const language = preference === 'system' ? browserLanguage : preference;
  const t: Translate = useCallback((message, ...values) => translate(language, message, ...values), [language]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    const update = () => setBrowserLanguage(readBrowserLanguage());
    window.addEventListener('languagechange', update);
    return () => window.removeEventListener('languagechange', update);
  }, []);

  const changePreference = (next: LanguagePreference) => {
    setPreference(next);
    try {
      localStorage.setItem(LANGUAGE_KEY, next);
    } catch {
      // Keep the selected language for the current page.
    }
  };

  return (
    <LanguageContext.Provider value={{ language, preference, setPreference: changePreference, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('LanguageProvider is required');
  return context;
}
