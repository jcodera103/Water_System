"use strict";

const mapStore = (() => {
  let data = null;
  let defaultsSnapshot = null;
  let listeners = [];

  function buildDefaults() {
    return {
      litersPerPerson: n(state.perPerson),
      populationGrowth: n(state.popGrowth),
      supplyChange: n(state.supplyChange),
      commercial: n(state.commercial),
      public: n(state.public),
      sources: state.sources.map(source => ({
        id: String(source.id),
        name: source.name,
        barangay: source.barangay || "",
        capacity: n(source.available),
        active: !["inactive", "closed", "offline"].includes(String(source.status || "").toLocaleLowerCase())
      })),
      areas: state.areas.map(area => ({
        name: area.name,
        households: n(area.households),
        population: n(area.population)
      }))
    };
  }

  function mirrorToApp() {
    if (!data) return;
    state.perPerson = n(data.litersPerPerson);
    state.popGrowth = n(data.populationGrowth);
    state.supplyChange = n(data.supplyChange);
    state.commercial = n(data.commercial);
    state.public = n(data.public);
    state.sources = state.sources.map(source => {
      const shared = data.sources.find(item => item.id === String(source.id));
      return shared ? { ...source, available: n(shared.capacity), status: shared.active ? "active" : "inactive" } : source;
    });
  }

  function notify() {
    mirrorToApp();
    listeners.slice().forEach(callback => callback(data));
    if (typeof refreshMapData === "function") refreshMapData();
    if (typeof updateMapTotals === "function") updateMapTotals();
  }

  return {
    sync() {
      if (!data) {
        data = buildDefaults();
        defaultsSnapshot = copy(data);
      }
    },
    get() {
      if (!data) this.sync();
      return data;
    },
    update(patch) {
      if (!data) this.sync();
      data = { ...data, ...patch };
      notify();
    },
    updateSource(sourceId, patch) {
      if (!data) this.sync();
      data.sources = data.sources.map(source =>
        source.id === String(sourceId) ? { ...source, ...patch } : source);
      notify();
    },
    subscribe(callback) {
      listeners.push(callback);
      return () => { listeners = listeners.filter(item => item !== callback); };
    },
    reset() {
      if (!defaultsSnapshot) defaultsSnapshot = buildDefaults();
      data = copy(defaultsSnapshot);
      notify();
    }
  };
})();
