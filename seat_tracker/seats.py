"""BookMyShow polling and seat layout parsing/matching."""
import random
import time
from collections import Counter
from datetime import datetime
from zoneinfo import ZoneInfo
from curl_cffi import requests as cffi_requests
from .config import POST_HEADERS, SPACE_CODE, NOT_BOOKABLE_CODES, KNOWN_CODES

_unknown_codes = set()
RETRY_DELAYS = [1.5, 2.5, 3]

def slot_number(slot):
    """Display seat number (string) of a slot, or None if the slot is too short to be a seat."""
    if len(slot) < 4:
        return None
    raw = slot[2:]
    disp = raw.split("+")[1] if "+" in raw else raw
    try:
        return str(int(disp))
    except ValueError:
        return disp.lstrip("0") or disp

def count_seats(str_data, exclude_cats=()):
    """Venue-wide (bookable, total) seat counts. Spaces are skipped, a couple seat counts once."""
    if not str_data:
        return 0, 0
    parts = str_data.split("||")
    rows_data = parts[1] if len(parts) > 1 else parts[0]
    avail = total = 0
    for row_str in rows_data.split("|"):
        if not row_str or ":" not in row_str:
            continue
        units = []        # [display_no, all_slots_bookable]
        prev_no = None
        for slot in row_str.split(":")[2:]:
            no = slot_number(slot)
            if no is None or no == "0" or slot[1] == SPACE_CODE:   # short slot or space
                prev_no = None
                continue
            if slot[0] in exclude_cats:
                prev_no = None
                continue
            ok = slot[1] not in NOT_BOOKABLE_CODES
            if prev_no == no:                # second half of a couple seat
                units[-1][1] = units[-1][1] and ok
            else:
                units.append([no, ok])
            prev_no = no
        total += len(units)
        avail += sum(1 for _, ok in units if ok)
    return avail, total

def category_stats(str_data):
    rows = str_data.split("||")[-1]
    stats = {}
    for row_str in rows.split("|"):
        if ":" not in row_str:
            continue
        for slot in row_str.split(":")[2:]:
            no = slot_number(slot)
            if no is None or no == "0":
                continue
            c = stats.setdefault(slot[0], {"free": 0, "booked": 0})
            if slot[1] == "2":
                c["booked"] += 1
            elif slot[1] != "0":
                c["free"] += 1
    return stats

def auto_hidden_cats(str_data, st):
    stats = category_stats(str_data)
    open_cats = set(st.get("open_cats", []))
    # Any reported free or booked inventory confirms that this category is
    # active. A category with free seats must not be hidden just because it
    # has no bookings yet.
    open_cats |= {
        c for c, v in stats.items()
        if v["free"] > 0 or v["booked"] > 0
    }
    st["open_cats"] = sorted(open_cats)
    if not open_cats:
        return set()
    return {c for c in stats if c not in open_cats}

def category_names(str_data):
    parts = str_data.split("||")
    names = {}
    if len(parts) > 1:
        for c in parts[0].split("|"):
            f = c.split(":")
            if len(f) > 1:
                names[f[1]] = f[0]
    return names

def build_category_card(str_data, excl, st):
    stats = category_stats(str_data)
    names = category_names(str_data)
    open_cats = set(st.get("open_cats", []))
    since = st.setdefault("cat_since", {})
    now = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%d %b %I:%M %p")
    lines = ["🏷️ Categories"]
    for c in sorted(stats):
        if c in excl:
            s, icon, label = "hidden", "🙈", "Hidden (no active inventory)"
        elif c in open_cats:
            s, icon, label = "open", "🔓", "Open (inventory seen)"
        else:
            s, icon, label = "unknown", "❓", "Unknown (no active inventory seen yet)"
        if since.get(c, {}).get("state") != s:
            since[c] = {"state": s, "at": now}
        v = stats[c]
        lines.append(f"{icon} {names.get(c, c)} ({c}): {label}\n"
                     f"     {v['free']} free · {v['booked']} booked · since {since[c]['at']}")
    return "\n".join(lines)

