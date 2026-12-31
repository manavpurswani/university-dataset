// Our own wording in a record (notes, things to confirm, route labels, the intake and test names) can be translated.
// The university's quoted summary never is: it stays in the words and language the university used.
// Translations live in data/translations/<lang>.yaml as { en, es } pairs, keyed by the exact English text.

/** Apply fn to every translatable string in a rule set. */
function mapRules(rules, fn) {
  if (!rules) return rules;
  const out = { ...rules };
  if (rules.check) out.check = rules.check.map(fn);
  if (rules.subjects) out.subjects = rules.subjects.map((s) => (s.note ? { ...s, note: fn(s.note) } : s));
  if (rules.mean_of) out.mean_of = rules.mean_of.map((m) => (m.label ? { ...m, label: fn(m.label) } : m));
  if (rules.weighted) out.weighted = rules.weighted.map((w) => ({ ...w, label: fn(w.label), parts: w.parts.map((pt) => ({ ...pt, label: fn(pt.label) })) }));
  return out;
}

function mapRequirement(req, fn) {
  if (!req) return req;
  const out = { ...req, rules: mapRules(req.rules, fn) };
  if (req.notes) out.notes = req.notes.map(fn);
  if (req.alternatives) out.alternatives = req.alternatives.map((a) => ({ ...a, ...(a.label ? { label: fn(a.label) } : {}), rules: mapRules(a.rules, fn) }));
  return out;
}

const mapAll = (obj, fn) => (obj ? Object.fromEntries(Object.entries(obj).map(([q, r]) => [q, mapRequirement(r, fn)])) : obj);

/** A copy of the program with our own wording passed through fn. Summaries, names and URLs are untouched. */
export function mapProgramText(p, fn) {
  return {
    ...p,
    ...(p.notes ? { notes: p.notes.map(fn) } : {}),
    ...(p.entry ? { entry: fn(p.entry) } : {}),
    ...(p.tests ? { tests: p.tests.map(fn) } : {}),
    requirements: mapAll(p.requirements, fn),
    ...(p.minimums ? { minimums: mapAll(p.minimums, fn) } : {}),
  };
}

/** Every translatable string in a program, in order of first appearance. */
export function translatableStrings(p) {
  const seen = new Set();
  mapProgramText(p, (s) => {
    seen.add(s);
    return s;
  });
  return [...seen];
}

/** Localize a program with a { english: translation } dictionary; untranslated text stays in English. */
export function localizeProgram(p, dict) {
  return mapProgramText(p, (s) => dict[s] ?? s);
}
