#!/usr/bin/env python3
"""Accuracy checks. Exits with an error if any check fails.

    python3 pipeline/checks.py                 # the standard run
    python3 pipeline/checks.py --every-week    # the no-hindsight test on all report dates (slow)

The SQL in this project was drafted with an AI coding agent. These checks are how its work is
verified. Four ideas carry most of the weight:

1. Reconcile.    The cleaned model has to reproduce the totals the college reported, and leaving
                 out any one cleaning rule has to break that match.
2. Second way.   The counts on the pacing report, the application states behind the projection,
                 and every staff request are recomputed in plain Python straight from the raw
                 export files, with no SQL. The two answers must match.
3. No hindsight. Everything dated on or after a report date is deleted from the raw files, for
                 every class. The whole model is rebuilt on what is left, and the report for that
                 date must not change.
4. Add up.       Breakdowns sum to totals; every application is in exactly one state.

What these checks do not do: they do not recompute the projections or the yield model a second
way, and they cannot show that the definitions are the ones a real office would choose.

Results are written to docs/data/checks.js so the pages can show them.
"""
import csv
import datetime
import glob
import hashlib
import json
import os
import shutil
import sqlite3
import statistics
import sys
import tempfile
import time
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import export    # noqa: E402
import generate  # noqa: E402
import model     # noqa: E402

try:
    from zoneinfo import ZoneInfo
    EASTERN = ZoneInfo("America/New_York")
except Exception:  # pragma: no cover
    EASTERN = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "build", "warehouse.sqlite")
EXPORTS = os.path.join(ROOT, "data", "exports")
SEEDS = os.path.join(ROOT, "data", "seeds")
MARTS = os.path.join(ROOT, "data", "marts")
PAGE_DATA = os.path.join(ROOT, "docs", "data", "report-data.js")
CHECKS_JS = os.path.join(ROOT, "docs", "data", "checks.js")
PLATFORMS = ("Common App", "Coalition", "QuestBridge")
COLLEGE_ACTIONS = {"ADMIT", "DENY", "WAITLIST"}
CLOSED = {"DENY", "WITHDRAW", "DECLINE", "NORESPONSE", "CANCEL"}
HINDSIGHT_WEEKS = [3, 10, 19, 23, 27, 33, 36, 41]     # report weeks tested on a standard run

RESULTS = []


def check(group, name, passed, detail):
    RESULTS.append({"id": len(RESULTS) + 1, "group": group, "name": name, "passed": bool(passed), "detail": detail})
    print("%s  %-13s %s  (%s)" % ("ok  " if passed else "FAIL", group, name, detail))


def read(folder, name):
    with open(os.path.join(folder, name), newline="") as f:
        return list(csv.DictReader(f))


def eastern_date(utc_text):
    utc = datetime.datetime.strptime(utc_text, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=datetime.timezone.utc)
    if EASTERN is not None:
        return utc.astimezone(EASTERN).date().isoformat()
    # Fallback: U.S. daylight time runs from the second Sunday of March to the first Sunday of November.
    y = utc.year
    start = datetime.date(y, 3, 8)
    start += datetime.timedelta((6 - start.weekday()) % 7)
    end = datetime.date(y, 11, 1)
    end += datetime.timedelta((6 - end.weekday()) % 7)
    naive = utc.replace(tzinfo=None)
    dst = datetime.datetime(y, 3, start.day, 7) <= naive < datetime.datetime(y, 11, end.day, 6)
    return (naive - datetime.timedelta(hours=4 if dst else 5)).date().isoformat()


def years_before(day, n):
    d = datetime.date.fromisoformat(day)
    try:
        return d.replace(year=d.year - n).isoformat()
    except ValueError:
        return (d.replace(year=d.year - n, day=28) + datetime.timedelta(1)).isoformat()


