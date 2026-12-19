import { createContext, createElement, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import hi from './hi.json';
import en from './en.json';

export type Lang = 'hi' | 'en';
type Dict = Record<string, string>;

const DICTS: Record<Lang, Dict> = { hi: hi as Dict, en: en as Dict };
const STORAGE_KEY = 'pasli.lang';

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  let s = DICTS[lang][key] ?? DICTS.hi[key] ?? DICTS.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.split(`{{${k}}}`).join(String(v));
  }
  return s;
}

interface I18nValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const I18nCtx = createContext<I18nValue>({
  lang: 'hi',
  setLang: () => undefined,
  t: (key) => key,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'hi' || saved === 'en') return saved;
    } catch {
      /* ignore */
    }
    return 'hi';
  });

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<I18nValue>(
    () => ({
      lang,
      setLang: (l) => {
        setLangState(l);
        try {
          localStorage.setItem(STORAGE_KEY, l);
        } catch {
          /* ignore */
        }
      },
      t: (key, vars) => translate(lang, key, vars),
    }),
    [lang],
  );
  return createElement(I18nCtx.Provider, { value }, children);
}

export function useI18n(): I18nValue {
  return useContext(I18nCtx);
}

/** Format seconds as m:ss. */
export function mmss(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function formatTime(ts: number, lang: Lang): string {
  try {
    return new Date(ts).toLocaleTimeString(lang === 'hi' ? 'hi-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return new Date(ts).toLocaleTimeString();
  }
}

export function agoLabel(t: number, _lang: Lang, tFn: (k: string, v?: Record<string, string | number>) => string): string {
  const diff = Math.max(0, Date.now() - t);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return tFn('asha.ago.just');
  if (mins < 60) return tFn('asha.ago.min', { n: mins });
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return tFn('asha.ago.hour', { n: hrs });
  return tFn('asha.ago.day', { n: Math.floor(hrs / 24) });
}
