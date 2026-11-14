#!/usr/bin/env python3
"""Generate synthetic admissions exports for three entering classes.

    python3 pipeline/generate.py

Nothing in the output describes a real person or a real college. The example college is
invented, and so are the five totals it "reported" for each class in data/seeds/reported_totals.csv
(applications, offers, enrolled students, Early Decision applications, Early Decision offers).
The generator starts from those totals and invents everything beneath them: who applied, when,
from where, and what happened next.

The files are shaped like exports from an admissions CRM, an aid system, and an athletics
recruiting system, and they carry the flaws real exports carry (see DATA_DICTIONARY.md, "Known
flaws"). The cleaning SQL has to remove those flaws to get back to the reported totals, the way
an office reconciles its own system to the figures it filed.

The run is seeded, so every rebuild produces the same files.
"""
import csv
import math
import os
import random
import sys
from datetime import date, datetime, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEEDS = os.path.join(ROOT, "data", "seeds")
OUT = os.path.join(ROOT, "data", "exports")
SAMPLE = os.path.join(ROOT, "data", "sample")
SEED = 20261114

# Settings for each cycle, invented like everything else here.
INVENTED = {
    2023: dict(inquiries=26500, ed1_share=0.60, ed1_admit_share=0.63, wl_admits=28, melt=0.062,
               early_tilt=0.00, aid_delay=False),
    2024: dict(inquiries=27200, ed1_share=0.63, ed1_admit_share=0.64, wl_admits=52, melt=0.068,
               early_tilt=0.00, aid_delay=True),
    2025: dict(inquiries=25400, ed1_share=0.61, ed1_admit_share=0.62, wl_admits=40, melt=0.066,
               early_tilt=0.05, aid_delay=False),
}

# The example college's home state, read from data/seeds/settings.csv in main().
HOME = "OH"
HOME_BOOST = 3.0     # how much more often a student from the home state applies

STATE_WEIGHTS = {
    "OH": 3.0, "NY": 11.0, "CA": 10.5, "IL": 6.0, "MA": 6.5, "PA": 5.5, "NJ": 4.5, "TX": 4.0, "MD": 3.5,
    "VA": 3.2, "CT": 3.2, "MI": 2.8, "WA": 2.4, "CO": 2.2, "MN": 2.2, "FL": 2.6, "GA": 1.8, "NC": 1.9,
    "DC": 1.4, "IN": 1.6, "WI": 1.4, "MO": 1.2, "OR": 1.3, "TN": 1.1, "KY": 1.0, "ME": 0.9, "NH": 0.8,
    "VT": 0.7, "RI": 0.6, "AZ": 0.9, "UT": 0.4, "NM": 0.4, "IA": 0.5, "KS": 0.4, "NE": 0.3, "SC": 0.5,
    "AL": 0.3, "LA": 0.4, "OK": 0.3, "AR": 0.2, "MS": 0.15, "WV": 0.3, "DE": 0.4, "MT": 0.25, "ID": 0.25,
    "WY": 0.1, "NV": 0.3, "HI": 0.3, "AK": 0.15, "ND": 0.08, "SD": 0.1,
}
COUNTRY_WEIGHTS = {
    "CN": 24, "IN": 12, "CA": 6, "KR": 6, "GB": 5, "VN": 5, "NP": 3, "PK": 3, "NG": 3, "BR": 3, "GH": 2,
    "KE": 2, "TR": 2, "DE": 2, "FR": 2, "JP": 2, "SG": 2, "HK": 2, "BD": 2, "MX": 2, "ET": 1.5, "ZW": 1,
}
VISIT_BASE = {"Home state": -0.5, "Great Lakes and Plains": -1.5, "Northeast": -1.9, "Mid-Atlantic": -1.8,
              "South": -2.5, "West": -2.6, "International": -4.6}
YIELD_REGION = {"Home state": 0.7, "Great Lakes and Plains": 0.3, "Northeast": 0.0, "Mid-Atlantic": 0.0,
                "South": -0.1, "West": -0.3, "International": 0.2}
EVENT_REGION = {"Home state": 0.7, "Great Lakes and Plains": 0.3, "Northeast": 0.0, "Mid-Atlantic": 0.0,
                "South": -0.2, "West": -0.4, "International": -2.5}
SPORTS = ["Swimming and diving", "Soccer", "Lacrosse", "Track and field", "Tennis", "Field hockey",
          "Basketball", "Football", "Baseball", "Softball", "Volleyball", "Cross country", "Golf"]
INTERESTS = [("Humanities", 0.22), ("Social sciences", 0.27), ("Natural sciences", 0.24),
             ("Fine arts", 0.09), ("Undecided", 0.18)]
INQUIRY_SOURCES = [("Search list", 0.34), ("Website form", 0.22), ("High school visit", 0.14),
                   ("College fair", 0.10), ("Virtual session", 0.10), ("Campus visit", 0.06), ("Referral", 0.04)]
CANCEL_REASONS = [("Chose another college", 0.52), ("Admitted from a waitlist elsewhere", 0.22),
                  ("Financial", 0.14), ("Gap year", 0.07), ("Visa", 0.05)]


