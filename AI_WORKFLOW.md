# How AI was used, and how its work was checked

This project was built by directing an AI coding agent (Claude, from Anthropic). This page says exactly what the agent did, what the checks are, what they caught, what a second agent's review caught that the checks did not, and what a person still has to confirm.

## Who did what

| Step | Who |
|---|---|
| Chose the report, the definitions, and what counts as proof | The author |
| Wrote the data generator, the SQL, the yield model, the checks, and the pages | AI agents, under direction |
| Reviewed the finished pipeline for errors, without seeing how it was built | A second AI agent, given the code and no conclusions |
| Decided which review findings to act on, and how | The author and the first agent |
| Reviewed the wording of every claim | The author, in the review log below |

The author directs the agent to write SQL and reads the result. The author does not claim to have written these queries by hand.

## Why the checks are built the way they are

An AI agent writes plausible SQL quickly. Plausible is not the same as right, and the mistakes it makes are the ones that are hard to see by reading: a join that quietly doubles rows, a filter on the wrong date, a rule that works on today's data and fails on last month's. So the checks do not depend on reading the SQL.

| Idea | What it catches | What it does not |
|---|---|---|
| **Reconcile** to the totals the college reported, and show that leaving out a cleaning rule breaks the match | A rule that drops or doubles a student | Whether the rules suit a real system. The totals and the flaws were made in the same project |
| **Second way:** recompute pacing counts, application states, and staff requests in plain Python from the raw files, with no SQL | A query that is wrong | An error in a rule that both versions follow. The projections and the yield model are not recomputed |
| **No hindsight:** delete everything after a report date, for every class, rebuild, and require that day's report to be unchanged | A rule or feature that uses information from the future | A leak through a field the cut-off does not know how to date |
| **Add up:** every breakdown sums to its total, every application is in exactly one state | Double counting and gaps | |

All 32 checks run with `make check`. The build fails if any of them fails. The no-hindsight check covers eight report dates on a standard run. Run on all 59 dates on November 14, 2026, it compared 18,090 figures and none moved.

## What the checks caught

One real error, found during the build on November 14, 2026.

**The rule.** Some students submit two applications, one through each platform. The first version of cleaning rule 5 kept "the file the office acted on": the one with a released decision.

**What went wrong.** That rule gives the right count at the end of a cycle. But on a December report date, the office has not acted on a Regular Decision file yet. The rule was reaching into the future to choose between the two files.

**How it was found.** The reconciliation passed. The second-way recount passed too, because it followed the same rule. The no-hindsight check failed: with later data deleted, completed-file counts for a December report date moved.

**The fix.** A student's files are now combined. The first file submitted names the application, and a milestone reached on either file counts for the student. That rule gives the same answer on any date, with or without later data.

**The lesson.** Two of the three kinds of check agreed with a wrong answer. The one that caught it tests the property a pacing report depends on most: a report for a given Monday shows only what was known that Monday.

## What an independent review caught that the checks did not

When the pipeline was finished and every check passed, a second AI agent was given the code and asked to find what was wrong. It was not shown the first agent's reasoning or conclusions. It found no wrong total. It found that several claims were stronger than the evidence, and that some checks proved less than their names said. The findings that changed the project:

| Finding | What changed |
|---|---|
| The back-test compared methods that had learned from different years. The yield model had learned from two classes; the SQL projections were scaled against one, and it was the disrupted one. The model's lead was mostly the training data | The back-test is now like for like: every method is scored on each earlier class separately. The conclusion changed. With a comparable baseline, the simple SQL method was more accurate than the model |
| The projection range covered only chance in students' replies, and left out the model's own uncertainty | The range now includes the uncertainty in the fitted model, is shown only where the model is fitted, and says what it holds fixed. How often the final class fell inside it is reported |
| The model scored students on a situation it had never seen (aid applicants with no offer yet) as if it had no effect | A feature with almost no support in the earlier classes is not estimated, and the week carries a warning when many students have it |
| The bias flag ignored the model's uncertainty and the number of tests | The test now includes fit uncertainty and needs three standard deviations, not two |
| "Reportable application" left out complete files withdrawn before a decision, which the federal definition counts | The definition and the data were corrected |
| The no-hindsight check ran on two dates and cut off only the newest class. On early-fall dates the prior class had not reached census, so its "final" enrollment was not yet known | The cut-off now applies to every class, a baseline class is used only after its census, and the check runs on eight dates (all 59 on request) |
| The reconciliation could not fail for four of the six cleaning rules, because the planted duplicates never carried a decision | Half of the planted second files now carry a completed date and a decision, and a new check shows the match breaks without each rule |
| Two fallback rules in the SQL projection caused jumps when a count crossed a threshold | The pace estimate now shrinks smoothly toward 1, and a thin week borrows from the nearest week with enough students |
| Several checks restated their own construction | They were removed or replaced with checks that can fail |
| Admissions realism: offers lapsed only for students who would never deposit; incomplete files stayed in review forever; the waitlist had no accept step; aid records in the late-aid year arrived too early | All four were corrected in the generator |

The review also pointed out that the conclusions rested on one random seed. The back-test was then repeated on 20 seeds (`pipeline/seed_study.py`), and the README reports the medians beside the single-seed figures. Two points cannot be fixed inside this project and are stated as limits in the README: the totals and the flaws come from the same generator, and the late-aid scenario is planted.

**The lesson.** Checks written by the same author as the code share its blind spots. A review that starts from the code and not from the conclusions found problems that 35 passing checks did not.

## What the checks cannot tell you

- Whether the definitions are the ones an office would choose. Those are judgments, written down in [`DATA_DICTIONARY.md`](DATA_DICTIONARY.md) so they can be disputed.
- Whether the methods would be accurate on real data. The data is synthetic, and the generator and the projections were written in the same project. The back-test shows that the methods and their testing work, not how well they would predict a real class.
- Whether the pipeline would run unchanged against a live system. It has been run on cut-off copies of the data, not on a class in progress.

## Rules followed for AI and student data

- No real student record was used at any point. The agents saw only synthetic data they generated.
- The yield model's output describes groups. Nothing in this project scores a student for an admission or aid decision, and the staff guide says not to use it that way.
- The bias check runs on the most recent finished class, since only a finished class has outcomes to compare with. Gaps beyond chance are flagged on the report, not hidden.

## Human review log

These are checks only a person can make. Each is unsigned until the author has done it.

| # | Check | Done by | Date |
|---|---|---|---|
| 1 | I ran `make all` myself and saw 32 of 32 checks pass | | |
| 2 | I changed `home_state` in `data/seeds/settings.csv`, ran `make all`, and saw every check still pass | | |
| 3 | I read the six cleaning rules in `sql/01_staging.sql` and can explain each one | | |
| 4 | I can explain why request 04 gives two different counts of offers | | |
| 5 | I picked one figure on the report and traced it to rows in the sample export files | | |
| 6 | I read the back-test and agree the limits are stated fairly | | |
| 7 | I checked the definition of a reportable application against the current federal survey instructions | | |
| 8 | I read every sentence on the three pages and in these documents for accuracy | | |
