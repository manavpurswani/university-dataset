import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { evaluate, evaluateAll, ibTotal, measureValue, weightedScore, parseSubjects, scaleValue, suggestions, whatIf, type Ctx } from './evaluate';
import type { Profile, Program, QualificationDef, Subject } from './types';
import { hostAllowed, validateInstitution, validateProgram } from './validate.js';

const dir = join(__dirname, '../../data/qualifications');
const quals: Record<string, QualificationDef> = Object.fromEntries(
  readdirSync(dir).map((f: string) => {
    const q = parse(readFileSync(join(dir, f), 'utf8'), { schema: 'core' });
    return [q.id, { ...q, subjects: q.subjects.map((s: Subject) => ({ ...s, qualification: q.id })) }];
  }),
);
const ctx: Ctx = { quals, name: (id) => id };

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
    expect(scaleValue(quals['a-level'].grade, 'A*')).toBeGreaterThan(scaleValue(quals['a-level'].grade, 'A'));
    expect(scaleValue(quals['a-level'].grade, 'a*')).toBe(5);
    expect(scaleValue(quals.ib.grade, '7')).toBe(6);
    expect(scaleValue(quals.ap.grade, '6')).toBeNaN();
  });
  it('adds the best six IB subjects and core, capped at 3', () => {
    expect(ibTotal(strong)).toBe(38 + 2);
    expect(ibTotal({ ...strong, core: 9 })).toBe(41);
  });
});

describe('evaluate', () => {
  it('finds a profile eligible and keeps advisories non-blocking', () => {
    const e = evaluate({ ...strong, subjects: strong.subjects.filter((s) => s.subject !== 'ib.chemistry').concat({ subject: 'ib.biology', level: 'SL', grade: '6' }) }, engineering, ctx);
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
    const e = evaluate(noPhysics, engineering, ctx);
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
    const e = evaluate(p, engineering, ctx);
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
    expect(evaluate(ok, economics, ctx).status).toBe('eligible');
    const low = { ...ok, subjects: ok.subjects.map((s) => (s.subject === 'ib.history' ? { ...s, grade: '4' } : s)) };
    const e = evaluate(low, economics, ctx);
    expect(e.gaps.map((g) => g.kind)).toEqual(['total', 'hl_sum', 'hl_floor']);
  });
  it('uses the closest alternative route', () => {
    const p: Profile = { qualification: 'a-level', subjects: [{ subject: 'al.mathematics', grade: 'A*' }, { subject: 'al.physics', grade: 'A' }, { subject: 'al.chemistry', grade: 'A' }] };
    const e = evaluate(p, engineering, ctx);
    expect(e.status).toBe('eligible');
    expect(e.route).toBe('Without Further Maths');
  });
  it('treats a large shortfall as not yet, not one gap away', () => {
    const far = { ...strong, core: 0, subjects: strong.subjects.map((x) => ({ ...x, grade: x.level === 'HL' ? x.grade : '4' })) };
    const e = evaluate(far, engineering, ctx);
    expect(e.gaps.map((g) => g.kind)).toEqual(['total']);
    expect(e.status).toBe('no');
  });
  it('says unknown when a qualification has no record', () => {
    expect(evaluate({ qualification: 'ap', subjects: [] }, engineering, ctx).status).toBe('unknown');
  });
  it('sorts eligible first', () => {
    const list = evaluateAll(strong, [economics, engineering], ctx);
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
    const w = whatIf(noPhysics, [engineering], { subject: 'ib.physics', level: 'HL', grade: '7' }, ctx);
    expect(w.opens.map((e) => e.program.id)).toEqual(['xx-example-engineering']);
  });
  it('ranks suggestions by programs opened', () => {
    const s = suggestions(noPhysics, [engineering], catalog, { grade: '7', level: 'HL' }, ctx);
    expect(s[0].change.subject).toBe('ib.physics');
  });
  it('parses cohort cells', () => {
    const r = parseSubjects(catalog, quals.ib, 'Maths AA HL 7; Physics SL 6; Basket weaving HL 7');
    expect(r.subjects).toEqual([
      { subject: 'ib.math-aa', level: 'HL', grade: '7' },
      { subject: 'ib.physics', level: 'SL', grade: '6' },
    ]);
    expect(r.unknown).toEqual(['Basket weaving HL 7']);
  });
});

describe('validateProgram', () => {
  const ids = new Set(['ib.math-aa', 'ib.math-ai', 'ib.physics', 'ib.chemistry', 'al.mathematics', 'al.physics']);
  it('accepts a valid record', () => expect(validateProgram(economics, { quals, subjectIds: ids, today: '2026-12-01' })).toEqual([]));
  it('catches a test name split by an unquoted comma', () => {
    const split = { ...economics, tests: ['ESAT (Mathematics 1', 'Physics)'] };
    expect(validateProgram(split, { quals, subjectIds: ids, today: '2026-12-01' }).join()).toMatch(/unbalanced brackets/);
  });
  it('rejects bad grades, unknown subjects, future dates and missing sources', () => {
    const bad = structuredClone(engineering) as any;
    bad.last_verified = '2030-01-01';
    bad.requirements.ib.rules.hl_grades = ['8', '7', '6'];
    bad.requirements['a-level'].rules.subjects[1].subject = ['al.nope'];
    delete bad.requirements.ib.source;
    const errs = validateProgram(bad, { quals, subjectIds: ids, today: '2026-12-01' });
    expect(errs.some((e) => e.includes('future'))).toBe(true);
    expect(errs.some((e) => e.includes('"8" isn\'t a IB grade'))).toBe(true);
    expect(errs.some((e) => e.includes('unknown subject "al.nope"'))).toBe(true);
    expect(errs.some((e) => e.includes('source'))).toBe(true);
  });
});

