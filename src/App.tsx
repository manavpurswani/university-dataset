import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { evaluateAll, fmtValue, gradeOptions, ibTotal, measureName, measureValue, suggestions, whatIf, type Ctx } from './engine/evaluate';
import type { Evaluation, Profile, ProfileSubject, Program, Qualification, QualificationDef, Status } from './engine/types';
import { AREA_NAMES, useLang, useT, type Words } from './i18n';
import { A, Button, Chip, Quote, daysSince, fmtDate, href, input, matches, REPO, searchWords, Shell, Skeleton, useCountry, useCtx, useDataset, useRoute, type Dataset } from './kit';
import { Browse, Cohort, Correct, Privacy, ProgramPage, Terms } from './pages';

/* ---------- Profile storage: this device only ---------- */

// A measure on its own (a KCSE mean grade, a WASSCE aggregate) is enough to check against.
const hasInput = (p: Profile) => p.subjects.length > 0 || Object.values(p.measures ?? {}).some((v) => typeof v === 'number' && !Number.isNaN(v));

type Profiles = { active: Qualification; byQ: Record<Qualification, Profile>; example: boolean };

const EXAMPLE: Profile = {
  qualification: 'ib',
  core: 2,
  subjects: [
    { subject: 'ib.math-aa', level: 'HL', grade: '7' },
    { subject: 'ib.physics', level: 'HL', grade: '7' },
    { subject: 'ib.economics', level: 'HL', grade: '6' },
    { subject: 'ib.english-a-lit', level: 'SL', grade: '6' },
    { subject: 'ib.spanish-b', level: 'SL', grade: '6' },
    { subject: 'ib.chemistry', level: 'SL', grade: '6' },
  ],
};
const KEY = 'cia-profile';
export const emptyProfile = (q: Qualification): Profile => ({ qualification: q, subjects: [], ...(q === 'ib' ? { core: 0 } : {}) });

function loadProfiles(): Profiles {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p.active === 'string' && p.byQ && typeof p.byQ === 'object') return p;
    }
  } catch {
    /* storage unavailable or damaged: fall through to the example */
  }
  return { active: 'ib', byQ: { ib: EXAMPLE }, example: true };
}

export function useProfiles() {
  const [state, setState] = useState<Profiles>(loadProfiles);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* private mode: profile lives only for this visit */
    }
  }, [state]);
  return [state, setState] as const;
}
export const activeProfile = (s: Profiles) => s.byQ[s.active] ?? emptyProfile(s.active);

/* ---------- Qualification picker ---------- */

const INTERNATIONAL = ['ib', 'a-level', 'ap'];

export function QualPicker({ data, value, onChange, counts, id }: { data: Dataset; value: string; onChange: (q: string) => void; counts: Map<string, number>; id?: string }) {
  const t = useT();
  const country = useCountry();
  const all = Object.values(data.quals);
  const label = (q: QualificationDef) => `${q.name}${q.countries?.length && !INTERNATIONAL.includes(q.id) ? ` (${q.countries.map(country).join(', ')})` : ''} · ${counts.get(q.id) ?? 0}`;
  const intl = all.filter((q) => INTERNATIONAL.includes(q.id)).sort((a, b) => INTERNATIONAL.indexOf(a.id) - INTERNATIONAL.indexOf(b.id));
  const national = all.filter((q) => !INTERNATIONAL.includes(q.id)).sort((a, b) => label(a).localeCompare(label(b)));
  return (
    <select id={id} className={`${input} w-full`} value={value} onChange={(e) => onChange(e.target.value)}>
      <optgroup label={t.check.international}>{intl.map((q) => <option key={q.id} value={q.id}>{label(q)}</option>)}</optgroup>
      <optgroup label={t.check.national}>{national.map((q) => <option key={q.id} value={q.id}>{label(q)}</option>)}</optgroup>
    </select>
  );
}

/* ---------- Grade input: a list for letter grades, a number box for marks ---------- */

