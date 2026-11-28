import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import type { Program, Subject } from './engine/types';

/* ---------- Routing (hash, so the static build runs anywhere) ---------- */

export function useRoute(): string[] {
  const read = () => window.location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
  const [r, setR] = useState(read);
  useEffect(() => {
    const on = () => {
      setR(read());
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}
export const href = (...p: string[]) => '#/' + p.map(encodeURIComponent).join('/');

/* ---------- Data ---------- */

export interface Dataset {
  programs: Program[];
  subjects: Subject[];
  generatedAt: string;
  name: (id: string) => string;
}

let cache: Promise<Dataset> | null = null;
export function loadDataset(): Promise<Dataset> {
  cache ??= Promise.all([fetch('./data/programs.json').then((r) => r.json()), fetch('./data/subjects.json').then((r) => r.json())]).then(([p, s]) => {
    const names = new Map<string, string>(s.subjects.map((x: Subject) => [x.id, x.name]));
    return { programs: p.programs, subjects: s.subjects, generatedAt: p.generatedAt, name: (id: string) => names.get(id) ?? id };
  });
  return cache;
}
export function useDataset() {
  const [d, setD] = useState<Dataset | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    loadDataset().then(setD, (e) => setErr(String(e)));
  }, []);
  return { data: d, error: err };
}

export const COUNTRY: Record<string, string> = {
  GB: 'United Kingdom', US: 'United States', CA: 'Canada', NL: 'Netherlands', DE: 'Germany', CH: 'Switzerland', AU: 'Australia', SG: 'Singapore', HK: 'Hong Kong', IE: 'Ireland', FR: 'France', ES: 'Spain', AR: 'Argentina', JP: 'Japan', KR: 'South Korea',
};

export function fmtDate(iso: string) {
  const d = new Date(iso + (iso.length === 10 ? 'T12:00:00' : ''));
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function daysSince(iso: string) {
  return Math.floor((Date.now() - new Date(iso + 'T12:00:00').getTime()) / 86_400_000);
}

export const REPO = 'https://github.com/manavpurswani/university-dataset';

export function correctionUrl(p: Program) {
  const body = `**Record:** \`${p.id}\` (${p.university}, ${p.program})\n**File:** \`data/programs/...\`\n\n**What is wrong or out of date?**\n\n\n**Where the correct information is published (link):**\n\n\n**Are you from the university?** (optional)\n`;
  return `${REPO}/issues/new?labels=correction&title=${encodeURIComponent(`Correction: ${p.university}, ${p.program}`)}&body=${encodeURIComponent(body)}`;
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
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-[filter,background-color] duration-100 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 ${size === 'sm' ? 'h-8 px-3 text-sm' : 'h-10 px-4 text-sm'} ${vcls[variant]} ${className}`}
      {...rest}
    />
  );
}
export function A({ to, variant = 'secondary', className = '', children, external }: { to: string; variant?: V; className?: string; children: ReactNode; external?: boolean }) {
  return (
    <a href={to} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-[filter,background-color] duration-100 active:scale-[0.98] ${vcls[variant]} ${className}`}>
      {children}
    </a>
  );
}
export function Chip({ tone = 'muted', children, className = '' }: { tone?: 'good' | 'near' | 'no' | 'muted' | 'accent'; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium tint-${tone} ${className}`}>{children}</span>;
}
export const input = 'h-10 rounded-lg border border-line bg-surface px-3 text-[15px] text-ink focus:outline-2 focus:outline-offset-1 focus:outline-[var(--focus)]';
export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-sunk ${className}`} />;
}

export function Logo() {
  return (
    <a href={href()} className="inline-flex items-center gap-2 font-display text-[17px] font-bold tracking-tight">
      <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
        <rect x="2" y="2" width="28" height="28" rx="8" fill="var(--accent)" />
        <path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="var(--accent-ink)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Can I apply?
    </a>
  );
}

export function Shell({ children, wide = true }: { children: ReactNode; wide?: boolean }) {
  const link = 'rounded-md px-3 py-1.5 text-muted hover:bg-sunk hover:text-ink';
  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-surface/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <Logo />
          <nav className="flex items-center text-sm">
            <a className={link} href={href()}>Check</a>
            <a className={link} href={href('cohort')}>Cohorts</a>
            <a className={link} href={href('data')}>Data</a>
          </nav>
        </div>
      </header>
      <main className={`mx-auto w-full flex-1 px-4 pb-20 pt-8 ${wide ? 'max-w-6xl' : 'max-w-3xl'}`}>{children}</main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 text-sm text-muted md:flex-row md:justify-between">
          <div className="max-w-md space-y-2">
            <Logo />
            <p>An open, community-checked dataset of university entry requirements. It is not an admissions predictor and it isn't official: always confirm with the university.</p>
          </div>
          <div className="grid grid-cols-2 gap-x-10 gap-y-2">
            <a className="hover:text-ink" href={href('data')}>Download the data</a>
            <a className="hover:text-ink" href={`${REPO}/blob/main/CONTRIBUTING.md`}>Add or correct a record</a>
            <a className="hover:text-ink" href={REPO}>Source code</a>
            <a className="hover:text-ink" href={href('privacy')}>Privacy</a>
            <a className="hover:text-ink" href={href('terms')}>Terms</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
