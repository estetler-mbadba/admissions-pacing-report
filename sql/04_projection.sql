-- 04_projection.sql
-- Where will the class land? Two projections written in SQL, so every step can be read:
--
--   Pipeline method  Put every application in one of six states on the report date. Ask how
--                    often applications in that state, that round, and that residency went on to
--                    enroll in an earlier class at the same point. Multiply and add.
--   Ratio method     Net deposits to date, scaled by how much an earlier class still had to come
--                    at the same point. Simple, and only usable once deposits exist.
--
-- Both use only what was known on the report date, plus the full story of an earlier class that
-- had already reached census by then. pipeline/model.py adds a third projection (a yield model
-- for admitted students who have not replied) and tests all three against what happened.

-- ---------------------------------------------------------------------------------------------
-- fact_app_week: the state of every application on every report date.
-- The decision in force on a date is the released decision not yet replaced by a later one.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS fact_app_week;
CREATE TABLE fact_app_week AS
SELECT a.application_id,
       a.cycle,
       w.week_index,
       CASE
           WHEN a.submit_date >= w.as_of_date THEN 'future'       -- has not applied yet
           WHEN s.decision_code IN ('DENY', 'WITHDRAW', 'DECLINE', 'NORESPONSE', 'CANCEL') THEN 'closed'
           WHEN a.deposit_date < w.as_of_date THEN 'deposited'
           WHEN s.decision_code = 'ADMIT' THEN 'open'              -- admitted, no reply yet
           WHEN s.decision_code IN ('WAITLIST', 'WL_ACCEPT') THEN 'waitlist'
           ELSE 'review'                                           -- no decision yet, or deferred
       END AS state
FROM fact_application a
JOIN dim_week w ON w.cycle = a.cycle
LEFT JOIN stg_decision s
       ON s.application_id = a.application_id
      AND s.released_date < w.as_of_date
      AND (s.replaced_date IS NULL OR s.replaced_date >= w.as_of_date);

CREATE INDEX ix_app_week ON fact_app_week (cycle, week_index, state);

-- Counts and eventual enrollments by state and segment, and the same by round alone.
DROP TABLE IF EXISTS proj_cell;
CREATE TABLE proj_cell AS
SELECT f.cycle, f.week_index, f.state, a.round_group, a.residency,
       COUNT(*)           AS n,
       SUM(a.is_enrolled) AS n_enrolled
FROM fact_app_week f
JOIN fact_application a ON a.application_id = f.application_id
GROUP BY f.cycle, f.week_index, f.state, a.round_group, a.residency;

DROP TABLE IF EXISTS proj_round_cell;
CREATE TABLE proj_round_cell AS
SELECT cycle, week_index, state, round_group, SUM(n) AS n, SUM(n_enrolled) AS n_enrolled
FROM proj_cell
GROUP BY cycle, week_index, state, round_group;

CREATE INDEX ix_round_cell ON proj_round_cell (cycle, state, round_group, week_index);

