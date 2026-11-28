# Can I apply?

An open, community-maintained dataset of university admission requirements for any qualification (IB, A-levels, AP, national systems) in any country, and a tool on top of it that answers:

> **With these subjects, levels and grades, which programs can I apply to, which can't I, and why?**

**Use it:** https://manavpurswani.github.io/university-dataset/

## Vision

- Every record carries a **source link** to the university's own page and a **last-verified date**.
- A student enters their profile once and sees programs sorted as **eligible**, **one gap away** (for example "needs Chemistry HL"), or **not eligible**, each with the exact rule and a link to the university.
- It works backwards for planning: **"If I add Chemistry, which programs open up?"**
- **Counselors** run whole cohorts at once from a CSV.
- **Universities** (and anyone else) can submit corrections.
- **All the data is downloadable** as CSV and JSON.
- It is **not** an admissions-chances predictor and doesn't claim authority. It always sends you back to the university to confirm.

## What's in it today

| Coverage | Status |
|---|---|
| Qualifications | IB Diploma, A-levels, AP (subject lists for all three; requirement records for IB and A-levels) |
| Programs | 7, each read from the official page on 2026-11-28 |
| Countries | United Kingdom (more welcome) |

The seed is deliberately small: a record is only added when someone has read the requirement on the university's own page. Growing it is the point of the project; see [CONTRIBUTING.md](CONTRIBUTING.md).

## How a record looks

`data/programs/gb/ucl/economics.yaml`:

```yaml
id: gb-ucl-economics
university: University College London (UCL)
country: GB
program: Economics
entry: "2027"
url: https://www.ucl.ac.uk/study/prospective-students/undergraduate/courses/economics-bsc-econ
last_verified: 2026-11-28
tests: [TMUA]
requirements:
  ib:
    summary: "39 points; 19 points in three Higher Level subjects including 7 in Mathematics, with no HL score below 5"
    source: https://www.ucl.ac.uk/study/prospective-students/undergraduate/courses/economics-bsc-econ
    rules:
      total: 39
      hl_sum: { count: 3, min: 19 }
      hl_floor: "5"
      subjects:
        - { subject: [ib.math-aa, ib.math-ai], level: HL, min: "7" }
  a-level:
    summary: "A*AA with A* in Mathematics"
    source: https://www.ucl.ac.uk/...
    rules:
      grades: ["A*", "A", "A"]
      subjects:
        - { subject: [al.mathematics], min: "A*" }
```

The rule vocabulary (`total`, `hl_grades`, `hl_sum`, `hl_floor`, `grades`, `count`, `subjects` with `level`/`min`/`advisory`, and `alternatives` for other accepted routes) is documented in [CONTRIBUTING.md](CONTRIBUTING.md). Subject ids live in `data/subjects/`.

## How the verdict works

The engine (`src/engine/evaluate.ts`, pure TypeScript, unit-tested) checks each rule and records the reason for every one that isn't met:

- **Eligible**: every hard rule is met by the standard offer or an alternative route.
- **One gap away**: exactly one rule isn't met, with the change that would close it ("Add Physics at Higher Level", "1 more point").
- **Not yet**: two or more rules aren't met.
- **No data**: the program has no record for that qualification yet.

"Advisory" subjects (recommended, or "if your school offers it") are shown but never block. Grades the student enters can be predicted or achieved. Meeting the minimum is never presented as a chance of an offer.

## Downloads

Built on every change into `public/data/`:

- `programs.csv`: one row per program and qualification
- `programs.json`: every record with full rules
- `subjects.json`: subject catalogs

Data licence: **CC BY 4.0**. Code: **MIT**.

## Run it locally

```bash
npm install
npm run dev        # validates data, then http://localhost:5173
npm test           # engine and validator tests
npm run validate   # check every record (what CI runs)
npm run build      # static site in dist/
```

## Privacy

No accounts, no analytics. A student's profile is stored in their own browser. Cohort CSVs are processed in the browser and never uploaded.
