"""Collect source failures during a run and report them once, loudly.

Every fetcher catches its own errors so one broken source never sinks a run.
The cost was silence: the Instagram token expired on 14 Oct 2026, Serper ran
out of credits on 13 Nov and City of Sydney moved its listings, and every
run still went green. Fetchers now report() what goes wrong; flush() at the
end of the run prints a GitHub Actions ::warning:: annotation per source
(visible on the run page) and posts one Discord alert listing them.
"""

import re

_REDACT = re.compile(r"(access_token|api_key|key|token)=[^&\s]+", re.I)
_problems = {}


def report(source, message):
    """Record one failure for `source`. Safe to call many times."""
    msg = _REDACT.sub(r"\1=***", str(message)).replace("\n", " ")[:200]
    _problems.setdefault(source, []).append(msg)


def problems():
    return dict(_problems)


def flush(send_alert=None):
    """Annotate the Actions run and send one alert. Returns the lines sent."""
    if not _problems:
        return []
    lines = []
    for source, msgs in sorted(_problems.items()):
        extra = f" (+{len(msgs) - 1} similar)" if len(msgs) > 1 else ""
        lines.append(f"{source}: {msgs[0]}{extra}")
    for line in lines:
        print(f"::warning title=Source failing::{line}")
    if send_alert:
        send_alert("sources failing this run:\n" + "\n".join(f"- {l}" for l in lines))
    _problems.clear()
    return lines