# ------------------------------------------------------------------------------------------------
# The second way: the same cleaning rules and counts, in plain Python, from the raw files.
# `skip` leaves one rule out, to show that the rule matters.
# ------------------------------------------------------------------------------------------------
class SecondWay:
    def __init__(self, skip=""):
        terr = read(SEEDS, "territories.csv")
        code_of = {r["state_code"]: r["state_code"] for r in terr}
        code_of.update({r["state_name"].upper(): r["state_code"] for r in terr})
        territory_of = {r["state_code"]: r["territory"] for r in terr}
        home = {r["key"]: r["value"] for r in read(SEEDS, "settings.csv")}["home_state"]
        territory_of[home] = "Home state"

        self.person = {}
        by_email = defaultdict(list)
        for p in read(EXPORTS, "person.csv"):
            if "Test Record" in p["tags"] and skip != "test records":
                continue
            p["cycle"] = int(p["entry_term"][5:])
            state = code_of.get(p["state"].strip().upper())
            intl = p["country"] != "US"
            p["residency"] = "International" if intl else ("In state" if state == home else "Out of state")
            p["territory"] = "International" if intl else territory_of.get(state, "Unknown")
            self.person[p["person_id"]] = p
            key = p["person_id"] if skip == "person merge" else (p["cycle"], p["email"].strip().lower())
            by_email[key].append(p)
        self.master = {}
        for group in by_email.values():
            first = min(group, key=lambda p: (p["created_date"], p["person_id"]))
            for p in group:
                self.master[p["person_id"]] = first

        decisions = defaultdict(list)
        self.raw_decisions = read(EXPORTS, "decision.csv")
        for d in self.raw_decisions:
            if d["released_date"]:
                decisions[d["application_id"]].append(d)
            elif skip == "released only":
                decisions[d["application_id"]].append(dict(d, released_date=d["confirmed_date"]))
        deposits = defaultdict(list)
        for d in read(EXPORTS, "deposit.csv"):
            deposits[d["application_id"]].append(d["paid_date"])

        self.raw_applications = read(EXPORTS, "application.csv")
        candidates = defaultdict(list)
        for a in self.raw_applications:
            if not a["submitted_utc"] or a["person_id"] not in self.master:
                continue
            m = self.master[a["person_id"]]
            a["master"] = m
            a["cycle"] = m["cycle"]
            a["submit_date"] = eastern_date(a["submitted_utc"])
            key = a["application_id"] if skip == "file combine" else (m["person_id"], m["cycle"])
            candidates[key].append(a)

        visits = defaultdict(list)
        self.visits = []
        for i in read(EXPORTS, "interaction.csv"):
            if i["status"] == "Attended" and i["type"] == "Campus visit" and i["person_id"] in self.master:
                m = self.master[i["person_id"]]
                visits[m["person_id"]].append(i["event_date"])
                self.visits.append((m, i["event_date"]))

        self.apps = []
        for group in candidates.values():
            # One application per person: the first file submitted names it, and a milestone on
            # any of the person's files counts.
            a = min(group, key=lambda x: (x["submitted_utc"], x["application_id"]))
            files = [x["application_id"] for x in group]
            a["decisions"] = sorted((d for f in files for d in decisions.get(f, [])),
                                    key=lambda d: (d["released_date"], d["decision_id"]))

            def first(codes, a=a):
                dates = [d["released_date"] for d in a["decisions"] if d["decision_code"] in codes]
                return min(dates) if dates else None

            a["admit"], a["deny"], a["defer"] = first({"ADMIT"}), first({"DENY"}), first({"DEFER"})
            a["waitlist"], a["cancel"], a["withdraw"] = first({"WAITLIST"}), first({"CANCEL"}), first({"WITHDRAW"})
            paid = [d for f in files for d in deposits.get(f, [])]
            a["deposit"] = min(paid) if paid else None
            a["payments"] = len(paid)
            a["submit_date"] = min(x["submit_date"] for x in group)
            done = [x["completed_date"] for x in group if x["completed_date"]]
            a["complete"] = min(done) if done else None
            a["reportable"] = bool(a["complete"] and (a["admit"] or a["deny"] or a["waitlist"] or a["withdraw"]))
            a["enrolled"] = bool(a["deposit"] and not a["cancel"])
            a["admit_round"] = None
            if a["admit"]:
                if a["waitlist"] and a["waitlist"] < a["admit"]:
                    a["admit_round"] = "Waitlist"
                elif a["round"] == "RD" or (a["defer"] and a["defer"] < a["admit"]):
                    a["admit_round"] = "Regular Decision"
                else:
                    a["admit_round"] = "Early Decision"
            v = visits.get(a["master"]["person_id"])
            a["first_visit"] = min(v) if v else None
            self.apps.append(a)
        self.count_payments = skip == "deposit once"

    def totals(self):
        out = defaultdict(int)
        for a in self.apps:
            c = a["cycle"]
            out[(c, "applications")] += a["reportable"]
            out[(c, "admits")] += bool(a["admit"] and a["reportable"])
            out[(c, "enrolled")] += (a["payments"] if self.count_payments else 1) if a["enrolled"] else 0
            out[(c, "ed_applications")] += bool(a["reportable"] and a["round"] in ("ED1", "ED2"))
            out[(c, "ed_admits")] += a["admit_round"] == "Early Decision"
        return dict(out)

    def to_date(self, cycle, day):
        """Counts for one class through the day before `day`."""
        apps = [a for a in self.apps if a["cycle"] == cycle]
        masters = set(id(m) for m in self.master.values())
        people = [p for p in self.person.values() if id(p) in masters and p["cycle"] == cycle]
        return {
            "inquiries": sum(1 for p in people if p["first_source"] not in PLATFORMS and p["created_date"] < day),
            "visits": sum(1 for m, d in self.visits if m["cycle"] == cycle and d < day),
            "applications": sum(1 for a in apps if a["submit_date"] < day),
            "completed": sum(1 for a in apps if a["complete"] and a["complete"] < day),
            "admits": sum(1 for a in apps if a["admit"] and a["admit"] < day),
            "deposits": sum(1 for a in apps if a["deposit"] and a["deposit"] < day)
                        - sum(1 for a in apps if a["deposit"] and a["cancel"] and a["cancel"] < day),
        }

    def states(self, cycle, day):
        """How many applications are in each state on a report date."""
        out = defaultdict(int)
        for a in self.apps:
            if a["cycle"] != cycle:
                continue
            seen = [d for d in a["decisions"] if d["released_date"] < day]
            code = seen[-1]["decision_code"] if seen else None
            if a["submit_date"] >= day:
                state = "future"
            elif code in CLOSED:
                state = "closed"
            elif a["deposit"] and a["deposit"] < day:
                state = "deposited"
            elif code == "ADMIT":
                state = "open"
            elif code in ("WAITLIST", "WL_ACCEPT"):
                state = "waitlist"
            else:
                state = "review"
            out[state] += 1
        return dict(out)


