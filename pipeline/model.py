#!/usr/bin/env python3
"""Yield model for admitted students who have not replied, with a back-test and a bias check.

    python3 pipeline/model.py

For each class that has an earlier, finished class to learn from:

1. Yield model. In each report week between Regular Decision offers and the deposit deadline, fit
   a logistic regression on earlier classes' undecided admits at the same week. The outcome is whether the
   student was enrolled at census. Features are only what was known on the report date
   (sql/04_projection.sql, fact_open_admit_week). The model is fitted once for each single earlier
   class and once for all earlier classes together, so it can be compared with the SQL
   projections on the same information.
2. Support check. A feature that almost no training student has is dropped, not guessed at. When
   many students in the class being projected have such a feature, the week carries a warning:
   the model is being asked about a situation it never saw.
3. Range. Chance in how undecided admits reply, plus the uncertainty in the fitted model. The
   other parts of the projection (deposits already paid, waitlist, files in review) are held
   fixed, and the range says so.
4. Back-test. Every projection, every week, against the class that enrolled. Finished classes only.
5. Bias check. Expected against actual enrollment for groups of students, in a finished class.

Standard library only. The regression is fitted by Newton's method with a small ridge penalty.
"""
import math
import os
import sqlite3
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "build", "warehouse.sqlite")

MIN_TARGET = 200     # undecided admits needed in the class being projected
MIN_TRAIN = 500      # undecided admits needed in the earlier classes
MIN_SUPPORT = 20     # training students needed with a feature before it is estimated
WARN_SHARE = 0.05    # warn when this share of the class has a feature the model could not learn
RIDGE = 1.0
RANGE_Z = 1.645      # a 90 percent range
FLAG_Z = 3.0         # a gap this many standard deviations from chance ...
FLAG_POINTS = 2.0    # ... and at least this many percentage points is flagged
MIN_GROUP = 100

FEATURES = [
    ("Intercept", lambda r: 1.0),
    ("Deferred from Early Decision", lambda r: r["was_deferred"]),
    ("In state", lambda r: r["residency"] == "In state"),
    ("International", lambda r: r["residency"] == "International"),
    ("Great Lakes and Plains", lambda r: r["territory"] == "Great Lakes and Plains"),
    ("South", lambda r: r["territory"] == "South"),
    ("West", lambda r: r["territory"] == "West"),
    ("Recruited athlete", lambda r: r["is_athlete"]),
    ("First generation", lambda r: r["is_first_gen"]),
    ("Visited campus", lambda r: r["visited"]),
    ("Interviewed", lambda r: r["interviewed"]),
    ("Attended an admitted student day", lambda r: r["attended_admit_event"]),
    ("Reader rating (per point above 3)", lambda r: r["reader_rating"] - 3),
    ("Aid applicant, offer not yet sent", lambda r: r["aid_status"] == "waiting"),
    ("Aid offer in hand, high need", lambda r: r["aid_status"] == "High"),
    ("Aid offer in hand, middle need", lambda r: r["aid_status"] == "Mid"),
    ("Aid offer in hand, low need", lambda r: r["aid_status"] == "Low"),
    ("Pell eligible, offer in hand", lambda r: r["pell_with_offer"]),
]

GROUPS = [
    ("All undecided admits", lambda r: True),
    ("First generation", lambda r: r["is_first_gen"]),
    ("Not first generation", lambda r: not r["is_first_gen"]),
    ("Pell eligible", lambda r: r["aid_group"] == "Pell eligible"),
    ("Other aid applicant", lambda r: r["aid_group"] == "Other aid applicant"),
    ("No aid application", lambda r: r["aid_group"] == "No aid application"),
    ("In state", lambda r: r["residency"] == "In state"),
    ("Out of state", lambda r: r["residency"] == "Out of state"),
    ("International", lambda r: r["residency"] == "International"),
]


def raw_features(row):
    """All feature values for one student, as (feature number, value) pairs, zeros left out."""
    out = []
    for j, (_, fn) in enumerate(FEATURES):
        v = float(fn(row))
        if v != 0.0:
            out.append((j, v))
    return out


