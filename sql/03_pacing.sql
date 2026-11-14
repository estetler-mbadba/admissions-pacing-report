-- 03_pacing.sql
-- The weekly pacing report: how many people had reached each stage by each report date,
-- for every class, cut six ways, with the same point in the two earlier classes alongside.

-- ---------------------------------------------------------------------------------------------
-- fact_event: one row per milestone reached. A cancelled deposit is a second row counted as -1,
-- so "deposits" is always net of students who have since withdrawn.
-- Dimensions that are not known at a stage are NULL (an inquiry has no round).
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS fact_event;
CREATE TABLE fact_event AS
SELECT 'inquiries' AS stage, cycle, inquiry_date AS event_date, 1 AS n,
       residency, territory, NULL AS round, NULL AS first_gen, NULL AS aid_intent
FROM fact_inquiry
UNION ALL
SELECT 'visits', cycle, visit_date, 1, residency, territory, NULL, NULL, NULL
FROM fact_visit
UNION ALL
SELECT 'applications', cycle, submit_date, 1, residency, territory, round, first_gen, aid_intent
FROM fact_application
UNION ALL
SELECT 'completed', cycle, complete_date, 1, residency, territory, round, first_gen, aid_intent
FROM fact_application WHERE complete_date IS NOT NULL
UNION ALL
SELECT 'admits', cycle, admit_date, 1, residency, territory, round, first_gen, aid_intent
FROM fact_application WHERE admit_date IS NOT NULL
UNION ALL
SELECT 'deposits', cycle, deposit_date, 1, residency, territory, round, first_gen, aid_intent
FROM fact_application WHERE deposit_date IS NOT NULL
UNION ALL
SELECT 'deposits', cycle, cancel_date, -1, residency, territory, round, first_gen, aid_intent
FROM fact_application WHERE deposit_date IS NOT NULL AND cancel_date IS NOT NULL;

-- ---------------------------------------------------------------------------------------------
-- mart_pacing: running totals by report week.
-- 1. Unpivot the five dimensions into (dim, dim_value) rows.
-- 2. Put each event in the first report week that includes it.
-- 3. Lay the result over a full grid, so a week with no activity still has a row.
-- 4. Running total with a window function; LAG across classes brings in the same week one and
--    two years earlier.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS mart_pacing;
CREATE TABLE mart_pacing AS
WITH unpivoted AS (
    SELECT stage, cycle, event_date, n, 'overall' AS dim, 'All' AS dim_value FROM fact_event
    UNION ALL SELECT stage, cycle, event_date, n, 'round',      round      FROM fact_event WHERE round IS NOT NULL
    UNION ALL SELECT stage, cycle, event_date, n, 'residency',  residency  FROM fact_event
    UNION ALL SELECT stage, cycle, event_date, n, 'territory',  territory  FROM fact_event
    UNION ALL SELECT stage, cycle, event_date, n, 'first_gen',  first_gen  FROM fact_event WHERE first_gen IS NOT NULL
    UNION ALL SELECT stage, cycle, event_date, n, 'aid_intent', aid_intent FROM fact_event WHERE aid_intent IS NOT NULL
),
week_span AS (
    -- Each report week covers the days after the previous report date, up to the day before this one.
    SELECT cycle, week_index, as_of_date,
           LAG(as_of_date) OVER (PARTITION BY cycle ORDER BY week_index) AS previous_as_of_date
    FROM dim_week
),
weekly AS (
    SELECT u.stage, u.cycle, u.dim, u.dim_value, w.week_index, SUM(u.n) AS n_new
    FROM unpivoted u
    JOIN week_span w
      ON w.cycle = u.cycle
     AND u.event_date < w.as_of_date
     AND (w.previous_as_of_date IS NULL OR u.event_date >= w.previous_as_of_date)
    GROUP BY u.stage, u.cycle, u.dim, u.dim_value, w.week_index
),
grid AS (
    SELECT s.stage, s.dim, s.dim_value, w.cycle, w.week_index, w.as_of_date
    FROM (SELECT DISTINCT stage, dim, dim_value FROM unpivoted) s
    CROSS JOIN dim_week w
),
running AS (
    SELECT g.stage, g.dim, g.dim_value, g.cycle, g.week_index, g.as_of_date,
           coalesce(k.n_new, 0) AS n_new,
           SUM(coalesce(k.n_new, 0)) OVER (
               PARTITION BY g.stage, g.dim, g.dim_value, g.cycle
               ORDER BY g.week_index
           ) AS n_to_date
    FROM grid g
    LEFT JOIN weekly k
           ON k.stage = g.stage AND k.dim = g.dim AND k.dim_value = g.dim_value
          AND k.cycle = g.cycle AND k.week_index = g.week_index
)
SELECT stage, dim, dim_value, cycle, week_index, as_of_date, n_new, n_to_date,
       LAG(n_to_date, 1) OVER same_week AS n_one_year_before,
       LAG(n_to_date, 2) OVER same_week AS n_two_years_before
