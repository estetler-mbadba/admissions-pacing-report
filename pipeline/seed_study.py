#!/usr/bin/env python3
"""Does the back-test depend on one roll of the dice? Rebuild the whole project on other seeds.

    python3 pipeline/seed_study.py [number of seeds, default 20]

The published report uses one seed. Its back-test is one draw: a different seed gives different
students, different timing, and different errors. This script regenerates the data under other
seeds, rebuilds the model each time, and records how far each projection missed in the weeks
between Regular Decision offers and the deposit deadline.

It writes data/marts/seed_study.csv (one row per seed, class, basis, and method) and
data/marts/seed_study_range.csv (how often the final class fell inside the yield model's range).
Run `make export` afterward to carry the summary onto the pages. It takes about 15 seconds a seed
and is not part of `make all`.
"""
import csv
import glob
import os
import shutil
import sqlite3
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import generate  # noqa: E402
import load      # noqa: E402
import model     # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MARTS = os.path.join(ROOT, "data", "marts")


def main():
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 20
    seeds = [generate.SEED] + list(range(1, n))
    errors, ranges = [], []
    started = time.time()
    for seed in seeds:
        folder = tempfile.mkdtemp(prefix="pacing_seed_")
        db = os.path.join(folder, "seed.sqlite")
        generate.main(os.path.join(folder, "exports"), seed)
        load.main(db, os.path.join(folder, "exports"), quiet=True)
        con = sqlite3.connect(db)
        for path in sorted(glob.glob(os.path.join(ROOT, "sql", "[0-9]*.sql"))):
            with open(path) as f:
                con.executescript(f.read())
        con.commit()
        con.close()
        model.main(db, quiet=True)
        con = sqlite3.connect(db)
        for r in con.execute("""SELECT cycle, basis, method, weeks, mean_abs_error, max_abs_error
                                FROM mart_backtest_summary WHERE phase LIKE '3%' ORDER BY cycle, basis, method"""):
            errors.append((seed,) + tuple(r))
        for r in con.execute("""SELECT m.cycle, COUNT(*), SUM(p.actual_enrolled BETWEEN m.projected_low AND m.projected_high),
                                       SUM(m.warning IS NOT NULL)
                                FROM mart_projection_model m
                                JOIN mart_projection p ON p.cycle = m.cycle AND p.baseline_cycle = m.baseline_cycle
                                                      AND p.week_index = m.week_index
                                WHERE m.is_headline = 1 GROUP BY m.cycle"""):
            ranges.append((seed,) + tuple(r))
        con.close()
        shutil.rmtree(folder)
        print("seed %-9d done (%.0f s so far)" % (seed, time.time() - started))

    os.makedirs(MARTS, exist_ok=True)
    with open(os.path.join(MARTS, "seed_study.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["seed", "cycle", "basis", "method", "weeks", "mean_abs_error", "max_abs_error"])
        w.writerows([(s, c, b, m, k, "%.2f" % mean, "%.2f" % worst) for s, c, b, m, k, mean, worst in errors])
    with open(os.path.join(MARTS, "seed_study_range.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["seed", "cycle", "weeks", "weeks_inside_range", "weeks_with_support_warning"])
        w.writerows(ranges)

    groups = {}
    for s, c, b, m, k, mean, worst in errors:
        groups.setdefault((c, b, m), []).append(mean)
    print("\nMean miss in students, reply window, across %d seeds (median, lowest to highest)" % len(seeds))
    for (c, b, m), values in sorted(groups.items()):
        values.sort()
        mid = values[len(values) // 2] if len(values) % 2 else (values[len(values) // 2 - 1] + values[len(values) // 2]) / 2
        print("  class %d  learned from %-10s %-12s %5.1f  (%.1f to %.1f)" % (c, b, m, mid, values[0], values[-1]))
    by_cycle = {}
    for s, c, weeks, inside, warned in ranges:
        t = by_cycle.setdefault(c, [0, 0, 0])
        t[0] += weeks
        t[1] += inside
        t[2] += warned
    for c, (weeks, inside, warned) in sorted(by_cycle.items()):
        print("  class %d  final class inside the 90 percent range in %d of %d weeks; support warning in %d" % (c, inside, weeks, warned))


if __name__ == "__main__":
    main()
