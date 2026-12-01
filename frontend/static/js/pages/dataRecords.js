"use strict";

function renderRecords() {
  const t = totals();
  document.getElementById("populationMetrics").innerHTML =
    metric("Total households", num(t.households), "modeled households", `${state.areas.length} area records`, "homes", "") +
    metric("Total population", num(t.population), "estimated residents", `${t.households ? (t.population / t.households).toFixed(1) : "0.0"} average per household`, "people", "green") +
    metric("Residential demand", short(t.residential), "estimated liters per day", `${num(t.population)} × ${num(state.perPerson)} L/person/day`, "demand", "orange") +
    metric("Average daily consumption", `${num(state.perPerson)} L`, "per person per day", "User-configurable assumption", "droplet", "");
  document.getElementById("areaCount").textContent = `${state.areas.length} area record${state.areas.length === 1 ? "" : "s"} · totals summed from records`;
  document.getElementById("areasTable").innerHTML = state.areas.length ? state.areas.map(area =>
    `<tr><td><strong>${html(area.name)}</strong></td><td>${num(area.households)}</td><td>${num(area.population)}</td><td>${area.households ? (n(area.population) / n(area.households)).toFixed(1) : "—"}</td><td><div class="actions"><button class="icon-btn" aria-label="Edit ${html(area.name)}" data-edit-area="${html(area.id)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m14 5 5 5M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z"/></svg></button><button class="icon-btn delete" aria-label="Delete ${html(area.name)}" data-delete-area="${html(area.id)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 14h12l1-14M9 7V4h6v3"/></svg></button></div></td></tr>`).join("") : '<tr><td colspan="5" class="empty">No area records. Add one to get started.</td></tr>';
  document.getElementById("commercial").value = n(state.commercial);
  document.getElementById("publicDemand").value = n(state.public);
}

function exportAreaCsv() {
  const rows = [["Area", "Households", "Residents"], ...state.areas.map(a => [a.name, a.households, a.population])];
  download("ginatilan-water-households.csv", rows.map(r => r.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
}
