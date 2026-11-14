# Query log

Seven questions of the kind enrollment staff ask, each answered with one SQL query.

How each one was made:

1. The question was written down in the asker's words, with the definitions agreed first
   (see [REPORT_REQUEST.md](REPORT_REQUEST.md) for a worked example).
2. An AI coding agent drafted the SQL against the model in [`sql/`](sql/).
3. The answer was recomputed a second way, in plain Python straight from the raw export files,
   with no SQL. [`pipeline/checks.py`](pipeline/checks.py) fails the build if the two disagree.
4. Each file names the trap: the reasonable-looking query that gives the wrong number.

This file is rebuilt by `python3 pipeline/query_log.py`, so the results below always come from
the current data. All records are synthetic.


## 01. How are in-state deposits pacing against last year?

- **Asked by:** Director of Admissions, for the Monday meeting of April 14, 2025.
- **What the query returns:** Net deposits from in-state students on the report date and on the same month and day in the two earlier classes.
- **The trap:** Comparing today with last year's FINAL number. Last year's final includes May and the summer; today does not. Each class has to be read at the same point.
- **SQL:** [`sql/requests/01_in_state_deposits_pacing.sql`](sql/requests/01_in_state_deposits_pacing.sql)
- **Verified:** matches the Python recount. SQL and Python both give 46, 47, 39 net deposits for fall 2023, 2024, 2025.

| cycle | as of date | deposits paid | since cancelled | net deposits |
|---|---|---|---|---|
| 2023 | 2023-04-14 | 47 | 1 | 46 |
| 2024 | 2024-04-14 | 47 | 0 | 47 |
| 2025 | 2025-04-14 | 39 | 0 | 39 |

## 02. How many files came in on deadline day, and are we counting the ones sent late that night?

- **Asked by:** Associate Director for Operations, after the January 15 deadline.
- **What the query returns:** Regular Decision and Early Decision II files by the Eastern date they were sent, and how many of them carry the next day's date in the raw UTC timestamp.
- **The trap:** Taking the date straight from the UTC timestamp. A file sent at 9 p.m. Eastern on January 15 is stamped January 16 in UTC and looks late.
- **SQL:** [`sql/requests/02_deadline_night.sql`](sql/requests/02_deadline_night.sql)
- **Verified:** matches the Python recount. 1109 files in fall 2025 would be misdated by a UTC date.

| cycle | deadline | sent on deadline day | of those stamped next day in utc | on time | on time if utc date were used |
|---|---|---|---|---|---|
| 2023 | 2023-01-15 | 2170 | 1182 | 9024 | 7842 |
| 2024 | 2024-01-15 | 2347 | 1323 | 9422 | 8099 |
| 2025 | 2025-01-15 | 1929 | 1109 | 8762 | 7653 |

## 03. What share of this year's applicants never contacted us before they applied?

- **Asked by:** Director of Recruitment, planning travel for next fall.
- **What the query returns:** Applicants in the fall 2025 class with no inquiry record before the application, by round.
- **The trap:** Reading the source field on the application's own person record. When the inquiry form and the application created two records for one student, the application's record says "Common App" and the student looks like a stealth applicant. The two records have to be merged first (sql/01_staging.sql, rule 2).
- **SQL:** [`sql/requests/03_stealth_applicants.sql`](sql/requests/03_stealth_applicants.sql)
- **Verified:** matches the Python recount. 3886 stealth applicants; 75 more would be miscounted without the merge.

| round | applicants | stealth applicants | stealth pct | stealth if records were not merged |
|---|---|---|---|---|
| ED1 | 480 | 147 | 30.6 | 151 |
| ED2 | 317 | 101 | 31.9 | 104 |
| RD | 8692 | 3638 | 41.9 | 3706 |

## 04. How many students have we admitted so far?

- **Asked by:** Vice President for Enrollment, April 14, 2025.
- **What the query returns:** Applicants in the fall 2025 class whose offer had been released before the report date.
- **The trap:** Counting rows in the decision table where the code is ADMIT. That count includes offers entered and then replaced before release, staff test records, and (in a busier week) offers confirmed but not yet released. Both counts are shown.
- **SQL:** [`sql/requests/04_offers_to_date.sql`](sql/requests/04_offers_to_date.sql)
- **Verified:** matches the Python recount. 3008 released offers; counting ADMIT rows would have said 3040.

