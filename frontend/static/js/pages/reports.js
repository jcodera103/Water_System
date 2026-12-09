"use strict";

let reportState = null;
let reportAppFingerprint = "";
let reportStoreSubscribed = false;

function getReportDefaults() {
  const shared = mapStore.get();
  return { ...shared, population: shared.areas.reduce((sum, area) => sum + n(area.population), 0),
    sources: shared.sources.map(source => ({ ...source, value: source.capacity })) };
}

function ensureReportState() {
  reportState = getReportDefaults();
}

function reportDerived() {
  ensureReportState();
  const residential = reportState.population * reportState.litersPerPerson;
  const demand = residential + reportState.commercial + reportState.public;
  const supply = reportState.sources.reduce((sum, source) => sum + (source.active ? n(source.value) : 0), 0);
  const balance = supply - demand;
  const coverage = demand > 0 ? supply / demand * 100 : null;
  const projectedPopulation = reportState.population * Math.pow(1 + reportState.populationGrowth / 100, 10);
  const projectedResidential = projectedPopulation * reportState.litersPerPerson;
  const projectedDemand = projectedResidential + reportState.commercial + reportState.public;
  const projectedSupply = supply * Math.pow(1 + reportState.supplyChange / 100, 10);
  return { supply, residential, demand, balance, coverage,
    monthly: demand * 30, annual: demand * 365,
    projectedPopulation, projectedDemand, projectedSupply,
    projectedBalance: projectedSupply - projectedDemand };
}

function niceScale(maxValue) {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return 50000;
  const rough = maxValue / 6;
  const power = Math.pow(10, Math.floor(Math.log10(rough)));
  const normalized = rough / power;
  const step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * power;
  return Math.max(step, Math.ceil(maxValue / step) * step);
}

function controlMarkup(key, label, value, min, max, unit, hint) {
  return `<div class="report-control">
    <div class="report-control-label"><label for="report-${key}">${html(label)}</label><span>${unit}</span></div>
    <div class="report-control-inputs">
      <input id="report-${key}" type="number" min="${min}" max="${max}" step="any" value="${n(value)}" data-report-key="${key}">
      <input type="range" min="${min}" max="${max}" step="1" value="${n(value)}" data-report-range="${key}" aria-label="${html(label)} slider">
    </div>
    <small class="report-control-hint" id="report-${key}-hint">${hint}</small>
  </div>`;
}

function reportControlsMarkup() {
  const controls = [
    controlMarkup("litersPerPerson", "Liters per person per day", reportState.litersPerPerson, 0, 2000, "L/person/day", ""),
    controlMarkup("populationGrowth", "Population growth", reportState.populationGrowth, -100, 100, "%/year", ""),
    controlMarkup("supplyChange", "Supply change", reportState.supplyChange, -100, 100, "%/year", ""),
    controlMarkup("commercial", "Commercial demand", reportState.commercial, 0, 100000000, "L/day", ""),
    controlMarkup("public", "Public facilities demand", reportState.public, 0, 100000000, "L/day", "")
  ];
  reportState.sources.forEach((source, index) => {
    controls.push(`${controlMarkup(`source-${index}`, `${source.name} capacity`, source.value, 0, 1000000000, "L/day", "")}<label class="report-source-toggle"><input type="checkbox" data-report-active="${index}" ${source.active ? "checked" : ""}> Active</label>`);
  });
  return `<section class="report-adjust-card">
    <div class="report-adjust-head"><div><h2>Adjust assumptions</h2><p>Report-only changes; existing records are not updated.</p></div><button type="button" class="btn" id="resetReport">Reset to defaults</button></div>
    <div class="report-controls">${controls.join("")}</div>
  </section>`;
}

function renderReports() {
  mapStore.sync();
  ensureReportState();
  render();
  bindReportControls();
  if (!reportStoreSubscribed) {
    reportStoreSubscribed = true;
    mapStore.subscribe(() => {
      if (typeof view !== "undefined" && view === "reports") renderReports();
    });
  }
}

