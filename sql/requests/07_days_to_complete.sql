-- Request 07
-- Question:  "How long does it take a file to become complete after it is submitted?"
-- Asked by:  Associate Director for Operations, staffing the processing team for January.
-- Answer:    For each class and round: the median wait in days, the share complete on arrival,
--            and the wait that 90 percent of files beat.
-- The trap:  Using the average. A few files that wait weeks for a transcript pull the average
--            well above what a typical file experiences. SQLite has no MEDIAN function, so the
--            median is taken with ROW_NUMBER.
WITH waits AS (
    SELECT cycle, round,
           julianday(complete_date) - julianday(submit_date) AS days
    FROM fact_application
    WHERE complete_date IS NOT NULL
),
ranked AS (
    SELECT cycle, round, days,
           ROW_NUMBER() OVER (PARTITION BY cycle, round ORDER BY days) AS rn,
           COUNT(*)     OVER (PARTITION BY cycle, round)               AS n
    FROM waits
)
SELECT cycle,
       round,
       n                                                           AS completed_files,
       AVG(days) FILTER (WHERE rn IN ((n + 1) / 2, (n + 2) / 2))   AS median_days,
       ROUND(AVG(days), 1)                                         AS average_days,
       ROUND(100.0 * SUM(days = 0) / n, 1)                         AS pct_complete_on_arrival,
       MAX(CASE WHEN rn = CAST(0.9 * n AS INTEGER) THEN days END)  AS days_90_pct_beat
FROM ranked
GROUP BY cycle, round, n
ORDER BY cycle, round;
