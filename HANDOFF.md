# Handoff

**This file is regenerated, not the record.** If anything here seems
incomplete, `docs/dev-log/` and the git log are authoritative. Start with
`docs/dev-log/README.md`, then the most recent entry.

Last updated: 2026-12-27, after the coverage, engine and QA loops (26 to 27 Dec).
Based on: main@37cf529

## Paste this to start the next session

```
Continue work on Can I apply? (university-dataset). First read HANDOFF.md at the repo root,
then `git log --oneline 2f01832..HEAD` for what changed since the last dev-log entry.

Standing rules: work on main; commit as manu0211 with the GitHub noreply address,
no Co-Authored-By line; commit and push tested work; check CI after each push.
Every record must come from the university's own page, with a source and a date.

Next: Indonesia and Uzbekistan (see "Blocked"), then countries 31 to 50 on the
Coverage page, then a second program per university.
```

## Status in one paragraph

46 programs at 34 universities in 28 countries (28 of the 30 largest tertiary
systems by UNESCO UIS enrolment), 18 qualification systems, every record dated
26 or 27 December 2026 with its source. The engine evaluates IB, A-level, AP
(GPA/SAT/ACT), CBSE, ISC, gaokao, Abitur, French bac, Bachillerato + PAU,
Esame di Stato, Argentine secundario, Mexican bachillerato, ENEM, EGE,
WASSCE + UTME, Thanaweya Amma, HSC and HSSC, never converts between systems,
and treats past cut-offs as a guide only. 35 unit tests and a 16-test Playwright
suite (`npm run e2e`, also in CI) cover the engine, cohort CSV, tap targets,
200% zoom, headings, the correction form, CSP and console errors.

## Blocked or open

- **Indonesia**: UI and UGM pages still describe 2026 intakes (UI's pages also
  disagree on graduation years). Re-check in early 2027.
- **Uzbekistan**: WIUT course pages don't show entry grades (JS tabs); the
  admission portal only lists deadlines. Try another university or ask WIUT.
- **Corrections contact**: copied correction text has no destination for people
  without GitHub. Needs a contact address from Manu (left as a TODO, never invented).
- **Data text in Spanish**: notes and check items stay English in the Spanish UI.
- **GitHub Pages "Enforce HTTPS"**: can't tell from code; check repo Settings > Pages.
- Untracked `data/subjects/` (old copies of a-level/ap/ib yaml) is local only;
  it was removed from git in 65e5294. Safe to delete after a look.

## Read before proposing new work

- Rejected on purpose: chance-of-admission percentages, auto-translating
  university quotes, converting between qualification systems.
- Licences: data CC BY 4.0, except `data/coverage/` (CC BY-SA 4.0, UIS) and
  the quoted university text (not ours to license). See LICENSE.
