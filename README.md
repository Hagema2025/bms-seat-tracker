# BMS Seat Tracker

A small BookMyShow seat monitor. The scraper checks configured shows, matches available seats against each show's preferences, and reports changes through Telegram and optionally ntfy.

## Project layout

- `seat_tracker/config.py` — environment settings, seat status codes, and cinema links.
- `seat_tracker/storage.py` — JSON loading and saving.
- `seat_tracker/seats.py` — BookMyShow polling, layout parsing, category handling, and seat matching.
- `seat_tracker/layout_probe.py` — read-only command-line helper that fetches raw layout data from a pasted BookMyShow link.
- `seat_tracker/notifications.py` — Telegram and ntfy delivery.
- `seat_tracker/reporting.py` — outage history and status message formatting.
- `seat_tracker/checkout.py` — optional checkout pipeline, guarded by a global switch and each show's `autobook` setting.
- `seat_tracker/runner.py` — coordinates one scraper cycle across configured shows.
- `seat_tracker/__main__.py` — validates required settings and starts the tracker.
- `docs/index.html`, `docs/styles.css`, and `docs/app.js` — static Batman-inspired dashboard and 2D/3D seat map (the `ui` branch).
- `docs/shows.html` and `docs/shows.js` — browser-only show configuration builder that imports/exports `shows.json` without writing to it.
- `docs/layouts.html` and `docs/layouts.js` — reusable theatre/screen layout builder with manual rows and raw BookMyShow layout parsing.
- `docs/layouts/` — static layout library convention, with one venue-code folder, `index.json`, and one JSON file per screen.
- `shows.json` — read-only show source maintained by the companion bot.
- `seat_tracker_shows.json` — seat tracker’s own active show list; new source shows are copied here automatically.
- `state.json` — saved seat snapshots and outage history.

## Run

Install `requirements.txt`, set `TG_BOT_TOKEN` and `TG_GROUP_CHAT_ID`, then run:

Edit the provided `.env` file and fill in the Telegram values. The ntfy settings are optional. Checkout also needs `BMS_EMAIL` and `BMS_MOBILE`.

```sh
python -m seat_tracker
```

`NTFY_SEAT_TOPIC` enables phone push alerts. `NTFY_URL` can point to a self-hosted ntfy server. The legacy `python seat_scraper.py` command remains available.

The GitHub Actions workflow runs one polling cycle when manually dispatched or triggered with the `trigger-scraper` repository event. Its scheduled trigger is currently disabled in the workflow file.

## Optional checkout

Checkout is off by default for every show. Set `"autobook": true` on a show in the source `shows.json` to opt it in. `payment_mode` defaults to `"upi"`; that path may reserve seats and sends a UPI link, but does not submit payment. `"wallet"` currently stops safely because it requires a logged-in BMS account session. GitHub Actions skips checkout because BookMyShow blocks the hosted runner network. The active UPI path uses Python HTTP requests; Puppeteer is retained as a legacy token helper. To re-arm a show after an attempt, set `autobook` to `false`, run once, then set it back to `true`.

The tracker copies source shows into `seat_tracker_shows.json` and never writes to `shows.json`. It checks each show’s date and time before importing it. Shows are removed from the active tracker list 30 minutes after their scheduled start, and their matching entry is removed from `state.json`. Expired source entries are skipped on every run, so no separate removed-show list is needed.

## Website

The static dashboard in `docs/` reads `seat_tracker_shows.json` and `state.json` from the repository's `main` branch. The Python scraper writes a per-seat snapshot into `state.json`; the page refreshes the JSON every minute and presents the same snapshot in 2D and perspective 3D views. The show builder at `docs/shows.html` and theatre layout builder at `docs/layouts.html` keep drafts in browser storage and offer JSON downloads. They do not write to repository files; a backend can be added later. No npm install or build step is needed. To publish it with GitHub Pages, select the `ui` branch and `/docs` as the Pages source. The repository's main-branch JSON files must be accessible to the browser for the dashboard data to load.

To fetch raw seat structure from a show link, run `python -m seat_tracker.layout_probe` from the project folder and paste the BookMyShow seat-layout URL. The helper saves a `.txt` copy and tries to copy the value to the clipboard for pasting into the layout builder.

The layout convention is `docs/layouts/<VENUE_CODE>/index.json` plus one `<screen-slug>.json` file per screen. The show setup page can read these published indexes and use a selected layout's row names when building preferred-seat settings.