# ------------------------------------------------------------------------------------------------
def rebuild(db_path):
    con = sqlite3.connect(db_path)
    for path in sorted(glob.glob(os.path.join(ROOT, "sql", "[0-9]*.sql"))):
        with open(path) as f:
            con.executescript(f.read())
    con.commit()
    con.close()
    model.main(db_path, quiet=True)


def copy_raw(target):
    src = sqlite3.connect(DB)
    dst = sqlite3.connect(target)
    for (name, sql) in src.execute("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND (name LIKE 'raw_%' OR name LIKE 'seed_%')"):
        dst.execute(sql)
        data = src.execute("SELECT * FROM %s" % name).fetchall()
        if data:
            dst.executemany("INSERT INTO %s VALUES (%s)" % (name, ",".join("?" * len(data[0]))), data)
    dst.commit()
    dst.close()
    src.close()


def cut_off(db_path, day):
    """Delete from the raw tables everything dated on or after `day`, for every class.

    What is left is what an export taken that morning would have held. Undated fields that fill
    in later are blanked too: a reader rating with no decision yet entered, and a student's need
    and Pell status before the aid offer exists.
    """
    con = sqlite3.connect(db_path)
    late = [(r[0],) for r in con.execute(
        "SELECT application_id, submitted_utc FROM raw_application WHERE submitted_utc IS NOT NULL")
        if eastern_date(r[1]) >= day]
    con.executemany("UPDATE raw_application SET submitted_utc = NULL, completed_date = NULL, reader_rating = NULL "
                    "WHERE application_id = ?", late)
    con.executescript("""
        DELETE FROM raw_person WHERE created_date >= '{day}';
        DELETE FROM raw_application WHERE created_date >= '{day}';
        UPDATE raw_application SET completed_date = NULL WHERE completed_date >= '{day}';
        DELETE FROM raw_decision WHERE confirmed_date >= '{day}';
        UPDATE raw_decision SET released_date = NULL WHERE released_date >= '{day}';
        UPDATE raw_application SET reader_rating = NULL
            WHERE application_id NOT IN (SELECT application_id FROM raw_decision);
        DELETE FROM raw_deposit WHERE paid_date >= '{day}';
        DELETE FROM raw_interaction WHERE event_date >= '{day}';
        DELETE FROM raw_aid_award WHERE fafsa_received_date >= '{day}';
        UPDATE raw_aid_award SET offer_date = NULL, institutional_grant = NULL, need_band = NULL, pell_eligible = NULL
            WHERE offer_date >= '{day}' OR offer_date IS NULL;
        UPDATE seed_settings SET value = '{day}' WHERE key = 'export_date';
    """.format(day=day))
    con.commit()
    con.close()


