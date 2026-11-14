-- Request 01
-- Question:  "How are in-state deposits pacing against last year?"
-- Asked by:  Director of Admissions, for the Monday meeting of April 14, 2025.
-- Answer:    Net deposits from in-state students on the report date and on the same month and day
--            in the two earlier classes.
-- The trap:  Comparing today with last year's FINAL number. Last year's final includes May and
--            the summer; today does not. Each class has to be read at the same point.
WITH params AS (
    SELECT '2025-04-14' AS report_date, 2025 AS report_cycle
),
same_point AS (
    SELECT c.cycle,
           date(p.report_date, printf('-%d years', p.report_cycle - c.cycle)) AS as_of_date
    FROM (SELECT DISTINCT cycle FROM fact_application) c
    CROSS JOIN params p
)
SELECT a.cycle,
       s.as_of_date,
       SUM(a.deposit_date < s.as_of_date) AS deposits_paid,
       coalesce(SUM(a.deposit_date < s.as_of_date AND a.cancel_date < s.as_of_date), 0) AS since_cancelled,
       SUM(a.deposit_date < s.as_of_date)
         - coalesce(SUM(a.deposit_date < s.as_of_date AND a.cancel_date < s.as_of_date), 0) AS net_deposits
FROM fact_application a
JOIN same_point s ON s.cycle = a.cycle
WHERE a.residency = 'In state'
GROUP BY a.cycle, s.as_of_date
ORDER BY a.cycle;