def state_weights(early_decision=False):
    """Home states of U.S. applicants; the college's own state is over-represented, more so in Early Decision."""
    boost = HOME_BOOST * (1.8 if early_decision else 1.0)
    return [(s, w * (boost if s == HOME else 1.0)) for s, w in STATE_WEIGHTS.items()]


def sigmoid(x):
    return 1.0 / (1.0 + math.exp(-x))


def weighted(rng, pairs):
    """One draw from [(value, weight), ...]."""
    r = rng.random() * sum(w for _, w in pairs)
    for value, w in pairs:
        r -= w
        if r <= 0:
            return value
    return pairs[-1][0]


def pick(rng, items, weight_fn, k):
    """Draw exactly k items without replacement, with probability rising in weight."""
    if k <= 0:
        return []
    keyed = []
    for item in items:
        w = max(weight_fn(item), 1e-12)
        u = max(rng.random(), 1e-300)
        keyed.append((math.log(u) / w, id(item), item))
    keyed.sort(reverse=True)
    return [item for _, _, item in keyed[:k]]


def utc_offset_hours(local_dt):
    """Hours to add to U.S. Eastern local time to get UTC (4 in daylight time, 5 otherwise)."""
    y = local_dt.year
    start = date(y, 3, 8)
    start += timedelta((6 - start.weekday()) % 7)
    end = date(y, 11, 1)
    end += timedelta((6 - end.weekday()) % 7)
    in_dst = datetime(y, 3, start.day, 2) <= local_dt < datetime(y, 11, end.day, 2)
    return 4 if in_dst else 5


def between(rng, start, end, ramp=False):
    """A date from start to end inclusive; ramp=True puts more weight near the end."""
    n = (end - start).days
    if n <= 0:
        return start
    u = rng.random()
    if ramp:
        u = math.sqrt(u)
    return start + timedelta(min(n, int(u * (n + 1))))


class Ids:
    """Random, unique, information-free identifiers."""

    def __init__(self, rng, prefix, low, high):
        self.prefix = prefix
        self.pool = list(range(low, high))
        rng.shuffle(self.pool)

    def next(self):
        return "%s%07d" % (self.prefix, self.pool.pop())


class Writer:
    def __init__(self):
        self.rows = {name: [] for name in COLUMNS}

    def add(self, name, **row):
        self.rows[name].append(row)


COLUMNS = {
    "person": ["person_id", "entry_term", "email", "created_date", "first_source", "state", "country",
               "citizenship", "hs_type", "tags"],
    "application": ["application_id", "person_id", "entry_term", "round", "platform", "created_date",
                    "submitted_utc", "completed_date", "first_gen", "aid_intent", "academic_interest",
                    "reader_rating"],
    "decision": ["decision_id", "application_id", "decision_code", "reason", "confirmed_date", "released_date"],
    "deposit": ["deposit_id", "application_id", "paid_date", "amount", "method"],
    "interaction": ["interaction_id", "person_id", "type", "event_date", "status"],
    "aid_award": ["aid_ref", "slate_application_ref", "aid_year", "fafsa_received_date", "need_band",
                  "pell_eligible", "offer_date", "institutional_grant"],
    "athletics_recruit": ["recruit_id", "entry_year", "sport", "email", "status"],
}


def load_seed(name):
    with open(os.path.join(SEEDS, name), newline="") as f:
        return list(csv.DictReader(f))


def messy_state(rng, code, names):
    """Mostly a clean two-letter code; sometimes the way a person typed it."""
    r = rng.random()
    if r < 0.025:
        return names[code]
    if r < 0.037:
        return code.lower()
    if r < 0.045:
        return code + " "
    if r < 0.048:
        return names[code].upper()
    return code


def messy_email(rng, email):
    r = rng.random()
    if r < 0.5:
        return email.upper()
    if r < 0.8:
        return email[0].upper() + email[1:]
    return email + " "


def submit_datetime(rng, rnd, cycle, tilt):
    """Local (U.S. Eastern) date and time an application was submitted."""
    y = cycle
    if rnd == "ED1":
        dl = date(y - 1, 11, 15)
        segs = [(0.10, date(y - 1, 9, 1), date(y - 1, 10, 14), False),
                (0.34, date(y - 1, 10, 15), dl - timedelta(5), True),
                (0.545, None, None, None),
                (0.015, dl + timedelta(1), dl + timedelta(5), False)]
    elif rnd == "ED2":
        dl = date(y, 1, 15)
        segs = [(0.08, date(y - 1, 11, 20), date(y - 1, 12, 14), False),
                (0.32, date(y - 1, 12, 15), dl - timedelta(5), True),
                (0.59, None, None, None),
                (0.01, dl + timedelta(1), dl + timedelta(5), False)]
    else:
        dl = date(y, 1, 15)
        segs = [(0.05, date(y - 1, 9, 1), date(y - 1, 10, 31), False),
                (0.13 + tilt, date(y - 1, 11, 1), date(y - 1, 12, 14), False),
                (0.30, date(y - 1, 12, 15), dl - timedelta(5), True),
                (0.495 - tilt, None, None, None),
                (0.025, dl + timedelta(1), date(y, 2, 1), False)]
    seg = weighted(rng, [(s, s[0]) for s in segs])
    if seg[1] is None:
        offset = weighted(rng, [(4, 0.07), (3, 0.09), (2, 0.14), (1, 0.22), (0, 0.48)])
        day = dl - timedelta(offset)
    else:
        day = between(rng, seg[1], seg[2], seg[3])
    if day == dl:
        hour = weighted(rng, [(rng.randint(0, 7), 0.03), (rng.randint(8, 15), 0.22),
                              (rng.randint(16, 19), 0.25), (rng.randint(20, 23), 0.50)])
    else:
        hour = weighted(rng, [(rng.randint(7, 14), 0.3), (rng.randint(15, 19), 0.3), (rng.randint(20, 23), 0.4)])
    return datetime(day.year, day.month, day.day, hour, rng.randint(0, 59), rng.randint(0, 59))


