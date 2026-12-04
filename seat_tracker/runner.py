"""Coordinate one polling cycle for all configured shows."""
import time
import os
import requests
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from .config import (SHOWS_FILE, TRACKER_SHOWS_FILE, STATE_FILE, TG_BOT_TOKEN, TG_GROUP_CHAT_ID, CINEMA_CHAIN_URLS)
from .storage import load_json, save_json
from .checkout import AUTO_CHECKOUT, USER_EMAIL, USER_PHONE, extract_tokens_http, run_auto_checkout
from .notifications import (send_ntfy_push, send_telegram_alert, edit_telegram_message,
                            send_expired_alert_with_button)
from .reporting import (now_ist_str, record_failure, build_status_card, fmt_dur, FULL_FMT)
from .seats import (fetch_seat_layout, auto_hidden_cats, build_category_card, category_stats,
                    parse_layout, find_matching_seats, count_seats, _unknown_codes)

def _show_state_key(show):
    thread_id = show.get("message_thread_id")
    return f"{show.get('venue_code')}_{show.get('session_id')}_{thread_id or ''}"

def _show_expired(show, now):
    date_str = show.get("date")
    time_str = show.get("show_time")
    if not date_str or not time_str:
        return False
    try:
        show_dt = datetime.strptime(
            f"{date_str} {time_str.upper()}", "%Y%m%d %I:%M %p"
        ).replace(tzinfo=ZoneInfo("Asia/Kolkata"))
        return now >= show_dt + timedelta(minutes=30)
    except (TypeError, ValueError):
        return False