def hindsight(con, report_cycle, week):
    """Rebuild on files cut off at one report date; return (figures compared, figures that moved)."""
    day = con.execute("SELECT as_of_date FROM dim_week WHERE cycle = ? AND week_index = ?", (report_cycle, week)).fetchone()[0]
    folder = tempfile.mkdtemp(prefix="pacing_cut_")
    tmp = os.path.join(folder, "cut.sqlite")
    copy_raw(tmp)
    cut_off(tmp, day)
    rebuild(tmp)
    cut = sqlite3.connect(tmp)
    cut.row_factory = sqlite3.Row
    compared = moved = 0

    def compare(sql, key_cols, value_cols):
        nonlocal compared, moved
        full = {tuple(r[k] for k in key_cols): r for r in con.execute(sql, (report_cycle, week))}
        part = {tuple(r[k] for k in key_cols): r for r in cut.execute(sql, (report_cycle, week))}
        for key in set(full) | set(part):
            for col in value_cols:
                compared += 1
                a = full[key][col] if key in full else "missing"
                b = part[key][col] if key in part else "missing"
                same = (a == b) or (isinstance(a, float) and isinstance(b, float) and abs(a - b) <= 1e-6)
                moved += not same
        return len(full)

    n_pacing = compare("SELECT * FROM mart_pacing WHERE cycle = ? AND week_index = ?",
                       ("stage", "dim", "dim_value"), ("n_to_date", "n_one_year_before", "n_two_years_before"))
    n_proj = compare("SELECT * FROM mart_projection WHERE cycle = ? AND week_index = ?", ("baseline_cycle",),
                     ("n_deposited", "n_open", "n_waitlist", "n_review", "n_future_estimated", "from_deposited",
                      "from_open", "from_waitlist", "from_review", "from_future", "projected_pipeline", "projected_ratio"))
    n_model = compare("SELECT * FROM mart_projection_model WHERE cycle = ? AND week_index = ?", ("trained_on",),
                      ("n_open", "n_train", "model_open", "projected_model", "projected_low", "projected_high"))
    cut.close()
    shutil.rmtree(folder)
    return day, compared, moved, n_pacing, n_proj, n_model


