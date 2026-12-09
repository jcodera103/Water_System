"use strict";

function renderReports() {
  const t = totals(), rows = forecastRows(), ten = rows[2];
  const sim = lastSimulation || {
    label: "Current baseline",
    supply: t.supply,
    households: t.households,
    population: t.population,
    residential: t.residential,
    other: t.other,
    demand: t.demand,
    balance: t.balance,
    status: t.status,
    coverage: t.demand > 0 ? t.supply / t.demand * 100 : 100
  };
  const advice = t.status === "shortage"
    ? "Verify production and consumption inputs, review distribution losses, prioritize essential services, and evaluate conservation measures or additional verified supply."
    : t.status === "low"
      ? "Monitor seasonal source performance, validate consumption assumptions, and prepare conservation measures for reduced-supply periods."
      : "Continue validating source reliability and demand records; test reduced-supply and higher-growth scenarios for contingency planning.";
  const date = new Date().toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
  document.getElementById("reportBody").innerHTML = `<div class="report-summary"><div class="report-box"><span>Available daily supply</span><strong>${num(t.supply)} L/day</strong></div><div class="report-box"><span>Estimated daily demand</span><strong>${num(t.demand)} L/day</strong></div><div class="report-box"><span>Current modeled status</span><strong style="color:${t.status === "shortage" ? "var(--red)" : t.status === "low" ? "var(--orange)" : "var(--green)"}">${labelStatus(t.status)}</strong></div></div><section class="panel"><div class="panel-head"><div><h2 class="panel-title">Water supply and demand report</h2><p class="panel-sub">Generated ${date}</p></div></div><div class="report-copy"><p><strong>Data classification:</strong> ${state.sample ? "Illustrative sample data; not verified municipal statistics." : "User-entered data; not independently verified."} This summary describes the current model assumptions.</p><h3>Daily water supply and demand</h3><p>Available supply is ${num(t.supply)} L/day across ${state.sources.length} source records. Total estimated demand is ${num(t.demand)} L/day: ${num(t.residential)} residential, ${num(state.commercial)} commercial, and ${num(state.public)} public-facility demand. Daily balance is <strong>${balanceText(t.balance)} L/day</strong>.</p><h3>Monthly and annual consumption estimates</h3><p>At a constant daily-demand assumption, 30-day demand is <strong>${num(t.demand * 30)} liters</strong>; 365-day demand is <strong>${num(t.demand * 365)} liters</strong>. These are extrapolated estimates, not observed monthly or annual consumption records.</p><h3>Simulation results · ${html(sim.label)}</h3><p>Scenario inputs: ${num(sim.households)} households, ${num(sim.population)} residents, and ${num(sim.supply)} L/day available supply. Estimated demand is ${num(sim.demand)} L/day (${num(sim.residential)} residential + ${num(sim.other)} other); balance is <strong>${balanceText(sim.balance)} L/day</strong> with <strong>${labelStatus(sim.status)}</strong> status and ${sim.coverage.toFixed(1)}% supply coverage.</p><h3>Shortage analysis and forecast</h3><p>Current modeled status is <strong>${labelStatus(t.status)}</strong> using a ${num(state.threshold)}% low-supply buffer. The 10-year scenario estimates ${num(ten.demand)} L/day demand and ${num(ten.supply)} L/day supply; balance ${balanceText(ten.balance)} L/day.</p><h3>Planning recommendations</h3><p>${advice}</p><p>Replace sample assumptions with verified production, household/population, metering, and facility data before decisions. The model does not account for treatment losses, network leakage, storage dynamics, or daily seasonality.</p></div></section>`;
}

function reportSection(title, headers, rows) {
  return { title, headers, rows };
}

