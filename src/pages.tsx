import { useMemo, useRef, useState } from 'react';
import { evaluate, parseSubjects, QUALIFICATION_NAMES } from './engine/evaluate';
import type { Evaluation, Profile, Qualification, RuleSet, Status } from './engine/types';
import { ResultCard, useProfiles } from './App';
import { A, Button, Chip, COUNTRY, correctionUrl, daysSince, fmtDate, href, input, REPO, Shell, Skeleton, useDataset, type Dataset } from './kit';

function RuleList({ rules, data, q }: { rules: RuleSet; data: Dataset; q: Qualification }) {
  const items: string[] = [];
  if (rules.total) items.push(`At least ${rules.total} points in total`);
  if (rules.hl_grades) items.push(`${rules.hl_grades.join('')} at Higher Level`);
  if (rules.hl_sum) items.push(`${rules.hl_sum.min} points across your best ${rules.hl_sum.count} HL subjects`);
  if (rules.hl_floor) items.push(`No HL subject below ${rules.hl_floor}`);
  if (rules.grades) items.push(`Grades of ${q === 'a-level' ? rules.grades.join('') : rules.grades.join(', ')} or better`);
  if (rules.count) items.push(`${rules.count.n} subjects at ${rules.count.min} or better`);
  for (const s of rules.subjects ?? []) {
    const n = s.subject.map(data.name).join(' or ');
    items.push(`${s.advisory ? 'If possible: ' : ''}${n}${s.level ? ` at ${s.level}` : ''}${s.min ? `, grade ${s.min}+` : ''}${s.note ? ` (${s.note})` : ''}`);
  }
  return (
    <ul className="space-y-1.5 text-sm">
      {items.map((t) => (
        <li key={t} className="flex gap-2"><span className="text-accent" aria-hidden="true">✓</span>{t}</li>
      ))}
    </ul>
  );
}