/* ---------- National systems: marks, averages where lower is better, unchecked conditions ---------- */

// Fictional systems with the same shapes as real ones (percentage marks; a 1.0-4.0 average).
const pct: QualificationDef = {
  id: 'xx-pct', name: 'Example percentage board', short: 'XPB', prefix: 'xp.',
  grade: { type: 'number', min: 0, max: 100, step: 1, unit: '%' },
  measures: [{ id: 'best4', name: 'Best four average', scale: { type: 'number', min: 0, max: 100, step: 0.1, unit: '%' }, compute: { kind: 'mean-best', n: 4 } }],
  subjects: ['math', 'physics', 'chemistry', 'english', 'history'].map((s) => ({ id: `xp.${s}`, name: s, qualification: 'xx-pct' })),
};
const avg: QualificationDef = {
  id: 'xx-avg', name: 'Example average', short: 'XAV', prefix: 'xa.',
  grade: { type: 'number', min: 0, max: 15, step: 1 },
  measures: [{ id: 'average', name: 'Average grade', scale: { type: 'number', min: 1, max: 4, step: 0.1, better: 'lower', near: 0.2 } }],
  subjects: [{ id: 'xa.math', name: 'Mathematics', qualification: 'xx-avg' }],
};
const nctx: Ctx = { quals: { ...quals, 'xx-pct': pct, 'xx-avg': avg }, name: (id) => id };
const national: Program = {
  ...engineering,
  id: 'xx-example-national',
  requirements: {
    'xx-pct': { summary: '85% in best four, 90% in Maths', source: 'https://example.org/n', rules: { measures: [{ measure: 'best4', min: 85 }], subjects: [{ subject: ['xp.math'], min: 90 }] } },
    'xx-avg': { summary: 'Average 2.0 or better; entrance exam rank', source: 'https://example.org/n', rules: { measures: [{ measure: 'average', min: 2.0 }], check: ['A rank in the entrance exam'] } },
  },
  minimums: { ib: { summary: '30 points', source: 'https://example.org/min', rules: { total: 30 } } },
};
const marks = (m: [string, string][]): Profile => ({ qualification: 'xx-pct', subjects: m.map(([s, g]) => ({ subject: `xp.${s}`, grade: g })) });

describe('national qualifications', () => {
  it('works out a best-four average from marks', () => {
    const e = evaluate(marks([['math', '95'], ['physics', '88'], ['chemistry', '84'], ['english', '80'], ['history', '60']]), national, nctx);
    expect(e.status).toBe('eligible'); // best four: 95, 88, 84, 80 = 86.75
  });
  it('sizes a percentage gap: 2 points is one gap away, 10 is not', () => {
    const close = evaluate(marks([['math', '88'], ['physics', '90'], ['chemistry', '90'], ['english', '90']]), national, nctx);
    expect(close.status).toBe('near');
    expect(close.gaps[0].fix).toContain('90%');
    const far = evaluate(marks([['math', '80'], ['physics', '90'], ['chemistry', '90'], ['english', '90']]), national, nctx);
    expect(far.status).toBe('no');
  });
  it('asks for enough subjects before averaging', () => {
    const e = evaluate(marks([['math', '99']]), national, nctx);
    expect(e.gaps.some((g) => g.kind === 'missing')).toBe(true);
  });
  it('treats lower as better on an average, and flags what it cannot check', () => {
    const good = evaluate({ qualification: 'xx-avg', subjects: [{ subject: 'xa.math', grade: '13' }], measures: { average: 1.7 } }, national, nctx);
    expect(good.status).toBe('check');
    expect(good.unchecked).toEqual(['A rank in the entrance exam']);
    const near = evaluate({ qualification: 'xx-avg', subjects: [], measures: { average: 2.2 } }, national, nctx);
    expect(near.status).toBe('near');
    const missing = evaluate({ qualification: 'xx-avg', subjects: [] }, national, nctx);
    expect(missing.gaps[0].kind).toBe('missing');
  });
  it('falls back to the university-wide minimum and says so', () => {
    const e = evaluate(strong, national, nctx);
    expect(e.basis).toBe('institution');
    expect(e.status).toBe('check');
    expect(e.unchecked.at(-1)).toContain('university-wide minimum');
  });
  it('never converts between systems', () => {
    expect(evaluate({ qualification: 'a-level', subjects: [{ subject: 'al.mathematics', grade: 'A*' }] }, national, nctx).status).toBe('unknown');
  });
  it('writes reasons in Spanish', () => {
    const e = evaluate(marks([['math', '88'], ['physics', '90'], ['chemistry', '90'], ['english', '90']]), national, { ...nctx, lang: 'es' });
    expect(e.gaps[0].why).toContain('Tu nota');
  });
  it('averages named subjects (an aggregate in Physics, Chemistry and Maths)', () => {
    const prog: Program = { ...national, requirements: { 'xx-pct': { summary: '75% aggregate in PCM', source: 'https://example.org/n', rules: { mean_of: [{ slots: [['xp.physics'], ['xp.chemistry'], ['xp.math']], min: 75 }] } } } };
    expect(evaluate(marks([['math', '80'], ['physics', '75'], ['chemistry', '72']]), prog, nctx).status).toBe('eligible');
    expect(evaluate(marks([['math', '74'], ['physics', '73'], ['chemistry', '72']]), prog, nctx).status).toBe('near');
    const e = evaluate(marks([['math', '99'], ['physics', '99']]), prog, nctx);
    expect(e.gaps[0].fix).toBe('Add xp.chemistry');
  });
  it('parses marks and decimal commas in cohort cells', () => {
    const r = parseSubjects(pct.subjects, pct, 'math 95; physics 88,5; chemistry 120');
    expect(r.subjects).toEqual([{ subject: 'xp.math', grade: '95', level: undefined }, { subject: 'xp.physics', grade: '88.5', level: undefined }]);
    expect(r.unknown).toEqual(['chemistry 120']);
    expect(r.why).toEqual(['grade']);
  });
  it('says whether the subject or the grade was the problem (counselor persona: "Maths 140" on a 0-100 scale)', () => {
    const r = parseSubjects(pct.subjects, pct, 'math 140; basket weaving 90');
    expect(r.why).toEqual(['grade', 'subject']);
  });
});