| method | n |
|---|---|
| Rows with the code ADMIT (the trap) | 3040 |
| Applicants with a released offer | 3008 |

## 05. Which territories are furthest behind on completed files?

- **Asked by:** Dean of Admissions, the Monday after the Regular Decision deadline (January 20, 2025).
- **What the query returns:** Completed files by territory on the report date and on the same date a year earlier, ranked from furthest behind.
- **The trap:** Ranking by the raw difference. A large territory can be down the most files and still be closest to last year's pace; the rank here uses percent change.
- **SQL:** [`sql/requests/05_territories_behind.sql`](sql/requests/05_territories_behind.sql)
- **Verified:** matches the Python recount. Same seven territories, same counts, same order; furthest behind: Home state.

| territory | this year | last year | difference | pct change | furthest behind rank |
|---|---|---|---|---|---|
| Home state | 543 | 620 | -77 | -12.4 | 1 |
| Northeast | 1351 | 1478 | -127 | -8.6 | 2 |
| Great Lakes and Plains | 944 | 1018 | -74 | -7.3 | 3 |
| West | 1139 | 1215 | -76 | -6.3 | 4 |
| International | 1536 | 1623 | -87 | -5.4 | 5 |
| South | 861 | 886 | -25 | -2.8 | 6 |
| Mid-Atlantic | 1091 | 1088 | 3 | 0.3 | 7 |

## 06. Do admitted students who visited campus enroll more often?

- **Asked by:** Director of Campus Visits, building next year's budget request.
- **What the query returns:** Regular Decision offers in each class, split by whether the student had visited before the offer, with the share who enrolled.
- **The trap:** Reading this as proof that visits cause enrollment. Students who are already interested are the ones who visit. The table shows an association; a budget case needs to say so.
- **SQL:** [`sql/requests/06_visit_and_yield.sql`](sql/requests/06_visit_and_yield.sql)
- **Verified:** matches the Python recount. 6 class and visit groups; offers and enrolled match.

| cycle | visit status | offers | enrolled | yield pct |
|---|---|---|---|---|
| 2023 | Visited before the offer | 426 | 124 | 29.1 |
| 2023 | Did not visit before the offer | 2418 | 128 | 5.3 |
| 2024 | Visited before the offer | 450 | 115 | 25.6 |
| 2024 | Did not visit before the offer | 2491 | 146 | 5.9 |
| 2025 | Visited before the offer | 425 | 120 | 28.2 |
| 2025 | Did not visit before the offer | 2282 | 113 | 5 |

## 07. How long does it take a file to become complete after it is submitted?

- **Asked by:** Associate Director for Operations, staffing the processing team for January.
- **What the query returns:** For each class and round: the median wait in days, the share complete on arrival, and the wait that 90 percent of files beat.
- **The trap:** Using the average. A few files that wait weeks for a transcript pull the average well above what a typical file experiences. SQLite has no MEDIAN function, so the median is taken with ROW_NUMBER.
- **SQL:** [`sql/requests/07_days_to_complete.sql`](sql/requests/07_days_to_complete.sql)
- **Verified:** matches the Python recount. 9 class and round groups; medians match Python's statistics.median.

| cycle | round | completed files | median days | average days | pct complete on arrival | days 90 pct beat |
|---|---|---|---|---|---|---|
| 2023 | ED1 | 421 | 1 | 4.6 | 45.6 | 15 |
| 2023 | ED2 | 281 | 2 | 5 | 45.2 | 15 |
| 2023 | RD | 8710 | 1 | 5.4 | 44.4 | 16 |
| 2024 | ED1 | 513 | 1 | 5.1 | 45.4 | 17 |
| 2024 | ED2 | 302 | 2 | 4.9 | 43 | 15 |
| 2024 | RD | 9055 | 1 | 5.2 | 45.3 | 16 |
| 2025 | ED1 | 468 | 2 | 5.5 | 41.7 | 17 |
| 2025 | ED2 | 300 | 2 | 4.3 | 44.3 | 13 |
| 2025 | RD | 8436 | 1 | 5.3 | 43.6 | 16 |
