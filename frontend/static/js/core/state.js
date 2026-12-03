"use strict";

let mapInstance = null;

let mapLoaded = false;

let mapFeaturesRequested = false;

let map3dEnabled = false;

let mapBoundaries = [];

let mapPipeFeatures = [];

let mapDestinations = verifiedDestinations.map(place => ({ ...place }));

const barangayLocations = new Map(barangayLocationRecords.map(([name, type, lat, lon, osmId]) => [
  normalizeMapName(name),
  { name, type, lat, lon, osmUrl: `https://www.openstreetmap.org/node/${osmId}` }
]));

let selectedBarangay = "";

let state = load();

let view = "dashboard";

let modalType = "";

let editId = "";

let toastTimer;

let simulationLabel = "Current baseline";

let lastSimulation = null;

let monitorData = loadMonitorData();

let monitorEditing = { type: "", id: "" };

let monitorTab = "consumption";

function load() {
  try {
    const saved = localStorage.getItem(KEY);
    if (!saved) return copy(initial);
    const data = JSON.parse(saved);
    const sources = Array.isArray(data.sources) ? data.sources.map(source => ({
      ...source,
      production: source.production ?? source.supply ?? 0,
      available: source.available ?? source.supply ?? 0,
      storage: source.storage ?? 0,
      distribution: source.distribution ?? 0,
      location: source.location ?? source.notes ?? ""
    })) : copy(initial.sources);
    return {
      ...copy(initial), ...data,
      sample: data.sample ?? data.illustrative ?? initial.sample,
      perPerson: data.perPerson ?? data.consumption ?? initial.perPerson,
      public: data.public ?? data.publicDemand ?? initial.public,
      sources,
      areas: Array.isArray(data.areas) ? data.areas : copy(initial.areas),
      schools: Array.isArray(data.schools) ? data.schools : copy(initial.schools),
      barangays: Array.isArray(data.barangays) ? data.barangays : copy(initial.barangays)
    };
  } catch (error) {
    console.error("Could not load saved demonstration data.", error);
    return copy(initial);
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (error) {
    console.error("Could not save demonstration data.", error);
    toast("Could not save data in browser storage.");
    return false;
  }
}

function loadMonitorData() {
  try {
    const saved = localStorage.getItem(MONITOR_KEY);
    if (!saved) return copy(monitorInitial);
    const data = JSON.parse(saved);
    if (!data || !Array.isArray(data.consumption) || !Array.isArray(data.consumers) || !Array.isArray(data.assignedSources)) {
      throw new Error("Saved barangay monitoring records have an invalid structure.");
    }
    return { ...copy(monitorInitial), ...data };
  } catch (error) {
    console.error("Could not load barangay monitoring records.", error);
    setTimeout(() => toast("Saved barangay records could not be read; supplied reference records were loaded."), 0);
    return copy(monitorInitial);
  }
}

function saveMonitorData() {
  try {
    localStorage.setItem(MONITOR_KEY, JSON.stringify(monitorData));
    return true;
  } catch (error) {
    console.error("Could not save barangay monitoring records.", error);
    toast("Could not save barangay records in this browser.");
    return false;
  }
}

function totals() {
  const supply = sum(state.sources, "available");
  const population = sum(state.areas, "population");
  const households = sum(state.areas, "households");
  const residential = population * n(state.perPerson);
  const other = n(state.commercial) + n(state.public);
  const demand = residential + other;
  const balance = supply - demand;
  const threshold = 1 + Math.max(0, n(state.threshold)) / 100;
  const status = demand > supply ? "shortage" : supply <= demand * threshold ? "low" : "sufficient";
  return { supply, population, households, residential, other, demand, balance, threshold, status };
}

// Rebuild the barangay name list and map points from the editable records.
function syncBarangays() {
  barangayNames.length = 0;
  barangayLocations.clear();
  state.barangays.forEach(item => {
    barangayNames.push(item.name);
    barangayLocations.set(normalizeMapName(item.name), {
      name: item.name, type: item.type, lat: Number(item.lat), lon: Number(item.lon),
      osmUrl: item.osmId ? `https://www.openstreetmap.org/node/${item.osmId}` : ""
    });
  });
}

function labelStatus(status) {
  return status === "sufficient" ? "Sufficient" : status === "low" ? "Low supply" : "Shortage";
}