describe('scale', () => {
  it('evaluates 5,000 programs quickly', () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ ...(i % 2 ? engineering : economics), id: `xx-p-${i}` }));
    const t0 = performance.now();
    evaluateAll(strong, many, ctx);
    expect(performance.now() - t0).toBeLessThan(400);
  });
});

describe('sources must be official', () => {
  it('accepts the university domain and its subdomains only', () => {
    expect(hostAllowed('https://www.ucl.ac.uk/x', ['ucl.ac.uk'])).toBe(true);
    expect(hostAllowed('https://ucl.ac.uk.example.com/x', ['ucl.ac.uk'])).toBe(false);
    expect(hostAllowed('https://notucl.ac.uk/x', ['ucl.ac.uk'])).toBe(false);
  });
  it('rejects a record whose source is an aggregator', () => {
    const errs = validateProgram({ ...economics, requirements: { ib: { ...economics.requirements.ib!, source: 'https://www.some-rankings-site.com/ucl' } } }, { quals, subjectIds: new Set(['ib.math-aa', 'ib.math-ai']), domains: ['example.org'], today: '2026-12-01' });
    expect(errs.some((e) => e.includes("isn't one of the university's official domains"))).toBe(true);
  });
  it('checks institution files', () => {
    expect(validateInstitution({ name: 'X', country: 'GB', website: 'https://www.x.ac.uk/', domains: ['x.ac.uk'] }, { quals, subjectIds: new Set() })).toEqual([]);
    expect(validateInstitution({ name: 'X', country: 'GB', website: 'https://www.y.com/', domains: ['x.ac.uk'] }, { quals, subjectIds: new Set() }).length).toBeGreaterThan(0);
  });
});

describe('past cut-offs are a guide, never a verdict', () => {
  const cut: Program = {
    ...engineering,
    id: 'xx-example-cutoff',
    requirements: { 'xx-pct': { summary: 'Cut-off last year 86', source: 'https://example.org/c', rules: { past_cutoffs: [{ measure: 'best4', value: 86, year: '2026/27' }] } } },
  };
  it('above last year\'s cut-off is still only "check"', () => {
    const e = evaluate(marks([['math', '95'], ['physics', '95'], ['chemistry', '95'], ['english', '95']]), cut, nctx);
    expect(e.status).toBe('check');
    expect(e.unchecked.join(' ')).toMatch(/at or above/);
  });
  it('below last year\'s cut-off is not a "no"', () => {
    const e = evaluate(marks([['math', '50'], ['physics', '50'], ['chemistry', '50'], ['english', '50']]), cut, nctx);
    expect(e.status).toBe('check');
    expect(e.gaps).toHaveLength(0);
    expect(e.unchecked.join(' ')).toMatch(/below/);
  });
  it('asks for the score when it is missing, in Spanish too', () => {
    const e = evaluate({ qualification: 'xx-pct', subjects: [] }, cut, { ...nctx, lang: 'es' });
    expect(e.unchecked.join(' ')).toMatch(/Ingresa la tuya/);
  });
});

describe('number-scale tests averaged with mean_of (PAES style) and lower-is-better aggregates (WASSCE Ghana)', () => {
  const paesProgram: Program = {
    id: 'xx-example-paes',
    university: 'Example University',
    country: 'XX',
    program: 'Engineering',
    entry: '2027',
    url: 'https://example.org/p',
    last_verified: '2026-01-01',
    requirements: {
      paes: {
        summary: 'Average of reading and M1 of 485; M2 taken',
        source: 'https://example.org/p',
        rules: { mean_of: [{ slots: [['paes.lectora'], ['paes.m1']], min: 485 }], subjects: [{ subject: ['paes.m2'] }] },
      },
    },
  };
  const paes = (l: number, m1: number, m2?: number): Profile => ({
    qualification: 'paes',
    subjects: [
      { subject: 'paes.lectora', grade: String(l) },
      { subject: 'paes.m1', grade: String(m1) },
      ...(m2 ? [{ subject: 'paes.m2', grade: String(m2) }] : []),
    ],
  });
  it('averages the two tests', () => {
    expect(evaluate(paes(470, 500, 600), paesProgram, ctx).status).toBe('eligible');
    expect(evaluate(paes(460, 500, 600), paesProgram, ctx).status).not.toBe('eligible');
  });
  it('needs M2 to have been taken', () => {
    expect(evaluate(paes(600, 600), paesProgram, ctx).status).not.toBe('eligible');
  });

  const ghana: Program = {
    ...paesProgram,
    id: 'xx-example-ghana',
    requirements: {
      wassce: { summary: 'Aggregate 24 or better', source: 'https://example.org/p', rules: { measures: [{ measure: 'aggregate', min: 24 }] } },
    },
  };
  const agg = (n: number): Profile => ({ qualification: 'wassce', subjects: [], measures: { aggregate: n } });
  it('treats a lower aggregate as better', () => {
    expect(evaluate(agg(12), ghana, ctx).status).toBe('eligible');
    expect(evaluate(agg(24), ghana, ctx).status).toBe('eligible');
    expect(evaluate(agg(26), ghana, ctx).status).toBe('near');
    expect(evaluate(agg(33), ghana, ctx).status).toBe('no');
  });
});