def main():
    if not os.path.exists(DB):
        sys.exit("build/warehouse.sqlite is missing. Run: make data load build model export")
    every_week = "--every-week" in sys.argv
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    q = lambda sql, *args: con.execute(sql, args).fetchall()         # noqa: E731
    one = lambda sql, *args: con.execute(sql, args).fetchone()[0]    # noqa: E731
    second = SecondWay()
    cycles = [r[0] for r in q("SELECT cycle FROM dim_cycle ORDER BY cycle")]
    report_cycle = cycles[-1]
    last = one("SELECT MAX(week_index) FROM dim_week")
    n_weeks = last + 1

    # ---- Reconciliation --------------------------------------------------------------------
    rows = q("SELECT * FROM mart_cycle_totals")
    reported = {(r["cycle"], r["measure"]): r["reported_value"] for r in rows}
    off = [r for r in rows if r["difference"] != 0]
    check("Reconcile", "The cleaned model reproduces every total the college reported", len(rows) == 15 and not off,
          "%d of %d totals match exactly" % (len(rows) - len(off), len(rows)))
    py = second.totals()
    mism = [k for k in reported if py.get(k) != reported[k]]
    check("Second way", "A plain Python recount from the raw files gives the same totals", not mism,
          "15 totals recounted without SQL; %d differ" % len(mism))
    broken = {}
    for rule in ("test records", "person merge", "file combine", "released only", "deposit once"):
        without = SecondWay(skip=rule).totals()
        broken[rule] = sum(1 for k in reported if without.get(k) != reported[k])
    check("Reconcile", "Leaving out any one cleaning rule breaks the match", all(broken.values()),
          "totals that no longer match without each rule: " + ", ".join("%s %d" % kv for kv in broken.items()))

    # ---- Cleaning rules: what each one touched ----------------------------------------------
    tests = one("SELECT COUNT(*) FROM raw_person WHERE tags LIKE '%Test Record%'")
    left = one("""SELECT COUNT(*) FROM stg_application_file f JOIN raw_application a ON a.application_id = f.file_id
                  JOIN raw_person p ON p.person_id = a.person_id WHERE coalesce(p.tags, '') LIKE '%Test Record%'""")
    merged = one("SELECT COUNT(*) FROM stg_person_xwalk WHERE person_id <> master_person_id")
    py_merged = sum(1 for pid, m in second.master.items() if m["person_id"] != pid)
    combined = one("SELECT COUNT(*) FROM stg_file_xwalk WHERE file_id <> application_id")
    py_combined = sum(1 for a in second.raw_applications if a.get("master") is not None) - len(second.apps)
    check("Cleaning", "Test records, duplicate people, and second files are removed as planted",
          left == 0 and tests > 0 and merged == py_merged > 0 and combined == py_combined > 0,
          "%d test people dropped; %d duplicate person records merged; %d second files combined; Python agrees on both counts" % (
              tests, merged, combined))
    n = one("SELECT COUNT(*) FROM stg_person WHERE residency = 'Unknown' OR territory = 'Unknown'")
    messy = one("SELECT COUNT(*) FROM raw_person WHERE state IS NOT NULL AND (length(state) <> 2 OR state <> upper(state))")
    py_terr = defaultdict(int)
    for p in second.person.values():
        if second.master[p["person_id"]] is p:
            py_terr[(p["cycle"], p["territory"])] += 1
    sql_terr = {(r["cycle"], r["territory"]): r["n"] for r in q("SELECT cycle, territory, COUNT(*) AS n FROM stg_person GROUP BY 1, 2")}
    check("Cleaning", "Every state resolves to a territory", n == 0 and sql_terr == dict(py_terr),
          "%d irregular spellings standardised; 0 unresolved; people per territory match a Python recount" % messy)
    r = con.execute("""SELECT SUM(f.submit_date > substr(f.submitted_utc, 1, 10)) AS later,
                              SUM(f.submit_date < substr(f.submitted_utc, 1, 10)) AS moved
                       FROM stg_application_file f""").fetchone()
    py_moved = sum(1 for a in second.raw_applications if a.get("master") is not None and eastern_date(a["submitted_utc"]) < a["submitted_utc"][:10])
    check("Cleaning", "Submit dates are Eastern dates, not UTC dates", r["later"] == 0 and r["moved"] == py_moved > 0,
          "%d files moved back to the evening they were sent; %s" % (
              r["moved"], "Python's time zone database agrees" if EASTERN else "a second implementation of the daylight rule agrees"))
    n = one("SELECT COUNT(*) FROM stg_decision WHERE released_date IS NULL")
    unreleased = one("SELECT COUNT(*) FROM raw_decision WHERE released_date IS NULL")
    check("Cleaning", "Only released decisions are used", n == 0 and unreleased > 0, "%d unreleased decision rows ignored" % unreleased)
    dup = one("SELECT SUM(payment_rows - 1) FROM stg_deposit")
    py_dup = sum(a["payments"] - 1 for a in second.apps if a["payments"])
    check("Cleaning", "A deposit is counted once per student", dup == py_dup > 0, "%d repeated payment rows collapsed; Python agrees" % dup)
    raw_aid = one("SELECT COUNT(*) FROM raw_aid_award")
    matched = one("SELECT COUNT(*) FROM stg_aid")
    fixed = one("""SELECT COUNT(*) FROM raw_aid_award f JOIN stg_file_xwalk x ON x.file_id = upper(trim(f.slate_application_ref))
                   WHERE f.slate_application_ref <> x.file_id""")
    orphans = one("""SELECT COUNT(*) FROM raw_aid_award f WHERE upper(trim(f.slate_application_ref)) NOT IN
                     (SELECT application_id FROM raw_application)""")
    check("Cleaning", "Aid records match applications despite formatting", matched + orphans == raw_aid and fixed > 0,
          "%d of %d aid rows matched; %d needed the reference cleaned; the other %d name no application in the export" % (
              matched, raw_aid, fixed, orphans))

    # ---- Model integrity ----------------------------------------------------------------------
    n = one("""SELECT COUNT(*) FROM fact_application WHERE complete_date < submit_date OR admit_date < complete_date
               OR deposit_date < admit_date OR cancel_date < deposit_date OR offer_closed_date < admit_date""")
    m = one("SELECT COUNT(*) FROM stg_application_file WHERE submit_date < created_date")
    check("Integrity", "Milestones happen in order", n == 0 and m == 0,
          "%d applications out of order (create, submit, complete, offer, deposit, cancel)" % (n + m))
    n = one("SELECT COUNT(*) FROM fact_application WHERE deposit_date IS NOT NULL AND admit_date IS NULL")
    check("Integrity", "Every deposit belongs to an admitted student", n == 0, "%d deposits without an offer" % n)
    bad = one("SELECT COUNT(*) FROM raw_person WHERE lower(trim(email)) NOT LIKE '%@example.org'") + one(
        "SELECT COUNT(*) FROM raw_athletics_recruit WHERE lower(trim(email)) NOT LIKE '%@example.org'")
    check("Integrity", "Every email address is on a reserved example domain", bad == 0,
          "person and athletics files checked; the exports hold no names or birth dates")

    # ---- Pacing -------------------------------------------------------------------------------
    n = one("SELECT COUNT(*) FROM mart_pacing WHERE stage <> 'deposits' AND n_new < 0")
    check("Pacing", "Running totals never fall, except net deposits", n == 0, "%d negative weeks in stages that can only grow" % n)
    n = one("""WITH parts AS (SELECT stage, dim, cycle, week_index, SUM(n_to_date) AS total FROM mart_pacing
                              WHERE dim <> 'overall' GROUP BY 1, 2, 3, 4)
               SELECT COUNT(*) FROM parts p JOIN mart_pacing o
                 ON o.dim = 'overall' AND o.stage = p.stage AND o.cycle = p.cycle AND o.week_index = p.week_index
               WHERE o.n_to_date <> p.total""")
    cells = one("SELECT COUNT(*) FROM (SELECT DISTINCT stage, dim, cycle, week_index FROM mart_pacing WHERE dim <> 'overall')")
    check("Add up", "Every breakdown adds up to the total", n == 0, "%d stage, class, week, and breakdown combinations; %d do not add up" % (cells, n))
    compared, bad = 0, 0
    test_weeks = (6, 15, 19, 24, 27, 33, 36, 39, 45, last)
    for week in test_weeks:
        for c in cycles:
            day = one("SELECT as_of_date FROM dim_week WHERE cycle = ? AND week_index = ?", c, week)
            py_counts = second.to_date(c, day)
            for r in q("SELECT stage, n_to_date FROM mart_pacing WHERE dim = 'overall' AND cycle = ? AND week_index = ?", c, week):
                compared += 1
                bad += py_counts[r["stage"]] != r["n_to_date"]
    check("Second way", "Point-in-time counts match a Python recount", bad == 0,
          "%d figures across %d report dates and %d classes; %d differ" % (compared, len(test_weeks), len(cycles), bad))
    n = one("""SELECT COUNT(*) FROM mart_pacing p JOIN mart_pacing e
                 ON e.stage = p.stage AND e.dim = p.dim AND e.dim_value = p.dim_value
                AND e.week_index = p.week_index AND e.cycle = p.cycle - 1
               WHERE p.n_one_year_before IS NOT e.n_to_date""")
    check("Pacing", "\"Same date last year\" is last year's own figure for that date", n == 0, "%d mismatches between the LAG and a self-join" % n)

    # ---- Projection ----------------------------------------------------------------------------
    n_apps = one("SELECT COUNT(*) FROM fact_application")
    rows_ = one("SELECT COUNT(*) FROM fact_app_week")
    dup = one("SELECT COUNT(*) FROM (SELECT application_id, week_index FROM fact_app_week GROUP BY 1, 2 HAVING COUNT(*) > 1)")
    check("Add up", "Every application is in exactly one state each week", rows_ == n_apps * n_weeks and dup == 0,
          "%d applications x %d weeks = %d rows; %d duplicates" % (n_apps, n_weeks, rows_, dup))
    compared, bad = 0, 0
    for week in (10, 19, 27, 33, 36, 39, 45):
        for c in cycles:
            day = one("SELECT as_of_date FROM dim_week WHERE cycle = ? AND week_index = ?", c, week)
            py_states = second.states(c, day)
            sql_states = {r["state"]: r["n"] for r in q(
                "SELECT state, COUNT(*) AS n FROM fact_app_week WHERE cycle = ? AND week_index = ? GROUP BY state", c, week)}
            for state in set(py_states) | set(sql_states):
                compared += 1
                bad += py_states.get(state, 0) != sql_states.get(state, 0)
    check("Second way", "Application states match a Python recount", bad == 0,
          "%d state counts across 7 report dates and %d classes; %d differ" % (compared, len(cycles), bad))
    n = one("""SELECT COUNT(*) FROM mart_projection p JOIN dim_cycle b ON b.cycle = p.baseline_cycle
               WHERE b.census_date >= p.as_of_date""")
    check("Projection", "No projection leans on a class that had not reached census", n == 0,
          "%d projection rows use a baseline whose final enrollment was not yet known" % n)
    worst = one("SELECT MAX(ABS(projected_pipeline - actual_enrolled)) FROM mart_projection WHERE week_index = ?", last)
    check("Projection", "At census the projection equals the enrolled class", worst < 0.5, "largest gap in the final week: %.2f students" % worst)
    bad = one("SELECT COUNT(*) FROM model_prediction WHERE p_model <= 0 OR p_model >= 1")
    drift = one("""SELECT MAX(ABS(m.model_open - s.total)) FROM mart_projection_model m
                   JOIN (SELECT cycle, week_index, SUM(p_model) AS total FROM model_prediction GROUP BY 1, 2) s
                     ON s.cycle = m.cycle AND s.week_index = m.week_index WHERE m.is_headline = 1""")
    unsupported = one("SELECT COUNT(*) FROM mart_model_coefficients WHERE coefficient IS NOT NULL AND training_students < ?", model.MIN_SUPPORT)
    check("Projection", "The yield model estimates only what it has seen", bad == 0 and drift < 1e-6 and unsupported == 0,
          "probabilities all between 0 and 1; expected enrollments equal their sum; no coefficient fitted on fewer than %d students" % model.MIN_SUPPORT)

    # ---- No hindsight ----------------------------------------------------------------------------
    weeks_to_test = list(range(n_weeks)) if every_week else HINDSIGHT_WEEKS
    started = time.time()
    total_compared = total_moved = 0
    failed, thin = [], []
    for week in weeks_to_test:
        day, compared, moved, n_pacing, n_proj, n_model = hindsight(con, report_cycle, week)
        total_compared += compared
        total_moved += moved
        if moved:
            failed.append(day)
        if n_pacing < 50:
            thin.append(day)
    check("No hindsight", "Deleting everything after a report date leaves that day's report unchanged",
          total_moved == 0 and not thin,
          "%d report dates%s, a full rebuild on the cut-off files for each; %d figures compared (pacing, projections, yield model); %d moved%s" % (
              len(weeks_to_test), " (every week)" if every_week else "", total_compared, total_moved,
              "; failed on " + ", ".join(failed) if failed else ""))
    print("      no-hindsight test took %.0f seconds" % (time.time() - started))

    # ---- Staff requests: SQL answer against a Python answer --------------------------------------
    def run_request(name):
        with open(os.path.join(ROOT, "sql", "requests", name)) as f:
            return q(f.read())

    def as_of(c, day):
        return years_before(day, report_cycle - c)

    sql = {r["cycle"]: r["net_deposits"] for r in run_request("01_in_state_deposits_pacing.sql")}
    py = {}
    for c in cycles:
        day = as_of(c, "2025-04-14")
        local = [a for a in second.apps if a["cycle"] == c and a["master"]["residency"] == "In state"]
        py[c] = sum(1 for a in local if a["deposit"] and a["deposit"] < day) - sum(
            1 for a in local if a["deposit"] and a["cancel"] and a["cancel"] < day)
    check("Requests", "01 In-state deposits against last year", sql == py,
          "SQL and Python both give %s net deposits for fall %s" % (
              ", ".join(str(py[c]) for c in cycles), ", ".join(str(c) for c in cycles)))

    deadline = {int(r["cycle"]): r["event_date"] for r in read(SEEDS, "cycle_calendar.csv") if r["event"] == "rd_deadline"}
    sql = {r["cycle"]: (r["sent_on_deadline_day"], r["of_those_stamped_next_day_in_utc"], r["on_time"],
                        r["on_time_if_utc_date_were_used"]) for r in run_request("02_deadline_night.sql")}
    py = {}
    for c in cycles:
        files = [a for a in second.apps if a["cycle"] == c and a["round"] in ("RD", "ED2")]
        dl = deadline[c]
        py[c] = (sum(1 for a in files if a["submit_date"] == dl),
                 sum(1 for a in files if a["submit_date"] == dl and a["submitted_utc"][:10] > dl),
                 sum(1 for a in files if a["submit_date"] <= dl), sum(1 for a in files if a["submitted_utc"][:10] <= dl))
    check("Requests", "02 Deadline-night files", sql == py, "%d files in fall %d would be misdated by a UTC date" % (py[report_cycle][1], report_cycle))

    sql = {r["round"]: (r["applicants"], r["stealth_applicants"], r["stealth_if_records_were_not_merged"]) for r in run_request("03_stealth_applicants.sql")}
    py = {}
    for rnd in ("ED1", "ED2", "RD"):
        files = [a for a in second.apps if a["cycle"] == report_cycle and a["round"] == rnd]
        py[rnd] = (len(files), sum(1 for a in files if a["master"]["first_source"] in PLATFORMS),
                   sum(1 for a in files if second.person[a["person_id"]]["first_source"] in PLATFORMS))
    check("Requests", "03 Stealth applicants by round", sql == py,
          "%d stealth applicants; %d more would be miscounted without the merge" % (
              sum(v[1] for v in py.values()), sum(v[2] - v[1] for v in py.values())))

    sql = [r["n"] for r in run_request("04_offers_to_date.sql")]
    fall = set(a["application_id"] for a in second.raw_applications if a["entry_term"] == "Fall %d" % report_cycle)
    trap = sum(1 for d in second.raw_decisions if d["application_id"] in fall and d["decision_code"] == "ADMIT" and d["confirmed_date"] < "2025-04-14")
    right = sum(1 for a in second.apps if a["cycle"] == report_cycle and a["admit"] and a["admit"] < "2025-04-14")
    check("Requests", "04 Offers to date, and the trap", sql == [trap, right] and trap != right,
          "%d released offers; counting ADMIT rows would have said %d" % (right, trap))

    sql = [(r["territory"], r["this_year"], r["last_year"]) for r in run_request("05_territories_behind.sql")]
    counts = defaultdict(lambda: [0, 0])
    for a in second.apps:
        if a["complete"] and a["cycle"] == 2025 and a["complete"] < "2025-01-20":
            counts[a["master"]["territory"]][0] += 1
        if a["complete"] and a["cycle"] == 2024 and a["complete"] < "2024-01-20":
            counts[a["master"]["territory"]][1] += 1
    py = [(t, v[0], v[1]) for t, v in sorted(counts.items(), key=lambda kv: (kv[1][0] - kv[1][1]) / kv[1][1])]
    check("Requests", "05 Territories furthest behind", sql == py, "same seven territories, same counts, same order; furthest behind: %s" % py[0][0])

    sql = {(r["cycle"], r["visit_status"]): (r["offers"], r["enrolled"]) for r in run_request("06_visit_and_yield.sql")}
    py = defaultdict(lambda: [0, 0])
    for a in second.apps:
        if a["admit_round"] == "Regular Decision":
            visited = bool(a["first_visit"] and a["first_visit"] < a["admit"])
            key = (a["cycle"], "Visited before the offer" if visited else "Did not visit before the offer")
            py[key][0] += 1
            py[key][1] += a["enrolled"]
    check("Requests", "06 Campus visits and yield", sql == {k: tuple(v) for k, v in py.items()}, "6 class and visit groups; offers and enrolled match")

    sql = {(r["cycle"], r["round"]): (r["completed_files"], r["median_days"]) for r in run_request("07_days_to_complete.sql")}
    waits = defaultdict(list)
    for a in second.apps:
        if a["complete"]:
            waits[(a["cycle"], a["round"])].append(
                (datetime.date.fromisoformat(a["complete"]) - datetime.date.fromisoformat(a["submit_date"])).days)
    py = {k: (len(v), float(statistics.median(v))) for k, v in waits.items()}
    check("Requests", "07 Median days to complete a file", sql == py, "9 class and round groups; medians match Python's statistics.median")

    # ---- Outputs ---------------------------------------------------------------------------------
    with open(PAGE_DATA) as f:
        text = f.read()
    data = json.loads(text[text.index("{"):text.rindex(";")])
    compared, bad = 0, 0
    for r in q("SELECT * FROM mart_pacing"):
        compared += 1
        bad += data["pacing"][r["stage"]][r["dim"]][r["dim_value"]][str(r["cycle"])][r["week_index"]] != r["n_to_date"]
    for r in q("SELECT * FROM mart_projection"):
        row = data["projection"][str(r["cycle"])][str(r["baseline_cycle"])][r["week_index"]]
        for key, col in (("pipeline", "projected_pipeline"), ("ratio", "projected_ratio")):
            compared += 1
            bad += row[key] != (None if r[col] is None else round(r[col], 1))
    for r in q("SELECT * FROM mart_projection_model WHERE is_headline = 1"):
        compared += 1
        bad += data["model"][str(r["cycle"])][r["week_index"]]["projected"] != round(r["projected_model"], 1)
    check("Outputs", "The page data file matches the database", len(data["weeks"]) == n_weeks and bad == 0,
          "%d pacing, projection, and model figures compared across all %d weeks; %d differ" % (compared, n_weeks, bad))
    bad = []
    for path in glob.glob(os.path.join(MARTS, "mart_*.csv")) + glob.glob(os.path.join(MARTS, "dim_*.csv")) + glob.glob(os.path.join(MARTS, "fact_*.csv")):
        table = os.path.basename(path)[:-4]
        with open(path, newline="") as f:
            if list(csv.reader(f)) != [[("" if v is None else str(v)) for v in row] for row in export.csv_rows(con, table)]:
                bad.append(table)
    check("Outputs", "Every CSV export holds exactly what its table holds", not bad,
          "%d files in data/marts compared cell by cell" % len(export.CSV_TABLES))
    tmp = tempfile.mkdtemp(prefix="pacing_gen_")
    generate.main(tmp)
    digest = lambda p: hashlib.sha256(open(p, "rb").read()).hexdigest()   # noqa: E731
    differ = [n for n in sorted(os.listdir(EXPORTS)) if digest(os.path.join(EXPORTS, n)) != digest(os.path.join(tmp, n))]
    shutil.rmtree(tmp)
    check("Outputs", "A second run of the generator produces identical files", not differ, "%d export files compared byte for byte" % len(os.listdir(EXPORTS)))

    con.close()
    passed = sum(r["passed"] for r in RESULTS)
    if not every_week:
        with open(CHECKS_JS, "w") as f:
            f.write("// Built by pipeline/checks.py.\nwindow.REPORT_CHECKS = ")
            json.dump({"passed": passed, "total": len(RESULTS), "generated_on": datetime.date.today().isoformat(), "checks": RESULTS}, f, indent=1)
            f.write(";\n")
    print("\n%d of %d checks passed" % (passed, len(RESULTS)))
    sys.exit(0 if passed == len(RESULTS) else 1)


if __name__ == "__main__":
    main()