def to_utc_text(local_dt):
    return (local_dt + timedelta(hours=utc_offset_hours(local_dt))).strftime("%Y-%m-%dT%H:%M:%SZ")


def new_applicant(rng, rnd, terr_of, cycle):
    ed = rnd in ("ED1", "ED2")
    intl = rng.random() < {"ED1": 0.07, "ED2": 0.10, "RD": 0.22}[rnd]
    if intl:
        country = weighted(rng, list(COUNTRY_WEIGHTS.items()))
        state, territory = "", "International"
    else:
        country = "US"
        state = weighted(rng, state_weights(ed))
        territory = terr_of[state]
    platform = weighted(rng, [("Common App", 0.93), ("Coalition", 0.04), ("QuestBridge", 0.03)])
    quest = platform == "QuestBridge" and not intl
    athlete = rng.random() < {"ED1": 0.30, "ED2": 0.12, "RD": 0.03}[rnd] * (0.3 if intl else 1.0)
    first_gen = rng.random() < (0.6 if quest else (0.16 if intl else 0.13))
    aid = quest or rng.random() < (0.58 if intl else 0.63)
    need, pell = "", False
    if aid:
        if quest:
            need = "High"
        elif intl:
            need = weighted(rng, [("Low", 0.10), ("Mid", 0.30), ("High", 0.60)])
        else:
            need = weighted(rng, [("Low", 0.27), ("Mid", 0.35), ("High", 0.38)])
        if not intl:
            pell = rng.random() < {"High": 0.58, "Mid": 0.08, "Low": 0.0}[need]
    affinity = rng.gauss(0, 1) + (0.8 if ed else 0.0)
    return dict(
        cycle=cycle, round=rnd, intl=intl, country=country, state=state, territory=territory,
        platform=platform, athlete=athlete, first_gen=first_gen, aid=aid, need=need, pell=pell,
        rating=weighted(rng, [(1, 0.07), (2, 0.20), (3, 0.36), (4, 0.27), (5, 0.10)]),
        affinity=affinity,
        visit=rng.random() < sigmoid(VISIT_BASE[territory] + 0.9 * affinity),
        interview=rng.random() < sigmoid(-1.7 + 0.7 * affinity),
        inquiry_first=rng.random() < sigmoid(0.1 + 0.5 * affinity),
        hs_type="International school" if intl else weighted(
            rng, [("Public", 0.58), ("Independent", 0.27), ("Religious", 0.09), ("Charter", 0.04), ("Homeschool", 0.02)]),
        interest=weighted(rng, INTERESTS),
        event=None, admit=None, admit_date=None, deposit_date=None, cancel_date=None, decisions=[],
    )


def inquiry_date(rng, cycle, latest):
    """When a person first entered the system as an inquiry, on or before `latest`."""
    y = cycle
    segs = [(0.10, date(y - 2, 8, 1), date(y - 2, 12, 31)), (0.35, date(y - 1, 1, 15), date(y - 1, 4, 30)),
            (0.10, date(y - 1, 5, 1), date(y - 1, 8, 31)), (0.40, date(y - 1, 9, 1), date(y - 1, 11, 30)),
            (0.05, date(y - 1, 12, 1), date(y, 1, 15))]
    for _ in range(50):
        seg = weighted(rng, [(s, s[0]) for s in segs])
        d = between(rng, seg[1], seg[2])
        if d <= latest:
            return d
    return min(latest, date(y - 2, 8, 1) + timedelta(rng.randint(0, 60)))


