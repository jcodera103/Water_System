"use strict";

// ---- Styles for the dashboard design (injected once, no CSS file needed) ----
function ensureDashboardStyles() {
  if (document.getElementById("dashboardEnhanceStyles")) return;
  const style = document.createElement("style");
  style.id = "dashboardEnhanceStyles";
  style.textContent = `
    .dx-tile{background:#f3f5f8;border-radius:10px;padding:12px 14px;cursor:pointer;transition:background .15s}
    .dx-tile:hover{background:#e9eef5}
    .dx-tile.static{cursor:default}
    .dx-tile.static:hover{background:#f3f5f8}
    .dx-label{font-size:12px;color:#6b7a90;margin:0}
    .dx-label em{font-style:normal;color:#b4541a;font-weight:600}
    .dx-value{font-size:22px;font-weight:600;color:#1b2b45;margin:2px 0 0;line-height:1.25}
    .dx-row{display:grid;grid-template-columns:76px minmax(0,1fr) 52px;align-items:center;gap:12px;margin:0 0 10px;font-size:13px}
    .dx-row .dx-name{color:#4a5a73}
    .dx-row .dx-val{text-align:right;color:#4a5a73}
    .dx-bar{display:flex;gap:2px;height:22px;border-radius:5px;overflow:hidden}
    .dx-bar span{display:block;height:100%}
    .dx-legend{display:flex;flex-wrap:wrap;gap:4px 14px;margin:2px 0 12px 88px;font-size:12px;color:#6b7a90}
    .dx-legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
    .dx-warn{margin:0 0 12px;padding:10px 12px;border-radius:8px;background:#fff4e5;color:#8a4b00;font-size:12px;line-height:1.5}
    .dx-status{text-align:center;padding:4px 0}
    .dx-cov{font-size:34px;font-weight:600;line-height:1.1;margin:10px 0 12px}
    .dx-meter{height:10px;border-radius:5px;background:#e4e8ee;overflow:hidden}
    .dx-meter span{display:block;height:100%;border-radius:5px}
    .dx-expl{margin:12px 0 0;font-size:12px;color:#6b7a90;line-height:1.5}
    .mon-row{display:grid;grid-template-columns:110px minmax(0,1fr) 90px 76px;align-items:center;gap:12px;padding:8px 12px;border-radius:8px;font-size:13px}
    .mon-row.sel{background:#eef5ff}
    .mon-lab{color:#4a5a73}
    .mon-track{height:14px;border-radius:4px;background:#e4e8ee;overflow:hidden}
    .mon-track span{display:block;height:100%;border-radius:4px;background:#9bbcf0}
    .mon-row.sel .mon-track span{background:#257de0}
    .mon-val{text-align:right;color:#1b2b45}
    .mon-delta{justify-self:end;font-size:12px;color:#6b7a90}
    .mon-delta.up{color:#b4541a}
    .mon-delta.down{color:#1d7a4a}
    .mon-foot{margin:8px 12px 0;font-size:11px;color:#6b7a90}
    @media (max-width:760px){.mon-row{grid-template-columns:80px minmax(0,1fr) 80px}.mon-delta{display:none}.dx-row{grid-template-columns:70px minmax(0,1fr) 48px}.dx-legend{margin-left:0}}
  `;
  document.head.appendChild(style);
}

// Full number up to 10 million, short form (e.g. 12.5M) above that
function fmtLiters(value) {
  return Math.abs(n(value)) >= 10000000 ? short(value) : num(value);
}

// ---- Manual overrides (blank = use the calculated value) ----
function dashOverrides() {
  state.dashOverrides = state.dashOverrides || {};
  return state.dashOverrides;
}

function monitorOverrides() {
  state.monitorOverrides = state.monitorOverrides || {};
  return state.monitorOverrides;
}

function promptOverride(store, key, label, current, afterChange) {
  const input = prompt(`Enter new value for ${label}.\nLeave blank to reset to the calculated value.`, current);
  if (input === null) return;
  const text = input.trim();
  if (text === "") {
    delete store()[key];
  } else {
    const numberPattern = /^\+?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/;
    if (!numberPattern.test(text)) return toast("Please enter a valid number (0 or higher).");
    const value = Number(text.replace(/,/g, ""));
    if (!Number.isFinite(value) || value < 0) return toast("Please enter a valid number (0 or higher).");
    store()[key] = value;
  }
  touchData();
  afterChange();
  toast("Value updated.");
}

function tileHtml(key, label, valueText, isEdited, valueStyle, isStatic) {
  return `<div class="dx-tile${isStatic ? " static" : ""}" data-key="${html(key)}" title="${isStatic ? "Calculated from supply and demand" : "Click to edit"}">` +
    `<p class="dx-label">${html(label)}${isEdited ? " <em>· edited</em>" : ""}</p>` +
    `<p class="dx-value"${valueStyle ? ` style="${valueStyle}"` : ""}>${valueText}</p></div>`;
}

