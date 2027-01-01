# Can I apply?

An open, community-maintained dataset of university admission requirements for any qualification (IB, A-levels, AP and national systems such as CBSE, the gaokao, the Abitur or the ENEM) in any country, and a tool on top of it that answers:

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
| Qualification systems | 30: IB Diploma, A-levels, US high school + AP (with GPA, SAT and ACT), Indian CBSE and ISC, Chinese gaokao, German Abitur, French bac, Spanish Bachillerato + PAU, Italian Esame di Stato, Argentine título secundario, Mexican bachillerato, Brazilian ENEM, Russian EGE, WASSCE + UTME (with Ghana's aggregate), Egyptian Thanaweya Amma, Bangladesh HSC + SSC, Pakistan Matric + Intermediate, Chilean PAES, South African NSC (with the Wits APS worked out from marks), Kenyan KCSE, Moroccan bac, Nepal NEB +2, Ecuadorian bachillerato, Polish matura, Ukrainian NMT, DR Congo Examen d'État, Irish Leaving Certificate (with CAO points worked out from grades), Hong Kong HKDSE (with HKU's score worked out from levels), New Zealand NCEA Level 3 |
| Universities | 56 in 50 countries and territories: 28 of the 30 largest systems by tertiary enrolment, 42 of the top 50, and the UAE, Finland, Switzerland, Hong Kong, Denmark, New Zealand, Ireland and Singapore beyond them |
| Programs | 70, each read from the university's own page between 26 December 2026 and 1 January 2027 |
| Countries ranked | The top 100 by tertiary enrolment (UNESCO UIS), shown on the Coverage page with what's covered so far |

### Not covered yet, and why

The Coverage page shows these reasons too (from `data/coverage/not-yet.yaml`).

| Country (rank) | Why there's no record yet | Checked |
|---|---|---|
| Indonesia (4) | Universitas Indonesia's and Gadjah Mada's admission pages still describe the 2026 intake. Records come once they publish 2027 pages. | 27 Dec 2026 |
| Uzbekistan (30) | WIUT's course pages don't show entry grades and its admission portal only lists deadlines; no other university we found publishes entry rules. | 27 Dec 2026 |
| Algeria (31) | The Ministry of Higher Education's orientation circular sets the rules and places students; universities don't publish their own. | 31 Dec 2026 |
| Ethiopia (38) | The Ministry of Education allocates most places from the national exam. Addis Ababa University's own 2026/27 call has closed, and we found no official page on the exam's scoring. | 31 Dec 2026 |
| Myanmar (41) | The University of Yangon selects on aggregate matriculation marks by principles it doesn't publish. | 31 Dec 2026 |
| Greece (42) | Places go through the Panhellenic exams, with minimum scores set by the Ministry, not on the universities' pages. | 31 Dec 2026 |
| Syria (44) | The Ministry of Higher Education sets and publishes each program's minimum, not the universities. | 31 Dec 2026 |
| Sudan (46) | The University of Khartoum says Sudan's Board of Higher Education sets the minimums. | 31 Dec 2026 |

A record is only added when someone has read the requirement on the university's own page. Growing it is the point of the project; see [CONTRIBUTING.md](CONTRIBUTING.md).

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

The rule vocabulary (`total`, `hl_grades`, `hl_sum`, `hl_floor`, `grades`, `count`, `measures` for overall results like an Abitur average or a best-four percentage, `mean_of`, `subjects` with `level`/`min`/`advisory`, `check` for conditions the tool can't verify, `past_cutoffs` for last year's cut-offs, and `alternatives` for other accepted routes) is documented in [CONTRIBUTING.md](CONTRIBUTING.md).

Qualification systems are data too: each file in `data/qualifications/` gives a grade scale, its subjects and its overall measures. Universities live in `data/universities/<country>/<slug>.yaml` with their official domains (a record's sources must be on them) and any university-wide minimums.

## How the verdict works

The engine (`src/engine/evaluate.ts`, pure TypeScript, unit-tested) checks each rule and records the reason for every one that isn't met:

- **Meets the published requirements**: every rule is met by the standard offer or an alternative route.
- **Meets what we can check**: everything checkable is met, but the university also asks for something the tool can't verify (an entrance exam, a UC-calculated GPA, an interview), or only a university-wide minimum is recorded.
- **One gap away**: exactly one small gap, with the change that would close it ("Add Physics at Higher Level", "1 more point").
- **Not yet**: a bigger gap, or two or more. Also used when the university says it doesn't accept the qualification for direct entry.
- **No data**: the program has no record for that qualification yet.

The engine never converts one qualification into another: a record for the gaokao applies only to gaokao students. Last year's cut-offs (Spain's nota de corte, HSE's passing score) are shown for comparison but never decide a verdict. "Advisory" subjects are shown but never block. Grades can be predicted or achieved. Meeting the minimum is never presented as a chance of an offer.

## Downloads

Built on every change into `public/data/`:

- `programs.csv`: one row per program and qualification, plus university-wide minimums
- `programs.json`: every record with full rules
- `institutions.json`, `qualifications.json`, `subjects.json`: universities, grading systems and subject catalogs
- `coverage.json`: the country ranking used on the Coverage page
- `es.json`: Spanish text for our notes and checks (the universities' quotes stay in their own language)

Data licence: **CC BY 4.0**. Code: **MIT**. The country ranking is adapted from UNESCO UIS data under CC BY-SA 4.0 (see `data/coverage/README.md`). The short summary quotations are the universities' own words, quoted with their source; they are not covered by the CC BY licence.

## Run it locally

```bash
npm install
npm run dev        # validates data, then http://localhost:5173
npm test           # engine and validator tests
npm run validate   # check every record (what CI runs)
npm run build      # static site in dist/
```

## Privacy

No accounts, no analytics. A student's profile and language choice are stored in their own browser. Cohort CSVs are processed in the browser and never uploaded.
