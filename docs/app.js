/* Read-only dashboard. JSON stays on the repository's main branch. */
const REPOSITORY = "Hagema2025/bms-seat-tracker";
const DATA_BRANCH = "main";
const DATA_ROOT = `https://raw.githubusercontent.com/${REPOSITORY}/${DATA_BRANCH}`;
const FILES = ["seat_tracker_shows.json", "shows.json", "state.json"];

const els = Object.fromEntries([
  "connection", "refresh", "sync-time", "show-count", "show-list", "empty-state", "detail-content",
  "show-status-dot", "show-status", "show-code", "show-title", "show-venue", "show-date", "show-time",
  "seat-request", "book-link", "metric-free", "metric-booked", "metric-matches", "metric-polled",
  "map-row-count", "map-stage", "seat-map", "viewpoint", "perspective-map", "view-seat", "map-empty",
  "match-list", "data-warning", "selected-seat-bar", "selected-seat-label", "clear-seat", "footer-year"
].map(id => [id.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), document.getElementById(id)]));

let shows = [];
let snapshots = {};
let selectedIndex = 0;
let viewMode = "2d";
let selectedSeat = null;
let selectedMatch = null;

function setConnection(ok, text) {
  els.connection.classList.toggle("offline", !ok);
  els.connection.innerHTML = `<i></i> ${text}`;
}

async function fetchJson(file) {
  const url = `${DATA_ROOT}/${file}?v=${Date.now()}`;
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`${file} returned ${response.status}`);
  return response.json();
}

function normalizedShowData(tracker, source) {
  const active = tracker?.shows && typeof tracker.shows === "object" ? tracker.shows : tracker;
  if (active && Object.keys(active).some(key => active[key] && typeof active[key] === "object" && active[key].session_id)) {
    return active;
  }
  return source?.shows && typeof source.shows === "object" ? source.shows : (source || {});
}

async function loadData() {
  setConnection(false, "SYNCING");
  els.refresh.classList.add("spinning");
  const results = await Promise.allSettled(FILES.map(fetchJson));
  els.refresh.classList.remove("spinning");
  const good = results.map((result, i) => result.status === "fulfilled" ? [FILES[i], result.value] : null).filter(Boolean);
  const data = Object.fromEntries(good);
  const source = data["shows.json"];
  const tracker = data["seat_tracker_shows.json"];
  const state = data["state.json"] || {};
  const showObject = normalizedShowData(tracker, source);

  if (!Object.keys(showObject).length) {
    setConnection(false, "NO SHOW DATA");
    els.showList.innerHTML = `<div class="loading-card">No show configuration found in the main branch JSON files.</div>`;
    els.showCount.textContent = "0";
    els.emptyState.hidden = false;
    els.detailContent.hidden = true;
    return;
  }

  shows = Object.entries(showObject).map(([uid, show]) => ({ uid, ...show }))
    .filter(show => show.session_id)
    .sort((a, b) => showTimestamp(a) - showTimestamp(b));
  snapshots = state;
  selectedIndex = Math.min(selectedIndex, Math.max(shows.length - 1, 0));
  setConnection(good.length === FILES.length, good.length === FILES.length ? "LIVE DATA" : "PARTIAL DATA");
  els.syncTime.textContent = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST";
  els.footerYear.textContent = new Date().getFullYear();
  renderShowList();
  renderSelectedShow();
}

function showTimestamp(show) {
  const match = String(show.date || "").match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const time = String(show.show_time || "12:00 AM").match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  let hour = time ? Number(time[1]) % 12 : 0;
  if (time?.[3].toUpperCase() === "PM") hour += 12;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), hour, Number(time?.[2] || 0)).getTime();
}

function showStatus(show) {
  const starts = showTimestamp(show);
  if (!Number.isFinite(starts) || starts === Number.MAX_SAFE_INTEGER) return { label: "MONITORING", cls: "" };
  const now = Date.now();
  if (now > starts + 30 * 60 * 1000) return { label: "TRACKING ENDED", cls: "expired" };
  if (now >= starts) return { label: "SHOW STARTED", cls: "" };
  return { label: "MONITORING", cls: "" };
}