def fmt_dur(secs):
    secs = int(round(secs))
    h, rem = divmod(secs, 3600)
    m, s = divmod(rem, 60)
    parts = []
    if h: parts.append(f"{h} hr")
    if m: parts.append(f"{m} min")
    if s: parts.append(f"{s} sec")
    return " ".join(parts) or "0 sec"

def fetch_seat_layout(session_id, venue_code, show_name, max_retries=3):
    url = f"https://services-in.bookmyshow.com/doTrans.aspx?_={int(time.time() * 1000)}"
    payload = f"strParam4=&strParam5=Y&strParam6=&strParam7=N&strParam1={session_id}&strParam2=WEB&strParam3=&strVenueCode={venue_code}&lngTransactionIdentifier=0&strAppCode=MOBAND2&strFormat=json&strCommand=GETSEATLAYOUT"

    time.sleep(random.uniform(1.0, 2.5))
    last_reason = "Unknown Origin Error"

    for attempt in range(1, max_retries + 1):
        try:
            resp = cffi_requests.post(url, headers=POST_HEADERS, data=payload, impersonate="chrome", timeout=15)
            if resp.status_code == 200:
                str_data = resp.json().get("BookMyShow", {}).get("strData", "")
                if str_data: return str_data, None
                last_reason = "Empty structural array (Error Code 5)"
                print(f"   ⚠️ Polling successful but structure invalid for {session_id} (Attempt {attempt}/{max_retries})")
            elif resp.status_code in [403, 429]:
                last_reason = f"Cloudflare Request Block (HTTP {resp.status_code})"
            else:
                last_reason = f"Upstream Gateway Error (HTTP {resp.status_code})"
        except Exception as e:
            last_reason = f"Socket Exception: {e}"

        if attempt < max_retries:
            time.sleep(RETRY_DELAYS[min(attempt - 1, len(RETRY_DELAYS) - 1)])

    print(f"   ❌ Final telemetry extraction failure for {session_id}: {last_reason}")
    return "", last_reason

def parse_layout(str_data, exclude_cats=()):
    if not str_data: return {}
    parts = str_data.split("||")

    valid_categories = []
    if len(parts) > 1:
        for cat_str in parts[0].split("|"):
            if ":" in cat_str: valid_categories.append(cat_str.split(":")[0])

    fallback_category = valid_categories[0] if valid_categories else "CL"
    rows_data = parts[1] if len(parts) > 1 else parts[0]
    available_seats_by_row = {}

    for row_str in rows_data.split("|"):
        if not row_str or ":" not in row_str: continue
        elements = row_str.split(":")

        raw_cat = elements[0]
        category_code = raw_cat if raw_cat in valid_categories else fallback_category
        row_letter = elements[1]
        seats = elements[2:]

        avail_seats = []
        for grid_idx, seat in enumerate(seats):
            no = slot_number(seat)
            if no is None or no == "0":
                continue                      # short slot or space
            code = seat[1]
            if code in NOT_BOOKABLE_CODES:
                continue                      # space (0) / booked (2)
            if seat[0] in exclude_cats:
                continue                      # hidden category
            if code not in KNOWN_CODES and code not in _unknown_codes:
                _unknown_codes.add(code)
                print(f"   ⚠️ Unknown seat status code '{code}' (slot {seat!r}) - treated as bookable")
            avail_seats.append({"num": no, "idx": grid_idx})

        if avail_seats:
            available_seats_by_row[row_letter] = {"category": category_code, "width": len(seats), "seats": avail_seats}

    return available_seats_by_row

