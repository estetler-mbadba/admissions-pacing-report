#!/usr/bin/env python3
"""Write the marts as CSV (for Tableau, Power BI, or Excel) and as one data file for the pages.

    python3 pipeline/export.py

The pages in docs/ read docs/data/report-data.js and nothing else, so they open from a file or
any static host with no server.
"""
import csv
import datetime
import json
import os
import sqlite3
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import model  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "build", "warehouse.sqlite")
MARTS = os.path.join(ROOT, "data", "marts")
PAGE_DATA = os.path.join(ROOT, "docs", "data", "report-data.js")
SEED_STUDY = os.path.join(MARTS, "seed_study.csv")

CSV_TABLES = ["mart_pacing", "mart_cycle_totals", "mart_cleaning", "mart_projection", "mart_projection_detail",
              "mart_projection_model", "mart_backtest", "mart_backtest_summary", "mart_calibration",
              "mart_model_coefficients", "mart_open_by_territory", "dim_week", "dim_cycle", "fact_application"]

STAGES = [
    ("inquiries", "Inquiries", "People who entered the system some way other than an application.",
     ["overall", "residency", "territory"]),
    ("visits", "Campus visits", "Campus visits attended. A registration that ended in a no-show is not a visit.",
     ["overall", "residency", "territory"]),
    ("applications", "Applications", "Submitted applications, one per person.",
     ["overall", "round", "residency", "territory", "first_gen", "aid_intent"]),
    ("completed", "Completed files", "Applications with every required document received.",
     ["overall", "round", "residency", "territory", "first_gen", "aid_intent"]),
    ("admits", "Offers of admission", "Applicants whose offer has been released to them.",
     ["overall", "round", "residency", "territory", "first_gen", "aid_intent"]),
    ("deposits", "Net deposits", "Deposits paid, less students who have since cancelled.",
     ["overall", "round", "residency", "territory", "first_gen", "aid_intent"]),
]
DIMS = [
    ("overall", "All students", ["All"], {}),
    ("round", "Round applied", ["ED1", "ED2", "RD"],
     {"ED1": "Early Decision I", "ED2": "Early Decision II", "RD": "Regular Decision"}),
    ("residency", "Residency", ["In state", "Out of state", "International"], {}),
    ("territory", "Recruiting territory", ["Home state", "Great Lakes and Plains", "Northeast", "Mid-Atlantic", "South",
                                           "West", "International"], {}),
    ("first_gen", "First generation", ["First generation", "Not first generation"], {}),
    ("aid_intent", "Financial aid", ["Applying for aid", "Not applying for aid"], {}),
]
RELEASES = [("ed1_release", "Early Decision I decisions"), ("ed2_release", "Early Decision II decisions"),
            ("rd_release", "Regular Decision decisions")]


def csv_rows(con, table):
    """A table as the rows written to its CSV: header first, floats to four places."""
    cur = con.execute("SELECT * FROM %s" % table)
    yield [c[0] for c in cur.description]
    for row in cur:
        yield [("%.4f" % v if isinstance(v, float) else v) for v in row]


def rnd(v, places=1):
    return None if v is None else round(v, places)


def long_date(day):
    d = datetime.date.fromisoformat(day)
    return "%s %d" % (d.strftime("%B"), d.day)


