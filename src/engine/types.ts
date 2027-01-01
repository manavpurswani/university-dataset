/**
 * Qualification systems are data (data/qualifications/*.yaml), not code: each one
 * declares how a subject result is written, what overall results exist (IB total,
 * Abitur average, CBSE best-four percentage, US GPA...) and its subject list.
 * The engine never converts between systems. A university's A-level offer says
 * nothing about what it asks of a CBSE student, so a program without a record for
 * your qualification is "no data", never a guess.
 */
export type Qualification = string;

/** How one result is written. Ordinal values run from weakest to strongest. */
export type Scale =
  /** `values` run weakest to strongest; `display` is the order to list them in, if that differs (Leaving Cert: all Higher grades, then Ordinary). */
  | { type: 'ordinal'; values: string[]; near?: number; display?: string[] }
  | { type: 'number'; min: number; max: number; step: number; better?: 'higher' | 'lower'; unit?: string; near?: number };

export interface Measure {
  id: string;
  name: string;
  /** Spanish name, when the UI is in Spanish. */
  name_es?: string;
  scale: Scale & { type: 'number' };
  /** Worked out from the subjects. Without it, the student enters the value. */
  compute?: { kind: 'ib-total' } | { kind: 'ib-subjects' } | { kind: 'mean-best'; n: number } | { kind: 'mean-all' } | { kind: 'percent-of'; value: string; max: string } | PointsCompute;
  note?: string;
  note_es?: string;
}

/**
 * A points score worked out from subject marks, as a university publishes it (South Africa's APS, for example).
 * Each subject's mark is turned into points with `bands` ([lowest mark, points], highest band first); subjects
 * in `bonus` get extra points at or above its mark; subjects in `own` use their own bands. The score adds the
 * `best` subjects, always counting one subject from each `always` group. For letter grades, `table` gives each
 * grade's points instead of `bands` (Ireland's CAO points: H1 is 100), and the bonus lists its `grades`.
 */
export interface PointsCompute {
  kind: 'points';
  best: number;
  bands?: [number, number][];
  table?: Record<string, number>;
  bonus?: { subjects: string[]; min?: number; grades?: string[]; add: number };
  own?: { subjects: string[]; bands: [number, number][] }[];
  always?: string[][];
}

export interface QualificationDef {
  id: Qualification;
  name: string;
  short: string;
  /** Countries where students mostly hold it (ISO alpha-2), for the picker. */
  countries?: string[];
  /** Subject ids start with this, e.g. "ib." */
  prefix: string;
  grade: Scale;
  /** Subject levels, e.g. IB HL and SL. */
  levels?: string[];
  /** IB core (TOK + EE) bonus points. */
  core?: { name: string; max: number };
  measures?: Measure[];
  /** Plain description of the system for the picker and docs. */
  about?: string;
  /** The same description in Spanish. */
  about_es?: string;
  /** Official page describing the grading. */
  source?: string;
  subjects: Subject[];
}

export interface Subject {
  id: string;
  name: string;
  qualification: Qualification;
  /** IB only: levels the subject is offered at. */
  levels?: ('HL' | 'SL')[];
  aliases?: string[];
}

/* ---------- A student's profile ---------- */

export interface ProfileSubject {
  subject: string;
  /** IB only */
  level?: 'HL' | 'SL';
  /** Predicted or achieved: IB "7", A-level "A*", CBSE "92", Abitur "13" */
  grade: string;
}

export interface Profile {
  qualification: Qualification;
  subjects: ProfileSubject[];
  /** IB Theory of Knowledge + Extended Essay bonus points, 0 to 3 */
  core?: number;
  /** Overall results the student enters (Abitur average, GPA, gaokao %, UTME). */
  measures?: Record<string, number | undefined>;
}

/* ---------- Requirement records ---------- */

export interface SubjectRule {
  /** Any one of these subject ids satisfies the rule. */
  subject: string[];
  /** IB: "HL" requires Higher Level; "SL" accepts SL or HL. */
  level?: 'HL' | 'SL';
  /** Minimum grade in that subject, if the university states one. */
  min?: string | number;
  /** Other level-and-grade pairs that also satisfy the rule, e.g. HKU's "6 at HL, or 7 at SL". */
  or?: { level?: 'HL' | 'SL'; min?: string | number }[];
  /** Recommended or conditional ("if your school offers it"): shown, never blocks. */
  advisory?: boolean;
  note?: string;
}

export interface MeasureRule {
  measure: string;
  /** The weakest result that still meets it (for a lower-is-better scale, the highest number). */
  min: number;
}

