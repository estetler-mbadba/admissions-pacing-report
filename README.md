# Weekly admissions pacing report

The Monday-morning report an admissions office runs on: where this year's class stands against the same date in earlier years, at every stage from inquiry to deposit, and where the class is likely to land. Built with SQL and an AI coding agent, on synthetic records shaped like the exports an enrollment division works with.

![The top of the weekly pacing report](docs/img/preview.jpg)

**Live report:** https://estetler-mbadba.github.io/admissions-pacing-report/

The same page is [`docs/index.html`](docs/index.html) in this repository; it opens in a browser with no server or install. A one-page leadership summary is at [`docs/summary.html`](docs/summary.html), and the methods are at [`docs/methods.html`](docs/methods.html).

## Nothing here is real

The college in this example is invented, and so is every record: every person, application, decision, deposit, visit, and aid record, every date, and every total. No record describes a real person. There are no names or birth dates, and every email address is on `example.org`. Any resemblance to a real college is coincidental.

The example college is a residential college that enrolls about 550 first-year students through two Early Decision rounds and Regular Decision. One year in the data carries a planted disruption: its aid offers go out weeks late, the way they did nationally in spring 2024.

The data is built to be cleaned. The generator starts from the totals the college "reported" for each class ([`data/seeds/reported_totals.csv`](data/seeds/reported_totals.csv)) and buries them under the flaws real exports carry: duplicate person records, students who applied twice, staff test records, decisions entered and never released, payments submitted twice, and timestamps in the wrong time zone. The SQL has to clean all of that to get the reported totals back, the way an office reconciles its own system to the figures it filed.

Two cautions follow from that design, and they apply to everything below.

- The totals and the flaws were made in the same project. Matching the totals shows that the SQL undoes what the generator planted. It does not show that these are the right rules for any real system.
- The accuracy figures describe the method on invented data. They are not evidence about any college.

## The questions it answers

| Question | Where |
|---|---|
| Where does the class stand today against the same date last year, at each stage? | Report, stage cards and pacing chart; `mart_pacing` |
| Which rounds, territories, and student groups are ahead or behind? | Report, breakdown table; `mart_pacing` |
| Is last year a fair comparison this week? | Notes shown on the report: analyst notes in [`data/seeds/cycle_notes.csv`](data/seeds/cycle_notes.csv), and generated notes when a decision release fell on a different day |
| Where will the class land, and how sure is that? | Report, projection section; `mart_projection`, `mart_projection_model` |
| How wrong has each projection method been in the past? | Report, back-test; `mart_backtest` |
| Does the projection treat groups of students differently? | Report, bias check; `mart_calibration` |
| Which admitted students have not replied, by territory? | Report, undecided admits; `mart_open_by_territory` |
| One-off questions from staff | [`QUERY_LOG.md`](QUERY_LOG.md), seven worked requests |

## What it demonstrates

| Skill | Where to look |
|---|---|
| A reporting environment: raw exports in, cleaned model, marts, one refresh command | [`Makefile`](Makefile), [`pipeline/`](pipeline/), [`sql/`](sql/) |
| SQL: joins across three systems, common table expressions, window functions (`ROW_NUMBER`, `FIRST_VALUE`, `LAG`, `LEAD`, running `SUM`), a recursive calendar, point-in-time logic | [`sql/01_staging.sql`](sql/01_staging.sql) to [`sql/04_projection.sql`](sql/04_projection.sql) |
| Using AI to generate queries, with the AI's work verified | [`AI_WORKFLOW.md`](AI_WORKFLOW.md), [`QUERY_LOG.md`](QUERY_LOG.md), [`pipeline/checks.py`](pipeline/checks.py) |
| Gathering requirements before writing a query | [`REPORT_REQUEST.md`](REPORT_REQUEST.md) |
| Data integrity, standard definitions, a data dictionary | [`DATA_DICTIONARY.md`](DATA_DICTIONARY.md), 32 automated checks |
| Predictive reporting, tested against what happened | [`pipeline/model.py`](pipeline/model.py), back-test on the report |
| Checking a model for bias across student groups | [`pipeline/model.py`](pipeline/model.py), bias check on the report |
| A self-service dashboard and a leadership summary | [`docs/`](docs/) |
| Training staff to read the report and to use AI responsibly with student data | [`STAFF_GUIDE.md`](STAFF_GUIDE.md) |
| Tidy exports for Tableau, Power BI, or Excel | [`data/marts/`](data/marts/), [`TABLEAU.md`](TABLEAU.md) |
| Privacy by design | Synthetic records only; a check fails the build if any address is not on a reserved example domain |

