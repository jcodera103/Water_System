"use strict";

function renderSettings() {
  document.getElementById("threshold").value = n(state.threshold);
  document.getElementById("perPerson").value = n(state.perPerson);
  document.getElementById("thresholdHint").textContent = `A ${num(state.threshold)}% buffer classifies supply up to ${num(100 + n(state.threshold))}% of demand as low.`;
}

async function importBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (error) { return toast("That file is not valid JSON."); }
  if (!data || !Array.isArray(data.sources) || !Array.isArray(data.areas)) return toast("This does not look like a backup from this app.");
  if (!confirm("Replace all records in this browser with the data from this backup?")) return;
  const { monitor, exportedAt, ...incoming } = data;
  try {
    localStorage.setItem(KEY, JSON.stringify(incoming));
  } catch (error) {
    console.error("Could not store the imported backup.", error);
    return toast("Could not save the imported data in this browser.");
  }
  state = load();
  if (monitor && Array.isArray(monitor.consumption) && Array.isArray(monitor.consumers) && Array.isArray(monitor.assignedSources)) {
    monitorData = { ...copy(monitorInitial), ...monitor };
    saveMonitorData();
  }
  simulationLabel = "Current baseline";
  lastSimulation = null;
  syncBarangays();
  renderAll();
  toast("Backup imported.");
}
