import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import { evaluateAll, GRADE_SCALES, ibTotal, QUALIFICATION_NAMES, suggestions, whatIf } from './engine/evaluate';
import type { Evaluation, Profile, ProfileSubject, Qualification, Status } from './engine/types';
import { A, Button, Chip, COUNTRY, daysSince, fmtDate, href, input, Shell, Skeleton, useDataset, useRoute, type Dataset } from './kit';
import { Browse, Cohort, Privacy, ProgramPage, Terms } from './pages';

/* ---------- Profile storage: this device only ---------- */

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
const EMPTY: Record<Qualification, Profile> = {
  ib: { qualification: 'ib', core: 0, subjects: [] },
  'a-level': { qualification: 'a-level', subjects: [] },
  ap: { qualification: 'ap', subjects: [] },
};
const KEY = 'cia-profile';

function loadProfiles(): Profiles {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* storage unavailable: fall through to the example */
  }
  return { active: 'ib', byQ: { ...EMPTY, ib: EXAMPLE }, example: true };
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

/* ---------- Profile editor ---------- */

function ProfileEditor({ data, profile, onChange }: { data: Dataset; profile: Profile; onChange: (p: Profile) => void }) {
  const q = profile.qualification;
  const catalog = data.subjects.filter((s) => s.qualification === q).sort((a, b) => a.name.localeCompare(b.name));
  const scale = [...GRADE_SCALES[q]].reverse();
  const set = (i: number, s: ProfileSubject) => onChange({ ...profile, subjects: profile.subjects.map((x, j) => (j === i ? s : x)) });
  const used = new Set(profile.subjects.map((s) => s.subject));
  const add = () => {
    const next = catalog.find((s) => !used.has(s.id));
    if (next) onChange({ ...profile, subjects: [...profile.subjects, { subject: next.id, level: q === 'ib' ? 'SL' : undefined, grade: scale[1] }] });
  };
  const hlCount = profile.subjects.filter((s) => s.level === 'HL').length;
  return (
    <div>
      <ul className="space-y-2">
        {profile.subjects.map((s, i) => (
          <li key={i} className="flex gap-1.5">
            <select aria-label="Subject" className={`${input} min-w-0 flex-1 pr-7`} value={s.subject} onChange={(e) => set(i, { ...s, subject: e.target.value })}>
              {catalog.map((c) => (
                <option key={c.id} value={c.id} disabled={used.has(c.id) && c.id !== s.subject}>
                  {c.name}
                </option>
              ))}
            </select>
            {q === 'ib' && (
              <select aria-label="Level" className={`${input} w-16 px-2`} value={s.level} onChange={(e) => set(i, { ...s, level: e.target.value as 'HL' | 'SL' })}>
                <option>HL</option>
                <option>SL</option>
              </select>
            )}
            <select aria-label="Grade" className={`${input} num w-16 px-2`} value={s.grade} onChange={(e) => set(i, { ...s, grade: e.target.value })}>
              {scale.map((g) => <option key={g}>{g}</option>)}
            </select>
            <button type="button" aria-label="Remove subject" onClick={() => onChange({ ...profile, subjects: profile.subjects.filter((_, j) => j !== i) })} className="w-8 shrink-0 rounded-lg text-muted hover:bg-sunk hover:text-ink">
              ×
            </button>
          </li>
        ))}
      </ul>
      <Button size="sm" className="mt-3" onClick={add}>+ Add a subject</Button>
      {q === 'ib' && (
        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-dashed border-line pt-4 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-muted">TOK + EE points</span>
            <select className={`${input} num`} value={profile.core ?? 0} onChange={(e) => onChange({ ...profile, core: Number(e.target.value) })}>
              {[0, 1, 2, 3].map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
          <div className="flex flex-col gap-1">
            <span className="text-muted">Total</span>
            <span className="num flex h-10 items-center text-2xl font-semibold">{ibTotal(profile)}<span className="ml-1 text-sm font-normal text-muted">/ 45</span></span>
          </div>
          {(profile.subjects.length !== 6 || hlCount < 3) && (
            <p className="col-span-2 text-xs text-near">
              {profile.subjects.length !== 6 ? `The Diploma has six subjects; you've entered ${profile.subjects.length}. ` : ''}
              {hlCount < 3 ? `It needs at least three at HL; you have ${hlCount}.` : ''}
            </p>
          )}
        </div>
      )}
      <p className="mt-4 text-xs text-muted">Use predicted grades if you don't have results yet. Saved only in this browser.</p>
    </div>
  );
}

/* ---------- Result cards ---------- */

const STATUS: Record<Status, { label: string; tone: 'good' | 'near' | 'no' | 'muted' }> = {
  // Every record is a typical offer, not a guarantee: say so.
  eligible: { label: 'Meets the typical offer', tone: 'good' },
  near: { label: 'One gap away', tone: 'near' },
  no: { label: 'Not yet', tone: 'no' },
  unknown: { label: 'No data for your qualification', tone: 'muted' },
};

export function ResultCard({ e, compact, showStatus = true }: { e: Evaluation; compact?: boolean; showStatus?: boolean }) {
  const p = e.program;
  const stale = daysSince(p.last_verified) > 365;
  return (
    <motion.article layout="position" transition={{ duration: 0.2, ease: 'easeOut' }} className="rounded-2xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <a href={href('program', p.id)} className="font-display text-lg font-bold leading-snug hover:underline">{p.program}</a>
          <p className="text-sm text-muted">
            {p.university} · {COUNTRY[p.country] ?? p.country} · {p.entry} entry
          </p>
        </div>
        {showStatus && <Chip tone={STATUS[e.status].tone}>{STATUS[e.status].label}</Chip>}
      </div>
      {e.requirement && <p className="mt-3 rounded-lg bg-sunk px-3 py-2 text-sm">“{e.requirement.summary}”</p>}
      {e.gaps.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-sm">
          {e.gaps.map((g, i) => (
            <li key={i} className="flex gap-2">
              <span className={e.status === 'near' ? 'text-near' : 'text-muted'} aria-hidden="true">●</span>
              <span>
                <strong className="font-semibold">Needs {g.rule}.</strong> {g.why}
                {g.fix && e.status === 'near' && <span className="text-near"> {g.fix} would close it.</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {e.route && <p className="mt-2 text-sm text-muted">Met through the route for: {e.route}.</p>}
      {!compact && e.advisories.length > 0 && <p className="mt-2 text-sm text-muted">Also asked for, if possible: {e.advisories.join('; ')}.</p>}
      {!compact && (p.tests?.length ?? 0) > 0 && <p className="mt-2 text-sm text-muted">Admissions test: {p.tests!.join(', ')}.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <a href={e.requirement?.source ?? p.url} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline-offset-2 hover:underline">
          Confirm on the university's page ↗
        </a>
        <span className={`text-xs ${stale ? 'text-near' : 'text-muted'}`}>Verified {fmtDate(p.last_verified)}{stale ? ', over a year ago' : ''}</span>
      </div>
    </motion.article>
  );
}

/* ---------- Planner ---------- */

function Planner({ data, profile }: { data: Dataset; profile: Profile }) {
  const q = profile.qualification;
  const scale = [...GRADE_SCALES[q]].reverse();
  const [grade, setGrade] = useState(scale[0]);
  const [custom, setCustom] = useState<ProfileSubject>({ subject: '', level: q === 'ib' ? 'HL' : undefined, grade: scale[1] });
  useEffect(() => {
    setGrade(scale[0]);
    setCustom({ subject: '', level: q === 'ib' ? 'HL' : undefined, grade: scale[1] });
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const ideas = useMemo(() => suggestions(profile, data.programs, data.subjects, { grade, level: 'HL' }, data.name).slice(0, 6), [profile, data, grade]);
  const manual = useMemo(() => (custom.subject ? whatIf(profile, data.programs, custom, data.name) : null), [custom, profile, data]);
  const catalog = data.subjects.filter((s) => s.qualification === q).sort((a, b) => a.name.localeCompare(b.name));
  const label = (c: ProfileSubject) => {
    const had = profile.subjects.find((s) => s.subject === c.subject);
    const n = data.name(c.subject);
    if (had && had.level === 'SL' && c.level === 'HL') return `Take ${n} at HL`;
    if (had) return `Raise ${n} to ${c.grade}`;
    return `Add ${n}${c.level ? ` ${c.level}` : ''}`;
  };
  return (
    <section className="mt-14">
      <h2 className="font-display text-2xl font-bold tracking-tight">Plan ahead</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">What changes would open more programs? Each idea assumes you'd get the grade you pick here.</p>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">Ideas, assuming a grade of</span>
            <select className={`${input} num h-8 w-16 px-2`} value={grade} onChange={(e) => setGrade(e.target.value)} aria-label="Assumed grade">
              {scale.map((g) => <option key={g}>{g}</option>)}
            </select>
          </div>
          <ul className="mt-4 space-y-2">
            {ideas.length === 0 && <li className="text-sm text-muted">No single change opens anything new in this dataset.</li>}
            {ideas.map((w) => (
              <li key={w.change.subject + w.change.level} className="rounded-xl bg-sunk px-3 py-2 text-sm">
                <p className="font-semibold">{label(w.change)}</p>
                <p className="text-muted">
                  {w.opens.length > 0 && <>Opens {w.opens.map((e) => `${e.program.university.replace(/^University of /, '')} ${e.program.program}`).join(', ')}. </>}
                  {w.closer.length > 0 && <>Brings {w.closer.length} more closer.</>}
                </p>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-5">
          <p className="text-sm font-semibold">Try a specific change</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <select className={`${input} w-full`} value={custom.subject} onChange={(e) => setCustom({ ...custom, subject: e.target.value })} aria-label="Subject to add or change">
              <option value="">Choose a subject…</option>
              {catalog.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {q === 'ib' && (
              <select className={`${input} w-20 px-2`} value={custom.level} onChange={(e) => setCustom({ ...custom, level: e.target.value as 'HL' | 'SL' })} aria-label="Level">
                <option>HL</option>
                <option>SL</option>
              </select>
            )}
            <select className={`${input} num w-20 px-2`} value={custom.grade} onChange={(e) => setCustom({ ...custom, grade: e.target.value })} aria-label="Grade">
              {scale.map((g) => <option key={g}>{g}</option>)}
            </select>
          </div>
          {manual && (
            <div className="mt-4 text-sm">
              {manual.opens.length === 0 && manual.closer.length === 0 && <p className="text-muted">That change doesn't open anything new in this dataset.</p>}
              {manual.opens.length > 0 && (
                <>
                  <p className="font-semibold text-good">Opens {manual.opens.length}:</p>
                  <ul className="mt-1 list-disc pl-5">{manual.opens.map((e) => <li key={e.program.id}>{e.program.university}, {e.program.program}</li>)}</ul>
                </>
              )}
              {manual.closer.length > 0 && <p className="mt-2 text-muted">Brings {manual.closer.length} more program{manual.closer.length === 1 ? '' : 's'} closer.</p>}
            </div>
          )}
          {q === 'ib' && <p className="mt-4 text-xs text-muted">The IB Diploma has six subjects. Adding one usually means dropping another: remove a subject above to see the full effect.</p>}
        </div>
      </div>
    </section>
  );
}

/* ---------- The Check page ---------- */

function Check() {
  const { data, error } = useDataset();
  const [profiles, setProfiles] = useProfiles();
  const [country, setCountry] = useState('');
  const [search, setSearch] = useState('');
  const profile = profiles.byQ[profiles.active];
  const setProfile = (p: Profile) => setProfiles({ ...profiles, byQ: { ...profiles.byQ, [p.qualification]: p }, example: false });
  const results = useMemo(() => (data ? evaluateAll(profile, data.programs, data.name) : []), [data, profile]);
  const shown = results.filter((e) => (!country || e.program.country === country) && (!search || `${e.program.university} ${e.program.program}`.toLowerCase().includes(search.toLowerCase())));
  const groups: Status[] = ['eligible', 'near', 'no', 'unknown'];
  const countries = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of data?.programs ?? []) n.set(p.country, (n.get(p.country) ?? 0) + 1);
    return [...n].sort((a, b) => (COUNTRY[a[0]] ?? a[0]).localeCompare(COUNTRY[b[0]] ?? b[0]));
  }, [data]);
  const count = (s: Status) => shown.filter((e) => e.status === s).length;

  return (
    <Shell>
      <div className="grid gap-8 lg:grid-cols-[420px_1fr]">
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <h1 className="font-display text-3xl font-bold leading-tight tracking-tight">Which programs can you apply to?</h1>
          <p className="mt-2 text-sm text-muted">Enter your subjects and grades once. Every answer shows the exact rule and links to the university.</p>
          <div className="mt-5 rounded-2xl border border-line bg-surface p-4">
            <div className="mb-4 grid grid-cols-3 rounded-lg bg-sunk p-0.5 text-sm" role="tablist" aria-label="Qualification">
              {(['ib', 'a-level', 'ap'] as Qualification[]).map((q) => (
                <button key={q} role="tab" aria-selected={profiles.active === q} type="button" onClick={() => setProfiles({ ...profiles, active: q })} className={`rounded-md py-1.5 font-medium ${profiles.active === q ? 'bg-surface shadow-[var(--shadow)]' : 'text-muted'}`}>
                  {q === 'ib' ? 'IB' : q === 'a-level' ? 'A-levels' : 'AP'}
                </button>
              ))}
            </div>
            {profiles.example && (
              <div className="mb-4 rounded-lg tint-accent px-3 py-2 text-sm">
                This is an example profile. Change it, or{' '}
                <button type="button" className="font-semibold underline" onClick={() => setProfiles({ active: profiles.active, byQ: EMPTY, example: false })}>
                  start empty
                </button>
                .
              </div>
            )}
            {data ? <ProfileEditor data={data} profile={profile} onChange={setProfile} /> : <Skeleton className="h-72" />}
          </div>
        </aside>

        <div>
          {error && <p className="rounded-xl tint-near p-4">The dataset couldn't load: {error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {(['eligible', 'near', 'no'] as Status[]).map((s) => (
              <Chip key={s} tone={STATUS[s].tone} className="!text-sm">
                <span className="num font-semibold">{data ? count(s) : '·'}</span> {STATUS[s].label.toLowerCase()}
              </Chip>
            ))}
            <span className="hidden flex-1 xl:block" />
            <input className={`${input} h-9 w-36`} placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search programs" />
            {/* Only a real choice is a filter: with one country covered, say what's covered instead. */}
            {countries.length > 1 ? (
              <select className={`${input} h-9`} value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Country">
                <option value="">All {countries.length} countries</option>
                {countries.map(([c, n]) => <option key={c} value={c}>{COUNTRY[c] ?? c} ({n})</option>)}
              </select>
            ) : (
              data && <span className="text-sm text-muted">{data.programs.length} programs, {countries.map(([c]) => COUNTRY[c] ?? c).join(', ')} so far</span>
            )}
          </div>
          {!data && !error && (
            <div className="mt-6 space-y-3">
              <Skeleton className="h-40" />
              <Skeleton className="h-40" />
            </div>
          )}
          {data && profile.subjects.length === 0 && (
            <div className="mt-6 rounded-2xl border border-dashed border-line p-10 text-center">
              <p className="font-semibold">Add your {QUALIFICATION_NAMES[profile.qualification]} subjects to see where you stand.</p>
              <p className="mt-1 text-sm text-muted">{data.programs.length} programs are checked against them instantly.</p>
            </div>
          )}
          {data && profile.subjects.length > 0 &&
            groups.map((s) => {
              const list = shown.filter((e) => e.status === s);
              if (!list.length) return null;
              return (
                <section key={s} className="mt-8">
                  <h2 className="mb-3 flex items-baseline gap-2 font-display text-xl font-bold">
                    {STATUS[s].label}
                    <span className="num text-base font-medium text-muted">{list.length}</span>
                  </h2>
                  {s === 'unknown' ? (
                    <p className="text-sm text-muted">
                      {list.map((e) => `${e.program.university}, ${e.program.program}`).join(' · ')}. No {QUALIFICATION_NAMES[profile.qualification]} requirement is recorded for these yet.{' '}
                      <a className="underline" href="https://github.com/manavpurswani/university-dataset/blob/main/CONTRIBUTING.md">Add one</a>.
                    </p>
                  ) : (
                    <div className="grid gap-3 xl:grid-cols-2">
                      <AnimatePresence initial={false}>
                        {list.map((e) => <ResultCard key={e.program.id} e={e} showStatus={false} />)}
                      </AnimatePresence>
                    </div>
                  )}
                </section>
              );
            })}
          {data && profile.subjects.length > 0 && <Planner data={data} profile={profile} />}
          {data && (
            <p className="mt-12 rounded-xl bg-sunk p-4 text-sm text-muted">
              Meeting the published minimum doesn't mean you'll get an offer, and universities change their requirements every year. This tool checks the rules as written in each record and always links to the university's own page. Spotted something out of date? Every program page has a link to report it.
            </p>
          )}
        </div>
      </div>
    </Shell>
  );
}

export function App() {
  const [a, b] = useRoute();
  useEffect(() => {
    document.title = a === 'cohort' ? 'Cohorts · Can I apply?' : a === 'data' ? 'Data · Can I apply?' : 'Can I apply? University entry requirements, checked against your subjects';
  }, [a]);
  if (a === 'program' && b) return <ProgramPage id={b} />;
  if (a === 'cohort') return <Cohort />;
  if (a === 'data') return <Browse />;
  if (a === 'privacy') return <Privacy />;
  if (a === 'terms') return <Terms />;
  if (a) return <Shell><p>Page not found. <A to={href()}>Back to Check</A></p></Shell>;
  return <Check />;
}