describe('points scores worked out from marks (Wits APS)', () => {
  const nsc = quals.nsc;
  const aps = nsc.measures!.find((m) => m.id === 'wits-aps')!;
  const marks = (m: Record<string, number>): Profile => ({ qualification: 'nsc', subjects: Object.entries(m).map(([subject, g]) => ({ subject: `nsc.${subject}`, grade: String(g) })) });
  const seven = { 'english-hl': 75, mathematics: 82, 'life-orientation': 85, 'physical-sciences': 78, 'life-sciences': 65, 'afrikaans-fal': 70, geography: 55 };
  it('adds the best seven with the English and Mathematics bonus and the Life Orientation scale', () => {
    // 8 + 9 + 3 + 6 + 5 + 6 + 4
    expect(measureValue(nsc, aps, marks(seven))).toBe(41);
  });
  it('drops the weakest subject when there are more than seven', () => {
    expect(measureValue(nsc, aps, marks({ ...seven, history: 91 }))).toBe(41 - 4 + 8);
  });
  it('gives no bonus below 60%', () => {
    expect(measureValue(nsc, aps, marks({ ...seven, mathematics: 59 }))).toBe(41 - 9 + 4);
  });
  it('waits until Life Orientation, English and Mathematics and seven subjects are entered', () => {
    const { 'life-orientation': _lo, ...noLO } = seven;
    expect(measureValue(nsc, aps, marks(noLO))).toBeUndefined();
    const { geography: _g, ...six } = seven;
    expect(measureValue(nsc, aps, marks(six))).toBeUndefined();
  });
});

describe('KCSE mean grade (Strathmore, read from the real record)', () => {
  const file = join(__dirname, '../../data/programs/ke/strathmore/informatics-computer-science.yaml');
  const strathmore = parse(readFileSync(file, 'utf8')) as Program;
  const kcse = (points: number): Profile => ({ qualification: 'kcse', subjects: [], measures: { 'mean-grade': points } });
  it('meets B with a check left for the entrance exam', () => {
    expect(evaluate(kcse(9), strathmore, ctx).status).toBe('check');
    expect(evaluate(kcse(12), strathmore, ctx).status).toBe('check');
  });
  it('is one grade away at B- and out of reach at C', () => {
    expect(evaluate(kcse(8), strathmore, ctx).status).toBe('near');
    expect(evaluate(kcse(6), strathmore, ctx).status).toBe('no');
  });
});

describe('Moroccan bac overall average (UM6P, read from the real record)', () => {
  const file = join(__dirname, '../../data/programs/ma/um6p/computer-science-engineering.yaml');
  const um6p = parse(readFileSync(file, 'utf8')) as Program;
  const bac = (moyenne: number): Profile => ({ qualification: 'bac-ma', subjects: [], measures: { moyenne } });
  it('needs the très bien mention (16 out of 20) and leaves the rest to check', () => {
    expect(evaluate(bac(16), um6p, ctx).status).toBe('check');
    expect(evaluate(bac(15.6), um6p, ctx).status).toBe('near');
    expect(evaluate(bac(14), um6p, ctx).status).toBe('no');
  });
});

describe('NEB GPA with alternative subjects (Kathmandu University, read from the real record)', () => {
  const file = join(__dirname, '../../data/programs/np/ku/computer-engineering.yaml');
  const ku = parse(readFileSync(file, 'utf8')) as Program;
  const neb = (gpa: number, third: string): Profile => ({
    qualification: 'neb',
    subjects: [{ subject: 'neb.physics', grade: 'B' }, { subject: 'neb.mathematics', grade: 'A' }, { subject: third, grade: 'C+' }],
    measures: { gpa },
  });
  it('accepts Computer Science in place of Chemistry', () => {
    expect(evaluate(neb(2.8, 'neb.chemistry'), ku, ctx).status).toBe('check');
    expect(evaluate(neb(2.8, 'neb.computer-science'), ku, ctx).status).toBe('check');
  });
  it('is short with Biology as the third subject or a GPA under 2.0', () => {
    expect(evaluate(neb(2.8, 'neb.biology'), ku, ctx).status).not.toBe('check');
    expect(evaluate(neb(1.9, 'neb.chemistry'), ku, ctx).status).toBe('near');
  });
});