def generate_cycle(cycle, pub, cal, rng, ids, w, terr_of, names):
    inv = INVENTED[cycle]
    term = "Fall %d" % cycle
    y = cycle
    cs = cal["cycle_start"]
    release = {"ED1": cal["ed1_release"], "ED2": cal["ed2_release"], "RD": cal["rd_release"]}
    may1 = cal["deposit_deadline"]

    n_app, n_ed = pub["applications"], pub["ed_applications"]
    # A complete file that the applicant withdraws before a decision is still a reportable
    # application under the federal definition, so those files are part of the reported total.
    n_withdrawn = round(n_app * 0.02)
    n_ed1 = round(n_ed * inv["ed1_share"])
    counts = {"ED1": n_ed1, "ED2": n_ed - n_ed1, "RD": n_app - n_ed - n_withdrawn}
    a_ed1 = round(pub["ed_admits"] * inv["ed1_admit_share"])
    a_ed2 = pub["ed_admits"] - a_ed1
    a_wl = inv["wl_admits"]
    a_rd = pub["admits"] - pub["ed_admits"] - a_wl

    def decide(app, code, confirmed, released, reason=""):
        app["decisions"].append(dict(code=code, reason=reason, confirmed=confirmed, released=released))

    # ---- 1. Reportable applicants: complete files that received an institutional decision -----
    apps = []
    for rnd in ("ED1", "ED2", "RD"):
        for _ in range(counts[rnd]):
            a = new_applicant(rng, rnd, terr_of, cycle)
            a["submit"] = submit_datetime(rng, rnd, cycle, inv["early_tilt"])
            sub_day = a["submit"].date()
            a["created"] = max(cs, sub_day - timedelta(rng.randint(1, 45)))
            lag = 0 if rng.random() < 0.45 else 1 + int(rng.expovariate(1 / 9.0))
            a["complete"] = min(sub_day + timedelta(lag), release[rnd] - timedelta(10))
            a["complete"] = max(a["complete"], sub_day)
            apps.append(a)

    def admit_weight(a):
        return math.exp(1.15 * (a["rating"] - 3) + 1.0 * a["athlete"] + 0.25 * a["visit"] + 0.15 * a["interview"]
                        + 0.2 * a["first_gen"] - 0.6 * (a["intl"] and a["aid"]) + 0.5 * rng.gauss(0, 1))

    def confirm_day(rel):
        return rel - timedelta(rng.randint(2, 9))

    # Early Decision I and II
    rd_pool = [a for a in apps if a["round"] == "RD"]
    for rnd, n_admit in (("ED1", a_ed1), ("ED2", a_ed2)):
        pool = [a for a in apps if a["round"] == rnd]
        chosen = set(id(a) for a in pick(rng, pool, admit_weight, n_admit))
        for a in pool:
            rel = release[rnd]
            if id(a) in chosen:
                a["admit"], a["admit_date"] = rnd, rel
                decide(a, "ADMIT", confirm_day(rel), rel)
            elif rnd == "ED1" and rng.random() < 0.38:
                a["deferred"] = True
                decide(a, "DEFER", confirm_day(rel), rel)
                rd_pool.append(a)
            else:
                decide(a, "DENY", confirm_day(rel), rel)

    # Regular Decision, including applicants deferred from Early Decision I
    rel = release["RD"]
    chosen = set(id(a) for a in pick(rng, rd_pool, lambda a: admit_weight(a) * (0.7 if a.get("deferred") else 1.0), a_rd))
    waitlist = []
    for a in rd_pool:
        if id(a) in chosen:
            a["admit"], a["admit_date"] = "RD", rel
            decide(a, "ADMIT", confirm_day(rel), rel)
        elif rng.random() < (0.30 if a["rating"] >= 3 else 0.05):
            decide(a, "WAITLIST", confirm_day(rel), rel)
            waitlist.append(a)
        else:
            decide(a, "DENY", confirm_day(rel), rel)

    # Waitlist: some leave it, a few are admitted in May and June, the rest are closed out
    staying = []
    for a in waitlist:
        if rng.random() < 0.30:
            d = between(rng, rel + timedelta(5), may1 + timedelta(20))
            decide(a, "WITHDRAW", d, d, "Declined a waitlist place")
        else:
            d = between(rng, rel + timedelta(1), rel + timedelta(21))
            decide(a, "WL_ACCEPT", d, d, "Accepted a waitlist place")
            staying.append(a)
    wl_admits = pick(rng, staying, lambda a: math.exp(0.8 * a["affinity"]), a_wl)
    wl_ids = set(id(a) for a in wl_admits)
    batches = [may1 + timedelta(d) for d in (5, 12, 21, 40)]
    for a in staying:
        if id(a) in wl_ids:
            d = weighted(rng, [(batches[0], 0.4), (batches[1], 0.3), (batches[2], 0.2), (batches[3], 0.1)])
            a["admit"], a["admit_date"] = "WL", d
            decide(a, "ADMIT", d - timedelta(rng.randint(0, 2)), d, "From the waitlist")
        else:
            d = date(y, 6, 27)
            decide(a, "DENY", d, d, "Waitlist closed")

    # ---- 2. Replies: deposits, declines, and summer cancellations ------------------------------
    ed_admits = [a for a in apps if a["admit"] in ("ED1", "ED2")]
    rd_admits = [a for a in apps if a["admit"] == "RD"]
    n_ed_dep = round(len(ed_admits) * 0.975)
    n_wl_dep = round(a_wl * 0.62)
    total_dep = round(pub["enrolled"] / (1 - inv["melt"]))
    n_melt = total_dep - pub["enrolled"]
    n_rd_dep = total_dep - n_ed_dep - n_wl_dep

    # Early Decision admits deposit within three weeks; a few are released for financial reasons
    released_from_ed = set(id(a) for a in pick(
        rng, ed_admits, lambda a: {"High": 4.0, "Mid": 2.0}.get(a["need"], 1.0), len(ed_admits) - n_ed_dep))
    for a in ed_admits:
        if id(a) in released_from_ed:
            d = a["admit_date"] + timedelta(rng.randint(10, 25))
            decide(a, "DECLINE", d, d, "Released from Early Decision")
        else:
            a["deposit_date"] = a["admit_date"] + timedelta(1 + int(rng.expovariate(1 / 7.0)) % 21)

    # Aid offers: with the decision in a normal year, weeks late in a delayed year
    def aid_offer_date(a):
        if not a["aid"] or not a["admit"]:
            return None
        if inv["aid_delay"] and a["admit"] == "RD":
            return between(rng, date(y, 4, 12), date(y, 5, 2))
        return a["admit_date"] + timedelta(rng.randint(0, 4))

    for a in apps:
        a["aid_offer"] = aid_offer_date(a)

    # Admitted student events
    event_days = [d for d in (rel + timedelta(n) for n in range(7, 60)) if d <= date(y, 4, 26)]
    saturdays = [d for d in event_days if d.weekday() == 5][-3:-1]
    for a in rd_admits:
        if rng.random() < sigmoid(-2.3 + 1.1 * a["affinity"] + EVENT_REGION[a["territory"]]):
            a["event"] = rng.choice(saturdays) if rng.random() < 0.7 else rng.choice(event_days)

    def yield_weight(a):
        eta = (1.0 * a["affinity"] + 0.9 * a["visit"] + 1.4 * (a["event"] is not None) + 0.4 * a["interview"]
               + 1.3 * a["athlete"] + YIELD_REGION[a["territory"]] - 0.45 * (a["rating"] - 3)
               + {"High": 0.35, "Mid": 0.10, "Low": -0.10}.get(a["need"], 0.0) - 0.15 * a["pell"]
               - 0.10 * a["first_gen"] + 1.2 * bool(a.get("deferred")))
        return math.exp(eta)

    rd_dep_ids = set(id(a) for a in pick(rng, rd_admits, yield_weight, n_rd_dep))
    for a in rd_admits:
        delayed = inv["aid_delay"] and a["aid"]
        deadline = date(y, 5, 15) if delayed else may1
        if id(a) in rd_dep_ids:
            if delayed:
                start = a["aid_offer"] + timedelta(1)
                d = between(rng, max(start, date(y, 5, 8)), deadline) if rng.random() < 0.5 else between(rng, start, deadline)
            else:
                r = rng.random()
                if r < 0.12:
                    d = between(rng, rel + timedelta(1), rel + timedelta(7))
                elif r < 0.35:
                    d = between(rng, rel + timedelta(8), may1 - timedelta(11))
                elif r < 0.95:
                    d = between(rng, may1 - timedelta(10), may1, ramp=True)
                else:
                    d = between(rng, may1 + timedelta(1), may1 + timedelta(8))   # late, by arrangement
            if a["event"] and d < a["event"] and rng.random() < 0.85:
                d = min(a["event"] + timedelta(rng.randint(0, 10)), deadline)
            a["deposit_date"] = d
        elif rng.random() < 0.52:
            d = between(rng, rel + timedelta(2), deadline, ramp=rng.random() < 0.5)
            decide(a, "DECLINE", d, d, "Declined the offer")
        else:
            # The office closes unanswered offers two weeks after the deadline. Until then it
            # cannot tell a student who will never reply from one who will deposit late.
            d = deadline + timedelta(14)
            decide(a, "NORESPONSE", d, d, "Offer lapsed")

    wl_dep_ids = set(id(a) for a in pick(rng, wl_admits, lambda a: math.exp(a["affinity"]), n_wl_dep))
    for a in wl_admits:
        if id(a) in wl_dep_ids:
            a["deposit_date"] = a["admit_date"] + timedelta(rng.randint(2, 10))
        else:
            d = a["admit_date"] + timedelta(rng.randint(2, 10))
            decide(a, "DECLINE", d, d, "Declined the offer")

    depositors = [a for a in apps if a["deposit_date"]]
    assert len(depositors) == total_dep, (cycle, len(depositors), total_dep)

    def melt_weight(a):
        w_ = {"ED1": 0.3, "ED2": 0.3, "RD": 1.0, "WL": 1.6}[a["admit"]]
        return w_ * (2.0 if a["intl"] else 1.0) * (0.5 if a["athlete"] else 1.0)

    for a in pick(rng, depositors, melt_weight, n_melt):
        if a["admit"] in ("ED1", "ED2"):
            d = between(rng, a["deposit_date"] + timedelta(20), date(y, 8, 20))
        elif rng.random() < 0.65:
            d = between(rng, max(a["deposit_date"] + timedelta(3), may1 + timedelta(4)), date(y, 6, 30))
        else:
            d = between(rng, date(y, 7, 1), date(y, 8, 25))
        a["cancel_date"] = d
        reason = "Visa" if (a["intl"] and rng.random() < 0.35) else weighted(rng, CANCEL_REASONS[:4])
        decide(a, "CANCEL", d, d, reason)

    assert sum(1 for a in apps if a["deposit_date"] and not a["cancel_date"]) == pub["enrolled"]
    assert sum(1 for a in apps if a["admit"]) == pub["admits"]

    # ---- 3. Other submitted applications -------------------------------------------------------
    # "withdrawn": a complete file the applicant withdrew before a decision (reportable).
    # "incomplete": materials never arrived; the office closes the file (not reportable).
    extras = []
    for kind, n in (("withdrawn", n_withdrawn), ("incomplete", round(n_app * 0.031))):
        for _ in range(n):
            rnd = "RD" if kind == "withdrawn" else weighted(rng, [("RD", 0.88), ("ED2", 0.07), ("ED1", 0.05)])
            a = new_applicant(rng, rnd, terr_of, cycle)
            a["submit"] = submit_datetime(rng, rnd, cycle, inv["early_tilt"])
            sub_day = a["submit"].date()
            a["created"] = max(cs, sub_day - timedelta(rng.randint(1, 45)))
            a["rating"] = None
            a["visit"] = a["visit"] and rng.random() < 0.3
            if kind == "incomplete":
                a["complete"] = None
                d = release[rnd] + timedelta(rng.randint(5, 12))
                decide(a, "WITHDRAW", d, d, "Closed as incomplete")
            else:
                lag = 0 if rng.random() < 0.45 else 1 + int(rng.expovariate(1 / 9.0))
                a["complete"] = max(sub_day, min(sub_day + timedelta(lag), release[rnd] - timedelta(10)))
                d = between(rng, max(sub_day + timedelta(7), date(y - 1, 12, 15)), release[rnd] - timedelta(3))
                d = max(d, a["complete"])
                decide(a, "WITHDRAW", d, d, "Withdrew before a decision")
            a["aid_offer"] = None
            extras.append(a)

    # ---- 4. Started but never submitted --------------------------------------------------------
    starters = []
    for _ in range(round(n_app * 0.09)):
        a = new_applicant(rng, weighted(rng, [("RD", 0.9), ("ED2", 0.05), ("ED1", 0.05)]), terr_of, cycle)
        a["created"] = between(rng, cs, date(y, 1, 14))
        a["submit"], a["complete"], a["rating"], a["aid_offer"] = None, None, None, None
        a["visit"] = a["interview"] = False
        starters.append(a)

    # ---- 5. Write people, applications, decisions, deposits, interactions ----------------------
    def add_person(a, created, source, email, tags=""):
        pid = ids["person"].next()
        w.add("person", person_id=pid, entry_term=term, email=email, created_date=created, first_source=source,
              state=messy_state(rng, a["state"], names) if a["state"] else "", country=a["country"],
              citizenship="International" if a["intl"] else "US", hs_type=a["hs_type"], tags=tags)
        return pid

    def add_interaction(pid, kind, day, status="Attended"):
        w.add("interaction", interaction_id=ids["interaction"].next(), person_id=pid, type=kind,
              event_date=day, status=status)

    def add_application(a, pid, platform=None, submit=None, with_decisions=True):
        aid_ = ids["application"].next()
        submit = submit if submit is not None else a["submit"]
        w.add("application", application_id=aid_, person_id=pid, entry_term=term, round=a["round"],
              platform=platform or a["platform"], created_date=a["created"],
              submitted_utc=to_utc_text(submit) if submit else "",
              completed_date=(a["complete"] or "") if with_decisions else "",
              first_gen="Y" if a["first_gen"] else "N", aid_intent="Y" if a["aid"] else "N",
              academic_interest=a["interest"], reader_rating=a["rating"] if (a["rating"] and with_decisions) else "")
        if with_decisions:
            for d in a["decisions"]:
                w.add("decision", decision_id=ids["decision"].next(), application_id=aid_, decision_code=d["code"],
                      reason=d["reason"], confirmed_date=d["confirmed"], released_date=d["released"] or "")
            if a["deposit_date"]:
                w.add("deposit", deposit_id=ids["deposit"].next(), application_id=aid_, paid_date=a["deposit_date"],
                      amount=500, method=weighted(rng, [("Card", 0.7), ("ACH", 0.25), ("Check", 0.05)]))
                if rng.random() < 0.02:               # a payment that was submitted twice
                    w.add("deposit", deposit_id=ids["deposit"].next(), application_id=aid_,
                          paid_date=a["deposit_date"] + timedelta(rng.randint(0, 1)), amount=500, method="Card")
        return aid_

    other_platform = {"Common App": "Coalition", "Coalition": "Common App", "QuestBridge": "Common App"}

    def add_second_file(a, pid):
        """The same student, submitted a few days earlier through the other platform.

        Half of these were processed alongside the main file: they were marked complete and the
        college's decision was released on both. Counted file by file, those students are two
        applicants and two decisions.
        """
        submit = a["submit"] - timedelta(days=rng.randint(1, 6))
        mirrored = rng.random() < 0.5
        fid = ids["application"].next()
        w.add("application", application_id=fid, person_id=pid, entry_term=term, round=a["round"],
              platform=other_platform[a["platform"]], created_date=min(a["created"], submit.date() - timedelta(1)),
              submitted_utc=to_utc_text(submit), completed_date=(a["complete"] or "") if mirrored else "",
              first_gen="Y" if a["first_gen"] else "N", aid_intent="Y" if a["aid"] else "N",
              academic_interest=a["interest"], reader_rating="")
        if mirrored:
            first = next((d for d in a["decisions"] if d["code"] in ("ADMIT", "DENY", "WAITLIST", "DEFER")), None)
            if first:
                w.add("decision", decision_id=ids["decision"].next(), application_id=fid, decision_code=first["code"],
                      reason="", confirmed_date=first["confirmed"], released_date=first["released"])
    person_no = [0]

    def fresh_email():
        person_no[0] += 1
        return "p%d%05d@example.org" % (cycle % 100, person_no[0])

    emails_of_athletes, inquiry_emails = [], []
    for group, a in [("app", x) for x in apps] + [("extra", x) for x in extras] + [("start", x) for x in starters]:
        email = fresh_email()
        first_touch = a["created"]
        tags = "Fee waiver" if (a["pell"] and rng.random() < 0.6) else ""
        split_record = False
        if a["inquiry_first"] or a["visit"]:
            inq = inquiry_date(rng, cycle, a["created"] - timedelta(10))
            source = weighted(rng, INQUIRY_SOURCES)
            split_record = group != "start" and rng.random() < 0.016
            if split_record:
                # The inquiry form and the application created two records for one person.
                inquiry_pid = add_person(a, inq, source, messy_email(rng, email))
                pid = add_person(a, a["created"], a["platform"], email, tags)
            else:
                pid = inquiry_pid = add_person(a, inq, source, email, tags)
            first_touch = inq
        else:
            pid = inquiry_pid = add_person(a, a["created"], a["platform"], email, tags)

        # Interactions; anything before the application began sits on the inquiry record.
        def touch(kind, day, status="Attended"):
            add_interaction(inquiry_pid if day < a["created"] else pid, kind, day, status)

        rnd_release = release[a["round"]]
        if a["visit"]:
            touch("Campus visit", between(rng, max(first_touch, cs - timedelta(150)), rnd_release - timedelta(20)))
        if a["interview"] and a["submit"]:
            touch("Interview", between(rng, max(first_touch, date(y - 1, 9, 1)), rnd_release - timedelta(15)))
        if rng.random() < 0.30:
            touch("Virtual session", between(rng, first_touch, max(first_touch, date(y, 1, 10))))
        if a["inquiry_first"] and rng.random() < 0.25:
            touch("High school visit", between(rng, max(first_touch, date(y - 1, 9, 10)), date(y - 1, 11, 20)))
        if a["event"]:
            touch("Admitted student day", a["event"])
        elif a["admit"] == "RD" and rng.random() < 0.06:
            touch("Admitted student day", rng.choice(saturdays), "Registered - no show")

        aid_ = add_application(a, pid) if group != "start" else add_application(a, pid, with_decisions=False)
        a["application_id"] = aid_

        if group != "start":
            r = rng.random()
            if split_record and r < 0.16:
                add_second_file(a, inquiry_pid)      # on the other person record
            elif r < 0.006:
                add_second_file(a, pid)              # on the same person record
        if a["athlete"]:
            emails_of_athletes.append((email, a))

        # Aid file: one row per aid applicant who submitted
        if a["aid"] and a["submit"]:
            ref = aid_
            r = rng.random()
            ref = ref.lower() if r < 0.03 else (ref + " " if r < 0.05 else ref)
            fafsa_open, fafsa_close = ((date(y, 3, 11), date(y, 4, 20)) if inv["aid_delay"]
                                       else (date(y - 1, 10, 1), date(y, 2, 15)))
            offer = a.get("aid_offer")
            grant = ""
            if offer:
                low, high = {"High": (52, 68), "Mid": (30, 50), "Low": (8, 28)}[a["need"]]
                grant = rng.randint(low * 2, high * 2) * 500
            w.add("aid_award", aid_ref=ids["aid"].next(), slate_application_ref=ref, aid_year="%d-%02d" % (y, (y + 1) % 100),
                  fafsa_received_date=between(rng, fafsa_open, fafsa_close), need_band=a["need"],
                  pell_eligible=("Y" if a["pell"] else "N") if not a["intl"] else "", offer_date=offer or "",
                  institutional_grant=grant)

    # Decisions that were entered and then replaced before release (never shown to the applicant)
    decided = [a for a in apps if any(d["code"] in ("ADMIT", "DENY", "WAITLIST") for d in a["decisions"])]
    for a in rng.sample(decided, round(len(decided) * 0.012)):
        first = a["decisions"][0]
        swapped = {"ADMIT": "WAITLIST", "WAITLIST": "ADMIT", "DENY": "WAITLIST", "DEFER": "ADMIT"}[first["code"]]
        w.add("decision", decision_id=ids["decision"].next(), application_id=a["application_id"], decision_code=swapped,
              reason="", confirmed_date=first["confirmed"] - timedelta(rng.randint(1, 4)), released_date="")

    # A few aid rows that match no application in the export
    for _ in range(round(n_app * 0.004)):
        w.add("aid_award", aid_ref=ids["aid"].next(), slate_application_ref=ids["application"].next(),
              aid_year="%d-%02d" % (y, (y + 1) % 100),
              fafsa_received_date=(between(rng, date(y, 3, 11), date(y, 4, 20)) if inv["aid_delay"]
                                   else between(rng, date(y - 1, 10, 1), date(y, 2, 15))),
              need_band=weighted(rng, [("Low", 1), ("Mid", 1), ("High", 1)]), pell_eligible="N", offer_date="",
              institutional_grant="")

    # ---- 6. People who inquired and never applied ----------------------------------------------
    already = sum(1 for a in apps + extras + starters if a["inquiry_first"] or a["visit"])
    blank = dict(state="", country="US", intl=False, hs_type="")
    for _ in range(inv["inquiries"] - already):
        intl = rng.random() < 0.12
        p = dict(blank)
        if intl:
            p.update(country=weighted(rng, list(COUNTRY_WEIGHTS.items())), intl=True, hs_type="International school")
        else:
            p.update(state=weighted(rng, state_weights()),
                     hs_type=weighted(rng, [("Public", 0.62), ("Independent", 0.2), ("Religious", 0.1), ("", 0.08)]))
        email = fresh_email()
        created = inquiry_date(rng, cycle, date(y, 1, 15))
        pid = add_person(p, created, weighted(rng, INQUIRY_SOURCES), email)
        inquiry_emails.append(email)
        last = max(created, date(y - 1, 12, 15))
        if rng.random() < 0.06:
            add_interaction(pid, "Campus visit", between(rng, created, last),
                            weighted(rng, [("Attended", 0.85), ("Registered - no show", 0.10), ("Cancelled", 0.05)]))
        if rng.random() < 0.22:
            add_interaction(pid, "High school visit", between(rng, max(created, date(y - 1, 9, 10)), max(created, date(y - 1, 11, 20))))
        if rng.random() < 0.15:
            add_interaction(pid, "College fair", between(rng, created, last))
        if rng.random() < 0.12:
            add_interaction(pid, "Virtual session", between(rng, created, last),
                            weighted(rng, [("Attended", 0.7), ("Registered - no show", 0.3)]))

    # ---- 7. Test records left in the system by staff -------------------------------------------
    for i in range(12):
        t = new_applicant(rng, "RD", terr_of, cycle)
        pid = add_person(t, between(rng, cs, date(y - 1, 10, 1)), "Website form",
                         "test.applicant%02d.%d@example.org" % (i + 1, cycle), "Test Record")
        if i < 8:
            t["submit"] = submit_datetime(rng, "RD", cycle, 0)
            t["created"] = t["submit"].date() - timedelta(3)
            t["complete"] = t["submit"].date()
            if i < 5:
                decide(t, "ADMIT", rel - timedelta(3), rel)
                if i < 3:
                    t["deposit_date"] = rel + timedelta(5 + i)
            add_application(t, pid)

    # ---- 8. Athletics recruiting file -----------------------------------------------------------
    for email, a in emails_of_athletes:
        w.add("athletics_recruit", recruit_id=ids["recruit"].next(), entry_year=cycle, sport=rng.choice(SPORTS),
              email=email.upper() if rng.random() < 0.2 else email, status="Recruit")
    for _ in range(350):
        known = rng.random() < 0.6
        email = rng.choice(inquiry_emails) if known else "recruit%d.%d@example.org" % (rng.randint(10000, 99999), cycle)
        w.add("athletics_recruit", recruit_id=ids["recruit"].next(), entry_year=cycle, sport=rng.choice(SPORTS),
              email=email, status="Recruit")

    return dict(cycle=cycle, reportable=len(apps) + n_withdrawn, admits=pub["admits"], deposits=total_dep,
                enrolled=pub["enrolled"], other_submitted=len(extras), started_only=len(starters))