/** A CSV cell a spreadsheet won't run: text starting with = + - @ is prefixed with a quote. */
export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function ProgramPage({ id }: { id: string }) {
  const { data } = useDataset();
  const [profiles] = useProfiles();
  const p = data?.programs.find((x) => x.id === id);
  if (!data) return <Shell wide={false}><Skeleton className="h-96" /></Shell>;
  if (!p) return <Shell wide={false}><p>No program with id “{id}”. <a className="underline" href={href('data')}>Browse all</a></p></Shell>;
  const mine = profiles.byQ[profiles.active];
  const e = mine.subjects.length ? evaluate(mine, p, data.name) : null;
  const stale = daysSince(p.last_verified) > 365;
  return (
    <Shell wide={false}>
      <a href={href()} className="text-sm text-muted hover:text-ink">← Back to my results</a>
      <h1 className="mt-3 font-display text-4xl font-bold tracking-tight">{p.program}</h1>
      <p className="mt-1 text-lg text-muted">{p.university}{p.award ? ` · ${p.award}` : ''}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Chip>{COUNTRY[p.country] ?? p.country}{p.city ? `, ${p.city}` : ''}</Chip>
        <Chip>{p.entry} entry</Chip>
        <Chip tone={stale ? 'near' : 'good'}>Verified {fmtDate(p.last_verified)}</Chip>
        {(p.tests ?? []).map((t) => <Chip key={t} tone="accent">{t}</Chip>)}
      </div>
      {e && <div className="mt-8"><p className="mb-2 text-sm font-semibold">Your {QUALIFICATION_NAMES[mine.qualification]} profile</p><ResultCard e={e} compact /></div>}
      {Object.entries(p.requirements).map(([q, r]) => (
        <section key={q} className="mt-8 rounded-2xl border border-line bg-surface p-6">
          <h2 className="font-display text-xl font-bold">{QUALIFICATION_NAMES[q as Qualification]}</h2>
          <blockquote className="mt-3 border-l-2 border-accent pl-3 text-[15px]">“{r!.summary}”</blockquote>
          <div className="mt-4"><RuleList rules={r!.rules} data={data} q={q as Qualification} /></div>
          {r!.alternatives?.map((alt) => (
            <div key={alt.label} className="mt-4 rounded-xl bg-sunk p-4">
              <p className="mb-2 text-sm font-semibold">Alternative: {alt.label}</p>
              <RuleList rules={alt.rules} data={data} q={q as Qualification} />
            </div>
          ))}
          {r!.notes?.map((n) => <p key={n} className="mt-3 text-sm text-muted">{n}</p>)}
          <a href={r!.source} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm font-medium text-accent underline-offset-2 hover:underline">Source: {new URL(r!.source).hostname} ↗</a>
        </section>
      ))}
      {(p.notes?.length ?? 0) > 0 && (
        <section className="mt-8">
          <h2 className="font-display text-xl font-bold">Also worth knowing</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{p.notes!.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      )}
      <div className="mt-10 flex flex-wrap gap-2">
        <A to={p.url} variant="primary" external>Open the university's page ↗</A>
        <A to={correctionUrl(p)} external>Report a correction</A>
        <A to={`${REPO}/tree/main/data/programs/${p.country.toLowerCase()}`} external>See the record</A>
      </div>
    </Shell>
  );
}

/* ---------- Cohorts: counselors run a whole class at once ---------- */

const TEMPLATE = `student,qualification,core,subjects
Student 01,ib,2,"Maths AA HL 7; Physics HL 6; Economics HL 6; English A: Literature SL 6; Spanish B SL 7; Chemistry SL 5"
Student 02,a-level,,"Mathematics A*; Further Mathematics A; Physics A"
Student 03,ap,,"Calculus BC 5; Physics C: Mechanics 5; Chemistry 4"
`;

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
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

const ICON: Record<Status, string> = { eligible: '✓', near: '½', no: '·', unknown: '?' };

export function Cohort() {
  const { data } = useDataset();
  const [text, setText] = useState(TEMPLATE);
  const file = useRef<HTMLInputElement>(null);
  const run = useMemo(() => {
    if (!data) return null;
    const rows = parseCsv(text);
    const [head, ...body] = rows;
    if (!head) return { students: [], problems: ['The CSV is empty.'] };
    const col = (n: string) => head.findIndex((h) => h.trim().toLowerCase() === n);
    const [ci, qi, ki, si] = [col('student'), col('qualification'), col('core'), col('subjects')];
    if (ci < 0 || qi < 0 || si < 0) return { students: [], problems: ['The first row needs the columns student, qualification and subjects (and core for IB).'] };
    const problems: string[] = [];
    const students = body.map((r, i) => {
      const qRaw = (r[qi] ?? '').trim().toLowerCase().replace('alevel', 'a-level').replace('a level', 'a-level');
      const q = (['ib', 'a-level', 'ap'].includes(qRaw) ? qRaw : 'ib') as Qualification;
      if (!['ib', 'a-level', 'ap'].includes(qRaw)) problems.push(`Row ${i + 2}: qualification "${r[qi]}" isn't ib, a-level or ap; read as ib.`);
      const parsed = parseSubjects(data.subjects, q, r[si] ?? '');
      parsed.unknown.forEach((u) => problems.push(`Row ${i + 2} (${r[ci]}): couldn't read "${u}".`));
      const profile: Profile = { qualification: q, subjects: parsed.subjects, core: ki >= 0 ? Number(r[ki]) || 0 : 0 };
      const results = data.programs.map((p) => evaluate(profile, p, data.name));
      return { name: r[ci] || `Row ${i + 2}`, profile, results };
    });
    return { students, problems };
  }, [text, data]);

  const download = () => {
    if (!run || !data) return;
    const head = ['student', 'qualification', 'eligible', 'one_gap', ...data.programs.map((p) => p.id)];
    const lines = [head.join(',')];
    for (const s of run.students) {
      const cell = (e: Evaluation) => (e.status === 'near' ? `near: ${e.gaps[0].rule}` : e.status);
      lines.push([s.name, s.profile.qualification, s.results.filter((e) => e.status === 'eligible').length, s.results.filter((e) => e.status === 'near').length, ...s.results.map(cell)].map(csvCell).join(','));
    }
    const a = document.createElement('a');
    // BOM so Excel reads accents; CRLF line ends per RFC 4180.
    a.href = URL.createObjectURL(new Blob([`\uFEFF${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }));
    a.download = 'cohort-results.csv';
    a.click();
  };

  return (
    <Shell>
      <h1 className="font-display text-4xl font-bold tracking-tight">Run a whole cohort</h1>
      <p className="mt-2 max-w-2xl text-muted">For counselors: paste or upload a CSV with one student per row and see every student against every program. It runs in your browser; nothing is uploaded.</p>
      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_1fr]">
        <div>
          <textarea className={`${input} h-56 w-full py-2 font-mono text-[12.5px]`} value={text} onChange={(e) => setText(e.target.value)} aria-label="Cohort CSV" spellCheck={false} />
          <div className="mt-2 flex flex-wrap gap-2">
            <input ref={file} type="file" accept=".csv,text/csv" hidden onChange={async (e) => e.target.files?.[0] && setText(await e.target.files[0].text())} />
            <Button onClick={() => file.current?.click()}>Upload CSV</Button>
            <Button onClick={() => setText(TEMPLATE)}>Reset to the template</Button>
            <Button variant="primary" onClick={download} disabled={!run?.students.length}>Download results (CSV)</Button>
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-5 text-sm">
          <p className="font-semibold">Format</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
            <li><code>qualification</code>: <code>ib</code>, <code>a-level</code> or <code>ap</code></li>
            <li><code>subjects</code>: separated by <code>;</code>, each as name, level (IB only) and grade: <code>Physics HL 6</code>, <code>Mathematics A*</code>, <code>Calculus BC 5</code></li>
            <li>Subject names match the dataset's list, including short forms such as Maths AA or Calc BC.</li>
            <li><code>core</code>: IB TOK and EE points, 0 to 3</li>
          </ul>
          {run && run.problems.length > 0 && (
            <div className="mt-3 rounded-lg tint-near p-3">
              {run.problems.slice(0, 8).map((p) => <p key={p}>{p}</p>)}
            </div>
          )}
        </div>
      </div>
      {!data && <Skeleton className="mt-6 h-64" />}
      {data && run && run.students.length > 0 && (
        <div className="mt-8 overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-sunk text-left text-xs text-muted">
              <tr>
                <th className="sticky left-0 bg-sunk px-4 py-2 font-medium">Student</th>
                <th className="px-3 py-2 font-medium">Meets</th>
                <th className="px-3 py-2 font-medium">One gap</th>
                {data.programs.map((p) => (
                  <th key={p.id} className="min-w-28 px-3 py-2 font-medium" title={`${p.university}, ${p.program}`}>
                    <a className="hover:underline" href={href('program', p.id)}>{p.university.replace(/^University of /, '').replace(/ \(.*\)$/, '')}<br />{p.program}</a>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {run.students.map((s) => (
                <tr key={s.name} className="border-t border-line">
                  <td className="sticky left-0 bg-surface px-4 py-2 font-medium">{s.name} <span className="text-xs text-muted">{s.profile.qualification}</span></td>
                  <td className="num px-3 py-2">{s.results.filter((e) => e.status === 'eligible').length}</td>
                  <td className="num px-3 py-2">{s.results.filter((e) => e.status === 'near').length}</td>
                  {s.results.map((e) => (
                    <td key={e.program.id} className="px-3 py-2" title={e.gaps.map((g) => `Needs ${g.rule}. ${g.why}`).join('\n') || (e.status === 'eligible' ? 'Meets the requirements' : 'No data')}>
                      <span className={`num inline-flex h-6 min-w-6 items-center justify-center rounded px-1 text-xs font-semibold tint-${e.status === 'eligible' ? 'good' : e.status === 'near' ? 'near' : 'no'}`}>{ICON[e.status]}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-4 py-2 text-xs text-muted">✓ meets the requirements · ½ one gap away · · not yet · ? no data for that qualification. Hover a cell for the reason.</p>
        </div>
      )}
    </Shell>
  );
}

/* ---------- Data: browse and download ---------- */

export function Browse() {
  const { data } = useDataset();
  return (
    <Shell>
      <h1 className="font-display text-4xl font-bold tracking-tight">The data</h1>
      <p className="mt-2 max-w-2xl text-muted">
        Every record is a small YAML file on GitHub with a source link and the date someone last checked it. Download it all, use it in your own tools, or help keep it current.
      </p>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {[
          ['programs.csv', 'One row per program and qualification. Opens in any spreadsheet.'],
          ['programs.json', 'Every record with its full rules, for developers.'],
          ['subjects.json', 'The subject lists for IB, A-levels and AP.'],
        ].map(([f, d]) => (
          <a key={f} href={`./data/${f}`} download className="rounded-2xl border border-line bg-surface p-5 hover:bg-sunk">
            <p className="font-mono text-sm font-semibold">{f}</p>
            <p className="mt-1 text-sm text-muted">{d}</p>
          </a>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">Data licence: CC BY 4.0. {data && `Built ${fmtDate(data.generatedAt.slice(0, 10))}.`}</p>

      <h2 className="mt-12 font-display text-2xl font-bold">All programs</h2>
      {!data && <Skeleton className="mt-4 h-64" />}
      {data && (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-sunk text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Program</th>
                <th className="px-4 py-2 font-medium">Country</th>
                <th className="px-4 py-2 font-medium">Qualifications</th>
                <th className="px-4 py-2 font-medium">Entry</th>
                <th className="px-4 py-2 font-medium">Verified</th>
              </tr>
            </thead>
            <tbody>
              {data.programs.map((p) => (
                <tr key={p.id} className="border-t border-line">
                  <td className="px-4 py-2"><a className="font-medium hover:underline" href={href('program', p.id)}>{p.program}</a><span className="block text-xs text-muted">{p.university}</span></td>
                  <td className="px-4 py-2">{COUNTRY[p.country] ?? p.country}</td>
                  <td className="px-4 py-2">{Object.keys(p.requirements).map((q) => <Chip key={q} className="mr-1">{q === 'ib' ? 'IB' : q === 'a-level' ? 'A-level' : 'AP'}</Chip>)}</td>
                  <td className="num px-4 py-2">{p.entry}</td>
                  <td className={`px-4 py-2 ${daysSince(p.last_verified) > 365 ? 'text-near' : ''}`}>{fmtDate(p.last_verified)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-12 grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-6">
          <h2 className="font-display text-xl font-bold">Add a program</h2>
          <p className="mt-2 text-sm text-muted">Copy a record, change it to match the university's page word for word, and open a pull request. A check validates subjects and grades automatically. Every record needs a source link that states the requirement.</p>
          <A to={`${REPO}/blob/main/CONTRIBUTING.md`} className="mt-4" external>How to contribute ↗</A>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-6">
          <h2 className="font-display text-xl font-bold">Universities: correct a record</h2>
          <p className="mt-2 text-sm text-muted">If a record about your institution is wrong or out of date, open a correction from its program page. Corrections are reviewed against your published page and merged quickly.</p>
          <A to={`${REPO}/issues/new?labels=correction&title=Correction`} className="mt-4" external>Open a correction ↗</A>
        </div>
      </div>
    </Shell>
  );
}

const legal = 'mt-6 space-y-4 text-[15px] leading-relaxed [&_h2]:mt-8 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-bold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5';

export function Privacy() {
  return (
    <Shell wide={false}>
      <p className="text-sm text-muted">Draft for legal review · 28 November 2026</p>
      <h1 className="mt-1 font-display text-4xl font-bold tracking-tight">Privacy</h1>
      <div className={legal}>
        <p>This site has no accounts, no server-side storage and no analytics.</p>
        <h2>What stays on your device</h2>
        <ul>
          <li>Your subjects, levels and grades are saved in your browser's local storage so you don't have to enter them again. Clear your browser's site data to remove them.</li>
          <li>Cohort CSVs are read and checked inside your browser. They are never uploaded.</li>
        </ul>
        <h2>What leaves your device</h2>
        <ul>
          <li>The page and the dataset are downloaded from the site's host (GitHub Pages for the public copy), which sees ordinary requests.</li>
          <li>Links to universities and to GitHub (for corrections) take you to those sites, under their own policies.</li>
        </ul>
        <h2>What we don't do</h2>
        <ul>
          <li>No cookies, tracking, advertising or profiling. No record of who checked what.</li>
        </ul>
      </div>
    </Shell>
  );
}

export function Terms() {
  return (
    <Shell wide={false}>
      <p className="text-sm text-muted">Draft for legal review · 28 November 2026</p>
      <h1 className="mt-1 font-display text-4xl font-bold tracking-tight">Terms</h1>
      <div className={legal}>
        <h2>Not official, not a prediction</h2>
        <p>Records summarise requirements published by universities, checked by volunteers on the date shown. They can be incomplete or out of date. Universities set and change their own requirements; their pages are the authority. Meeting a minimum is not a prediction of an offer.</p>
        <h2>The data</h2>
        <p>The dataset is licensed CC BY 4.0: reuse it with credit. The software is MIT licensed.</p>
        <h2>No warranty</h2>
        <p>Provided as is, without warranty. Do not make an application decision without confirming on the university's own website.</p>
      </div>
    </Shell>
  );
}
