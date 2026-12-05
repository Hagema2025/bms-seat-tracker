"""Fetch read-only structural seat data from a pasted BookMyShow layout URL."""
from pathlib import Path
from urllib.parse import urlparse

from .seats import fetch_seat_layout


def parse_layout_url(value):
    """Return event, venue, session, and date values from a BMS seat-layout URL."""
    parsed = urlparse(value.strip())
    host = (parsed.hostname or "").lower()
    if not (host == "bookmyshow.com" or host.endswith(".bookmyshow.com")):
        raise ValueError("Paste a BookMyShow seat-layout link.")

    parts = [part for part in parsed.path.split("/") if part]
    try:
        index = parts.index("seat-layout")
        event_code, venue_code, session_id, show_date = parts[index + 1:index + 5]
    except (ValueError, IndexError):
        raise ValueError("The URL must include event, venue, session, and date after /seat-layout/.") from None

    if not all((event_code, venue_code, session_id, show_date)):
        raise ValueError("The URL is missing one or more show codes.")
    return event_code, venue_code.upper(), session_id, show_date


def copy_to_clipboard(value):
    """Try to copy the raw text using Tk, which ships with most Windows Python installs."""
    try:
        import tkinter

        root = tkinter.Tk()
        root.withdraw()
        root.clipboard_clear()
        root.clipboard_append(value)
        root.update()
        root.destroy()
        return True
    except Exception:
        return False


def main():
    print("BookMyShow raw seat-layout reader (read-only; does not reserve seats).")
    link = input("Paste the BookMyShow seat-layout link: ").strip()
    try:
        event_code, venue_code, session_id, show_date = parse_layout_url(link)
    except ValueError as error:
        print(f"Invalid link: {error}")
        return 2

    print(f"Fetching {venue_code} session {session_id} ({event_code}, {show_date})…")
    raw_data, error = fetch_seat_layout(session_id, venue_code, f"Session {session_id}")
    if not raw_data:
        print(f"Could not retrieve the layout: {error or 'no data returned'}")
        return 1

    output = Path.cwd() / f"seat_layout_raw_{venue_code}_{session_id}.txt"
    output.write_text(raw_data, encoding="utf-8")
    if copy_to_clipboard(raw_data):
        print(f"Raw layout saved to {output.name} and copied to the clipboard.")
        print("Open the Theatre layouts page and paste it into the raw layout box.")
    else:
        print(f"Raw layout saved to {output}.")
        print("Copy the text from that file into the raw layout box on the Theatre layouts page.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
