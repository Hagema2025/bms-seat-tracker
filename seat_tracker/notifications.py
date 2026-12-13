"""Telegram and ntfy notification delivery."""
import urllib.parse
import json
import time
import requests
from .config import TG_BOT_TOKEN, TG_GROUP_CHAT_ID, NTFY_URL, NTFY_SEAT_TOPIC, NTFY_AUTOLOCK_TOPIC

def send_ntfy_push(title, message, click_url=None, priority="5"):
    """Instant phone push via ntfy. Title must be plain ASCII (HTTP header)."""
    if not NTFY_SEAT_TOPIC:
        return
    headers = {"Title": title.encode("ascii", "ignore").decode(), "Priority": priority, "Tags": "tada"}
    if click_url:
        headers["Click"] = click_url
    try:
        requests.post(
            f"{NTFY_URL}/{NTFY_SEAT_TOPIC}",
            data=message.encode("utf-8"),
            headers=headers,
            timeout=8,
        )
    except Exception as e:
        print(f"   -> ⚠️ ntfy push failed: {e}")

def send_autolock_ntfy(payload):
    """Send the seat-watch configuration as a one-shot autolock ntfy message."""
    if not NTFY_AUTOLOCK_TOPIC:
        return False
    headers = {
        "Title": "BMS Auto-lock",
        "Priority": "high",
        "Tags": "ticket",
        "Content-Type": "application/json; charset=utf-8",
    }
    try:
        response = requests.post(
            f"{NTFY_URL.rstrip('/')}/{NTFY_AUTOLOCK_TOPIC.lstrip('/')}",
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            headers=headers,
            timeout=10,
        )
        if response.status_code not in (200, 201):
            print(f"   -> ⚠️ autolock ntfy failed: HTTP {response.status_code} {response.text[:250]}")
            return False
        return True
    except requests.RequestException as exc:
        print(f"   -> ⚠️ autolock ntfy error: {exc}")
        return False

def send_telegram_alert(message, thread_id=None, pin=False, upi_url=None):
    # upi_url is kept for compatibility with the (disabled) auto-checkout flow.
    if upi_url:
        message += (
            f"\n\n➖➖➖➖➖➖➖➖➖➖\n"
            f"📱 **FAST CHECKOUT (MOBILE ONLY)**\n"
            f"1. Tap the link below to copy it.\n"
            f"2. Paste into Safari/Chrome to instantly open GPay/PhonePe.\n\n"
            f"`{upi_url}`\n"
            f"➖➖➖➖➖➖➖➖➖➖"
        )

    url = f"https://api.telegram.org/bot{TG_BOT_TOKEN}/sendMessage"
    payload = {"chat_id": TG_GROUP_CHAT_ID, "text": message, "parse_mode": "Markdown"}

    if thread_id:
        try: payload["message_thread_id"] = int(thread_id)
        except ValueError: pass

    if upi_url:
        encoded_upi = urllib.parse.quote(upi_url, safe="")
        qr_url = f"https://api.qrserver.com/v1/create-qr-code/?size=400x400&data={encoded_upi}"
        payload["reply_markup"] = {"inline_keyboard": [[{"text": "📱 Show QR Code (Scan to Pay)", "url": qr_url}]]}

    try:
        response = requests.post(url, json=payload, timeout=12)
        if response.status_code != 200:
            print(f"   -> ❌ TELEGRAM REJECTED THE MESSAGE! Reason: {response.text}")
            return None

        # Capture and return the message_id for later editing
        msg_id = response.json().get("result", {}).get("message_id")

        if pin and msg_id:
            pin_url = f"https://api.telegram.org/bot{TG_BOT_TOKEN}/pinChatMessage"
            requests.post(pin_url, json={
                "chat_id": TG_GROUP_CHAT_ID, "message_id": msg_id, "disable_notification": False
            }, timeout=10)
            print(f"   -> 📌 Alert pinned to thread {thread_id}.")

        return msg_id
    except Exception as e:
        print(f"⚠️ Telegram communication channel failed: {e}")
        return None

