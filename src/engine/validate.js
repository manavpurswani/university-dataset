// Record validator. Plain JavaScript so CI (Node, no build step) and the app share it.
// Returns readable problems; an empty list means the record is valid.

export const SCALES = {
  ib: ['1', '2', '3', '4', '5', '6', '7'],
  'a-level': ['E', 'D', 'C', 'B', 'A', 'A*'],
  ap: ['1', '2', '3', '4', '5'],
};

const ID = /^[a-z]{2}-[a-z0-9-]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * @param {any} p program record
 * @param {Set<string>} subjectIds every known subject id
 * @param {string} today YYYY-MM-DD
 */
export function validateProgram(p, subjectIds, today = new Date().toISOString().slice(0, 10)) {
  const errors = [];
  const err = (path, msg) => errors.push(`${path}: ${msg}`);
  const str = (v) => typeof v === 'string' && v.trim().length > 0;
  if (!p || typeof p !== 'object') return ['record: must be a mapping'];
  if (!str(p.id) || !ID.test(p.id)) err('id', 'country code, a dash, then lowercase words: "gb-cambridge-engineering"');
  for (const k of ['university', 'program', 'entry']) if (!str(String(p[k] ?? ''))) err(k, 'is required');
  if (!/^[A-Z]{2}$/.test(p.country ?? '')) err('country', 'two-letter ISO code in capitals, e.g. GB');
  if (str(p.id) && str(p.country) && !p.id.startsWith(p.country.toLowerCase() + '-')) err('id', `should start with "${String(p.country).toLowerCase()}-"`);
  if (!/^https:\/\//.test(p.url ?? '')) err('url', 'the program page, starting with https://');
  const lv = p.last_verified instanceof Date ? p.last_verified.toISOString().slice(0, 10) : String(p.last_verified ?? '');
  if (!DATE.test(lv)) err('last_verified', 'a date, YYYY-MM-DD');
  else if (lv > today) err('last_verified', 'is in the future');
  if (!p.requirements || typeof p.requirements !== 'object' || !Object.keys(p.requirements).length) {
    err('requirements', 'needs at least one qualification (ib, a-level, ap)');
    return errors;
  }
  for (const [q, req] of Object.entries(p.requirements)) {
    const base = `requirements.${q}`;
    if (!SCALES[q]) {
      err(base, `unknown qualification; use one of ${Object.keys(SCALES).join(', ')}`);
      continue;
    }
    if (!req || typeof req !== 'object') {
      err(base, 'must be a mapping');
      continue;
    }
    if (!str(req.summary)) err(`${base}.summary`, 'the requirement in the university\'s words, short');
    if (!/^https:\/\//.test(req.source ?? '')) err(`${base}.source`, 'the page that states this requirement (https://)');
    const checkRules = (r, path) => {
      if (!r || typeof r !== 'object') return err(path, 'must be a mapping');
      const grade = (g, at) => {
        if (!SCALES[q].includes(String(g))) err(at, `"${g}" isn't a ${q} grade (${SCALES[q].join(' ')})`);
      };
      if (r.total !== undefined && (q !== 'ib' || typeof r.total !== 'number' || r.total < 24 || r.total > 45)) err(`${path}.total`, 'IB only, 24 to 45');
      if (r.hl_grades !== undefined) {
        if (q !== 'ib' || !Array.isArray(r.hl_grades)) err(`${path}.hl_grades`, 'IB only, a list like ["7","7","6"]');
        else r.hl_grades.forEach((g, i) => grade(g, `${path}.hl_grades[${i}]`));
      }
      if (r.hl_floor !== undefined) grade(r.hl_floor, `${path}.hl_floor`);
      if (r.hl_sum !== undefined && (q !== 'ib' || !(r.hl_sum.count > 0) || !(r.hl_sum.min > 0))) err(`${path}.hl_sum`, 'IB only: { count, min }');
      if (r.grades !== undefined) {
        if (!Array.isArray(r.grades)) err(`${path}.grades`, 'a list like ["A*","A","A"]');
        else r.grades.forEach((g, i) => grade(g, `${path}.grades[${i}]`));
      }
      if (r.count !== undefined) {
        if (!(r.count.n > 0)) err(`${path}.count.n`, 'a positive number');
        grade(r.count.min, `${path}.count.min`);
      }
      (r.subjects ?? []).forEach((s, i) => {
        const sp = `${path}.subjects[${i}]`;
        if (!Array.isArray(s.subject) || !s.subject.length) return err(`${sp}.subject`, 'a list of subject ids');
        s.subject.forEach((id) => {
          if (!subjectIds.has(id)) err(`${sp}.subject`, `unknown subject "${id}" (add it to data/subjects/)`);
          else if (!id.startsWith(q === 'a-level' ? 'al.' : `${q}.`)) err(`${sp}.subject`, `"${id}" isn't a ${q} subject`);
        });
        if (s.level !== undefined && (q !== 'ib' || !['HL', 'SL'].includes(s.level))) err(`${sp}.level`, 'IB only: HL or SL');
        if (s.min !== undefined) grade(s.min, `${sp}.min`);
      });
    };
    checkRules(req.rules, `${base}.rules`);
    (req.alternatives ?? []).forEach((a, i) => {
      if (!str(a.label)) err(`${base}.alternatives[${i}].label`, 'is required');
      checkRules(a.rules, `${base}.alternatives[${i}].rules`);
    });
  }
  return errors;
}
