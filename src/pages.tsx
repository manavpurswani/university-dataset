import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { evaluate, fmtValue, measureName, parseSubjects, STATUS_ORDER, type Ctx } from './engine/evaluate';
import type { Evaluation, Profile, QualificationDef, QualificationRequirement, RuleSet, Status } from './engine/types';
import { activeProfile, ResultCard, TONE, useProfiles } from './App';
import { AREA_NAMES, useLang, useT } from './i18n';
import { A, Button, Chip, Quote, daysSince, languageName, fmtDate, fold, href, input, issueUrl, matches, REPO, searchWords, Shell, Skeleton, useCountry, useCtx, useDataset, type Dataset } from './kit';

/* ---------- Rules, in words ---------- */

function ruleItems(rules: RuleSet, data: Dataset, def: QualificationDef, ctx: Ctx): string[] {
  const es = ctx.lang === 'es';
  const items: string[] = [];
  if (rules.total) items.push(es ? `Al menos ${rules.total} puntos en total` : `At least ${rules.total} points in total`);
  for (const m of rules.measures ?? []) {
    const md = def.measures?.find((x) => x.id === m.measure);
    if (!md) continue;
    const name = measureName(md, ctx);
    const lower = md.scale.better === 'lower';
    items.push(es ? `${name}: ${fmtValue(md.scale, m.min)}${lower ? ' o mejor (más bajo es mejor)' : ' o más'}` : `${name} of ${fmtValue(md.scale, m.min)}${lower ? ' or better (lower is better)' : ' or more'}`);
  }
  if (rules.hl_grades) items.push(es ? `${rules.hl_grades.join('')} en Nivel Superior` : `${rules.hl_grades.join('')} at Higher Level`);
  if (rules.hl_sum) items.push(es ? `${rules.hl_sum.min} puntos entre tus ${rules.hl_sum.count} mejores asignaturas de NS` : `${rules.hl_sum.min} points across your best ${rules.hl_sum.count} HL subjects`);
  if (rules.hl_floor) items.push(es ? `Ninguna asignatura de NS por debajo de ${rules.hl_floor}` : `No HL subject below ${rules.hl_floor}`);
  if (rules.grades) {
    const g = def.id === 'a-level' ? rules.grades.join('') : rules.grades.map((x) => fmtValue(def.grade, x)).join(', ');
    items.push(es ? `Notas de ${g} o mejores` : `Grades of ${g} or better`);
  }
  if (rules.count) items.push(es ? `${rules.count.n} asignaturas con ${fmtValue(def.grade, rules.count.min)} o más` : `${rules.count.n} subjects at ${fmtValue(def.grade, rules.count.min)} or better`);
  for (const mo of rules.mean_of ?? []) {
    const what = mo.label ?? mo.slots.map((sl) => sl.map(data.name).join(es ? ' o ' : ' or ')).join(', ');
    items.push(es ? `Promedio de ${fmtValue(def.grade, mo.min)} entre ${what}` : `An average of ${fmtValue(def.grade, mo.min)} across ${what}`);
  }
  for (const w of rules.weighted ?? []) {
    const parts = w.parts.map((pt) => `${+pt.weight.toFixed(1)}% ${pt.label}`).join(', ');
    items.push(es ? `${w.label} de ${w.min} o más: ${parts}` : `${w.label} of ${w.min} or more: ${parts}`);
  }
  for (const s of rules.subjects ?? []) {
    const n = s.subject.map(data.name).join(es ? ' o ' : ' or ');
    const pair = (level?: string, m?: string | number) =>
      `${level ? (es ? ` en ${level}` : ` at ${level}`) : ''}${m !== undefined ? (es ? `, nota ${fmtValue(def.grade, m)} o más` : `, grade ${fmtValue(def.grade, m)}+`) : ''}`;
    const anyLevel = es ? ' en cualquier nivel' : ' at any level';
    const pairs = [pair(s.level, s.min), ...(s.or ?? []).map((o) => (!o.level && def.levels ? anyLevel : '') + pair(o.level, o.min).replace(/^, /, !o.level && def.levels ? ', ' : ' '))].join(es ? '; o' : '; or');
    items.push(`${s.advisory ? (es ? 'Si es posible: ' : 'If possible: ') : ''}${n}${pairs}${s.note ? ` (${s.note})` : ''}`);
  }
  return items;
}

