import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { scrollPage } from './smooth-scroll';
import type { Ctx } from './engine/evaluate';
import type { Lang } from './engine/messages';
import type { Institution, Program, QualificationDef, Subject } from './engine/types';
import { AREA_NAMES, setLang, useLang, useT } from './i18n';
import { localizeProgram } from './engine/translate.js';

/* ---------- Routing (hash, so the static build runs anywhere) ---------- */

export function useRoute(): string[] {
  const read = () => window.location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
  const [r, setR] = useState(read);
  useEffect(() => {
    const on = () => {
      setR(read());
      scrollPage(0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}
export const href = (...p: string[]) => '#/' + p.map(encodeURIComponent).join('/');

/* ---------- Data ---------- */

export interface Dataset {
  /** Programs in the reader's language: our notes and checks translated, the universities' quotes left as published. */
  programs: Program[];
  subjects: Subject[];
  quals: Record<string, QualificationDef>;
  institutions: Institution[];
  generatedAt: string;
  name: (id: string) => string;
}

const getJson = (f: string) =>
  fetch(`./data/${f}`).then((r) => {
    if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
    return r.json();
  });
interface Loaded extends Omit<Dataset, 'programs'> {
  byLang: Record<Lang, Program[]>;
}
let cache: Promise<Loaded> | null = null;
export function loadDataset(): Promise<Loaded> {
  // The Spanish text is optional: without it the Spanish interface shows our notes in English.
  const es = getJson('es.json').then((x) => (x.strings ?? {}) as Record<string, string>, () => ({}));
  cache ??= Promise.all([...['programs.json', 'subjects.json', 'qualifications.json', 'institutions.json'].map(getJson), es]).then(([p, s, q, i, strings]) => {
    const names = new Map<string, string>(s.subjects.map((x: Subject) => [x.id, x.name]));
    const quals: Record<string, QualificationDef> = {};
    for (const def of q.qualifications as QualificationDef[]) quals[def.id] = { ...def, subjects: (s.subjects as Subject[]).filter((x) => x.qualification === def.id) };
    const programs = p.programs as Program[];
    const byLang: Record<Lang, Program[]> = { en: programs, es: programs.map((x) => localizeProgram(x, strings) as Program) };
    return { byLang, subjects: s.subjects, quals, institutions: i.institutions, generatedAt: p.generatedAt, name: (id: string) => names.get(id) ?? id };
  });
  cache.catch(() => {
    cache = null; // let a retry fetch again
  });
  return cache;
}
export function useDataset() {
  const lang = useLang();
  const [d, setD] = useState<Loaded | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setErr(null);
    loadDataset().then(setD, (e) => setErr(String(e)));
  }, [attempt]);
  const data = useMemo<Dataset | null>(() => {
    if (!d) return null;
    const { byLang, ...rest } = d;
    return { ...rest, programs: byLang[lang] ?? byLang.en };
  }, [d, lang]);
  return { data, error: err, retry: () => setAttempt((n) => n + 1) };
}

/** The engine's context for the current language. */
export function useCtx(data: Dataset | null): Ctx | null {
  const lang = useLang();
  return useMemo(() => (data ? { quals: data.quals, name: data.name, lang } : null), [data, lang]);
}

/* ---------- Names of countries, in the reader's language ---------- */

const regionNames: Partial<Record<Lang, Intl.DisplayNames>> = {};
// Where the browser's English name reads oddly ("Congo - Kinshasa", "Hong Kong SAR China").
const OWN_NAMES: Partial<Record<Lang, Record<string, string>>> = { en: { CD: 'DR Congo', HK: 'Hong Kong' } };
export function countryName(code: string, lang: Lang = 'en'): string {
  const own = OWN_NAMES[lang]?.[code];
  if (own) return own;
  try {
    regionNames[lang] ??= new Intl.DisplayNames([lang], { type: 'region' });
    return regionNames[lang]!.of(code) ?? code;
  } catch {
    return code;
  }
}
const languageNames: Partial<Record<Lang, Intl.DisplayNames>> = {};
/** "Spanish" / "español" for "es". */
export function languageName(code: string, lang: Lang = 'en'): string {
  try {
    languageNames[lang] ??= new Intl.DisplayNames([lang], { type: 'language' });
    return languageNames[lang]!.of(code) ?? code;
  } catch {
    return code;
  }
}

const RTL = new Set(['ar', 'fa', 'he', 'ur']);

/** The university's words, exactly as published, marked with their language (and direction). Never translated. */
export function Quote({ r, className = '', clamp = false }: { r: { summary: string; quote_language?: string }; className?: string; clamp?: boolean }) {
  const lang = useLang();
  const t = useT();
  const ql = r.quote_language ?? 'en';
  return (
    <figure className={className}>
      <figcaption className="text-pretty text-xs font-medium text-muted">{t.quote.label(ql === lang ? null : languageName(ql, lang))}</figcaption>
      <blockquote lang={ql} dir={RTL.has(ql) ? 'rtl' : undefined} className={'mt-1 ' + (clamp ? 'line-clamp-4' : '')}>{RTL.has(ql) ? `«${r.summary}»` : `“${r.summary}”`}</blockquote>
    </figure>
  );
}

export function useCountry() {
  const lang = useLang();
  return (code: string) => countryName(code, lang);
}

/* ---------- Search: every word must appear somewhere in the record ---------- */

export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const haystacks = new WeakMap<Program, string>();
export function haystack(p: Program): string {
  let h = haystacks.get(p);
  if (!h) {
    h = fold([p.university, p.program, p.award, p.city, p.country, countryName(p.country, 'en'), countryName(p.country, 'es'), p.area ? AREA_NAMES[p.area]?.en : '', p.area ? AREA_NAMES[p.area]?.es : '', p.id].filter(Boolean).join(' '));
    haystacks.set(p, h);
  }
  return h;
}
export function matches(p: Program, words: string[]): boolean {
  if (!words.length) return true;
  const h = haystack(p);
  return words.every((w) => h.includes(w));
}
export const searchWords = (q: string) => fold(q).split(/\s+/).filter(Boolean);

export function fmtDate(iso: string, lang: Lang = 'en') {
  const d = new Date(iso + (iso.length === 10 ? 'T12:00:00' : ''));
  return d.toLocaleDateString(lang === 'es' ? 'es' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function daysSince(iso: string) {
  return Math.floor((Date.now() - new Date(iso + 'T12:00:00').getTime()) / 86_400_000);
}

export const REPO = 'https://github.com/manavpurswani/university-dataset';

export function issueUrl(title: string, body: string, label = 'correction') {
  return `${REPO}/issues/new?labels=${label}&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

/* ---------- Primitives ---------- */

type V = 'primary' | 'secondary' | 'ghost';
const vcls: Record<V, string> = {
  primary: 'bg-accent text-accent-ink hover:brightness-110',
  secondary: 'bg-surface border border-line hover:bg-sunk',
  ghost: 'hover:bg-sunk',
};
export function Button({ variant = 'secondary', size = 'md', className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: V; size?: 'sm' | 'md' }) {
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-medium active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100 ${size === 'sm' ? 'h-11 px-3 text-sm sm:h-9' : 'h-10 px-4 text-sm'} ${vcls[variant]} ${className}`}
      {...rest}
    />
  );
}
export function A({ to, variant = 'secondary', className = '', children, external }: { to: string; variant?: V; className?: string; children: ReactNode; external?: boolean }) {
  return (
    <a href={to} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium active:scale-[0.98] ${vcls[variant]} ${className}`}>
      {children}
    </a>
  );
}
export function Chip({ tone = 'muted', children, className = '' }: { tone?: 'good' | 'check' | 'near' | 'no' | 'muted' | 'accent'; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium tint-${tone} ${className}`}>{children}</span>;
}
export const input = 'h-10 rounded-lg border border-line bg-surface px-3 text-base text-ink focus:outline-2 focus:outline-offset-1 focus:outline-[var(--focus)]';
export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-sunk ${className}`} />;
}

/** compact: on very narrow phones the wordmark is read out but not drawn, so the header never overflows. */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <a href={href()} className="inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap font-display text-[17px] font-bold tracking-tight">
      <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
        <rect x="2" y="2" width="28" height="28" rx="8" fill="var(--accent)" />
        <path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="var(--accent-ink)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className={compact ? 'max-[400px]:sr-only' : ''}>Can I apply?</span>
    </a>
  );
}

export function Shell({ children, wide = true }: { children: ReactNode; wide?: boolean }) {
  const t = useT();
  const lang = useLang();
  const [route] = useRoute();
  const link = (active: boolean) => `inline-flex min-h-11 items-center rounded-md px-2 sm:px-3 ${active ? 'text-ink font-medium' : 'text-muted hover:bg-sunk hover:text-ink'}`;
  return (
    <div className="flex min-h-full flex-col">
      <a href="#main" className="fixed left-3 top-3 z-50 -translate-y-20 rounded-lg bg-surface px-3 py-2 focus:translate-y-0">
        {lang === 'es' ? 'Ir al contenido' : 'Skip to content'}
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4">
          <Logo compact />
          <nav className="flex items-center text-sm" aria-label={lang === 'es' ? 'Principal' : 'Main'}>
            <a className={link(!route || route === 'program')} aria-current={!route ? 'page' : undefined} href={href()}>{t.nav.check}</a>
            <a className={link(route === 'cohort')} aria-current={route === 'cohort' ? 'page' : undefined} href={href('cohort')}>{t.nav.cohort}</a>
            <a className={link(route === 'data')} aria-current={route === 'data' ? 'page' : undefined} href={href('data')}>{t.nav.data}</a>
            <button type="button" onClick={() => setLang(lang === 'es' ? 'en' : 'es')} lang={lang === 'es' ? 'en' : 'es'} aria-label={t.nav.switchLabel} className="ml-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-line px-2 text-xs font-medium text-muted hover:bg-sunk hover:text-ink">
              {lang === 'es' ? 'EN' : 'ES'}
            </button>
          </nav>
        </div>
      </header>
      <main id="main" className={`mx-auto w-full flex-1 px-4 pb-20 pt-8 ${wide ? 'max-w-6xl' : 'max-w-3xl'}`}>{children}</main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 text-sm text-muted md:flex-row md:justify-between">
          <div className="max-w-md space-y-2">
            <Logo />
            <p>{t.footer.about}</p>
          </div>
          <div className="grid grid-cols-2 gap-x-10">
            <a className="inline-flex min-h-11 items-center hover:text-ink" href={href('data')}>{t.footer.download}</a>
            <a className="inline-flex min-h-11 items-center hover:text-ink" href={`${REPO}/blob/main/CONTRIBUTING.md`}>{t.footer.contribute}</a>
            <a className="inline-flex min-h-11 items-center hover:text-ink" href={href('data', 'coverage')}>{t.footer.coverage}</a>
            <a className="inline-flex min-h-11 items-center hover:text-ink" href={REPO}>{t.footer.code}</a>
            <a className="inline-flex min-h-11 items-center hover:text-ink" href={href('privacy')}>{t.footer.privacy}</a>
            <a className="inline-flex min-h-11 items-center hover:text-ink" href={href('terms')}>{t.footer.terms}</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