function stateFor(show) {
  const key = `${show.venue_code}_${show.session_id}_${show.message_thread_id || ""}`;
  return snapshots[key] || {};
}

function safeText(value, fallback = "—") {
  return value === undefined || value === null || value === "" ? fallback : String(value);
}

function dateLabel(date) {
  const match = String(date || "").match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) return safeText(date);
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function renderShowList() {
  els.showCount.textContent = String(shows.length);
  els.showList.replaceChildren();
  shows.forEach((show, index) => {
    const state = stateFor(show);
    const status = showStatus(show);
    const button = document.createElement("button");
    button.type = "button";
    button.className = `show-item${index === selectedIndex ? " active" : ""}`;
    const top = document.createElement("span");
    top.className = "item-top";
    const title = document.createElement("span");
    title.className = "item-title";
    title.textContent = safeText(show.name, "Untitled show");
    const time = document.createElement("span");
    time.className = "item-time";
    time.textContent = safeText(show.show_time);
    top.append(title, time);
    const venue = document.createElement("span");
    venue.className = "item-sub";
    venue.textContent = safeText(show.theatre);
    const stateLine = document.createElement("span");
    stateLine.className = `item-state ${status.cls}`;
    stateLine.textContent = status.label;
    button.append(top, venue, stateLine);
    button.addEventListener("click", () => {
      selectedIndex = index;
      selectedSeat = null;
      selectedMatch = null;
      renderShowList();
      renderSelectedShow();
    });
    els.showList.append(button);
  });
}

function parseMatches(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(text => {
    const match = String(text).match(/^Row\s+([A-Z]+):\s*(.+)$/i);
    if (match) return { text: String(text), seats: match[2].split(/[,\s]+/).filter(Boolean).map(num => ({ row: match[1].toUpperCase(), num })) };
    const scattered = String(text).match(/([A-Z]+)-(\d+)/g) || [];
    return { text: String(text), seats: scattered.map(pair => { const [row, num] = pair.split("-"); return { row, num }; }) };
  });
}

function knownSeatSet(state) {
  return new Set((state.known_seats || []).map(value => {
    const match = String(value).match(/^([A-Z]+)[-:]([\d]+)$/i);
    return match ? `${match[1].toUpperCase()}-${match[2]}` : "";
  }).filter(Boolean));
}

function prepareRows(show, state, matches) {
  if (Array.isArray(state.seat_map) && state.seat_map.length) {
    return state.seat_map.map(row => ({
      row: String(row.row), width: Number(row.width) || 0,
      seats: Array.isArray(row.seats) ? row.seats : []
    }));
  }

  // Older state files have only seat identifiers and match strings. Render
  // those observed coordinates while showing unknown preferred positions dimly.
  const seatsByRow = new Map();
  const ensure = (row, num) => {
    if (!seatsByRow.has(row)) seatsByRow.set(row, new Map());
    const map = seatsByRow.get(row);
    if (!map.has(String(num))) map.set(String(num), { num: String(num), idx: Math.max(Number(num) - 1, 0), category: "", status: "unknown" });
    return map.get(String(num));
  };
  const known = knownSeatSet(state);
  known.forEach(key => {
    const [row, num] = key.split("-");
    ensure(row, num).status = "available";
  });
  matches.forEach(match => match.seats.forEach(({ row, num }) => { ensure(row, num).status = "match"; }));
  Object.entries(show.row_preferences || {}).forEach(([row, nums]) => (nums || []).forEach(num => ensure(row, num)));
  return Array.from(seatsByRow.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([row, entries]) => {
    const seats = Array.from(entries.values()).sort((a, b) => Number(a.num) - Number(b.num));
    return { row, width: Math.max(...seats.map(seat => Number(seat.num) || 1)), seats };
  });
}

function matchKeys(matches) {
  return new Set(matches.flatMap(match => match.seats.map(seat => `${seat.row}-${seat.num}`)));
}