def solve(a, b):
    """Solve a x = b by Gaussian elimination with partial pivoting."""
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(m[r][col]))
        m[col], m[pivot] = m[pivot], m[col]
        for r in range(col + 1, n):
            f = m[r][col] / m[col][col]
            if f:
                for c in range(col, n + 1):
                    m[r][c] -= f * m[col][c]
    x = [0.0] * n
    for r in range(n - 1, -1, -1):
        x[r] = (m[r][n] - sum(m[r][c] * x[c] for c in range(r + 1, n))) / m[r][r]
    return x


def predict(beta, x):
    z = sum(beta[j] * v for j, v in x)
    return 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, z))))


def gradient_and_hessian(beta, xs, ys):
    k = len(beta)
    grad = [0.0] * k
    hess = [[0.0] * k for _ in range(k)]
    for x, y in zip(xs, ys):
        p = predict(beta, x)
        w = max(p * (1.0 - p), 1e-9)
        resid = y - p
        for j, v in x:
            grad[j] += v * resid
            wv = w * v
            hj = hess[j]
            for j2, v2 in x:
                hj[j2] += wv * v2
    for j in range(1, k):                 # the intercept is not penalised
        grad[j] -= RIDGE * beta[j]
        hess[j][j] += RIDGE
    return grad, hess


def fit(xs, ys, k):
    """Coefficients and the Hessian at the solution (its inverse approximates their covariance)."""
    beta = [0.0] * k
    for _ in range(40):
        grad, hess = gradient_and_hessian(beta, xs, ys)
        step = solve(hess, grad)
        beta = [b + s for b, s in zip(beta, step)]
        if max(abs(s) for s in step) < 1e-8:
            break
    return beta, gradient_and_hessian(beta, xs, ys)[1]


def fit_variance(hess, xs, ps):
    """Variance of a sum of predicted probabilities that comes from uncertainty in the fit (delta method)."""
    g = [0.0] * len(hess)
    for x, p in zip(xs, ps):
        w = p * (1.0 - p)
        for j, v in x:
            g[j] += w * v
    return max(0.0, sum(a * b for a, b in zip(g, solve(hess, g))))


def phase_of(as_of, cal):
    if as_of <= cal["ed1_release"]:
        return "1 Before Early Decision results"
    if as_of <= cal["rd_release"]:
        return "2 Before Regular Decision results"
    if as_of <= cal["deposit_deadline"]:
        return "3 Regular Decision reply window"
    return "4 After the deposit deadline"