export function GradeInput({ def, value, onChange, label, className = '' }: { def: QualificationDef; value: string; onChange: (g: string) => void; label: string; className?: string }) {
  const s = def.grade;
  if (s.type === 'ordinal')
    return (
      <select aria-label={label} className={`${input} num w-[4.5rem] px-2 ${className}`} value={value} onChange={(e) => onChange(e.target.value)}>
        {gradeOptions(s).map((g) => <option key={g}>{g}</option>)}
      </select>
    );
  return (
    <span className={`relative inline-flex ${className}`}>
      <input aria-label={`${label} (${s.min}–${s.max}${s.unit ?? ''})`} type="number" inputMode="decimal" min={s.min} max={s.max} step={s.step} className={`${input} num w-[5.5rem] px-2 ${s.unit ? 'pr-6' : ''}`} value={value} placeholder={`${s.max}`} onChange={(e) => onChange(e.target.value)} />
      {s.unit && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-sm text-muted" aria-hidden="true">{s.unit}</span>}
    </span>
  );
}

/* ---------- Profile editor ---------- */

function ProfileEditor({ data, ctx, profile, onChange }: { data: Dataset; ctx: Ctx; profile: Profile; onChange: (p: Profile) => void }) {
  const t = useT();
  const lang = ctx.lang;
  const def = data.quals[profile.qualification];
  const catalog = useMemo(() => def.subjects.slice().sort((a, b) => a.name.localeCompare(b.name)), [def]);
  const set = (i: number, s: ProfileSubject) => onChange({ ...profile, subjects: profile.subjects.map((x, j) => (j === i ? s : x)) });
  const used = new Set(profile.subjects.map((s) => s.subject));
  const firstGrade = def.grade.type === 'ordinal' ? gradeOptions(def.grade)[1] ?? gradeOptions(def.grade)[0] : '';
  const add = () => {
    const next = catalog.find((s) => !used.has(s.id));
    if (next) onChange({ ...profile, subjects: [...profile.subjects, { subject: next.id, level: def.levels ? 'SL' : undefined, grade: firstGrade }] });
  };
  const hlCount = profile.subjects.filter((s) => s.level === 'HL').length;
  const isIB = def.id === 'ib';
  const measures = (def.measures ?? []).filter((m) => m.compute?.kind !== 'ib-total' && m.compute?.kind !== 'ib-subjects');
  return (
    <div>
      {def.about && <p className="mb-3 text-xs text-muted">{lang === 'es' && def.about_es ? def.about_es : def.about}</p>}
      <ul className="space-y-3 sm:space-y-2">
        {profile.subjects.map((s, i) => (
          <li key={i} className="flex flex-wrap gap-1.5 sm:flex-nowrap">
            <select aria-label={t.editor.subject} title={data.name(s.subject)} className={`${input} w-full min-w-0 pr-7 sm:w-auto sm:flex-1`} value={s.subject} onChange={(e) => set(i, { ...s, subject: e.target.value })}>
              {catalog.map((c) => (
                <option key={c.id} value={c.id} disabled={used.has(c.id) && c.id !== s.subject}>{c.name}</option>
              ))}
            </select>
            {def.levels && (
              <select aria-label={t.editor.level} className={`${input} w-16 px-2`} value={s.level} onChange={(e) => set(i, { ...s, level: e.target.value as 'HL' | 'SL' })}>
                {def.levels.map((l) => <option key={l}>{l}</option>)}
              </select>
            )}
            <GradeInput def={def} label={t.editor.grade} value={s.grade} onChange={(g) => set(i, { ...s, grade: g })} />
            <button type="button" aria-label={t.editor.remove(data.name(s.subject))} onClick={() => onChange({ ...profile, subjects: profile.subjects.filter((_, j) => j !== i) })} className="w-10 shrink-0 rounded-lg text-lg text-muted hover:bg-sunk hover:text-ink">
              ×
            </button>
          </li>
        ))}
      </ul>
      <Button size="sm" className="mt-3" onClick={add} disabled={used.size >= catalog.length}>{t.editor.add}</Button>

      {isIB && (
        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-dashed border-line pt-4 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-muted">{t.editor.core}</span>
            <select className={`${input} num`} value={profile.core ?? 0} onChange={(e) => onChange({ ...profile, core: Number(e.target.value) })}>
              {[0, 1, 2, 3].map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
          <div className="flex flex-col gap-1">
            <span className="text-muted">{t.editor.total}</span>
            <span className="num flex h-10 items-center text-2xl font-semibold">{ibTotal(profile)}<span className="ml-1 text-sm font-normal text-muted">/ 45</span></span>
          </div>
          {(profile.subjects.length !== 6 || hlCount < 3) && (
            <p className="col-span-2 text-xs text-near">
              {profile.subjects.length !== 6 ? t.editor.sixSubjects(profile.subjects.length) : ''}
              {hlCount < 3 ? t.editor.threeHL(hlCount) : ''}
            </p>
          )}
        </div>
      )}

      {measures.length > 0 && (
        <div className="mt-5 grid gap-3 border-t border-dashed border-line pt-4 text-sm sm:grid-cols-2">
          {measures.map((m) => {
            const name = measureName(m, ctx);
            if (m.compute) {
              const v = measureValue(def, m, profile);
              return (
                <div key={m.id} className="flex flex-col gap-1">
                  <span className="text-muted">{name}</span>
                  <span className="num flex h-10 items-center text-xl font-semibold">{v === undefined ? '–' : fmtValue(m.scale, v)}</span>
                  <span className="text-xs text-muted">{v === undefined && m.compute.kind === 'mean-best' ? t.editor.needN(m.compute.n) : v === undefined && m.note ? (lang === 'es' && m.note_es ? m.note_es : m.note) : t.editor.worked}</span>
                </div>
              );
            }
            const v = profile.measures?.[m.id];
            return (
              <label key={m.id} className="flex flex-col gap-1">
                <span className="text-muted">{name} <span className="text-xs">({t.editor.optional})</span></span>
                <input
                  type="number"
                  inputMode="decimal"
                  className={`${input} num`}
                  min={m.scale.min}
                  max={m.scale.max}
                  step={m.scale.step}
                  value={v ?? ''}
                  placeholder={`${m.scale.min}–${m.scale.max}`}
                  onChange={(e) => onChange({ ...profile, measures: { ...profile.measures, [m.id]: e.target.value === '' ? undefined : Number(e.target.value) } })}
                />
                {m.note && <span className="text-xs text-muted">{lang === 'es' && m.note_es ? m.note_es : m.note}</span>}
              </label>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-xs text-muted">{t.editor.predicted}</p>
    </div>
  );
}

/* ---------- Result cards ---------- */

export const TONE: Record<Status, 'good' | 'check' | 'near' | 'no' | 'muted'> = { eligible: 'good', check: 'check', near: 'near', no: 'no', unknown: 'muted' };

export function ResultCard({ e, compact, showStatus = true, inList = false }: { e: Evaluation; compact?: boolean; showStatus?: boolean; inList?: boolean }) {
  const t = useT();
  const lang = useLang();
  const country = useCountry();
  const p = e.program;
  const stale = daysSince(p.last_verified) > 365;
  return (
    <article className="rounded-2xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <a href={href('program', p.id)} className="font-display text-lg font-bold leading-snug hover:underline">{p.program}</a>
          <p className="text-sm text-muted">
            {p.university} · {country(p.country)} · {t.card.entry} {p.entry}
          </p>
        </div>
        {showStatus && <Chip tone={TONE[e.status]}>{t.status[e.status]}</Chip>}
      </div>
      {e.requirement && (
        <div className="mt-3 rounded-lg bg-sunk px-3 py-2 text-sm">
          {e.basis === 'institution' && <p className="font-semibold">{t.card.basisInstitution}</p>}
          <Quote r={e.requirement} clamp={inList} />
        </div>
      )}
      {e.gaps.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-sm">
          {e.gaps.map((g, i) => (
            <li key={i} className="flex gap-2">
              <span className={e.status === 'near' ? 'text-near' : 'text-muted'} aria-hidden="true">●</span>
              <span>
                <strong className="font-semibold">{t.card.needs} {g.rule}.</strong> {g.why}
                {g.fix && e.status === 'near' && <span className="text-near"> {g.fix} {t.card.wouldClose}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {e.unchecked.length > 0 && (inList ? (
        <details className="mt-3 text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold"><span aria-hidden="true" className="mr-2 text-check">?</span>{t.card.toConfirm(e.unchecked.length)}</summary>
          <ul className="mt-1 space-y-1">{e.unchecked.map((u) => <li key={u} className="flex gap-2"><span aria-hidden="true" className="text-check">?</span>{u}</li>)}</ul>
        </details>
      ) : (
        <div className="mt-3 text-sm">
          <p className="font-semibold">{t.card.cantCheck}</p>
          <ul className="mt-1 space-y-1">{e.unchecked.map((u) => <li key={u} className="flex gap-2"><span aria-hidden="true" className="text-check">?</span>{u}</li>)}</ul>
        </div>
      ))}
      {e.route && <p className="mt-2 text-sm text-muted">{t.card.route} {e.route}.</p>}
      {!compact && e.advisories.length > 0 && <p className="mt-2 text-sm text-muted">{t.card.alsoAsked} {e.advisories.join('; ')}.</p>}
      {!compact && (p.tests?.length ?? 0) > 0 && <p className="mt-2 text-sm text-muted">{t.card.test} {p.tests!.join(', ')}.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <a href={e.requirement?.source ?? p.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-medium text-accent underline-offset-2 hover:underline">
          {t.card.confirm} <span aria-hidden="true">↗</span>
        </a>
        <span className={`text-xs ${stale ? 'text-near' : 'text-muted'}`}>{t.card.verified} {fmtDate(p.last_verified, lang)}{stale ? t.card.overAYear : ''}</span>
      </div>
    </article>
  );
}

/* ---------- Planner ---------- */

function Planner({ data, ctx, profile, programs }: { data: Dataset; ctx: Ctx; profile: Profile; programs: Program[] }) {
  const t = useT();
  const def = data.quals[profile.qualification];
  const options = gradeOptions(def.grade);
  const top = def.grade.type === 'ordinal' ? options[0] : String(def.grade.better === 'lower' ? def.grade.min : def.grade.max);
  const [grade, setGrade] = useState(top);
  const [custom, setCustom] = useState<ProfileSubject>({ subject: '', level: def.levels ? 'HL' : undefined, grade: top });
  useEffect(() => {
    setGrade(top);
    setCustom({ subject: '', level: def.levels ? 'HL' : undefined, grade: top });
  }, [def.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const deferredGrade = useDeferredValue(grade);
  const ideas = useMemo(() => suggestions(profile, programs, def.subjects, { grade: deferredGrade, level: 'HL' }, ctx).slice(0, 6), [profile, programs, def, deferredGrade, ctx]);
  const manual = useMemo(() => (custom.subject && custom.grade !== '' ? whatIf(profile, programs, custom, ctx) : null), [custom, profile, programs, ctx]);
  const catalog = def.subjects.slice().sort((a, b) => a.name.localeCompare(b.name));
  const label = (c: ProfileSubject) => {
    const had = profile.subjects.find((s) => s.subject === c.subject);
    const n = data.name(c.subject);
    if (had && had.level === 'SL' && c.level === 'HL') return t.planner.take(n);
    if (had) return t.planner.raise(n, fmtValue(def.grade, c.grade));
    return t.planner.add(`${n}${c.level ? ` ${c.level}` : ''}`);
  };
  const short = (e: Evaluation) => `${e.program.university.replace(/^(University of|Universidad de|Universidade de) /, '')} ${e.program.program}`;
  return (
    <section className="mt-14" aria-labelledby="plan-h">
      <h2 id="plan-h" className="font-display text-2xl font-bold tracking-tight">{t.planner.title}</h2>
      <p className="mt-1 text-sm text-muted">{t.planner.lead}</p>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">{t.planner.ideas}</span>
            <GradeInput def={def} label={t.editor.grade} value={grade} onChange={setGrade} className="h-8" />
          </div>
          <ul className="mt-4 space-y-2">
            {ideas.length === 0 && <li className="text-sm text-muted">{t.planner.none}</li>}
            {ideas.map((w) => (
              <li key={w.change.subject + w.change.level} className="rounded-xl bg-sunk px-3 py-2 text-sm">
                <p className="font-semibold">{label(w.change)}</p>
                <p className="text-muted">
                  {w.opens.length > 0 && <>{t.planner.opens} {w.opens.slice(0, 4).map(short).join(', ')}{w.opens.length > 4 ? ` ${t.planner.andMore(w.opens.length - 4)}` : ''}. </>}
                  {w.closer.length > 0 && t.planner.closer(w.closer.length)}
                </p>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-5">
          <p className="text-sm font-semibold">{t.planner.try}</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <select className={`${input} w-full`} value={custom.subject} onChange={(e) => setCustom({ ...custom, subject: e.target.value })} aria-label={t.editor.subject}>
              <option value="">{t.planner.choose}</option>
              {catalog.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {def.levels && (
              <select className={`${input} w-20 px-2`} value={custom.level} onChange={(e) => setCustom({ ...custom, level: e.target.value as 'HL' | 'SL' })} aria-label={t.editor.level}>
                {def.levels.map((l) => <option key={l}>{l}</option>)}
              </select>
            )}
            <GradeInput def={def} label={t.editor.grade} value={custom.grade} onChange={(g) => setCustom({ ...custom, grade: g })} />
          </div>
          <div aria-live="polite">
            {manual && (
              <div className="mt-4 text-sm">
                {manual.opens.length === 0 && manual.closer.length === 0 && <p className="text-muted">{t.planner.nothingNew}</p>}
                {manual.opens.length > 0 && (
                  <>
                    <p className="font-semibold text-good">{t.planner.opensN(manual.opens.length)}</p>
                    <ul className="mt-1 list-disc pl-5">{manual.opens.slice(0, 12).map((e) => <li key={e.program.id}><a className="hover:underline" href={href('program', e.program.id)}>{e.program.university}, {e.program.program}</a></li>)}</ul>
                    {manual.opens.length > 12 && <p className="text-muted">{t.planner.andMore(manual.opens.length - 12)}</p>}
                  </>
                )}
                {manual.closer.length > 0 && <p className="mt-2 text-muted">{t.planner.closerN(manual.closer.length)}</p>}
              </div>
            )}
          </div>
          {def.id === 'ib' && <p className="mt-4 text-xs text-muted">{t.planner.ibNote}</p>}
        </div>
      </div>
    </section>
  );
}

/* ---------- Results list: grouped, filtered, paged so thousands stay fast ---------- */

const PAGE = 24;
const GROUPS: Status[] = ['eligible', 'check', 'near', 'no'];

function Group({ status, list, t }: { status: Status; list: Evaluation[]; t: Words }) {
  const [n, setN] = useState(PAGE);
  useEffect(() => setN(PAGE), [list]);
  return (
    <section className="mt-8" aria-labelledby={`g-${status}`}>
      <h2 id={`g-${status}`} className="mb-3 flex items-baseline gap-2 font-display text-xl font-bold">
        {t.status[status]}
        <span className="num text-base font-medium text-muted">{list.length}</span>
      </h2>
      <div className="grid gap-3 xl:grid-cols-2">
        {list.slice(0, n).map((e) => <ResultCard key={e.program.id} e={e} showStatus={false} inList />)}
      </div>
      {list.length > n && (
        <Button className="mt-3" onClick={() => setN(n + PAGE * 2)}>{t.check.showMore(Math.min(PAGE * 2, list.length - n))}</Button>
      )}
    </section>
  );
}

function Count({ value }: { value: number }) {
  // Numbers swap in a fixed box: the old one leaves, the new one arrives just after.
  const reduced = useReducedMotion();
  return (
    <span className="num relative inline-block overflow-hidden align-bottom font-semibold">
      <span className="invisible">{value}</span>
      <AnimatePresence initial={false}>
        <motion.span
          key={value}
          className="absolute inset-0"
          initial={reduced ? false : { y: '100%' }}
          animate={{ y: 0, transition: { duration: 0.18, ease: 'easeOut', delay: 0.09 } }}
          exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { y: '-100%', transition: { duration: 0.12, ease: 'easeIn' } }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Check() {
  const t = useT();
  const country = useCountry();
  const lang = useLang();
  const { data, error, retry } = useDataset();
  const ctx = useCtx(data);
  const [profiles, setProfiles] = useProfiles();
  const [countryF, setCountryF] = useState('');
  const [area, setArea] = useState('');
  const [search, setSearch] = useState('');
  const [showUnknown, setShowUnknown] = useState(false);
  const q = search.trim();
  const deferredQ = useDeferredValue(q);
  const profile = activeProfile(profiles);
  const def = data?.quals[profile.qualification];
  const setProfile = (p: Profile) => setProfiles({ ...profiles, byQ: { ...profiles.byQ, [p.qualification]: p }, example: false });
  const deferredProfile = useDeferredValue(profile);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of data?.programs ?? []) for (const k of new Set([...Object.keys(p.requirements), ...Object.keys(p.minimums ?? {})])) m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  }, [data]);
  const ready = hasInput(profile);
  const results = useMemo(() => (data && ctx && def && hasInput(deferredProfile) ? evaluateAll(deferredProfile, data.programs, ctx) : []), [data, ctx, def, deferredProfile]);
  const words = useMemo(() => searchWords(deferredQ), [deferredQ]);
  const shown = useMemo(() => results.filter((e) => (!countryF || e.program.country === countryF) && (!area || e.program.area === area) && matches(e.program, words)), [results, countryF, area, words]);
  const byStatus = useMemo(() => {
    const g: Record<Status, Evaluation[]> = { eligible: [], check: [], near: [], no: [], unknown: [] };
    for (const e of shown) g[e.status].push(e);
    return g;
  }, [shown]);
  const countries = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of data?.programs ?? []) n.set(p.country, (n.get(p.country) ?? 0) + 1);
    return [...n].sort((a, b) => country(a[0]).localeCompare(country(b[0]), lang));
  }, [data, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const areas = useMemo(() => [...new Set((data?.programs ?? []).map((p) => p.area).filter(Boolean) as string[])].sort((a, b) => AREA_NAMES[a][lang].localeCompare(AREA_NAMES[b][lang], lang)), [data, lang]);
  const planPrograms = useMemo(() => shown.filter((e) => e.status !== 'unknown').map((e) => e.program), [shown]);
  const filtered = !!(countryF || area || q);
  const withData = counts.get(profile.qualification) ?? 0;

  return (
    <Shell>
      <div className="grid gap-8 lg:grid-cols-[400px_1fr]">
        <aside className="min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:pb-4" data-lenis-prevent>
          <h1 className="font-display text-3xl font-bold leading-tight tracking-tight">{t.check.title}</h1>
          <p className="mt-2 text-sm text-muted">{t.check.lead}</p>
          <div className="mt-5 rounded-2xl border border-line bg-surface p-4">
            {data ? (
              <>
                <label htmlFor="qual" className="mb-1.5 block text-sm font-semibold">{t.check.qualification}</label>
                <QualPicker id="qual" data={data} counts={counts} value={profiles.active} onChange={(qq) => setProfiles({ ...profiles, active: qq })} />
                {profiles.example && profiles.active === EXAMPLE.qualification && (
                  <div className="mt-3 rounded-lg tint-accent px-3 py-2 text-sm">
                    {t.check.example}{' '}
                    <button type="button" className="-my-3 py-3 font-semibold underline" onClick={() => setProfiles({ active: profiles.active, byQ: {}, example: false })}>{t.check.startEmpty}</button>.
                  </div>
                )}
                <div className="mt-4">{ctx && def && <ProfileEditor data={data} ctx={ctx} profile={profile} onChange={setProfile} />}</div>
              </>
            ) : error ? null : (
              <Skeleton className="h-72" />
            )}
          </div>
        </aside>

        <div className="min-w-0">
          {error && (
            <div className="rounded-xl tint-near p-4" role="alert">
              <p>{t.check.loadError}</p>
              <Button className="mt-3" onClick={retry}>{t.check.retry}</Button>
            </div>
          )}
          {data && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2" aria-live="polite">
                {(['eligible', 'check', 'near', 'no'] as Status[]).map((s) => (
                  <Chip key={s} tone={TONE[s]} className="!text-sm">
                    <Count value={byStatus[s].length} /> {t.statusShort[s]}
                  </Chip>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <input type="search" className={`${input} h-10 min-w-0 flex-[2_1_14rem]`} placeholder={t.check.search} value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t.check.search} />
                {countries.length > 1 && (
                  <select className={`${input} h-10 min-w-0 flex-[1_1_10rem]`} value={countryF} onChange={(e) => setCountryF(e.target.value)} aria-label={t.data.country}>
                    <option value="">{t.check.allCountries(countries.length)}</option>
                    {countries.map(([c, n]) => <option key={c} value={c}>{country(c)} ({n})</option>)}
                  </select>
                )}
                {areas.length > 1 && (
                  <select className={`${input} h-10 min-w-0 flex-[1_1_10rem]`} value={area} onChange={(e) => setArea(e.target.value)} aria-label={t.check.allAreas}>
                    <option value="">{t.check.allAreas}</option>
                    {areas.map((a) => <option key={a} value={a}>{AREA_NAMES[a][lang]}</option>)}
                  </select>
                )}
              </div>
              {filtered && (
                <p className="text-sm text-muted">
                  {t.check.matches(shown.length)} · <button type="button" className="underline" onClick={() => { setSearch(''); setCountryF(''); setArea(''); }}>{t.check.clear}</button>
                </p>
              )}
            </div>
          )}
          {!data && !error && (
            <div className="mt-6 space-y-3">
              <Skeleton className="h-10 w-2/3" />
              <Skeleton className="h-40" />
              <Skeleton className="h-40" />
            </div>
          )}
          {data && def && withData === 0 && (
            <div className="mt-6 rounded-2xl border border-dashed border-line p-10 text-center">
              <p className="font-semibold">{t.check.noRecords(def.name)}</p>
              <p className="mt-1 text-sm text-muted">{t.check.noRecordsHelp} <a className="underline" href={`${REPO}/blob/main/CONTRIBUTING.md`}>{t.check.addOne}</a></p>
            </div>
          )}
          {data && def && withData > 0 && !ready && (
            <div className="mt-6 rounded-2xl border border-dashed border-line p-10 text-center">
              <p className="font-semibold">{t.check.empty(def.name)}</p>
              <p className="mt-1 text-sm text-muted">{t.check.emptyMeta(withData)}</p>
            </div>
          )}
          {data && def && ready && (
            <>
              {GROUPS.map((s) => (byStatus[s].length ? <Group key={s} status={s} list={byStatus[s]} t={t} /> : null))}
              {filtered && GROUPS.every((s) => !byStatus[s].length) && <p className="mt-8 text-muted">{t.check.nothing}</p>}
              {byStatus.unknown.length > 0 && (
                <section className="mt-8 rounded-xl border border-dashed border-line p-4 text-sm text-muted">
                  <p>
                    {t.check.unknownLine(byStatus.unknown.length, def.short)}{' '}
                    <button type="button" className="-my-3 py-3 font-medium text-ink underline" aria-expanded={showUnknown} onClick={() => setShowUnknown(!showUnknown)}>{showUnknown ? t.check.hideThem : t.check.showThem}</button>
                    {' · '}
                    <a className="underline" href={`${REPO}/blob/main/CONTRIBUTING.md`}>{t.check.addOne}</a>
                  </p>
                  {showUnknown && (
                    <ul className="mt-3 columns-1 gap-6 sm:columns-2">
                      {byStatus.unknown.slice(0, 300).map((e) => (
                        <li key={e.program.id} className="break-inside-avoid py-0.5"><a className="hover:underline" href={href('program', e.program.id)}>{e.program.university}, {e.program.program}</a></li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
              {ctx && <Planner data={data} ctx={ctx} profile={deferredProfile} programs={planPrograms} />}
            </>
          )}
          {data && <p className="mt-12 rounded-xl bg-sunk p-4 text-sm text-muted">{t.check.disclaimer}</p>}
        </div>
      </div>
    </Shell>
  );
}

const TITLES: Record<string, { en: string; es: string }> = {
  cohort: { en: 'Cohorts · Can I apply?', es: 'Grupos · Can I apply?' },
  data: { en: 'Data · Can I apply?', es: 'Datos · Can I apply?' },
  privacy: { en: 'Privacy · Can I apply?', es: 'Privacidad · Can I apply?' },
  terms: { en: 'Terms · Can I apply?', es: 'Términos · Can I apply?' },
  correct: { en: 'Suggest a correction · Can I apply?', es: 'Sugerir una corrección · Can I apply?' },
  '': { en: 'Can I apply? University entry requirements, checked against your subjects', es: 'Can I apply? Requisitos de ingreso a universidades, comparados con tus asignaturas' },
};

export function App() {
  const [a, b] = useRoute();
  const lang = useLang();
  const t = useT();
  useEffect(() => {
    if (a !== 'program') document.title = (TITLES[a ?? ''] ?? TITLES[''])[lang];
  }, [a, lang]);
  if (a === 'program' && b) return <ProgramPage id={b} />;
  if (a === 'correct' && b) return <Correct id={b} />;
  if (a === 'cohort') return <Cohort />;
  if (a === 'data') return <Browse focus={b} />;
  if (a === 'privacy') return <Privacy />;
  if (a === 'terms') return <Terms />;
  if (a) return <Shell><h1 className="font-display text-3xl font-bold">{t.notFound}</h1><A to={href()} className="mt-4">{t.backToCheck}</A></Shell>;
  return <Check />;
}