function RuleList({ rules, data, def, ctx }: { rules: RuleSet; data: Dataset; def: QualificationDef; ctx: Ctx }) {
  const t = useT();
  const items = ruleItems(rules, data, def, ctx);
  return (
    <>
      <ul className="space-y-1.5 text-sm">
        {items.map((x) => (
          <li key={x} className="flex gap-2"><span className="text-accent" aria-hidden="true">✓</span>{x}</li>
        ))}
      </ul>
      {(rules.past_cutoffs?.length ?? 0) > 0 && (
        <div className="mt-3 text-sm">
          <p className="font-semibold">{t.program.pastCutoffs}</p>
          <ul className="mt-1 space-y-1">{rules.past_cutoffs!.map((pc) => {
            const md = def.measures?.find((m) => m.id === pc.measure);
            return <li key={pc.measure + pc.year}>{md ? measureName(md, ctx) : pc.measure}, {pc.year}: <span className="num font-semibold">{md ? fmtValue(md.scale, pc.value) : pc.value}</span></li>;
          })}</ul>
          <p className="mt-1 text-xs text-muted">{t.program.pastCutoffsNote}</p>
        </div>
      )}
      {(rules.check?.length ?? 0) > 0 && (
        <div className="mt-3 text-sm">
          <p className="font-semibold">{t.card.cantCheck}</p>
          <ul className="mt-1 space-y-1">{rules.check!.map((c) => <li key={c} className="flex gap-2"><span aria-hidden="true" className="text-check">?</span>{c}</li>)}</ul>
        </div>
      )}
    </>
  );
}

function RequirementBlock({ q, r, data, ctx }: { q: string; r: QualificationRequirement; data: Dataset; ctx: Ctx }) {
  const t = useT();
  const def = data.quals[q];
  if (!def) return null;
  return (
    <section className="mt-6 rounded-2xl border border-line bg-surface p-6">
      <h3 className="font-display text-xl font-bold">{def.name}</h3>
      <Quote r={r} className="mt-3 border-l-2 border-accent pl-3 text-[15px]" />
      {r.accepted === false ? (
        <p className="mt-4 rounded-lg tint-no px-3 py-2 text-sm font-medium">{ctx.lang === 'es' ? `No acepta ${def.short} para el ingreso directo.` : `${def.short} isn't accepted for direct entry.`}</p>
      ) : (
        <div className="mt-4"><RuleList rules={r.rules ?? {}} data={data} def={def} ctx={ctx} /></div>
      )}
      {r.alternatives?.map((alt) => (
        <div key={alt.label} className="mt-4 rounded-xl bg-sunk p-4">
          <p className="mb-2 text-sm font-semibold">{t.program.alternative} {alt.label}</p>
          <RuleList rules={alt.rules} data={data} def={def} ctx={ctx} />
        </div>
      ))}
      {r.notes?.map((n) => <p key={n} className="mt-3 text-sm text-muted">{n}</p>)}
      <a href={r.source} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-11 items-center break-all text-sm font-medium text-accent underline-offset-2 hover:underline">
        {t.program.source} {new URL(r.source).hostname}{new URL(r.source).pathname.length > 1 ? '/…' : ''} <span aria-hidden="true">↗</span>
      </a>
    </section>
  );
}