describe('weighted scores (University of Warsaw Informatyka, read from the real record)', () => {
  const file = join(__dirname, '../../data/programs/pl/uw/informatyka.yaml');
  const uw = parse(readFileSync(file, 'utf8')) as Program;
  const ibW = uw.requirements.ib!.rules.weighted![0];
  const ibp = (s: [string, 'HL' | 'SL', string][]): Profile => ({ qualification: 'ib', subjects: s.map(([n, level, grade]) => ({ subject: `ib.${n}`, level, grade })) });
  it('converts IB grades through the table, applies the SL factor and counts Maths HL again in the free slot', () => {
    const p = ibp([['english-a-lit', 'SL', '6'], ['math-aa', 'HL', '7'], ['spanish-b', 'SL', '6']]);
    // 5% x 54 + 15% x 100 + 10% x 54 + 50% x 100 + 20% x 100
    expect(weightedScore(quals.ib, ibW, p).score).toBe(93.1);
    expect(evaluate(p, uw, ctx).status).toBe('check');
  });
  it('scores a missing part as 0 and names it', () => {
    const r = weightedScore(quals.ib, ibW, ibp([['math-aa', 'HL', '7']]));
    expect(r.score).toBe(85);
    expect(r.empty).toHaveLength(2);
  });
  it('is near a few points under 55 and out of reach further down', () => {
    // 1.8 + 9 + 0 (no foreign language) + 30 + 12 = 52.8
    expect(weightedScore(quals.ib, ibW, ibp([['english-a-lit', 'SL', '4'], ['math-aa', 'HL', '4']])).score).toBe(52.8);
    expect(evaluate(ibp([['english-a-lit', 'SL', '4'], ['math-aa', 'HL', '4']]), uw, ctx).status).toBe('near');
    expect(evaluate(ibp([['english-a-lit', 'SL', '4'], ['math-aa', 'HL', '3'], ['french-b', 'SL', '4'], ['physics', 'HL', '4']]), uw, ctx).status).toBe('no');
  });
  it('works on matura percentages, with the level in the subject', () => {
    const m = (s: [string, number][]): Profile => ({ qualification: 'matura', subjects: s.map(([n, g]) => ({ subject: `matura.${n}`, grade: String(g) })) });
    const p = m([['polski-p', 70], ['matematyka-r', 60], ['angielski-r', 80]]);
    expect(weightedScore(quals.matura, uw.requirements.matura!.rules.weighted![0], p).score).toBe(65.1);
    expect(evaluate(m([['polski-p', 70], ['matematyka-p', 90], ['angielski-r', 80]]), uw, ctx).status).toBe('no');
  });
});

describe('NMT competitive score and maths minimum (KSE, read from the real record)', () => {
  const file = join(__dirname, '../../data/programs/ua/kse/software-engineering.yaml');
  const kse = parse(readFileSync(file, 'utf8')) as Program;
  const nmt = (competitive: number, maths: number): Profile => ({ qualification: 'nmt', subjects: [{ subject: 'nmt.mathematics', grade: String(maths) }], measures: { competitive } });
  it('needs both the competitive score and Mathematics', () => {
    expect(evaluate(nmt(170, 165), kse, ctx).status).toBe('eligible');
    expect(evaluate(nmt(170, 155), kse, ctx).status).toBe('near');
    expect(evaluate(nmt(150, 140), kse, ctx).status).toBe('no');
  });
});

describe('a percentage that waives a test, with the test as the other route (UNIKIN Law)', () => {
  const file = join(__dirname, '../../data/programs/cd/unikin/droit.yaml');
  const law = parse(readFileSync(file, 'utf8')) as Program;
  const ex = (pourcentage: number): Profile => ({ qualification: 'exetat', subjects: [], measures: { pourcentage } });
  it('meets it outright at 60% and leaves the admission test to check below that', () => {
    expect(evaluate(ex(65), law, ctx).status).toBe('eligible');
    const below = evaluate(ex(55), law, ctx);
    expect(below.status).toBe('check');
    expect(below.route).toMatch(/Under 60%/);
  });
});

describe('IB points without the core bonus, with an entrance exam as the other route (ETH Zurich)', () => {
  const file = join(__dirname, '../../data/programs/ch/eth/computer-science.yaml');
  const eth = parse(readFileSync(file, 'utf8')) as Program;
  const six = (g: string, core = 3): Profile => ({
    qualification: 'ib',
    core,
    subjects: [['math-aa', 'HL'], ['physics', 'HL'], ['english-a-lit', 'HL'], ['chemistry', 'SL'], ['economics', 'SL'], ['spanish-b', 'SL']].map(([s, level]) => ({ subject: `ib.${s}`, level: level as 'HL' | 'SL', grade: g })),
  });
  it('counts only the six subjects, not the core bonus', () => {
    const m = quals.ib.measures!.find((x) => x.id === 'subject-points')!;
    expect(measureValue(quals.ib, m, six('6'))).toBe(36);
    expect(measureValue(quals.ib, quals.ib.measures!.find((x) => x.id === 'total')!, six('6'))).toBe(39);
  });
  it('uses the direct route at 38 and the entrance exam below it', () => {
    const strong = evaluate({ ...six('6'), subjects: six('6').subjects.map((s, i) => (i < 2 ? { ...s, grade: '7' } : s)) }, eth, ctx);
    expect(strong.status).toBe('check');
    expect(strong.route).toBeUndefined();
    const weaker = evaluate(six('6'), eth, ctx);
    expect(weaker.status).toBe('check');
    expect(weaker.route).toMatch(/entrance examination/);
  });
});