def main(db_path=DB, quiet=False):
    if not os.path.exists(db_path):
        sys.exit("build/warehouse.sqlite is missing. Run the load and build steps first.")
    con = sqlite3.connect(db_path)
    con.row_factory = sqlite3.Row

    cycles = [r[0] for r in con.execute("SELECT cycle FROM dim_cycle ORDER BY cycle")]
    finished = {r[0]: bool(r[1]) for r in con.execute("SELECT cycle, is_finished FROM dim_cycle")}
    calendar = {}
    for r in con.execute("SELECT CAST(cycle AS INTEGER) AS cycle, event, event_date FROM seed_cycle_calendar"):
        calendar.setdefault(r["cycle"], {})[r["event"]] = r["event_date"]
    weeks = {(r["cycle"], r["week_index"]): r["as_of_date"] for r in con.execute("SELECT * FROM dim_week")}

    open_rows = {}
    for r in con.execute("SELECT * FROM fact_open_admit_week"):
        d = dict(r)
        d["x"] = raw_features(d)
        open_rows.setdefault((d["cycle"], d["week_index"]), []).append(d)

    pipeline = {(r["cycle"], r["baseline_cycle"], r["week_index"]): dict(r) for r in con.execute("SELECT * FROM mart_projection")}
    segment_rate = {(r["cycle"], r["baseline_cycle"], r["week_index"], r["round_group"], r["residency"]): r["rate"]
                    for r in con.execute("SELECT * FROM mart_projection_detail WHERE state = 'open'")}

    predictions, projection, coefficients, calibration, territory, backtest = [], [], [], [], [], []

    for cycle in cycles[1:]:
        earlier = [c for c in cycles if c < cycle and finished[c]]
        if not earlier:
            continue
        # (label, classes to learn from, the SQL baseline used for everything except undecided admits)
        training_sets = [(str(b), [b], b) for b in earlier]
        if len(earlier) > 1:
            training_sets.append((", ".join(str(b) for b in earlier), earlier, earlier[-1]))
        headline = training_sets[-1][0]

        for (c, week), rows in sorted(open_rows.items()):
            if c != cycle:
                continue
            as_of = weeks[(cycle, week)]
            if not (calendar[cycle]["rd_release"] < as_of <= calendar[cycle]["deposit_deadline"]):
                continue        # the model is for the reply window; outside it the SQL pipeline stands alone
            for label, classes, base_cycle in training_sets:
                base = pipeline.get((cycle, base_cycle, week))
                train = [r for b in classes for r in open_rows.get((b, week), [])]
                if base is None or len(rows) < MIN_TARGET or len(train) < MIN_TRAIN:
                    continue

                # Support check: estimate a feature only if enough training students have it.
                support = [0] * len(FEATURES)
                for r in train:
                    for j, _ in r["x"]:
                        support[j] += 1
                kept = [j for j in range(len(FEATURES)) if j == 0 or support[j] >= MIN_SUPPORT]
                slot = {j: i for i, j in enumerate(kept)}
                shrink = lambda r: [(slot[j], v) for j, v in r["x"] if j in slot]   # noqa: E731
                beta, hess = fit([shrink(r) for r in train], [float(r["enrolled"]) for r in train], len(kept))

                xs = [shrink(r) for r in rows]
                ps = [predict(beta, x) for x in xs]
                dropped = [j for j in range(1, len(FEATURES)) if j not in slot]
                unseen = sum(1 for r in rows if any(j in dropped for j, _ in r["x"]))
                warnings = []
                for j in dropped:
                    share = sum(1 for r in rows if any(jj == j for jj, _ in r["x"])) / len(rows)
                    if share >= WARN_SHARE:
                        warnings.append("%d percent of undecided admits are in a position no earlier class was in this "
                                        "week (%s). The model cannot adjust for it." % (round(100 * share), FEATURES[j][0].lower()))

                expected = sum(ps)
                var_chance = sum(p * (1 - p) for p in ps)
                var_fit = fit_variance(hess, xs, ps)
                sd = math.sqrt(var_chance + var_fit)
                projected = base["projected_pipeline"] - base["from_open"] + expected
                projection.append((cycle, week, as_of, label, int(label == headline), base_cycle, len(rows), len(train),
                                   expected, math.sqrt(var_chance), math.sqrt(var_fit), base["from_open"], projected,
                                   projected - RANGE_Z * sd, projected + RANGE_Z * sd, unseen / len(rows),
                                   " ".join(warnings) or None))
                if finished[cycle]:
                    actual = base["actual_enrolled"]
                    backtest.append((cycle, week, as_of, phase_of(as_of, calendar[cycle]), "Yield model", label,
                                     projected, actual, projected - actual, 100.0 * (projected - actual) / actual))
                if label != headline:
                    continue

                # Everything below is for the model the report shows: all earlier classes together.
                for j, (name, _) in enumerate(FEATURES):
                    b = beta[slot[j]] if j in slot else None
                    coefficients.append((cycle, week, as_of, name, b, None if b is None else math.exp(b), support[j]))
                for r, p in zip(rows, ps):
                    r["p_model"] = p
                    r["p_segment"] = segment_rate.get((cycle, cycle - 1, week, r["round_group"], r["residency"]))
                    predictions.append((cycle, week, r["application_id"], p, r["p_segment"]))
                by_terr = {}
                for r in rows:
                    t = by_terr.setdefault(r["territory"], [0, 0.0, 0])
                    t[0] += 1
                    t[1] += r["p_model"]
                    t[2] += r["enrolled"]
                for name, (n, exp_n, act_n) in sorted(by_terr.items()):
                    territory.append((cycle, week, as_of, name, n, exp_n, act_n if finished[cycle] else None))

                if not finished[cycle]:
                    continue                    # a class in progress has no outcome to check against
                for method, key in (("Yield model", "p_model"), ("Pipeline", "p_segment")):
                    if any(r[key] is None for r in rows):
                        continue
                    for name, member in GROUPS:
                        idx = [i for i, r in enumerate(rows) if member(r)]
                        if len(idx) < MIN_GROUP:
                            continue
                        probs = [rows[i][key] for i in idx]
                        exp_n = sum(probs)
                        act_n = sum(rows[i]["enrolled"] for i in idx)
                        var = sum(p * (1 - p) for p in probs)
                        if method == "Yield model":
                            var += fit_variance(hess, [xs[i] for i in idx], probs)
                        sd_n = math.sqrt(var) or 1.0
                        gap = 100.0 * (exp_n - act_n) / len(idx)
                        z = (exp_n - act_n) / sd_n
                        flag = int(abs(z) >= FLAG_Z and abs(gap) >= FLAG_POINTS)
                        calibration.append((cycle, week, as_of, method, name, len(idx), exp_n, act_n, gap, z, flag))

    # Back-test of the two SQL projections, on every baseline they can use. Finished classes only.
    for (cycle, base_cycle, week), base in sorted(pipeline.items()):
        actual = base["actual_enrolled"]
        if not finished[cycle] or not actual:
            continue
        as_of = weeks[(cycle, week)]
        phase = phase_of(as_of, calendar[cycle])
        for method, value in (("Ratio", base["projected_ratio"]), ("Pipeline", base["projected_pipeline"])):
            if value is not None:
                backtest.append((cycle, week, as_of, phase, method, str(base_cycle), value, actual, value - actual,
                                 100.0 * (value - actual) / actual))

    out = [
        ("model_prediction", "cycle INTEGER, week_index INTEGER, application_id TEXT, p_model REAL, p_segment REAL",
         predictions),
        ("mart_projection_model",
         "cycle INTEGER, week_index INTEGER, as_of_date TEXT, trained_on TEXT, is_headline INTEGER, baseline_cycle INTEGER, "
         "n_open INTEGER, n_train INTEGER, model_open REAL, sd_chance REAL, sd_fit REAL, pipeline_open REAL, "
         "projected_model REAL, projected_low REAL, projected_high REAL, unsupported_share REAL, warning TEXT", projection),
        ("mart_model_coefficients", "cycle INTEGER, week_index INTEGER, as_of_date TEXT, feature TEXT, coefficient REAL, "
                                    "odds_ratio REAL, training_students INTEGER", coefficients),
        ("mart_calibration", "cycle INTEGER, week_index INTEGER, as_of_date TEXT, method TEXT, group_name TEXT, "
                             "n_open INTEGER, expected REAL, actual INTEGER, gap_points REAL, z REAL, flag INTEGER",
         calibration),
        ("mart_open_by_territory", "cycle INTEGER, week_index INTEGER, as_of_date TEXT, territory TEXT, n_open INTEGER, "
                                   "expected REAL, actual INTEGER", territory),
        ("mart_backtest", "cycle INTEGER, week_index INTEGER, as_of_date TEXT, phase TEXT, method TEXT, basis TEXT, "
                          "projected REAL, actual INTEGER, error REAL, pct_error REAL", backtest),
    ]
    for name, cols, rows in out:
        con.execute("DROP TABLE IF EXISTS %s" % name)
        con.execute("CREATE TABLE %s (%s)" % (name, cols))
        con.executemany("INSERT INTO %s VALUES (%s)" % (name, ",".join("?" * len(cols.split(",")))), rows)
    con.execute("DROP TABLE IF EXISTS mart_backtest_summary")
    con.execute("""CREATE TABLE mart_backtest_summary AS
                   SELECT cycle, phase, method, basis, COUNT(*) AS weeks,
                          AVG(ABS(error)) AS mean_abs_error, MAX(ABS(error)) AS max_abs_error,
                          AVG(ABS(pct_error)) AS mean_abs_pct_error
                   FROM mart_backtest GROUP BY cycle, phase, method, basis""")
    con.commit()

    if not quiet:
        print("yield model fitted in %d class, week, and training-set combinations" % len(projection))
        for r in con.execute("SELECT * FROM mart_backtest_summary WHERE phase LIKE '3%' ORDER BY cycle, basis, method"):
            print("  class %d  learned from %-10s %-12s weeks %d  mean miss %5.1f  largest %5.1f" % (
                r["cycle"], r["basis"], r["method"], r["weeks"], r["mean_abs_error"], r["max_abs_error"]))
        warned = con.execute("SELECT COUNT(*) FROM mart_projection_model WHERE warning IS NOT NULL AND is_headline = 1").fetchone()[0]
        flagged = con.execute("SELECT COUNT(*) FROM mart_calibration WHERE flag = 1").fetchone()[0]
        print("weeks with a support warning:", warned, " bias rows:", len(calibration), " flagged:", flagged)
    con.close()


if __name__ == "__main__":
    main()
