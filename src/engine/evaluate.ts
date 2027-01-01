/**
 * The "Can I apply?" engine. Pure functions: a profile and a list of program
 * records in, a verdict with reasons out. No network, no storage.
 *
 * Verdicts (see Status in types.ts): eligible, check, near, no, unknown.
 *
 * Grades are compared only inside one qualification system, using the scale
 * that system's definition declares. Nothing is converted between systems.
 * Meeting the minimum is not a prediction of an offer; the UI always links to
 * the university's own page.
 */
import { MESSAGES, type Lang, type Messages } from './messages';
import type { Evaluation, Gap, Measure, PointsCompute, Profile, ProfileSubject, Program, Qualification, QualificationDef, QualificationRequirement, RuleSet, Scale, Subject, SubjectRule, WeightedRule } from './types';

export interface Ctx {
  quals: Record<Qualification, QualificationDef>;
  name: (id: string) => string;
  lang?: Lang;
}

/** Decimal results (2.2 vs 2.0) are compared with a little slack for floating point. */
const EPS = 1e-9;

const msg = (c: Ctx): Messages => MESSAGES[c.lang ?? 'en'];

/* ---------- Scales ---------- */

/** A comparable number for a grade: higher always means better. NaN if the grade isn't on the scale. */
export function scaleValue(s: Scale, g: string | number | undefined): number {
  if (g === undefined || g === null || g === '') return NaN;
  if (s.type === 'ordinal') {
    const t = String(g).trim().toUpperCase().replace('STAR', '*');
    const i = s.values.findIndex((v) => v.toUpperCase() === t);
    return i < 0 ? NaN : i;
  }
  const n = typeof g === 'number' ? g : Number(String(g).trim().replace(',', '.').replace(/%$/, ''));
  if (!Number.isFinite(n) || n < s.min || n > s.max) return NaN;
  return s.better === 'lower' ? -n : n;
}

/** How far apart two grades can be and still count as a small gap. */
export function nearWithin(s: Scale): number {
  if (s.near !== undefined) return s.near;
  if (s.type === 'ordinal') return 1;
  return Math.max(s.step, Math.round(((s.max - s.min) * 0.03) / s.step) * s.step);
}

export function isGrade(s: Scale, g: string | number): boolean {
  return !Number.isNaN(scaleValue(s, g));
}

/** Grades a picker should offer, strongest first. */
export function gradeOptions(s: Scale): string[] {
  if (s.type === 'ordinal') return s.display ? [...s.display] : [...s.values].reverse();
  const out: string[] = [];
  const dp = decimals(s.step);
  for (let v = s.max; v >= s.min - 1e-9; v -= s.step) out.push(v.toFixed(dp));
  return s.better === 'lower' ? out.reverse() : out;
}

const decimals = (step: number) => (String(step).split('.')[1] ?? '').length;

export function fmtValue(s: Scale, v: number | string): string {
  if (s.type === 'ordinal') return String(v);
  const n = Number(v);
  return `${n.toFixed(decimals(s.step))}${s.unit ?? ''}`;
}

/* ---------- Overall results ---------- */

export function ibTotal(p: Profile): number {
  const grades = p.subjects.map((s) => Number(s.grade) || 0).sort((a, b) => b - a).slice(0, 6);
  return grades.reduce((a, b) => a + b, 0) + Math.min(3, Math.max(0, p.core ?? 0));
}