describe('Leaving Certificate grades with their level, and CAO points (Trinity College Dublin)', () => {
  const file = join(__dirname, '../../data/programs/ie/tcd/computer-science.yaml');
  const tcd = parse(readFileSync(file, 'utf8')) as Program;
  const lc = (grades: Record<string, string>): Profile => ({
    qualification: 'leaving-cert',
    subjects: Object.entries(grades).map(([s, grade]) => ({ subject: `lc.${s}`, grade })),
  });
  const cao = quals['leaving-cert'].measures!.find((x) => x.id === 'cao-points')!;
  it('adds the best six, with 25 for Higher Mathematics at H6 or better', () => {
    const p = lc({ mathematics: 'H3', english: 'H2', irish: 'O1', physics: 'H1', chemistry: 'H4', french: 'H5', history: 'O6' });
    expect(measureValue(quals['leaving-cert'], cao, p)).toBe(77 + 25 + 88 + 56 + 100 + 66 + 56);
    expect(measureValue(quals['leaving-cert'], cao, lc({ mathematics: 'O1', english: 'H2' }))).toBeUndefined();
  });
  it('needs H4 in Mathematics and three Higher grades at H5, and reads O6 as a pass', () => {
    const strong = lc({ mathematics: 'H1', english: 'H1', irish: 'O1', physics: 'H1', chemistry: 'H2', history: 'H3' });
    const top = evaluate(strong, tcd, ctx);
    expect(top.gaps).toHaveLength(0);
    expect(top.unchecked[0]).toMatch(/498 in CAO points .*Yours, 546, is at or above it/);
    // Meets every rule but sits under last year's 498 points: still no gap, since a cut-off is only a guide.
    const minimum = evaluate(lc({ mathematics: 'H4', english: 'O6', irish: 'O2', physics: 'H3', chemistry: 'H5', history: 'O4' }), tcd, ctx);
    expect(minimum.status).toBe('check');
    expect(minimum.gaps).toHaveLength(0);
    expect(minimum.unchecked[0]).toMatch(/Yours, 310, is below it/);
    const h5 = evaluate(lc({ mathematics: 'H5', english: 'H2', irish: 'O2', physics: 'H3', chemistry: 'H5', history: 'H4' }), tcd, ctx);
    expect(h5.status).toBe('near');
    expect(h5.gaps.some((g) => g.why.includes('lc.mathematics'))).toBe(true);
    // O1 is worth the same points as H5, but it's an Ordinary-level grade: well short of H4, not one step.
    expect(evaluate(lc({ mathematics: 'O1', english: 'H2', irish: 'O2', physics: 'H3', chemistry: 'H5', history: 'H4' }), tcd, ctx).status).toBe('no');
  });
});

describe('a subject rule met at HL or at a higher SL grade, and the HKDSE score (HKU)', () => {
  const file = join(__dirname, '../../data/programs/hk/hku/computing-data-science.yaml');
  const hku = parse(readFileSync(file, 'utf8')) as Program;
  const ib = (math: [string, 'HL' | 'SL'], sci: [string, 'HL' | 'SL']): Profile => ({
    qualification: 'ib',
    core: 3,
    subjects: [
      { subject: 'ib.math-aa', level: math[1], grade: math[0] },
      { subject: 'ib.physics', level: sci[1], grade: sci[0] },
      ...['english-a-lit', 'economics', 'chemistry', 'spanish-b'].map((s, i) => ({ subject: `ib.${s}`, level: (i === 0 ? 'HL' : 'SL') as 'HL' | 'SL', grade: '7' })),
    ],
  });
  it('accepts 6 at HL or 7 at SL in Mathematics', () => {
    expect(evaluate(ib(['6', 'HL'], ['5', 'HL']), hku, ctx).status).toBe('eligible');
    expect(evaluate(ib(['7', 'SL'], ['6', 'SL']), hku, ctx).status).toBe('eligible');
    const r = evaluate(ib(['6', 'SL'], ['6', 'SL']), hku, ctx);
    expect(r.status).toBe('near');
    expect(r.gaps[0].rule).toMatch(/ or /);
  });
  it('adds English, Maths and the best three on HKU\'s scale', () => {
    const def = quals.hkdse;
    const m = def.measures!.find((x) => x.id === 'hku-score')!;
    const p = (g: Record<string, string>): Profile => ({ qualification: 'hkdse', subjects: Object.entries(g).map(([s, grade]) => ({ subject: `dse.${s}`, grade })) });
    expect(measureValue(def, m, p({ english: '4', mathematics: '5*', chinese: '3', physics: '5**', chemistry: '5', m2: '5' }))).toBe(4 + 7 + 8.5 + 5.5 + 5.5);
    expect(measureValue(def, m, p({ english: '4', mathematics: '5*', physics: '5**', chemistry: '5' }))).toBeUndefined();
    expect(evaluate(p({ english: '4', mathematics: '5*', chinese: '3', physics: '5**', chemistry: '5', m2: '5' }), hku, ctx).status).toBe('check');
    expect(evaluate(p({ english: '3', mathematics: '4', chinese: '3', physics: '4', history: '2' }), hku, ctx).status).toBe('near');
  });
});