def main(out_dir=None, seed=SEED, quiet=None):
    """Write the exports. With no arguments: data/exports plus the sample files, seeded as shipped."""
    global HOME
    rng = random.Random(seed)
    HOME = {r["key"]: r["value"] for r in load_seed("settings.csv")}["home_state"]
    reported = {}
    for row in load_seed("reported_totals.csv"):
        reported.setdefault(int(row["cycle"]), {})[row["measure"]] = int(row["value"])
    calendar = {}
    for row in load_seed("cycle_calendar.csv"):
        calendar.setdefault(int(row["cycle"]), {})[row["event"]] = date.fromisoformat(row["event_date"])
    terr = load_seed("territories.csv")
    terr_of = {r["state_code"]: r["territory"] for r in terr}
    terr_of[HOME] = "Home state"
    names = {r["state_code"]: r["state_name"] for r in terr}

    ids = {
        "person": Ids(rng, "P", 1000000, 1400000), "application": Ids(rng, "A", 2000000, 2100000),
        "decision": Ids(rng, "D", 3000000, 3100000), "deposit": Ids(rng, "X", 4000000, 4020000),
        "interaction": Ids(rng, "I", 5000000, 5300000), "aid": Ids(rng, "F", 6000000, 6060000),
        "recruit": Ids(rng, "R", 7000000, 7020000),
    }
    w = Writer()
    quiet = (out_dir is not None) if quiet is None else quiet
    for cycle in sorted(reported):
        summary = generate_cycle(cycle, reported[cycle], calendar[cycle], rng, ids, w, terr_of, names)
        if not quiet:
            print(summary)

    # A normal run writes the full exports and the first rows of each as samples. A run to another
    # folder (the reproducibility check, the seed study) writes the exports only.
    targets = [(out_dir, None)] if out_dir else [(OUT, None), (SAMPLE, 25)]
    for folder, _ in targets:
        os.makedirs(folder, exist_ok=True)
    for name, cols in COLUMNS.items():
        rows = sorted(w.rows[name], key=lambda r: r[cols[0]])
        for folder, limit in targets:
            with open(os.path.join(folder, name + ".csv"), "w", newline="") as f:
                out = csv.DictWriter(f, fieldnames=cols)
                out.writeheader()
                out.writerows(rows if limit is None else rows[:limit])
        if not quiet:
            print("%-18s %7d rows" % (name, len(rows)))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None, int(sys.argv[2]) if len(sys.argv) > 2 else SEED)