function bindReportControls() {
  document.querySelectorAll("[data-report-key], [data-report-range]").forEach(control => {
    control.addEventListener("input", handleReportInput);
  });
  document.getElementById("resetReport")?.addEventListener("click", () => {
    mapStore.reset();
  });
  document.querySelectorAll("[data-report-active]").forEach(toggle => {
    toggle.addEventListener("change", event => {
      const source = mapStore.get().sources[Number(event.currentTarget.dataset.reportActive)];
      if (source) mapStore.updateSource(source.id, { active: event.currentTarget.checked });
    });
  });
  const csvButton = document.getElementById("downloadReport");
  if (csvButton) csvButton.textContent = "Download CSV";
}

function validReportValue(control, rawValue) {
  if (rawValue.trim() === "") return 0;
  const value = Number(rawValue);
  const min = Number(control.min);
  const max = Number(control.max);
  if (!Number.isFinite(value) || value < min || value > max) return null;
  return value;
}

function handleReportInput(event) {
  const control = event.currentTarget;
  const key = control.dataset.reportKey || control.dataset.reportRange;
  const hint = document.querySelector(key && control.dataset.reportKey ? `#report-${key}-hint` : null);
  const value = validReportValue(control, control.value);
  if (value === null) {
    if (hint) hint.textContent = `Enter a number from ${num(control.min)} to ${num(control.max)}.`;
    control.setAttribute("aria-invalid", "true");
    return;
  }
  if (hint) hint.textContent = "";
  control.removeAttribute("aria-invalid");
  if (key.startsWith("source-")) {
    const source = mapStore.get().sources[Number(key.slice(7))];
    if (source) mapStore.updateSource(source.id, { capacity: value });
  } else {
    mapStore.update({ [key]: value });
  }

  document.querySelectorAll(`[data-report-key="${key}"], [data-report-range="${key}"]`).forEach(sibling => {
    if (sibling !== control) sibling.value = value;
  });
  render();
}