-- ---------------------------------------------------------------------------------------------
-- mart_projection_detail: one row per class, baseline class, week, state, and segment.
--   n         how many applications are in the state now
--   rate      the share of the baseline class in the same state and week that enrolled
--   expected  n x rate
--
-- A baseline class is used only for report dates after its own census. Before that, its final
-- enrollment was not yet known, and using it would be hindsight.
--
-- Small cells. A segment with fewer than 30 baseline applications that week borrows the rate for
-- its whole round that week. If the round is thin that week too (a release date moved by a day),
-- it borrows the round's rate from the nearest week that has 30. A state that never reaches 30
-- in a round (waitlisted Early Decision applicants) borrows the rate for that state across both
-- rounds that week.
--
-- Applications still to come cannot be counted, so they are estimated from pace: the baseline's
-- remaining applications, scaled by this class's applications to date over the baseline's at the
-- same point. Fifty is added to both sides of that ratio, so it starts at 1 when there is little
-- to go on and moves toward the observed pace as applications arrive, with no sudden switch.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS mart_projection_detail;
CREATE TABLE mart_projection_detail AS
WITH pairs AS (
    -- every (class, baseline class, week) in which the baseline had already reached census
    SELECT w.cycle, b.cycle AS baseline_cycle, w.week_index
    FROM dim_week w
    JOIN dim_cycle b ON b.cycle < w.cycle AND b.census_date < w.as_of_date AND b.is_finished
),
applied AS (
    SELECT cycle, week_index, round_group, residency,
           SUM(CASE WHEN state <> 'future' THEN n ELSE 0 END)          AS n_applied,
           SUM(CASE WHEN state = 'future'  THEN n ELSE 0 END)          AS n_future,
           SUM(CASE WHEN state = 'future'  THEN n_enrolled ELSE 0 END) AS n_future_enrolled
    FROM proj_cell
    GROUP BY cycle, week_index, round_group, residency
),
state_cell AS (
    SELECT cycle, week_index, state, SUM(n) AS n, SUM(n_enrolled) AS n_enrolled
    FROM proj_round_cell
    GROUP BY cycle, week_index, state
),
nearest AS (
    -- for each state and round, the baseline week closest to this one that has 30 applications
    SELECT p.cycle, p.baseline_cycle, p.week_index, r.state, r.round_group,
           MIN(ABS(r.week_index - p.week_index) * 1000 + r.week_index) % 1000 AS nearest_week
    FROM pairs p
    JOIN proj_round_cell r ON r.cycle = p.baseline_cycle AND r.n >= 30
    GROUP BY p.cycle, p.baseline_cycle, p.week_index, r.state, r.round_group
),
known AS (
    SELECT p.cycle, p.baseline_cycle, p.week_index, t.state, t.round_group, t.residency,
           CAST(t.n AS REAL) AS n,
           b.n AS segment_n, b.n_enrolled AS segment_enrolled,
           r.n AS round_n,   r.n_enrolled AS round_enrolled,
           1.0 * nr.n_enrolled / nr.n AS nearest_rate,
           CASE WHEN sc.n >= 30 THEN 1.0 * sc.n_enrolled / sc.n END AS state_rate
    FROM pairs p
    JOIN proj_cell t
      ON t.cycle = p.cycle AND t.week_index = p.week_index AND t.state <> 'future'
    LEFT JOIN proj_cell b
      ON b.cycle = p.baseline_cycle AND b.week_index = p.week_index AND b.state = t.state
     AND b.round_group = t.round_group AND b.residency = t.residency
    LEFT JOIN proj_round_cell r
      ON r.cycle = p.baseline_cycle AND r.week_index = p.week_index AND r.state = t.state
     AND r.round_group = t.round_group
    LEFT JOIN nearest nw
      ON nw.cycle = p.cycle AND nw.baseline_cycle = p.baseline_cycle AND nw.week_index = p.week_index
     AND nw.state = t.state AND nw.round_group = t.round_group
    LEFT JOIN proj_round_cell nr
      ON nr.cycle = p.baseline_cycle AND nr.week_index = nw.nearest_week AND nr.state = t.state
     AND nr.round_group = t.round_group
    LEFT JOIN state_cell sc
      ON sc.cycle = p.baseline_cycle AND sc.week_index = p.week_index AND sc.state = t.state
),
still_to_come AS (
    SELECT p.cycle, p.baseline_cycle, p.week_index, 'future' AS state, b.round_group, b.residency,
           b.n_future * (coalesce(t.n_applied, 0) + 50.0) / (b.n_applied + 50.0) AS n,
           CASE WHEN b.n_future > 0 THEN 1.0 * b.n_future_enrolled / b.n_future ELSE 0.0 END AS rate,
           'paced' AS rate_source
    FROM pairs p
    JOIN applied b ON b.cycle = p.baseline_cycle AND b.week_index = p.week_index
    LEFT JOIN applied t
      ON t.cycle = p.cycle AND t.week_index = p.week_index
     AND t.round_group = b.round_group AND t.residency = b.residency
)
SELECT cycle, baseline_cycle, week_index, state, round_group, residency, n, rate, rate_source, n * rate AS expected
FROM (
    SELECT cycle, baseline_cycle, week_index, state, round_group, residency, n,
           CASE WHEN coalesce(segment_n, 0) >= 30 THEN 1.0 * segment_enrolled / segment_n
                WHEN coalesce(round_n, 0) >= 30   THEN 1.0 * round_enrolled / round_n
                ELSE coalesce(nearest_rate, state_rate, 0.0) END AS rate,
           CASE WHEN coalesce(segment_n, 0) >= 30 THEN 'segment'
                WHEN coalesce(round_n, 0) >= 30   THEN 'round'
                WHEN nearest_rate IS NOT NULL     THEN 'nearest week'
                WHEN state_rate IS NOT NULL       THEN 'both rounds'
                ELSE 'none' END AS rate_source
    FROM known
)
UNION ALL
SELECT cycle, baseline_cycle, week_index, state, round_group, residency, n, rate, rate_source, n * rate
FROM still_to_come;

