"use strict";

// Totals with optional manual overrides (no override = calculated from area records)
function metricTotals() {
  const t = totals();
  const o = state.overrides || {};
  const households = o.households ?? t.households;
  const population = o.population ?? t.population;
  const residential = o.residential ?? population * n(state.perPerson);
  return { households, population, residential, perPerson: n(state.perPerson) };
}

const METRIC_LABELS = {
  households: "Total households",
  population: "Total population",
  residential: "Residential demand (liters per day)",
  perPerson: "Average daily consumption (liters per person)"
};

function editMetric(key) {
  const current = metricTotals()[key];
  const input = prompt(`Enter new value for ${METRIC_LABELS[key]}.\nLeave blank to reset to the calculated value.`, current);
  if (input === null) return;
  state.overrides = state.overrides || {};
  const text = input.trim();

  if (text === "") {
    if (key === "perPerson") return toast("Enter a number for daily consumption.");
    delete state.overrides[key];
  } else {
    const value = Number(text.replace(/,/g, ""));
    if (!Number.isFinite(value) || value < 0) return toast("Please enter a valid number (0 or higher).");
    if (key === "perPerson") state.perPerson = value;
    else state.overrides[key] = value;
  }
  touchData();
  renderRecords();
  toast("Value updated.");
}

function renderRecords() {
  const t = metricTotals();
  const o = state.overrides || {};
  const manual = key => o[key] !== undefined;
  document.getElementById("populationMetrics").innerHTML =
    metric("Total households", num(t.households), "modeled households", manual("households") ? "Manually set · click to edit" : `${state.areas.length} area records · click to edit`, "homes", "") +
    metric("Total population", num(t.population), "estimated residents", manual("population") ? "Manually set · click to edit" : `${t.households ? (t.population / t.households).toFixed(1) : "0.0"} average per household · click to edit`, "people", "green") +
    metric("Residential demand", short(t.residential), "estimated liters per day", manual("residential") ? "Manually set · click to edit" : `${num(t.population)} × ${num(t.perPerson)} L/person/day`, "demand", "orange") +
    metric("Average daily consumption", `${num(t.perPerson)} L`, "per person per day", "User-configurable · click to edit", "droplet", "");

  // Make each of the four cards clickable to edit its number
  const keys = ["households", "population", "residential", "perPerson"];
  document.querySelectorAll("#populationMetrics > *").forEach((card, i) => {
    card.style.cursor = "pointer";
    card.title = "Click to edit this value";
    card.onclick = () => editMetric(keys[i]);
  });

  document.getElementById("areaCount").textContent = `${state.areas.length} area record${state.areas.length === 1 ? "" : "s"} · totals summed from records`;
  document.getElementById("areasTable").innerHTML = state.areas.length ? state.areas.map(area =>
    `<tr><td><strong>${html(area.name)}</strong></td><td>${num(area.households)}</td><td>${num(area.population)}</td><td>${area.households ? (n(area.population) / n(area.households)).toFixed(1) : "—"}</td><td><div class="actions"><button class="icon-btn" aria-label="Edit ${html(area.name)}" data-edit-area="${html(area.id)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m14 5 5 5M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z"/></svg></button><button class="icon-btn delete" aria-label="Delete ${html(area.name)}" data-delete-area="${html(area.id)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 14h12l1-14M9 7V4h6v3"/></svg></button></div></td></tr>`).join("") : '<tr><td colspan="5" class="empty">No area records. Add one to get started.</td></tr>';
  document.getElementById("commercial").value = n(state.commercial);
  document.getElementById("publicDemand").value = n(state.public);
  const editIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m14 5 5 5M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z"/></svg>';
  const deleteIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 14h12l1-14M9 7V4h6v3"/></svg>';
  const actions = (kind, record) => `<td><div class="actions"><button class="icon-btn" aria-label="Edit ${html(record.name)}" data-edit-${kind}="${html(record.id)}">${editIcon}</button><button class="icon-btn delete" aria-label="Delete ${html(record.name)}" data-delete-${kind}="${html(record.id)}">${deleteIcon}</button></div></td>`;
  document.getElementById("schoolsTable").innerHTML = state.schools.length ? state.schools.map((school, index) =>
    `<tr><td>${index + 1}</td><td>${html(school.name)}</td>${actions("school", school)}</tr>`).join("") : '<tr><td colspan="3" class="empty">No schools listed. Add one to get started.</td></tr>';
  document.getElementById("barangayCount").textContent = `${state.barangays.length} barangay record${state.barangays.length === 1 ? "" : "s"} · used for map search and focus`;
  document.getElementById("barangaysTable").innerHTML = state.barangays.length ? state.barangays.map(item =>
    `<tr><td><strong>${html(item.name)}</strong></td><td>${html(item.type)}</td><td>${html(item.lat)}</td><td>${html(item.lon)}</td>${actions("barangay", item)}</tr>`).join("") : '<tr><td colspan="5" class="empty">No barangay records. Add one to get started.</td></tr>';
}

function exportAreaCsv() {
  const rows = [["Area", "Households", "Residents"], ...state.areas.map(a => [a.name, a.households, a.population])];
  download("ginatilan-water-households.csv", rows.map(r => r.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
}

async function importAreasCsv(file) {
  let rows;
  try { rows = parseCsv(await file.text()); } catch (error) { return toast("Could not read that file."); }
  if (rows.length < 2) return toast("The CSV file has no data rows.");
  const head = rows[0].map(cell => cell.trim().toLocaleLowerCase());
  const col = (...names) => head.findIndex(cell => names.includes(cell));
  const index = { name: col("area", "area / barangay", "name"), households: col("households"), population: col("residents", "population") };
  if (index.name < 0 || index.households < 0 || index.population < 0) return toast("CSV needs the Area, Households and Residents columns. Use Export CSV as a template.");
  const records = [];
  for (let r = 1; r < rows.length; r += 1) {
    const row = r + 1;
    const name = String(rows[r][index.name] ?? "").trim();
    const households = Number(String(rows[r][index.households] ?? "").trim());
    const population = Number(String(rows[r][index.population] ?? "").trim());
    if (!name) return toast(`Row ${row}: area name is missing.`);
    if (!Number.isInteger(households) || households < 0 || households > 10000000) return toast(`Row ${row}: households must be a whole number from 0 to 10,000,000.`);
    if (!Number.isInteger(population) || population < 0 || population > 100000000) return toast(`Row ${row}: residents must be a whole number from 0 to 100,000,000.`);
    records.push({ id: `a-${Date.now()}-${r}`, name, households, population });
  }
  if (!confirm(`Replace the ${state.areas.length} current area records with ${records.length} record${records.length === 1 ? "" : "s"} from this file?`)) return;
  state.areas = records;
  if (touchData()) toast(`${records.length} area record${records.length === 1 ? "" : "s"} imported.`);
}