/** A CSV cell a spreadsheet won't run: text starting with = + - @ is prefixed with a quote. */
export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function ProgramPage({ id }: { id: string }) {
  const t = useT();
  const lang = useLang();
  const country = useCountry();
  const { data } = useDataset();
  const ctx = useCtx(data);
  const [profiles] = useProfiles();
  const p = data?.programs.find((x) => x.id === id);
  useEffect(() => {
    if (p) document.title = `${p.program}, ${p.university} · Can I apply?`;
  }, [p]);
  if (!data || !ctx) return <Shell wide={false}><Skeleton className="h-10 w-2/3" /><Skeleton className="mt-4 h-96" /></Shell>;
  if (!p) return <Shell wide={false}><p>{t.program.notFound(id)} <a className="underline" href={href('data')}>{t.program.browse}</a></p></Shell>;
  const mine = activeProfile(profiles);
  const e = mine.subjects.length ? evaluate(mine, p, ctx) : null;
  const stale = daysSince(p.last_verified) > 365;
  const minimums = Object.entries(p.minimums ?? {}).filter(([q]) => !p.requirements[q]);
  return (
    <Shell wide={false}>
      <a href={href()} className="-ml-1 inline-flex min-h-11 items-center px-1 text-sm text-muted hover:text-ink">{t.program.back}</a>
      <h1 className="mt-3 font-display text-4xl font-bold tracking-tight">{p.program}</h1>
      <p className="mt-1 text-lg text-muted">{p.university}{p.award ? ` · ${p.award}` : ''}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Chip>{country(p.country)}{p.city ? `, ${p.city}` : ''}</Chip>
        <Chip><span className="num">{p.entry}</span>&nbsp;{t.card.entry}</Chip>
        {p.area && <Chip>{AREA_NAMES[p.area]?.[lang]}</Chip>}
        {p.language && <Chip>{t.program.taught} {languageName(p.language, lang)}</Chip>}
        <Chip tone={stale ? 'near' : 'good'}>{t.card.verified} {fmtDate(p.last_verified, lang)}</Chip>
        {(p.tests ?? []).map((x) => <Chip key={x} tone="accent">{x}</Chip>)}
      </div>
      {e && (
        <div className="mt-8">
          <p className="mb-2 text-sm font-semibold">{t.program.yourProfile(data.quals[mine.qualification]?.name ?? mine.qualification)}</p>
          <ResultCard e={e} compact />
        </div>
      )}
      {Object.keys(p.requirements).length > 0 && <h2 className="mt-10 font-display text-2xl font-bold">{t.program.byQual}</h2>}
      {Object.entries(p.requirements).map(([q, r]) => <RequirementBlock key={q} q={q} r={r!} data={data} ctx={ctx} />)}
      {minimums.length > 0 && (
        <section className="mt-10">
          <h2 className="font-display text-2xl font-bold">{t.program.minimumsTitle}</h2>
          <p className="mt-1 text-sm text-muted">{t.program.minimumsLead}</p>
          {minimums.map(([q, r]) => <RequirementBlock key={q} q={q} r={r!} data={data} ctx={ctx} />)}
        </section>
      )}
      {(p.notes?.length ?? 0) > 0 && (
        <section className="mt-8">
          <h2 className="font-display text-xl font-bold">{t.program.worth}</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{p.notes!.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      )}
      <section className="mt-8 rounded-2xl bg-sunk p-5 text-sm">
        <h2 className="font-semibold">{t.program.provenance}</h2>
        <p className="mt-1 text-muted">{t.program.provenanceText(fmtDate(p.last_verified, lang))}</p>
        <p className="mt-1 flex flex-wrap gap-x-4">
          {p.file && <a className="inline-flex min-h-11 items-center underline" href={`${REPO}/blob/main/${p.file}`} target="_blank" rel="noopener noreferrer">{t.program.record} ↗</a>}
          {p.file && <a className="inline-flex min-h-11 items-center underline" href={`${REPO}/commits/main/${p.file}`} target="_blank" rel="noopener noreferrer">{t.program.history} ↗</a>}
        </p>
      </section>
      <div className="mt-8 flex flex-wrap gap-2">
        <A to={p.url} variant="primary" external>{t.program.open} <span aria-hidden="true">↗</span></A>
        <A to={href('correct', p.id)}>{t.program.correct}</A>
      </div>
    </Shell>
  );
}

/* ---------- Corrections: for universities and anyone else ---------- */

export function Correct({ id }: { id: string }) {
  const t = useT();
  const { data } = useDataset();
  const p = data?.programs.find((x) => x.id === id);
  const inst = data?.institutions.find((u) => u.key === p?.institution);
  const [part, setPart] = useState('');
  const [what, setWhat] = useState('');
  const [source, setSource] = useState('');
  const [staff, setStaff] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!data) return <Shell wide={false}><Skeleton className="h-96" /></Shell>;
  if (!p) return <Shell wide={false}><p>{t.program.notFound(id)}</p></Shell>;
  const domains = inst ? [...inst.domains, ...(inst.official_sources ?? []).map((o) => o.domain)] : [];
  let host = '';
  try {
    host = source ? new URL(source).hostname : '';
  } catch {
    host = '';
  }
  const offDomain = !!host && !domains.some((d) => host === d || host.endsWith('.' + d));
  const title = `Correction: ${p.university}, ${p.program}`;
  const body = [
    `**Record:** \`${p.id}\` (${p.university}, ${p.program}, ${p.entry} entry)`,
    `**File:** \`${p.file ?? ''}\``,
    `**Part:** ${part || 'the whole record'}`,
    '',
    '**What is wrong or out of date?**',
    what || '(not filled in)',
    '',
    `**Where the correct requirement is published:** ${source || '(not filled in)'}`,
    `**From the university:** ${staff ? 'yes' : 'no'}`,
  ].join('\n');
  const ready = what.trim().length > 0 && /^https:\/\//.test(source);
  return (
    <Shell wide={false}>
      <a href={href('program', p.id)} className="text-sm text-muted hover:text-ink">← {p.program}, {p.university}</a>
      <h1 className="mt-3 font-display text-4xl font-bold tracking-tight">{t.correct.title}</h1>
      <p className="mt-2 text-muted">{t.correct.lead(`${p.program}, ${p.university}`)}</p>
      <form className="mt-6 space-y-5 rounded-2xl border border-line bg-surface p-6" onSubmit={(e) => e.preventDefault()}>
        <label className="block text-sm">
          <span className="font-semibold">{t.correct.which}</span>
          <select className={`${input} mt-1 w-full`} value={part} onChange={(e) => setPart(e.target.value)}>
            <option value="">{t.correct.whole}</option>
            {[...Object.keys(p.requirements), ...Object.keys(p.minimums ?? {})].filter((q, i, a) => a.indexOf(q) === i).map((q) => <option key={q} value={data.quals[q]?.name ?? q}>{data.quals[q]?.name ?? q}</option>)}
          </select>
        </label>
        <label className="block text-sm">
          <span className="font-semibold">{t.correct.what}</span>
          <span className="block text-muted">{t.correct.whatHint}</span>
          <textarea required className={`${input} mt-1 h-32 w-full py-2`} value={what} onChange={(e) => setWhat(e.target.value)} />
        </label>
        <label className="block text-sm">
          <span className="font-semibold">{t.correct.source}</span>
          <input required type="url" inputMode="url" placeholder="https://" className={`${input} mt-1 w-full`} value={source} onChange={(e) => setSource(e.target.value)} aria-describedby="src-warn" />
          <span id="src-warn" className="mt-1 block min-h-5 text-near" aria-live="polite">{offDomain ? t.correct.sourceWarn(domains.join(', ')) : ''}</span>
        </label>
        <fieldset className="text-sm">
          <legend className="font-semibold">{t.correct.role}</legend>
          <div className="mt-1 flex flex-col gap-1">
            <label className="flex min-h-11 items-center gap-2"><input type="radio" name="staff" checked={!staff} onChange={() => setStaff(false)} className="size-4 accent-accent" /> {t.correct.roleNo}</label>
            <label className="flex min-h-11 items-center gap-2"><input type="radio" name="staff" checked={staff} onChange={() => setStaff(true)} className="size-4 accent-accent" /> {t.correct.roleYes}</label>
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-2">
          {ready ? (
            <A to={issueUrl(title, body)} variant="primary" external>{t.correct.github} <span aria-hidden="true">↗</span></A>
          ) : (
            <Button variant="primary" disabled aria-describedby="ready-hint">{t.correct.github} <span aria-hidden="true">↗</span></Button>
          )}
          <Button
            disabled={!ready}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(`${title}\n\n${body}`);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } catch {
                /* clipboard blocked: the GitHub button still works */
              }
            }}
          >
            {copied ? t.correct.copied : t.correct.copy}
          </Button>
        </div>
        {!ready && <p id="ready-hint" className="text-sm text-muted">{t.correct.readyHint}</p>}
        <p className="text-xs text-muted">{t.correct.needAccount}</p>
      </form>
    </Shell>
  );
}