function render() {
  const d = reportDerived();
  const sufficient = d.balance >= 0;
  const date = new Date().toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
  const dataNote = state.sample ? "Illustrative sample data" : "User-entered data";
  const breakdown = [
    { name: "Residential", value: d.residential, color: "#2a7de1" },
    { name: "Commercial", value: reportState.commercial, color: "#f4742f" },
    { name: "Public", value: reportState.public, color: "#12b886" }
  ];
  const largest = Math.max(d.supply, d.demand, d.projectedSupply, d.projectedDemand);
  const scale = niceScale(largest);
  const findings = [
    `Available supply is ${num(d.supply)} L/day and estimated demand is ${num(d.demand)} L/day, producing a daily ${d.balance >= 0 ? "surplus" : "deficit"} of ${num(Math.abs(d.balance))} L/day.`,
    `Supply coverage is ${d.coverage === null ? "N/A" : d.coverage.toFixed(1) + "%"}; the system is ${sufficient ? "sufficient" : "in deficit"} under the current baseline.`,
    `The 10-year outlook is ${d.projectedBalance >= 0 ? "a modeled surplus" : "a modeled deficit"} of ${num(Math.abs(d.projectedBalance))} L/day.`,
    `Residential demand accounts for ${d.demand > 0 ? (d.residential / d.demand * 100).toFixed(0) : "0"}% of total estimated demand.`
  ];

  document.getElementById("reportBody").innerHTML = `
    <article class="water-report">
      <header class="water-report-header">
        <div class="water-report-title"><h1>Water supply and demand report</h1>
          <p>Municipality of Ginatilan · Generated ${date} · ${dataNote}</p></div>
        <div class="report-status ${sufficient ? "sufficient" : "deficit"}">Status: ${sufficient ? "Sufficient" : "Deficit"}</div>
      </header>
      ${reportControlsMarkup()}
      <section class="report-kpis" aria-label="Key water report metrics">
        <div class="report-kpi"><span class="report-kpi-label">Available supply</span><strong class="report-kpi-value">${num(d.supply)}</strong><span class="report-kpi-caption">L/day · ${reportState.sources.length} ${reportState.sources.length === 1 ? "source" : "sources"}</span></div>
        <div class="report-kpi"><span class="report-kpi-label">Estimated demand</span><strong class="report-kpi-value">${num(d.demand)}</strong><span class="report-kpi-caption">L/day</span></div>
        <div class="report-kpi"><span class="report-kpi-label">Daily balance</span><strong class="report-kpi-value ${d.balance >= 0 ? "report-positive" : "report-negative"}">${d.balance >= 0 ? "+" : "−"}${num(Math.abs(d.balance))}</strong><span class="report-kpi-caption">${d.balance >= 0 ? "L/day surplus" : "L/day deficit"}</span></div>
        <div class="report-kpi"><span class="report-kpi-label">Supply coverage</span><strong class="report-kpi-value">${d.coverage === null ? "N/A" : d.coverage.toFixed(1) + "%"}</strong><div class="coverage-track" role="progressbar" aria-label="Supply coverage" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${d.coverage === null ? 0 : Math.min(100, d.coverage).toFixed(1)}"><div class="coverage-fill" style="width:${d.coverage === null ? 0 : Math.min(100, d.coverage)}%"></div></div></div>
      </section>
      <section class="report-charts" aria-label="Water supply and demand charts">
        ${buildReportBarChart(d.supply, d.demand, d.projectedSupply, d.projectedDemand, scale)}
        ${buildReportDonutChart(breakdown, d.demand)}
      </section>
      <section class="report-summaries" aria-label="Demand and outlook summaries">
        <div class="report-summary"><span class="report-summary-label">Monthly demand (30 days)</span><strong class="report-summary-value">${num(d.monthly)} L</strong></div>
        <div class="report-summary"><span class="report-summary-label">Annual demand (365 days)</span><strong class="report-summary-value">${num(d.annual)} L</strong></div>
        <div class="report-summary ${d.projectedBalance >= 0 ? "positive" : "warning"}"><span class="report-summary-label">Year-10 outlook</span><strong class="report-summary-value">${d.projectedBalance >= 0 ? "+" : "−"}${num(Math.abs(d.projectedBalance))} L/day</strong></div>
      </section>
      <section class="report-findings"><h2>What changed / key findings</h2><ul>${findings.map(finding => `<li>${html(finding)}</li>`).join("")}</ul></section>
    </article>`;
  bindReportControls();
}

function buildReportBarChart(todaySupply, todayDemand, tenSupply, tenDemand, scale) {
  const left = 52, right = 540, top = 16, bottom = 210, height = bottom - top;
  let grid = "";
  let step = scale / 6;
  if (scale <= 300000) step = 50000;
  for (let value = 0; value <= scale + 0.001; value += step) {
    const y = bottom - value / scale * height;
    grid += `<line class="bar-grid" x1="${left}" y1="${y}" x2="${right}" y2="${y}"/><text class="bar-axis" x="${left - 8}" y="${y + 4}" text-anchor="end">${num(value)}</text>`;
  }
  const bar = (value, x) => {
    const barHeight = value / scale * height;
    return `<rect class="report-bar" x="${x}" y="${bottom - barHeight}" width="34" height="${barHeight}" rx="2"><title>${num(value)} L/day</title></rect>`;
  };
  return `<section class="report-card"><h2>Supply versus demand</h2><p class="report-card-subtitle">Current baseline and 10-year scenario (L/day)</p>
    <div class="report-chart-legend" aria-hidden="true"><span class="legend-item"><span class="legend-swatch" style="background:#2a7de1"></span>Supply</span><span class="legend-item"><span class="legend-swatch" style="background:#f4742f"></span>Demand</span></div>
    <svg class="report-svg" viewBox="0 0 560 250" role="img" aria-label="Grouped bar chart comparing supply and demand today and at year 10">${grid}
      <g fill="#2a7de1">${bar(todaySupply, 148)}${bar(tenSupply, 343)}</g><g fill="#f4742f">${bar(todayDemand, 190)}${bar(tenDemand, 385)}</g>
      <text class="bar-label" x="169" y="234" text-anchor="middle">Today</text><text class="bar-label" x="364" y="234" text-anchor="middle">Year 10</text></svg></section>`;
}

