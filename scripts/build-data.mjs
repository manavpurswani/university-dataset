#!/usr/bin/env node
// Validates every record in data/ and compiles the downloadable dataset into public/data/.
//   node scripts/build-data.mjs           validate + write the JSON and CSV downloads
//   node scripts/build-data.mjs --check   validate only (CI); exits 1 on any problem
//
// data/qualifications/<id>.yaml        a qualification system: grade scale, overall results, subjects
// data/universities/<cc>/<slug>.yaml   an institution: official domains, optional university-wide minimums
// data/programs/<cc>/<slug>/<x>.yaml   a program; its folder names its institution
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { allowedDomains, validateInstitution, validateProgram, validateQualification } from '../src/engine/validate.js';
import { translatableStrings } from '../src/engine/translate.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const missingOut = process.argv.find((a) => a.startsWith('--missing-es='))?.split('=')[1];
const walk = (dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .sort()
        .flatMap((n) => {
          const p = join(dir, n);
          return statSync(p).isDirectory() ? walk(p) : /\.ya?ml$/.test(n) ? [p] : [];
        })
    : [];
// The core schema keeps dates as strings.
const load = (file) => parse(readFileSync(file, 'utf8'), { schema: 'core' });

let failed = 0;
const fail = (rel, problems) => {
  failed++;
  console.error(`✗ ${rel}`);
  problems.forEach((p) => console.error(`    ${p}`));
};
const tryLoad = (file) => {
  try {
    return load(file);
  } catch (e) {
    fail(relative(root, file), [`not valid YAML (${e.message})`]);
    return null;
  }
};

/* Qualifications */
const quals = {};
const subjects = [];
for (const file of walk(join(root, 'data', 'qualifications'))) {
  const q = tryLoad(file);
  if (!q) continue;
  const problems = validateQualification(q);
  if (q.id && quals[q.id]) problems.push(`id "${q.id}" is used twice`);
  if (problems.length) {
    fail(relative(root, file), problems);
    continue;
  }
  quals[q.id] = q;
  for (const s of q.subjects) subjects.push({ ...s, qualification: q.id });
}
const subjectIds = new Set(subjects.map((s) => s.id));

/* Institutions */
const institutions = {};
for (const file of walk(join(root, 'data', 'universities'))) {
  const rel = relative(root, file);
  const key = rel.split(sep).slice(2).join('/').replace(/\.ya?ml$/, '');
  const u = tryLoad(file);
  if (!u) continue;
  const problems = validateInstitution(u, { quals, subjectIds });
  if (u.country && !key.startsWith(String(u.country).toLowerCase() + '/')) problems.push(`country ${u.country} doesn't match the folder ${key.split('/')[0]}`);
  if (problems.length) {
    fail(rel, problems);
    continue;
  }
  institutions[key] = { key, ...u };
}

/* Programs */
const programs = [];
const seen = new Map();
for (const file of walk(join(root, 'data', 'programs'))) {
  const rel = relative(root, file);
  const rec = tryLoad(file);
  if (!rec) continue;
  const key = rel.split(sep).slice(2, 4).join('/');
  const inst = institutions[key];
  const problems = [];
  if (!inst) problems.push(`no institution file data/universities/${key}.yaml (it lists the university's official domains)`);
  problems.push(...validateProgram(rec, { quals, subjectIds, domains: inst ? allowedDomains(inst) : null }));
  if (inst && rec.university !== inst.name) problems.push(`university "${rec.university}" should match the institution file's name "${inst.name}"`);
  if (inst && rec.country !== inst.country) problems.push(`country ${rec.country} doesn't match the institution (${inst.country})`);
  if (rec?.id && seen.has(rec.id)) problems.push(`id "${rec.id}" is also used by ${seen.get(rec.id)}`);
  if (problems.length) {
    fail(rel, problems);
    continue;
  }
  seen.set(rec.id, rel);
  // Every quote carries its language, so the page can mark it (lang="…") and say it's the university's original wording.
  const stamp = (reqs, lang) => Object.fromEntries(Object.entries(reqs).map(([q, r]) => [q, { ...r, quote_language: r.quote_language ?? lang }]));
  const { quote_language: progLang = inst.quote_language ?? 'en', ...fields } = rec;
  programs.push({ ...fields, requirements: stamp(rec.requirements, progLang), city: rec.city ?? inst.city, institution: key, ...(inst.minimums ? { minimums: stamp(inst.minimums, inst.quote_language ?? 'en') } : {}), file: rel });
}

if (failed) {
  console.error(`\n${failed} problem file${failed === 1 ? '' : 's'}.`);
  process.exit(1);
}
const countries = new Set(programs.map((p) => p.country));
console.log(`✓ ${programs.length} programs, ${Object.keys(institutions).length} institutions, ${countries.size} countries, ${Object.keys(quals).length} qualification systems, ${subjects.length} subjects`);

/* Spanish translations of our own wording (never of the universities' quotes) */
const esFile = join(root, 'data', 'translations', 'es.yaml');
const es = {};
for (const pair of existsSync(esFile) ? load(esFile) ?? [] : []) {
  if (typeof pair?.en !== 'string' || typeof pair?.es !== 'string' || !pair.es.trim()) {
    fail('data/translations/es.yaml', [`each entry needs an "en" and a non-empty "es" (${JSON.stringify(pair).slice(0, 80)})`]);
    continue;
  }
  es[pair.en] = pair.es;
}
const used = new Set(programs.flatMap((p) => translatableStrings(p)));
const missing = [...used].filter((s) => !es[s]);
const stale = Object.keys(es).filter((s) => !used.has(s));
console.log(`✓ Spanish: ${used.size - missing.length} of ${used.size} texts translated${stale.length ? `, ${stale.length} unused (safe to delete)` : ''}`);
if (missing.length) console.warn(`  ${missing.length} not translated yet; they show in English in the Spanish interface. List them with --missing-es=<file>.`);
if (missingOut) writeFileSync(missingOut, JSON.stringify(missing, null, 1));
if (failed) process.exit(1);
if (check) process.exit(0);

programs.sort((a, b) => a.country.localeCompare(b.country) || a.university.localeCompare(b.university) || a.program.localeCompare(b.program));
const out = join(root, 'public', 'data');
mkdirSync(out, { recursive: true });
const meta = { generatedAt: new Date().toISOString(), license: 'CC-BY-4.0', source: 'https://github.com/manavpurswani/university-dataset' };
writeFileSync(join(out, 'programs.json'), JSON.stringify({ ...meta, programs }));
writeFileSync(join(out, 'institutions.json'), JSON.stringify({ ...meta, institutions: Object.values(institutions) }));
writeFileSync(join(out, 'qualifications.json'), JSON.stringify({ ...meta, qualifications: Object.values(quals).map(({ subjects: _s, ...q }) => q) }));
writeFileSync(join(out, 'subjects.json'), JSON.stringify({ ...meta, subjects }));
writeFileSync(join(out, 'es.json'), JSON.stringify({ ...meta, license: 'CC-BY-4.0', strings: Object.fromEntries([...used].filter((s) => es[s]).map((s) => [s, es[s]])) }));

// Country ranking (UNESCO UIS), for the coverage table.
const rankFile = join(root, 'data', 'coverage', 'uis-tertiary-enrolment.csv');
if (existsSync(rankFile)) {
  const [, ...lines] = readFileSync(rankFile, 'utf8').trim().split('\n');
  const ranking = lines.map((l) => {
    const [rank, iso2, , countryName, students, year] = l.match(/("[^"]*"|[^,]+)/g).map((x) => x.replace(/^"|"$/g, ''));
    return { rank: Number(rank), country: iso2, name: countryName, students: Number(students), year: Number(year) };
  });
  const source = 'Adapted from UNESCO Institute for Statistics (UIS), indicator 25053, https://api.uis.unesco.org, November 2026 release, extracted 2026-12-26. CC BY-SA 4.0.';
  // Why a highly ranked country has no records yet, so a student from there isn't left guessing.
  const notYetFile = join(root, 'data', 'coverage', 'not-yet.yaml');
  const notYet = {};
  if (existsSync(notYetFile)) {
    for (const n of parse(readFileSync(notYetFile, 'utf8')) ?? []) {
      const bad = [];
      if (!/^[A-Z]{2}$/.test(n?.country ?? '')) bad.push('country: a two-letter code');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(n?.checked ?? ''))) bad.push('checked: a date, YYYY-MM-DD');
      if (typeof n?.en !== 'string' || typeof n?.es !== 'string') bad.push('en and es: the reason in both languages');
      if (/\u2014/.test(`${n?.en}${n?.es}`)) bad.push('no em dashes in the reasons');
      if (programs.some((p) => p.country === n?.country)) bad.push(`${n.country} has records now; remove its entry`);
      if (bad.length) fail('data/coverage/not-yet.yaml', bad);
      else notYet[n.country] = { checked: String(n.checked), en: n.en, es: n.es };
    }
    if (failed) process.exit(1);
  }
  writeFileSync(join(out, 'coverage.json'), JSON.stringify({ license: 'CC-BY-SA-4.0', source, ranking, notYet }));
}

