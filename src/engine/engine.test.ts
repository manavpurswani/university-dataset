import { describe, expect, it } from 'vitest';
import { evaluate, evaluateAll, gradeValue, ibTotal, parseSubjects, suggestions, whatIf } from './evaluate';
import type { Profile, Program, Subject } from './types';
import { validateProgram } from './validate.js';

// Fictional programs: these test the engine, not any real university.
const engineering: Program = {
  id: 'xx-example-engineering',
  university: 'Example University',
  country: 'XX',
  program: 'Engineering',
  entry: '2027',
  url: 'https://example.org/eng',
  last_verified: '2026-01-01',
  requirements: {
    ib: {
      summary: '40 points, 776 at HL, Maths AA and Physics HL',
      source: 'https://example.org/eng',
      rules: {
        total: 40,
        hl_grades: ['7', '7', '6'],
        subjects: [
          { subject: ['ib.math-aa'], level: 'HL' },
          { subject: ['ib.physics'], level: 'HL' },
          { subject: ['ib.chemistry'], level: 'SL', advisory: true, note: 'recommended' },
        ],
      },
    },
    'a-level': {
      summary: 'A*A*A with Maths and Physics',
      source: 'https://example.org/eng',
      rules: { grades: ['A*', 'A*', 'A'], subjects: [{ subject: ['al.mathematics'], min: 'A*' }, { subject: ['al.physics'] }] },
      alternatives: [{ label: 'Without Further Maths', rules: { grades: ['A*', 'A', 'A'], subjects: [{ subject: ['al.mathematics'], min: 'A*' }, { subject: ['al.physics'] }] } }],
    },
  },
};
const economics: Program = {
  ...engineering,
  id: 'xx-example-economics',
  program: 'Economics',
  requirements: {
    ib: {
      summary: '38 points, 19 across 3 HL incl. 7 in Maths, no HL below 5',
      source: 'https://example.org/econ',
      rules: { total: 38, hl_sum: { count: 3, min: 19 }, hl_floor: '5', subjects: [{ subject: ['ib.math-aa', 'ib.math-ai'], level: 'HL', min: '7' }] },
    },
  },
};

const ib = (subjects: [string, 'HL' | 'SL', string][], core = 2): Profile => ({
  qualification: 'ib',
  core,
  subjects: subjects.map(([subject, level, grade]) => ({ subject, level, grade })),
});

const strong = ib([
  ['ib.math-aa', 'HL', '7'],
  ['ib.physics', 'HL', '7'],
  ['ib.economics', 'HL', '6'],
  ['ib.english-a-lit', 'SL', '6'],
  ['ib.spanish-b', 'SL', '6'],
  ['ib.chemistry', 'SL', '6'],
]);

describe('grades and totals', () => {
  it('orders grades on each scale', () => {
    expect(gradeValue('a-level', 'A*')).toBeGreaterThan(gradeValue('a-level', 'A'));
    expect(gradeValue('a-level', 'a*')).toBe(5);
    expect(gradeValue('ib', '7')).toBe(6);
    expect(gradeValue('ap', '6')).toBe(-1);
  });
  it('adds the best six IB subjects and core, capped at 3', () => {
    expect(ibTotal(strong)).toBe(38 + 2);
    expect(ibTotal({ ...strong, core: 9 })).toBe(41);
  });
});

