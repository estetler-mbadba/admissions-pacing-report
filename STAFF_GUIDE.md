# Staff guide: reading the pacing report, and using AI with student data

A short guide for admissions and enrollment staff. It takes about ten minutes. The report it describes runs on synthetic data, but the habits apply to any pacing report.

## Part 1. Reading the report

### Five things to know

1. **The report is dated Monday and counts through Sunday night.** A deposit paid Monday morning is in next week's report.
2. **Every comparison is to the same date in an earlier year, not to that year's final number.** "Up 10 percent" means up against where that class stood on this date.
3. **Deposits are net.** A student who deposits and then cancels comes off. The number can go down.
4. **Applications on the report are higher than the number we publish.** The report counts every submitted application. The published count includes only completed files that received a decision.
5. **A projection is a range, not a promise.** Read the range and the back-test before the single number.

### Check whether last year is a fair comparison

Before reacting to a gap, look for a note above the chart. The office keeps a list of weeks when a class behaved differently for a known reason: a deadline that moved, decisions released on a different day, aid offers that went out late.

In the example data, the fall 2024 class had aid offers go out three to six weeks late, so its April deposits ran behind. On April 14, this year's deposits look 15 percent ahead of that class. Against the class before it, which had normal timing, they are 6 percent ahead. The first number flatters this year. When a note applies, switch "Compare with" to the other year and read both.

The report also adds its own note when a decision release fell on a different day than in the comparison year. For about two weeks after a release, one class has simply had more days for offers to be read and deposits to arrive.

### Reading a breakdown

- Small groups swing. Four fewer deposits in a territory of 40 is a 10 percent drop and may be nothing.
- A territory can be down the most students and still be closest to last year's pace. Read the percent and the count together.
- Breakdowns by round, residency, territory, first generation, and aid application always add up to the total. If you build your own cut and it does not, something is being counted twice.
- The round breakdown is by the round a student applied in. A student deferred from Early Decision I and admitted in March shows as an Early Decision I offer.

### Reading the projection

The report shows up to three projections.

| Projection | How it works | When to use it |
|---|---|---|
| **Ratio** | Deposits so far, scaled by how much last year still had to come | A quick sanity check. It is badly wrong whenever last year's timing was unusual |
| **Pipeline** | Every application's current state, times how often that state led to enrollment last year | All year. Before offers go out it assumes last year's admit rates, so it is a planning number |
| **Yield model** | A statistical model of which undecided admits will enroll | Only between Regular Decision offers and the deposit deadline. In the back-test it was no more accurate than the pipeline when the pipeline had a comparable year to scale against |

The range around the yield model covers two things: chance in how undecided admits reply, and the uncertainty in the model itself. It holds everything else in the projection fixed, and it does not cover a year that behaves differently from the years the model learned from. The back-test table shows how far off each projection has been.

If the model shows a warning that many students are in a position no earlier class was in, believe the warning over the number.

### What a flag means

The bias check compares how many students in a group the model expected to enroll with how many did, for a class that has already finished. A flag means the gap for that group was at least two percentage points and far larger than chance would produce if the projection were right. The groups overlap and are checked every week, so read flags as a pattern across weeks, not one at a time.

A flag is not a verdict on a group of students. It means the projection is less reliable for that group, usually because something changed for them that year. When a group is flagged, do not lean on the model for decisions that affect that group, and ask what changed.

## Part 2. Using AI with student data

AI tools can draft a query, explain a formula, summarize a table, or write a first version of a report. They are fast and they are often right. These rules keep the fast part from costing a student their privacy or the office its credibility.

### Before you paste anything

1. **Never put information about an identifiable student into an AI tool the college has not approved for student records.** That includes names, IDs, email addresses, essays, recommendation letters, aid details, and any small group where a person could be picked out. Education records are protected by FERPA, and aid information has its own protections.
2. **Describe the shape of the data instead of sharing the data.** "A table with one row per application and columns for round, state, and deposit date" is enough for a tool to write a query.
3. **If you need an example row, make one up.**
4. **Aggregated counts are usually fine. Small cells are not.** A table showing one first-generation student from Wyoming identifies a person.

### After the tool answers

1. **Check the number a second way before you send it.** Count a small case by hand. Compare it with a figure you already trust. Ask whether the total matches the report.
2. **Read for the classic mistakes:** rows doubled by a join, the wrong date field, a comparison to last year's final instead of last year's same date, test records left in.
3. **Say how the number was made.** "Drafted with an AI tool and checked against the weekly report" is honest and takes one line.
4. **You are responsible for what you send.** The tool is not.

### What AI should not decide

- **A model's score is about groups, not a person.** Do not use a yield score to decide whether to admit a student or how much aid to offer. Use it to plan the class and to decide where outreach time goes.
- **Do not let a tool rank or screen applicants.** Reading files is a human judgment the college has to be able to explain.
- **Ask who a number might be wrong about.** If a projection has been less accurate for first-generation students, say so when you present it.

### If something goes wrong

If student information was pasted into a tool it should not have been, tell your supervisor and IT the same day. Early is fixable.

## Where to get help

- Definitions: [`DATA_DICTIONARY.md`](DATA_DICTIONARY.md)
- Asking for a new number: [`REPORT_REQUEST.md`](REPORT_REQUEST.md)
- How the report is checked: [`AI_WORKFLOW.md`](AI_WORKFLOW.md)