function renderDashboard() {
  ensureDashboardStyles();
  const t = totals();
  const o = dashOverrides();
  const supply = o.supply ?? t.supply;
  const demand = o.demand ?? t.demand;
  const households = o.households ?? t.households;
  const balance = supply - demand;
  const overridden = o.supply !== undefined || o.demand !== undefined;

  // Top tiles
  const tiles = [
    { key: "supply", label: "Total water supply", value: supply, text: fmtLiters(supply) },
    { key: "demand", label: "Total water demand", value: demand, text: fmtLiters(demand) },
    { key: "balance", label: "Water balance", calculated: true, text: `${balance < 0 ? "−" : "+"}${fmtLiters(Math.abs(balance))}`, style: `color:${balance < 0 ? "#c62828" : "#1a7f37"}` },
    { key: "households", label: "Households", value: households, text: num(households) }
  ];
  const box = document.getElementById("dashboardMetrics");
  box.innerHTML = tiles.map(tile => tileHtml(tile.key, tile.label, tile.text, o[tile.key] !== undefined, tile.style, tile.calculated)).join("");
  box.querySelectorAll(".dx-tile").forEach((el, i) => {
    const tile = tiles[i];
    el.onclick = () => tile.calculated
      ? toast("Water balance is calculated: supply minus demand.")
      : promptOverride(dashOverrides, tile.key, `${tile.label}${tile.key === "households" ? "" : " (liters per day)"}`, tile.value, renderDashboard);
  });

  // Supply status
  const buffer = Number.isFinite(Number(state.threshold)) ? Number(state.threshold) : 10;
  const status = !overridden ? t.status : balance < 0 ? "shortage" : supply <= demand * (1 + buffer / 100) ? "low" : "sufficient";
  const coverage = demand > 0 ? supply / demand * 100 : null;
  const color = status === "shortage" ? "#c62828" : status === "low" ? "#e07a1f" : "#257de0";
  const statusBox = document.getElementById("dashboardStatus");
  statusBox.innerHTML = `<div class="dx-status">${badge(status)}` +
    (coverage === null ? "" :
      `<div class="dx-cov" style="color:${color}">${coverage >= 1000 ? Math.round(coverage).toLocaleString() : coverage.toFixed(1)}%</div>` +
      `<div class="dx-meter" role="img" aria-label="Supply covers ${coverage.toFixed(1)} percent of demand"><span style="width:${Math.min(100, Math.max(1, coverage / 150 * 100))}%;background:${color}"></span></div>`) +
    `<p class="dx-expl">${overridden ? "Based on the manually edited supply and demand values." : statusExplanation(t)}</p></div>`;

  renderSupplyChart(t, supply, demand);
  renderMonitorDashboard();
}

function renderSupplyChart(t, supply, demand) {
  const o = dashOverrides();
  const typeSum = types => sum(state.sources.filter(s => types.includes(s.type)), "available");
  const spring = typeSum(["Spring"]);
  const wells = typeSum(["Deep well"]);
  const tanks = typeSum(["Reservoir", "Storage tank"]);
  const other = Math.max(0, t.supply - spring - wells - tanks);
  const supplyParts = o.supply !== undefined
    ? [{ name: "Manually set", value: supply, color: "#257de0" }]
    : [
      { name: "Springs", value: spring, color: "#257de0" },
      { name: "Deep wells", value: wells, color: "#6a4ce2" },
      { name: "Reservoirs / tanks", value: tanks, color: "#00b894" },
      { name: "Other sources", value: other, color: "#8a99ad" }
    ];
  const demandParts = o.demand !== undefined
    ? [{ name: "Manually set", value: demand, color: "#f47230" }]
    : [
      { name: "Residential", value: t.residential, color: "#f47230" },
      { name: "Other demand", value: t.other, color: "#f2a600" }
    ];
  const scale = Math.max(1, supply, demand);
  const bar = (parts, label) => {
    const segs = parts.filter(p => p.value > 0).map(p =>
      `<span title="${html(p.name)}: ${num(p.value)} L/day" style="width:${Math.max(0.6, p.value / scale * 100)}%;background:${p.color}"></span>`).join("");
    return `<div class="dx-bar" role="img" aria-label="${label}">${segs}</div>`;
  };
  const legend = parts => parts.filter(p => p.value > 0).map(p =>
    `<span><i style="background:${p.color}"></i>${html(p.name)}</span>`).join("");
  const suspicious = o.supply !== undefined ? [] : state.sources.filter(s => n(s.available) > Math.max(5000000, 10 * Math.max(1, t.demand)));
  const warning = suspicious.length
    ? `<div class="dx-warn">Check these values: ${suspicious.map(s => `${html(s.name)} is set to ${num(s.available)} L/day`).join("; ")}. That is far above total demand and may be a typing error (extra zeros).</div>`
    : "";
  document.getElementById("supplyChart").innerHTML = `${warning}
    <div class="dx-row"><span class="dx-name">Supply</span>${bar(supplyParts, "Supply by source type")}<span class="dx-val">${short(supply)}</span></div>
    <div class="dx-legend">${legend(supplyParts)}</div>
    <div class="dx-row"><span class="dx-name">Demand</span>${bar(demandParts, "Demand by type")}<span class="dx-val">${short(demand)}</span></div>
    <div class="dx-legend">${legend(demandParts)}</div>`;
}