/** The value of an overall result for this profile, or undefined if it can't be worked out. */
export function measureValue(def: QualificationDef, m: Measure, p: Profile): number | undefined {
  if (m.compute?.kind === 'ib-total') return ibTotal(p);
  if (m.compute?.kind === 'ib-subjects') return ibTotal({ ...p, core: 0 });
  if (m.compute?.kind === 'percent-of') {
    const v = p.measures?.[m.compute.value];
    const max = p.measures?.[m.compute.max];
    return typeof v === 'number' && typeof max === 'number' && max > 0 && v <= max ? Math.round((v / max) * 1000) / 10 : undefined;
  }
  if (m.compute?.kind === 'mean-best' || m.compute?.kind === 'mean-all') {
    const nums = p.subjects.map((s) => Number(s.grade)).filter((n) => Number.isFinite(n));
    const n = m.compute.kind === 'mean-best' ? m.compute.n : nums.length;
    if (!nums.length || nums.length < n) return undefined;
    const best = nums.sort((a, b) => (def.grade.type === 'number' && def.grade.better === 'lower' ? a - b : b - a)).slice(0, n);
    return Math.round((best.reduce((a, b) => a + b, 0) / n) * 100) / 100;
  }
  if (m.compute?.kind === 'points') return pointsScore(m.compute, p);
  const v = p.measures?.[m.id];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/** A published points score (e.g. an APS). Undefined until every subject it must count is entered. */
export function pointsScore(c: PointsCompute, p: Profile): number | undefined {
  const table = c.table;
  const pointsFor = (id: string, grade: string | number) => {
    if (table) {
      const g = String(grade);
      return (table[g] ?? 0) + (c.bonus && c.bonus.subjects.includes(id) && c.bonus.grades?.includes(g) ? c.bonus.add : 0);
    }
    const mark = Number(grade);
    const bands = c.own?.find((o) => o.subjects.includes(id))?.bands ?? c.bands ?? [];
    const base = bands.find(([min]) => mark >= min)?.[1] ?? 0;
    return base + (c.bonus && c.bonus.subjects.includes(id) && c.bonus.min !== undefined && mark >= c.bonus.min ? c.bonus.add : 0);
  };
  const scored = p.subjects
    .filter((s) => (table ? String(s.grade ?? '') in table : Number.isFinite(Number(s.grade)) && String(s.grade ?? '') !== ''))
    .map((s) => ({ id: s.subject, pts: pointsFor(s.subject, s.grade) }));
  const used = new Set<number>();
  let total = 0;
  for (const group of c.always ?? []) {
    let pick = -1;
    scored.forEach((s, i) => {
      if (!used.has(i) && group.includes(s.id) && (pick < 0 || s.pts > scored[pick].pts)) pick = i;
    });
    if (pick < 0) return undefined;
    used.add(pick);
    total += scored[pick].pts;
  }
  const rest = scored.filter((_, i) => !used.has(i)).sort((a, b) => b.pts - a.pts);
  const need = c.best - used.size;
  if (rest.length < need) return undefined;
  return total + rest.slice(0, Math.max(0, need)).reduce((a, s) => a + s.pts, 0);
}

/* ---------- Rules ---------- */

function levelOk(rule: SubjectRule, s: ProfileSubject) {
  if (!rule.level) return true;
  if (rule.level === 'HL') return s.level === 'HL';
  return s.level === 'HL' || s.level === 'SL';
}

function nameList(ids: string[], c: Ctx) {
  const names = [...new Set(ids.map(c.name))];
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} ${msg(c).or} ${names.at(-1)}`;
}

const joinGrades = (def: QualificationDef, gs: (string | number)[]) =>
  def.grade.type === 'ordinal' && def.grade.values.every((v) => /^[A-Za-z0-9][*+]?$/.test(v)) && def.id !== 'ap' ? gs.join('') : gs.map((g) => fmtValue(def.grade, g)).join(', ');

function checkSubject(def: QualificationDef, p: Profile, rule: SubjectRule, c: Ctx): { ok: boolean; gap?: Gap; met?: string } {
  if (rule.or?.length) {
    // Any one of the level-and-grade pairs will do: met by the first that holds, else the smallest gap.
    const tries = [{ ...rule, or: undefined }, ...rule.or.map((o) => ({ ...rule, level: o.level, min: o.min, or: undefined }))].map((r) => checkSubject(def, p, r, c));
    const hit = tries.find((t) => t.ok);
    if (hit) return hit;
    const ruleText = tries.map((t) => t.gap!.rule).join(` ${msg(c).or} `);
    const gap = tries.map((t) => t.gap!).find((g) => g.size === 'small') ?? tries[0].gap!;
    return { ok: false, gap: { ...gap, rule: ruleText } };
  }
  const m = msg(c);
  const label = nameList(rule.subject, c);
  const lvl = def.levels && rule.level ? (rule.level === 'HL' ? m.atHL : m.atSLHL) : '';
  const grade = rule.min !== undefined ? m.gradeMin(fmtValue(def.grade, rule.min)) : '';
  const ruleText = `${label}${lvl}${grade}`;
  const takes = p.subjects.filter((s) => rule.subject.includes(s.subject));
  if (!takes.length) return { ok: false, gap: { kind: 'subject', rule: ruleText, why: m.notTaken(label), fix: m.add(`${label}${lvl}`), size: 'small' } };
  const atLevel = takes.filter((s) => levelOk(rule, s));
  if (!atLevel.length) return { ok: false, gap: { kind: 'subject', rule: ruleText, why: m.atSL(c.name(takes[0].subject)), fix: m.takeHL(c.name(takes[0].subject)), size: 'small' } };
  if (rule.min !== undefined) {
    const v = (g: string | number) => scaleValue(def.grade, g);
    const graded = atLevel.filter((s) => !Number.isNaN(v(s.grade)));
    if (!graded.length) return { ok: false, gap: { kind: 'subject', rule: ruleText, why: m.enterGrade(c.name(atLevel[0].subject)), size: 'small' } };
    const best = graded.reduce((a, b) => (v(b.grade) > v(a.grade) ? b : a));
    const short = v(rule.min) - v(best.grade);
    if (!(short <= EPS))
      return {
        ok: false,
        gap: { kind: 'subject', rule: ruleText, why: m.yourGrade(c.name(best.subject), fmtValue(def.grade, best.grade)), fix: m.raise(c.name(best.subject), fmtValue(def.grade, rule.min)), size: short <= nearWithin(def.grade) + EPS ? 'small' : 'large' },
      };
  }
  return { ok: true, met: ruleText };
}

function sortedGrades(def: QualificationDef, xs: (string | number)[]) {
  return [...xs].filter((g) => isGrade(def.grade, g)).sort((a, b) => scaleValue(def.grade, b) - scaleValue(def.grade, a));
}

/** A weighted score (0-100 on the formulas we hold) and the parts nothing in the profile fills. */
export function weightedScore(def: QualificationDef, w: WeightedRule, p: Profile): { score: number; empty: string[] } {
  const empty: string[] = [];
  let score = 0;
  for (const part of w.parts) {
    let best: number | undefined;
    for (const o of part.options) {
      if (o.measure) {
        const m = p.measures?.[o.measure];
        if (typeof m === 'number' && Number.isFinite(m)) {
          const v = m * (o.factor ?? 1);
          if (best === undefined || v > best) best = v;
        }
        continue;
      }
      for (const s of p.subjects) {
        if (!o.subject) continue;
        if (!(o.subject.includes('*') || o.subject.includes(s.subject))) continue;
        if (o.level && (s.level ?? 'SL') !== o.level) continue;
        if (!isGrade(def.grade, s.grade)) continue;
        const raw = w.table ? w.table[String(s.grade)] ?? 0 : Number(s.grade);
        const v = raw * (o.factor ?? 1);
        if (best === undefined || v > best) best = v;
      }
    }
    if (best === undefined) empty.push(part.label);
    else score += (best * part.weight) / 100;
  }
  return { score: Math.round(score * 100) / 100, empty };
}

/** Total shortfall when comparing best grades to required grades pairwise; 0 means met. */
function shortfall(def: QualificationDef, have: (string | number)[], need: (string | number)[]): number {
  const h = sortedGrades(def, have);
  const big = def.grade.type === 'ordinal' ? def.grade.values.length : def.grade.max - def.grade.min;
  return sortedGrades(def, need).reduce<number>((sum, g, i) => sum + Math.max(0, scaleValue(def.grade, g) - (h[i] === undefined ? scaleValue(def.grade, g) - big : scaleValue(def.grade, h[i]))), 0);
}

function measureDef(def: QualificationDef, id: string): Measure | undefined {
  if (id === 'total' && def.id === 'ib') return def.measures?.find((m) => m.id === 'total') ?? { id: 'total', name: 'IB total', scale: { type: 'number', min: 0, max: 45, step: 1 }, compute: { kind: 'ib-total' } };
  return def.measures?.find((m) => m.id === id);
}

export function measureName(m: Measure, c: Ctx) {
  return c.lang === 'es' && m.name_es ? m.name_es : m.name;
}

export function checkRules(def: QualificationDef, p: Profile, r: RuleSet, c: Ctx) {
  const m = msg(c);
  const gaps: Gap[] = [];
  const met: string[] = [];
  const advisories: string[] = [];
  const unchecked: string[] = [...(r.check ?? [])];
  const hl = p.subjects.filter((s) => s.level === 'HL').map((s) => s.grade);

  if (r.total !== undefined) {
    const t = ibTotal(p);
    const rule = m.totalRule(r.total);
    if (t >= r.total) met.push(rule);
    else gaps.push({ kind: 'total', rule, why: m.totalWhy(t, p.subjects.length < 6), fix: m.morePoints(r.total - t), size: r.total - t <= 2 ? 'small' : 'large' });
  }
  for (const mr of r.measures ?? []) {
    const md = measureDef(def, mr.measure);
    if (!md) continue;
    const name = measureName(md, c);
    const lower = md.scale.better === 'lower';
    const rule = m.measureRule(name, fmtValue(md.scale, mr.min), lower);
    const v = measureValue(def, md, p);
    if (v === undefined) {
      gaps.push({ kind: 'missing', rule, why: m.measureMissing(name), size: 'small' });
      continue;
    }
    const short = scaleValue(md.scale, mr.min) - scaleValue(md.scale, v);
    if (short <= EPS) met.push(rule);
    else gaps.push({ kind: 'measure', rule, why: m.measureWhy(name, fmtValue(md.scale, v)), fix: m.measureFix(name, fmtValue(md.scale, mr.min)), size: short <= nearWithin(md.scale) + EPS ? 'small' : 'large' });
  }
  if (r.hl_grades) {
    const rule = m.hlRule(r.hl_grades.join(''));
    const miss = shortfall(def, hl, r.hl_grades);
    if (miss === 0) met.push(rule);
    else gaps.push({ kind: 'hl_grades', rule, why: hl.length ? m.hlWhy(sortedGrades(def, hl).slice(0, r.hl_grades.length).join('')) : m.noHL, size: miss <= 1 ? 'small' : 'large' });
  }
  if (r.hl_sum) {
    const best = sortedGrades(def, hl).slice(0, r.hl_sum.count).reduce<number>((a, g) => a + Number(g), 0);
    const rule = m.hlSumRule(r.hl_sum.min, r.hl_sum.count);
    if (best >= r.hl_sum.min) met.push(rule);
    else gaps.push({ kind: 'hl_sum', rule, why: m.hlSumWhy(r.hl_sum.count, best), fix: m.moreHL(r.hl_sum.min - best), size: r.hl_sum.min - best <= 1 ? 'small' : 'large' });
  }
  if (r.hl_floor) {
    const low = hl.filter((g) => scaleValue(def.grade, g) < scaleValue(def.grade, r.hl_floor));
    const rule = m.hlFloorRule(r.hl_floor);
    if (!low.length) met.push(rule);
    else {
      const worst = sortedGrades(def, low).at(-1)!;
      gaps.push({ kind: 'hl_floor', rule, why: m.hlFloorWhy(String(worst)), size: low.length === 1 && scaleValue(def.grade, r.hl_floor) - scaleValue(def.grade, worst) === 1 ? 'small' : 'large' });
    }
  }
  if (r.grades) {
    const all = p.subjects.map((s) => s.grade);
    const rule = joinGrades(def, r.grades);
    const miss = shortfall(def, all, r.grades);
    if (miss === 0) met.push(rule);
    else gaps.push({ kind: 'grades', rule, why: all.length ? m.gradesWhy(joinGrades(def, sortedGrades(def, all).slice(0, r.grades.length))) : m.noGrades, size: miss <= nearWithin(def.grade) ? 'small' : 'large' });
  }
  if (r.count) {
    const min = r.count.min;
    const n = p.subjects.filter((s) => scaleValue(def.grade, s.grade) >= scaleValue(def.grade, min)).length;
    const rule = m.countRule(r.count.n, fmtValue(def.grade, min));
    if (n >= r.count.n) met.push(rule);
    else gaps.push({ kind: 'count', rule, why: m.countWhy(n), fix: r.count.n - n === 1 ? m.oneMore(fmtValue(def.grade, min)) : undefined, size: r.count.n - n === 1 ? 'small' : 'large' });
  }
  for (const mo of r.mean_of ?? []) {
    const names = mo.slots.map((slot) => nameList(slot, c));
    const rule = m.meanRule(mo.label ?? names.join(', '), fmtValue(def.grade, mo.min));
    const picked = mo.slots.map((slot) => {
      const vals = p.subjects.filter((s) => slot.includes(s.subject)).map((s) => Number(s.grade)).filter((n) => Number.isFinite(n));
      return vals.length ? Math.max(...vals) : undefined;
    });
    const missing = mo.slots.filter((_, i) => picked[i] === undefined);
    if (missing.length) {
      gaps.push({ kind: 'mean', rule, why: m.notTaken(missing.map((sl) => nameList(sl, c)).join(', ')), fix: missing.length === 1 ? m.add(nameList(missing[0], c)) : undefined, size: missing.length === 1 ? 'small' : 'large' });
      continue;
    }
    const mean = Math.round(((picked as number[]).reduce((a, b) => a + b, 0) / picked.length) * 100) / 100;
    const short = scaleValue(def.grade, mo.min) - scaleValue(def.grade, mean);
    if (short <= EPS) met.push(rule);
    else gaps.push({ kind: 'mean', rule, why: m.meanWhy(fmtValue(def.grade, mean)), fix: m.meanFix(fmtValue(def.grade, mo.min)), size: short <= nearWithin(def.grade) + EPS ? 'small' : 'large' });
  }
  for (const w of r.weighted ?? []) {
    const rule = m.weightedRule(w.label, String(w.min));
    const { score, empty } = weightedScore(def, w, p);
    const shown = score.toFixed(2).replace(/\.?0+$/, '');
    const short = w.min - score;
    if (short <= EPS) met.push(m.weightedMet(rule, shown));
    else gaps.push({ kind: 'weighted', rule, why: m.weightedWhy(shown, empty.join('; ')), fix: m.weightedFix(String(w.min)), size: short <= (w.near ?? 3) + EPS ? 'small' : 'large' });
  }
  for (const pc of r.past_cutoffs ?? []) {
    const md = measureDef(def, pc.measure);
    if (!md) continue;
    const v = measureValue(def, md, p);
    const above = v !== undefined && scaleValue(md.scale, pc.value) - scaleValue(md.scale, v) <= EPS;
    unchecked.push(m.pastCutoff(measureName(md, c), fmtValue(md.scale, pc.value), pc.year, v === undefined ? undefined : fmtValue(md.scale, v), above));
  }
  for (const s of r.subjects ?? []) {
    const res = checkSubject(def, p, s, c);
    if (s.advisory) {
      if (!res.ok) advisories.push(`${res.gap!.rule}${s.note ? ` (${s.note})` : ''}`);
      continue;
    }
    if (res.ok) met.push(res.met!);
    else gaps.push(res.gap!);
  }
  return { gaps, met, advisories, unchecked };
}

/** The requirement that applies to this profile at this program, and whether it is the course's own. */
export function requirementFor(program: Program, q: Qualification): { req?: QualificationRequirement; basis?: 'program' | 'institution' } {
  if (program.requirements[q]) return { req: program.requirements[q], basis: 'program' };
  if (program.minimums?.[q]) return { req: program.minimums[q], basis: 'institution' };
  return {};
}

export function evaluate(p: Profile, program: Program, c: Ctx): Evaluation {
  const def = c.quals[p.qualification];
  const { req, basis } = requirementFor(program, p.qualification);
  if (!req || !def) return { program, status: 'unknown', gaps: [], met: [], advisories: [], unchecked: [] };
  if (req.accepted === false) {
    return { program, status: 'no', gaps: [{ kind: 'missing', rule: msg(c).notAcceptedRule(def.short), why: req.summary, size: 'large' }], met: [], advisories: [], unchecked: [], requirement: req, basis };
  }
  const routes = [{ label: undefined as string | undefined, rules: req.rules }, ...(req.alternatives ?? []).map((a) => ({ label: a.label as string | undefined, rules: a.rules }))];
  const results = routes.map((rt) => ({ route: rt.label, ...checkRules(def, p, rt.rules, c) }));
  const best = results.reduce((a, b) => (b.gaps.length < a.gaps.length || (b.gaps.length === a.gaps.length && b.unchecked.length < a.unchecked.length) ? b : a));
  const unchecked = basis === 'institution' ? [...best.unchecked, msg(c).institutionOnly] : best.unchecked;
  // "One gap away" means one realistic change: one subject, one grade step, a point or two.
  const status = best.gaps.length === 0 ? (unchecked.length ? 'check' : 'eligible') : best.gaps.length === 1 && best.gaps[0].size === 'small' ? 'near' : 'no';
  return { program, status, gaps: best.gaps, met: best.met, advisories: best.advisories, unchecked, route: best.route, requirement: req, basis };
}

export const STATUS_ORDER = { eligible: 0, check: 1, near: 2, no: 3, unknown: 4 } as const;

export function evaluateAll(p: Profile, programs: Program[], c: Ctx): Evaluation[] {
  return programs
    .map((pr) => evaluate(p, pr, c))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.gaps.length - b.gaps.length || a.program.university.localeCompare(b.program.university) || a.program.program.localeCompare(b.program.program));
}

/* ---------- Planning: "If I add Chemistry, which programs open up?" ---------- */

export interface WhatIf {
  change: ProfileSubject;
  opens: Evaluation[];
  closer: Evaluation[];
}

const RANK = { eligible: 4, check: 3, near: 2, no: 1, unknown: 0 };
const opened = (s: string) => s === 'eligible' || s === 'check';

export function applyChange(p: Profile, change: ProfileSubject): Profile {
  const existing = p.subjects.findIndex((s) => s.subject === change.subject);
  const subjects = existing >= 0 ? p.subjects.map((s, i) => (i === existing ? change : s)) : [...p.subjects, change];
  return { ...p, subjects };
}

export function whatIf(p: Profile, programs: Program[], change: ProfileSubject, c: Ctx, before?: Map<string, Evaluation>): WhatIf {
  const was = before ?? new Map(programs.map((pr) => [pr.id, evaluate(p, pr, c)]));
  const next = applyChange(p, change);
  const opens: Evaluation[] = [];
  const closer: Evaluation[] = [];
  for (const pr of programs) {
    const a = was.get(pr.id)!;
    if (a.status === 'unknown' || opened(a.status)) continue;
    const b = evaluate(next, pr, c);
    if (opened(b.status)) opens.push(b);
    else if (RANK[b.status] > RANK[a.status] || (b.status === a.status && b.gaps.length < a.gaps.length)) closer.push(b);
  }
  return { change, opens, closer };
}

/** Try every subject the student doesn't take, at an assumed grade, and rank by programs opened. */
export function suggestions(p: Profile, programs: Program[], catalog: Subject[], assume: { grade: string; level?: 'HL' | 'SL' }, c: Ctx): WhatIf[] {
  const def = c.quals[p.qualification];
  if (!def) return [];
  const before = new Map(programs.map((pr) => [pr.id, evaluate(p, pr, c)]));
  // Only programs that are not already open and have data for this qualification can change.
  const live = programs.filter((pr) => {
    const s = before.get(pr.id)!.status;
    return s === 'near' || s === 'no';
  });
  if (!live.length) return [];
  const taken = new Set(p.subjects.map((s) => s.subject));
  // Only subjects some live program actually mentions can change a verdict.
  const mentioned = new Set(live.flatMap((pr) => { const r = requirementFor(pr, p.qualification).req; return r ? [r.rules, ...(r.alternatives ?? []).map((a) => a.rules)].flatMap((x) => [...(x.subjects ?? []).flatMap((s) => s.subject), ...(x.mean_of ?? []).flatMap((mo) => mo.slots.flat()), ...(x.weighted ?? []).flatMap((w) => w.parts.flatMap((pt) => pt.options.flatMap((o) => o.subject ?? [])))]) : []; }));
  const levelled = !!def.levels;
  const candidates = catalog.filter((s) => s.qualification === p.qualification && !taken.has(s.id) && mentioned.has(s.id));
  const v = (g: string) => scaleValue(def.grade, g);
  const upgrades: ProfileSubject[] = p.subjects
    .filter((s) => (levelled && s.level === 'SL') || v(s.grade) < v(assume.grade))
    .map((s) => ({ ...s, level: levelled ? 'HL' : s.level, grade: v(s.grade) < v(assume.grade) ? assume.grade : s.grade }));
  const changes: ProfileSubject[] = [...candidates.map((x) => ({ subject: x.id, grade: assume.grade, level: levelled ? assume.level ?? 'HL' : undefined })), ...upgrades];
  return changes
    .map((ch) => whatIf(p, live, ch, c, before))
    .filter((w) => w.opens.length || w.closer.length)
    .sort((a, b) => b.opens.length - a.opens.length || b.closer.length - a.closer.length);
}

/* ---------- Subject matching for cohort CSVs ---------- */

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

export function findSubject(catalog: Subject[], q: Qualification, text: string): Subject | undefined {
  const t = fold(text);
  const pool = catalog.filter((s) => s.qualification === q);
  return (
    pool.find((s) => s.id.toLowerCase() === t) ??
    pool.find((s) => fold(s.name) === t) ??
    pool.find((s) => (s.aliases ?? []).some((a) => fold(a) === t))
  );
}

/**
 * Parse one cohort cell such as "Maths AA HL 7; Physics HL 6" (IB), "Mathematics A*; Physics A"
 * (A-level), "Calculus BC 5" (AP) or "Mathematics 95; Physics 91" (CBSE).
 */
export function parseSubjects(catalog: Subject[], def: QualificationDef, cell: string): { subjects: ProfileSubject[]; unknown: string[]; why: ('subject' | 'grade')[] } {
  const subjects: ProfileSubject[] = [];
  const unknown: string[] = [];
  const why: ('subject' | 'grade')[] = [];
  for (const part of cell.split(/[;|\n]/).map((x) => x.trim()).filter(Boolean)) {
    const words = part.split(/\s+/);
    const grade = words.pop() ?? '';
    let level: 'HL' | 'SL' | undefined;
    if (def.levels && words.length && /^(HL|SL)$/i.test(words.at(-1)!)) level = words.pop()!.toUpperCase() as 'HL' | 'SL';
    const subj = words.length ? findSubject(catalog, def.id, words.join(' ')) : undefined;
    if (!subj || !isGrade(def.grade, grade)) {
      unknown.push(part);
      why.push(subj ? 'grade' : 'subject');
      continue;
    }
    const g = def.grade.type === 'ordinal' ? def.grade.values[scaleValue(def.grade, grade)] : String(Number(grade.replace(',', '.').replace(/%$/, '')));
    subjects.push({ subject: subj.id, level: def.levels ? level ?? 'SL' : undefined, grade: g });
  }
  return { subjects, unknown, why };
}
