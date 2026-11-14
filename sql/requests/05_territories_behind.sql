-- Request 05
-- Question:  "Which territories are furthest behind on completed files?"
-- Asked by:  Dean of Admissions, the Monday after the Regular Decision deadline (January 20, 2025).
-- Answer:    Completed files by territory on the report date and on the same date a year
--            earlier, ranked from furthest behind.
-- The trap:  Ranking by the raw difference. A large territory can be down the most files and
--            still be closest to last year's pace; the rank here uses percent change.
WITH params AS (
    SELECT '2025-01-20' AS report_date
),
counts AS (
    SELECT a.territory,
           SUM(a.cycle = 2025 AND a.complete_date < p.report_date)                   AS this_year,
           SUM(a.cycle = 2024 AND a.complete_date < date(p.report_date, '-1 year'))  AS last_year
    FROM fact_application a
    CROSS JOIN params p
    GROUP BY a.territory
)
SELECT territory,
       this_year,
       last_year,
       this_year - last_year                                    AS difference,
       ROUND(100.0 * (this_year - last_year) / last_year, 1)    AS pct_change,
       RANK() OVER (ORDER BY 1.0 * (this_year - last_year) / last_year) AS furthest_behind_rank
FROM counts
ORDER BY furthest_behind_rank;
