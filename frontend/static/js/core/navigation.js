"use strict";

function setView(name) {
  if (!document.getElementById(`view-${name}`)) return;
  view = name;
  document.querySelectorAll(".view").forEach(section => section.classList.toggle("active", section.id === `view-${name}`));
  document.querySelectorAll(".nav-btn").forEach(button => button.classList.toggle("active", button.dataset.view === name));
  const selected = document.querySelector(`.nav-btn[data-view="${name}"]`);
  document.getElementById("breadcrumb").textContent = selected ? selected.textContent.trim() : "Dashboard";
  closeSidebar();
  renderView(name);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderView(name) {
  if (name === "dashboard") renderDashboard();
  if (name === "monitoring") renderMonitorModule();
  if (name === "map") renderMap();
  if (name === "sources") renderSources();
  if (name === "records") renderRecords();
  if (name === "simulation") renderSimulation();
  if (name === "forecast") renderForecast();
  if (name === "reports") renderReports();
  if (name === "settings") renderSettings();
  document.getElementById("dataLabel").textContent = state.sample ? "Illustrative sample data" : "User-entered data";
}

function renderAll() {
  renderDashboard();
  document.getElementById("dataLabel").textContent = state.sample ? "Illustrative sample data" : "User-entered data";
  renderView(view);
}

function touchData() {
  state.sample = false;
  simulationLabel = "Current baseline";
  lastSimulation = null;
  const saved = save();
  syncBarangays();
  renderAll();
  return saved;
}

function closeSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("scrim").classList.remove("open");
}
