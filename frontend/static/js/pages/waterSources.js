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
