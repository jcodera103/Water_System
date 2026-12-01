"use strict";

function renderDashboard() {
  const t = totals();
  document.getElementById("dashboardMetrics").innerHTML =
    metric("Total water supply", short(t.supply), "available liters per day", `${state.sources.length} modeled source records`, "droplet", "") +
    metric("Total water demand", short(t.demand), "estimated liters per day", `${short(t.residential)} residential · ${short(t.other)} other`, "demand", "orange") +
    metric("Water balance", `${t.balance < 0 ? "−" : ""}${short(Math.abs(t.balance))}`, "liters per day", t.balance < 0 ? "Estimated daily shortfall" : "Supply remaining after demand", "balance", t.balance < 0 ? "red" : "green") +
    metric("Households & average use", num(t.households), "households · residents/day basis", `${num(t.population)} residents · ${num(state.perPerson)} L/person/day average`, "people", "");
  const color = t.status === "shortage" ? "var(--red)" : t.status === "low" ? "var(--orange)" : "var(--green)";
  document.getElementById("dashboardStatus").innerHTML = `<div>${badge(t.status)}<div class="status-number" style="color:${color}">${t.balance < 0 ? "−" : ""}${short(Math.abs(t.balance))}</div><div class="status-caption">L/day ${t.balance < 0 ? "estimated shortfall" : "remaining balance"}</div><p class="status-explain">${statusExplanation(t)}</p></div>`;
  renderSupplyChart(t);
  const max = Math.max(1, ...state.sources.map(s => n(s.available)));
  document.getElementById("sourceOverview").innerHTML = state.sources.length ? state.sources.slice(0, 5).map(source =>
    `<div class="mini-source"><div><div class="source-title">${html(source.name)}</div><div class="source-sub">${html(source.type)}</div></div><div class="track"><span style="width:${Math.max(1, n(source.available) / max * 100)}%"></span></div><div class="source-number">${short(source.available)} L/day</div></div>`).join("") : '<div class="empty">No source records. Add a source to get started.</div>';
  renderMonitorDashboard();
}

function renderSupplyChart(t) {
  const categories = [
    { name: "Spring sources", value: sum(state.sources.filter(s => s.type === "Spring"), "available"), type: "supply" },
    { name: "Deep wells", value: sum(state.sources.filter(s => s.type === "Deep well"), "available"), type: "supply" },
    { name: "Reservoirs / tanks", value: sum(state.sources.filter(s => ["Reservoir", "Storage tank"].includes(s.type)), "available"), type: "supply" },
    { name: "Residential demand", value: t.residential, type: "demand" },
    { name: "Other demand", value: t.other, type: "demand" }
  ];
  const max = Math.max(1, ...categories.map(c => c.value));
  const width = 620, left = 139, right = 54, span = width - left - right;
  const rows = categories.map((item, index) => {
    const y = 17 + index * 31, w = item.value ? Math.max(2, item.value / max * span) : 0;
    const fill = item.type === "supply" ? "#438be3" : "#ee9860";
    return `<text x="0" y="${y + 11}">${html(item.name)}</text><rect x="${left}" y="${y}" width="${span}" height="13" rx="4" fill="#f0f3f7"/><rect x="${left}" y="${y}" width="${w}" height="13" rx="4" fill="${fill}"/><text x="${Math.min(width - 1, left + w + 6)}" y="${y + 11}">${short(item.value)}</text>`;
  }).join("");
  document.getElementById("supplyChart").innerHTML = `<svg class="chart-svg" viewBox="0 0 ${width} 178" role="img" aria-label="Bar chart comparing modeled supply categories and estimated demand in liters per day">${rows}<text x="${left}" y="177">L/day · rounded for display</text></svg>`;
}

function renderMonitorDashboard() {
  const periodSelect = document.getElementById("monitorDashboardPeriod");
  const selectedPeriod = periodSelect.value || "2026";
  const totalsByPeriod = MONITOR_PERIODS.map(period => monitorTotal(monitorData.consumption, period.key));
  const metrics = [
    ...MONITOR_PERIODS.map((period, index) => `<article class="card monitor-summary"><span>${html(period.label)} consumption</span><strong>${num(totalsByPeriod[index])}</strong><small>m³ (cb/m)</small></article>`),
    `<article class="card monitor-summary"><span>Total consumers</span><strong>${num(monitorTotal(monitorData.consumers, "count"))}</strong><small>As of September 2026</small></article>`,
    `<article class="card monitor-summary"><span>Barangays covered</span><strong>${monitorBarangays().length}</strong><small>Distinct names in reference records</small></article>`,
    `<article class="card monitor-summary"><span>Recorded water sources</span><strong>${monitorData.assignedSources.length}</strong><small>Reference-listed assignments</small></article>`
  ];
  document.getElementById("monitorDashboardMetrics").innerHTML = metrics.join("");
  periodSelect.innerHTML = MONITOR_PERIODS.map(period => `<option value="${html(period.key)}">${html(period.label)}</option>`).join("");
  periodSelect.value = selectedPeriod;
  const max = Math.max(1, ...totalsByPeriod);
  const bars = totalsByPeriod.map((value, index) => {
    const x = 70 + index * 130;
    const height = value / max * 145;
    return `<rect class="monitor-bar" x="${x}" y="${170 - height}" width="62" height="${height}" rx="4"/><text class="monitor-value" x="${x + 31}" y="${160 - height}" text-anchor="middle">${num(value)}</text><text x="${x + 31}" y="192" text-anchor="middle">${["2023", "2024", "2025", "Jan–Aug 2026"][index]}</text>`;
  }).join("");
  document.getElementById("monitorDashboardChart").innerHTML = `<svg viewBox="0 0 600 215" role="img" aria-label="Comparison of reported water consumption totals for 2023, 2024, 2025 and January to August 2026"><line x1="38" y1="170" x2="568" y2="170" stroke="#e6ecf3"/>${bars}</svg>`;
  const rankRows = monitorData.consumption.filter(row => row[selectedPeriod] !== "" && row[selectedPeriod] !== null && row[selectedPeriod] !== undefined).slice().sort((a, b) => n(b[selectedPeriod]) - n(a[selectedPeriod]));
  document.getElementById("monitorDashboardRank").textContent = rankRows.length
    ? `${MONITOR_PERIODS.find(period => period.key === selectedPeriod).label}: highest ${rankRows[0].name} (${num(rankRows[0][selectedPeriod])} m³); lowest ${rankRows[rankRows.length - 1].name} (${num(rankRows[rankRows.length - 1][selectedPeriod])} m³).`
    : "No recorded values for this period.";
  const mismatch = monitorTotalMismatch();
  document.getElementById("monitorDataNotice").textContent = mismatch.length
    ? `Verification needed: the provided sheet's printed ${mismatch.map(period => `${period.label} total of ${num(MONITOR_REPORTED_TOTALS[period.key])}`).join(", ")} does not match the sum of its listed barangay values (${mismatch.map(period => `${period.label}: ${num(monitorTotal(monitorInitial.consumption, period.key))}`).join(", ")}). Totals shown above are calculated from the individual listed records; please verify the reference sheet.`
    : "The calculated totals match the totals printed in the provided reference sheet.";
}
