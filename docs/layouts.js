const LAYOUTS_KEY = "gotham.theatre-layouts.v1";
const $ = id => document.getElementById(id);
const PALETTE = ["#47d7a0", "#f5c84b", "#82a7ef", "#e97078", "#b59be8", "#50c5cf", "#eb93b6", "#9fcb73"];
let theatres = readTheatres();
let categories = [{ code: "A", name: "Standard", color: PALETTE[0] }];
let rows = [];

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
    const label = String(row.label || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{1,3}$/.test(label)) throw new Error(`Row ${index + 1} needs a 1–3 character label.`);
    if (labels.has(label)) throw new Error(`Row ${label} appears more than once.`);
    labels.add(label);
    if (!categories.some(category => category.code === row.category)) throw new Error(`Row ${label} has no valid category.`);
    return { label, category: row.category, spec: String(row.spec || "").trim(), slots: expandPattern(row.spec) };
  });
}
function renderRows() {
  const host = $("rows");
  host.replaceChildren();
  rows.forEach((row, index) => {
    const line = document.createElement("div");
    line.className = "layout-row-line";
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
    category.addEventListener("change", () => { row.category = category.value; renderPreview(); });
    const moves = document.createElement("div");
    moves.className = "move-buttons";
    [["↑", -1], ["↓", 1]].forEach(([labelText, delta]) => {
      const button = document.createElement("button");
      button.type = "button"; button.textContent = labelText; button.title = delta < 0 ? "Move row up" : "Move row down";
      button.disabled = index + delta < 0 || index + delta >= rows.length;
      button.addEventListener("click", () => { [rows[index], rows[index + delta]] = [rows[index + delta], rows[index]]; renderRows(); });
      moves.append(button);
    });
    const remove = document.createElement("button");
    remove.type = "button"; remove.textContent = "×"; remove.title = "Remove row";
    remove.addEventListener("click", () => { rows.splice(index, 1); renderRows(); });
    moves.append(remove);
    line.append(label, pattern, category, moves);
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
      const line = document.createElement("div");
      line.className = "preview-row";
      const label = document.createElement("span");
      label.className = "preview-row-label"; label.textContent = row.label;
      const places = document.createElement("span");
      places.className = "preview-seats";
      const color = categoryByCode[row.category]?.color || PALETTE[0];
      row.slots.forEach(seat => {
        const node = document.createElement("span");
        if (seat === null) node.className = "preview-gap";
        else { node.className = "preview-seat"; node.textContent = seat; node.style.setProperty("--seat-color", color); seats++; }
        places.append(node);
      });
      line.append(label, places);
      preview.append(line);
    });
    $("layout-summary").textContent = `${built.length} rows · ${seats} seats`;
    $("screen-preview").textContent = $("screen-name").value.trim() || "SCREEN";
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
    if (fields[0]) categoriesByCode.set(fields[0], fields[1] || fields[0]);
  });
  const foundCodes = new Set();
  const parsedRows = [];
  rowsData.split("|").forEach(rawRow => {
    const fields = rawRow.split(":");
    if (fields.length < 3) return;
    const category = fields[0] || "A";
    const label = fields[1];
    if (!/^[A-Za-z0-9]{1,3}$/.test(label)) return;
    foundCodes.add(category);
    const slots = [];
    let previousSeat = null;
    fields.slice(2).forEach(slot => {
      const number = bmsSlotNumber(slot);
      if (number === null || number === "0" || slot[1] === "0") { slots.push(null); previousSeat = null; return; }
      if (String(number) === String(previousSeat)) slots.push(null);
      else slots.push(String(number).toUpperCase());
      previousSeat = number;
    });
    if (slots.some(Boolean)) parsedRows.push({ label: label.toUpperCase(), category, spec: compressSlots(slots) });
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
  if (Array.isArray(layout.src)) importedRows = layout.src.filter(row => !row.spacer).map(row => ({ label: row.label, spec: row.spec, category: importedCategories[Number(row.cat) || 0]?.code || importedCategories[0].code }));
  else importedRows = (layout.rows || []).filter(row => row && (row.label || row.row)).map(row => {
    const category = row.category || row.cat || row.slots?.find(Boolean)?.[0] || importedCategories[0].code;
    const spec = row.spec || compressSlots((row.slots || []).map(slot => Array.isArray(slot) ? slot[2] : slot?.num || null));
    return { label: row.label || row.row, spec, category: importedCategories.some(item => item.code === category) ? category : importedCategories[0].code };
  });
  return { categories: importedCategories, rows: importedRows };
}

function setEditor(layout) {
  const normalized = normalizeLayout(layout || {});
  categories = normalized.categories;
  rows = normalized.rows;
  renderCategories();
  renderRows();
}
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
function makeVenueFile(venue) {
  const current = theatres[venue] || { theatre: $("theatre-name").value.trim(), screens: {} };
  return { venue_code: venue, theatre: current.theatre || $("theatre-name").value.trim(), screens: current.screens || {} };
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
$("reverse-rows").addEventListener("click", () => { rows.reverse(); renderRows(); });
$("clear-rows").addEventListener("click", () => { if (confirm("Clear every row from this layout?")) { rows = []; renderRows(); } });
$("screen-name").addEventListener("input", renderPreview);
$("venue-code").addEventListener("change", () => refreshSavedScreens());
$("saved-layout").addEventListener("change", event => selectScreen(event.target.value));
$("new-screen").addEventListener("click", () => { $("saved-layout").value = ""; $("screen-name").value = ""; categories = [{ code: "A", name: "Standard", color: PALETTE[0] }]; rows = []; renderCategories(); renderRows(); });
$("parse-raw").addEventListener("click", () => {
  try { rows = parseRawLayout($("raw-data").value); renderCategories(); renderRows(); setStatus("raw-status", `Parsed ${rows.length} rows. Review the preview and adjust the layout before saving.`); }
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
    screens[screen] = { categories: categories.map(category => ({ ...category })), rows: built.map(row => ({ label: row.label, category: row.category, spec: row.spec })) };
    theatres[venue] = { theatre: $("theatre-name").value.trim(), screens };
    localStorage.setItem(LAYOUTS_KEY, JSON.stringify(theatres));
    refreshSavedScreens(screen); renderVenueList(); renderPreview();
    setStatus("layout-status", `Saved ${venue} · ${screen} in this browser.`);
  } catch (error) { setStatus("layout-status", error.message, true); }
});
$("export-layout").addEventListener("click", () => {
  const venue = selectedVenue();
  if (!theatres[venue] || !Object.keys(theatres[venue].screens || {}).length) return setStatus("layout-status", "Save at least one screen for this venue first.", true);
  const file = makeVenueFile(venue);
  const safeName = venue.replace(/[^A-Z0-9_-]/g, "_");
  downloadJson(`${safeName}-layouts.json`, file);
  setStatus("layout-status", `Downloaded ${safeName}-layouts.json.`);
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
  const file = event.target.files[0]; event.target.value = ""; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const venue = String(data.venue_code || file.name.match(/^([A-Za-z0-9]{2,8})/)?.[1] || selectedVenue()).toUpperCase();
    if (!/^[A-Z0-9]{2,8}$/.test(venue)) throw new Error("The imported file needs a venue_code or a venue code at the start of its filename.");
    let screenData = data.screens;
    if (!screenData && Array.isArray(data.rows)) screenData = { [data.name || $("screen-name").value.trim() || "Audi 1"]: data };
    if (!screenData || typeof screenData !== "object") throw new Error("No screen layouts were found in that file.");
    const current = theatres[venue] || { theatre: data.theatre || "", screens: {} };
    Object.entries(screenData).forEach(([name, layout]) => { current.screens[name] = normalizeLayout(layout); });
    current.theatre = data.theatre || current.theatre;
    theatres[venue] = current;
    localStorage.setItem(LAYOUTS_KEY, JSON.stringify(theatres));
    $("venue-code").value = venue; $("theatre-name").value = current.theatre || "";
    renderVenueList(); refreshSavedScreens();
    const first = Object.keys(screenData)[0];
    if (first) { $("saved-layout").value = first; selectScreen(first); }
    setStatus("layout-status", `Imported ${Object.keys(screenData).length} screen(s) for ${venue} into this browser.`);
  } catch (error) { setStatus("layout-status", error.message, true); }
});

renderCategories();
renderRows();
renderVenueList();
