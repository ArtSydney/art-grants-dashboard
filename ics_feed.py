"""Write docs/deadlines.ics: a calendar of open-call deadlines to subscribe to.

One all-day event per open call with a deadline, each with a reminder a week
before. Calendar apps re-fetch a subscribed feed on their own, so new
deadlines appear without anyone saving them one at a time.
"""
from __future__ import annotations

import hashlib
from datetime import date, datetime, timedelta, timezone

from config import DOCS

FEED_PATH = DOCS / "deadlines.ics"


def _esc(s) -> str:
    return (str(s or "").replace("\\", "\\\\").replace(";", "\\;")
            .replace(",", "\\,").replace("\r", "").replace("\n", "\\n"))


def _fold(line: str) -> str:
    """RFC 5545: lines over 75 octets continue on the next line after a space."""
    out, cur = [], b""
    for ch in line:
        b = ch.encode("utf-8")
        if len(cur) + len(b) > 74:
            out.append(cur.decode("utf-8"))
            cur = b" " + b
        else:
            cur += b
    out.append(cur.decode("utf-8"))
    return "\r\n".join(out)


def write_feed(records, today: date) -> int:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ArtSydney//Open calls//EN",
        "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
        "X-WR-CALNAME:Art open call deadlines",
        "X-WR-CALDESC:Prize\\, grant and residency deadlines for Australian artists\\, from ArtSydney",
        "X-WR-TIMEZONE:Australia/Sydney",
        "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H",
    ]
    n = 0
    for r in records:
        if r.get("status") != "active" or not r.get("deadline"):
            continue
        if r.get("au_eligibility") == "ineligible":
            continue
        try:
            day = date.fromisoformat(r["deadline"][:10])
        except ValueError:
            continue
        if day < today:
            continue
        details = [x for x in (r.get("category"), r.get("amount"),
                               "Free entry" if str(r.get("entry_fee", "")).lower() == "free" else "",
                               r.get("source"), r.get("link")) if x]
        uid = hashlib.sha1(str(r.get("id")).encode()).hexdigest()[:16] + "@artsydney-calls"
        ev = [
            "BEGIN:VEVENT", "UID:" + uid, "DTSTAMP:" + stamp,
            "DTSTART;VALUE=DATE:" + day.strftime("%Y%m%d"),
            "DTEND;VALUE=DATE:" + (day + timedelta(days=1)).strftime("%Y%m%d"),
            "SUMMARY:" + _esc("Deadline: " + (r.get("title") or "")),
            "DESCRIPTION:" + _esc("\n".join(details)),
        ]
        if str(r.get("link", "")).startswith("http"):
            ev.append("URL:" + r["link"])
        ev += ["BEGIN:VALARM", "TRIGGER:-P7D", "ACTION:DISPLAY",
               "DESCRIPTION:" + _esc("Deadline in 7 days: " + (r.get("title") or "")),
               "END:VALARM", "END:VEVENT"]
        lines += ev
        n += 1
    lines.append("END:VCALENDAR")
    with open(FEED_PATH, "w", encoding="utf-8", newline="") as f:
        f.write("\r\n".join(_fold(l) for l in lines) + "\r\n")
    return n
