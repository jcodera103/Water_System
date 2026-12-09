"use strict";

document.querySelectorAll(".nav-btn").forEach(button => button.addEventListener("click", () => setView(button.dataset.view)));

document.querySelectorAll("[data-goto]").forEach(button => button.addEventListener("click", () => setView(button.dataset.goto)));

document.getElementById("menuBtn").addEventListener("click", () => {
  document.getElementById("sidebar").classList.toggle("open");
  document.getElementById("scrim").classList.toggle("open");
});

document.getElementById("scrim").addEventListener("click", closeSidebar);

document.getElementById("addSource").addEventListener("click", () => openModal("source"));

document.getElementById("addArea").addEventListener("click", () => openModal("area"));
document.getElementById("addSchool").addEventListener("click", () => openModal("school"));
document.getElementById("addBarangay").addEventListener("click", () => openModal("barangay"));
[["importSources", "importSourcesFile", importSourcesCsv], ["importAreas", "importAreasFile", importAreasCsv], ["importData", "importFile", importBackup]].forEach(([buttonId, inputId, handler]) => {
  document.getElementById(buttonId).addEventListener("click", () => document.getElementById(inputId).click());
  document.getElementById(inputId).addEventListener("change", event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (file) handler(file);
  });
});

document.getElementById("modalClose").addEventListener("click", closeModal);

document.getElementById("modalCancel").addEventListener("click", closeModal);

document.getElementById("modalBackdrop").addEventListener("click", event => { if (event.target.id === "modalBackdrop") closeModal(); });

document.getElementById("recordForm").addEventListener("submit", event => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const name = String(data.get("name") || "").trim();
  if (!name) return toast("A record name is required.");
  const read = key => Number(data.get(key));
  if (modalType === "school" || modalType === "barangay") {
    const same = (a, b) => String(a).trim().toLocaleLowerCase() === String(b).trim().toLocaleLowerCase();
    let record;
    if (modalType === "school") {
      if (state.schools.some(item => item.id !== editId && same(item.name, name))) return toast("This school is already listed.");
      record = { id: editId || `sc-${Date.now()}`, name };
      state.schools = editId ? state.schools.map(item => item.id === editId ? record : item) : [...state.schools, record];
    } else {
      const latitude = Number(data.get("latitude")), longitude = Number(data.get("longitude"));
      if (data.get("latitude") === "" || data.get("longitude") === "" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return toast("Enter valid decimal-degree latitude and longitude.");
      if (state.barangays.some(item => item.id !== editId && same(item.name, name))) return toast("This barangay is already listed.");
      const current = state.barangays.find(item => item.id === editId);
      record = { id: editId || `b-${Date.now()}`, name, type: String(data.get("type")), lat: latitude, lon: longitude, osmId: current?.osmId };
      state.barangays = editId ? state.barangays.map(item => item.id === editId ? record : item) : [...state.barangays, record];
    }
    const editingRecord = Boolean(editId);
    closeModal();
    if (touchData()) toast(editingRecord ? "Record updated." : "Record added.");
    return;
  }
  const fields = modalType === "source"
    ? [["production", 1000000000, false], ["available", 1000000000, false], ["storage", 1000000000, false], ["distribution", 1000000000, false]]
    : [["households", 10000000, true], ["population", 100000000, true]];
  for (const [key, maximum, whole] of fields) {
    const value = read(key);
    if (!Number.isFinite(value) || value < 0 || value > maximum || (whole && !Number.isInteger(value))) return toast(`Enter a valid ${whole ? "whole-number " : ""}${key} within the allowed range.`);
  }
  const latitude = data.get("latitude") === "" ? "" : Number(data.get("latitude"));
  const longitude = data.get("longitude") === "" ? "" : Number(data.get("longitude"));
  if (modalType === "source" && ((latitude === "" && longitude !== "") || (latitude !== "" && longitude === "") ||
    (latitude !== "" && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) ||
    (longitude !== "" && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)))) {
    return toast("Enter both valid decimal-degree coordinates, or leave both blank.");
  }
  let record;
  if (modalType === "source") {
    record = { id: editId || `s-${Date.now()}`, name, type: String(data.get("type")), production: read("production"), available: read("available"), storage: read("storage"), distribution: read("distribution"), location: String(data.get("location") || "").trim(), latitude, longitude, barangay: String(data.get("barangay") || "").trim() };
    state.sources = editId ? state.sources.map(item => item.id === editId ? record : item) : [...state.sources, record];
  } else {
    record = { id: editId || `a-${Date.now()}`, name, households: read("households"), population: read("population") };
    state.areas = editId ? state.areas.map(item => item.id === editId ? record : item) : [...state.areas, record];
  }
  const editing = Boolean(editId);
  closeModal();
  if (touchData()) toast(editing ? "Record updated." : "Record added.");
});

