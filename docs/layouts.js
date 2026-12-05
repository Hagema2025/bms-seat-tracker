const LAYOUTS_KEY = "gotham.theatre-layouts.v1";
const $ = id => document.getElementById(id);
const PALETTE = ["#47d7a0", "#f5c84b", "#82a7ef", "#e97078", "#b59be8", "#50c5cf", "#eb93b6", "#9fcb73"];
let theatres = readTheatres();
let categories = [{ code: "A", name: "Standard", color: PALETTE[0] }];
let rows = [];
const DEFAULT_SCREEN_CONFIG = { label: "SCREEN", width: 70, height: 34, x: 50, y: 8, position: "bottom", style: "curved", message: "All eyes this way please" };
let screenConfig = { ...DEFAULT_SCREEN_CONFIG };

function readTheatres() {
  try {
    const value = JSON.parse(localStorage.getItem(LAYOUTS_KEY) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
function setStatus(id, message, error = false) {
  $(id).textContent = message;
  $(id).classList.toggle("error", error);
}
function codeAt(index) {
  let code = "";
  for (let value = index; value >= 0; value = Math.floor(value / 26) - 1) code = String.fromCharCode(value % 26 + 65) + code;
  return code;
}
function categoryMap() { return Object.fromEntries(categories.map(category => [category.code, category])); }
function nextCategoryCode() {
  let code;
  for (let i = 0; i < 26; i++) { code = codeAt(i); if (!categories.some(category => category.code === code)) return code; }
  return `C${categories.length + 1}`;
}
function syncCategoryOptions() {
  $("row-category").replaceChildren(...categories.map(category => new Option(`${category.code} · ${category.name}`, category.code)));
  document.querySelectorAll("[data-row-category]").forEach(select => {
    const current = select.value;
    select.replaceChildren(...categories.map(category => new Option(`${category.code} · ${category.name}`, category.code)));
    select.value = categories.some(category => category.code === current) ? current : categories[0]?.code;
  });
}
function renderCategories() {
  const host = $("categories");
  host.replaceChildren();
  categories.forEach((category, index) => {
    const line = document.createElement("div");
    line.className = "category-line";
    const color = document.createElement("input");
    color.type = "color"; color.value = category.color; color.setAttribute("aria-label", "Category color");
    color.addEventListener("input", () => { category.color = color.value; renderPreview(); });
    const name = document.createElement("input");
    name.value = category.name; name.maxLength = 32; name.placeholder = "Category name";
    name.addEventListener("input", () => { category.name = name.value; syncCategoryOptions(); renderPreview(); });
    const remove = document.createElement("button");
    remove.type = "button"; remove.className = "setup-button danger"; remove.textContent = "×"; remove.title = "Remove category";
    remove.disabled = categories.length < 2;
    remove.addEventListener("click", () => {
      const [removed] = categories.splice(index, 1);
      categories.forEach((item, i) => { if (!item.code || item.code === removed.code) item.code = codeAt(i); });
      rows.forEach(row => { if (row.category === removed.code) row.category = categories[0].code; });
      renderCategories(); renderRows();
    });
    line.append(color, name, remove);
    host.append(line);
  });
  syncCategoryOptions();
}

function expandPattern(spec) {
  const tokens = [];
  for (const token of String(spec).trim().split(/[\s,]+/).filter(Boolean)) {
    let match;
    if ((match = token.match(/^_(\d*)$/))) {
      for (let i = 0; i < (Number(match[1]) || 1); i++) tokens.push(null);
    } else if ((match = token.match(/^(\d+)-(\d+)$/))) {
      const start = Number(match[1]), end = Number(match[2]);
      if (Math.abs(end - start) > 120) throw new Error("A row range cannot exceed 120 seats.");
      const step = start <= end ? 1 : -1;
      for (let number = start; number !== end + step; number += step) tokens.push(String(number));
    } else if (/^[A-Za-z0-9]{1,4}$/.test(token)) tokens.push(token.toUpperCase());
    else throw new Error(`Invalid seat pattern token “${token}”.`);
  }
  if (!tokens.some(Boolean)) throw new Error("A row needs at least one seat.");
  if (tokens.length > 120) throw new Error("A row cannot exceed 120 slots.");
  return tokens;
}
function buildRows() {
  const labels = new Set();
  return rows.map((row, index) => {
    if (row.spacer) return { spacer: true, gap: Math.max(12, Math.min(56, Number(row.gap) || 24)), slots: [] };
    const label = String(row.label || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{1,3}$/.test(label)) throw new Error(`Row ${index + 1} needs a 1–3 character label.`);
    if (labels.has(label)) throw new Error(`Row ${label} appears more than once.`);
    labels.add(label);
    if (!categories.some(category => category.code === row.category)) throw new Error(`Row ${label} has no valid category.`);
    const slots = expandPattern(row.spec);
    const seatCategories = Array.isArray(row.seatCategories) && row.seatCategories.length === slots.length ? row.seatCategories : null;
    return { label, category: row.category, spec: String(row.spec || "").trim(), slots, seatCategories };
  });
}
function renderRows() {
  const host = $("rows");
  host.replaceChildren();
  const makeMoves = index => {
    const moves = document.createElement("div");
    moves.className = "move-buttons";
    [["↑", -1], ["↓", 1]].forEach(([labelText, delta]) => {
      const button = document.createElement("button");
      button.type = "button"; button.textContent = labelText; button.title = delta < 0 ? "Move up" : "Move down";
      button.disabled = index + delta < 0 || index + delta >= rows.length;
      button.addEventListener("click", () => { [rows[index], rows[index + delta]] = [rows[index + delta], rows[index]]; renderRows(); });
      moves.append(button);
    });
    const remove = document.createElement("button");
    remove.type = "button"; remove.textContent = "×"; remove.title = "Remove row";
    remove.addEventListener("click", () => { rows.splice(index, 1); renderRows(); });
    moves.append(remove);
    return moves;
  };
  rows.forEach((row, index) => {
    const line = document.createElement("div");
    line.className = "layout-row-line";
    if (row.spacer) {
      line.classList.add("spacer");
      const label = document.createElement("strong"); label.textContent = "EMPTY ROW / AISLE";
      const gap = document.createElement("select");
      [[12, "Small gap"], [24, "Medium gap"], [40, "Large gap"], [56, "Extra large"]].forEach(([value, text]) => gap.add(new Option(text, value)));
      gap.value = String(row.gap || 24);
      gap.addEventListener("change", () => { row.gap = Number(gap.value); renderPreview(); });
      line.append(label, gap, makeMoves(index));
      host.append(line);
      return;
    }
    const label = document.createElement("input");
    label.value = row.label; label.maxLength = 3; label.title = "Row label";
    label.addEventListener("input", () => { row.label = label.value; renderPreview(); });
    const pattern = document.createElement("input");
    pattern.value = row.spec; pattern.title = "Seat numbers and aisle gaps";
    pattern.addEventListener("input", () => { row.spec = pattern.value; renderPreview(); });
    const category = document.createElement("select");
    category.dataset.rowCategory = "";
    categories.forEach(item => category.add(new Option(`${item.code} · ${item.name}`, item.code)));
    category.value = row.category;
    category.addEventListener("change", () => { row.category = category.value; row.seatCategories = null; renderPreview(); });
    line.append(label, pattern, category, makeMoves(index));
    host.append(line);
  });
  renderPreview();
}
function renderPreview() {
  try {
    const built = buildRows();
    const categoryByCode = categoryMap();
    let seats = 0;
    const preview = $("seat-preview");
    preview.replaceChildren();
    built.forEach(row => {
      if (row.spacer) {
        const gap = document.createElement("div");
        gap.className = "preview-gap-row";
        gap.style.height = `${row.gap}px`;
        preview.append(gap);
        return;
      }
      const line = document.createElement("div");
      line.className = "preview-row";
      const label = document.createElement("span");
      label.className = "preview-row-label"; label.textContent = row.label;
      const places = document.createElement("span");
      places.className = "preview-seats";
      row.slots.forEach((seat, slotIndex) => {
        const node = document.createElement("span");
        if (seat === null) node.className = "preview-gap";
        else {
          const seatCategory = row.seatCategories?.[slotIndex] || row.category;
          const color = categoryByCode[seatCategory]?.color || categoryByCode[row.category]?.color || PALETTE[0];
          node.className = "preview-seat"; node.textContent = seat; node.style.setProperty("--seat-color", color); seats++;
        }
        places.append(node);
      });
      line.append(label, places);
      preview.append(line);
    });
    $("layout-summary").textContent = `${built.filter(row => !row.spacer).length} rows · ${seats} seats`;
    renderScreenPreview();
    setStatus("layout-status", "");
  } catch (error) {
    $("layout-summary").textContent = error.message;
    setStatus("layout-status", error.message, true);
  }
}

function compressSlots(slots) {
  const tokens = slots.map(value => value == null ? "_" : String(value));
  const result = [];
  for (let index = 0; index < tokens.length;) {
    if (tokens[index] === "_") {
      let end = index + 1;
      while (tokens[end] === "_") end++;
      result.push(end - index === 1 ? "_" : `_${end - index}`);
      index = end;
      continue;
    }
    const startNumber = Number(tokens[index]);
    let end = index + 1;
    while (end < tokens.length && tokens[end] !== "_" && Number(tokens[end]) === Number(tokens[end - 1]) + 1) end++;
    if (end - index >= 3 && Number.isFinite(startNumber)) result.push(`${tokens[index]}-${tokens[end - 1]}`);
    else result.push(...tokens.slice(index, end));
    index = end;
  }
  return result.join(" ");
}
function bmsSlotNumber(slot) {
  if (slot.length < 4) return null;
  const raw = slot.slice(2);
  const display = raw.includes("+") ? raw.split("+")[1] : raw;
  const number = Number.parseInt(display, 10);
  return Number.isNaN(number) ? display.replace(/^0+/, "") || display : String(number);
}
function parseRawLayout(raw) {
  const parts = raw.trim().split("||");
  const rowsData = parts[1] || parts[0];
  const categoryDefs = (parts[0] || "").split("|").filter(Boolean);
  const categoriesByCode = new Map();
  categoryDefs.forEach(definition => {
    const fields = definition.split(":");
    if (fields[1]) categoriesByCode.set(fields[1], fields[0] || fields[1]);
  });
  const foundCodes = new Set();
  const parsedRows = [];
  rowsData.split("|").forEach(rawRow => {
    const fields = rawRow.split(":");
    if (fields.length < 3) return;
    const label = fields[1];
    if (!label && rawRow.startsWith("::")) { parsedRows.push({ spacer: true, gap: 24 }); return; }
    if (!/^[A-Za-z0-9]{1,3}$/.test(label)) return;
    const slots = [];
    const seatCategories = [];
    let previousSeat = null;
    fields.slice(2).forEach(slot => {
      const number = bmsSlotNumber(slot);
      if (number === null || number === "0" || slot[1] === "0") { slots.push(null); seatCategories.push(null); previousSeat = null; return; }
      const categoryCode = slot[0] || "A";
      foundCodes.add(categoryCode);
      if (String(number) === String(previousSeat)) { slots.push(null); seatCategories.push(null); }
      else { slots.push(String(number).toUpperCase()); seatCategories.push(categoryCode); }
      previousSeat = number;
    });
    if (slots.some(Boolean)) {
      const categoryCounts = seatCategories.filter(Boolean).reduce((counts, code) => (counts[code] = (counts[code] || 0) + 1, counts), {});
      const category = Object.keys(categoryCounts).sort((a, b) => categoryCounts[b] - categoryCounts[a])[0] || "A";
      parsedRows.push({ label: label.toUpperCase(), category, seatCategories, spec: compressSlots(slots) });
    }
  });
  if (!parsedRows.length) throw new Error("No seat rows found. Paste the complete structural string, including its row section.");
  categories = [...foundCodes].map((code, index) => ({ code, name: categoriesByCode.get(code) || code, color: PALETTE[index % PALETTE.length] }));
  return parsedRows;
}

function normalizeLayout(layout) {
  let importedCategories;
  if (Array.isArray(layout.categories)) importedCategories = layout.categories.map((item, index) => ({ code: item.code || codeAt(index), name: item.name || item.code || `Category ${index + 1}`, color: item.color || PALETTE[index % PALETTE.length] }));
  else importedCategories = Object.entries(layout.categories || { A: "Standard" }).map(([code, name], index) => ({ code, name: typeof name === "string" ? name : (name.name || code), color: layout.catMeta?.[code]?.color || PALETTE[index % PALETTE.length] }));
  if (!importedCategories.length) importedCategories = [{ code: "A", name: "Standard", color: PALETTE[0] }];
  let importedRows = [];
  if (Array.isArray(layout.src)) importedRows = layout.src.map(row => row.spacer ? ({ spacer: true, gap: Number(row.gap) || 24 }) : ({ label: row.label, spec: row.spec, category: importedCategories[Number(row.cat) || 0]?.code || importedCategories[0].code, ...(Array.isArray(row.seatCategories) ? { seatCategories: row.seatCategories } : {}) }));
  else importedRows = (layout.rows || []).filter(row => row && (row.spacer || row.label || row.row)).map(row => {
    if (row.spacer) return { spacer: true, gap: Number(row.gap) || 24 };
    const category = row.category || row.cat || row.slots?.find(Boolean)?.[0] || importedCategories[0].code;
    const spec = row.spec || compressSlots((row.slots || []).map(slot => Array.isArray(slot) ? slot[2] : slot?.num || null));
    const seatCategories = row.seatCategories || (row.slots || []).map(slot => Array.isArray(slot) ? slot[0] : slot?.category || null);
    return { label: row.label || row.row, spec, category: importedCategories.some(item => item.code === category) ? category : importedCategories[0].code, ...(seatCategories.some(Boolean) ? { seatCategories } : {}) };
  });
  return { categories: importedCategories, rows: importedRows, screenConfig: { ...DEFAULT_SCREEN_CONFIG, ...(layout.screenConfig || {}) } };
}

function setEditor(layout) {
  const normalized = normalizeLayout(layout || {});
  categories = normalized.categories;
  rows = normalized.rows;
  screenConfig = normalized.screenConfig;
  applyScreenControls();
  renderCategories();
  renderRows();
}
function readScreenControls() {
  screenConfig = {
    label: $("screen-label").value.trim() || "SCREEN",
    width: Math.max(20, Math.min(100, Number($("screen-width").value) || 70)),
    height: Math.max(8, Math.min(160, Number($("screen-height").value) || 34)),
    x: Math.max(5, Math.min(95, Number($("screen-x").value) || 50)),
    y: Math.max(0, Math.min(500, Number($("screen-y").value) || 0)),
    position: $("screen-position").value === "top" ? "top" : "bottom",
    style: $("screen-shape").value || "curved",
    message: $("screen-message").value.trim()
  };
  renderScreenPreview();
}
function applyScreenControls() {
  $("screen-label").value = screenConfig.label;
  $("screen-width").value = screenConfig.width;
  $("screen-height").value = screenConfig.height;
  $("screen-x").value = screenConfig.x;
  $("screen-y").value = screenConfig.y;
  $("screen-position").value = screenConfig.position === "top" ? "top" : "bottom";
  $("screen-shape").value = screenConfig.style;
  $("screen-message").value = screenConfig.message || "";
  renderScreenPreview();
}
function renderScreenPreview() {
  const screen = $("screen-preview");
  const area = $("screen-area");
  const stage = area.parentElement;
  if (screenConfig.position === "top") stage.insertBefore(area, $("seat-preview"));
  else stage.append(area);
  const label = screenConfig.label || "SCREEN";
  screen.textContent = label;
  screen.append($("screen-resize-handle"));
  screen.className = `preview-screen ${["flat", "angled"].includes(screenConfig.style) ? screenConfig.style : "curved"}`;
  screen.style.width = `${screenConfig.width}%`;
  screen.style.height = `${screenConfig.height}px`;
  screen.style.left = `${screenConfig.x}%`;
  screen.style.top = `${screenConfig.y}px`;
  area.style.height = `${Math.max(60, screenConfig.y + screenConfig.height + (screenConfig.message ? 26 : 16))}px`;
  area.style.marginBottom = screenConfig.position === "top" ? "8px" : "0";
  area.style.marginTop = screenConfig.position === "bottom" ? "8px" : "0";
  const message = $("screen-preview-message");
  message.textContent = screenConfig.message || "";
  message.style.display = screenConfig.message ? "block" : "none";
  message.style.left = `${screenConfig.x}%`;
  message.style.top = `${screenConfig.y + screenConfig.height + 5}px`;
  document.querySelectorAll("[data-screen-x]").forEach(button => button.classList.toggle("active", Math.abs(Number(button.dataset.screenX) - screenConfig.x) <= 2));
}
$("screen-resize-handle").addEventListener("pointerdown", event => {
  event.preventDefault();
  const handle = event.currentTarget;
  const areaWidth = $("screen-area").getBoundingClientRect().width || 1;
  const startX = event.clientX, startY = event.clientY;
  const startWidth = screenConfig.width, startHeight = screenConfig.height;
  handle.setPointerCapture(event.pointerId);
  const move = pointerEvent => {
    screenConfig.width = Math.max(20, Math.min(100, startWidth + (pointerEvent.clientX - startX) / areaWidth * 100));
    screenConfig.height = Math.max(8, Math.min(160, startHeight + pointerEvent.clientY - startY));
    $("screen-width").value = Math.round(screenConfig.width);
    $("screen-height").value = Math.round(screenConfig.height);
    renderScreenPreview();
  };
  const stop = () => {
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", stop);
    handle.removeEventListener("pointercancel", stop);
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", stop, { once: true });
  handle.addEventListener("pointercancel", stop, { once: true });
});
function selectedVenue() { return $("venue-code").value.trim().toUpperCase(); }
function refreshSavedScreens(selected = "") {
  const venue = selectedVenue();
  const select = $("saved-layout");
  select.replaceChildren(new Option("New screen layout", ""));
  Object.keys(theatres[venue]?.screens || {}).sort().forEach(name => select.add(new Option(name, name)));
  select.value = selected;
}
function renderVenueList() {
  const host = $("venue-list");
  host.replaceChildren();
  const entries = Object.entries(theatres);
  if (!entries.length) {
    const note = document.createElement("div"); note.className = "empty-note"; note.textContent = "Layouts you save on this device will be listed here."; host.append(note); return;
  }
  entries.forEach(([code, venue]) => {
    const item = document.createElement("article"); item.className = "saved-item";
    const title = document.createElement("strong"); title.textContent = `${code} · ${venue.theatre || "Theatre"}`;
    const detail = document.createElement("small"); detail.textContent = `${Object.keys(venue.screens || {}).length} saved screen(s)`;
    item.append(title, detail); host.append(item);
  });
}
function selectScreen(name) {
  const venue = selectedVenue();
  const saved = theatres[venue]?.screens?.[name];
  if (saved) {
    $("screen-name").value = name;
    $("theatre-name").value = theatres[venue].theatre || "";
    setEditor(saved);
  }
  renderPreview();
}
async function loadVenueFiles() {
  const venue = selectedVenue();
  if (!/^[A-Z0-9]{2,8}$/.test(venue)) return setStatus("layout-status", "Enter a venue code, such as INTO.", true);
  const button = $("load-venue");
  button.disabled = true;
  try {
    const indexUrl = new URL(`layouts/${encodeURIComponent(venue)}/index.json`, window.location.href);
    const indexResponse = await fetch(`${indexUrl}?v=${Date.now()}`, { cache: "no-store" });
    if (!indexResponse.ok) throw new Error(`No published layouts found for ${venue}.`);
    const index = await indexResponse.json();
    const loaded = await Promise.all((index.screens || []).map(async item => {
      if (!item?.name || !item?.file) return null;
      const fileUrl = new URL(`layouts/${encodeURIComponent(venue)}/${encodeURIComponent(item.file)}`, window.location.href);
      const response = await fetch(`${fileUrl}?v=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) return null;
      return [item.name, normalizeLayout(await response.json())];
    }));
    const screens = Object.fromEntries(loaded.filter(Boolean));
    if (!Object.keys(screens).length) throw new Error(`The ${venue} index has no readable screen files yet.`);
    theatres[venue] = { theatre: index.theatre || $("theatre-name").value.trim(), screens: { ...(theatres[venue]?.screens || {}), ...screens } };
    localStorage.setItem(LAYOUTS_KEY, JSON.stringify(theatres));
    $("theatre-name").value = theatres[venue].theatre;
    renderVenueList();
    refreshSavedScreens($("saved-layout").value);
    setStatus("layout-status", `Loaded ${Object.keys(screens).length} published screen(s) for ${venue}.`);
  } catch (error) { setStatus("layout-status", error.message, true); }
  finally { button.disabled = false; }
}
function screenFileName(name) {
  const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return `${slug || "screen"}.json`;
}
function screenFiles(venue) {
  const used = new Set();
  return Object.fromEntries(Object.keys(theatres[venue]?.screens || {}).sort().map(name => {
    const base = screenFileName(name).replace(/\.json$/, "");
    let file = `${base}.json`, suffix = 2;
    while (used.has(file.toLowerCase())) file = `${base}-${suffix++}.json`;
    used.add(file.toLowerCase());
    return [name, file];
  }));
}
function makeScreenFile(venue, screen, layout) {
  const theatre = theatres[venue]?.theatre || $("theatre-name").value.trim();
  return { venue_code: venue, theatre, screen_name: screen, ...layout };
}
function makeIndexFile(venue) {
  const current = theatres[venue];
  if (!current) throw new Error("No saved screens for this venue.");
  const files = screenFiles(venue);
  const screens = Object.keys(files).map(name => ({ name, file: files[name] }));
  return { venue_code: venue, theatre: current.theatre || "", screens };
}
function downloadJson(filename, value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$("add-category").addEventListener("click", () => {
  if (categories.length >= 26) return setStatus("layout-status", "You can add up to 26 categories.", true);
  categories.push({ code: nextCategoryCode(), name: "New category", color: PALETTE[categories.length % PALETTE.length] });
  renderCategories(); renderRows();
});
$("generate-rows").addEventListener("click", () => {
  try {
    const start = $("row-from").value.trim().toUpperCase();
    const end = $("row-to").value.trim().toUpperCase();
    const category = $("row-category").value || categories[0]?.code;
    const pattern = $("row-seats").value.trim();
    expandPattern(pattern);
    if (!/^[A-Z]$/.test(start) || !/^[A-Z]$/.test(end)) throw new Error("Bulk row ranges use single letters, such as A to J.");
    const step = start.charCodeAt(0) <= end.charCodeAt(0) ? 1 : -1;
    for (let value = start.charCodeAt(0); value !== end.charCodeAt(0) + step; value += step) rows.push({ label: String.fromCharCode(value), spec: pattern, category });
    renderRows();
  } catch (error) { setStatus("layout-status", error.message, true); }
});
$("add-row").addEventListener("click", () => { rows.push({ label: "", spec: "1-10", category: categories[0]?.code || "A" }); renderRows(); });
$("add-gap").addEventListener("click", () => { rows.push({ spacer: true, gap: 24 }); renderRows(); });
$("reverse-rows").addEventListener("click", () => { rows.reverse(); renderRows(); });
$("clear-rows").addEventListener("click", () => { if (confirm("Clear every row from this layout?")) { rows = []; renderRows(); } });
$("screen-name").addEventListener("input", renderPreview);
[
  "screen-label", "screen-width", "screen-height", "screen-x", "screen-y", "screen-message"
].forEach(id => $(id).addEventListener("input", readScreenControls));
$("screen-shape").addEventListener("change", readScreenControls);
$("screen-position").addEventListener("change", readScreenControls);
document.querySelectorAll("[data-screen-x]").forEach(button => button.addEventListener("click", () => {
  $("screen-x").value = button.dataset.screenX;
  readScreenControls();
}));
$("venue-code").addEventListener("change", () => refreshSavedScreens());
$("load-venue").addEventListener("click", loadVenueFiles);
$("saved-layout").addEventListener("change", event => selectScreen(event.target.value));
$("new-screen").addEventListener("click", () => { $("saved-layout").value = ""; $("screen-name").value = ""; categories = [{ code: "A", name: "Standard", color: PALETTE[0] }]; rows = []; screenConfig = { ...DEFAULT_SCREEN_CONFIG }; applyScreenControls(); renderCategories(); renderRows(); });
$("parse-raw").addEventListener("click", () => {
  try { rows = parseRawLayout($("raw-data").value); renderCategories(); renderRows(); setStatus("raw-status", `Parsed ${rows.filter(row => !row.spacer).length} seat rows and ${categories.length} categories. Review the preview and adjust the layout before saving.`); }
  catch (error) { setStatus("raw-status", error.message, true); }
});
$("save-layout").addEventListener("click", () => {
  try {
    const venue = selectedVenue();
    const screen = $("screen-name").value.trim();
    const built = buildRows();
    if (!/^[A-Z0-9]{2,8}$/.test(venue)) throw new Error("Enter the venue code, such as INTO.");
    if (!$("theatre-name").value.trim() || !screen) throw new Error("Enter the theatre and screen names.");
    if (!built.length) throw new Error("Add at least one row.");
    const screens = theatres[venue]?.screens || {};
    screens[screen] = { categories: categories.map(category => ({ ...category })), rows: built.map(row => row.spacer ? ({ spacer: true, gap: row.gap }) : ({ label: row.label, category: row.category, spec: row.spec, ...(row.seatCategories ? { seatCategories: row.seatCategories } : {}) })), screenConfig: { ...screenConfig } };
    theatres[venue] = { theatre: $("theatre-name").value.trim(), screens };
    localStorage.setItem(LAYOUTS_KEY, JSON.stringify(theatres));
    refreshSavedScreens(screen); renderVenueList(); renderPreview();
    setStatus("layout-status", `Saved ${venue} · ${screen} in this browser.`);
  } catch (error) { setStatus("layout-status", error.message, true); }
});
$("export-screen").addEventListener("click", () => {
  const venue = selectedVenue();
  const screen = $("saved-layout").value || $("screen-name").value.trim();
  let built;
  try { built = buildRows(); } catch (error) { return setStatus("layout-status", error.message, true); }
  if (!/^[A-Z0-9]{2,8}$/.test(venue)) return setStatus("layout-status", "Enter the venue code first.", true);
  if (!screen || !built.length) return setStatus("layout-status", "Enter a screen name and add at least one valid row.", true);
  const layout = { categories: categories.map(category => ({ ...category })), rows: built.map(row => row.spacer ? ({ spacer: true, gap: row.gap }) : ({ label: row.label, category: row.category, spec: row.spec, ...(row.seatCategories ? { seatCategories: row.seatCategories } : {}) })), screenConfig: { ...screenConfig } };
  const filename = screenFiles(venue)[screen] || screenFileName(screen);
  downloadJson(filename, makeScreenFile(venue, screen, layout));
  setStatus("layout-status", `Downloaded ${filename}. Place it in docs/layouts/${venue}/.`);
});
$("export-index").addEventListener("click", () => {
  const venue = selectedVenue();
  try {
    const index = makeIndexFile(venue);
    downloadJson("index.json", index);
    setStatus("layout-status", `Downloaded index.json for ${venue}. Place it in docs/layouts/${venue}/ after the screen files.`);
  } catch (error) { setStatus("layout-status", error.message, true); }
});
$("delete-layout").addEventListener("click", () => {
  const venue = selectedVenue(), screen = $("saved-layout").value;
  if (!screen || !theatres[venue]?.screens?.[screen]) return setStatus("layout-status", "Choose a saved screen to delete.", true);
  if (!confirm(`Delete ${venue} · ${screen} from this browser?`)) return;
  delete theatres[venue].screens[screen];
  if (!Object.keys(theatres[venue].screens).length) delete theatres[venue];
  localStorage.setItem(LAYOUTS_KEY, JSON.stringify(theatres));
  refreshSavedScreens(); renderVenueList(); $("screen-name").value = ""; rows = []; renderRows();
  setStatus("layout-status", "Screen layout deleted from this browser.");
});
$("import-layout").addEventListener("click", () => $("layout-file").click());
$("layout-file").addEventListener("change", async event => {
  const files = [...event.target.files]; event.target.value = ""; if (!files.length) return;
  try {
    const contents = await Promise.all(files.map(async file => ({ file, data: JSON.parse(await file.text()) })));
    const byFilename = new Map(contents.map(entry => [entry.file.name.toLowerCase(), entry.data]));
    const referencedFiles = new Set(contents.flatMap(entry => Array.isArray(entry.data.screens) ? entry.data.screens.map(item => String(item.file || "").toLowerCase()) : []));
    let importedCount = 0, latestVenue = "", latestTheatre = "";
    for (const { file, data } of contents) {
      if (referencedFiles.has(file.name.toLowerCase()) && !Array.isArray(data.screens)) continue;
      const venue = String(data.venue_code || file.name.match(/^([A-Za-z0-9]{2,8})/)?.[1] || selectedVenue()).toUpperCase();
      if (!/^[A-Z0-9]{2,8}$/.test(venue)) continue;
      const current = theatres[venue] || { theatre: data.theatre || "", screens: {} };
      if (Array.isArray(data.screens)) {
        for (const item of data.screens) {
          const screenData = byFilename.get(String(item.file || "").toLowerCase());
          if (screenData?.rows) { current.screens[item.name] = normalizeLayout(screenData); importedCount++; }
        }
      } else if (data.screens && typeof data.screens === "object") {
        Object.entries(data.screens).forEach(([name, layout]) => { current.screens[name] = normalizeLayout(layout); importedCount++; });
      } else if (Array.isArray(data.rows)) {
        const name = data.screen_name || data.name || file.name.replace(/\.json$/i, "");
        current.screens[name] = normalizeLayout(data);
        importedCount++;
      }
      current.theatre = data.theatre || current.theatre;
      theatres[venue] = current;
      latestVenue = venue;
      latestTheatre = current.theatre || "";
    }
    if (!importedCount) throw new Error("No screen layouts found. Select screen JSON files, or select index.json with its screen files.");
    localStorage.setItem(LAYOUTS_KEY, JSON.stringify(theatres));
    $("venue-code").value = latestVenue; $("theatre-name").value = latestTheatre;
    renderVenueList(); refreshSavedScreens();
    const first = Object.keys(theatres[latestVenue]?.screens || {})[0];
    if (first) { $("saved-layout").value = first; selectScreen(first); }
    setStatus("layout-status", `Imported ${importedCount} screen layout(s) into this browser.`);
  } catch (error) { setStatus("layout-status", error.message, true); }
});

renderCategories();
renderRows();
renderVenueList();