describe('routes that differ by subject level, and AP with or without the SAT (NUS Computer Science)', () => {
  const file = join(__dirname, '../../data/programs/sg/nus/computer-science.yaml');
  const nus = parse(readFileSync(file, 'utf8')) as Program;
  it('takes HL Physics on the main route and SL Maths AA on the "good pass" route', () => {
    const base = [{ subject: 'ib.english-a-lit', level: 'HL' as const, grade: '6' }, { subject: 'ib.chemistry', level: 'HL' as const, grade: '6' }];
    const hlPhysics = evaluate({ qualification: 'ib', core: 2, subjects: [...base, { subject: 'ib.physics', level: 'HL', grade: '5' }, { subject: 'ib.math-ai', level: 'SL', grade: '5' }] }, nus, ctx);
    expect(hlPhysics.gaps).toHaveLength(0);
    expect(hlPhysics.route).toBeUndefined();
    const slMaths = evaluate({ qualification: 'ib', core: 2, subjects: [...base, { subject: 'ib.math-aa', level: 'SL', grade: '6' }] }, nus, ctx);
    expect(slMaths.gaps).toHaveLength(0);
    expect(slMaths.route).toMatch(/good pass/);
  });
  it('needs Calculus BC at 4 and five APs, or three with the SAT', () => {
    const ap = (grades: string[], sat?: number): Profile => ({
      qualification: 'ap',
      subjects: ['calculus-bc', 'physics-c-mech', 'cs-a', 'chemistry', 'statistics'].slice(0, grades.length).map((s, i) => ({ subject: `ap.${s}`, grade: grades[i] })),
      measures: sat ? { sat } : {},
    });
    expect(evaluate(ap(['5', '5', '4', '4', '4']), nus, ctx).status).toBe('eligible');
    const withSat = evaluate(ap(['5', '4', '4'], 1450), nus, ctx);
    expect(withSat.status).toBe('check');
    expect(withSat.route).toMatch(/SAT/);
    expect(evaluate(ap(['4', '5', '5', '5', '3']), nus, ctx).status).toBe('near');
  });
});

describe('NCEA credits per subject for University Entrance, with a rank score (Auckland)', () => {
  const file = join(__dirname, '../../data/programs/nz/auckland/computer-science.yaml');
  const akl = parse(readFileSync(file, 'utf8')) as Program;
  const ncea = (credits: number[], rank?: number): Profile => ({
    qualification: 'ncea',
    subjects: ['calculus', 'physics', 'english', 'digital-tech'].slice(0, credits.length).map((s, i) => ({ subject: `ncea.${s}`, grade: String(credits[i]) })),
    measures: rank === undefined ? {} : { 'akl-rank': rank },
  });
  it('needs 14 credits in three subjects and a rank score of 165', () => {
    expect(evaluate(ncea([18, 16, 14], 190), akl, ctx).status).toBe('check');
    expect(evaluate(ncea([18, 16, 14], 190), akl, ctx).gaps).toHaveLength(0);
    expect(evaluate(ncea([18, 16, 12], 190), akl, ctx).status).toBe('near');
    expect(evaluate(ncea([18, 16, 14], 158), akl, ctx).status).toBe('near');
    expect(evaluate(ncea([18, 10, 8], 120), akl, ctx).status).toBe('no');
  });
});

describe('a maths threshold that depends on the course and level (Aalto Data Science)', () => {
  const file = join(__dirname, '../../data/programs/fi/aalto/data-science.yaml');
  const aalto = parse(readFileSync(file, 'utf8')) as Program;
  const ib = (subject: string, level: 'HL' | 'SL', grade: string): Profile => ({ qualification: 'ib', core: 1, subjects: [{ subject, level, grade }] });
  it('accepts AA at either level or AI at HL, at 6', () => {
    expect(evaluate(ib('ib.math-aa', 'SL', '6'), aalto, ctx).status).toBe('eligible');
    expect(evaluate(ib('ib.math-ai', 'HL', '6'), aalto, ctx).status).toBe('eligible');
    expect(evaluate(ib('ib.math-ai', 'SL', '7'), aalto, ctx).status).toBe('near');
    expect(evaluate(ib('ib.math-aa', 'HL', '5'), aalto, ctx).status).toBe('near');
  });
});

describe('AP exams that only strengthen an application never block it (Khalifa University)', () => {
  const file = join(__dirname, '../../data/programs/ae/ku/computer-science.yaml');
  const ku = parse(readFileSync(file, 'utf8')) as Program;
  it('leaves a US applicant without APs to check, with the APs as advice', () => {
    const r = evaluate({ qualification: 'ap', subjects: [] }, ku, ctx);
    expect(r.status).toBe('check');
    expect(r.gaps).toHaveLength(0);
    expect(r.advisories.length).toBe(2);
  });
  it('asks CBSE students for 80% in Mathematics and a science', () => {
    const cbse = (m: number, s: number): Profile => ({ qualification: 'cbse', subjects: [{ subject: 'cbse.mathematics', grade: String(m) }, { subject: 'cbse.chemistry', grade: String(s) }] });
    expect(evaluate(cbse(85, 81), ku, ctx).status).toBe('check');
    expect(evaluate(cbse(85, 78), ku, ctx).status).toBe('near');
  });
});

describe('Danish subject levels read from IB levels, with supplementary courses as the other route (DTU)', () => {
  const file = join(__dirname, '../../data/programs/dk/dtu/general-engineering.yaml');
  const dtu = parse(readFileSync(file, 'utf8')) as Program;
  const six = (mathLevel: 'HL' | 'SL'): Profile => ({
    qualification: 'ib',
    core: 2,
    subjects: [['math-aa', mathLevel], ['physics', 'SL'], ['chemistry', 'HL'], ['english-b', 'SL'], ['economics', 'HL'], ['history', 'HL']].map(([s, level]) => ({ subject: `ib.${s}`, level: level as 'HL' | 'SL', grade: '5' })),
  });
  it('meets it directly with HL Maths, and needs a supplementary course with SL Maths', () => {
    const hl = evaluate(six('HL'), dtu, ctx);
    expect(hl.status).toBe('eligible');
    const sl = evaluate(six('SL'), dtu, ctx);
    expect(sl.status).toBe('check');
    expect(sl.route).toMatch(/supplementary/);
  });
});

