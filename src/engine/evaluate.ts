/**
 * The "Can I apply?" engine. Pure functions: a profile and a list of program
 * records in, a verdict with reasons out. No network, no storage.
 *
 * Verdicts:
 *   eligible  every hard rule is met (by the standard offer or an alternative route)
 *   near      exactly one rule is not met: "one gap away"
 *   no        two or more rules are not met
 *   unknown   the dataset has no requirement for this qualification at this program
 *
 * Meeting the minimum is not a prediction of an offer. The UI always links to
 * the university's own page.
 */
import type { Evaluation, Gap, Profile, ProfileSubject, Program, Qualification, RuleSet, Subject, SubjectRule } from './types';

export const GRADE_SCALES: Record<Qualification, string[]> = {
  ib: ['1', '2', '3', '4', '5', '6', '7'],
  'a-level': ['E', 'D', 'C', 'B', 'A', 'A*'],
  ap: ['1', '2', '3', '4', '5'],
};

export const QUALIFICATION_NAMES: Record<Qualification, string> = {
  ib: 'IB Diploma',
  'a-level': 'A-levels',
  ap: 'Advanced Placement (AP)',
};

export function gradeValue(q: Qualification, g: string | undefined): number {
  if (g === undefined) return -1;
  return GRADE_SCALES[q].indexOf(String(g).trim().toUpperCase().replace('STAR', '*'));
}

export function ibTotal(p: Profile): number {
  const grades = p.subjects.map((s) => Number(s.grade) || 0).sort((a, b) => b - a).slice(0, 6);
  return grades.reduce((a, b) => a + b, 0) + Math.min(3, Math.max(0, p.core ?? 0));
}

type Names = (id: string) => string;

function levelOk(rule: SubjectRule, s: ProfileSubject) {
  if (!rule.level) return true;
  if (rule.level === 'HL') return s.level === 'HL';
  return s.level === 'HL' || s.level === 'SL';
}

function nameList(ids: string[], name: Names) {
  const names = [...new Set(ids.map(name))];
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;
}

function checkSubject(q: Qualification, p: Profile, rule: SubjectRule, name: Names): { ok: boolean; gap?: Gap; met?: string } {
  const label = nameList(rule.subject, name);
  const lvl = q === 'ib' && rule.level ? ` at ${rule.level === 'HL' ? 'Higher Level' : 'SL or HL'}` : '';
  const grade = rule.min ? `, grade ${rule.min}+` : '';
  const ruleText = `${label}${lvl}${grade}`;
  const takes = p.subjects.filter((s) => rule.subject.includes(s.subject));
  if (!takes.length) return { ok: false, gap: { kind: 'subject', rule: ruleText, why: `You don't take ${label}.`, fix: `Add ${label}${lvl}`, size: 'small' } };
  const atLevel = takes.filter((s) => levelOk(rule, s));
  if (!atLevel.length) return { ok: false, gap: { kind: 'subject', rule: ruleText, why: `You take ${name(takes[0].subject)} at SL.`, fix: `Take ${name(takes[0].subject)} at HL`, size: 'small' } };
  if (rule.min) {
    const best = atLevel.reduce((a, b) => (gradeValue(q, b.grade) > gradeValue(q, a.grade) ? b : a));
    if (gradeValue(q, best.grade) < gradeValue(q, rule.min))
      return { ok: false, gap: { kind: 'subject', rule: ruleText, why: `Your ${name(best.subject)} grade is ${best.grade}.`, fix: `Raise ${name(best.subject)} to ${rule.min}`, size: gradeValue(q, rule.min) - gradeValue(q, best.grade) <= 1 ? 'small' : 'large' } };
  }
  return { ok: true, met: ruleText };
}

function pairwise(q: Qualification, have: string[], need: string[]): boolean {
  const h = [...have].sort((a, b) => gradeValue(q, b) - gradeValue(q, a));
  const n = [...need].sort((a, b) => gradeValue(q, b) - gradeValue(q, a));
  return n.every((g, i) => h[i] !== undefined && gradeValue(q, h[i]) >= gradeValue(q, g));
}

/** Total grade steps missing when comparing best grades to required grades pairwise. */
function shortfall(q: Qualification, have: string[], need: string[]): number {
  const h = sortedGrades(q, have);
  return sortedGrades(q, need).reduce((sum, g, i) => sum + Math.max(0, gradeValue(q, g) - (h[i] === undefined ? -1 : gradeValue(q, h[i]))), 0);
}

function sortedGrades(q: Qualification, xs: string[]) {
  return [...xs].sort((a, b) => gradeValue(q, b) - gradeValue(q, a));
}

