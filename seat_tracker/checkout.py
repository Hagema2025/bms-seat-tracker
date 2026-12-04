"""Legacy direct checkout flow; requires explicit global and per-show opt-in.

This flow may reserve seats and generate a UPI payment intent. It does not submit payment.
BookMyShow/Cloudflare blocks this flow from GitHub Actions, so it is local-only.
"""
import json
import os
import subprocess
import urllib.parse
from curl_cffi import requests as cffi_requests

USER_EMAIL = os.environ.get("BMS_EMAIL")
USER_PHONE = os.environ.get("BMS_MOBILE")
# Master switch; a show also needs ``"autobook": true`` in shows.json.
AUTO_CHECKOUT = True
WEB_TOKEN = "67x1xa33b4x422b361ba"

# ===============================================================================

def extract_tokens(event_code, venue_code, session_id, date_str):
    print("   -> 🕵️ Booting Puppeteer stealth to attempt Cloudflare bypass...")

    try:
        # Call the Node.js script
        result = subprocess.run(
            ["node", "token_extractor.js", event_code, venue_code, session_id, date_str],
            capture_output=True,
            text=True,
            timeout=180
        )
        if result.stderr.strip():
            print(f"   -> Node stderr: {result.stderr.strip()[:500]}")

        # Parse the JSON output from Node.js
        output = result.stdout.strip()
        tokens = json.loads(output)

        if "error" in tokens:
            print(f"   -> ⚠️ Puppeteer encountered an error: {tokens['error']}")
            return None, None

        # Build the curl_cffi session for the rest of the pipeline
        session = cffi_requests.Session(impersonate="chrome120")
        session.headers.update({
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
            "Upgrade-Insecure-Requests": "1"
        })

        # Inject the Puppeteer-derived cookies into the cffi session
        if tokens.get("cf_clearance"):
            session.cookies.set("cf_clearance", tokens["cf_clearance"], domain=".bookmyshow.com")
        if tokens.get("bmsId"):
            session.cookies.set("bmsId", tokens["bmsId"], domain=".bookmyshow.com")

        print(f"   -> 📊 Status -> bmsId: {bool(tokens.get('bmsId'))}, cf_clearance: {bool(tokens.get('cf_clearance'))}")

        return tokens, session

    except subprocess.TimeoutExpired:
        print("   -> ❌ Puppeteer extraction timed out.")
        return None, None
    except json.JSONDecodeError:
        print(f"   -> ❌ Failed to parse Puppeteer output. Raw output: {result.stdout}")
        return None, None
    except Exception as error:
        print(f"   -> ⚠️ Unexpected token extraction failure: {error}")
        return None, None


def extract_tokens_http(event_code, venue_code, session_id, date_str):
    """Acquire BMS cookies with curl_cffi only; this does not reserve seats."""
    home_url = "https://in.bookmyshow.com/explore/home/chennai"
    layout_url = (
        "https://in.bookmyshow.com/movies/chen/seat-layout/"
        f"{event_code}/{venue_code}/{session_id}/{date_str}"
    )
    session = cffi_requests.Session(impersonate="chrome")
    try:
        home = session.get(home_url, timeout=25)
        if home.status_code != 200:
            print(f"   -> Direct HTTP home request returned {home.status_code}.")
            return None, None

        layout = session.get(layout_url, timeout=25)
        if layout.status_code != 200:
            print(f"   -> Direct HTTP layout request returned {layout.status_code}.")
            return None, None

        tokens = {
            "x-token": WEB_TOKEN,
            "bmsId": session.cookies.get("bmsId", ""),
            "cf_clearance": session.cookies.get("cf_clearance", ""),
        }
        print(
            "   -> Direct HTTP cookies -> "
            f"bmsId: {bool(tokens['bmsId'])}, "
            f"cf_clearance: {bool(tokens['cf_clearance'])}"
        )
        if not tokens["bmsId"]:
            return None, None
        return tokens, session
    except Exception as error:
        print(f"   -> Direct HTTP token request failed: {error}")
        return None, None

def format_seat_string(seat_objs):
    formatted = f"|{len(seat_objs)}|"
    for s in seat_objs:
        formatted += f"{s['category']}|1|{s['row']}|{s['num']}|"
    return formatted

