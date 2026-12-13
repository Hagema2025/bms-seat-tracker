# BMS Seat Tracker

A small BookMyShow seat monitor. The scraper checks configured shows, matches available seats against each show's preferences, and reports changes through Telegram and optionally ntfy.

## Project layout

- `seat_tracker/config.py` — environment settings, seat status codes, and cinema links.
- `seat_tracker/storage.py` — JSON loading and saving.
- `seat_tracker/seats.py` — BookMyShow polling, layout parsing, category handling, and seat matching.
- `seat_tracker/layout_probe.py` — read-only helper that fetches raw layout data from a pasted BookMyShow link.
- `seat_tracker/notifications.py` — Telegram and ntfy delivery.
- `seat_tracker/reporting.py` — outage history and status message formatting.
- `seat_tracker/checkout.py` — optional checkout pipeline, guarded by a global switch and each show's `autobook` setting.
- `seat_tracker/runner.py` — coordinates one scraper cycle across configured shows.
- `seat_tracker/__main__.py` — validates required settings and starts the tracker.
- `shows.json` — read-only show source maintained by the companion bot.
- `seat_tracker_shows.json` — seat tracker’s own active show list; new source shows are copied here automatically.
- `state.json` — saved seat snapshots and outage history.

## Run

Install `requirements.txt`, set `TG_BOT_TOKEN` and `TG_GROUP_CHAT_ID`, then run:

Edit the provided `.env` file and fill in the Telegram values. The ntfy settings are optional. Checkout also needs `BMS_EMAIL` and `BMS_MOBILE`.

```sh
python -m seat_tracker
```

To fetch raw seat-layout data for the theatre layout builder, run `python -m seat_tracker.layout_probe` and paste the BookMyShow seat-layout URL. It saves a text file and tries to copy the raw value to the clipboard.

`NTFY_SEAT_TOPIC` enables seat-change phone alerts. `NTFY_AUTOLOCK_TOPIC` receives the seat-watch JSON once, the first time a matching seat block is found; the sent marker is saved in `state.json`. `NTFY_URL` can point to a self-hosted ntfy server. The legacy `python seat_scraper.py` command remains available.

The GitHub Actions workflow runs one polling cycle when manually dispatched or triggered with the `trigger-scraper` repository event. Its scheduled trigger is currently disabled in the workflow file.

## Optional checkout

Checkout is off by default for every show. Set `"autobook": true` on a show in the source `shows.json` to opt it in. `payment_mode` defaults to `"upi"`; that path may reserve seats and sends a UPI link, but does not submit payment. `"wallet"` currently stops safely because it requires a logged-in BMS account session. GitHub Actions skips checkout because BookMyShow blocks the hosted runner network. The active UPI path uses Python HTTP requests; Puppeteer is retained as a legacy token helper. To re-arm a show after an attempt, set `autobook` to `false`, run once, then set it back to `true`.

The tracker copies source shows into `seat_tracker_shows.json` and never writes to `shows.json`. It checks each show’s date and time before importing it. At the listed showtime, the next run sends the ended alert and removes the show from the active tracker list. Expired source entries are skipped on later runs, so no separate removed-show list is needed.

Seat-change Telegram alerts are collected during a polling cycle and grouped by forum thread. Each thread receives one emoji-rich digest per cycle; alerts for different threads remain separate so they reach the right show topic. Tracking ends at the listed showtime: the first run at or after that time sends the ended alert and retires the show.
