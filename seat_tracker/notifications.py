"""Telegram and ntfy notification delivery."""
import urllib.parse
import requests
from .config import TG_BOT_TOKEN, TG_GROUP_CHAT_ID, NTFY_URL, NTFY_SEAT_TOPIC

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
        f"⏰ **Runtime Boundary Exceeded!**\n\n"
        f"🎬 **Feature:** '{show_name}'\n"
        f"📅 **Scheduled Start:** {scheduled_time}\n"
        f"🕒 **Current Stamp:** {current_time}\n\n"
        f"Seat tracking interval terminated. Resource tracking paused."
    )
    payload = {
        "chat_id": TG_GROUP_CHAT_ID, "text": msg_text, "parse_mode": "Markdown",
        "reply_markup": {"inline_keyboard": [[{"text": "Purge Thread", "callback_data": f"delshowperm_{uid}"}]]}
    }
    if thread_id: payload["message_thread_id"] = thread_id
    try: requests.post(url, json=payload, timeout=10)
    except Exception: pass
