"use strict";

function renderMap() {
  renderBarangayList();
  renderDestinationList();
  updateMapTotals();
  if (!mapInstance) initializeMap();
  if (mapLoaded) {
    mapInstance.resize();
    refreshMapData();
  }
}

function filterMarkers(query) {
  const text = query.trim().toLocaleLowerCase();
  const normalizedText = normalizeMapName(text);
  document.querySelectorAll(".barangay-item").forEach(item => {
    item.hidden = !normalizeMapName(item.dataset.name).includes(normalizedText);
  });
  const matchingPlaces = mapDestinations.filter(place => place.name.toLocaleLowerCase().includes(text));
  if (mapLoaded && mapInstance.getLayer("destination-points")) {
    mapInstance.setFilter("destination-points", ["match", ["get", "name"], matchingPlaces.map(place => place.name), true, false]);
  }
  const boundary = mapBoundaries.find(feature => normalizeMapName(feature.properties.name) === normalizedText);
  const barangay = barangayNames.find(name => normalizeMapName(name) === normalizedText);
  if (!text) return;
  if (boundary || barangay) {
    selectBarangay(boundary ? boundary.properties.name : barangay, true);
    return;
  }
  const place = matchingPlaces.find(item => item.name.toLocaleLowerCase() === text);
  if (place && mapLoaded) mapInstance.flyTo({ center: [place.lon, place.lat], zoom: 15 });
}

function renderDestinationList() {
  const list = document.getElementById("destinationList");
  list.innerHTML = mapDestinations.map(place => {
    const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lon}`;
    if (place.streetViewUrl) {
      return `<div><strong>${html(place.name)}</strong> · ${html(place.kind)}<br><a href="${html(place.streetViewUrl)}" target="_blank" rel="noopener">Open Street View</a> · <a href="${directionsUrl}" target="_blank" rel="noopener">Directions</a></div>`;
    }
    const sourceUrl = `https://www.openstreetmap.org/${encodeURIComponent(place.osmType || "node")}/${encodeURIComponent(place.osmId)}`;
    return `<div><strong>${html(place.name)}</strong> · ${html(place.kind)}<br><a href="${sourceUrl}" target="_blank" rel="noopener">OSM source</a> · <a href="${directionsUrl}" target="_blank" rel="noopener">Directions</a></div>`;
  }).join("");
}

function renderBarangayList() {
  const list = document.getElementById("barangayList");
  const names = [...new Set([...barangayNames, ...mapBoundaries.map(feature => feature.properties.name)])].sort((a, b) => a.localeCompare(b));
  document.getElementById("barangaySearchOptions").innerHTML = names.map(name => `<option value="${html(name)}"></option>`).join("");
  list.innerHTML = names.map(name => {
    const mapped = mapBoundaries.some(feature => normalizeMapName(feature.properties.name) === normalizeMapName(name));
    const located = barangayLocations.has(normalizeMapName(name));
    const status = mapped ? "Boundary" : located ? "Located" : "Searchable";
    return `<button class="barangay-item${normalizeMapName(selectedBarangay) === normalizeMapName(name) ? " active" : ""}" type="button" data-name="${html(name)}"><span>${html(name)}</span><small>${status}</small></button>`;
  }).join("");
  list.querySelectorAll(".barangay-item").forEach(button => button.addEventListener("click", () => selectBarangay(button.dataset.name, true)));
}

function updateMapTotals() {
  const shared = mapStore.get();
  const supply = shared.sources.reduce((sum, source) => sum + (source.active ? n(source.capacity) : 0), 0);
  const population = shared.areas.reduce((sum, area) => sum + n(area.population), 0);
  const demand = population * n(shared.litersPerPerson) + n(shared.commercial) + n(shared.public);
  document.getElementById("mapSupply").textContent = `${num(supply)} L/day`;
  document.getElementById("mapDemand").textContent = `${num(demand)} L/day`;
  document.getElementById("mapDeficit").textContent = `${balanceText(supply - demand)} L/day`;
  document.getElementById("mapBarangayCount").textContent = `${mapBoundaries.length} / ${barangayNames.length}`;
  const statuses = mapBoundaries.map(feature => waterStatusFor(feature.properties.name)).filter(Boolean);
  document.getElementById("mapShortageCount").textContent = `${statuses.filter(status => status === "sufficient").length} sufficient · ${statuses.filter(status => status === "low").length} warning · ${statuses.filter(status => status === "shortage").length} shortage`;
}

