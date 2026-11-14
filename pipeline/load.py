#!/usr/bin/env python3
"""Load the exports and the seed tables into build/warehouse.sqlite, untouched.

    python3 pipeline/load.py

Every column is loaded as text and every blank as NULL. Nothing is cleaned here; the cleaning
rules live in sql/01_staging.sql where they can be read and tested.
"""
import csv
import os
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "build", "warehouse.sqlite")
SOURCES = [("raw_", os.path.join(ROOT, "data", "exports")), ("seed_", os.path.join(ROOT, "data", "seeds"))]


def main(db_path=DB, exports_dir=None, quiet=False):
    os.makedirs(os.path.dirname(db_path), exist_ok=True)
    if os.path.exists(db_path):
        os.remove(db_path)
    con = sqlite3.connect(db_path)
    sources = [("raw_", exports_dir or SOURCES[0][1]), SOURCES[1]]
    for prefix, folder in sources:
        for name in sorted(os.listdir(folder)):
            if not name.endswith(".csv"):
                continue
            table = prefix + name[:-4]
            with open(os.path.join(folder, name), newline="") as f:
                reader = csv.reader(f)
                cols = next(reader)
                con.execute("CREATE TABLE %s (%s)" % (table, ", ".join('"%s" TEXT' % c for c in cols)))
                rows = [[(v if v != "" else None) for v in row] for row in reader]
                con.executemany("INSERT INTO %s VALUES (%s)" % (table, ",".join("?" * len(cols))), rows)
            if not quiet:
                print("%-28s %7d rows" % (table, len(rows)))
    con.commit()
    con.close()


if __name__ == "__main__":
    main()