def release_notes(con, cycles, report_cycle, week_of):
    """A note for each release that fell on a different day in an earlier class than in the newest one.

    For about two weeks after a release, the two classes are not at the same point: one has had
    more days for offers to be read and deposits to arrive. The report shows the note in those weeks.
    """
    cal = {}
    for r in con.execute("SELECT CAST(cycle AS INTEGER) AS cycle, event, event_date FROM seed_cycle_calendar"):
        cal.setdefault(r["cycle"], {})[r["event"]] = r["event_date"]
    notes = []
    for cycle in cycles:
        if cycle == report_cycle:
            continue
        shift = report_cycle - cycle
        for event, label in RELEASES:
            here = datetime.date.fromisoformat(cal[report_cycle][event])
            there = datetime.date.fromisoformat(cal[cycle][event])
            there_aligned = there.replace(year=there.year + shift)
            days = (there_aligned - here).days
            if days == 0:
                continue
            first, last = min(here, there_aligned), max(here, there_aligned) + datetime.timedelta(14)
            notes.append({
                "cycle": cycle, "kind": "release", "affects": "admits, deposits",
                "start_date": first.replace(year=first.year - shift).isoformat(),
                "end_date": last.replace(year=last.year - shift).isoformat(),
                "first_week": week_of(report_cycle, first.isoformat()),
                "last_week": week_of(report_cycle, last.isoformat()),
                "note": "%s went out on %s for the fall %d class, %d day%s %s than for the fall %d class (%s). For about "
                        "two weeks after a release, offers and deposits are not at the same point in the two classes." % (
                            label, long_date(cal[report_cycle][event]), report_cycle, abs(days), "" if abs(days) == 1 else "s",
                            "earlier" if days > 0 else "later", cycle, long_date(cal[cycle][event])),
            })
    return notes


