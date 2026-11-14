-- Request 02
-- Question:  "How many files came in on deadline day, and are we counting the ones sent late
--            that night?"
-- Asked by:  Associate Director for Operations, after the January 15 deadline.
-- Answer:    Regular Decision and Early Decision II files by the Eastern date they were sent,
--            and how many of them carry the next day's date in the raw UTC timestamp.
-- The trap:  Taking the date straight from the UTC timestamp. A file sent at 9 p.m. Eastern on
--            January 15 is stamped January 16 in UTC and looks late.
WITH files AS (
    SELECT s.cycle,
           s.submit_date                         AS eastern_date,
           substr(r.submitted_utc, 1, 10)        AS utc_date,
           c.event_date                          AS deadline
    FROM stg_application s
    JOIN raw_application r ON r.application_id = s.application_id
    JOIN seed_cycle_calendar c
      ON CAST(c.cycle AS INTEGER) = s.cycle AND c.event = 'rd_deadline'
    WHERE s.round IN ('RD', 'ED2')
)
SELECT cycle,
       deadline,
       SUM(eastern_date = deadline)                         AS sent_on_deadline_day,
       SUM(eastern_date = deadline AND utc_date > deadline) AS of_those_stamped_next_day_in_utc,
       SUM(eastern_date <= deadline)                        AS on_time,
       SUM(utc_date <= deadline)                            AS on_time_if_utc_date_were_used
FROM files
GROUP BY cycle, deadline
ORDER BY cycle;
