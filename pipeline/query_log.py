#!/usr/bin/env python3
"""Write QUERY_LOG.md from the request files in sql/requests/ and their live results.

    python3 pipeline/query_log.py

Each request file starts with a short header (question, who asked, the answer, the trap). This
script runs every query against the current database and writes the header, the result, and the
check that verified it into one readable log, so the log can never drift from the data.
"""
import glob
import json
import os
import re
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, "build", "warehouse.sqlite")
CHECKS_JS = os.path.join(ROOT, "docs", "data", "checks.js")
OUT = os.path.join(ROOT, "QUERY_LOG.md")

INTRO = """# Query log

Seven questions of the kind enrollment staff ask, each answered with one SQL query.

How each one was made:

1. The question was written down in the asker's words, with the definitions agreed first
   (see [REPORT_REQUEST.md](REPORT_REQUEST.md) for a worked example).
2. An AI coding agent drafted the SQL against the model in [`sql/`](sql/).
3. The answer was recomputed a second way, in plain Python straight from the raw export files,
   with no SQL. [`pipeline/checks.py`](pipeline/checks.py) fails the build if the two disagree.
4. Each file names the trap: the reasonable-looking query that gives the wrong number.

This file is rebuilt by `python3 pipeline/query_log.py`, so the results below always come from
the current data. All records are synthetic.
"""


def header(text):
    fields, key = {}, None
    for line in text.splitlines():
        if not line.startswith("--"):
            break
        body = line[2:].strip()
        m = re.match(r"(Question|Asked by|Answer|The trap):\s*(.*)", body)
        if m:
            key = m.group(1)
            fields[key] = m.group(2)
        elif key and body and not body.startswith("Request"):
            fields[key] += " " + body
    return fields


def fmt(v):
    if v is None:
        return ""
    if isinstance(v, float):
        return ("%.1f" % v).rstrip("0").rstrip(".") if v != int(v) else "%d" % v
    if isinstance(v, int) and abs(v) >= 10000:
        return "{:,}".format(v)
    return str(v)


def main():
    con = sqlite3.connect(DB)
    verified = {}
    if os.path.exists(CHECKS_JS):
        text = open(CHECKS_JS).read()
        for c in json.loads(text[text.index("{"):text.rindex(";")])["checks"]:
            if c["group"] == "Requests":
                verified[c["name"][:2]] = c
    parts = [INTRO]
    for path in sorted(glob.glob(os.path.join(ROOT, "sql", "requests", "*.sql"))):
        name = os.path.basename(path)
        sql = open(path).read()
        h = header(sql)
        cur = con.execute(sql)
        cols = [c[0] for c in cur.description]
        rows = cur.fetchall()
        parts.append("\n## %s. %s\n" % (name[:2], h["Question"].strip('"')))
        parts.append("- **Asked by:** %s" % h["Asked by"])
        parts.append("- **What the query returns:** %s" % h["Answer"])
        parts.append("- **The trap:** %s" % h["The trap"])
        parts.append("- **SQL:** [`sql/requests/%s`](sql/requests/%s)" % (name, name))
        c = verified.get(name[:2])
        if c:
            parts.append("- **Verified:** %s. %s." % ("matches the Python recount" if c["passed"] else "DOES NOT MATCH the Python recount",
                                                     c["detail"][0].upper() + c["detail"][1:]))
        parts.append("")
        parts.append("| " + " | ".join(col.replace("_", " ") for col in cols) + " |")
        parts.append("|" + "|".join("---" for _ in cols) + "|")
        for r in rows:
            parts.append("| " + " | ".join(fmt(v) for v in r) + " |")
    with open(OUT, "w") as f:
        f.write("\n".join(parts) + "\n")
    print("QUERY_LOG.md written with %d requests" % len(glob.glob(os.path.join(ROOT, "sql", "requests", "*.sql"))))


if __name__ == "__main__":
    main()
