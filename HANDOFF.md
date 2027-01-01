# Handoff

**This file is regenerated, not the record.** If anything here seems
incomplete, `docs/dev-log/` and the git log are authoritative. Start with
`docs/dev-log/README.md`, then the most recent entry.

Last updated: 2027-01-01, after countries 31 to 50, the Spanish data text and
the first countries beyond the top 50 (26 Dec 2026 to 1 Jan 2027).
Based on: main@6fad4fb

## Paste this to start the next session

```
Continue work on Can I apply? (university-dataset). First read HANDOFF.md at the repo root,
then `git log --oneline 2f01832..HEAD` for what changed since the last dev-log entry.

Standing rules: work on main; commit as manu0211 with the GitHub noreply address,
no Co-Authored-By line; commit and push tested work; check CI after each push.
Every record must come from the university's own page, with a source and a date.

Next: more countries from 51 to 100 on the Coverage page (Sweden, Austria, Portugal,
Israel, Czechia, Hungary, Romania, Norway...), a second program per university, and
a re-check of the "Not covered yet" list in data/coverage/not-yet.yaml.
```

## Status in one paragraph

70 programs at 56 universities in 50 countries and territories: 28 of the 30
largest tertiary systems by UNESCO UIS enrolment, 42 of the top 50, plus the
UAE, Finland, Switzerland, Hong Kong, Denmark, New Zealand, Ireland and
Singapore. 30 qualification systems, every record dated between 26 December
2026 and 1 January 2027 with its source. The engine handles points scores from
marks or letter grades (Wits APS, Ireland's CAO points, HKU's HKDSE score),
weighted scores (Warsaw), IB points without the core bonus (ETH), subject rules
with another level-and-grade pair ("6 at HL or 7 at SL"), alternative routes and
advisory subjects, never converts between systems, and treats past cut-offs as a
guide only. Notes, checks, entry and test names are translated into Spanish;
university quotes stay in their own language and are marked. 70 unit tests and
a 20-test Playwright suite (`npm run e2e`, also in CI).

## Blocked or open

- **Not covered yet, with reasons**: Indonesia, Uzbekistan, Algeria, Ethiopia,
  Myanmar, Greece, Syria and Sudan. Each has a reason and a checked date in
  `data/coverage/not-yet.yaml`, shown on the Coverage page and in the README.
- **Corrections contact**: copied correction text has no destination for people
  without GitHub. Manu said to leave it as a TODO (never invent an address).
- **GitHub Pages "Enforce HTTPS"**: can't tell from code; check repo Settings > Pages.
- **Vague official wording**: NUS ("good pass"), Khalifa (its British-curriculum
  rule asks for two sciences, its Computer Science row for one) and HKU ("lower
  boundary") are recorded as checks or notes that say so, not as invented grades.

## Read before proposing new work

- Rejected on purpose: chance-of-admission percentages, auto-translating
  university quotes, converting between qualification systems.
- Licences: data CC BY 4.0, except `data/coverage/` (CC BY-SA 4.0, UIS) and
  the quoted university text (not ours to license). See LICENSE.
