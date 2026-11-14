-- 02_core.sql
-- The model the reports read from: one row per application with every milestone date,
-- one row per inquiry, one row per campus visit, and the calendar of report dates.

-- ---------------------------------------------------------------------------------------------
-- fact_application: one row per counted application, with its milestone dates side by side.
-- A NULL date means the milestone has not happened.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS fact_application;
CREATE TABLE fact_application AS
WITH milestones AS (
    SELECT application_id,
           MIN(CASE WHEN decision_code = 'ADMIT'    THEN released_date END) AS admit_date,
           MIN(CASE WHEN decision_code = 'DENY'     THEN released_date END) AS deny_date,
           MIN(CASE WHEN decision_code = 'DEFER'    THEN released_date END) AS defer_date,
           MIN(CASE WHEN decision_code = 'WAITLIST' THEN released_date END) AS waitlist_date,
           MIN(CASE WHEN decision_code = 'WL_ACCEPT' THEN released_date END) AS waitlist_accept_date,
           MIN(CASE WHEN decision_code IN ('DECLINE', 'NORESPONSE') THEN released_date END) AS offer_closed_date,
           MIN(CASE WHEN decision_code = 'WITHDRAW' THEN released_date END) AS withdraw_date,
           MIN(CASE WHEN decision_code = 'CANCEL'   THEN released_date END) AS cancel_date
    FROM stg_decision
    GROUP BY application_id
),
touches AS (
    SELECT a.application_id,
           MIN(CASE WHEN i.type = 'Campus visit'         THEN i.event_date END) AS first_visit_date,
           MIN(CASE WHEN i.type = 'Interview'            THEN i.event_date END) AS interview_date,
           MIN(CASE WHEN i.type = 'Admitted student day' THEN i.event_date END) AS admitted_event_date
    FROM stg_application a
    JOIN stg_interaction i ON i.person_id = a.person_id AND i.cycle = a.cycle
    GROUP BY a.application_id
)
SELECT a.application_id,
       a.person_id,
       a.cycle,
       a.round,
       CASE WHEN a.round = 'RD' THEN 'Regular Decision' ELSE 'Early Decision' END AS round_group,
       a.platform,
       p.residency,
       p.territory,
       p.state_code,
       CASE a.first_gen WHEN 'Y' THEN 'First generation' ELSE 'Not first generation' END AS first_gen,
       CASE a.aid_intent WHEN 'Y' THEN 'Applying for aid' ELSE 'Not applying for aid' END AS aid_intent,
       CASE WHEN f.pell_eligible = 'Y' THEN 'Pell eligible'
            WHEN f.application_id IS NOT NULL THEN 'Other aid applicant'
            ELSE 'No aid application' END AS aid_group,
       f.need_band,
       f.offer_date AS aid_offer_date,
       CASE WHEN ath.person_id IS NOT NULL THEN 1 ELSE 0 END AS is_athlete,
       a.academic_interest,
       a.reader_rating,
       CASE WHEN p.is_inquiry = 1 THEN p.first_seen_date END AS inquiry_date,
       t.first_visit_date,
       t.interview_date,
       t.admitted_event_date,
       a.submit_date,
       a.complete_date,
       m.defer_date,
       m.waitlist_date,
       m.waitlist_accept_date,
       m.deny_date,
       m.admit_date,
       CASE WHEN m.admit_date IS NULL THEN NULL
            WHEN m.waitlist_date < m.admit_date THEN 'Waitlist'
            WHEN m.defer_date < m.admit_date OR a.round = 'RD' THEN 'Regular Decision'
            ELSE 'Early Decision' END AS admit_round,
       m.offer_closed_date,
       m.withdraw_date,
       d.deposit_date,
       m.cancel_date,
       -- The count a college reports to the federal survey: a complete file whose applicant was
       -- notified of admission, non-admission, or a waitlist place, or whose application was
       -- withdrawn. A file that never became complete is not an application for this purpose.
       CASE WHEN a.complete_date IS NOT NULL
             AND coalesce(m.admit_date, m.deny_date, m.waitlist_date, m.withdraw_date) IS NOT NULL
            THEN 1 ELSE 0 END AS is_reportable,
       CASE WHEN d.deposit_date IS NOT NULL AND m.cancel_date IS NULL THEN 1 ELSE 0 END AS is_enrolled
