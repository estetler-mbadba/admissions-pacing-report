// Built by pipeline/checks.py.
window.REPORT_CHECKS = {
 "passed": 32,
 "total": 32,
 "generated_on": "2026-11-14",
 "checks": [
  {
   "id": 1,
   "group": "Reconcile",
   "name": "The cleaned model reproduces every total the college reported",
   "passed": true,
   "detail": "15 of 15 totals match exactly"
  },
  {
   "id": 2,
   "group": "Second way",
   "name": "A plain Python recount from the raw files gives the same totals",
   "passed": true,
   "detail": "15 totals recounted without SQL; 0 differ"
  },
  {
   "id": 3,
   "group": "Reconcile",
   "name": "Leaving out any one cleaning rule breaks the match",
   "passed": true,
   "detail": "totals that no longer match without each rule: test records 9, person merge 5, file combine 10, released only 6, deposit once 3"
  },
  {
   "id": 4,
   "group": "Cleaning",
   "name": "Test records, duplicate people, and second files are removed as planted",
   "passed": true,
   "detail": "36 test people dropped; 282 duplicate person records merged; 215 second files combined; Python agrees on both counts"
  },
  {
   "id": 5,
   "group": "Cleaning",
   "name": "Every state resolves to a territory",
   "passed": true,
   "detail": "3707 irregular spellings standardised; 0 unresolved; people per territory match a Python recount"
  },
  {
   "id": 6,
   "group": "Cleaning",
   "name": "Submit dates are Eastern dates, not UTC dates",
   "passed": true,
   "detail": "14192 files moved back to the evening they were sent; Python's time zone database agrees"
  },
  {
   "id": 7,
   "group": "Cleaning",
   "name": "Only released decisions are used",
   "passed": true,
   "detail": "335 unreleased decision rows ignored"
  },
  {
   "id": 8,
   "group": "Cleaning",
   "name": "A deposit is counted once per student",
   "passed": true,
   "detail": "31 repeated payment rows collapsed; Python agrees"
  },
  {
   "id": 9,
   "group": "Cleaning",
   "name": "Aid records match applications despite formatting",
   "passed": true,
   "detail": "18439 of 18553 aid rows matched; 1012 needed the reference cleaned; the other 114 name no application in the export"
  },
  {
   "id": 10,
   "group": "Integrity",
   "name": "Milestones happen in order",
   "passed": true,
   "detail": "0 applications out of order (create, submit, complete, offer, deposit, cancel)"
  },
  {
   "id": 11,
   "group": "Integrity",
   "name": "Every deposit belongs to an admitted student",
   "passed": true,
   "detail": "0 deposits without an offer"
  },
  {
   "id": 12,
   "group": "Integrity",
   "name": "Every email address is on a reserved example domain",
   "passed": true,
   "detail": "person and athletics files checked; the exports hold no names or birth dates"
  },
  {
   "id": 13,
   "group": "Pacing",
   "name": "Running totals never fall, except net deposits",
   "passed": true,
   "detail": "0 negative weeks in stages that can only grow"
  },
  {
   "id": 14,
   "group": "Add up",
   "name": "Every breakdown adds up to the total",
   "passed": true,
   "detail": "4248 stage, class, week, and breakdown combinations; 0 do not add up"
  },
  {
   "id": 15,
   "group": "Second way",
   "name": "Point-in-time counts match a Python recount",
   "passed": true,
   "detail": "180 figures across 10 report dates and 3 classes; 0 differ"
  },
  {
   "id": 16,
   "group": "Pacing",
   "name": "\"Same date last year\" is last year's own figure for that date",
   "passed": true,
   "detail": "0 mismatches between the LAG and a self-join"
  },
  {
   "id": 17,
   "group": "Add up",
   "name": "Every application is in exactly one state each week",
   "passed": true,
   "detail": "29369 applications x 59 weeks = 1732771 rows; 0 duplicates"
  },
  {
   "id": 18,
   "group": "Second way",
   "name": "Application states match a Python recount",
   "passed": true,
   "detail": "82 state counts across 7 report dates and 3 classes; 0 differ"
  },
  {
   "id": 19,
   "group": "Projection",
   "name": "No projection leans on a class that had not reached census",
   "passed": true,
   "detail": "0 projection rows use a baseline whose final enrollment was not yet known"
  },
  {
   "id": 20,
   "group": "Projection",
   "name": "At census the projection equals the enrolled class",
   "passed": true,
   "detail": "largest gap in the final week: 0.00 students"
  },
  {
   "id": 21,
   "group": "Projection",
   "name": "The yield model estimates only what it has seen",
   "passed": true,
   "detail": "probabilities all between 0 and 1; expected enrollments equal their sum; no coefficient fitted on fewer than 20 students"
  },
  {
   "id": 22,
   "group": "No hindsight",
   "name": "Deleting everything after a report date leaves that day's report unchanged",
   "passed": true,
   "detail": "8 report dates, a full rebuild on the cut-off files for each; 2472 figures compared (pacing, projections, yield model); 0 moved"
  },
  {
   "id": 23,
   "group": "Requests",
   "name": "01 In-state deposits against last year",
   "passed": true,
   "detail": "SQL and Python both give 46, 47, 39 net deposits for fall 2023, 2024, 2025"
  },
  {
   "id": 24,
   "group": "Requests",
   "name": "02 Deadline-night files",
   "passed": true,
   "detail": "1109 files in fall 2025 would be misdated by a UTC date"
  },
  {
   "id": 25,
   "group": "Requests",
   "name": "03 Stealth applicants by round",
   "passed": true,
   "detail": "3886 stealth applicants; 75 more would be miscounted without the merge"
  },
  {
   "id": 26,
   "group": "Requests",
   "name": "04 Offers to date, and the trap",
   "passed": true,
   "detail": "3008 released offers; counting ADMIT rows would have said 3040"
  },
  {
   "id": 27,
   "group": "Requests",
   "name": "05 Territories furthest behind",
   "passed": true,
   "detail": "same seven territories, same counts, same order; furthest behind: Home state"
  },
  {
   "id": 28,
   "group": "Requests",
   "name": "06 Campus visits and yield",
   "passed": true,
   "detail": "6 class and visit groups; offers and enrolled match"
  },
  {
   "id": 29,
   "group": "Requests",
   "name": "07 Median days to complete a file",
   "passed": true,
   "detail": "9 class and round groups; medians match Python's statistics.median"
  },
  {
   "id": 30,
   "group": "Outputs",
   "name": "The page data file matches the database",
   "passed": true,
   "detail": "16980 pacing, projection, and model figures compared across all 59 weeks; 0 differ"
  },
  {
   "id": 31,
   "group": "Outputs",
   "name": "Every CSV export holds exactly what its table holds",
   "passed": true,
   "detail": "14 files in data/marts compared cell by cell"
  },
  {
   "id": 32,
   "group": "Outputs",
   "name": "A second run of the generator produces identical files",
   "passed": true,
   "detail": "7 export files compared byte for byte"
  }
 ]
};