function buildReportDonutChart(breakdown, total) {
  const circumference = 2 * Math.PI * 65;
  let offset = 0, segments = "";
  breakdown.forEach(item => {
    const portion = total > 0 ? item.value / total : 0;
    const dash = portion * circumference;
    segments += `<circle class="report-donut-segment" cx="110" cy="110" r="65" fill="none" stroke="${item.color}" stroke-width="50" stroke-dasharray="${dash} ${circumference - dash}" stroke-dashoffset="${-offset}" transform="rotate(-90 110 110)"><title>${item.name}: ${num(item.value)} L/day (${(portion * 100).toFixed(1)}%)</title></circle>`;
    offset += dash;
  });
  const legend = breakdown.map(item => {
    const pct = total > 0 ? item.value / total * 100 : 0;
    return `<span class="legend-item"><span class="legend-swatch" style="background:${item.color}"></span>${item.name} ${pct.toFixed(0)}%</span>`;
  }).join("");
  return `<section class="report-card"><h2>Demand breakdown</h2><p class="report-card-subtitle">Share of ${num(total)} L/day</p><div class="report-chart-legend" aria-hidden="true">${legend}</div><div class="donut-wrap"><svg class="report-donut" viewBox="0 0 220 220" role="img" aria-label="Donut chart showing residential, commercial, and public demand shares">${segments}</svg></div></section>`;
}

function csvCell(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadReportCsv() {
  ensureReportState();
  const d = reportDerived();
  const now = new Date();
  const dateValue = now.toLocaleDateString("en-CA");
  const rows = [["Section", "Label", "Value", "Unit"]];
  rows.push(["Generated", "Generated date", dateValue, "date"]);
  rows.push(["Assumptions", "Population", reportState.population, "people"]);
  rows.push(["Assumptions", "Liters per person per day", reportState.litersPerPerson, "L/person/day"]);
  rows.push(["Assumptions", "Population growth", reportState.populationGrowth, "%/year"]);
  rows.push(["Assumptions", "Supply change", reportState.supplyChange, "%/year"]);
  rows.push(["Assumptions", "Commercial demand", reportState.commercial, "L/day"]);
  rows.push(["Assumptions", "Public facilities demand", reportState.public, "L/day"]);
  reportState.sources.forEach(source => rows.push(["Assumptions", `${source.name} supply`, source.value, "L/day"]));
  rows.push(["KPI", "Available supply", d.supply, "L/day"]);
  rows.push(["KPI", "Estimated demand", d.demand, "L/day"]);
  rows.push(["KPI", "Daily balance", d.balance, "L/day"]);
  rows.push(["KPI", "Supply coverage", d.coverage === null ? "N/A" : d.coverage.toFixed(1), d.coverage === null ? "" : "%"]);
  rows.push(["KPI", "Monthly demand", d.monthly, "L"]);
  rows.push(["KPI", "Annual demand", d.annual, "L"]);
  rows.push(["Chart", "Today supply", d.supply, "L/day"]);
  rows.push(["Chart", "Today demand", d.demand, "L/day"]);
  rows.push(["Chart", "Year 10 supply", d.projectedSupply, "L/day"]);
  rows.push(["Chart", "Year 10 demand", d.projectedDemand, "L/day"]);
  const breakdown = [
    ["Residential", d.residential],
    ["Commercial", reportState.commercial],
    ["Public", reportState.public]
  ];
  breakdown.forEach(([label, value]) => {
    const share = d.demand > 0 ? value / d.demand * 100 : 0;
    rows.push(["Demand breakdown", label, value, `L/day (${share.toFixed(1)}%)`]);
  });
  rows.push(["KPI", "Year 10 balance", d.projectedBalance, "L/day"]);

  const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `water-report-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
