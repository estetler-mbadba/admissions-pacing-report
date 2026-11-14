-- Request 04
-- Question:  "How many students have we admitted so far?"
-- Asked by:  Vice President for Enrollment, April 14, 2025.
-- Answer:    Applicants in the fall 2025 class whose offer had been released before the report date.
-- The trap:  Counting rows in the decision table where the code is ADMIT. That count includes
--            offers entered and then replaced before release, staff test records, and (in a
--            busier week) offers confirmed but not yet released. Both counts are shown.
WITH params AS (
    SELECT '2025-04-14' AS report_date
),
admit_rows AS (
    SELECT COUNT(*) AS n
    FROM raw_decision d
    JOIN raw_application a ON a.application_id = d.application_id
    CROSS JOIN params p
    WHERE a.entry_term = 'Fall 2025'
      AND d.decision_code = 'ADMIT'
      AND d.confirmed_date < p.report_date
),
released_offers AS (
    SELECT COUNT(*) AS n
    FROM fact_application a
    CROSS JOIN params p
    WHERE a.cycle = 2025
      AND a.admit_date < p.report_date
)
SELECT 'Rows with the code ADMIT (the trap)' AS method, n FROM admit_rows
UNION ALL
SELECT 'Applicants with a released offer', n FROM released_offers;