describe('test scores that replace an entrance exam (TTPU Software Engineering)', () => {
  const file = join(__dirname, '../../data/programs/uz/ttpu/software-engineering.yaml');
  const ttpu = parse(readFileSync(file, 'utf8')) as Program;
  const uz = (measures: Record<string, number>): Profile => ({ qualification: 'attestat-uz', subjects: [], measures });
  it('admits on an SAT of 1100 or IELTS 5.5, and otherwise points to the exam', () => {
    expect(evaluate(uz({ sat: 1150 }), ttpu, ctx).route).toBeUndefined();
    expect(evaluate(uz({ ielts: 6 }), ttpu, ctx).route).toMatch(/IELTS/);
    const none = evaluate(uz({ sat: 900 }), ttpu, ctx);
    expect(none.status).toBe('check');
    expect(none.route).toMatch(/entrance exam/);
  });
});

describe('subjects taken at any level, with the rest left to a file review (AUTh Clean Energy)', () => {
  const file = join(__dirname, '../../data/programs/gr/auth/clean-energy.yaml');
  const auth = parse(readFileSync(file, 'utf8')) as Program;
  const ib = (names: string[]): Profile => ({
    qualification: 'ib',
    core: 1,
    subjects: names.map((s, i) => ({ subject: `ib.${s}`, level: i < 3 ? 'HL' : 'SL', grade: '4' })),
  });
  it('needs Maths, Physics and Chemistry at any level, and never decides the interview', () => {
    const all = evaluate(ib(['physics', 'chemistry', 'economics', 'math-aa', 'english-b', 'history']), auth, ctx);
    expect(all.status).toBe('check');
    expect(all.gaps).toHaveLength(0);
    const noChem = evaluate(ib(['physics', 'biology', 'economics', 'math-ai', 'english-b', 'history']), auth, ctx);
    expect(noChem.status).toBe('near');
    expect(noChem.gaps).toHaveLength(1);
  });
});

describe('a standing floor the university raises each semester (SVU FinTech)', () => {
  const file = join(__dirname, '../../data/programs/sy/svu/fintech-business-analytics.yaml');
  const svu = parse(readFileSync(file, 'utf8')) as Program;
  const sy = (average: number): Profile => ({ qualification: 'syrian-secondary', subjects: [], measures: { average } });
  it('checks the 60% floor and leaves the semester minimum to the student', () => {
    const mid = evaluate(sy(65), svu, ctx);
    expect(mid.status).toBe('check');
    expect(mid.gaps).toHaveLength(0);
    expect(evaluate(sy(59), svu, ctx).status).toBe('near');
    expect(evaluate(sy(50), svu, ctx).status).toBe('no');
  });
});

describe('a weighted average that mixes an entered overall average with a subject mark (ESI Sidi Bel Abbès)', () => {
  const file = join(__dirname, '../../data/programs/dz/esi-sba/computer-science.yaml');
  const esi = parse(readFileSync(file, 'utf8')) as Program;
  const dz = (moyenne: number, maths?: number): Profile => ({
    qualification: 'bac-dz',
    subjects: maths === undefined ? [] : [{ subject: 'dz.mathematiques', grade: String(maths) }],
    measures: { moyenne },
  });
  it('works out (2 × average + Maths) / 3 against 17', () => {
    const w = esi.requirements['bac-dz']!.rules.weighted![0];
    expect(weightedScore(quals['bac-dz'], w, dz(16.5, 18)).score).toBe(17);
    const met = evaluate(dz(16.5, 18), esi, ctx);
    expect(met.status).toBe('check');
    expect(met.gaps).toHaveLength(0);
    expect(evaluate(dz(16.5, 17), esi, ctx).status).toBe('near');
    expect(evaluate(dz(16, 17), esi, ctx).status).toBe('no');
  });
  it('counts a missing Maths mark as 0', () => {
    const { score, empty } = weightedScore(quals['bac-dz'], esi.requirements['bac-dz']!.rules.weighted![0], dz(18));
    expect(score).toBe(12);
    expect(empty).toEqual(['Mathematics']);
  });
});

describe('validating weighted parts read from a measure', () => {
  const file = join(__dirname, '../../data/programs/dz/esi-sba/computer-science.yaml');
  const esi = parse(readFileSync(file, 'utf8')) as Program;
  const ids = new Set(quals['bac-dz'].subjects.map((s) => s.id));
  const opts = { quals, subjectIds: ids, today: '2027-01-01' };
  it('accepts a known measure and rejects an unknown one, or a measure mixed with subjects', () => {
    expect(validateProgram(esi, opts)).toEqual([]);
    const unknown = structuredClone(esi) as any;
    unknown.requirements['bac-dz'].rules.weighted[0].parts[0].options = [{ measure: 'gpa' }];
    expect(validateProgram(unknown, opts).join()).toMatch(/unknown Bac \(DZ\) measure "gpa"/);
    const mixed = structuredClone(esi) as any;
    mixed.requirements['bac-dz'].rules.weighted[0].parts[0].options = [{ measure: 'moyenne', subject: ['dz.mathematiques'] }];
    expect(validateProgram(mixed, opts).join()).toMatch(/either a measure or subjects/);
  });
});