def build_seat_map(str_data, exclude_cats=()):
    """Return a compact row/seat snapshot for the read-only dashboard."""
    if not str_data:
        return []
    parts = str_data.split("||")
    rows_data = parts[1] if len(parts) > 1 else parts[0]
    excluded = set(exclude_cats)
    result = []

    for row_str in rows_data.split("|"):
        if not row_str or ":" not in row_str:
            continue
        elements = row_str.split(":")
        if len(elements) < 3:
            continue
        row = elements[1]
        seats = []
        by_number = {}
        for idx, slot in enumerate(elements[2:]):
            number = slot_number(slot)
            if number is None or number == "0" or slot[1] == SPACE_CODE:
                seats.append({"idx": idx, "status": "space"})
                continue
            category, code = slot[0], slot[1]
            status = "hidden" if category in excluded else (
                "booked" if code == "2" else "available"
            )
            if number in by_number:
                previous = by_number[number]
                # Split/couple slots are one seat; mark it unavailable if
                # either half is booked, matching the scraper's seat count.
                if status == "booked":
                    previous["status"] = "booked"
                previous["idxs"].append(idx)
            else:
                seat = {"num": number, "idx": idx, "idxs": [idx],
                        "category": category, "status": status}
                by_number[number] = seat
                seats.append(seat)
        if seats:
            result.append({"row": row, "width": len(elements) - 2, "seats": seats})
    return result

def find_matching_seats(available_by_row, show_reqs):
    seat_count = show_reqs.get("seat_count", 1)
    req_adj = show_reqs.get("require_adjacent", show_reqs.get("adjacent", False))
    row_prefs = show_reqs.get("row_preferences", {})
    any_row = len(row_prefs) == 0

    valid_seats_pool = {}
    for row, row_data in available_by_row.items():
        if not any_row and row not in row_prefs: continue
        allowed_seats = row_prefs.get(row, [])
        valid = [s for s in row_data["seats"] if s["num"] in allowed_seats] if allowed_seats else row_data["seats"]
        if valid:
            valid_seats_pool[row] = {"category": row_data["category"], "width": row_data["width"], "seats": valid}

    if not valid_seats_pool: return False, [], [], []

    if req_adj:
        ranked_matches = []
        for row, row_data in valid_seats_pool.items():
            cat = row_data["category"]
            seat_objs, row_center = row_data["seats"], row_data["width"] / 2.0
            for i in range(len(seat_objs) - seat_count + 1):
                window = seat_objs[i : i + seat_count]
                if all(window[j]["idx"] - window[j-1]["idx"] == 1 for j in range(1, seat_count)):
                    block_center = sum(s["idx"] for s in window) / seat_count
                    ranked_matches.append({
                        "score": abs(row_center - block_center),
                        "text": f"Row {row}: {', '.join([s['num'] for s in window])}",
                        "raw_seats": [{"row": row, "num": s["num"], "category": cat} for s in window]
                    })
        if not ranked_matches: return False, [], [], []

        ranked_matches.sort(key=lambda x: x["score"])
        all_matches_text = [m["text"] for m in ranked_matches]
        all_raw_lists = [m["raw_seats"] for m in ranked_matches]
        return True, all_matches_text[:5], all_matches_text, all_raw_lists
    else:
        all_valid_seats = []
        for row, row_data in valid_seats_pool.items():
            cat = row_data["category"]
            for s in row_data["seats"]: all_valid_seats.append({"row": row, "num": s["num"], "category": cat})
        if len(all_valid_seats) >= seat_count:
            found_seats = all_valid_seats[:seat_count]
            seat_sequence = ", ".join(f"{s['row']}-{s['num']}" for s in found_seats)
            match_text = f"Scattered Sequence: {seat_sequence}"
            return True, [match_text], [match_text], [found_seats]

        return False, [], [], []

def print_status_summary(str_data):
    parts = str_data.split("||")
    rows_data = parts[1] if len(parts) > 1 else parts[0]
    counts = Counter()
    bookable = []
    for row_str in rows_data.split("|"):
        if not row_str or ":" not in row_str:
            continue
        el = row_str.split(":")
        row = el[1]
        for slot in el[2:]:
            no = slot_number(slot)
            if no is None or no == "0":
                continue
            counts[slot[1]] += 1
            if slot[1] not in NOT_BOOKABLE_CODES:
                bookable.append(f"{row}-{no}[{slot}]")
    print("   -> 🔢 Status codes: " + ", ".join(f"{k}={v}" for k, v in sorted(counts.items())))
    print("   -> 🪑 Bookable (raw slot): " + " ".join(bookable))