function buildReportSnapshot() {
  const t = totals();
  const sim = lastSimulation || {
    label: "Current baseline",
    supply: t.supply,
    households: t.households,
    population: t.population,
    residential: t.residential,
    other: t.other,
    demand: t.demand,
    balance: t.balance,
    status: t.status,
    coverage: t.demand > 0 ? t.supply / t.demand * 100 : 100
  };
  const generated = new Date().toLocaleString("en-PH");
  const advice = t.status === "shortage"
    ? "Verify production and consumption inputs, review distribution losses, prioritize essential services, and evaluate conservation measures or additional verified supply."
    : t.status === "low"
      ? "Monitor seasonal source performance, validate consumption assumptions, and prepare conservation measures for reduced-supply periods."
      : "Continue validating source reliability and demand records; test reduced-supply and higher-growth scenarios for contingency planning.";
  const sourceTotals = state.sources.reduce((total, source) => ({
    production: total.production + n(source.production),
    available: total.available + n(source.available),
    storage: total.storage + n(source.storage),
    distribution: total.distribution + n(source.distribution)
  }), { production: 0, available: 0, storage: 0, distribution: 0 });
  const areaTotals = state.areas.reduce((total, area) => ({
    households: total.households + n(area.households),
    population: total.population + n(area.population)
  }), { households: 0, population: 0 });
  const consumptionTotals = MONITOR_PERIODS.map(period =>
    monitorData.consumption.reduce((total, record) => total + (record[period.key] === "" || record[period.key] == null ? 0 : n(record[period.key])), 0));
  const consumptionRows = monitorData.consumption.map(record => {
    const values = MONITOR_PERIODS.map(period => record[period.key]);
    const total = values.reduce((sum, value) => sum + (value === "" || value == null ? 0 : n(value)), 0);
    return [record.name, ...values, total, record.remarks];
  });
  consumptionRows.push(["Calculated totals shown", ...consumptionTotals, consumptionTotals.reduce((sum, value) => sum + value, 0), ""]);
  const sections = [
    reportSection("Report Summary", ["Metric", "Value"], [
      ["Data classification", state.sample ? "Illustrative sample data; not verified municipal statistics." : "User-entered data; not independently verified."],
      ["Available supply (L/day)", t.supply],
      ["Source records", state.sources.length],
      ["Residential demand (L/day)", t.residential],
      ["Commercial demand estimate (L/day)", state.commercial],
      ["Public facility demand estimate (L/day)", state.public],
      ["Total demand (L/day)", t.demand],
      ["Daily balance (L/day)", t.balance],
      ["Supply status", labelStatus(t.status)],
      ["Households", t.households],
      ["Population", t.population],
      ["Average use (L/person/day)", state.perPerson],
      ["Monthly demand estimate (30 days)", t.demand * 30],
      ["Annual demand estimate (365 days)", t.demand * 365],
      ["Low-supply buffer (%)", state.threshold],
      ["Planning recommendations", advice],
      ["Limitations", "Modeled estimates do not account for treatment losses, network leakage, storage dynamics, or daily seasonality."]
    ]),
    reportSection("Simulation Results", ["Metric", "Value"], [
      ["Scenario", sim.label],
      ["Households", sim.households],
      ["Population", sim.population],
      ["Available supply (L/day)", sim.supply],
      ["Residential demand (L/day)", sim.residential],
      ["Other demand (L/day)", sim.other],
      ["Total demand (L/day)", sim.demand],
      ["Balance (L/day)", sim.balance],
      ["Supply status", labelStatus(sim.status)],
      ["Supply coverage (%)", sim.coverage]
    ]),
    reportSection("Forecast", ["Horizon (years)", "Estimated population", "Estimated demand (L/day)", "Estimated supply (L/day)", "Balance (L/day)", "Status"],
      forecastRows().map(row => [row.years, Math.round(row.population), Math.round(row.demand), Math.round(row.supply), Math.round(row.balance), labelStatus(row.status)])),
    reportSection("Water Source Records", ["Source", "Type", "Production (L/day)", "Available (L/day)", "Storage (m³)", "Distribution (L/day)", "Location", "Latitude", "Longitude", "Served barangay"],
      [...state.sources.map(source => [source.name, source.type, source.production, source.available, source.storage, source.distribution, source.location, source.latitude, source.longitude, source.barangay]),
        ["TOTAL", "", sourceTotals.production, sourceTotals.available, sourceTotals.storage, sourceTotals.distribution, "", "", "", ""]]),
    reportSection("Population by Area", ["Area / barangay", "Households", "Residents"],
      [...state.areas.map(area => [area.name, area.households, area.population]),
        ["TOTAL", areaTotals.households, areaTotals.population]]),
    reportSection("Barangay Records", ["Barangay", "Type", "Latitude", "Longitude"],
      (state.barangays || []).map(barangay => [barangay.name, barangay.type, barangay.lat, barangay.lon])),
    reportSection("Schools", ["School", "Barangay", "Remarks"],
      (state.schools || []).map(record => [record.name, record.barangay, record.remarks])),
    reportSection("Water Consumption Records", ["Barangay", ...MONITOR_PERIODS.map(period => `${period.label} consumption (m³ / cb/m)`), "Total consumption (m³)", "Remarks"],
      consumptionRows),
    reportSection("Consumer Records", ["Barangay", "Number of consumers", "Reference date", "Remarks"], [
      ...monitorData.consumers.map(record => [record.name, record.count, record.date, record.remarks]),
      ["Total consumers", monitorData.consumers.reduce((sum, record) => sum + (record.count === "" || record.count == null ? 0 : n(record.count)), 0), "As of September 2026", ""]
    ]),
    reportSection("Assigned Water Sources", ["Barangay", "Water source", "Type", "Status", "Remarks"],
      [...monitorData.assignedSources.map(record => [record.barangay, record.name, record.type, record.status, record.remarks]),
        ["Total assigned source records", monitorData.assignedSources.length, "", "", ""]])
  ];

  const extraRecords = [
    ["Monitoring Schools", "schools"],
    ["Barangay Halls and Venues", "barangayHalls"],
    ["Commercial Establishments", "commercial"]
  ];
  extraRecords.forEach(([title, key]) => {
    if (Array.isArray(monitorData[key])) {
      sections.push(reportSection(title, ["Name", "Barangay", "Remarks"],
        monitorData[key].map(record => [record.name, record.barangay, record.remarks])));
    }
  });

  return { title: "Ginatilan Water Supply and Demand Report", generated, sections };
}

