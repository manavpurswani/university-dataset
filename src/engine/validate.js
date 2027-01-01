// Record validator. Plain JavaScript so CI (Node, no build step) and the app share it.
// Every function returns readable problems; an empty list means the record is valid.

const ID = /^[a-z]{2}-[a-z0-9-]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v) => typeof v === 'string' && v.trim().length > 0;
const dateStr = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? ''));

/** Is g a valid grade on scale s? */
export function onScale(s, g) {
  if (g === undefined || g === null) return false;
  if (s.type === 'ordinal') return s.values.includes(String(g));
  const n = Number(g);
  return Number.isFinite(n) && n >= s.min && n <= s.max;
}
const describe = (s) => (s.type === 'ordinal' ? s.values.join(' ') : `${s.min} to ${s.max}`);

/** Domain check: host equals a domain or is a subdomain of it. */
export function hostAllowed(url, domains) {
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return domains.some((d) => host === d || host.endsWith('.' + d));
}

/** @param {any} q a qualification definition file */
export function validateQualification(q) {
  const errors = [];
  const err = (path, m) => errors.push(`${path}: ${m}`);
  if (!q || typeof q !== 'object') return ['qualification: must be a mapping'];
  if (!/^[a-z][a-z0-9-]*$/.test(q.id ?? '')) err('id', 'lowercase letters, digits and dashes');
  for (const k of ['name', 'short', 'prefix']) if (!str(q[k])) err(k, 'is required');
  if (str(q.prefix) && !q.prefix.endsWith('.')) err('prefix', 'ends with a dot, e.g. "ib."');
  const scale = (s, path) => {
    if (!s || typeof s !== 'object') return err(path, 'a scale: { type: ordinal, values } or { type: number, min, max, step }');
    if (s.type === 'ordinal') {
      if (!Array.isArray(s.values) || s.values.length < 2) err(`${path}.values`, 'at least two values, weakest first');
      if (s.display !== undefined && !(Array.isArray(s.display) && s.display.length === s.values?.length && s.display.every((v) => s.values.includes(v)))) err(`${path}.display`, 'the same grades as values, in the order to list them');
    } else if (s.type === 'number') {
      if (!(typeof s.min === 'number' && typeof s.max === 'number' && s.max > s.min)) err(path, 'min and max numbers, max above min');
      if (!(s.step > 0)) err(`${path}.step`, 'a positive number');
      if (s.better !== undefined && !['higher', 'lower'].includes(s.better)) err(`${path}.better`, 'higher or lower');
    } else err(`${path}.type`, 'ordinal or number');
  };
  scale(q.grade, 'grade');
  (q.measures ?? []).forEach((m, i) => {
    const p = `measures[${i}]`;
    if (!/^[a-z][a-z0-9-]*$/.test(m.id ?? '')) err(`${p}.id`, 'lowercase id');
    if (!str(m.name)) err(`${p}.name`, 'is required');
    scale(m.scale, `${p}.scale`);
    if (m.scale && m.scale.type !== 'number') err(`${p}.scale.type`, 'measures use a number scale');
    if (m.compute && !['ib-total', 'ib-subjects', 'mean-best', 'mean-all', 'percent-of', 'points'].includes(m.compute.kind)) err(`${p}.compute.kind`, 'ib-total, ib-subjects, mean-best, mean-all, percent-of or points');
    if (m.compute?.kind === 'points') {
      const bandsOk = (b) => Array.isArray(b) && b.length > 0 && b.every((x) => Array.isArray(x) && x.length === 2 && x.every(Number.isFinite)) && b.every((x, i) => i === 0 || x[0] < b[i - 1][0]);
      if (!(m.compute.best > 0)) err(`${p}.compute.best`, 'how many subjects count, a positive number');
      if (m.compute.table !== undefined) {
        const t = m.compute.table;
        const values = q.grade?.type === 'ordinal' ? q.grade.values : [];
        if (!t || typeof t !== 'object' || !Object.entries(t).every(([g, v]) => values.includes(g) && Number.isFinite(v))) err(`${p}.compute.table`, 'points for each grade, using this qualification\'s grades');
        if (m.compute.bonus && !(Array.isArray(m.compute.bonus.grades) && m.compute.bonus.grades.every((g) => values.includes(g)))) err(`${p}.compute.bonus.grades`, 'the grades that earn the bonus');
      } else if (!bandsOk(m.compute.bands)) err(`${p}.compute.bands`, 'a list of [lowest mark, points], highest band first');
      (m.compute.own ?? []).forEach((o, j) => { if (!bandsOk(o.bands)) err(`${p}.compute.own[${j}].bands`, 'a list of [lowest mark, points], highest band first'); });
    }
    if (m.compute?.kind === 'mean-best' && !(m.compute.n > 0)) err(`${p}.compute.n`, 'a positive number');
  });
  if (q.source !== undefined && !/^https:\/\//.test(q.source)) err('source', 'https:// link to the official grading description');
  if (!Array.isArray(q.subjects) || !q.subjects.length) err('subjects', 'at least one subject');
  const seen = new Set();
  (q.subjects ?? []).forEach((s, i) => {
    if (!str(s.id) || !s.id.startsWith(q.prefix ?? '#')) err(`subjects[${i}].id`, `starts with "${q.prefix}"`);
    if (seen.has(s.id)) err(`subjects[${i}].id`, `duplicate "${s.id}"`);
    seen.add(s.id);
    if (!str(s.name)) err(`subjects[${i}].name`, 'is required');
  });
  return errors;
}

/**
 * A requirement block: { summary, source, rules, alternatives?, notes? } for qualification q.
 * @param {any} req
 * @param {string} base path for messages
 * @param {any} q qualification definition
 * @param {Set<string>} subjectIds
 * @param {string[]|null} domains allowed source domains (null: don't check)
 */
export function validateRequirement(req, base, q, subjectIds, domains) {
  const errors = [];
  const err = (path, m) => errors.push(`${path}: ${m}`);
  if (!req || typeof req !== 'object') return [`${base}: must be a mapping`];
  if (!str(req.summary)) err(`${base}.summary`, "the requirement in the university's words, short");
  if (!/^https:\/\//.test(req.source ?? '')) err(`${base}.source`, 'the page that states this requirement (https://)');
  else if (domains && !hostAllowed(req.source, domains)) err(`${base}.source`, `${new URL(req.source).hostname} isn't one of the university's official domains (${domains.join(', ')}). Sources must be the university's own pages.`);
  if (req.accepted !== undefined && typeof req.accepted !== 'boolean') err(`${base}.accepted`, 'true or false');
  if (req.quote_language !== undefined && !LANG.test(req.quote_language)) err(`${base}.quote_language`, 'the language of the quoted summary, as a two-letter code like "es"');
  if (req.accepted === false) return errors; // "not accepted for direct entry" needs no rules
  const levels = q.levels ?? [];
  const measures = new Map((q.measures ?? []).map((m) => [m.id, m]));
  const checkRules = (r, path) => {
    if (!r || typeof r !== 'object') return err(path, 'must be a mapping');
    const grade = (g, at) => {
      if (!onScale(q.grade, g)) err(at, `"${g}" isn't a ${q.short} grade (${describe(q.grade)})`);
    };
    const ib = q.id === 'ib';
    if (r.total !== undefined && (!ib || typeof r.total !== 'number' || r.total < 24 || r.total > 45)) err(`${path}.total`, 'IB only, 24 to 45');
    if (r.hl_grades !== undefined) {
      if (!levels.includes('HL') || !Array.isArray(r.hl_grades)) err(`${path}.hl_grades`, 'IB only, a list like ["7","7","6"]');
      else r.hl_grades.forEach((g, i) => grade(g, `${path}.hl_grades[${i}]`));
    }
    if (r.hl_floor !== undefined) grade(r.hl_floor, `${path}.hl_floor`);
    if (r.hl_sum !== undefined && (!levels.includes('HL') || !(r.hl_sum.count > 0) || !(r.hl_sum.min > 0))) err(`${path}.hl_sum`, 'IB only: { count, min }');
    if (r.grades !== undefined) {
      if (!Array.isArray(r.grades)) err(`${path}.grades`, 'a list like ["A*","A","A"]');
      else r.grades.forEach((g, i) => grade(g, `${path}.grades[${i}]`));
    }
    if (r.count !== undefined) {
      if (!(r.count.n > 0)) err(`${path}.count.n`, 'a positive number');
      grade(r.count.min, `${path}.count.min`);
    }
    (r.measures ?? []).forEach((m, i) => {
      const mp = `${path}.measures[${i}]`;
      const def = measures.get(m.measure) ?? (ib && m.measure === 'total' ? { scale: { type: 'number', min: 0, max: 45, step: 1 } } : null);
      if (!def) return err(`${mp}.measure`, `"${m.measure}" isn't defined for ${q.short} (${[...measures.keys()].join(', ') || 'none'})`);
      if (!onScale(def.scale, m.min)) err(`${mp}.min`, `"${m.min}" is outside ${describe(def.scale)}`);
    });
    (r.past_cutoffs ?? []).forEach((pc, i) => {
      const pp = `${path}.past_cutoffs[${i}]`;
      const def = measures.get(pc.measure);
      if (!def) return err(`${pp}.measure`, `"${pc.measure}" isn't defined for ${q.short}`);
      if (!onScale(def.scale, pc.value)) err(`${pp}.value`, `"${pc.value}" is outside ${describe(def.scale)}`);
      if (!/^\d{4}(\/\d{2,4})?$/.test(String(pc.year ?? ''))) err(`${pp}.year`, 'the year the cut-off is from, e.g. "2026/27"');
    });
    (r.subjects ?? []).forEach((s, i) => {
      const sp = `${path}.subjects[${i}]`;
      if (!Array.isArray(s.subject) || !s.subject.length) return err(`${sp}.subject`, 'a list of subject ids');
      s.subject.forEach((id) => {
        if (!subjectIds.has(id)) err(`${sp}.subject`, `unknown subject "${id}" (add it to data/qualifications/)`);
        else if (!id.startsWith(q.prefix)) err(`${sp}.subject`, `"${id}" isn't a ${q.short} subject`);
      });
      if (s.level !== undefined && !levels.includes(s.level)) err(`${sp}.level`, levels.length ? `one of ${levels.join(', ')}` : `${q.short} has no levels`);
      if (s.min !== undefined) grade(s.min, `${sp}.min`);
      if (s.or !== undefined) {
        if (!Array.isArray(s.or) || !s.or.length) err(`${sp}.or`, 'a list of { level, min } pairs');
        else s.or.forEach((o, j) => {
          if (o.level === undefined && o.min === undefined) err(`${sp}.or[${j}]`, 'a level, a min or both');
          if (o.level !== undefined && !levels.includes(o.level)) err(`${sp}.or[${j}].level`, levels.length ? `one of ${levels.join(', ')}` : `${q.short} has no levels`);
          if (o.min !== undefined) grade(o.min, `${sp}.or[${j}].min`);
        });
      }
    });
    (r.mean_of ?? []).forEach((mo, i) => {
      const mp = `${path}.mean_of[${i}]`;
      if (q.grade.type !== 'number') err(mp, 'only for qualifications graded with numbers');
      if (!Array.isArray(mo.slots) || !mo.slots.length) return err(`${mp}.slots`, 'a list of subject lists');
      mo.slots.forEach((slot, j) => (Array.isArray(slot) ? slot : [slot]).forEach((id) => { if (!subjectIds.has(id) || !id.startsWith(q.prefix)) err(`${mp}.slots[${j}]`, `unknown ${q.short} subject "${id}"`); }));
      grade(mo.min, `${mp}.min`);
    });
    (r.weighted ?? []).forEach((w, i) => {
      const wp = `${path}.weighted[${i}]`;
      if (!str(w.label)) err(`${wp}.label`, 'what the score is called, e.g. "Weighted matura score"');
      if (typeof w.min !== 'number') err(`${wp}.min`, 'the minimum score, a number');
      if (w.table !== undefined && (typeof w.table !== 'object' || !Object.entries(w.table).every(([g, v]) => grade(g, `${wp}.table`) !== false && typeof v === 'number'))) err(`${wp}.table`, 'grade: number pairs');
      if (!Array.isArray(w.parts) || !w.parts.length) return err(`${wp}.parts`, 'a list of weighted parts');
      const total = w.parts.reduce((a, pt) => a + (Number(pt.weight) || 0), 0);
      if (Math.abs(total - 100) > 1e-9) err(`${wp}.parts`, `weights add up to ${total}, not 100`);
      w.parts.forEach((pt, j) => {
        const pp = `${wp}.parts[${j}]`;
        if (!str(pt.label)) err(`${pp}.label`, 'is required');
        if (!Array.isArray(pt.options) || !pt.options.length) return err(`${pp}.options`, 'at least one option');
        pt.options.forEach((o, k) => {
          if (o.measure !== undefined) {
            if (o.subject !== undefined || o.level !== undefined) return err(`${pp}.options[${k}]`, 'either a measure or subjects, not both');
            if (!(q.measures ?? []).some((m) => m.id === o.measure)) err(`${pp}.options[${k}].measure`, `unknown ${q.short} measure "${o.measure}"`);
            if (o.factor !== undefined && !(typeof o.factor === 'number' && o.factor > 0)) err(`${pp}.options[${k}].factor`, 'a positive number');
            return;
          }
          if (!Array.isArray(o.subject) || !o.subject.length) return err(`${pp}.options[${k}].subject`, 'a list of subject ids, or ["*"] for any subject, or a measure');
          o.subject.forEach((id) => { if (id !== '*' && (!subjectIds.has(id) || !id.startsWith(q.prefix))) err(`${pp}.options[${k}].subject`, `unknown ${q.short} subject "${id}"`); });
          if (o.level !== undefined && !levels.includes(o.level)) err(`${pp}.options[${k}].level`, levels.length ? `one of ${levels.join(', ')}` : `${q.short} has no levels`);
          if (o.factor !== undefined && !(typeof o.factor === 'number' && o.factor > 0)) err(`${pp}.options[${k}].factor`, 'a positive number');
        });
      });
    });
    if (r.check !== undefined && (!Array.isArray(r.check) || !r.check.every(str))) err(`${path}.check`, 'a list of plain sentences');
  };
  checkRules(req.rules, `${base}.rules`);
  (req.alternatives ?? []).forEach((a, i) => {
    if (!str(a.label)) err(`${base}.alternatives[${i}].label`, 'is required');
    checkRules(a.rules, `${base}.alternatives[${i}].rules`);
  });
  return errors;
}

/**
 * @param {any} p program record
 * @param {{ quals: Record<string, any>, subjectIds: Set<string>, domains?: string[] | null, today?: string }} ctx
 */
export function validateProgram(p, ctx) {
  const today = ctx.today ?? new Date().toISOString().slice(0, 10);
  const errors = [];
  const err = (path, msg) => errors.push(`${path}: ${msg}`);
  if (!p || typeof p !== 'object') return ['record: must be a mapping'];
  if (!str(p.id) || !ID.test(p.id)) err('id', 'country code, a dash, then lowercase words: "gb-cambridge-engineering"');
  for (const k of ['university', 'program', 'entry']) if (!str(String(p[k] ?? ''))) err(k, 'is required');
  if (!/^[A-Z]{2}$/.test(p.country ?? '')) err('country', 'two-letter ISO code in capitals, e.g. GB');
  if (str(p.id) && str(p.country) && !p.id.startsWith(p.country.toLowerCase() + '-')) err('id', `should start with "${String(p.country).toLowerCase()}-"`);
  if (!/^https:\/\//.test(p.url ?? '')) err('url', 'the program page, starting with https://');
  else if (ctx.domains && !hostAllowed(p.url, ctx.domains)) err('url', `${new URL(p.url).hostname} isn't one of the university's official domains`);
  const lv = dateStr(p.last_verified);
  if (!DATE.test(lv)) err('last_verified', 'a date, YYYY-MM-DD');
  else if (lv > today) err('last_verified', 'is in the future');
  if (p.area !== undefined && !AREAS.includes(p.area)) err('area', `one of ${AREAS.join(', ')}`);
  if (p.tests !== undefined) {
    if (!Array.isArray(p.tests) || !p.tests.every(str)) err('tests', 'a list of test names');
    // An unquoted comma inside [..] splits one test in two: "ESAT (Mathematics 1, Physics)" needs quotes.
    else for (const t of p.tests) if ((t.match(/\(/g) ?? []).length !== (t.match(/\)/g) ?? []).length) err('tests', `"${t}" has unbalanced brackets; quote a name that contains a comma`);
  }
  if (p.quote_language !== undefined && !LANG.test(p.quote_language)) err('quote_language', 'the language the summaries are quoted in, as a two-letter code like "es" (default "en")');
  if (!p.requirements || typeof p.requirements !== 'object' || !Object.keys(p.requirements).length) {
    err('requirements', `needs at least one qualification (${Object.keys(ctx.quals).join(', ')})`);
    return errors;
  }
  for (const [q, req] of Object.entries(p.requirements)) {
    if (!ctx.quals[q]) {
      err(`requirements.${q}`, `unknown qualification; use one of ${Object.keys(ctx.quals).join(', ')}`);
      continue;
    }
    errors.push(...validateRequirement(req, `requirements.${q}`, ctx.quals[q], ctx.subjectIds, ctx.domains ?? null));
  }
  return errors;
}

/** @param {any} u institution file  @param {{ quals, subjectIds, today? }} ctx */
export function validateInstitution(u, ctx) {
  const today = ctx.today ?? new Date().toISOString().slice(0, 10);
  const errors = [];
  const err = (path, msg) => errors.push(`${path}: ${msg}`);
  if (!u || typeof u !== 'object') return ['institution: must be a mapping'];
  if (!str(u.name)) err('name', 'is required');
  if (!/^[A-Z]{2}$/.test(u.country ?? '')) err('country', 'two-letter ISO code in capitals');
  if (!/^https:\/\//.test(u.website ?? '')) err('website', 'https:// link to the home page');
  if (u.quote_language !== undefined && !LANG.test(u.quote_language)) err('quote_language', 'the language the minimums are quoted in, as a two-letter code like "es" (default "en")');
  if (!Array.isArray(u.domains) || !u.domains.length || !u.domains.every((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))) err('domains', 'a list of official domains like ["ucl.ac.uk"]');
  else if (str(u.website) && !hostAllowed(u.website, u.domains)) err('website', 'should be on one of its own domains');
  (u.official_sources ?? []).forEach((o, i) => {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(o.domain ?? '')) err(`official_sources[${i}].domain`, 'a domain');
    if (!str(o.why)) err(`official_sources[${i}].why`, 'say which official body this is and why it states the rule');
  });
  if (u.minimums) {
    const lv = dateStr(u.last_verified);
    if (!DATE.test(lv)) err('last_verified', 'a date, YYYY-MM-DD, when the minimums were checked');
    else if (lv > today) err('last_verified', 'is in the future');
    for (const [q, req] of Object.entries(u.minimums)) {
      if (!ctx.quals[q]) err(`minimums.${q}`, 'unknown qualification');
      else errors.push(...validateRequirement(req, `minimums.${q}`, ctx.quals[q], ctx.subjectIds, allowedDomains(u)));
    }
  }
  return errors;
}

export function allowedDomains(u) {
  return [...(u.domains ?? []), ...(u.official_sources ?? []).map((o) => o.domain)];
}

/** A two-letter ISO 639-1 language code. */
const LANG = /^[a-z]{2}$/;

/** Broad fields of study, loosely after ISCED-F 2013, for filtering. */
export const AREAS = ['arts-humanities', 'business', 'computing', 'economics', 'education', 'engineering', 'law', 'mathematics', 'medicine-health', 'natural-sciences', 'social-sciences', 'architecture'];
