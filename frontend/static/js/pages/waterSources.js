"use strict";

function renderSources() {
  document.getElementById("sourceCount").textContent = `${state.sources.length} record${state.sources.length === 1 ? "" : "s"} · ${num(sum(state.sources, "available"))} L/day available`;
  document.getElementById("sourcesTable").innerHTML = state.sources.length ? state.sources.map(source =>
    `<tr><td><strong>${html(source.name)}</strong></td><td><span class="type-tag">${html(source.type)}</span></td><td>${num(source.production)} L/day</td><td>${num(source.available)} L/day</td><td>${num(source.storage)} m³</td><td>${num(source.distribution)} L/day</td><td>${html(source.location || "—")}</td><td>${source.latitude !== "" && source.latitude !== null && source.latitude !== undefined && source.longitude !== "" && source.longitude !== null && source.longitude !== undefined ? html(`${source.latitude}, ${source.longitude}`) : "—"}</td><td>${html(source.barangay || "—")}</td><td><div class="actions"><button class="icon-btn" aria-label="Edit ${html(source.name)}" data-edit-source="${html(source.id)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m14 5 5 5M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z"/></svg></button><button class="icon-btn delete" aria-label="Delete ${html(source.name)}" data-delete-source="${html(source.id)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 14h12l1-14M9 7V4h6v3"/></svg></button></div></td></tr>`).join("") : '<tr><td colspan="10" class="empty">No source records. Add a source to get started.</td></tr>';
}

function exportSourceCsv() {
  const rows = [["Source", "Type", "Production L/day", "Available L/day", "Storage m3", "Distribution L/day", "Location", "Latitude", "Longitude", "Served barangay"], ...state.sources.map(s => [s.name, s.type, s.production, s.available, s.storage, s.distribution, s.location, s.latitude, s.longitude, s.barangay])];
  download("ginatilan-water-sources.csv", rows.map(r => r.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
}

async function importSourcesCsv(file) {
  let rows;
  try { rows = parseCsv(await file.text()); } catch (error) { return toast("Could not read that file."); }
  if (rows.length < 2) return toast("The CSV file has no data rows.");
  const head = rows[0].map(cell => cell.trim().toLocaleLowerCase());
  const col = (...names) => head.findIndex(cell => names.includes(cell));
  const index = { name: col("source", "source name", "name"), type: col("type"), production: col("production l/day"), available: col("available l/day"), storage: col("storage m3", "storage m³"), distribution: col("distribution l/day"), location: col("location"), latitude: col("latitude"), longitude: col("longitude"), barangay: col("served barangay", "barangay") };
  if (index.name < 0 || index.available < 0) return toast("CSV needs at least the Source and Available L/day columns. Use Export CSV as a template.");
  const types = ["Spring", "Deep well", "Reservoir", "Storage tank", "Other"];
  const records = [];
  for (let r = 1; r < rows.length; r += 1) {
    const row = r + 1;
    const cell = key => index[key] >= 0 ? String(rows[r][index[key]] ?? "").trim() : "";
    const name = cell("name");
    if (!name) return toast(`Row ${row}: source name is missing.`);
    const typeText = cell("type") || "Other";
    const type = types.find(item => item.toLocaleLowerCase() === typeText.toLocaleLowerCase());
    if (!type) return toast(`Row ${row}: type must be one of ${types.join(", ")}.`);
    const values = ["production", "available", "storage", "distribution"].map(key => cell(key) === "" ? 0 : Number(cell(key)));
    if (values.some(value => !Number.isFinite(value) || value < 0 || value > 1000000000)) return toast(`Row ${row}: volumes must be numbers from 0 to 1,000,000,000.`);
    const latitude = cell("latitude") === "" ? "" : Number(cell("latitude"));
    const longitude = cell("longitude") === "" ? "" : Number(cell("longitude"));
    if ((latitude === "") !== (longitude === "") || (latitude !== "" && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) || (longitude !== "" && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))) return toast(`Row ${row}: enter both valid coordinates or leave both blank.`);
    records.push({ id: `s-${Date.now()}-${r}`, name, type, production: values[0], available: values[1], storage: values[2], distribution: values[3], location: cell("location"), latitude, longitude, barangay: cell("barangay") });
  }
  if (!confirm(`Replace the ${state.sources.length} current water source records with ${records.length} record${records.length === 1 ? "" : "s"} from this file?`)) return;
  state.sources = records;
  if (touchData()) toast(`${records.length} water source record${records.length === 1 ? "" : "s"} imported.`);
}