def send_telegram_batch(messages, thread_id=None):
    """Send one formatted digest per Telegram thread for this polling cycle."""
    if not TG_BOT_TOKEN or not TG_GROUP_CHAT_ID or not messages:
        return False

    blocks = [str(message).strip() for message in messages if str(message).strip()]
    if not blocks:
        return False
    heading = "📣 <b>SEAT TRACKER UPDATE</b>"
    chunks = []
    current = heading
    for block in blocks:
        addition = f"\n\n➖➖➖➖➖➖➖➖➖➖\n{block}"
        if len(current) + len(addition) > 3500 and current != heading:
            chunks.append(current)
            current = f"{heading}\n<i>(continued)</i>"
            addition = f"\n\n➖➖➖➖➖➖➖➖➖➖\n{block}"
        current += addition
    if current:
        chunks.append(current)

    url = f"https://api.telegram.org/bot{TG_BOT_TOKEN}/sendMessage"
    for index, chunk in enumerate(chunks):
        payload = {
            "chat_id": TG_GROUP_CHAT_ID,
            "text": chunk,
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
        }
        if thread_id:
            try:
                payload["message_thread_id"] = int(thread_id)
            except (TypeError, ValueError):
                pass
        try:
            response = requests.post(url, json=payload, timeout=12)
            if response.status_code == 429:
                try:
                    retry_after = int(response.json().get("parameters", {}).get("retry_after", 1))
                except (TypeError, ValueError):
                    retry_after = 1
                print(f"   -> ⏳ Telegram rate limit; waiting {retry_after}s before retry.")
                time.sleep(min(max(retry_after, 1), 15))
                response = requests.post(url, json=payload, timeout=12)
            if response.status_code != 200:
                print(f"   -> ❌ Telegram digest failed: HTTP {response.status_code} {response.text[:300]}")
                return False
            if index + 1 < len(chunks):
                time.sleep(1.1)
        except requests.RequestException as exc:
            print(f"   -> ⚠️ Telegram digest error: {exc}")
            return False
    print(f"   -> 📬 Sent {len(blocks)} update(s) in {len(chunks)} grouped Telegram message(s).")
    return True

def edit_telegram_message(message_id, new_text, thread_id=None):
    """Edits an existing Telegram message to prevent spam."""
    url = f"https://api.telegram.org/bot{TG_BOT_TOKEN}/editMessageText"
    payload = {
        "chat_id": TG_GROUP_CHAT_ID,
        "message_id": message_id,
        "text": new_text,
        "parse_mode": "Markdown"
    }
    try:
        r = requests.post(url, json=payload, timeout=10)
        if r.status_code != 200 and "not modified" not in r.text:
            print(f"   -> ⚠️ Telegram edit failed: {r.text[:200]}")
    except Exception as e:
        print(f"   -> ⚠️ Telegram edit error: {e}")

def send_expired_alert_with_button(show_name, thread_id, uid, scheduled_time, current_time):
    url = f"https://api.telegram.org/bot{TG_BOT_TOKEN}/sendMessage"
    msg_text = (
        f"⏰ **Showtime Reached — Tracking Ended**\n\n"
        f"🎬 **Feature:** '{show_name}'\n"
        f"📅 **Scheduled Start:** {scheduled_time}\n"
        f"🕒 **Current Stamp:** {current_time}\n\n"
        f"Seat tracking has stopped for this show."
    )
    payload = {
        "chat_id": TG_GROUP_CHAT_ID, "text": msg_text, "parse_mode": "Markdown",
        "reply_markup": {"inline_keyboard": [[{"text": "Purge Thread", "callback_data": f"delshowperm_{uid}"}]]}
    }
    if thread_id: payload["message_thread_id"] = thread_id
    try: requests.post(url, json=payload, timeout=10)
    except Exception: pass