/* ---------- Cohorts: counselors run a whole class at once ---------- */

const TEMPLATE = `student,qualification,core,gpa,subjects
Student 01,ib,2,,"Maths AA HL 7; Physics HL 6; Economics HL 6; English A: Literature SL 6; Spanish B SL 7; Chemistry SL 5"
Student 02,a-level,,,"Mathematics A*; Further Mathematics A; Physics A"
Student 03,ap,,3.9,"Calculus BC 5; Physics C: Mechanics 5; Chemistry 4"
`;

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  const src = text.replace(/^\uFEFF/, '');
  // Semicolon-separated files (common in Spanish and German Excel) are read too.
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = !firstLine.includes(',') && firstLine.includes(';') ? ';' : ',';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

/** Match "ib", "IB Diploma", "A level", "cbse"... to a qualification id. */
export function findQual(quals: Record<string, QualificationDef>, text: string): QualificationDef | undefined {
  const t = fold(text).replace(/[\s_-]+/g, '');
  return Object.values(quals).find((q) => [q.id, q.short, q.name].some((x) => fold(x).replace(/[\s_-]+/g, '') === t)) ?? (t === 'alevels' || t === 'alevel' ? quals['a-level'] : undefined);
}

export function runCohort(text: string, data: Dataset, ctx: Ctx) {
  const rows = parseCsv(text);
  const [head, ...body] = rows;
  if (!head) return { students: [], problems: ['empty'] as string[], fatal: true };
  const cols = head.map((h) => fold(h).trim());
  const col = (n: string) => cols.indexOf(n);
  const [ci, qi, ki, si] = [col('student'), col('qualification'), col('core'), col('subjects')];
  if (ci < 0 || qi < 0 || si < 0) return { students: [], problems: ['columns'], fatal: true };
  const problems: string[] = [];
  const students = body.map((r, i) => {
    const def = findQual(data.quals, r[qi] ?? '');
    if (!def) problems.push(`Row ${i + 2}: qualification "${r[qi]}" isn't one this tool knows (${Object.keys(data.quals).join(', ')}).`);
    const parsed = def ? parseSubjects(data.subjects, def, r[si] ?? '') : { subjects: [], unknown: [], why: [] };
    parsed.unknown.forEach((u, k) => problems.push(`Row ${i + 2} (${r[ci]}): couldn't read "${u}"${parsed.why[k] === 'grade' && def ? `: the grade isn't on the ${def.short} scale (${def.grade.type === 'ordinal' ? def.grade.values.join(' ') : `${def.grade.min} to ${def.grade.max}${def.grade.unit ?? ''}`})` : ': no subject with that name'}.`));
    const measures: Record<string, number> = {};
    for (const m of def?.measures ?? []) {
      const j = col(m.id);
      if (j >= 0 && r[j]?.trim()) {
        const v = Number(r[j].replace(',', '.'));
        if (Number.isFinite(v) && v >= m.scale.min && v <= m.scale.max) measures[m.id] = v;
        else problems.push(`Row ${i + 2} (${r[ci]}): ${m.id} "${r[j]}" isn't between ${m.scale.min} and ${m.scale.max}.`);
      }
    }
    let core = 0;
    if (def?.id === 'ib' && ki >= 0 && r[ki]?.trim()) {
      const v = Number(r[ki]);
      if (Number.isInteger(v) && v >= 0 && v <= 3) core = v;
      else problems.push(`Row ${i + 2} (${r[ci]}): core "${r[ki]}" isn't a whole number from 0 to 3, so it counts as 0.`);
    }
    const profile: Profile = { qualification: def?.id ?? 'ib', subjects: parsed.subjects, core, measures };
    const results = def ? data.programs.map((p) => evaluate(profile, p, ctx)) : [];
    return { name: r[ci]?.trim() || `Row ${i + 2}`, profile, results, def };
  });
  return { students, problems, fatal: false };
}

export function Cohort() {
  const t = useT();
  const { data } = useDataset();
  const ctx = useCtx(data);
  const [text, setText] = useState(TEMPLATE);
  const [tooBig, setTooBig] = useState(false);
  const [filter, setFilter] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const run = useMemo(() => (data && ctx ? runCohort(text, data, ctx) : null), [text, data, ctx]);
  const words = useMemo(() => searchWords(filter), [filter]);
  const pick = (rs: Evaluation[]) => rs.filter((e) => e.status !== 'unknown' && matches(e.program, words));
  const download = () => {
    if (!run) return;
    const lines = [['student', 'qualification', 'program_id', 'university', 'program', 'country', 'status', 'reasons', 'cannot_check', 'source', 'last_verified'].join(',')];
    for (const s of run.students)
      for (const e of pick(s.results).sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]))
        lines.push([s.name, s.profile.qualification, e.program.id, e.program.university, e.program.program, e.program.country, e.status, e.gaps.map((g) => `Needs ${g.rule}. ${g.why}`).join(' '), e.unchecked.join(' '), e.requirement?.source ?? e.program.url, e.program.last_verified].map(csvCell).join(','));
    const a = document.createElement('a');
    // BOM so Excel reads accents; CRLF line ends per RFC 4180.
    a.href = URL.createObjectURL(new Blob([`\uFEFF${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }));
    a.download = 'cohort-results.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const tally = (rs: Evaluation[], s: Status) => rs.filter((e) => e.status === s).length;
  return (
    <Shell>
      <h1 className="font-display text-4xl font-bold tracking-tight">{t.cohort.title}</h1>
      <p className="mt-2 text-muted">{t.cohort.lead}</p>
      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_1fr]">
        <div>
          <textarea className={`${input} h-56 w-full py-2 font-mono text-base sm:text-[12.5px]`} value={text} onChange={(e) => setText(e.target.value)} aria-label="CSV" spellCheck={false} data-lenis-prevent />
          <div className="mt-2 flex flex-wrap gap-2">
            <input ref={file} type="file" accept=".csv,text/csv" hidden onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                // 2 MB is tens of thousands of students; anything bigger is probably the wrong file
                setTooBig(f.size > 2_000_000);
                if (f.size <= 2_000_000) setText(await f.text());
              }} />
            <Button onClick={() => file.current?.click()}>{t.cohort.upload}</Button>
            <Button onClick={() => setText(TEMPLATE)}>{t.cohort.reset}</Button>
            <Button variant="primary" onClick={download} disabled={!run?.students.length}>{t.cohort.download}</Button>
          </div>
          {tooBig && <p role="alert" className="mt-2 text-sm text-near">{t.cohort.tooBig}</p>}
        </div>
        <div className="rounded-2xl border border-line bg-surface p-5 text-sm">
          <p className="font-semibold">{t.cohort.format}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
            <li><code>qualification</code>: {data ? Object.keys(data.quals).map((k, i) => <span key={k}>{i ? ', ' : ''}<code>{k}</code></span>) : '…'}</li>
            <li><code>subjects</code>: separated by <code>;</code>, each as name, level (IB only) and grade: <code>Physics HL 6</code>, <code>Mathematics A*</code>, <code>Calculus BC 5</code>, <code>Mathematics 95</code></li>
            <li>Optional columns: <code>core</code> (IB, 0 to 3) and any overall result by its id, such as <code>gpa</code>, <code>sat</code>, <code>average</code>, <code>percent</code> or <code>utme</code>. The Data page lists them for each qualification.</li>
          </ul>
          {run && run.problems.length > 0 && (
            <div className="mt-3 rounded-lg tint-near p-3" role="status">
              <p className="font-semibold">{t.cohort.problems}</p>
              {run.problems.slice(0, 10).map((p) => <p key={p}>{p === 'empty' ? t.cohort.empty : p === 'columns' ? t.cohort.columns : p}</p>)}
              {run.problems.length > 10 && <p>+{run.problems.length - 10}</p>}
            </div>
          )}
        </div>
      </div>
      {!data && <Skeleton className="mt-6 h-64" />}
      {data && run && run.students.length > 0 && (
        <>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <p className="font-semibold">{t.cohort.students(run.students.length)}</p>
            <input type="search" className={`${input} h-10 min-w-0 flex-1 sm:max-w-sm`} placeholder={t.check.search} aria-label={t.cohort.filter} value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="w-full text-sm">
              <thead className="bg-sunk text-left text-xs text-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">{t.cohort.student}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.cohort.meets}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.cohort.check}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.cohort.oneGap}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.cohort.best}</th>
                </tr>
              </thead>
              <tbody>
                {run.students.map((s, i) => {
                  const rs = pick(s.results).sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.gaps.length - b.gaps.length);
                  const best = rs.filter((e) => e.status !== 'no').slice(0, 4);
                  return (
                    <tr key={i} className="border-t border-line align-top">
                      <th scope="row" className="px-4 py-3 text-left font-medium">{s.name} <span className="block text-xs font-normal text-muted">{s.def?.short ?? '?'}</span></th>
                      <td className="num px-3 py-3">{tally(rs, 'eligible')}</td>
                      <td className="num px-3 py-3">{tally(rs, 'check')}</td>
                      <td className="num px-3 py-3">{tally(rs, 'near')}</td>
                      <td className="px-3 py-3">
                        {best.length === 0 && <span className="text-muted">{t.cohort.none}</span>}
                        <ul className="space-y-1">
                          {best.map((e) => (
                            <li key={e.program.id} className="flex flex-wrap items-center gap-2">
                              <Chip tone={TONE[e.status]}>{t.statusShort[e.status]}</Chip>
                              <a className="hover:underline" href={href('program', e.program.id)}>{e.program.university}, {e.program.program}</a>
                              {e.status === 'near' && <span className="text-xs text-muted">{e.gaps[0].rule}</span>}
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Shell>
  );
}

/* ---------- Data: coverage, systems, browse and download ---------- */

type Ranking = { rank: number; country: string; name: string; students: number; year: number };

function useCoverage() {
  const [c, setC] = useState<{ source: string; ranking: Ranking[]; notYet?: Record<string, { checked: string; en: string; es: string }> } | null>(null);
  useEffect(() => {
    fetch('./data/coverage.json').then((r) => (r.ok ? r.json() : null)).then(setC, () => setC(null));
  }, []);
  return c;
}

function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-surface" data-lenis-prevent>
      <table className="w-full text-sm">
        <thead className="bg-sunk text-left text-xs text-muted"><tr>{head.map((h, i) => <th scope="col" key={i} className="px-4 py-2 font-medium">{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Browse({ focus }: { focus?: string }) {
  const t = useT();
  const lang = useLang();
  const country = useCountry();
  const { data } = useDataset();
  const cov = useCoverage();
  const [q, setQ] = useState('');
  const [n, setN] = useState(50);
  const [allCountries, setAllCountries] = useState(false);
  useEffect(() => {
    if (focus && data) document.getElementById(focus)?.scrollIntoView({ block: 'start' });
  }, [focus, data, cov]);
  const words = useMemo(() => searchWords(q), [q]);
  const list = useMemo(() => (data ? data.programs.filter((p) => matches(p, words)) : []), [data, words]);
  const byCountry = useMemo(() => {
    const m = new Map<string, { unis: Set<string>; programs: number; quals: Set<string> }>();
    for (const p of data?.programs ?? []) {
      const e = m.get(p.country) ?? { unis: new Set(), programs: 0, quals: new Set() };
      e.unis.add(p.university);
      e.programs++;
      Object.keys({ ...p.requirements, ...(p.minimums ?? {}) }).forEach((x) => e.quals.add(x));
      m.set(p.country, e);
    }
    return m;
  }, [data]);
  const ranking = cov?.ranking ?? [];
  const covered = ranking.filter((r) => byCountry.has(r.country));
  const rows = allCountries ? ranking : ranking.slice(0, 30);
  const files = ['programs.csv', 'programs.json', 'qualifications.json', 'subjects.json'];
  return (
    <Shell>
      <h1 className="font-display text-4xl font-bold tracking-tight">{t.data.title}</h1>
      <p className="mt-2 text-muted">{t.data.lead}</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {files.map((f) => (
          <a key={f} href={`./data/${f}`} download className="rounded-2xl border border-line bg-surface p-5 hover:bg-sunk">
            <p className="font-mono text-sm font-semibold">{f}</p>
            <p className="mt-1 text-sm text-muted">{t.data.files[f]}</p>
          </a>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">{t.data.licence} {data && t.data.built(fmtDate(data.generatedAt.slice(0, 10), lang))}</p>

      <h2 id="coverage" className="mt-12 scroll-mt-20 font-display text-2xl font-bold">{t.data.coverage}</h2>
      <p className="mt-1 text-sm text-muted">{t.data.coverageLead}</p>
      {data && cov && (
        <p className="mt-2 text-sm">
          {lang === 'es' ? 'Con registros: ' : 'With records: '}<span className="num font-semibold">{covered.filter((r) => r.rank <= 30).length}</span> {lang === 'es' ? 'de los primeros 30' : 'of the top 30'} · <span className="num font-semibold">{covered.filter((r) => r.rank <= 50).length}</span> {lang === 'es' ? 'de 50' : 'of 50'} · <span className="num font-semibold">{covered.length}</span> {lang === 'es' ? 'de 100' : 'of 100'}
        </p>
      )}
      {!cov && <Skeleton className="mt-4 h-64" />}
      {cov && (
        <>
          <Table head={['#', t.data.country, lang === 'es' ? 'Estudiantes' : 'Students', t.data.universities, t.data.programs, t.data.quals]}>
            {rows.map((r) => {
              const c = byCountry.get(r.country);
              return (
                <tr key={r.country} className="border-t border-line">
                  <td className="num px-4 py-2 text-muted">{r.rank}</td>
                  <td className="px-4 py-2">{country(r.country)}</td>
                  <td className="num px-4 py-2 text-muted">{(r.students / 1e6).toFixed(1)}M <span className="text-xs">({r.year})</span></td>
                  <td className="num px-4 py-2">{c ? c.unis.size : <span className="text-muted">0</span>}</td>
                  <td className="num px-4 py-2">{c ? c.programs : <span className="text-muted">0</span>}</td>
                  <td className="px-4 py-2">{c ? [...c.quals].map((x) => <Chip key={x} className="mb-1 mr-1">{data?.quals[x]?.short ?? x}</Chip>) : cov.notYet?.[r.country] ? <span className="block max-w-prose text-xs text-muted">{cov.notYet[r.country][lang]} <span className="whitespace-nowrap">({lang === 'es' ? 'revisado el' : 'checked'} {fmtDate(cov.notYet[r.country].checked, lang)})</span></span> : ''}</td>
                </tr>
              );
            })}
          </Table>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
            <Button size="sm" onClick={() => setAllCountries(!allCountries)}>{allCountries ? (lang === 'es' ? 'Ver los primeros 30' : 'Show the top 30') : lang === 'es' ? 'Ver los 100' : 'Show all 100'}</Button>
            <span>{cov.source}</span>
          </div>
        </>
      )}

      <h2 id="systems" className="mt-12 scroll-mt-20 font-display text-2xl font-bold">{t.data.systems}</h2>
      <p className="mt-1 text-sm text-muted">{t.data.systemsLead}</p>
      {data && (
        <Table head={[lang === 'es' ? 'Sistema' : 'System', lang === 'es' ? 'Notas' : 'Grades', lang === 'es' ? 'Resultados globales (id para el CSV)' : 'Overall results (CSV id)', t.data.programs]}>
          {Object.values(data.quals).sort((a, b) => a.name.localeCompare(b.name)).map((q) => (
            <tr key={q.id} className="border-t border-line align-top">
              <td className="px-4 py-2"><span className="font-medium">{q.name}</span> <code className="text-xs text-muted">{q.id}</code>{q.source && <a className="flex min-h-11 w-fit items-center break-all text-xs text-accent hover:underline" href={q.source} target="_blank" rel="noopener noreferrer">{new URL(q.source).hostname} ↗</a>}</td>
              <td className="num px-4 py-2">{q.grade.type === 'ordinal' ? `${q.grade.values[0]}–${q.grade.values.at(-1)}` : `${q.grade.min}–${q.grade.max}${q.grade.unit ?? ''}`}</td>
              <td className="px-4 py-2">{(q.measures ?? []).map((m) => <span key={m.id} className="block">{lang === 'es' && m.name_es ? m.name_es : m.name} <code className="text-xs text-muted">{m.id}</code></span>)}</td>
              <td className="num px-4 py-2">{data.programs.filter((p) => p.requirements[q.id] || p.minimums?.[q.id]).length}</td>
            </tr>
          ))}
        </Table>
      )}

      <h2 className="mt-12 font-display text-2xl font-bold">{t.data.all}</h2>
      <input type="search" className={`${input} mt-3 w-full sm:max-w-md`} placeholder={t.check.search} aria-label={t.check.search} value={q} onChange={(e) => { setQ(e.target.value); setN(50); }} />
      {!data && <Skeleton className="mt-4 h-64" />}
      {data && (
        <>
          <Table head={[t.data.programs, t.data.country, t.data.quals, lang === 'es' ? 'Ingreso' : 'Entry', t.card.verified]}>
            {list.slice(0, n).map((p) => (
              <tr key={p.id} className="border-t border-line">
                <td className="px-4 py-2"><a className="font-medium hover:underline" href={href('program', p.id)}>{p.program}</a><span className="block text-xs text-muted">{p.university}</span></td>
                <td className="px-4 py-2">{country(p.country)}</td>
                <td className="px-4 py-2">{Object.keys(p.requirements).map((x) => <Chip key={x} className="mb-1 mr-1">{data.quals[x]?.short ?? x}</Chip>)}</td>
                <td className="num px-4 py-2">{p.entry}</td>
                <td className={`px-4 py-2 ${daysSince(p.last_verified) > 365 ? 'text-near' : ''}`}>{fmtDate(p.last_verified, lang)}</td>
              </tr>
            ))}
          </Table>
          <p className="mt-2 text-sm text-muted">{t.check.matches(list.length)}{list.length > n && <> · <button type="button" className="-my-3 py-3 font-medium text-accent underline underline-offset-2" onClick={() => setN(n + 100)}>{t.check.showMore(Math.min(100, list.length - n))}</button></>}</p>
        </>
      )}

      <div className="mt-12 grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-6">
          <h2 className="font-display text-xl font-bold">{t.data.add}</h2>
          <p className="mt-2 text-sm text-muted">{t.data.addText}</p>
          <A to={`${REPO}/blob/main/CONTRIBUTING.md`} className="mt-4" external>{t.data.howTo} ↗</A>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-6">
          <h2 className="font-display text-xl font-bold">{t.data.unis}</h2>
          <p className="mt-2 text-sm text-muted">{t.data.unisText}</p>
        </div>
      </div>
    </Shell>
  );
}

/* ---------- Legal pages ---------- */

const legal = 'mt-6 space-y-4 text-[15px] leading-relaxed [&_h2]:mt-8 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-bold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5';

export function Privacy() {
  const es = useLang() === 'es';
  return (
    <Shell wide={false}>
      <p className="text-sm text-muted">{es ? 'Borrador para revisión legal · 26 de diciembre de 2026' : 'Draft for legal review · 26 December 2026'}</p>
      <h1 className="mt-1 font-display text-4xl font-bold tracking-tight">{es ? 'Privacidad' : 'Privacy'}</h1>
      {es ? (
        <div className={legal}>
          <p>Este sitio no tiene cuentas, ni almacenamiento en un servidor, ni analítica.</p>
          <h2>Lo que queda en tu dispositivo</h2>
          <ul>
            <li>Tus asignaturas, niveles y notas, y el idioma elegido, se guardan en el almacenamiento local de tu navegador para que no tengas que cargarlos de nuevo. Borra los datos del sitio en tu navegador para eliminarlos.</li>
            <li>Los CSV de grupos se leen y se comprueban dentro de tu navegador. Nunca se suben.</li>
          </ul>
          <h2>Lo que sale de tu dispositivo</h2>
          <ul>
            <li>La página y los datos se descargan del servidor del sitio (GitHub Pages para la copia pública), que ve solicitudes normales.</li>
            <li>Los enlaces a universidades y a GitHub (para correcciones) te llevan a esos sitios, con sus propias políticas. Una corrección solo se envía si tú la publicas en GitHub.</li>
          </ul>
          <h2>Lo que no hacemos</h2>
          <ul><li>Sin cookies, rastreo, publicidad ni perfiles. No queda registro de quién comprobó qué.</li></ul>
        </div>
      ) : (
        <div className={legal}>
          <p>This site has no accounts, no server-side storage and no analytics.</p>
          <h2>What stays on your device</h2>
          <ul>
            <li>Your subjects, levels and grades, and your language choice, are saved in your browser's local storage so you don't have to enter them again. Clear your browser's site data to remove them.</li>
            <li>Cohort CSVs are read and checked inside your browser. They are never uploaded.</li>
          </ul>
          <h2>What leaves your device</h2>
          <ul>
            <li>The page and the dataset are downloaded from the site's host (GitHub Pages for the public copy), which sees ordinary requests.</li>
            <li>Links to universities and to GitHub (for corrections) take you to those sites, under their own policies. A correction is only sent if you post it on GitHub yourself.</li>
          </ul>
          <h2>What we don't do</h2>
          <ul><li>No cookies, tracking, advertising or profiling. No record of who checked what.</li></ul>
        </div>
      )}
    </Shell>
  );
}

export function Terms() {
  const es = useLang() === 'es';
  return (
    <Shell wide={false}>
      <p className="text-sm text-muted">{es ? 'Borrador para revisión legal · 26 de diciembre de 2026' : 'Draft for legal review · 26 December 2026'}</p>
      <h1 className="mt-1 font-display text-4xl font-bold tracking-tight">{es ? 'Términos' : 'Terms'}</h1>
      {es ? (
        <div className={legal}>
          <h2>No es oficial ni una predicción</h2>
          <p>Los registros resumen requisitos publicados por las universidades, revisados en la fecha que figura. Pueden estar incompletos o desactualizados. Las universidades fijan y cambian sus propios requisitos; sus páginas son la autoridad. Cumplir un mínimo no predice una admisión.</p>
          <h2>Los datos</h2>
          <p>Los datos tienen licencia CC BY 4.0: puedes reutilizarlos citando la fuente. El software tiene licencia MIT. La tabla de países usa datos del Instituto de Estadística de la UNESCO y se distribuye bajo CC BY-SA 4.0. Las citas breves de cada registro son palabras de la universidad, con enlace a su página; no las licenciamos nosotros.</p>
          <h2>Sin garantía</h2>
          <p>Se ofrece tal cual, sin garantía. No tomes una decisión de postulación sin confirmarla en el sitio de la universidad.</p>
        </div>
      ) : (
        <div className={legal}>
          <h2>Not official, not a prediction</h2>
          <p>Records summarise requirements published by universities, checked on the date shown. They can be incomplete or out of date. Universities set and change their own requirements; their pages are the authority. Meeting a minimum is not a prediction of an offer.</p>
          <h2>The data</h2>
          <p>The dataset is licensed CC BY 4.0: reuse it with credit. The software is MIT licensed. The country table is adapted from UNESCO Institute for Statistics data and is shared under CC BY-SA 4.0. The short quotations in each record are the university's own words, linked to their page; they are not ours to license.</p>
          <h2>No warranty</h2>
          <p>Provided as is, without warranty. Do not make an application decision without confirming on the university's own website.</p>
        </div>
      )}
    </Shell>
  );
}