function flyToBarangay(feature, location) {
  if (!mapInstance) return;
  const camera = { duration: 900, bearing: mapInstance.getBearing(), pitch: mapInstance.getPitch() };
  if (feature) {
    const bounds = featureBounds(feature);
    if (bounds) {
      mapInstance.fitBounds(bounds, { ...camera, padding: 55, maxZoom: 15.5 });
      return;
    }
    const center = featureCenter(feature);
    if (center) mapInstance.flyTo({ ...camera, center, zoom: Math.max(mapInstance.getZoom(), 14) });
    return;
  }
  if (location) {
    mapInstance.flyTo({ ...camera, center: [location.lon, location.lat], zoom: Math.max(mapInstance.getZoom(), 15) });
  }
}

function selectBarangay(name, flyTo) {
  selectedBarangay = name;
  if (flyTo) document.getElementById("mapSearch").value = name;
  renderBarangayList();
  const feature = mapBoundaries.find(item => normalizeMapName(item.properties.name) === normalizeMapName(name));
  const location = barangayLocations.get(normalizeMapName(name));
  document.getElementById("mapSelected").textContent = name;
  document.getElementById("mapSelectedType").textContent = feature
    ? "OpenStreetMap administrative boundary"
    : location ? `OpenStreetMap ${location.type} place point · no boundary mapped`
      : "No verified OpenStreetMap location is available";
  const shared = mapStore.get();
  const area = shared.areas.find(item => item.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
  const assigned = shared.sources.filter(source => source.active && source.barangay?.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
  const demand = area ? n(area.population) * n(shared.litersPerPerson) : null;
  const supply = assigned.length ? assigned.reduce((sum, source) => sum + n(source.capacity), 0) : null;
  const status = demand !== null && supply !== null
    ? demand > supply ? "shortage" : supply <= demand * (1 + n(state.threshold) / 100) ? "low" : "sufficient"
    : "";
  const statusLabel = status === "shortage" ? "Critical modeled shortage" : status === "low" ? "Modeled warning" : status === "sufficient" ? "Modeled sufficient supply" : "Insufficient barangay-level records";
  const statusNode = document.getElementById("mapSelectedStatus");
  statusNode.textContent = statusLabel;
  statusNode.style.color = status === "shortage" ? "var(--red)" : status === "low" ? "var(--orange)" : status === "sufficient" ? "var(--green)" : "var(--muted)";
  const locationDetails = location
    && !feature ? `<br>OpenStreetMap ${html(location.type)} point: ${location.lat.toFixed(6)}, ${location.lon.toFixed(6)} ${location.osmUrl ? ` · <a href="${html(location.osmUrl)}" target="_blank" rel="noopener">Source</a>` : " · added by you"}`
    : feature ? "" : "<br>Boundary polygon is not available in OpenStreetMap.";
  document.getElementById("mapSelectedAmount").innerHTML = `${area ? `${num(area.households)} households · ${num(area.population)} residents<br>Estimated residential demand: ${num(demand)} L/day` : "No matching population record"}<br>${supply !== null ? `Assigned source supply: ${num(supply)} L/day` : "No source supply allocated"}${locationDetails}<br><span class="hint">Commercial and public demand are not allocated by barangay.</span>`;
  if (mapLoaded) {
    mapBoundaries.forEach(item => {
      if (mapInstance.getSource("barangays") && mapInstance.getSource("barangays").type === "geojson") {
        mapInstance.setFeatureState({ source: "barangays", id: `barangay-${mapBoundaries.indexOf(item)}` }, { selected: normalizeMapName(item.properties.name) === normalizeMapName(name) });
      }
    });
    const locationFeatures = location && !feature ? [{
      type: "Feature",
      properties: { name, selected: true },
      geometry: { type: "Point", coordinates: [location.lon, location.lat] }
    }] : [];
    mapInstance.getSource("barangay-locations").setData({ type: "FeatureCollection", features: locationFeatures });
  }
  if (flyTo) {
    if (feature) flyToBarangay(feature, null);
    else if (location) flyToBarangay(null, location);
  }
  if (mapLoaded && flyTo && feature) setMapStatus(`${name} administrative boundary selected from OpenStreetMap.`);
  else if (mapLoaded && flyTo && location) setMapStatus(`${name} OpenStreetMap ${location.type} point selected. No administrative boundary is mapped.`);
}
