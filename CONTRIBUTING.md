# Contributing records

The dataset is only as good as its least careful record. The rules below keep it trustworthy.

## The three rules

1. **Read it on the university's own page.** Not a ranking site, not a forum, not memory. The `source` field must link to the page that states the requirement, on one of the university's official domains (the validator enforces this).
2. **Record what the page says, not what you think it means.** Put the university's wording in `summary`. If the page is ambiguous (for example "7 in Mathematics" without saying which IB Mathematics course), record the most literal reading and explain the ambiguity in `notes`.
3. **Date it.** `last_verified` is the day you checked every requirement in the record against the source. Change it only when you re-check the whole record.

## Add a program

1. If the university is new, add `data/universities/<country>/<slug>.yaml` with its name, country, website and official `domains`. Copy a similar file.
2. Copy a similar program file into `data/programs/<country>/<slug>/` (the folder must match the university file).
3. Edit every field from the official page.
4. Run `npm run validate` (CI runs it too).
5. Open a pull request with the source link in the description.

## Correct a record

Open an issue with the **Correction** form (every program page in the app links to it with the record filled in), or edit the YAML and open a pull request. University staff are very welcome; say so in the issue and corrections are prioritised.

## The record format

```yaml
id: gb-example-physics            # country code, dash, lowercase words
university: Example University
country: GB                       # ISO 3166-1 alpha-2
city: Exampleton                  # optional
program: Physics
award: BSc (Hons)                 # optional
area: natural-sciences            # optional, one of the areas in src/engine/validate.js
language: en                      # optional, language of teaching
quote_language: en                # optional, language the summaries are quoted in (default en)
entry: "2027"                     # the entry year the requirement applies to (say so if it's last year's)
url: https://…                    # the program page
last_verified: 2026-11-28         # YYYY-MM-DD
tests: [TMUA]                     # optional admissions tests
notes: [ … ]                      # optional, anything else applicants must know
requirements:                     # keys are qualification ids from data/qualifications/
  ib: { summary, source, rules, alternatives?, notes? }
  a-level: { … }
  gaokao: { summary, source, accepted: false }   # the university says it doesn't accept it for direct entry
```

A university file can carry `minimums`, in the same shape, for requirements that apply to every course (for example a minimum percentage for a national certificate). Programs fall back to them, and the tool says that only a university-wide minimum is recorded. If the university's page isn't in English, set `quote_language` (on the program, the university file or a single requirement) so the quote is marked with its language.

### Spanish

The site is in English and Spanish. Our own wording (`notes`, `check`, subject `note`, route `label`) is translated in `data/translations/es.yaml`, as pairs keyed by the exact English text. The `summary` quote is never translated: it stays in the university's words and language, and the site says so. The build tells you which texts have no Spanish yet (`node scripts/build-data.mjs --check --missing-es=missing.json` writes the list). If you don't write Spanish, leave them: they show in English until someone adds them.

### Rules

| Key | Qualification | Meaning | Example |
|---|---|---|---|
| `total` | IB | Minimum points including core | `total: 39` |
| `hl_grades` | IB | Best HL grades, compared pairwise | `hl_grades: ["7","6","6"]` (766) |
| `hl_sum` | IB | Sum of the best `count` HL grades | `hl_sum: { count: 3, min: 19 }` |
| `hl_floor` | IB | No HL grade below | `hl_floor: "5"` |
| `grades` | A-level, AP | Best grades, compared pairwise | `grades: ["A*","A","A"]` |
| `count` | any | At least `n` subjects at `min` | `count: { n: 5, min: C6 }` |
| `measures` | any with measures | An overall result at or above `min` (or at or below, for scales where lower is better) | `measures: [{ measure: best4, min: 85 }]` |
| `mean_of` | systems graded with numbers | Average of named subject slots | `mean_of: [{ slots: [[cbse.physics], [cbse.chemistry], [cbse.mathematics]], min: 75 }]` |
| `subjects` | any | Required subjects | see below |
| `check` | any | Conditions the tool can't verify, in plain sentences (an entrance exam, an interview, a GPA the university calculates) | `check: ["UNILAG's Post-UTME test"]` |
| `past_cutoffs` | any with measures | Last year's cut-off, shown for comparison and never used for the verdict | `past_cutoffs: [{ measure: admision, value: 11.275, year: "2026/27" }]` |

Each `subjects` entry:

```yaml
- subject: [ib.math-aa, ib.math-ai]   # any one of these ids satisfies it
  level: HL                          # IB only: HL, or SL (which accepts SL or HL)
  min: "7"                           # optional minimum grade in that subject
  advisory: true                     # optional: recommended or "if available"; shown, never blocks
  note: "required if your school offers it"
```

`alternatives` lists other accepted routes, each with a `label` and its own `rules`. A student who meets any route is eligible.

Grades follow each system's scale in `data/qualifications/` (IB `1`–`7`, A-level `E`–`A*`, WASSCE `F9`–`A1`, CBSE `0`–`100`…). Quote letter and IB grades in YAML (`"7"`, `"A*"`).

If the university only states something you can't express as a rule, put it in `check` rather than guessing a rule. If it states a conversion between systems, record what it says for each system; the engine never converts on its own.

### Subjects

Subject ids live in each system's file in `data/qualifications/`. Add a subject by appending an entry; never rename an existing id. Add common short names to `aliases` so counselors' CSVs match.

### Adding a qualification system

Add `data/qualifications/<id>.yaml` with a `grade` scale (`ordinal` values, weakest first, or `number` with `min`, `max`, `step` and optional `better: lower`), its `subjects`, and any `measures` (overall results such as an average, a total or a percentage; `compute` can derive some from subject grades). Link an official description of the grading in `source` where one exists. Open an issue if you're unsure about the scale.

## What not to add

- Chances, acceptance rates or "how competitive" scores. This is a requirements dataset, not a predictor.
- Requirements you can't link to.
