import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from "react";
import {
  DEFAULT_LANGUAGE_PREFERENCE,
  createTranslator,
  resolveLocale,
  type LanguagePreference,
  type LocaleCode,
  type Translator,
} from "../lib/i18n";

export interface I18nContextValue {
  languagePreference: LanguagePreference;
  locale: LocaleCode;
  t: Translator;
}

const defaultLocale = resolveLocale(DEFAULT_LANGUAGE_PREFERENCE);

const I18nContext = createContext<I18nContextValue>({
  languagePreference: DEFAULT_LANGUAGE_PREFERENCE,
  locale: defaultLocale,
  t: createTranslator(defaultLocale),
});

export interface I18nProviderProps {
  language: LanguagePreference;
  children: ReactNode;
}

export function I18nProvider({ language, children }: I18nProviderProps) {
  const locale = useMemo(() => resolveLocale(language), [language]);
  const t = useMemo(() => createTranslator(locale), [locale]);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      languagePreference: language,
      locale,
      t,
    }),
    [language, locale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