def main():
    print(f"🚀 CRON JOB INITIATED: {datetime.now(ZoneInfo('Asia/Kolkata')).strftime('%Y-%m-%d %H:%M:%S')}")
    state = load_json(STATE_FILE, {})
    source_shows = load_json(SHOWS_FILE, {})
    ist_now = datetime.now(ZoneInfo("Asia/Kolkata"))
    current_time = time.time()
    state_updated = False
    if not isinstance(source_shows, dict):
        source_shows = {}
    registry = load_json(TRACKER_SHOWS_FILE, {})
    if not isinstance(registry, dict):
        registry = {}
    shows = registry.setdefault("shows", {})
    removed_shows = registry.setdefault("removed", {})
    if not isinstance(shows, dict):
        shows = registry["shows"] = {}
    if not isinstance(removed_shows, dict):
        removed_shows = registry["removed"] = {}

    # Copy source configuration into the tracker-owned registry. The other
    # bot owns shows.json; this application never writes to that file.
    registry_updated = False
    for uid, source_show in source_shows.items():
        if not isinstance(source_show, dict):
            continue
        if _show_expired(source_show, ist_now):
            previous = shows.pop(uid, None)
            removal_record = {
                "session_id": source_show.get("session_id"),
                "date": source_show.get("date"),
                "venue_code": source_show.get("venue_code"),
                "message_thread_id": source_show.get("message_thread_id"),
            }
            old_removal_record = removed_shows.get(uid)
            removed_shows[uid] = removal_record
            state_key = _show_state_key(source_show)
            if state.pop(state_key, None) is not None:
                state_updated = True
            if previous is not None or old_removal_record != removal_record:
                registry_updated = True
            print(f"⏰ Source show '{source_show.get('name', 'Unknown')}' is past its tracking window; skipped.")
            continue
        if uid in removed_shows:
            removed = removed_shows[uid]
            old_identity = (removed.get("session_id"), removed.get("date")) if isinstance(removed, dict) else None
            new_identity = (source_show.get("session_id"), source_show.get("date"))
            if old_identity == new_identity:
                continue
            removed_shows.pop(uid, None)
        if shows.get(uid) != source_show:
            shows[uid] = dict(source_show)
            registry_updated = True

    if not shows:
        if state_updated:
            save_json(STATE_FILE, state)
        if registry_updated:
            save_json(TRACKER_SHOWS_FILE, registry)
        print("Empty tracking directive (shows.json). Concluding execution cycle.")
        return

    for uid, show in list(shows.items()):
        status = show.get("status")
        closed_at = show.get("closed_at", 0)
        s_name = show.get("name", "Unknown")
        thread_id = show.get("message_thread_id")
        s_id = show.get("session_id")
        v_code = show.get("venue_code")
        e_code = show.get("event_code")
        payment_mode = str(show.get("payment_mode", "upi")).strip().lower()

        # [DISABLED - auto-checkout] only used by the checkout API
        # c_code = show.get("company_code") or VENUE_TO_COMPANY.get(v_code, "INOX")
        theatre = show.get("theatre")

        if status == "closed":
            if closed_at and (current_time - closed_at) > (14 * 86400):
                if thread_id and TG_GROUP_CHAT_ID:
                    try:
                        requests.post(
                            f"https://api.telegram.org/bot{TG_BOT_TOKEN}/deleteForumTopic",
                            json={"chat_id": TG_GROUP_CHAT_ID, "message_thread_id": thread_id},
                            timeout=10
                        )
                    except Exception: pass
                exact_state_key = _show_state_key(show)
                if exact_state_key in state:
                    del state[exact_state_key]
                    state_updated = True
                del shows[uid]
                removed_shows[uid] = {
                    "session_id": s_id,
                    "date": show.get("date"),
                    "venue_code": v_code,
                    "message_thread_id": thread_id,
                }
                registry_updated = True
                print(f"🗑️ Retention boundary elapsed. Purged historical artifact for '{s_name}'.")
            continue

        state_key = _show_state_key(show)
        if not show.get("autobook", False) and state.get(state_key, {}).pop("autobook_attempted", None):
            state_updated = True
        print(f"\n🔍 Executing diagnostic for '{s_name}' (ID: {s_id})...")

        date_str = show.get("date")
        time_str = show.get("show_time")
        is_show_started = False

        if date_str and time_str:
            try:
                show_dt = datetime.strptime(f"{date_str} {time_str.upper()}", "%Y%m%d %I:%M %p").replace(tzinfo=ZoneInfo("Asia/Kolkata"))
                if ist_now >= show_dt: is_show_started = True
                if ist_now >= show_dt + timedelta(minutes=30):
                    if not state.get(state_key, {}).get("expired_notified"):
                        send_expired_alert_with_button(s_name, thread_id, uid, show_dt.strftime("%d/%m/%Y %I:%M %p"), ist_now.strftime("%d/%m/%Y %I:%M %p"))
                        if state_key not in state: state[state_key] = {}
                        state[state_key]["expired_notified"] = True
                        state_updated = True
                    # Remove this show from the tracker-owned active list and
                    # remember it so the source bot's copy is not re-imported.
                    shows.pop(uid, None)
                    removed_shows[uid] = {
                        "session_id": s_id,
                        "date": date_str,
                        "venue_code": v_code,
                        "message_thread_id": thread_id,
                    }
                    if state.pop(state_key, None) is not None:
                        state_updated = True
                    registry_updated = True
                    print(f"   -> ⏰ Runtime elapsed. Show retired from seat tracking.")
                    continue
            except Exception as dt_err:
                print(f"   -> ⚠️ Date parsing anomaly bypass: {dt_err}")

        started_banner = "⚠️ **NOTICE: Presentation Already Commenced!**\n" if is_show_started else ""
        str_data, error_reason = fetch_seat_layout(s_id, v_code, s_name)

        if state_key not in state: state[state_key] = {}

        if not str_data:
            fs = state[state_key]
            if not fs.get("serverfailed", False):
                fs["serverfailed"] = True
                fs["first_failed_time"] = now_ist_str()
                fs["first_failed_full"] = datetime.now(ZoneInfo("Asia/Kolkata")).strftime(FULL_FMT)
                fs["first_failed_ts"] = time.time()
                fs["fail_log"] = []
                fs["fail_total"] = 0
            record_failure(fs, error_reason or "Unknown error")
            state_updated = True
            save_json(STATE_FILE, state)

            status_msg_id = show.get("status_msg_id")
            if status_msg_id:
                header = f"🔴 **Outage #{len(fs.get('outages', [])) + 1}** — began {fs['first_failed_time']}"
                edit_telegram_message(status_msg_id, build_status_card(fs, header), thread_id)
            print(f"   -> ⚠️ Fetch failed for '{s_name}': {error_reason}")
            continue
        else:
            fs = state[state_key]
            if fs.get("serverfailed", False):
                dur_mins = (time.time() - fs.get("first_failed_ts", time.time())) / 60
                n = len(fs.get("outages", [])) + 1

                status_msg_id = show.get("status_msg_id")
                if status_msg_id:
                    header = f"🟢 **Restored** — outage #{n} lasted {fmt_dur(dur_mins * 60)} (at {now_ist_str()})"
                    edit_telegram_message(status_msg_id, build_status_card(fs, header), thread_id)

                # Save the finished outage, then clear the live data
                fs.setdefault("outages", []).append({
                    "n": n,
                    "start": fs.get("first_failed_full", "?"),
                    "end": datetime.now(ZoneInfo("Asia/Kolkata")).strftime(FULL_FMT),
                    "mins": round(dur_mins, 1),
                    "secs": round(dur_mins * 60),
                    "total_fails": fs.get("fail_total", 0),
                    "reasons": [
                        f"{e['reason']} | {e.get('first', e.get('since', '?'))} -> "
                        f"{e.get('last', e.get('first', e.get('since', '?')))} | x{e['count']}"
                        for e in fs.get("fail_log", [])
                    ],
                })
                fs["serverfailed"] = False
                for k in ("first_failed_time", "first_failed_full", "first_failed_ts",
                          "fail_log", "fail_total", "failure_count"):
                    fs.pop(k, None)
                state_updated = True
                print(f"    -> ✅ Upstream restored for '{s_name}'. Status card updated to green.")
        _unknown_codes.clear()            # collect unknown status codes for THIS show only
        excl = auto_hidden_cats(str_data, state[state_key])
        st = state[state_key]
        cat_msg_id = show.get("category_msg_id")
        card_text = build_category_card(str_data, excl, st)
        if cat_msg_id and card_text != st.get("cat_text"):
            edit_telegram_message(cat_msg_id, card_text, thread_id)
            st["cat_text"] = card_text


        print(f"   -> 🏷️ Auto-hidden: {sorted(excl)}  stats: {category_stats(str_data)}")
        current_avail = parse_layout(str_data, excl)
        unknown_codes_now = sorted(_unknown_codes)
        current_valid_seats = set()
        row_prefs = show.get("row_preferences", {})
        any_row = len(row_prefs) == 0

        for row, row_data in current_avail.items():
            if not any_row and row not in row_prefs: continue
            for s in row_data["seats"]:
                if not row_prefs.get(row, []) or s["num"] in row_prefs.get(row, []):
                    current_valid_seats.add(f"{row}-{s['num']}")

        is_match, top_5_matches, current_all_matches, current_raw_lists = find_matching_seats(current_avail, show)
        # print_status_summary(str_data)
        # print("   -> 🏷️ Categories:", str_data.split("||")[0])
        print(f"   -> 🎯 Matches: {current_all_matches}")

        # Checkout is opt-in per show and guarded once the flow is about to lock seats.
        if AUTO_CHECKOUT and show.get("autobook") is True and current_raw_lists:
            if os.environ.get("GITHUB_ACTIONS", "").lower() == "true":
                print("   -> Checkout skipped: direct checkout is local-only.")
            elif not USER_EMAIL or not USER_PHONE:
                print("   -> Checkout skipped: set BMS_EMAIL and BMS_MOBILE in .env.")
            elif payment_mode == "wallet":
                print("   -> Checkout skipped: wallet payment requires a logged-in BMS account; no UPI fallback was attempted.")
            elif payment_mode != "upi":
                print(f"   -> Checkout skipped: unsupported payment_mode '{payment_mode}'. Use 'upi' or 'wallet'.")
            elif state[state_key].get("autobook_attempted") == "booking":
                print("   -> Checkout already attempted for this show; set autobook false and run once to re-arm.")
            else:
                tokens, checkout_session = extract_tokens_http(e_code, v_code, s_id, date_str)
                if tokens and checkout_session:
                    company_code = show.get("company_code") or {
                        "INTO": "INOX", "INPR": "INOX", "INCH": "INOX", "FMCN": "INOX",
                        "PVHR": "PVR", "PGMV": "PVR", "PVES": "PVR", "PVSR": "PVR",
                        "PABC": "PVR", "PGRA": "PVR", "PVPZ": "PVR", "PVHC": "PVR",
                        "PCAN": "PVR", "PBRM": "PVR", "PSKL": "PVR", "CBMC": "CINEPOLIS",
                    }.get(v_code, "INOX")
                    try:
                        # Persist before the inventory-lock request to prevent duplicate reservations.
                        state[state_key]["autobook_attempted"] = "booking"
                        state_updated = True
                        save_json(STATE_FILE, state)
                        upi_url = run_auto_checkout(
                            tokens, checkout_session, e_code, v_code, s_id,
                            current_raw_lists[0], company_code,
                        )
                        if upi_url:
                            send_telegram_alert(
                                f"✅ **Checkout prepared**\n🎬 **Feature:** {s_name}\n"
                                f"🪑 **Seats:** {current_all_matches[0]}\n"
                                "Complete payment in your UPI app to finish booking.",
                                thread_id,
                                upi_url=upi_url,
                            )
                    except Exception as checkout_error:
                        print(f"   -> Checkout attempt failed: {checkout_error}")

        if state_key not in state or "known_seats" not in state[state_key]:
            print(f"   -> ⚡ Initialization cycle mapped for {s_name}. Bypassing delta logic.")
            previous_seats, previous_all_matches = set(), set()
        else:
            previous_seats = set(state[state_key].get("known_seats", []))
            previous_all_matches = set(state[state_key].get("all_matches", []))

        new_combinations = set(current_all_matches) - previous_all_matches
        lost_combinations = previous_all_matches - set(current_all_matches)

        # ---------------- ALERT CONTENT ----------------
        avail_cnt, total_cnt = count_seats(str_data, excl)
        seats_line = f"**Seats:** {avail_cnt} bookable in {total_cnt}"
        total_matches = len(current_all_matches)
        new_n, lost_n = len(new_combinations), len(lost_combinations)
        sep = "➖➖➖➖➖➖➖➖➖➖"

        if current_all_matches:
            top_lines = "\n".join(f"• ✅ {m}" for m in current_all_matches[:5])
            matches_text = f"🎯 **Top Viable Matches ({total_matches}):**\n{top_lines}"
            if total_matches > 5:
                matches_text += f"\n...and {total_matches - 5} more match{'es' if total_matches - 5 != 1 else ''}"
        else:
            matches_text = "🚫 **Inventory Exhausted.**"

        bms_url = f"https://in.bookmyshow.com/booktickets/{v_code}/{s_id}"
        bms_link = f"[BMS Application]({bms_url})"
        chain_url = CINEMA_CHAIN_URLS.get(v_code)
        if chain_url:
            chain_label = 'PVR Terminal' if 'pvr' in str(chain_url).lower() else 'INOX Terminal'
            action_links = f"🔗 {bms_link}  |  [{chain_label}]({chain_url})"
        else:
            action_links = f"🔗 {bms_link}"
        links = f"\n{action_links}" if current_all_matches else ""
        code_note = ""
        if unknown_codes_now:
            shown = ", ".join(f"`{c if c.isalnum() else '?'}`" for c in unknown_codes_now)
            code_note = f"\n⚠️ New seat status code appeared: {shown} — considered bookable"
        top_seats = " | ".join(current_all_matches[:3])

        # ---------------- SEND ----------------
        if new_n and not lost_n:
            print(f"   -> 🟢 NEW MATCHES: {new_n} released for {s_name}")
            send_ntfy_push(f"NEW MATCHES: {s_name}",
                           f"{new_n} blocks released. Seats {avail_cnt}/{total_cnt}. Best: {top_seats}",
                           click_url=bms_url)
            msg = (f"🚨 **NEW MATCHES**\n{started_banner}🎬 **Feature:** {s_name}\n"
                   f"{seats_line}\n"
                   f"🆕 **Newly Released:** {new_n} blocks\n"
                   f"{sep}\n{matches_text}{links}{code_note}")
            send_telegram_alert(msg, thread_id)

        elif new_n and lost_n:
            print(f"   -> 🔄 NEW AND LOST for {s_name}")
            send_ntfy_push(f"NEW AND LOST: {s_name}",
                           f"{new_n} new, {lost_n} taken. Seats {avail_cnt}/{total_cnt}. Best: {top_seats}",
                           click_url=bms_url)
            msg = (f"🔄 **NEW AND LOST MATCHES**\n{started_banner}🎬 **{s_name}**\n"
                   f"{seats_line}\n"
                   f"🆕 **Newly Released:** {new_n} blocks\n"
                   f"❌ **Secured by Others:** {lost_n} blocks\n"
                   f"{sep}\n{matches_text}{links}{code_note}")
            send_telegram_alert(msg, thread_id)

        elif lost_n:
            print(f"   -> 💔 LOST MATCHES for {s_name}")
            # Telegram only: no phone buzz when there's nothing to grab
            msg = (f"💔 **LOST MATCHES**\n{started_banner}🎬 **Feature:** {s_name}\n"
                   f"{seats_line}\n"
                   f"❌ **Secured by Others:** {lost_n} blocks\n"
                   f"{sep}\n{matches_text}{links}{code_note}")
            send_telegram_alert(msg, thread_id)

        # Always record the exact time the status was last checked/polled
        state[state_key]["last_checked_ist"] = ist_now.strftime("%Y-%m-%d %I:%M:%S %p")
        state[state_key]["known_seats"] = list(current_valid_seats)
        state[state_key]["all_matches"] = current_all_matches

        state_updated = True

    if state_updated: save_json(STATE_FILE, state)
    if registry_updated: save_json(TRACKER_SHOWS_FILE, registry)

    print(f"\n✅ CRON CYCLE TERMINATED: {datetime.now(ZoneInfo('Asia/Kolkata')).strftime('%Y-%m-%d %H:%M:%S')}")