-- ---------------------------------------------------------------------------------------------
-- mart_projection: one row per class, baseline class, and week.
-- actual_enrolled is filled only for a finished class. The ratio needs 25 net deposits in both
-- classes; below that it is noise.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS mart_projection;
CREATE TABLE mart_projection AS
WITH rolled AS (
    SELECT cycle, baseline_cycle, week_index,
           SUM(CASE WHEN state = 'deposited' THEN n ELSE 0 END)        AS n_deposited,
           SUM(CASE WHEN state = 'open'      THEN n ELSE 0 END)        AS n_open,
           SUM(CASE WHEN state = 'waitlist'  THEN n ELSE 0 END)        AS n_waitlist,
           SUM(CASE WHEN state = 'review'    THEN n ELSE 0 END)        AS n_review,
           SUM(CASE WHEN state = 'future'    THEN n ELSE 0 END)        AS n_future_estimated,
           SUM(CASE WHEN state = 'deposited' THEN expected ELSE 0 END) AS from_deposited,
           SUM(CASE WHEN state = 'open'      THEN expected ELSE 0 END) AS from_open,
           SUM(CASE WHEN state = 'waitlist'  THEN expected ELSE 0 END) AS from_waitlist,
           SUM(CASE WHEN state = 'review'    THEN expected ELSE 0 END) AS from_review,
           SUM(CASE WHEN state = 'future'    THEN expected ELSE 0 END) AS from_future,
           SUM(expected)                                               AS projected_pipeline
    FROM mart_projection_detail
    GROUP BY cycle, baseline_cycle, week_index
),
net_deposits AS (
    SELECT cycle, week_index, n_to_date
    FROM mart_pacing
    WHERE stage = 'deposits' AND dim = 'overall'
),
final AS (
    SELECT a.cycle, SUM(a.is_enrolled) AS enrolled
    FROM fact_application a
    JOIN dim_cycle c ON c.cycle = a.cycle AND c.is_finished
    GROUP BY a.cycle
)
SELECT r.cycle, r.baseline_cycle, r.week_index, w.as_of_date,
       r.n_deposited, r.n_open, r.n_waitlist, r.n_review, r.n_future_estimated,
       r.from_deposited, r.from_open, r.from_waitlist, r.from_review, r.from_future,
       r.projected_pipeline,
       CASE WHEN bd.n_to_date >= 25 AND td.n_to_date >= 25
            THEN 1.0 * td.n_to_date * bf.enrolled / bd.n_to_date END AS projected_ratio,
       tf.enrolled AS actual_enrolled
FROM rolled r
JOIN dim_week w      ON w.cycle = r.cycle AND w.week_index = r.week_index
JOIN net_deposits td ON td.cycle = r.cycle AND td.week_index = r.week_index
JOIN net_deposits bd ON bd.cycle = r.baseline_cycle AND bd.week_index = r.week_index
JOIN final bf        ON bf.cycle = r.baseline_cycle
LEFT JOIN final tf   ON tf.cycle = r.cycle;

CREATE INDEX ix_projection ON mart_projection (cycle, baseline_cycle, week_index);

-- ---------------------------------------------------------------------------------------------
-- fact_open_admit_week: admitted students who have not replied, with what was known about each
-- one on the report date. This is the table the yield model in pipeline/model.py reads.
-- Nothing dated on or after the report date is used: a visit next week is not a feature today,
-- and a student's financial need is unknown until the aid offer is in hand.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS fact_open_admit_week;
CREATE TABLE fact_open_admit_week AS
SELECT f.cycle,
       f.week_index,
       a.application_id,
       a.is_enrolled AS enrolled,
       a.round_group,
       a.admit_round,
       a.defer_date IS NOT NULL AS was_deferred,
       a.residency,
       a.territory,
       a.is_athlete,
       a.first_gen = 'First generation' AS is_first_gen,
       coalesce(a.reader_rating, 3) AS reader_rating,
       coalesce(a.first_visit_date < w.as_of_date, 0)    AS visited,
       coalesce(a.interview_date < w.as_of_date, 0)      AS interviewed,
       coalesce(a.admitted_event_date < w.as_of_date, 0) AS attended_admit_event,
       CASE WHEN a.aid_intent = 'Not applying for aid' THEN 'none'
            WHEN a.aid_offer_date < w.as_of_date THEN coalesce(a.need_band, 'waiting')
            ELSE 'waiting' END AS aid_status,
       coalesce(a.aid_offer_date < w.as_of_date AND a.aid_group = 'Pell eligible', 0) AS pell_with_offer,
       a.aid_group,
       a.aid_intent
FROM fact_app_week f
JOIN fact_application a ON a.application_id = f.application_id
JOIN dim_week w ON w.cycle = f.cycle AND w.week_index = f.week_index
WHERE f.state = 'open';

CREATE INDEX ix_open_admit ON fact_open_admit_week (cycle, week_index);