describe('evaluate', () => {
  it('finds a profile eligible and keeps advisories non-blocking', () => {
    const e = evaluate({ ...strong, subjects: strong.subjects.filter((s) => s.subject !== 'ib.chemistry').concat({ subject: 'ib.biology', level: 'SL', grade: '6' }) }, engineering);
    expect(e.status).toBe('eligible');
    expect(e.advisories[0]).toContain('ib.chemistry');
  });
  it('reports one gap with a concrete fix', () => {
    const noPhysics = ib([
      ['ib.math-aa', 'HL', '7'],
      ['ib.chemistry', 'HL', '7'],
      ['ib.economics', 'HL', '6'],
      ['ib.english-a-lit', 'SL', '6'],
      ['ib.spanish-b', 'SL', '6'],
      ['ib.biology', 'SL', '6'],
    ]);
    const e = evaluate(noPhysics, engineering);
    expect(e.status).toBe('near');
    expect(e.gaps[0].fix).toBe('Add ib.physics at Higher Level');
  });
  it('explains SL instead of HL and low grades', () => {
    const p = ib([
      ['ib.math-aa', 'SL', '7'],
      ['ib.physics', 'HL', '5'],
      ['ib.economics', 'HL', '5'],
      ['ib.english-a-lit', 'HL', '5'],
      ['ib.spanish-b', 'SL', '5'],
      ['ib.chemistry', 'SL', '5'],
    ]);
    const e = evaluate(p, engineering);
    expect(e.status).toBe('no');
    expect(e.gaps.map((g) => g.kind)).toEqual(['total', 'hl_grades', 'subject']);
    expect(e.gaps[2].why).toContain('at SL');
  });
  it('handles HL sums, floors and either-maths rules', () => {
    const ok = ib([
      ['ib.math-ai', 'HL', '7'],
      ['ib.economics', 'HL', '6'],
      ['ib.history', 'HL', '6'],
      ['ib.english-a-lit', 'SL', '6'],
      ['ib.spanish-b', 'SL', '6'],
      ['ib.biology', 'SL', '6'],
    ]);
    expect(evaluate(ok, economics).status).toBe('eligible');
    const low = { ...ok, subjects: ok.subjects.map((s) => (s.subject === 'ib.history' ? { ...s, grade: '4' } : s)) };
    const e = evaluate(low, economics);
    expect(e.gaps.map((g) => g.kind)).toEqual(['total', 'hl_sum', 'hl_floor']);
  });
  it('uses the closest alternative route', () => {
    const p: Profile = { qualification: 'a-level', subjects: [{ subject: 'al.mathematics', grade: 'A*' }, { subject: 'al.physics', grade: 'A' }, { subject: 'al.chemistry', grade: 'A' }] };
    const e = evaluate(p, engineering);
    expect(e.status).toBe('eligible');
    expect(e.route).toBe('Without Further Maths');
  });
  it('treats a large shortfall as not yet, not one gap away', () => {
    const far = { ...strong, core: 0, subjects: strong.subjects.map((x) => ({ ...x, grade: x.level === 'HL' ? x.grade : '4' })) };
    const e = evaluate(far, engineering);
    expect(e.gaps.map((g) => g.kind)).toEqual(['total']);
    expect(e.status).toBe('no');
  });
  it('says unknown when a qualification has no record', () => {
    expect(evaluate({ qualification: 'ap', subjects: [] }, engineering).status).toBe('unknown');
  });
  it('sorts eligible first', () => {
    const list = evaluateAll(strong, [economics, engineering]);
    expect(list.map((e) => e.status)).toEqual(['eligible', 'eligible']);
  });
});

describe('planning', () => {
  const catalog: Subject[] = [
    { id: 'ib.physics', name: 'Physics', qualification: 'ib' },
    { id: 'ib.chemistry', name: 'Chemistry', qualification: 'ib' },
    { id: 'ib.math-aa', name: 'Mathematics: Analysis and Approaches', qualification: 'ib', aliases: ['Maths AA'] },
  ];
  const noPhysics = ib([
    ['ib.math-aa', 'HL', '7'],
    ['ib.chemistry', 'HL', '7'],
    ['ib.economics', 'HL', '6'],
    ['ib.english-a-lit', 'SL', '6'],
    ['ib.spanish-b', 'SL', '6'],
    ['ib.biology', 'SL', '6'],
  ]);
  it('shows what adding a subject opens', () => {
    const w = whatIf(noPhysics, [engineering], { subject: 'ib.physics', level: 'HL', grade: '7' });
    expect(w.opens.map((e) => e.program.id)).toEqual(['xx-example-engineering']);
  });
  it('ranks suggestions by programs opened', () => {
    const s = suggestions(noPhysics, [engineering], catalog, { grade: '7', level: 'HL' });
    expect(s[0].change.subject).toBe('ib.physics');
  });
  it('parses cohort cells', () => {
    const r = parseSubjects(catalog, 'ib', 'Maths AA HL 7; Physics SL 6; Basket weaving HL 7');
    expect(r.subjects).toEqual([
      { subject: 'ib.math-aa', level: 'HL', grade: '7' },
      { subject: 'ib.physics', level: 'SL', grade: '6' },
    ]);
    expect(r.unknown).toEqual(['Basket weaving HL 7']);
  });
});

describe('validateProgram', () => {
  const ids = new Set(['ib.math-aa', 'ib.math-ai', 'ib.physics', 'ib.chemistry', 'al.mathematics', 'al.physics']);
  it('accepts a valid record', () => expect(validateProgram(economics, ids, '2026-12-01')).toEqual([]));
  it('rejects bad grades, unknown subjects, future dates and missing sources', () => {
    const bad = structuredClone(engineering) as any;
    bad.last_verified = '2030-01-01';
    bad.requirements.ib.rules.hl_grades = ['8', '7', '6'];
    bad.requirements['a-level'].rules.subjects[1].subject = ['al.nope'];
    delete bad.requirements.ib.source;
    const errs = validateProgram(bad, ids, '2026-12-01');
    expect(errs.some((e) => e.includes('future'))).toBe(true);
    expect(errs.some((e) => e.includes('"8" isn\'t a ib grade'))).toBe(true);
    expect(errs.some((e) => e.includes('unknown subject "al.nope"'))).toBe(true);
    expect(errs.some((e) => e.includes('source'))).toBe(true);
  });
});