function preferredSeatKeys(show, rows) {
  const preferences = show.row_preferences || {};
  if (!Object.keys(preferences).length) return new Set();
  const count = Math.max(1, Number(show.seat_count) || 1);
  const preferred = new Set();

  rows.forEach(row => {
    if (!Object.hasOwn(preferences, row.row)) return;
    const allowed = new Set((preferences[row.row] || []).map(String));
    const candidates = (row.seats || [])
      .filter(seat => seat.num !== undefined && (allowed.size === 0 || allowed.has(String(seat.num))))
      .sort((a, b) => Number(a.idx) - Number(b.idx));
    for (let start = 0; start <= candidates.length - count; start++) {
      const block = candidates.slice(start, start + count);
      const adjacent = block.every((seat, index) => index === 0 ||
        Number(seat.idx) === Number(block[index - 1].idx) + (block[index - 1].idxs || [block[index - 1].idx]).length);
      if (adjacent) block.forEach(seat => preferred.add(`${row.row}-${seat.num}`));
    }
  });
  return preferred;
}

function getStats(state, rows) {
  const seats = rows.flatMap(row => row.seats).filter(seat => seat.status !== "space");
  let available = seats.filter(seat => seat.status === "available" || seat.status === "match").length;
  let booked = seats.filter(seat => seat.status === "booked").length;
  if (!seats.some(seat => seat.status === "booked" || seat.status === "available" || seat.status === "match")) {
    const entries = String(state.cat_text || "").matchAll(/(\d+) free\s*[·|]\s*(\d+) booked/gi);
    const totals = Array.from(entries).reduce((acc, entry) => ({ free: acc.free + Number(entry[1]), booked: acc.booked + Number(entry[2]) }), { free: 0, booked: 0 });
    if (totals.free || totals.booked) return totals;
  }
  return { free: available, booked };
}

function renderSelectedShow() {
  if (!shows.length) {
    els.emptyState.hidden = false;
    els.detailContent.hidden = true;
    return;
  }
  const show = shows[selectedIndex];
  const state = stateFor(show);
  const status = showStatus(show);
  const matches = parseMatches(state.all_matches);
  const rows = prepareRows(show, state, matches);
  const stats = getStats(state, rows);

  els.emptyState.hidden = true;
  els.detailContent.hidden = false;
  els.showStatus.textContent = status.label;
  els.showStatusDot.className = `status-dot ${status.cls}`;
  els.showCode.textContent = `SESSION ${safeText(show.session_id)}`;
  els.showTitle.textContent = safeText(show.name, "Untitled show");
  els.showVenue.textContent = safeText(show.theatre);
  els.showDate.textContent = dateLabel(show.date);
  els.showTime.textContent = safeText(show.show_time);
  els.seatRequest.textContent = `${safeText(show.seat_count, "?")} SEAT${Number(show.seat_count) === 1 ? "" : "S"}`;
  els.bookLink.href = show.url || `https://in.bookmyshow.com/booktickets/${encodeURIComponent(show.venue_code || "")}/${encodeURIComponent(show.session_id || "")}`;
  els.metricFree.textContent = String(stats.free);
  els.metricBooked.textContent = String(stats.booked);
  els.metricMatches.textContent = String(matches.length);
  els.metricPolled.textContent = state.last_checked_ist ? formatPolled(state.last_checked_ist) : "—";
  els.mapRowCount.textContent = `· ${rows.length} rows`;
  els.dataWarning.hidden = !state.seat_map_checked_ist;
  els.syncTime.textContent = state.last_checked_ist ? formatPolled(state.last_checked_ist) : "Waiting for first poll";
  renderMatches(matches);
  renderMap(rows, matches, preferredSeatKeys(show, rows));
}

function formatPolled(value) {
  const match = String(value).match(/^(\d{4}-\d\d-\d\d)\s+(\d\d:\d\d:\d\d)\s+(AM|PM)$/i);
  if (!match) return safeText(value);
  return `${match[2].slice(0, 5)} ${match[3].toUpperCase()}`;
}

