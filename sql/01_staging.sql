-- 01_staging.sql
-- Six cleaning rules turn the raw exports into tables that can be counted.
-- Each rule is one statement, so each can be read, tested, and argued with on its own.
-- pipeline/checks.py tests them: the result must rebuild the college's reported totals, leaving
-- out rule 1, 2, 5, or 6 must break that match, and rules 3 and 4 are recounted in plain Python.

-- ---------------------------------------------------------------------------------------------
-- Rule 1. Staff test records are not people.
-- Rule 2. One person per email address. The inquiry form and the application sometimes create
--         two records for one student; the addresses differ only in capitals or a stray space.
--         The earliest record is kept as the master, and every other record points to it.
-- ---------------------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS ix_raw_decision_app ON raw_decision (application_id);

DROP TABLE IF EXISTS stg_person_xwalk;
CREATE TABLE stg_person_xwalk AS
WITH real_people AS (
    SELECT person_id,
           CAST(substr(entry_term, 6) AS INTEGER) AS cycle,
           lower(trim(email))                     AS email_key,
           created_date
    FROM raw_person
    WHERE coalesce(tags, '') NOT LIKE '%Test Record%'
)
SELECT person_id,
       cycle,
       email_key,
       FIRST_VALUE(person_id) OVER (
           PARTITION BY cycle, email_key
           ORDER BY created_date, person_id
       ) AS master_person_id
FROM real_people;

CREATE UNIQUE INDEX ix_xwalk_person ON stg_person_xwalk (person_id);
CREATE INDEX ix_xwalk_email ON stg_person_xwalk (cycle, email_key);

-- ---------------------------------------------------------------------------------------------
-- Rule 3. One spelling per state. "Texas", "tx", and "TX " are all TX.
-- A person outside the United States is International. A person from the college's home state
-- (data/seeds/settings.csv) is In state and belongs to the Home state territory.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS stg_person;
CREATE TABLE stg_person AS
SELECT x.person_id,
       x.cycle,
       x.email_key,
       p.created_date AS first_seen_date,
       p.first_source,
       CASE WHEN p.first_source IN ('Common App', 'Coalition', 'QuestBridge') THEN 0 ELSE 1 END AS is_inquiry,
       t.state_code,
       p.country,
       CASE WHEN p.country <> 'US' THEN 'International'
            WHEN t.state_code = h.value THEN 'In state'
            WHEN t.state_code IS NOT NULL THEN 'Out of state'
            ELSE 'Unknown' END AS residency,
       CASE WHEN p.country <> 'US' THEN 'International'
            WHEN t.state_code = h.value THEN 'Home state'
            ELSE coalesce(t.territory, 'Unknown') END AS territory,
       p.hs_type
FROM stg_person_xwalk x
JOIN raw_person p ON p.person_id = x.person_id
JOIN seed_settings h ON h.key = 'home_state'
LEFT JOIN seed_territories t
       ON t.state_code = upper(trim(p.state))
       OR upper(t.state_name) = upper(trim(p.state))
WHERE x.person_id = x.master_person_id;

CREATE UNIQUE INDEX ix_person ON stg_person (person_id);

-- ---------------------------------------------------------------------------------------------
-- Rule 4. Submit times arrive in UTC. A file sent at 11:40 p.m. Eastern on deadline night is
--         stamped the next day in UTC, which would move it past the deadline and into the wrong
--         week. Convert to Eastern time before taking the date.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS stg_application_file;
CREATE TABLE stg_application_file AS
SELECT a.application_id AS file_id,
       x.master_person_id AS person_id,
       x.cycle,
       a.round,
       a.platform,
       a.created_date,
       a.submitted_utc,
       date(datetime(replace(replace(a.submitted_utc, 'T', ' '), 'Z', ''),
                     CASE WHEN d.year IS NOT NULL THEN '-4 hours' ELSE '-5 hours' END)) AS submit_date,
       a.completed_date AS complete_date,
       a.first_gen,
       a.aid_intent,
       a.academic_interest,
       CAST(a.reader_rating AS INTEGER) AS reader_rating
FROM raw_application a
JOIN stg_person_xwalk x ON x.person_id = a.person_id          -- drops test records
LEFT JOIN seed_dst_calendar d
       ON replace(replace(a.submitted_utc, 'T', ' '), 'Z', '') >= d.dst_start_utc
      AND replace(replace(a.submitted_utc, 'T', ' '), 'Z', '') <  d.dst_end_utc
WHERE a.submitted_utc IS NOT NULL;                             -- started-only files are not applications