def seed_study():
    if not os.path.exists(SEED_STUDY):
        return None
    with open(SEED_STUDY, newline="") as f:
        rows = list(csv.DictReader(f))
    groups = {}
    for r in rows:
        groups.setdefault((int(r["cycle"]), r["basis"], r["method"]), []).append(float(r["mean_abs_error"]))
    out = []
    for (cycle, basis, method), values in sorted(groups.items()):
        values.sort()
        n = len(values)
        median = values[n // 2] if n % 2 else (values[n // 2 - 1] + values[n // 2]) / 2
        out.append({"cycle": cycle, "basis": basis, "method": method, "seeds": n, "median": round(median, 1),
                    "low": round(values[0], 1), "high": round(values[-1], 1)})
    return {"seeds": len({r["seed"] for r in rows}), "rows": out}


def main():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    os.makedirs(MARTS, exist_ok=True)
    os.makedirs(os.path.dirname(PAGE_DATA), exist_ok=True)

    for table in CSV_TABLES:
        n = -1
        with open(os.path.join(MARTS, table + ".csv"), "w", newline="") as f:
            w = csv.writer(f)
            for row in csv_rows(con, table):
                w.writerow(row)
                n += 1
        print("%-28s %7d rows" % (table + ".csv", n))

    settings = dict(con.execute("SELECT key, value FROM seed_settings").fetchall())
    cycles = [r[0] for r in con.execute("SELECT cycle FROM dim_cycle ORDER BY cycle")]
    finished = {str(r[0]): bool(r[1]) for r in con.execute("SELECT cycle, is_finished FROM dim_cycle")}
    report_cycle = cycles[-1]
    weeks = {}
    for r in con.execute("SELECT * FROM dim_week ORDER BY week_index, cycle"):
        wk = weeks.setdefault(r["week_index"], {"i": r["week_index"], "report_date": r["report_date"], "dates": {}})
        wk["dates"][str(r["cycle"])] = r["as_of_date"]
    weeks = [weeks[i] for i in sorted(weeks)]
    n_weeks = len(weeks)
    default_week = next(w["i"] for w in weeks if w["report_date"] == settings["default_report_date"])

    def week_of(cycle, day):
        """The first report that includes this day (reports count through the day before their date)."""
        found = con.execute("SELECT MIN(week_index) FROM dim_week WHERE cycle = ? AND as_of_date > ?", (cycle, day)).fetchone()[0]
        return n_weeks - 1 if found is None else found

    calendar = {}
    for r in con.execute("SELECT CAST(cycle AS INTEGER) AS cycle, event, event_date, label FROM seed_cycle_calendar ORDER BY event_date"):
        calendar.setdefault(str(r["cycle"]), []).append(
            {"event": r["event"], "date": r["event_date"], "label": r["label"], "week": week_of(r["cycle"], r["event_date"])})
    notes = [{"cycle": int(r["cycle"]), "kind": "analyst", "start_date": r["start_date"], "end_date": r["end_date"],
              "affects": r["affects"], "note": r["note"], "first_week": week_of(int(r["cycle"]), r["start_date"]),
              "last_week": week_of(int(r["cycle"]), r["end_date"])}
             for r in con.execute("SELECT * FROM seed_cycle_notes")]
    notes += release_notes(con, cycles, report_cycle, week_of)
    goal = con.execute("SELECT value, note FROM seed_targets WHERE measure = 'class_goal' AND cycle = ?",
                       (str(report_cycle),)).fetchone()

    pacing = {}
    for r in con.execute("SELECT stage, dim, dim_value, cycle, week_index, n_to_date FROM mart_pacing ORDER BY week_index"):
        series = pacing.setdefault(r["stage"], {}).setdefault(r["dim"], {}).setdefault(r["dim_value"], {})
        series.setdefault(str(r["cycle"]), [0] * n_weeks)[r["week_index"]] = r["n_to_date"]

    # projection[class][baseline class][week]; null in a week when that baseline had not reached census
    projection = {}
    for r in con.execute("SELECT * FROM mart_projection ORDER BY week_index"):
        rows = projection.setdefault(str(r["cycle"]), {}).setdefault(str(r["baseline_cycle"]), [None] * n_weeks)
        rows[r["week_index"]] = {
            "deposited": int(r["n_deposited"]), "open": int(r["n_open"]), "waitlist": int(r["n_waitlist"]),
            "review": int(r["n_review"]), "future": rnd(r["n_future_estimated"], 0),
            "from_deposited": rnd(r["from_deposited"]), "from_open": rnd(r["from_open"]),
            "from_waitlist": rnd(r["from_waitlist"]), "from_review": rnd(r["from_review"]),
            "from_future": rnd(r["from_future"]), "pipeline": rnd(r["projected_pipeline"]),
            "ratio": rnd(r["projected_ratio"])}

    # model[class][week]: the yield model the report shows (learned from every earlier class);
    # null outside the reply window.
    model_rows = {}
    for r in con.execute("SELECT * FROM mart_projection_model WHERE is_headline = 1 ORDER BY week_index"):
        rows = model_rows.setdefault(str(r["cycle"]), [None] * n_weeks)
        rows[r["week_index"]] = {
            "open": r["n_open"], "expected": rnd(r["model_open"]),
            "sd_chance": rnd(r["sd_chance"], 2), "sd_fit": rnd(r["sd_fit"], 2),
            "projected": rnd(r["projected_model"]), "low": rnd(r["projected_low"]), "high": rnd(r["projected_high"]),
            "from_model": True, "trained_on": r["trained_on"], "n_train": r["n_train"],
            "baseline": r["baseline_cycle"], "unsupported_share": rnd(r["unsupported_share"], 3), "warning": r["warning"]}

    # backtest_weekly[class][basis][method][week]; basis is the class or classes the projection learned from
    backtest_weekly = {}
    for r in con.execute("SELECT * FROM mart_backtest ORDER BY week_index"):
        rows = backtest_weekly.setdefault(str(r["cycle"]), {}).setdefault(r["basis"], {}).setdefault(r["method"], [None] * n_weeks)
        rows[r["week_index"]] = rnd(r["projected"])

    def table(sql, **casts):
        out = []
        for r in con.execute(sql):
            d = dict(r)
            for k, places in casts.items():
                d[k] = rnd(d[k], places)
            out.append(d)
        return out

    in_range = con.execute("""SELECT m.cycle, COUNT(*) AS weeks,
                                     SUM(p.actual_enrolled BETWEEN m.projected_low AND m.projected_high) AS inside
                              FROM mart_projection_model m
                              JOIN mart_projection p ON p.cycle = m.cycle AND p.baseline_cycle = m.baseline_cycle
                                                    AND p.week_index = m.week_index
                              WHERE m.is_headline = 1 AND p.actual_enrolled IS NOT NULL
                              GROUP BY m.cycle""").fetchall()

    data = {
        "meta": {
            "title": "Weekly admissions pacing report",
            "college": "The example college (invented)",
            "synthetic": True,
            "generated_on": datetime.date.today().isoformat(),
            "export_date": settings["export_date"],
            "report_cycle": report_cycle,
            "cycles": cycles,
            "finished": finished,
            "default_week": default_week,
            "class_goal": {"value": int(goal["value"]), "note": goal["note"]},
            "calendar": calendar,
            "notes": notes,
            "method": {"ratio_min_deposits": 25, "cell_min": 30, "pace_prior": 50,
                       "model_min_target": model.MIN_TARGET, "model_min_train": model.MIN_TRAIN,
                       "model_min_support": model.MIN_SUPPORT, "warn_share": model.WARN_SHARE,
                       "range_pct": 90, "flag_z": model.FLAG_Z, "flag_points": model.FLAG_POINTS,
                       "group_min": model.MIN_GROUP},
            "published": table("SELECT cycle, measure, model_value, reported_value, source "
                               "FROM mart_cycle_totals ORDER BY cycle, measure"),
            "actual_enrolled": {str(r[0]): r[1] for r in con.execute(
                "SELECT a.cycle, SUM(a.is_enrolled) FROM fact_application a JOIN dim_cycle c ON c.cycle = a.cycle "
                "WHERE c.is_finished GROUP BY a.cycle")},
            "range_coverage": [{"cycle": r["cycle"], "weeks": r["weeks"], "inside": r["inside"]} for r in in_range],
        },
        "weeks": weeks,
        "stages": [{"key": k, "label": l, "definition": d, "dims": dims} for k, l, d, dims in STAGES],
        "dims": [{"key": k, "label": l, "values": [{"key": v, "label": labels.get(v, v)} for v in vals]}
                 for k, l, vals, labels in DIMS],
        "pacing": pacing,
        "projection": projection,
        "model": model_rows,
        "backtest_weekly": backtest_weekly,
        "backtest": table("SELECT cycle, phase, method, basis, weeks, mean_abs_error, max_abs_error, mean_abs_pct_error "
                          "FROM mart_backtest_summary ORDER BY cycle, phase, basis, method",
                          mean_abs_error=1, max_abs_error=1, mean_abs_pct_error=1),
        "calibration": table("SELECT cycle, week_index, method, group_name, n_open, expected, actual, gap_points, z, flag "
                             "FROM mart_calibration ORDER BY cycle, week_index, method, rowid", expected=1, gap_points=1, z=1),
        "coefficients": table("SELECT cycle, week_index, feature, coefficient, odds_ratio, training_students "
                              "FROM mart_model_coefficients ORDER BY cycle, week_index, rowid", coefficient=2, odds_ratio=2),
        "territory_open": table("SELECT cycle, week_index, territory, n_open, expected, actual FROM mart_open_by_territory "
                                "ORDER BY cycle, week_index, territory", expected=1),
        "cleaning": table("SELECT cycle, step, label, n FROM mart_cleaning ORDER BY cycle, step"),
        "seed_study": seed_study(),
    }
    with open(PAGE_DATA, "w") as f:
        f.write("// Built by pipeline/export.py. Synthetic data: no record describes a real person or a real college.\n")
        f.write("window.REPORT_DATA = ")
        json.dump(data, f, separators=(",", ":"))
        f.write(";\n")
    print("report-data.js %d KB, %d weeks, default week %d (%s), %d notes" % (
        os.path.getsize(PAGE_DATA) // 1024, n_weeks, default_week, settings["default_report_date"], len(notes)))
    con.close()


if __name__ == "__main__":
    main()
