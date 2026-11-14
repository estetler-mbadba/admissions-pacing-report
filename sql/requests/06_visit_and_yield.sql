-- Request 06
-- Question:  "Do admitted students who visited campus enroll more often?"
-- Asked by:  Director of Campus Visits, building next year's budget request.
-- Answer:    Regular Decision offers in each class, split by whether the student had visited
--            before the offer, with the share who enrolled.
-- The trap:  Reading this as proof that visits cause enrollment. Students who are already
--            interested are the ones who visit. The table shows an association; a budget case
--            needs to say so.
SELECT cycle,
       CASE WHEN first_visit_date < admit_date THEN 'Visited before the offer'
            ELSE 'Did not visit before the offer' END           AS visit_status,
       COUNT(*)                                                 AS offers,
       SUM(is_enrolled)                                         AS enrolled,
       ROUND(100.0 * SUM(is_enrolled) / COUNT(*), 1)            AS yield_pct
FROM fact_application
WHERE admit_round = 'Regular Decision'
GROUP BY cycle, visit_status
ORDER BY cycle, visit_status DESC;