export interface RuleSet {
  /** IB: minimum total points including core. Same as measures: [{ measure: total }]. */
  total?: number;
  /** IB: the best HL grades must meet these, pairwise. "776" is ["7","7","6"]. */
  hl_grades?: string[];
  /** IB: sum of the best `count` HL grades must be at least `min`. */
  hl_sum?: { count: number; min: number };
  /** IB: no HL grade below this. */
  hl_floor?: string;
  /** Best grades must meet these, pairwise. "A*AA" is ["A*","A","A"]. */
  grades?: (string | number)[];
  /** At least `n` subjects at `min` or better (e.g. five AP exams at 5, five WASSCE credits). */
  count?: { n: number; min: string | number };
  /** Overall results: IB total, Abitur average, best-four percentage, GPA. */
  measures?: MeasureRule[];
  subjects?: SubjectRule[];
  /** Average of named subjects, e.g. "75% aggregate in Physics, Chemistry and Mathematics". Each slot lists the subjects that can fill it. */
  mean_of?: { slots: string[][]; min: number; label?: string }[];
  /** A weighted score with a published minimum, e.g. Warsaw's W = 5% Polish + 15% Maths + ... of at least 55. */
  weighted?: WeightedRule[];
  /** Conditions stated by the university that this tool can't check (an exam rank, an interview). */
  check?: string[];
  /** Last year's cut-offs (Spain's nota de corte, Brazil's SISU, Turkey's ranking). Never decide a verdict: a cut-off is set by who applies, so the tool only says where you'd have stood. */
  past_cutoffs?: { measure: string; value: number; year: string }[];
}

/**
 * A weighted score. Each part takes the best of its options: a subject (or "*" for any subject), optionally at one level,
 * with its grade converted through `table` (IB 7 -> 100, 6 -> 90 ...) or read as a number, then multiplied by `factor`;
 * or an overall measure the student entered, like Algeria's bac average in (2 x average + Maths) / 3.
 * A part with nothing to fill it scores 0, as the universities that use these formulas do. Weights are percentages.
 */
export interface WeightedRule {
  min: number;
  label: string;
  table?: Record<string, number>;
  /** How many points short still counts as a small gap. Default 3. */
  near?: number;
  parts: { weight: number; label: string; options: { subject?: string[]; measure?: string; level?: 'HL' | 'SL'; factor?: number }[] }[];
}

export interface QualificationRequirement {
  /** The requirement in the university's own words, short. */
  summary: string;
  /** The standard offer. */
  rules: RuleSet;
  /** Other accepted routes, e.g. when Further Maths isn't offered at the student's school. */
  alternatives?: { label: string; rules: RuleSet }[];
  /** Page where this exact requirement is published. */
  source: string;
  notes?: string[];
  /** false: the university says it doesn't accept this qualification for direct entry. */
  accepted?: boolean;
  /** Language of the quoted summary (ISO 639-1). The build fills it in from the program or institution, default "en". */
  quote_language?: string;
}

export interface Institution {
  /** "gb/imperial": the folder name under data/universities. */
  key: string;
  name: string;
  country: string;
  city?: string;
  website: string;
  /** Every source must be on one of these domains (or a subdomain). */
  domains: string[];
  /** Official bodies a source may also come from, each with a reason. */
  official_sources?: { domain: string; why: string }[];
  /** University-wide minimums per qualification. A course may ask for more. */
  minimums?: Partial<Record<Qualification, QualificationRequirement>>;
  last_verified?: string;
}

export interface Program {
  id: string;
  university: string;
  /** Folder key of the institution, filled in by the build. */
  institution?: string;
  /** ISO 3166-1 alpha-2 */
  country: string;
  city?: string;
  program: string;
  /** Broad field of study, for filtering. */
  area?: string;
  award?: string;
  /** Language the program is taught in (ISO 639-1). */
  language?: string;
  /** Entry year the requirement applies to, e.g. "2027". */
  entry: string;
  url: string;
  /** YYYY-MM-DD: when someone last checked every requirement against the source. */
  last_verified: string;
  tests?: string[];
  notes?: string[];
  requirements: Partial<Record<Qualification, QualificationRequirement>>;
  /** University-wide minimums copied in by the build, used when the program has no record for a qualification. */
  minimums?: Partial<Record<Qualification, QualificationRequirement>>;
  file?: string;
}

/* ---------- Results ---------- */

/**
 * eligible  meets every published rule for this course
 * check     meets everything this tool can check, but something can't be checked
 *           (an exam rank, or only the university-wide minimum is recorded)
 * near      exactly one small gap
 * no        more than that
 * unknown   no record for this qualification at this program
 */
export type Status = 'eligible' | 'check' | 'near' | 'no' | 'unknown';

export interface Gap {
  kind: 'total' | 'hl_grades' | 'hl_sum' | 'hl_floor' | 'grades' | 'count' | 'subject' | 'measure' | 'missing' | 'mean' | 'weighted';
  /** What the rule asks for, in plain words. */
  rule: string;
  /** Why this profile doesn't meet it. */
  why: string;
  /** What would close it, when there is a single concrete change. */
  fix?: string;
  /** small: one subject, one grade step or a point or two. A large gap never counts as "one gap away". */
  size: 'small' | 'large';
}

export interface Evaluation {
  program: Program;
  status: Status;
  gaps: Gap[];
  met: string[];
  advisories: string[];
  /** Conditions the tool can't check. */
  unchecked: string[];
  /** Label of the alternative route that came closest, if not the standard offer. */
  route?: string;
  requirement?: QualificationRequirement;
  /** program: the course's own requirement. institution: only the university-wide minimum is recorded. */
  basis?: 'program' | 'institution';
}