FROM stg_application a
JOIN stg_person p        ON p.person_id = a.person_id
LEFT JOIN milestones m   ON m.application_id = a.application_id
LEFT JOIN touches t      ON t.application_id = a.application_id
LEFT JOIN stg_deposit d  ON d.application_id = a.application_id
LEFT JOIN stg_aid f      ON f.application_id = a.application_id
LEFT JOIN stg_athlete ath ON ath.person_id = a.person_id AND ath.cycle = a.cycle;

CREATE UNIQUE INDEX ix_fact_app ON fact_application (application_id);
CREATE INDEX ix_fact_app_cycle ON fact_application (cycle);

-- ---------------------------------------------------------------------------------------------
-- fact_inquiry: one row per person who entered the system some way other than an application.
-- A person whose first contact was the application itself is a "stealth applicant", not an inquiry.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS fact_inquiry;
CREATE TABLE fact_inquiry AS
SELECT person_id, cycle, first_seen_date AS inquiry_date, first_source, residency, territory
FROM stg_person
WHERE is_inquiry = 1;

DROP TABLE IF EXISTS fact_visit;
CREATE TABLE fact_visit AS
SELECT i.interaction_id, i.person_id, i.cycle, i.event_date AS visit_date, p.residency, p.territory
FROM stg_interaction i
JOIN stg_person p ON p.person_id = i.person_id
WHERE i.type = 'Campus visit';

-- ---------------------------------------------------------------------------------------------
-- dim_cycle: one row per class. A class is finished once its census date is before the day the
-- exports were taken (data/seeds/settings.csv). Only a finished class has a final enrollment,
-- so only a finished class can serve as a baseline or be scored in the back-test.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS dim_cycle;
CREATE TABLE dim_cycle AS
SELECT CAST(c.cycle AS INTEGER) AS cycle,
       c.event_date             AS census_date,
       c.event_date < s.value   AS is_finished
FROM seed_cycle_calendar c
JOIN seed_settings s ON s.key = 'export_date'
WHERE c.event = 'census';

-- ---------------------------------------------------------------------------------------------
-- dim_week: the report calendar.
-- The newest class sets the dates: every Monday from the week the application opens to the week
-- after census. Each earlier class is read on the same month and day one or two years before,
-- so fixed deadlines (November 15, January 15, May 1) line up across years.
-- A report dated Monday counts everything through Sunday night.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS dim_week;
CREATE TABLE dim_week AS
WITH RECURSIVE
report AS (
    SELECT MAX(CAST(cycle AS INTEGER)) AS report_cycle FROM seed_cycle_calendar
),
bounds AS (
    SELECT r.report_cycle,
           date(MAX(CASE WHEN c.event = 'cycle_start' THEN c.event_date END), 'weekday 1')            AS first_monday,
           date(MAX(CASE WHEN c.event = 'census'      THEN c.event_date END), '+1 day', 'weekday 1') AS last_monday
    FROM seed_cycle_calendar c
    JOIN report r ON CAST(c.cycle AS INTEGER) = r.report_cycle
),
mondays (week_index, report_date) AS (
    SELECT 0, first_monday FROM bounds
    UNION ALL
    SELECT week_index + 1, date(report_date, '+7 days')
    FROM mondays, bounds
    WHERE report_date < bounds.last_monday
),
cycles AS (
    SELECT DISTINCT CAST(cycle AS INTEGER) AS cycle FROM seed_cycle_calendar
)
SELECT m.week_index,
       c.cycle,
       date(m.report_date, printf('-%d years', b.report_cycle - c.cycle)) AS as_of_date,
       m.report_date
FROM mondays m
CROSS JOIN cycles c
CROSS JOIN bounds b;

CREATE UNIQUE INDEX ix_week ON dim_week (cycle, week_index);
CREATE INDEX ix_week_date ON dim_week (cycle, as_of_date);