function requestReportFile(fileFormat, serializedReport) {
  const frameName = `report-download-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const frame = document.createElement("iframe");
  frame.name = frameName;
  frame.title = `${fileFormat.toUpperCase()} report download`;
  frame.hidden = true;
  frame.setAttribute("aria-hidden", "true");
  frame.addEventListener("load", () => {
    const responseText = frame.contentDocument?.body?.innerText?.trim();
    if (!responseText) return;
    let message = responseText;
    try {
      const payload = JSON.parse(responseText);
      message = typeof payload.detail === "string" ? payload.detail : JSON.stringify(payload.detail || payload);
    } catch {
      // Non-JSON error pages can still be surfaced as text.
    }
    console.error(`Could not download the ${fileFormat.toUpperCase()} report.`, message);
    toast(`Could not download ${fileFormat.toUpperCase()} report: ${message}`);
  });
  document.body.appendChild(frame);

  const form = document.createElement("form");
  form.method = "POST";
  form.action = `/api/reports/export/${fileFormat}`;
  form.target = frameName;
  form.hidden = true;
  const input = document.createElement("input");
  input.type = "hidden";
  input.name = "report";
  input.value = serializedReport;
  form.appendChild(input);
  document.body.appendChild(form);
  form.submit();
  window.setTimeout(() => form.remove(), 5000);
  window.setTimeout(() => frame.remove(), 120000);
}

function downloadReportFiles() {
  try {
    const serializedReport = JSON.stringify(buildReportSnapshot());
    ["docx", "xlsx", "pdf", "csv"].forEach(fileFormat => requestReportFile(fileFormat, serializedReport));
    toast("Generating and downloading Word, Excel, PDF, and CSV reports...");
  } catch (error) {
    console.error("Could not start report downloads.", error);
    toast(`Could not start report downloads: ${error.message}`);
  }
}
