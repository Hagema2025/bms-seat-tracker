const SHOW_DRAFTS_KEY = "gotham.show-config-drafts.v1";
const THEATRE_LAYOUTS_KEY = "gotham.theatre-layouts.v1";
const $ = id => document.getElementById(id);
let configs = readStoredConfigs();
let editingId = null;
let layoutChoices = new Map();
let layoutLoadSequence = 0;

function readStoredConfigs() {
  try {
    const value = JSON.parse(localStorage.getItem(SHOW_DRAFTS_KEY) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

function saveDrafts() {
  try {
    localStorage.setItem(SHOW_DRAFTS_KEY, JSON.stringify(configs));
    return true;
  } catch { setStatus("data-status", "Browser storage is full. Download your JSON as a backup.", true); return false; }
}

function setStatus(id, message, error = false) {
  const element = $(id);
  element.textContent = message;
  element.classList.toggle("error", error);
}

function parseBmsLink(value) {
  if (!value.trim()) return null;
  const url = new URL(value.trim());
  const parts = url.pathname.split("/").filter(Boolean);
  const index = parts.indexOf("seat-layout");
  if (index < 0 || parts.length < index + 5) throw new Error("That link does not look like a BookMyShow seat-layout link.");
  return { event_code: parts[index + 1], venue_code: parts[index + 2], session_id: parts[index + 3], date: parts[index + 4] };
}

function syncLinkFields() {
  try {
    const parts = parseBmsLink($("bms-url").value);
    if (!parts) return;
    $("event-code").value = parts.event_code;
    $("venue-code").value = parts.venue_code.toUpperCase();
    $("session-id").value = parts.session_id;
    const date = parts.date.match(/^\d{8}$/) ? `${parts.date.slice(0, 4)}-${parts.date.slice(4, 6)}-${parts.date.slice(6, 8)}` : "";
    if (date) $("show-date").value = date;
    refreshLayouts();
    setStatus("form-status", "Codes and date filled from the link.");
  } catch (error) { setStatus("form-status", error.message, true); }
}

function timeLabel(value) {
  const match = String(value || "").match(/^(\d{2}):(\d{2})$/);
  if (!match) throw new Error("Choose a start time.");
  let hour = Number(match[1]);
  const suffix = hour >= 12 ? "PM" : "AM";
  hour = hour % 12 || 12;
  return `${hour}:${match[2]} ${suffix}`;
}

function readRowPreferences(value) {
  const result = {};
  for (const line of value.split(/\r?\n/).map(item => item.trim()).filter(Boolean)) {
    const match = line.match(/^([A-Za-z0-9]{1,3})\s*:\s*(.*)$/);
    if (!match) throw new Error(`Check this row preference: “${line}”. Use a format like J: 4, 5, 6.`);
    const row = match[1].toUpperCase();
    const seats = match[2].split(/[\s,;]+/).filter(Boolean);
    if (seats.some(seat => !/^[A-Za-z0-9]{1,4}$/.test(seat))) throw new Error(`Seat numbers for row ${row} must be letters or numbers.`);
    result[row] = [...new Set(seats.map(seat => seat.toUpperCase()))];
  }
  return result;
}

function nextId() {
  const now = new Date();
  const id = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
  if (!configs[id]) return id;
  return `${id}${String(Date.now()).slice(-3)}`;
}

function readForm() {
  const url = $("bms-url").value.trim();
  const parsed = parseBmsLink(url);
  const eventCode = $("event-code").value.trim() || parsed?.event_code || "";
  const venueCode = $("venue-code").value.trim().toUpperCase() || parsed?.venue_code?.toUpperCase() || "";
  const sessionId = $("session-id").value.trim() || parsed?.session_id || "";
  const dateValue = $("show-date").value;
  const date = dateValue ? dateValue.replaceAll("-", "") : parsed?.date || "";
  const theatre = $("theatre-name").value.trim();
  const name = $("show-name").value.trim();
  if (!name || !theatre) throw new Error("Enter the show name and theatre name.");
  if (!/^[A-Za-z0-9]{2,8}$/.test(venueCode)) throw new Error("Enter a valid venue code, such as INTO.");
  if (!/^[A-Za-z0-9]{4,16}$/.test(eventCode)) throw new Error("Enter a valid event code.");
  if (!/^\d{4,16}$/.test(sessionId)) throw new Error("Enter a valid show/session ID.");
  if (!/^\d{8}$/.test(date)) throw new Error("Choose the show date.");
  const seatCount = Number($("seat-count").value);
  if (!Number.isInteger(seatCount) || seatCount < 1 || seatCount > 10) throw new Error("Seat count must be between 1 and 10.");
  const showTime = timeLabel($("show-time").value);
  const bmsUrl = url || `https://in.bookmyshow.com/movies/chen/seat-layout/${eventCode}/${venueCode}/${sessionId}/${date}`;
  return {
    event_code: eventCode,
    venue_code: venueCode,
    theatre,
    session_id: sessionId,
    date,
    url: bmsUrl,
    name,
    show_time: showTime,
    seat_count: seatCount,
    require_adjacent: $("require-adjacent").checked,
    pending_rows: [],
    row_preferences: readRowPreferences($("row-preferences").value)
  };
}

function clearForm() {
  editingId = null;
  ["bms-url", "show-name", "theatre-name", "venue-code", "event-code", "session-id", "show-date", "show-time", "row-preferences"].forEach(id => $(id).value = "");
  $("seat-count").value = "2";
  $("require-adjacent").checked = true;
  $("add-show").textContent = "＋ Add show";
  setStatus("form-status", "");
  refreshLayouts();
}

function editShow(id) {
  const show = configs[id];
  if (!show) return;
  editingId = id;
  $("bms-url").value = show.url || "";
  $("show-name").value = show.name || "";
  $("theatre-name").value = show.theatre || "";
  $("venue-code").value = show.venue_code || "";
  $("event-code").value = show.event_code || "";
  $("session-id").value = show.session_id || "";
  $("show-date").value = String(show.date || "").replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  const time = String(show.show_time || "").match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (time) {
    let hour = Number(time[1]) % 12;
    if (time[3].toUpperCase() === "PM") hour += 12;
    $("show-time").value = `${String(hour).padStart(2, "0")}:${time[2]}`;
  }
  $("seat-count").value = show.seat_count || 1;
  $("require-adjacent").checked = show.require_adjacent !== false;
  $("row-preferences").value = Object.entries(show.row_preferences || {}).map(([row, seats]) => `${row}: ${(seats || []).join(", ")}`).join("\n");
  $("add-show").textContent = "Save show changes";
  refreshLayouts();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function showButton(id, action, label, extra = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `setup-button ${extra || "secondary"}`;
  button.textContent = label;
  button.addEventListener("click", action);
  return button;
}

function renderShows() {
  const list = $("saved-shows");
  list.replaceChildren();
  const entries = Object.entries(configs);
  $("show-total").textContent = String(entries.length);
  if (!entries.length) {
    const empty = document.createElement("div");
    empty.className = "empty-note";
    empty.textContent = "Add a show above or import your current shows.json.";
    list.append(empty);
    return;
  }
  entries.forEach(([id, show]) => {
    const item = document.createElement("article");
    item.className = "saved-item";
    const title = document.createElement("strong");
    title.textContent = show.name || "Untitled show";
    const detail = document.createElement("small");
    detail.textContent = `${show.theatre || show.venue_code || ""} · ${show.date || "Date not set"} · ${show.show_time || "Time not set"} · ${show.seat_count || 1} seat(s)`;
    const actions = document.createElement("div");
    actions.className = "setup-actions";
    actions.style.marginTop = "9px";
    actions.append(showButton(id, () => editShow(id), "Edit"), showButton(id, () => removeShow(id), "Remove", "danger"));
    item.append(title, detail, actions);
    list.append(item);
  });
}

function removeShow(id) {
  if (!confirm(`Remove “${configs[id]?.name || "this show"}” from the local draft?`)) return;
  delete configs[id];
  saveDrafts();
  renderShows();
  setStatus("data-status", "Show removed from this browser’s draft.");
}

function readLayouts() {
  try { return JSON.parse(localStorage.getItem(THEATRE_LAYOUTS_KEY) || "{}"); }
  catch { return {}; }
}

async function refreshLayouts() {
  const venue = $("venue-code").value.trim().toUpperCase();
  const select = $("layout-choice");
  select.replaceChildren(new Option("No saved layout — enter preferred rows below", ""));
  layoutChoices = new Map();
  if (!venue) return;
  const sequence = ++layoutLoadSequence;
  const addChoice = (screen, value) => {
    const key = `${venue}|${screen}`;
    if (layoutChoices.has(key)) return;
    layoutChoices.set(key, value);
    select.add(new Option(`${venue} · ${screen}`, key));
  };
  const collection = readLayouts()[venue]?.screens || {};
  Object.entries(collection).sort(([a], [b]) => a.localeCompare(b)).forEach(([screen, layout]) => addChoice(screen, { venue, screen, layout }));
  try {
    const indexUrl = new URL(`layouts/${encodeURIComponent(venue)}/index.json`, window.location.href);
    const response = await fetch(`${indexUrl}?v=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) return;
    const index = await response.json();
    if (sequence !== layoutLoadSequence || venue !== $("venue-code").value.trim().toUpperCase()) return;
    (index.screens || []).forEach(entry => {
      if (entry?.name && entry?.file) addChoice(entry.name, { venue, screen: entry.name, file: entry.file });
    });
  } catch { /* A missing venue index is normal until a layout is added. */ }
}

async function insertLayoutRows() {
  const choice = layoutChoices.get($("layout-choice").value);
  if (!choice) return setStatus("form-status", "Choose a saved layout first.", true);
  let layout = choice.layout;
  if (!layout && choice.file) {
    try {
      const screenUrl = new URL(`layouts/${encodeURIComponent(choice.venue)}/${encodeURIComponent(choice.file)}`, window.location.href);
      const response = await fetch(`${screenUrl}?v=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`Could not load ${choice.file}.`);
      layout = await response.json();
    } catch (error) { return setStatus("form-status", error.message, true); }
  }
  const rows = (layout?.rows || []).map(row => row.label || row.row).filter(Boolean);
  if (!rows.length) return setStatus("form-status", "That layout has no rows yet.", true);
  const current = new Map();
  $("row-preferences").value.split(/\r?\n/).map(line => line.trim()).filter(Boolean).forEach(line => {
    const row = line.split(":")[0].trim().toUpperCase();
    if (row) current.set(row, line);
  });
  rows.forEach(row => { if (!current.has(row.toUpperCase())) current.set(row.toUpperCase(), `${row}:`); });
  $("row-preferences").value = [...current.values()].join("\n");
  setStatus("form-status", `Added ${rows.length} layout rows. Leave a row blank after its colon to include all its seats.`);
}

function downloadJson(name, value) {
  const file = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

$("bms-url").addEventListener("change", syncLinkFields);
$("bms-url").addEventListener("paste", () => setTimeout(syncLinkFields, 0));
$("venue-code").addEventListener("change", refreshLayouts);
$("layout-choice").addEventListener("change", () => {
  const [venue, screen] = $("layout-choice").value.split("|");
  if (venue && screen) $("venue-code").value = venue;
});
$("insert-layout-rows").addEventListener("click", insertLayoutRows);
$("add-show").addEventListener("click", () => {
  try {
    const show = readForm();
    const id = editingId || nextId();
    const duplicate = Object.entries(configs).find(([otherId, old]) => otherId !== id && old.session_id === show.session_id && old.venue_code === show.venue_code && old.date === show.date);
    if (duplicate) throw new Error(`This show already exists in the draft as “${duplicate[1].name}”.`);
    configs[id] = show;
    saveDrafts();
    renderShows();
    clearForm();
    setStatus("form-status", "Saved to this browser’s draft. Download shows.json when ready.");
  } catch (error) { setStatus("form-status", error.message, true); }
});
$("clear-form").addEventListener("click", clearForm);
$("import-button").addEventListener("click", () => $("import-file").click());
$("import-file").addEventListener("change", async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const imported = data.shows && typeof data.shows === "object" ? data.shows : data;
    if (!imported || typeof imported !== "object" || Array.isArray(imported)) throw new Error("The JSON must be a show object keyed by ID.");
    let count = 0;
    for (const [id, show] of Object.entries(imported)) {
      if (show && typeof show === "object" && show.session_id && show.venue_code) { configs[id] = show; count++; }
    }
    if (!count) throw new Error("No valid show entries were found.");
    saveDrafts();
    renderShows();
    setStatus("data-status", `Imported ${count} show(s). Export to download the merged configuration.`);
  } catch (error) { setStatus("data-status", error.message, true); }
});
$("export-button").addEventListener("click", () => {
  if (!Object.keys(configs).length) return setStatus("data-status", "There are no prepared shows to export.", true);
  downloadJson("shows.json", configs);
  setStatus("data-status", `Downloaded shows.json with ${Object.keys(configs).length} show(s).`);
});
$("clear-drafts").addEventListener("click", () => {
  if (!confirm("Clear every show stored in this browser draft? This does not change the repository file.")) return;
  configs = {};
  saveDrafts();
  renderShows();
  clearForm();
  setStatus("data-status", "Local show drafts cleared.");
});

renderShows();
refreshLayouts();
