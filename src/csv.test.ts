import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { csvCell, runCohort } from './pages';
import type { Dataset } from './kit';
import type { QualificationDef, Subject } from './engine/types';

describe('cohort CSV cells', () => {
  it('quotes commas and stops formulas from running', () => {
    expect(csvCell('Ana, B')).toBe('"Ana, B"');
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell(3)).toBe('3');
  });
});

const dir = join(__dirname, '../data/qualifications');
const quals: Record<string, QualificationDef> = {};
const subjects: Subject[] = [];
for (const f of readdirSync(dir)) {
  const q = parse(readFileSync(join(dir, f), 'utf8'), { schema: 'core' });
  const subs = q.subjects.map((s: Subject) => ({ ...s, qualification: q.id }));
  subjects.push(...subs);
  quals[q.id] = { ...q, subjects: subs };
}
const data: Dataset = { programs: [], subjects, quals, institutions: [], generatedAt: '', name: (id) => id };
const ctx = { quals, name: (id: string) => id, lang: 'en' as const };

describe('cohort upload', () => {
  it('flags an IB core outside 0 to 3 instead of quietly capping it', () => {
    const csv = 'student,qualification,core,subjects\nExample A,ib,9,"Physics HL 7"\nExample B,ib,2,"Physics HL 7"\n';
    const r = runCohort(csv, data, ctx);
    expect(r.problems.some((p) => /core "9"/.test(p))).toBe(true);
    expect(r.students[0].profile.core).toBe(0);
    expect(r.students[1].profile.core).toBe(2);
  });

  it('does not treat "__proto__" or "constructor" as a qualification', () => {
    const csv = 'student,qualification,subjects\nExample A,__proto__,"Physics HL 7"\nExample B,constructor,"Physics HL 7"\n';
    const r = runCohort(csv, data, ctx);
    expect(r.students.every((s) => s.def === undefined)).toBe(true);
    expect(r.problems.filter((p) => /isn't one this tool knows/.test(p))).toHaveLength(2);
  });
});