document.addEventListener("click", event => {
  const target = event.target;
  const editSource = target.closest("[data-edit-source]");
  const deleteSource = target.closest("[data-delete-source]");
  const editArea = target.closest("[data-edit-area]");
  const deleteArea = target.closest("[data-delete-area]");
  const editSchool = target.closest("[data-edit-school]");
  const deleteSchool = target.closest("[data-delete-school]");
  const editBarangay = target.closest("[data-edit-barangay]");
  const deleteBarangay = target.closest("[data-delete-barangay]");
  if (editSchool) openModal("school", editSchool.dataset.editSchool);
  if (deleteSchool) {
    const record = state.schools.find(item => item.id === deleteSchool.dataset.deleteSchool);
    if (record && confirm(`Delete "${record.name}"?`)) {
      state.schools = state.schools.filter(item => item.id !== record.id);
      if (touchData()) toast("School deleted.");
    }
  }
  if (editBarangay) openModal("barangay", editBarangay.dataset.editBarangay);
  if (deleteBarangay) {
    const record = state.barangays.find(item => item.id === deleteBarangay.dataset.deleteBarangay);
    if (record && confirm(`Delete "${record.name}" from the barangay list? Other records are not changed.`)) {
      state.barangays = state.barangays.filter(item => item.id !== record.id);
      if (touchData()) toast("Barangay deleted.");
    }
  }
  if (editSource) openModal("source", editSource.dataset.editSource);
  if (deleteSource) {
    const record = state.sources.find(item => item.id === deleteSource.dataset.deleteSource);
    if (record && confirm(`Delete "${record.name}"?`)) {
      state.sources = state.sources.filter(item => item.id !== record.id);
      if (touchData()) toast("Water source deleted.");
    }
  }
  if (editArea) openModal("area", editArea.dataset.editArea);
  if (deleteArea) {
    const record = state.areas.find(item => item.id === deleteArea.dataset.deleteArea);
    if (record && confirm(`Delete "${record.name}"?`)) {
      state.areas = state.areas.filter(item => item.id !== record.id);
      if (touchData()) toast("Area record deleted.");
    }
  }
});

document.getElementById("saveOtherDemand").addEventListener("click", () => {
  const inputs = ["commercial", "publicDemand"].map(id => document.getElementById(id));
  const values = inputs.map(input => Number(input.value));
  if (inputs.some((input, i) => input.value.trim() === "" || !Number.isFinite(values[i]) || values[i] < 0 || values[i] > 100000000)) return toast("Enter non-negative other-demand values within the displayed limits.");
  [state.commercial, state.public] = values;
  if (touchData()) toast("Other demand assumptions saved.");
});

["simSupply", "simPopulation", "simPerPerson", "simOther"].forEach(id => document.getElementById(id).addEventListener("input", () => {
  simulationLabel = "Custom scenario";
  updateSimulation();
}));

document.getElementById("simHouseholds").addEventListener("input", () => {
  simulationLabel = "Custom scenario";
  const input = document.getElementById("simHouseholds");
  const households = Number(input.value);
  const t = totals();
  if (input.value.trim() !== "" && Number.isInteger(households) && households >= 0 && households <= Number(input.max)) {
    const averageSize = t.households > 0 ? t.population / t.households : 0;
    document.getElementById("simPopulation").value = Math.round(households * averageSize);
  }
  updateSimulation();
});

document.querySelectorAll(".scenario").forEach(button => button.addEventListener("click", () => {
  const t = totals(), key = button.dataset.scenario;
  const scenarios = {
    normal: [t.supply, t.households, t.population, state.perPerson, t.other],
    drought: [t.supply * .65, t.households, t.population, state.perPerson, t.other],
    growth: [t.supply, t.households * 1.2, t.population * 1.2, state.perPerson, t.other],
    combined: [t.supply * .65, t.households * 1.2, t.population * 1.2, state.perPerson * 1.05, t.other]
  };
  simulationLabel = button.textContent.trim();
  scenarios[key].forEach((value, i) => document.getElementById(["simSupply", "simHouseholds", "simPopulation", "simPerPerson", "simOther"][i]).value = Math.round(value));
  document.querySelectorAll(".scenario").forEach(item => item.classList.toggle("active", item === button));
  updateSimulation();
}));

