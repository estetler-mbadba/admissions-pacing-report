# Report request: a worked example

Most wrong numbers start as an unclear question. This is the one-page form used to pin a request down before any query is written, filled in for the first request in the [query log](QUERY_LOG.md). The college and the office are invented, and the data is synthetic.

## The request

| | |
|---|---|
| **Asked by** | Director of Admissions |
| **Date asked** | Thursday, April 10, 2025 |
| **Needed by** | Monday, April 14, 2025, 9:00 a.m. (weekly enrollment meeting) |
| **The question, in the asker's words** | "How are in-state deposits pacing against last year?" |
| **The decision it supports** | Whether to move two counselors' calling hours to in-state admits for the last two weeks before May 1 |

## What we agreed before writing anything

| Point | Agreed answer | Why it had to be asked |
|---|---|---|
| What is a deposit? | Net deposits: paid, less anyone who has since cancelled | "Deposits" could mean payments received. A cancelled student is not coming. |
| Who is an in-state student? | A U.S. student whose home state is the college's state | An international student at an in-state boarding school belongs to the International territory. |
| "Against last year" at what point? | The same month and day, April 14, in each year | Last year's final number includes two more weeks of deposits and the summer. |
| Which years? | Last year and the year before | Last year's aid offers went out late, so its April deposits ran behind. One year alone would mislead. |
| How exact? | Counts, not percentages | The numbers are small. A change of four students is close to a 10 percent swing. |
| One answer or a standing report? | One answer now. If it is asked again, it goes on the weekly report | Do not build a dashboard for a question asked once. |

## What was delivered

- **The answer:** 39 net deposits from in-state students on April 14, 2025, against 47 on the same date in 2024 and 46 in 2023. In-state is 8 behind last year and 7 behind the year before.
- **The caution sent with it:** Last year's aid offers went out late, which held its April count down. So the real gap to last year is more likely wider than 8 than narrower. Both comparisons point the same way.
- **The query:** [`sql/requests/01_in_state_deposits_pacing.sql`](sql/requests/01_in_state_deposits_pacing.sql)
- **How it was checked:** Recounted in plain Python from the raw export files. The two answers match ([`pipeline/checks.py`](pipeline/checks.py), check "01 In-state deposits against last year").
- **Where it lives now:** The same figures are on the weekly report: select Net deposits and break down by Residency.

## Sign-off

| | |
|---|---|
| **Does this answer the question you asked?** | To be confirmed by the asker |
| **Follow-up requested** | Add residency as a standing breakdown on the weekly report (done) |

## The blank form

```
Asked by:
Date asked:                         Needed by:
The question, in your words:
The decision it supports:

Before I start, I will confirm with you:
  1. The definition of each thing being counted
  2. Who is in and who is out
  3. The point in time, and what it is compared with
  4. How exact the answer needs to be
  5. Whether this is one answer or a standing report

Delivered:
  The answer:
  Cautions:
  The query, and how it was checked:
```