function renderMatches(matches) {
  els.matchList.replaceChildren();
  if (!matches.length) {
    const empty = document.createElement("span");
    empty.className = "no-matches";
    empty.textContent = "No matching blocks in the latest snapshot.";
    els.matchList.append(empty);
    return;
  }
  matches.slice(0, 12).forEach((match, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `match-chip${selectedMatch === index ? " active" : ""}`;
    button.textContent = match.text;
    button.addEventListener("click", () => {
      selectedMatch = index;
      selectedSeat = match.seats[0] || null;
      renderSelectedShow();
      if (selectedSeat) els.mapStage.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    els.matchList.append(button);
  });
}

function createSeatButton(seat, row, matchSet, preferredSet) {
  const index = Number(seat.idx);
  const num = seat.num === undefined ? "" : String(seat.num);
  const key = num ? `${row}-${num}` : "";
  const isMatch = key && matchSet.has(key);
  const isPreferred = key && preferredSet.has(key);
  const status = isMatch ? "match" : (seat.status || "unknown");
  const button = document.createElement("button");
  button.type = "button";
  button.className = `seat status-${status}${isPreferred ? " preferred" : ""}${selectedSeat?.row === row && String(selectedSeat?.num) === num ? " selected" : ""}`;
  button.textContent = num;
  button.title = num ? `Row ${row}, seat ${num} · ${status}${isPreferred ? " · preferred pair" : ""}` : status;
  button.setAttribute("aria-label", button.title);
  if (["space", "booked", "hidden"].includes(status) || !num) button.disabled = true;
  else button.addEventListener("click", () => {
    selectedSeat = selectedSeat?.row === row && String(selectedSeat?.num) === num ? null : { row, num };
    renderSelectedShow();
  });
  return button;
}

function renderMap(rows, matches, preferredSet = new Set()) {
  const matchSet = matchKeys(matches);
  const hasPositions = rows.length > 0 && rows.some(row => row.seats?.length);
  els.mapEmpty.hidden = hasPositions;
  els.seatMap.replaceChildren();
  els.perspectiveMap.replaceChildren();
  if (!hasPositions) {
    els.seatMap.hidden = true;
    els.viewpoint.hidden = true;
    return;
  }
  els.seatMap.hidden = viewMode !== "2d";
  els.viewpoint.hidden = viewMode !== "3d";
  els.mapStage.classList.toggle("mode-3d", viewMode === "3d");
  els.mapStage.classList.toggle("mode-2d", viewMode === "2d");
  els.viewSeat.textContent = selectedSeat ? `ROW ${selectedSeat.row} · ${selectedSeat.num}` : "SELECT A SEAT";

  rows.forEach((row, rowIndex) => {
    const width = Math.max(1, Number(row.width) || 1);
    [els.seatMap, els.perspectiveMap].forEach((container, containerIndex) => {
      const line = document.createElement("div");
      line.className = "seat-row";
      line.style.gridTemplateColumns = `${containerIndex === 0 ? "18px " : ""}repeat(${width}, 18px)`;
      if (containerIndex === 1) line.style.setProperty("--row-scale", String(0.64 + rowIndex * 0.035));
      if (containerIndex === 0) {
        const label = document.createElement("span");
        label.className = "row-label";
        label.textContent = row.row;
        line.append(label);
      }
      const slots = new Map();
      (row.seats || []).forEach(seat => {
        if (Number.isFinite(Number(seat.idx))) slots.set(Number(seat.idx), seat);
        (seat.idxs || []).slice(1).forEach(index => slots.set(Number(index), { idx: Number(index), status: "space" }));
      });
      for (let slotIndex = 0; slotIndex < width; slotIndex++) {
        const seat = slots.get(slotIndex);
        if (seat) line.append(createSeatButton(seat, row.row, matchSet, preferredSet));
        else {
          const unknown = { idx: slotIndex, num: "", status: "space" };
          line.append(createSeatButton(unknown, row.row, matchSet, preferredSet));
        }
      }
      container.append(line);
    });
  });
  updateSelectedBar();
}

function updateSelectedBar() {
  const has = Boolean(selectedSeat);
  els.selectedSeatBar.hidden = !has;
  if (has) els.selectedSeatLabel.textContent = `ROW ${selectedSeat.row} · SEAT ${selectedSeat.num}`;
}

document.querySelectorAll(".view-button").forEach(button => button.addEventListener("click", () => {
  viewMode = button.dataset.view;
  document.querySelectorAll(".view-button").forEach(item => item.classList.toggle("active", item === button));
  renderSelectedShow();
}));
els.refresh.addEventListener("click", loadData);
els.clearSeat.addEventListener("click", () => { selectedSeat = null; renderSelectedShow(); });
loadData();
window.setInterval(loadData, 60_000);