-- ---------------------------------------------------------------------------------------------
-- Rule 5. One application per person per entering class. A student who submits through two
--         platforms has two files. They are combined: the first file submitted names the
--         application, and a milestone reached on either file counts for the student.
--
--         An earlier version of this rule kept "the file the office acted on". That rule needs a
--         decision that has not been made yet on an early report date, so it let hindsight into
--         the winter reports. The no-hindsight check in pipeline/checks.py caught it.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS stg_file_xwalk;
CREATE TABLE stg_file_xwalk AS
SELECT file_id,
       FIRST_VALUE(file_id) OVER (
           PARTITION BY person_id, cycle
           ORDER BY submitted_utc, file_id
       ) AS application_id
FROM stg_application_file;

CREATE UNIQUE INDEX ix_file_xwalk ON stg_file_xwalk (file_id);

DROP TABLE IF EXISTS stg_application;
CREATE TABLE stg_application AS
WITH combined AS (
    SELECT x.application_id,
           MIN(f.submit_date)   AS submit_date,
           MIN(f.complete_date) AS complete_date,
           MAX(f.reader_rating) AS reader_rating,
           COUNT(*)             AS submitted_by_person
    FROM stg_application_file f
    JOIN stg_file_xwalk x ON x.file_id = f.file_id
    GROUP BY x.application_id
)
SELECT c.application_id, f.person_id, f.cycle, f.round, f.platform, f.created_date,
       c.submit_date, c.complete_date, f.first_gen, f.aid_intent, f.academic_interest,
       c.reader_rating, c.submitted_by_person
FROM combined c
JOIN stg_application_file f ON f.file_id = c.application_id;

CREATE UNIQUE INDEX ix_app ON stg_application (application_id);
CREATE INDEX ix_app_person ON stg_application (person_id, cycle);

-- ---------------------------------------------------------------------------------------------
-- Rule 6. Only released decisions count. A decision that was entered and then replaced before
--         release was never seen by the applicant. Each row also carries the date the next
--         decision replaced it, so any report date can find the decision in force that day.
-- ---------------------------------------------------------------------------------------------
DROP TABLE IF EXISTS stg_decision;
CREATE TABLE stg_decision AS
SELECT d.decision_id,
       x.application_id,
       d.decision_code,
       d.reason,
       d.released_date,
       ROW_NUMBER() OVER (PARTITION BY x.application_id ORDER BY d.released_date, d.decision_id) AS seq,
       LEAD(d.released_date) OVER (PARTITION BY x.application_id ORDER BY d.released_date, d.decision_id) AS replaced_date
FROM raw_decision d
JOIN stg_file_xwalk x ON x.file_id = d.application_id
WHERE d.released_date IS NOT NULL;

CREATE INDEX ix_decision_app ON stg_decision (application_id, released_date);

-- A deposit is counted once per student, on the day of the first payment.
DROP TABLE IF EXISTS stg_deposit;
CREATE TABLE stg_deposit AS
SELECT x.application_id,
       MIN(p.paid_date) AS deposit_date,
       COUNT(*)         AS payment_rows
FROM raw_deposit p
JOIN stg_file_xwalk x ON x.file_id = p.application_id
GROUP BY x.application_id;

CREATE UNIQUE INDEX ix_deposit_app ON stg_deposit (application_id);

-- The aid system writes the application reference its own way ("a2012345", "A2012345 ").
DROP TABLE IF EXISTS stg_aid;
CREATE TABLE stg_aid AS
SELECT x.application_id,
       f.fafsa_received_date,
       f.need_band,
       f.pell_eligible,
       f.offer_date,
       CAST(f.institutional_grant AS INTEGER) AS institutional_grant
FROM raw_aid_award f
JOIN stg_file_xwalk x ON x.file_id = upper(trim(f.slate_application_ref));

CREATE UNIQUE INDEX ix_aid_app ON stg_aid (application_id);

-- The athletics system knows a recruit only by email address.
DROP TABLE IF EXISTS stg_athlete;
CREATE TABLE stg_athlete AS
SELECT DISTINCT x.master_person_id AS person_id, x.cycle
FROM raw_athletics_recruit r
JOIN stg_person_xwalk x
  ON x.email_key = lower(trim(r.email))
 AND x.cycle = CAST(r.entry_year AS INTEGER);

CREATE UNIQUE INDEX ix_athlete ON stg_athlete (person_id, cycle);

-- Events a person attended. A registration that ended in a no-show or a cancellation is not a visit.
DROP TABLE IF EXISTS stg_interaction;
CREATE TABLE stg_interaction AS
SELECT i.interaction_id,
       x.master_person_id AS person_id,
       x.cycle,
       i.type,
       i.event_date
FROM raw_interaction i
JOIN stg_person_xwalk x ON x.person_id = i.person_id
WHERE i.status = 'Attended';

CREATE INDEX ix_interaction_person ON stg_interaction (person_id, type, event_date);