function monitorValue(key, calculated) {
  const value = monitorOverrides()[key];
  return value === undefined ? calculated : value;
}

function renderMonitorDashboard() {
  ensureDashboardStyles();
  const periodSelect = document.getElementById("monitorDashboardPeriod");
  const selectedPeriod = periodSelect.value || "2026";
  const overrides = monitorOverrides();
  const edited = key => overrides[key] !== undefined;
  const totalsByPeriod = MONITOR_PERIODS.map(period => monitorValue(`period.${period.key}`, monitorTotal(monitorData.consumption, period.key)));
  const consumers = monitorValue("consumers", monitorTotal(monitorData.consumers, "count"));
  const barangays = monitorValue("barangays", monitorBarangays().length);
  const sources = monitorValue("sources", monitorData.assignedSources.length);

  const tiles = [
    ...MONITOR_PERIODS.map((period, index) => ({ key: `period.${period.key}`, label: period.label, edit: `${period.label} consumption (m³)`, value: totalsByPeriod[index] })),
    { key: "consumers", label: "Total consumers", edit: "Total consumers", value: consumers },
    { key: "barangays", label: "Barangays covered", edit: "Barangays covered", value: barangays },
    { key: "sources", label: "Recorded water sources", edit: "Recorded water sources", value: sources }
  ];
  const metricsBox = document.getElementById("monitorDashboardMetrics");
  metricsBox.innerHTML = tiles.map(tile => tileHtml(tile.key, tile.label, num(tile.value), edited(tile.key), "", false)).join("");
  metricsBox.querySelectorAll(".dx-tile").forEach((el, i) => {
    el.onclick = () => promptOverride(monitorOverrides, tiles[i].key, tiles[i].edit, tiles[i].value, renderMonitorDashboard);
  });

  periodSelect.innerHTML = MONITOR_PERIODS.map(period => `<option value="${html(period.key)}">${html(period.label)}</option>`).join("");
  periodSelect.value = selectedPeriod;

  // The last period covers January to August only (8 months), so compare monthly averages
  const MONTHS = [12, 12, 12, 8];
  const monthsOf = index => MONTHS[index] || 12;
  const averages = totalsByPeriod.map((value, index) => value / monthsOf(index));
  const max = Math.max(1, ...totalsByPeriod);
  const chartRows = MONITOR_PERIODS.map((period, index) => {
    let delta = `<span class="mon-delta">—</span>`;
    if (index > 0 && averages[index - 1] > 0) {
      const change = (averages[index] - averages[index - 1]) / averages[index - 1] * 100;
      const cls = change > 0.05 ? "up" : change < -0.05 ? "down" : "";
      delta = `<span class="mon-delta ${cls}" title="Change in monthly average vs the previous period">${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change).toFixed(1)}%</span>`;
    }
    return `<div class="mon-row${period.key === selectedPeriod ? " sel" : ""}" title="${num(Math.round(averages[index]))} m³ per month on average"><span class="mon-lab">${html(period.label)}</span><div class="mon-track"><span style="width:${Math.max(1, totalsByPeriod[index] / max * 100)}%"></span></div><span class="mon-val">${num(totalsByPeriod[index])}</span>${delta}</div>`;
  }).join("");
  document.getElementById("monitorDashboardChart").innerHTML =
    `<div role="img" aria-label="Reported water consumption totals by period with change from the previous period">${chartRows}</div>` +
    `<div class="mon-foot">Change compares monthly averages, because the last period covers only 8 months.</div>`;

  const rankRows = monitorData.consumption.filter(row => row[selectedPeriod] !== "" && row[selectedPeriod] !== null && row[selectedPeriod] !== undefined).slice().sort((a, b) => n(b[selectedPeriod]) - n(a[selectedPeriod]));
  document.getElementById("monitorDashboardRank").textContent = rankRows.length
    ? `${MONITOR_PERIODS.find(period => period.key === selectedPeriod).label}: highest ${rankRows[0].name} (${num(rankRows[0][selectedPeriod])} m³); lowest ${rankRows[rankRows.length - 1].name} (${num(rankRows[rankRows.length - 1][selectedPeriod])} m³).`
    : "No recorded values for this period.";
  const mismatch = monitorTotalMismatch();
  const hasOverrides = Object.keys(overrides).length > 0;
  document.getElementById("monitorDataNotice").textContent = hasOverrides
    ? "Some values above were edited manually and may not match the barangay records. Leave a value blank when editing to return to the calculated number."
    : mismatch.length
      ? `Verification needed: the provided sheet's printed ${mismatch.map(period => `${period.label} total of ${num(MONITOR_REPORTED_TOTALS[period.key])}`).join(", ")} does not match the sum of its listed barangay values (${mismatch.map(period => `${period.label}: ${num(monitorTotal(monitorInitial.consumption, period.key))}`).join(", ")}). Totals shown above are calculated from the individual listed records; please verify the reference sheet.`
      : "The calculated totals match the totals printed in the provided reference sheet.";
}