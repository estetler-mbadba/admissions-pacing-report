-- Request 03
-- Question:  "What share of this year's applicants never contacted us before they applied?"
-- Asked by:  Director of Recruitment, planning travel for next fall.
-- Answer:    Applicants in the fall 2025 class with no inquiry record before the application,
--            by round.
-- The trap:  Reading the source field on the application's own person record. When the inquiry
--            form and the application created two records for one student, the application's
--            record says "Common App" and the student looks like a stealth applicant. The two
--            records have to be merged first (sql/01_staging.sql, rule 2).
SELECT a.round,
       COUNT(*)                                                     AS applicants,
       SUM(a.inquiry_date IS NULL)                                  AS stealth_applicants,
       ROUND(100.0 * SUM(a.inquiry_date IS NULL) / COUNT(*), 1)     AS stealth_pct,
       SUM(p.first_source IN ('Common App', 'Coalition', 'QuestBridge')) AS stealth_if_records_were_not_merged
FROM fact_application a
JOIN raw_application r ON r.application_id = a.application_id
JOIN raw_person p      ON p.person_id = r.person_id
WHERE a.cycle = 2025
GROUP BY a.round
ORDER BY a.round;
