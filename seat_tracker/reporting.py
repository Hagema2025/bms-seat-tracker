"""Outage history and status message formatting."""
import re
from datetime import datetime
from zoneinfo import ZoneInfo
from .seats import fmt_dur

MAX_LOG_LINES = 50
CARD_LINES = 3
FULL_FMT = "%Y-%m-%d %I:%M:%S %p"

def now_ist_str():
    return datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%I:%M:%S %p")

def short_reason(reason):
    text = str(reason).replace("`", "'").replace("\n", " ")
    text = re.sub(r"\b\d{4,}\b", "N", text)   # 15001 -> N, but HTTP 503 stays
    return text[:80]

def record_failure(fs, reason):
    """Same reason as the previous run -> count+1, else a new line (keeps exact order)."""
    reason = short_reason(reason)
    now = datetime.now(ZoneInfo("Asia/Kolkata")).strftime(FULL_FMT)
    fs["fail_total"] = fs.get("fail_total", 0) + 1
    log = fs.setdefault("fail_log", [])
    if log and log[-1]["reason"] == reason:
        log[-1]["count"] += 1
        log[-1]["last"] = now
    else:
        log.append({"reason": reason, "first": now, "last": now, "count": 1})
    del log[:-MAX_LOG_LINES]

def format_fail_log(log):
    return "\n".join(f"• `{e['reason']}` — {e['since']} — ×{e['count']}" for e in log)

def fmt_mins(mins):
    mins = int(round(mins))
    if mins < 1:
        return "<1 min"
    h, m = divmod(mins, 60)
    return f"{h} hr {m} min" if h else f"{mins} min"

def build_status_card(fs, header):
    outages = fs.get("outages", [])
    if outages:
        avg_secs = sum(o.get("secs", o["mins"] * 60) for o in outages) / len(outages)
        prev = (f"📊 Previous: {len(outages)} outage{'s' if len(outages) != 1 else ''}"
                f" · avg {fmt_dur(avg_secs)}")
    else:
        prev = "📊 Previous: none"
    log = fs.get("fail_log", [])
    shown = log[-CARD_LINES:]
    hidden = fs.get("fail_total", 0) - sum(e["count"] for e in shown)
    lines = [prev, header]
    if hidden > 0:
        lines.append(f"_…{hidden} earlier errors_")
    lines += [f"• `{e['reason']}` — {(e.get('first') or e.get('since') or '')[11:]} — ×{e['count']}" for e in shown]
    return "\n".join(lines)[:3900]
