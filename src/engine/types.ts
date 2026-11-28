/** Qualification systems the dataset understands. Adding one = a subject catalog + a grade scale. */
export type Qualification = 'ib' | 'a-level' | 'ap';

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
  /** Predicted or achieved: IB "7", A-level "A*", AP "5" */
  grade: string;
}

export interface Profile {
  qualification: Qualification;
  subjects: ProfileSubject[];
  /** IB Theory of Knowledge + Extended Essay bonus points, 0 to 3 */
  core?: number;
}

/* ---------- Requirement records ---------- */

export interface SubjectRule {
  /** Any one of these subject ids satisfies the rule. */
  subject: string[];
  /** IB: "HL" requires Higher Level; "SL" accepts SL or HL. */
  level?: 'HL' | 'SL';
  /** Minimum grade in that subject, if the university states one. */
  min?: string;
  /** Recommended or conditional ("if your school offers it"): shown, never blocks. */
  advisory?: boolean;
  note?: string;
}

export interface RuleSet {
  /** IB: minimum total points including core. */
  total?: number;
  /** IB: the best HL grades must meet these, pairwise. "776" is ["7","7","6"]. */
  hl_grades?: string[];
  /** IB: sum of the best `count` HL grades must be at least `min`. */
  hl_sum?: { count: number; min: number };
  /** IB: no HL grade below this. */
  hl_floor?: string;
  /** A-level / AP: the best grades must meet these, pairwise. "A*AA" is ["A*","A","A"]. */
  grades?: string[];
  /** At least `n` subjects at `min` or better (e.g. five AP exams at 5). */
  count?: { n: number; min: string };
  subjects?: SubjectRule[];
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
}

export interface Program {
  id: string;
  university: string;
  /** ISO 3166-1 alpha-2 */
  country: string;
  city?: string;
  program: string;
  award?: string;
  /** Entry year the requirement applies to, e.g. "2027". */
  entry: string;
  url: string;
  /** YYYY-MM-DD: when someone last checked every requirement against the source. */
  last_verified: string;
  tests?: string[];
  notes?: string[];
  requirements: Partial<Record<Qualification, QualificationRequirement>>;
}

/* ---------- Results ---------- */

export type Status = 'eligible' | 'near' | 'no' | 'unknown';

export interface Gap {
  kind: 'total' | 'hl_grades' | 'hl_sum' | 'hl_floor' | 'grades' | 'count' | 'subject';
  /** What the rule asks for, in plain words. */
  rule: string;
  /** Why this profile doesn't meet it. */
  why: string;
  /** What would close it, when there is a single concrete change. */
  fix?: string;
  /** small: one subject, one grade step or 1-2 points. A large gap never counts as "one gap away". */
  size: 'small' | 'large';
}

export interface Evaluation {
  program: Program;
  status: Status;
  gaps: Gap[];
  met: string[];
  advisories: string[];
  /** Label of the alternative route that came closest, if not the standard offer. */
  route?: string;
  requirement?: QualificationRequirement;
}
