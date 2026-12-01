"use strict";

function monitorTotal(rows, key) {
  return rows.reduce((total, row) => total + (row[key] === "" || row[key] === null || row[key] === undefined ? 0 : n(row[key])), 0);
}

function monitorRowTotal(row) {
  return MONITOR_PERIODS.reduce((total, period) => total + (row[period.key] === "" || row[period.key] === null || row[period.key] === undefined ? 0 : n(row[period.key])), 0);
}

function monitorBarangays() {
  return [...new Set([...monitorData.consumption.map(row => row.name), ...monitorData.consumers.map(row => row.name), ...monitorData.assignedSources.map(row => row.barangay)])];
}

function monitorTotalMismatch() {
  return MONITOR_PERIODS.filter(period => monitorTotal(monitorInitial.consumption, period.key) !== MONITOR_REPORTED_TOTALS[period.key]);
}

function renderMonitorModule() {
  const periodValue = document.getElementById("monitorYearFilter").value;
  document.getElementById("monitorYearFilter").innerHTML = `<option value="">All periods</option>${MONITOR_PERIODS.map(period => `<option value="${html(period.key)}">${html(period.label)}</option>`).join("")}`;
  document.getElementById("monitorYearFilter").value = periodValue;
  const selectedHistory = document.getElementById("monitorHistorySelect").value;
  const selectedSource = document.getElementById("monitorSourceHistorySelect").value;
  const selectedSourceFilter = document.getElementById("monitorSourceFilter").value;
  const names = monitorBarangays();
  const options = names.map(name => `<option value="${html(name)}">${html(name)}</option>`).join("");
  document.getElementById("monitorHistorySelect").innerHTML = `<option value="">Select barangay</option>${options}`;
  document.getElementById("monitorHistorySelect").value = selectedHistory;
  document.getElementById("monitorSourceHistorySelect").innerHTML = `<option value="">Select barangay</option>${options}`;
  document.getElementById("monitorSourceHistorySelect").value = selectedSource;
  document.getElementById("monitorSourceFilter").innerHTML = `<option value="">All barangays</option>${options}`;
  document.getElementById("monitorSourceFilter").value = selectedSourceFilter;
  document.querySelectorAll("[data-monitor-tab]").forEach(button => {
    const active = button.dataset.monitorTab === monitorTab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll("[data-monitor-panel]").forEach(panel => panel.classList.toggle("active", panel.dataset.monitorPanel === monitorTab));
  renderMonitorConsumption();
  renderMonitorConsumers();
  renderMonitorSources();
  renderMonitorReports();
}

function renderMonitorConsumption() {
  const query = document.getElementById("monitorConsumptionSearch").value.trim().toLocaleLowerCase();
  const year = document.getElementById("monitorYearFilter").value;
  const rows = monitorData.consumption.filter(row => {
    const matchesQuery = !query || `${row.name} ${row.remarks || ""}`.toLocaleLowerCase().includes(query);
    const hasPeriod = !year || (row[year] !== "" && row[year] !== null && row[year] !== undefined);
    return matchesQuery && hasPeriod;
  });
  document.getElementById("monitorConsumptionCount").textContent = `${rows.length} of ${monitorData.consumption.length} barangays shown · m³ (cb/m)`;
  document.getElementById("monitorConsumptionRows").innerHTML = rows.length ? rows.map(row => {
    const hasMissing = MONITOR_PERIODS.some(period => row[period.key] === "" || row[period.key] === null || row[period.key] === undefined);
    return `<tr><td><strong>${html(row.name)}</strong></td>${MONITOR_PERIODS.map(period => `<td class="monitor-number">${row[period.key] === "" || row[period.key] === null || row[period.key] === undefined ? '<span class="monitor-missing">Verify</span>' : num(row[period.key])}</td>`).join("")}<td class="monitor-number">${num(monitorRowTotal(row))}${hasMissing ? ' <span class="monitor-missing">Partial</span>' : ""}</td><td>${html(row.remarks || "—")}</td><td><div class="actions"><button class="icon-btn" data-monitor-edit="consumption" data-id="${html(row.id)}" aria-label="Edit ${html(row.name)}">✎</button><button class="icon-btn delete" data-monitor-delete="consumption" data-id="${html(row.id)}" aria-label="Delete ${html(row.name)}">×</button></div></td></tr>`;
  }).join("") : '<tr><td class="empty" colspan="8">No matching consumption records.</td></tr>';
  document.getElementById("monitorConsumptionTotals").innerHTML = `<tr><th>Calculated totals shown</th>${MONITOR_PERIODS.map(period => `<th class="monitor-number">${num(monitorTotal(rows, period.key))}</th>`).join("")}<th class="monitor-number">${num(rows.reduce((total, row) => total + monitorRowTotal(row), 0))}</th><th colspan="2">m³ (cb/m)</th></tr>`;
  const name = document.getElementById("monitorHistorySelect").value;
  const row = monitorData.consumption.find(item => item.name === name);
  document.getElementById("monitorHistory").innerHTML = row
    ? `<div class="monitor-history-row"><strong>${html(row.name)}</strong> · ${MONITOR_PERIODS.map(period => `${html(period.label)}: ${row[period.key] === "" || row[period.key] === null || row[period.key] === undefined ? '<span class="monitor-missing">Verify</span>' : `${num(row[period.key])} m³`}`).join(" · ")} · Total ${num(monitorRowTotal(row))} m³</div>`
    : '<div class="empty">Select a barangay to view its consumption history.</div>';
  renderMonitorDashboard();
  renderMonitorComparisonChart("monitorCompareChart");
}

function renderMonitorConsumers() {
  const query = document.getElementById("monitorConsumerSearch").value.trim().toLocaleLowerCase();
  const rows = monitorData.consumers.filter(row => !query || `${row.name} ${row.remarks || ""}`.toLocaleLowerCase().includes(query));
  document.getElementById("monitorConsumerRows").innerHTML = rows.length ? rows.map(row =>
    `<tr><td><strong>${html(row.name)}</strong></td><td class="monitor-number">${row.count === "" || row.count === null || row.count === undefined ? '<span class="monitor-missing">Verify</span>' : num(row.count)}</td><td>${html(row.date || "—")}</td><td>${html(row.remarks || "—")}</td><td><div class="actions"><button class="icon-btn" data-monitor-edit="consumers" data-id="${html(row.id)}" aria-label="Edit ${html(row.name)}">✎</button><button class="icon-btn delete" data-monitor-delete="consumers" data-id="${html(row.id)}" aria-label="Delete ${html(row.name)}">×</button></div></td></tr>`).join("") : '<tr><td class="empty" colspan="5">No matching consumer records.</td></tr>';
  document.getElementById("monitorConsumerTotals").innerHTML = `<tr><th>${query ? "Consumers shown" : "Total consumers"}</th><th class="monitor-number">${num(monitorTotal(rows, "count"))}</th><th colspan="3">As of September 2026</th></tr>`;
  document.getElementById("monitorConsumerMetrics").innerHTML = `<article class="card monitor-summary"><span>Total consumers</span><strong>${num(monitorTotal(monitorData.consumers, "count"))}</strong><small>As of September 2026</small></article><article class="card monitor-summary"><span>Barangay consumer records</span><strong>${monitorData.consumers.length}</strong><small>Per-barangay records</small></article>`;
}

function renderMonitorSources() {
  const query = document.getElementById("monitorSourceSearch").value.trim().toLocaleLowerCase();
  const barangay = document.getElementById("monitorSourceFilter").value;
  const rows = monitorData.assignedSources.filter(row =>
    (!barangay || row.barangay === barangay) &&
    (!query || `${row.barangay} ${row.name} ${row.type || ""} ${row.status || ""} ${row.remarks || ""}`.toLocaleLowerCase().includes(query)));
  document.getElementById("monitorSourceCount").textContent = `${rows.length} of ${monitorData.assignedSources.length} reference-listed sources`;
  document.getElementById("monitorSourceRows").innerHTML = rows.length ? rows.map(row =>
    `<tr><td><strong>${html(row.barangay)}</strong></td><td>${html(row.name)}</td><td>${html(row.type || "—")}</td><td>${html(row.status || "—")}</td><td>${html(row.remarks || "—")}</td><td><div class="actions"><button class="icon-btn" data-monitor-edit="assignedSources" data-id="${html(row.id)}" aria-label="Edit ${html(row.name)}">✎</button><button class="icon-btn delete" data-monitor-delete="assignedSources" data-id="${html(row.id)}" aria-label="Delete ${html(row.name)}">×</button></div></td></tr>`).join("")
    : `<tr><td class="empty" colspan="6">${barangay ? "No source is assigned to this barangay in the provided reference." : "No matching water source records."}</td></tr>`;
  const selected = document.getElementById("monitorSourceHistorySelect").value;
  const selectedRows = monitorData.assignedSources.filter(row => row.barangay === selected);
  document.getElementById("monitorSourceHistory").innerHTML = selected
    ? selectedRows.length ? `<div class="monitor-history-row"><strong>${html(selected)}</strong> · ${selectedRows.map(row => html(row.name)).join(", ")}</div>` : `<div class="monitor-history-row"><strong>${html(selected)}</strong>: no source assigned in the provided reference.</div>`
    : '<div class="empty">Select a barangay to view assigned water sources.</div>';
}

function renderMonitorComparisonChart(targetId) {
  const totalsByPeriod = MONITOR_PERIODS.map(period => monitorTotal(monitorData.consumption, period.key));
  const max = Math.max(1, ...totalsByPeriod);
  const bars = totalsByPeriod.map((value, index) => {
    const x = 65 + index * 125;
    const height = value / max * 138;
    return `<rect class="monitor-bar" x="${x}" y="${158 - height}" width="58" height="${height}" rx="4"/><text class="monitor-value" x="${x + 29}" y="${148 - height}" text-anchor="middle">${num(value)}</text><text x="${x + 29}" y="180" text-anchor="middle">${["2023", "2024", "2025", "Jan–Aug 2026"][index]}</text>`;
  }).join("");
  document.getElementById(targetId).innerHTML = `<svg viewBox="0 0 570 200" role="img" aria-label="Water consumption comparison across four recorded periods"><line x1="35" y1="158" x2="540" y2="158" stroke="#e6ecf3"/>${bars}</svg>`;
}

function renderMonitorReports() {
  const periodTotals = MONITOR_PERIODS.map(period => `<tr><td>${html(period.label)}</td><td class="monitor-number">${num(monitorTotal(monitorData.consumption, period.key))} m³ (cb/m)</td></tr>`).join("");
  document.getElementById("monitorReportPeriodTotals").innerHTML = periodTotals;
  document.getElementById("monitorReportConsumption").innerHTML = monitorData.consumption.map(row =>
    `<tr><td>${html(row.name)}</td>${MONITOR_PERIODS.map(period => `<td class="monitor-number">${row[period.key] === "" || row[period.key] === null || row[period.key] === undefined ? "Verify" : num(row[period.key])}</td>`).join("")}<td class="monitor-number">${num(monitorRowTotal(row))}</td><td>${html(row.remarks || "—")}</td></tr>`).join("");
  document.getElementById("monitorReportConsumers").innerHTML = monitorData.consumers.map(row =>
    `<tr><td>${html(row.name)}</td><td class="monitor-number">${row.count === "" || row.count === null || row.count === undefined ? "Verify" : num(row.count)}</td><td>${html(row.date || "—")}</td><td>${html(row.remarks || "—")}</td></tr>`).join("");
  document.getElementById("monitorReportSources").innerHTML = monitorData.assignedSources.map(row =>
    `<tr><td>${html(row.barangay)}</td><td>${html(row.name)}</td><td>${html(row.type || "—")}</td><td>${html(row.status || "—")}</td><td>${html(row.remarks || "—")}</td></tr>`).join("");
  const mismatch = monitorTotalMismatch();
  document.getElementById("monitorReportDataNotice").textContent = mismatch.length
    ? `Verification needed: the provided sheet's printed ${mismatch.map(period => `${period.label} total of ${num(MONITOR_REPORTED_TOTALS[period.key])}`).join(", ")} does not match the sum of its listed barangay values. The report totals above are recalculated from those individual records.`
    : "Calculated totals match the totals printed in the provided reference sheet.";
}

function monitorField(label, name, value, type, attributes, full) {
  const id = `monitor-field-${name}`;
  const input = type === "textarea"
    ? `<textarea id="${id}" name="${name}">${html(value || "")}</textarea>`
    : `<input id="${id}" name="${name}" type="${type || "text"}" value="${html(value ?? "")}" ${attributes || ""}>`;
  return `<div class="field${full ? " full" : ""}"><label for="${id}">${html(label)}</label>${input}</div>`;
}

function openMonitorModal(type, id) {
  const collection = monitorData[type];
  const record = collection.find(item => item.id === id);
  monitorEditing = { type, id: id || "" };
  const title = type === "consumption" ? "consumption record" : type === "consumers" ? "consumer record" : "assigned water source";
  document.getElementById("monitorModalTitle").textContent = `${record ? "Edit" : "Add"} ${title}`;
  document.getElementById("monitorModalSub").textContent = type === "assignedSources"
    ? "Preserve the exact barangay assignment; only enter provided details."
    : "Enter verified information. Leave missing values blank.";
  let fields;
  if (type === "consumption") {
    fields = `<div class="form-grid">${monitorField("Barangay name", "name", record?.name || "", "text", "required")}${MONITOR_PERIODS.map(period => monitorField(`${period.label} consumption (m³ / cb/m)`, period.key, record?.[period.key] ?? "", "number", 'min="0" step="any"')).join("")}${monitorField("Remarks", "remarks", record?.remarks || "", "textarea", "", true)}</div>`;
  } else if (type === "consumers") {
    fields = `<div class="form-grid">${monitorField("Barangay name", "name", record?.name || "", "text", "required")}${monitorField("Number of consumers", "count", record?.count ?? "", "number", 'min="0" step="1"')}${monitorField("Reference date", "date", record?.date || "As of September 2026")}${monitorField("Remarks", "remarks", record?.remarks || "", "textarea", "", true)}</div>`;
  } else {
    const names = monitorBarangays();
    const locked = record ? "readonly" : "";
    fields = `<datalist id="monitorBarangayOptions">${names.map(name => `<option value="${html(name)}"></option>`).join("")}</datalist><div class="form-grid">${monitorField("Barangay name", "barangay", record?.barangay || "", "text", `${locked} list="monitorBarangayOptions" required`)}${monitorField("Water source name", "name", record?.name || "", "text", "required")}${monitorField("Type of water source (if provided)", "type", record?.type || "")}${monitorField("Status (if provided)", "status", record?.status || "")}${monitorField("Remarks", "remarks", record?.remarks || "", "textarea", "", true)}</div>`;
  }
  document.getElementById("monitorModalFields").innerHTML = fields;
  document.getElementById("monitorModalBackdrop").classList.add("open");
  setTimeout(() => document.querySelector("#monitorModalFields input")?.focus(), 0);
}

function closeMonitorModal() {
  document.getElementById("monitorModalBackdrop").classList.remove("open");
  document.getElementById("monitorRecordForm").reset();
  monitorEditing = { type: "", id: "" };
}

function monitorFormNumber(data, key, whole) {
  const raw = String(data.get(key) || "").trim();
  if (!raw) return "";
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || (whole && !Number.isInteger(value))) {
    throw new Error(`${key} must be a non-negative ${whole ? "whole number" : "number"}, or blank if not provided.`);
  }
  return value;
}

function saveMonitorForm(event) {
  event.preventDefault();
  const { type, id } = monitorEditing;
  const data = new FormData(event.currentTarget);
  const value = key => String(data.get(key) || "").trim();
  const collection = monitorData[type];
  const existing = collection.find(item => item.id === id);
  const name = value("name");
  try {
    let record;
    if (type === "consumption") {
      if (!name) throw new Error("Enter a barangay name.");
      if (collection.some(item => item.id !== id && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error("A consumption record for this barangay already exists.");
      record = { id: id || `mc-${Date.now()}-${monitorData.nextId++}`, name, remarks: value("remarks") };
      MONITOR_PERIODS.forEach(period => { record[period.key] = monitorFormNumber(data, period.key, false); });
    } else if (type === "consumers") {
      if (!name) throw new Error("Enter a barangay name.");
      if (collection.some(item => item.id !== id && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error("A consumer record for this barangay already exists.");
      record = { id: id || `mu-${Date.now()}-${monitorData.nextId++}`, name, count: monitorFormNumber(data, "count", true), date: value("date"), remarks: value("remarks") };
    } else {
      const barangay = value("barangay");
      if (!barangay || !name) throw new Error("Enter both the barangay and water source name.");
      if (collection.some(item => item.id !== id && item.barangay.toLocaleLowerCase() === barangay.toLocaleLowerCase() && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error("This water source is already listed under that barangay.");
      record = { id: id || `ms-${Date.now()}-${monitorData.nextId++}`, barangay, name, type: value("type"), status: value("status"), remarks: value("remarks") };
    }
    const previous = copy(monitorData);
    if (id) collection[collection.findIndex(item => item.id === id)] = record;
    else collection.push(record);
    if (!saveMonitorData()) { monitorData = previous; return; }
    closeMonitorModal();
    renderMonitorDashboard();
    renderMonitorModule();
    toast(existing ? "Barangay record updated." : "Barangay record added.");
  } catch (error) {
    toast(error.message);
  }
}

function deleteMonitorRecord(type, id) {
  const record = monitorData[type].find(item => item.id === id);
  if (!record) return;
  const name = record.name || `${record.barangay} source`;
  if (!confirm(`Delete "${name}" from the barangay monitoring records?`)) return;
  const previous = copy(monitorData);
  monitorData[type] = monitorData[type].filter(item => item.id !== id);
  if (!saveMonitorData()) { monitorData = previous; return; }
  renderMonitorDashboard();
  renderMonitorModule();
  toast("Barangay record deleted.");
}

function monitorCsvCell(value) { return `"${String(value ?? "").replace(/"/g, '""')}"`; }

function monitorCsvRows(type) {
  if (type === "consumption") return [
    ["Barangay Name", ...MONITOR_PERIODS.map(period => `${period.label} (m³ / cb/m)`), "Total Consumption (m³)", "Remarks"],
    ...monitorData.consumption.map(row => [row.name, ...MONITOR_PERIODS.map(period => row[period.key]), monitorRowTotal(row), row.remarks])
  ];
  if (type === "consumers") return [
    ["Barangay Name", "Number of Consumers", "Reference Date", "Remarks"],
    ...monitorData.consumers.map(row => [row.name, row.count, row.date, row.remarks])
  ];
  return [
    ["Barangay Name", "Water Source Name", "Type", "Status", "Remarks"],
    ...monitorData.assignedSources.map(row => [row.barangay, row.name, row.type, row.status, row.remarks])
  ];
}

function exportMonitorCsv(type) {
  const rows = monitorCsvRows(type);
  download(`ginatilan-${type}-records.csv`, "\uFEFF" + rows.map(row => row.map(monitorCsvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
}

function exportAllMonitorCsv() {
  const sections = [
    ["WATER CONSUMPTION RECORDS", ...monitorCsvRows("consumption")],
    ["CONSUMERS AS OF SEPTEMBER 2026", ...monitorCsvRows("consumers")],
    ["ASSIGNED WATER SOURCES", ...monitorCsvRows("assignedSources")]
  ];
  const contents = sections.map(section => section.map(row => row.map(monitorCsvCell).join(",")).join("\r\n")).join("\r\n\r\n");
  download("ginatilan-barangay-monitoring.csv", "\uFEFF" + contents, "text/csv;charset=utf-8");
}

function monitorXmlEscape(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character]);
}

      function monitorExcelSheet(name, rows) {
        const content = rows.map(row => `<Row>${row.map(value => {
          const type = typeof value === "number" && Number.isFinite(value) ? "Number" : "String";
          return `<Cell><Data ss:Type="${type}">${monitorXmlEscape(value)}</Data></Cell>`;
        }).join("")}</Row>`).join("");
        return `<Worksheet ss:Name="${monitorXmlEscape(name)}"><Table>${content}</Table></Worksheet>`;
      }

function exportMonitorExcel() {
  const sheets = [
    monitorExcelSheet("Consumption", monitorCsvRows("consumption")),
    monitorExcelSheet("Consumers", monitorCsvRows("consumers")),
    monitorExcelSheet("Water Sources", monitorCsvRows("assignedSources"))
  ].join("");
  const workbook = `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">${sheets}</Workbook>`;
  download("ginatilan-barangay-monitoring.xls", workbook, "application/vnd.ms-excel;charset=utf-8");
}
