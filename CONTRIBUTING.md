# Contributing records

The dataset is only as good as its least careful record. The rules below keep it trustworthy.

## The three rules

1. **Read it on the university's own page.** Not a ranking site, not a forum, not memory. The `source` field must link to the page that states the requirement.
2. **Record what the page says, not what you think it means.** Put the university's wording in `summary`. If the page is ambiguous (for example "7 in Mathematics" without saying which IB Mathematics course), record the most literal reading and explain the ambiguity in `notes`.
3. **Date it.** `last_verified` is the day you checked every requirement in the record against the source. Change it only when you re-check the whole record.

## Add a program

1. Copy a similar file in `data/programs/<country>/<university>/`.
2. Edit every field from the official page.
3. Run `npm run validate` (CI runs it too).
4. Open a pull request with the source link in the description.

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
entry: "2027"                     # the entry year the requirement applies to
url: https://…                    # the program page
last_verified: 2026-11-28         # YYYY-MM-DD
tests: [TMUA]                     # optional admissions tests
notes: [ … ]                      # optional, anything else applicants must know
requirements:
  ib: { summary, source, rules, alternatives?, notes? }
  a-level: { … }
  ap: { … }
```

### Rules

| Key | Qualification | Meaning | Example |
|---|---|---|---|
| `total` | IB | Minimum points including core | `total: 39` |
| `hl_grades` | IB | Best HL grades, compared pairwise | `hl_grades: ["7","6","6"]` (766) |
| `hl_sum` | IB | Sum of the best `count` HL grades | `hl_sum: { count: 3, min: 19 }` |
| `hl_floor` | IB | No HL grade below | `hl_floor: "5"` |
| `grades` | A-level, AP | Best grades, compared pairwise | `grades: ["A*","A","A"]` |
| `count` | any | At least `n` subjects at `min` | `count: { n: 5, min: "5" }` |
| `subjects` | any | Required subjects | see below |

Each `subjects` entry:

```yaml
- subject: [ib.math-aa, ib.math-ai]   # any one of these ids satisfies it
  level: HL                          # IB only: HL, or SL (which accepts SL or HL)
  min: "7"                           # optional minimum grade in that subject
  advisory: true                     # optional: recommended or "if available"; shown, never blocks
  note: "required if your school offers it"
```

`alternatives` lists other accepted routes, each with a `label` and its own `rules`. A student who meets any route is eligible.

Grades: IB `1`–`7`, A-level `E D C B A A*`, AP `1`–`5`. Always quote grades in YAML (`"7"`, `"A*"`).

### Subjects

Subject ids live in `data/subjects/ib.yaml`, `a-level.yaml` and `ap.yaml`. Add a subject by appending an entry; never rename an existing id. Add common short names to `aliases` so counselors' CSVs match.

### Adding a qualification system

New national systems (French Baccalauréat, Abitur, Indian CBSE, Argentine títulos…) need a subject catalog and a grade scale in `src/engine/evaluate.ts` and `src/engine/validate.js`. Open an issue first to agree on the scale.

## What not to add

- Chances, acceptance rates or "how competitive" scores. This is a requirements dataset, not a predictor.
- Requirements you can't link to.
