"""Write docs/data.json: the current open opportunities the dashboard renders.

Everything the dashboard shows is decided here. We keep active items only --
status field is the single source of truth set by main.py at classify time.
Eligibility is NOT filtered: 'unclear' items stay in and are badged on the
front end.

All timestamps use Sydney time (Australia/Sydney) so the "last updated" line
on the dashboard is correct whether the pipeline runs locally or in GitHub Actions.

A second-pass dedup runs here as a safety net for records that were already in
state before the new dedup-at-write-time logic was introduced, and for refresh
sources that can produce multiple versions of the same record in one run.
"""
import json
import re
from datetime import datetime
from zoneinfo import ZoneInfo

from config import DATA_FILE, ART_FORMS, WILDCARD_FORMS, DROP_IF_NO_ART_FORM
import dedup as _dedup
from ics_feed import write_feed

SYDNEY = ZoneInfo("Australia/Sydney")


_PREFIX_LINES = re.compile(r"^(?:Deadline:[^\n]*\n|Source:\s*Instagram[^\n]*\n)+")


def _today():
    return datetime.now(SYDNEY).date()


def _sort_key(rec):
    dl = rec.get("deadline")
    try:
        return (0, datetime.strptime(dl, "%Y-%m-%d").date())
    except (ValueError, TypeError):
        return (1, datetime(9999, 12, 31).date())


def build(state):
    today = _today()
    from datetime import timedelta
    cutoff = today - timedelta(days=90)

    def _include(r):
        if not isinstance(r, dict):
            return False
        if not r.get("relevant") or not r.get("english"):
            return False
        if DROP_IF_NO_ART_FORM and not r.get("art_forms"):
            return False
        status = r.get("status")
        if status == "active":
            return True
        if status == "closed":
            # include recently-closed items so the frontend toggle can show them
            dl = r.get("deadline")
            if dl:
                try:
                    dl_date = datetime.strptime(dl, "%Y-%m-%d").date()
                    return dl_date >= cutoff
                except ValueError:
                    pass
        return False

    candidates = [r for r in state.values() if _include(r)]

    # safety-net dedup for any pre-migration records or same-run refresh dupes
    deduped, dropped = _dedup.dedup(candidates)
    if dropped:
        print(f"  de-duplicated {dropped} record(s) at render time")

    records = sorted(deduped, key=_sort_key)

    # Safety cap: truncate fields that should never be long so bad data from
    # older runs or scraped junk can't break the frontend card layout.
    for r in records:
        # Older Instagram records kept the fetch-time prefix lines.
        for f in ("description", "summary"):
            if r.get(f):
                r[f] = _PREFIX_LINES.sub("", r[f]).strip()
        if len(r.get("amount", "")) > 30:
            r["amount"] = r["amount"][:30].rstrip()
        if len(r.get("description", "")) > 300:
            r["description"] = r["description"][:297].rstrip() + "..."

    open_count = sum(1 for r in records if r.get("status") == "active")
    disciplines = [f for f in ART_FORMS if f not in WILDCARD_FORMS]
    now_sydney = datetime.now(SYDNEY)
    payload = {
        "generated": now_sydney.isoformat(timespec="seconds"),
        "count": open_count,          # open items only (shown in header)
        "total": len(records),        # open + recently closed (for reference)
        "disciplines": disciplines,
        "wildcards": WILDCARD_FORMS,
        "items": records,
    }
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(DATA_FILE, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
    print(f"  wrote {len(records)} items ({open_count} active) to {DATA_FILE.name}")
    n = write_feed(records, today)
    print(f"  wrote {n} deadlines to deadlines.ics")