## Rebuild it from nothing

```
make all
```

It needs Python 3.9 or later and nothing else: no packages, no accounts, no downloads. The whole run takes about two minutes, most of it the no-hindsight check.

| Step | Command | What it does |
|---|---|---|
| Data | `make data` | Generates the seven export files (about 93,000 people and 32,000 application files). Seeded, so a repeat run on the same Python version is identical |
| Load | `make load` | Loads the exports into a SQLite database, untouched |
| Build | `make build` | Runs the SQL: six cleaning rules, the core model, weekly pacing, two projections |
| Model | `make model` | Fits the yield model, back-tests all three projections, runs the bias check |
| Export | `make export` | Writes the marts as CSV and the one data file the pages read |
| Check | `make check` | Runs 32 accuracy checks; exits with an error if any fail |
| Log | `make log` | Rebuilds the query log from the live results |

To move the example college to another state, change `home_state` in [`data/seeds/settings.csv`](data/seeds/settings.csv) and run `make all`. In-state counts and the Home state territory follow.

## How it is organized

```
pipeline/      generate, load, build, model, export, checks, query log, seed study (Python standard library only)
sql/           01 cleaning rules, 02 core model, 03 pacing, 04 projection
sql/requests/  seven staff questions, one query each
data/seeds/    reported totals, key dates, territories, settings, analyst notes, the class goal
data/sample/   the first 25 rows of each export, so the shapes can be read here
data/marts/    the finished tables as CSV
docs/          the report, the leadership summary, and the methods page
```

The full exports are not stored in the repository. `make data` rebuilds them.

## How the work is checked

Four ideas carry most of the weight. All of them run in [`pipeline/checks.py`](pipeline/checks.py).

1. **Reconcile.** The cleaned model must reproduce all fifteen reported totals exactly, and leaving out any one of five cleaning rules must break the match. (The time-zone rule and the state rule cannot move a total. They are tested by the next idea.)
2. **Second way.** The counts on the pacing report, the application states behind the projection, and every staff request are recomputed in plain Python straight from the raw files, with no SQL. The two answers must match.
3. **No hindsight.** Everything dated on or after a report date is deleted from the raw files, for every class. The whole model is rebuilt on what is left, and that date's pacing figures, projections, and yield model must not change. The standard run does this for eight report dates. `make check-every-week` does it for all 59; the last full run, on November 14, 2026, compared 18,090 figures and none moved.
4. **Add up.** Every breakdown sums to its total, and every application is in exactly one state each week.

What the checks do not do: the projections and the yield model are not recomputed a second way. They are tested by the back-test, not by an independent implementation.

The no-hindsight check caught a real error during the build, and an independent review caught more. Both are written up in [`AI_WORKFLOW.md`](AI_WORKFLOW.md).

## What the back-test found

Each projection was made every week using only what was known that week, then compared with the class that enrolled. The figures are the average miss, in students, across the six report dates between Regular Decision offers and the deposit deadline. Each class enrolled about 550 students.

The comparison is like for like: in each row, all three methods learned from the same earlier class.

| Class projected | Learned from | Ratio | Pipeline (SQL) | Yield model |
|---|---|---|---|---|
| Fall 2025 | Fall 2023, a normal year | 29.3 | 2.6 | 7.1 |
| Fall 2025 | Fall 2024, the late-aid year | 105.2 | 28.6 | 28.0 |
| Fall 2025 | Both | | | 7.3 |
| Fall 2024, the late-aid year | Fall 2023 | 64.6 | 31.5 | 35.1 |

- **Ratio:** net deposits to date, scaled by how much the earlier class still had to come.
- **Pipeline:** every application's current state, times how often that state led to enrollment in the earlier class. Plain SQL.
- **Yield model:** a logistic regression on admitted students who have not replied.