export function checkRules(q: Qualification, p: Profile, r: RuleSet, name: Names) {
  const gaps: Gap[] = [];
  const met: string[] = [];
  const advisories: string[] = [];
  const hl = p.subjects.filter((s) => s.level === 'HL').map((s) => s.grade);

  if (r.total !== undefined) {
    const t = ibTotal(p);
    const rule = `${r.total} points in total`;
    if (t >= r.total) met.push(rule);
    else gaps.push({ kind: 'total', rule, why: `Your total is ${t}${p.subjects.length < 6 ? ' (fewer than six subjects entered)' : ''}.`, fix: `${r.total - t} more point${r.total - t === 1 ? '' : 's'}`, size: r.total - t <= 2 ? 'small' : 'large' });
  }
  if (r.hl_grades) {
    const rule = `${r.hl_grades.join('')} at Higher Level`;
    if (pairwise(q, hl, r.hl_grades)) met.push(rule);
    else gaps.push({ kind: 'hl_grades', rule, why: hl.length ? `Your best HL grades are ${sortedGrades(q, hl).slice(0, r.hl_grades.length).join('')}.` : 'You have no HL subjects entered.', size: shortfall(q, hl, r.hl_grades) <= 1 ? 'small' : 'large' });
  }
  if (r.hl_sum) {
    const best = sortedGrades(q, hl).slice(0, r.hl_sum.count).reduce((a, g) => a + Number(g), 0);
    const rule = `${r.hl_sum.min} points across ${r.hl_sum.count} HL subjects`;
    if (best >= r.hl_sum.min) met.push(rule);
    else gaps.push({ kind: 'hl_sum', rule, why: `Your best ${r.hl_sum.count} HL subjects add up to ${best}.`, fix: `${r.hl_sum.min - best} more HL point${r.hl_sum.min - best === 1 ? '' : 's'}`, size: r.hl_sum.min - best <= 1 ? 'small' : 'large' });
  }
  if (r.hl_floor) {
    const low = hl.filter((g) => gradeValue(q, g) < gradeValue(q, r.hl_floor));
    const rule = `No HL grade below ${r.hl_floor}`;
    if (!low.length) met.push(rule);
    else gaps.push({ kind: 'hl_floor', rule, why: `You have an HL ${sortedGrades(q, low).at(-1)}.`, size: low.length === 1 && gradeValue(q, r.hl_floor) - gradeValue(q, sortedGrades(q, low).at(-1)) === 1 ? 'small' : 'large' });
  }
  if (r.grades) {
    const all = p.subjects.map((s) => s.grade);
    const rule = q === 'a-level' ? r.grades.join('') : r.grades.join(', ');
    if (pairwise(q, all, r.grades)) met.push(rule);
    else gaps.push({ kind: 'grades', rule, why: all.length ? `Your best grades are ${sortedGrades(q, all).slice(0, r.grades.length).join(q === 'a-level' ? '' : ', ')}.` : 'No grades entered.', size: shortfall(q, all, r.grades) <= 1 ? 'small' : 'large' });
  }
  if (r.count) {
    const n = p.subjects.filter((s) => gradeValue(q, s.grade) >= gradeValue(q, r.count!.min)).length;
    const rule = `${r.count.n} subjects at ${r.count.min} or better`;
    if (n >= r.count.n) met.push(rule);
    else gaps.push({ kind: 'count', rule, why: `You have ${n}.`, fix: r.count.n - n === 1 ? `One more at ${r.count.min}` : undefined, size: r.count.n - n === 1 ? 'small' : 'large' });
  }
  for (const s of r.subjects ?? []) {
    const res = checkSubject(q, p, s, name);
    if (s.advisory) {
      if (!res.ok) advisories.push(`${res.gap!.rule}${s.note ? ` (${s.note})` : ''}`);
      continue;
    }
    if (res.ok) met.push(res.met!);
    else gaps.push(res.gap!);
  }
  return { gaps, met, advisories };
}

export function evaluate(p: Profile, program: Program, name: Names = (id) => id): Evaluation {
  const req = program.requirements[p.qualification];
  if (!req) return { program, status: 'unknown', gaps: [], met: [], advisories: [] };
  const routes = [{ label: undefined as string | undefined, rules: req.rules }, ...(req.alternatives ?? []).map((a) => ({ label: a.label as string | undefined, rules: a.rules }))];
  const results = routes.map((rt) => ({ route: rt.label, ...checkRules(p.qualification, p, rt.rules, name) }));
  const best = results.reduce((a, b) => (b.gaps.length < a.gaps.length ? b : a));
  // "One gap away" means one realistic change: one subject, one grade step, a point or two.
  const status = best.gaps.length === 0 ? 'eligible' : best.gaps.length === 1 && best.gaps[0].size === 'small' ? 'near' : 'no';
  return { program, status, gaps: best.gaps, met: best.met, advisories: best.advisories, route: best.route, requirement: req };
}