FROM running
WINDOW same_week AS (PARTITION BY stage, dim, dim_value, week_index ORDER BY cycle);

CREATE INDEX ix_pacing ON mart_pacing (cycle, week_index, stage, dim);

-- ---------------------------------------------------------------------------------------------
-- mart_cycle_totals: the end-of-cycle count for every class, next to the figure the college reported.
-- This is the table the reconciliation check reads.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS mart_cycle_totals;
CREATE TABLE mart_cycle_totals AS
WITH counted AS (
    SELECT cycle, 'applications' AS measure, SUM(is_reportable) AS model_value FROM fact_application GROUP BY cycle
    UNION ALL
    SELECT cycle, 'admits', SUM(admit_date IS NOT NULL AND is_reportable) FROM fact_application GROUP BY cycle
    UNION ALL
    SELECT cycle, 'enrolled', SUM(is_enrolled) FROM fact_application GROUP BY cycle
    UNION ALL
    SELECT cycle, 'ed_applications', SUM(is_reportable AND round_group = 'Early Decision') FROM fact_application GROUP BY cycle
    UNION ALL
    SELECT cycle, 'ed_admits', SUM(admit_round = 'Early Decision') FROM fact_application GROUP BY cycle
)
SELECT c.cycle, c.measure, c.model_value,
       CAST(p.value AS INTEGER) AS reported_value,
       c.model_value - CAST(p.value AS INTEGER) AS difference,
       p.source
FROM counted c
JOIN seed_reported_totals p ON CAST(p.cycle AS INTEGER) = c.cycle AND p.measure = c.measure;

-- ---------------------------------------------------------------------------------------------
-- mart_cleaning: what each cleaning rule removed, by class. Raw rows in, counted rows out.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS mart_cleaning;
CREATE TABLE mart_cleaning AS
WITH raw_apps AS (
    SELECT a.application_id, CAST(substr(a.entry_term, 6) AS INTEGER) AS cycle, a.submitted_utc,
           coalesce(p.tags, '') LIKE '%Test Record%' AS is_test
    FROM raw_application a
    JOIN raw_person p ON p.person_id = a.person_id
)
SELECT cycle, 1 AS step, 'Application rows in the export' AS label, COUNT(*) AS n FROM raw_apps GROUP BY cycle
UNION ALL
SELECT cycle, 2, 'Started but never submitted', -SUM(submitted_utc IS NULL AND NOT is_test) FROM raw_apps GROUP BY cycle
UNION ALL
SELECT cycle, 3, 'Staff test records', -SUM(is_test) FROM raw_apps GROUP BY cycle
UNION ALL
SELECT r.cycle, 4, 'Second file from the same person',
       -(SUM(r.submitted_utc IS NOT NULL AND NOT r.is_test) - (SELECT COUNT(*) FROM stg_application s WHERE s.cycle = r.cycle))
FROM raw_apps r GROUP BY r.cycle
UNION ALL
SELECT cycle, 5, 'Submitted applications, one per person', COUNT(*) FROM fact_application GROUP BY cycle
UNION ALL
SELECT cycle, 6, 'Never completed', -SUM(is_reportable = 0) FROM fact_application GROUP BY cycle
UNION ALL
SELECT cycle, 7, 'Reportable applications', SUM(is_reportable) FROM fact_application GROUP BY cycle;