document.getElementById("saveForecast").addEventListener("click", () => {
  const inputs = ["popGrowth", "useGrowth", "supplyChange"].map(id => document.getElementById(id));
  const values = inputs.map(input => Number(input.value));
  if (inputs.some((input, i) => input.value.trim() === "" || !Number.isFinite(values[i]) || values[i] < -50 || values[i] > 100)) return toast("Forecast rates must be between −50% and 100%.");
  [state.popGrowth, state.useGrowth, state.supplyChange] = values;
  if (touchData()) toast("Forecast assumptions updated.");
});

document.getElementById("saveThreshold").addEventListener("click", () => {
  const input = document.getElementById("threshold"), value = Number(input.value);
  if (input.value.trim() === "" || !Number.isFinite(value) || value < 0 || value > 500) return toast("Threshold must be between 0% and 500%.");
  state.threshold = value;
  if (touchData()) toast("Low-supply threshold saved.");
});

document.getElementById("savePerPerson").addEventListener("click", () => {
  const input = document.getElementById("perPerson"), value = Number(input.value);
  if (input.value.trim() === "" || !Number.isFinite(value) || value < 0 || value > 2000) return toast("Daily consumption must be between 0 and 2,000 liters per person.");
  state.perPerson = value;
  if (touchData()) toast("Consumption assumption saved.");
});

document.getElementById("exportSources").addEventListener("click", exportSourceCsv);

document.getElementById("exportAreas").addEventListener("click", exportAreaCsv);

document.getElementById("downloadReport").addEventListener("click", downloadReportFiles);

document.getElementById("printReport").addEventListener("click", () => window.print());

document.getElementById("backupData").addEventListener("click", () => download("ginatilan-water-data-backup.json", JSON.stringify({ ...state, monitor: monitorData, exportedAt: new Date().toISOString() }, null, 2), "application/json"));

document.getElementById("resetData").addEventListener("click", () => {
  if (!confirm("Restore the original illustrative values? All edits saved in this browser will be replaced.")) return;
  state = copy(initial); simulationLabel = "Current baseline"; lastSimulation = null;
  syncBarangays();
  const saved = save();
  renderAll();
  if (saved) toast("Illustrative demo data restored.");
});

const monitorViewElement = document.getElementById("view-monitoring");

monitorViewElement.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.monitorTab) {
    monitorTab = button.dataset.monitorTab;
    renderMonitorModule();
  } else if (button.dataset.monitorAdd) {
    openMonitorModal(button.dataset.monitorAdd);
  } else if (button.dataset.monitorEdit) {
    openMonitorModal(button.dataset.monitorEdit, button.dataset.id);
  } else if (button.dataset.monitorDelete) {
    deleteMonitorRecord(button.dataset.monitorDelete, button.dataset.id);
  } else if (button.dataset.monitorExport) {
    exportMonitorCsv(button.dataset.monitorExport);
  }
});

document.getElementById("monitorConsumptionSearch").addEventListener("input", renderMonitorConsumption);

document.getElementById("monitorYearFilter").addEventListener("change", renderMonitorConsumption);

document.getElementById("monitorHistorySelect").addEventListener("change", renderMonitorConsumption);

document.getElementById("monitorConsumerSearch").addEventListener("input", renderMonitorConsumers);

document.getElementById("monitorSourceSearch").addEventListener("input", renderMonitorSources);

document.getElementById("monitorSourceFilter").addEventListener("change", renderMonitorSources);

document.getElementById("monitorSourceHistorySelect").addEventListener("change", renderMonitorSources);

document.getElementById("monitorDashboardPeriod").addEventListener("change", renderMonitorDashboard);

document.getElementById("monitorModalClose").addEventListener("click", closeMonitorModal);

document.getElementById("monitorModalCancel").addEventListener("click", closeMonitorModal);

document.getElementById("monitorModalBackdrop").addEventListener("click", event => {
  if (event.target.id === "monitorModalBackdrop") closeMonitorModal();
});

document.getElementById("monitorRecordForm").addEventListener("submit", saveMonitorForm);

document.getElementById("monitorPrint").addEventListener("click", () => window.print());

document.getElementById("monitorExportAllCsv").addEventListener("click", exportAllMonitorCsv);

document.getElementById("monitorExportExcel").addEventListener("click", exportMonitorExcel);

syncBarangays();
renderDashboard();

document.getElementById("dataLabel").textContent = state.sample ? "Illustrative sample data" : "User-entered data";