export function evaluateAll(p: Profile, programs: Program[], name?: Names): Evaluation[] {
  const order = { eligible: 0, near: 1, no: 2, unknown: 3 };
  return programs
    .map((pr) => evaluate(p, pr, name))
    .sort((a, b) => order[a.status] - order[b.status] || a.gaps.length - b.gaps.length || a.program.university.localeCompare(b.program.university));
}

/* ---------- Planning: "If I add Chemistry, which programs open up?" ---------- */

export interface WhatIf {
  change: ProfileSubject;
  opens: Evaluation[];
  closer: Evaluation[];
}

const RANK = { eligible: 3, near: 2, no: 1, unknown: 0 };

export function whatIf(p: Profile, programs: Program[], change: ProfileSubject, name?: Names): WhatIf {
  const before = new Map(programs.map((pr) => [pr.id, evaluate(p, pr, name)]));
  const existing = p.subjects.findIndex((s) => s.subject === change.subject);
  const subjects = existing >= 0 ? p.subjects.map((s, i) => (i === existing ? change : s)) : [...p.subjects, change];
  const next: Profile = { ...p, subjects };
  const opens: Evaluation[] = [];
  const closer: Evaluation[] = [];
  for (const pr of programs) {
    const a = before.get(pr.id)!;
    const b = evaluate(next, pr, name);
    if (b.status === 'eligible' && a.status !== 'eligible') opens.push(b);
    else if (RANK[b.status] > RANK[a.status] || (b.status === a.status && b.gaps.length < a.gaps.length)) closer.push(b);
  }
  return { change, opens, closer };
}

/** Try every subject the student doesn't take, at an assumed grade, and rank by programs opened. */
export function suggestions(p: Profile, programs: Program[], catalog: Subject[], assume: { grade: string; level?: 'HL' | 'SL' }, name?: Names): WhatIf[] {
  const taken = new Set(p.subjects.map((s) => s.subject));
  const candidates = catalog.filter((s) => s.qualification === p.qualification && !taken.has(s.id));
  // Upgrading a subject the student already takes (SL -> HL, or a higher grade) counts too.
  const upgrades: ProfileSubject[] = p.subjects
    .filter((s) => (p.qualification === 'ib' && s.level === 'SL') || gradeValue(p.qualification, s.grade) < gradeValue(p.qualification, assume.grade))
    .map((s) => ({ ...s, level: p.qualification === 'ib' ? 'HL' : s.level, grade: gradeValue(p.qualification, s.grade) < gradeValue(p.qualification, assume.grade) ? assume.grade : s.grade }));
  const changes: ProfileSubject[] = [
    ...candidates.map((c) => ({ subject: c.id, grade: assume.grade, level: p.qualification === 'ib' ? assume.level ?? 'HL' : undefined })),
    ...upgrades,
  ];
  return changes
    .map((c) => whatIf(p, programs, c, name))
    .filter((w) => w.opens.length || w.closer.length)
    .sort((a, b) => b.opens.length - a.opens.length || b.closer.length - a.closer.length);
}

/* ---------- Subject matching for cohort CSVs ---------- */

export function findSubject(catalog: Subject[], q: Qualification, text: string): Subject | undefined {
  const t = text.trim().toLowerCase();
  const pool = catalog.filter((s) => s.qualification === q);
  return (
    pool.find((s) => s.id.toLowerCase() === t) ??
    pool.find((s) => s.name.toLowerCase() === t) ??
    pool.find((s) => (s.aliases ?? []).some((a) => a.toLowerCase() === t))
  );
}

/**
 * Parse one cohort cell such as "Maths AA HL 7; Physics HL 6; Chemistry SL 5"
 * (IB), "Mathematics A*; Physics A" (A-level) or "Calculus BC 5" (AP).
 */
export function parseSubjects(catalog: Subject[], q: Qualification, cell: string): { subjects: ProfileSubject[]; unknown: string[] } {
  const subjects: ProfileSubject[] = [];
  const unknown: string[] = [];
  for (const part of cell.split(/[;|\n]/).map((x) => x.trim()).filter(Boolean)) {
    const m = /^(.*?)(?:\s+(HL|SL))?\s+(A\*|[A-E]|[1-7])$/i.exec(part);
    if (!m) {
      unknown.push(part);
      continue;
    }
    const subj = findSubject(catalog, q, m[1]);
    if (!subj) {
      unknown.push(part);
      continue;
    }
    subjects.push({ subject: subj.id, level: q === 'ib' ? ((m[2]?.toUpperCase() as 'HL' | 'SL') ?? 'SL') : undefined, grade: m[3].toUpperCase() });
  }
  return { subjects, unknown };
}