// One row per program x qualification, for spreadsheets. University-wide minimums get their own rows.
const name = Object.fromEntries(subjects.map((s) => [s.id, s.name]));
const cell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never a formula in a spreadsheet
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const subj = (r, adv) =>
  (r.rules?.subjects ?? [])
    .filter((s) => !!s.advisory === adv)
    .map((s) => `${s.subject.map((id) => name[id] ?? id).join(' or ')}${s.level ? ` ${s.level}` : ''}${s.min !== undefined ? ` ${s.min}` : ''}`)
    .join('; ');
const head = ['id', 'university', 'country', 'city', 'program', 'area', 'award', 'language', 'entry', 'qualification', 'basis', 'requirement', 'required_subjects', 'recommended_subjects', 'cannot_check', 'tests', 'source', 'program_url', 'last_verified'];
const rows = [head];
for (const p of programs) {
  for (const [q, r] of Object.entries(p.requirements))
    rows.push([p.id, p.university, p.country, p.city, p.program, p.area, p.award, p.language, p.entry, q, r.accepted === false ? 'not accepted' : 'program', r.summary, subj(r, false), subj(r, true), [...(r.rules?.check ?? []), ...(r.rules?.past_cutoffs ?? []).map((c) => `cut-off ${c.year}: ${c.measure} ${c.value} (a guide, not a rule)`)].join('; '), (p.tests ?? []).join('; '), r.source, p.url, p.last_verified]);
}
for (const u of Object.values(institutions)) {
  for (const [q, r] of Object.entries(u.minimums ?? {}))
    rows.push([`${u.key.replace('/', '-')}-minimum`, u.name, u.country, u.city, '(all programs: university-wide minimum)', '', '', '', '', q, r.accepted === false ? 'not accepted (university-wide)' : 'institution', r.summary, subj(r, false), subj(r, true), [...(r.rules?.check ?? []), ...(r.rules?.past_cutoffs ?? []).map((c) => `cut-off ${c.year}: ${c.measure} ${c.value} (a guide, not a rule)`)].join('; '), '', r.source, u.website, u.last_verified]);
}
// BOM so Excel reads accents.
writeFileSync(join(out, 'programs.csv'), '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n');
console.log('Wrote public/data/programs.json, institutions.json, qualifications.json, subjects.json, programs.csv');
