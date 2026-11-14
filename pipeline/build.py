#!/usr/bin/env python3
"""Run sql/*.sql in order against build/warehouse.sqlite.

    python3 pipeline/build.py

The SQL files are the model. This script only runs them and reports how long each took.
Exports for the dashboard and for Tableau are written by pipeline/export.py.
"""
import glob
import os
import sqlite3
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "build", "warehouse.sqlite")


def main():
    if not os.path.exists(DB):
        sys.exit("build/warehouse.sqlite is missing. Run: python3 pipeline/load.py")
    con = sqlite3.connect(DB)
    for path in sorted(glob.glob(os.path.join(ROOT, "sql", "[0-9]*.sql"))):
        started = time.time()
        with open(path) as f:
            con.executescript(f.read())
        con.commit()
        print("%-22s %5.1f s" % (os.path.basename(path), time.time() - started))
    tables = con.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'fact_%' OR name LIKE 'mart_%' "
        "OR name LIKE 'dim_%' OR name LIKE 'stg_%') ORDER BY name").fetchall()
    for (name,) in tables:
        print("  %-24s %8d rows" % (name, con.execute("SELECT COUNT(*) FROM %s" % name).fetchone()[0]))
    con.close()


if __name__ == "__main__":
    main()