def run_auto_checkout(tokens, session, e_code, v_code, s_id, seat_objs, company_code):
    print("   -> 🚀 Initiating checkout sequence...")
    primary_category = seat_objs[0]["category"] if seat_objs else "CL"

    # --- STAGE 1: INVENTORY LOCK ---
    lock_url = "https://in.bookmyshow.com/api/v2/mobile/booking/movies"
    lock_headers = {
        "x-app-code": "WEB", "x-platform": "WEB", "x-platform-code": "WEB",
        "x-bms-id": tokens.get("bmsId", "")
    }
    lock_payload = {
        "appCode": "WEB", "venueCode": v_code, "eventCode": e_code,
        "sessionId": s_id, "numberOfTickets": len(seat_objs),
        "ticketCategory": primary_category,
        "selectedSeats": format_seat_string(seat_objs),
        "bmsId": tokens.get("bmsId", ""), "token": tokens["x-token"],
        "seatLayoutType": "Y", "offerData": {"offerSelected": False}, "companyCode": company_code,
    }

    print(f"   -> 🔒 Executing inventory lock (Category: {primary_category})...")
    resp = session.post(lock_url, json=lock_payload, headers=lock_headers)
    print(f"DEBUG Response Status: {resp.status_code}")
    print(f"DEBUG Response Body: {resp.text[:500]}")
    if resp.status_code != 200:
        print(f"   -> ❌ Lock acquisition failed. HTTP {resp.status_code}")
        return None

    lock_data = resp.json()
    t_uid = lock_data.get("transactionUID") or lock_data.get("bookingUID")
    t_id = lock_data.get("transactionId") or lock_data.get("bookingId")

    if not t_uid or not t_id:
        print("   -> ❌ Transaction identifier missing from response payload.")
        return None

    print(f"   -> ✅ Inventory secured. Transaction ID: {t_id}")

    # --- STAGE 2: CONTACT BINDING ---
    bind_headers = lock_headers.copy()
    bind_headers.update({
        "x-transaction-uid": t_uid, "x-token": tokens["x-token"], "x-payment-client-id": "movies",
        "x-email": USER_EMAIL, "x-phone": USER_PHONE, "x-mobile": USER_PHONE
    })

    bind_resp = session.get("https://in.bookmyshow.com/api/osp/v1/summary/layout/osp", headers=bind_headers)
    if bind_resp.status_code != 200:
        print(f"   -> ❌ Contact binding failed. HTTP {bind_resp.status_code}")
        return None

    # --- STAGE 3: PAYMENT INTENT GENERATION ---
    pay_url = "https://services-in.bookmyshow.com/doTrans.aspx"
    boundary = "----WebKitFormBoundaryan5s3RBMD9AfBuf0"

    form_fields = {
        "strAppCode": "WEB", "lngTransactionIdentifier": str(t_id),
        "strCommand": "SETPAYMENT", "strVenueCode": v_code,
        "strParam1": "|TYPE=UPI|UPITYPE=QRCODE|IMAGEURL=''|PROCESSTYPE=REQUEST|LSID=|MEMBERID=|CLIENTID=movies|",
        "strParam2": "|ETICKET=Y|MTICKET=Y|", "strParam3": USER_EMAIL, "strParam4": USER_PHONE,
        "strParam5": "", "strParam6": "", "strParam7": "", "strParam8": "", "strParam9": "", "strParam10": "",
        "strFormat": "json",
    }

    body_parts = []
    for name, value in form_fields.items():
        body_parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n")
    body_parts.append(f"--{boundary}--\r\n")
    raw_body = "".join(body_parts).encode("utf-8")

    pay_headers = bind_headers.copy()
    pay_headers.update({
        "Content-Type": f"multipart/form-data; boundary={boundary}",
        "origin": "https://in.bookmyshow.com", "referer": "https://in.bookmyshow.com/",
    })

    pay_resp = session.post(pay_url, headers=pay_headers, data=raw_body)

    if pay_resp.status_code == 200:
        try:
            str_data_list = pay_resp.json().get("BookMyShow", {}).get("strData", [])
            if str_data_list and isinstance(str_data_list, list):
                encoded_upi = str_data_list[0].get("BMSUPIQRPAYURL", "")
                if encoded_upi:
                    clean_upi = urllib.parse.unquote(encoded_upi)
                    print("   -> 🎉 SUCCESS! Payment intent decoded.")
                    return clean_upi
        except Exception as e:
            print(f"   -> ⚠️ Payment extraction parsing error: {e}")

    print("   -> ⚠️ Intent generation failed. Proceed to manual fallback.")
    return None

# ===============================================================================
