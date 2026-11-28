#!/usr/bin/env node
// Validates every record in data/ and compiles the downloadable dataset into public/data/.
//   node scripts/build-data.mjs           validate + write programs.json, programs.csv, subjects.json
//   node scripts/build-data.mjs --check   validate only (CI); exits 1 on any problem
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { validateProgram } from '../src/engine/validate.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const walk = (dir) =>
  existsSync(dir)
    ? readdirSync(dir).flatMap((n) => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? walk(p) : /\.ya?ml$/.test(n) ? [p] : [];
      })
    : [];

// Dates in YAML become Date objects; keep them as YYYY-MM-DD strings.
const load = (file) => parse(readFileSync(file, 'utf8'), { schema: 'core' });

let failed = 0;
const subjects = [];
for (const file of walk(join(root, 'data', 'subjects'))) {
  const doc = load(file);
  for (const s of doc.subjects ?? []) subjects.push({ ...s, qualification: doc.qualification });
}
const ids = new Set();
for (const s of subjects) {
  if (ids.has(s.id)) {
    console.error(`✗ duplicate subject id ${s.id}`);
    failed++;
  }
  ids.add(s.id);
}

const programs = [];
const seen = new Map();
for (const file of walk(join(root, 'data', 'programs'))) {
  const rel = relative(root, file);
  let rec;
  try {
    rec = load(file);
  } catch (e) {
    console.error(`✗ ${rel}: not valid YAML (${e.message})`);
    failed++;
    continue;
  }
  if (rec && rec.last_verified !== undefined) rec.last_verified = String(rec.last_verified);
  const problems = validateProgram(rec, ids);
  if (rec?.id && seen.has(rec.id)) problems.push(`id: "${rec.id}" is also used by ${seen.get(rec.id)}`);
  if (problems.length) {
    failed++;
    console.error(`✗ ${rel}`);
    problems.forEach((p) => console.error(`    ${p}`));
    continue;
  }
  seen.set(rec.id, rel);
  programs.push({ ...rec, file: rel });
}

if (failed) {
  console.error(`\n${failed} problem file${failed === 1 ? '' : 's'}.`);
  process.exit(1);
}
console.log(`✓ ${programs.length} programs, ${subjects.length} subjects`);
if (check) process.exit(0);

programs.sort((a, b) => a.country.localeCompare(b.country) || a.university.localeCompare(b.university) || a.program.localeCompare(b.program));
const out = join(root, 'public', 'data');
mkdirSync(out, { recursive: true });
const meta = { generatedAt: new Date().toISOString(), license: 'CC-BY-4.0', source: 'https://github.com/manavpurswani/university-dataset' };
writeFileSync(join(out, 'programs.json'), JSON.stringify({ ...meta, programs }, null, 1));
writeFileSync(join(out, 'subjects.json'), JSON.stringify({ ...meta, subjects }, null, 1));

// One row per program x qualification, for spreadsheets.
const name = Object.fromEntries(subjects.map((s) => [s.id, s.name]));
const cell = (v) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const rows = [['id', 'university', 'country', 'program', 'award', 'entry', 'qualification', 'requirement', 'required_subjects', 'recommended_subjects', 'tests', 'source', 'program_url', 'last_verified']];
for (const p of programs) {
  for (const [q, r] of Object.entries(p.requirements)) {
    const subj = (adv) =>
      (r.rules.subjects ?? [])
        .filter((s) => !!s.advisory === adv)
        .map((s) => `${s.subject.map((id) => name[id] ?? id).join(' or ')}${s.level ? ` ${s.level}` : ''}${s.min ? ` ${s.min}` : ''}`)
        .join('; ');
    rows.push([p.id, p.university, p.country, p.program, p.award, p.entry, q, r.summary, subj(false), subj(true), (p.tests ?? []).join('; '), r.source, p.url, p.last_verified]);
  }
}
writeFileSync(join(out, 'programs.csv'), rows.map((r) => r.map(cell).join(',')).join('\n') + '\n');
console.log('Wrote public/data/programs.json, programs.csv, subjects.json');