That table is one random seed, which is one draw. [`pipeline/seed_study.py`](pipeline/seed_study.py) rebuilds the whole project on 20 seeds and repeats the back-test. The same table across the 20, as the median miss with the lowest and highest in brackets:

| Class projected | Learned from | Ratio | Pipeline (SQL) | Yield model |
|---|---|---|---|---|
| Fall 2025 | Fall 2023, a normal year | 22.4 (13.4 to 47.7) | 7.0 (2.6 to 16.4) | 9.3 (4.6 to 26.6) |
| Fall 2025 | Fall 2024, the late-aid year | 84.8 (66.4 to 109.3) | 23.8 (9.2 to 38.5) | 22.1 (7.7 to 31.7) |
| Fall 2025 | Both | | | 10.9 (6.8 to 20.9) |
| Fall 2024, the late-aid year | Fall 2023 | 59.9 (38.0 to 82.8) | 20.9 (8.9 to 34.4) | 30.1 (19.0 to 50.1) |

The shipped seed is the pipeline's best result of the 20 in the first row (2.6), so that single figure flatters it. The medians are the fairer reading.

What the two tables say, plainly.

- **The year you compare with matters more than the method.** Scaled against a normal year, the SQL pipeline's median miss was 7 students. Scaled against the late-aid year, the same SQL missed by 24. On April 14, 2025, in the shipped data, net deposits were 15 percent ahead of the late-aid class, and the 2025 class finished 4 percent smaller than that class.
- **The simple SQL method held its own.** With a comparable baseline, the pipeline and the yield model were close, and the pipeline was a little better (median 7.0 against 9.3). The model did not earn its extra complexity on accuracy.
- **What the model adds is that it can learn from more than one class.** Learning from both earlier classes its median miss was 11, where the pipeline has to pick one class and misses by 24 if it picks the disrupted one.
- **The ratio method is the one most offices start with, and it was the worst in every row.**
- **Nothing projected the late-aid year well.** The best method's median miss for that class was 21 students, and the yield model was worse than the SQL method there. A model trained on a normal year cannot know that aid offers will be late.

Three more things the build reports on itself.

- **The model says when it is out of its depth.** A feature that almost no student in the earlier classes had is not estimated. When many students in the class being projected have it, the week carries a warning. In five of the six reply-window weeks of the late-aid class, 17 to 62 percent of undecided admits were aid applicants still waiting for an offer, a position no student in the earlier class had been in. Across the 20 seeds the warning appeared in 100 of 120 late-aid weeks and in none of the 120 normal-year weeks.
- **The range is honest about its limits.** It covers chance in how undecided admits reply and the uncertainty in the fitted model, and it holds the rest of the projection fixed. In the shipped data the final class fell inside the 90 percent range in 5 of 6 weeks for the normal year and 3 of 6 for the late-aid year. Across the 20 seeds it was 105 of 120 weeks (88 percent) for the normal year and 77 of 120 (64 percent) for the late-aid year.
- **The bias check found the students the late-aid year affected.** For that class, both methods under-predicted enrollment among aid applicants by 2.5 to 4.9 points in the weeks before the deadline. No group was flagged for the yield model in the normal year.

The seed study's rows are in [`data/marts/seed_study.csv`](data/marts/seed_study.csv). `make seeds` reruns it.

## Limits

- Synthetic data. The method is real; the accuracy numbers are not evidence about any college.
- The generator's yield behavior is steady from year to year, apart from the planted late-aid year, and that scenario changes the timing of deposits, not how many students enroll. Real yield moves for reasons no model sees, so real errors would be larger than the normal-year figures here.
- Three classes. A real back-test would use more years.
- The yield model is fitted week by week on the same calendar week of earlier classes. When an earlier class's events fell on different days (a release, an admitted student day), the weeks are not quite the same point. The report notes release shifts; it does not correct for them.
- Before Regular Decision offers go out, the projection assumes last year's admit rates. It is a planning number, not a forecast, because how many students to admit is a decision.
- The pipeline is built as a replay of finished classes. It has been run on cut-off copies of the data for every report date, but not against a live system.
- The example has no race or ethnicity field. A real bias check would add the institution's own reporting categories.
- The class goal of 550 is invented, like everything else.

## License

Code: MIT License. See [`LICENSE`](LICENSE).
