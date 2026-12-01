"use strict";

function mapStyleDefinition(style) {
  if (style === "street") return "https://tiles.openfreemap.org/styles/liberty";
  const satellite = style === "satellite";
  const tiles = satellite
    ? ["https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"]
    : ["https://a.tile.opentopomap.org/{z}/{x}/{y}.png", "https://b.tile.opentopomap.org/{z}/{x}/{y}.png", "https://c.tile.opentopomap.org/{z}/{x}/{y}.png"];
  const sources = {
    basemap: {
      type: "raster",
      tiles,
      tileSize: 256,
      attribution: satellite
        ? "Imagery © Esri, Vantor, Earthstar Geographics, and the GIS User Community"
        : "Map data © OpenStreetMap contributors, SRTM | Map style © OpenTopoMap (CC-BY-SA)"
    }
  };
  const layers = [{ id: "basemap", type: "raster", source: "basemap" }];
  if (satellite) {
    sources.openmaptiles = { type: "vector", url: "https://tiles.openfreemap.org/planet" };
    layers.push(
      {
        id: "satellite-roads",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 10,
        filter: ["match", ["get", "class"], ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service", "track"], true, false],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ffffff",
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.35, 16, 1.4],
          "line-opacity": 0.55
        }
      },
      {
        id: "satellite-road-labels",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "transportation_name",
        minzoom: 12,
        layout: {
          "symbol-placement": "line",
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 10,
          "text-optional": true
        },
        paint: { "text-color": "#ffffff", "text-halo-color": "#26323d", "text-halo-width": 1.5 }
      },
      {
        id: "satellite-place-labels",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 8, 10, 14, 14],
          "text-optional": true
        },
        paint: { "text-color": "#ffffff", "text-halo-color": "#26323d", "text-halo-width": 1.8 }
      }
    );
  }
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources,
    layers
  };
}

function applyMapTerrain() {
  if (!mapInstance.getSource("terrain-dem")) mapInstance.addSource("terrain-dem", {
    type: "raster-dem",
    tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
    tileSize: 256,
    maxzoom: 15,
    encoding: "terrarium",
    attribution: "Elevation © AWS Terrain Tiles / Mapzen / OpenStreetMap contributors"
  });
  mapInstance.setTerrain({ source: "terrain-dem", exaggeration: 1.25 });
}

function setMap3dEnabled(enabled, animate) {
  map3dEnabled = enabled;
  document.getElementById("toggle3d").textContent = enabled ? "2D" : "3D";
  if (!mapInstance || !mapInstance.isStyleLoaded()) return;
  try {
    if (enabled) applyMapTerrain();
    else mapInstance.setTerrain(null);
    if (animate) mapInstance.easeTo({ pitch: enabled ? mapDefaultView.pitch : 0, duration: 450 });
    else mapInstance.setPitch(enabled ? mapDefaultView.pitch : 0);
  } catch (error) {
    map3dEnabled = false;
    document.getElementById("toggle3d").textContent = "3D";
    mapInstance.setTerrain(null);
    mapInstance.setPitch(0);
    console.error("Could not change the terrain view.", error);
    setMapStatus("3D elevation is unavailable. Satellite imagery remains available in 2D; check terrain tile access.", true);
  }
}

function setMapStatus(message, error) {
  const status = document.getElementById("mapStatus");
  status.textContent = message;
  status.classList.toggle("error", Boolean(error));
}

function initializeMap() {
  if (!window.maplibregl) {
    setMapStatus("The map library could not load. Check the internet connection and reload the page.", true);
    return;
  }
  map3dEnabled = true;
  mapInstance = new maplibregl.Map({
    container: "mapCanvas",
    style: mapStyleDefinition(document.getElementById("mapStyle").value),
    center: ginatilanCenter,
    zoom: mapDefaultView.zoom,
    pitch: mapDefaultView.pitch,
    bearing: mapDefaultView.bearing,
    maxZoom: 22,
    maxPitch: 75,
    antialias: true,
    attributionControl: true
  });
  mapInstance.scrollZoom.enable();
  mapInstance.doubleClickZoom.enable();
  mapInstance.dragPan.enable();
  mapInstance.touchZoomRotate.enable();
  mapInstance.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
  mapInstance.getCanvas().addEventListener("contextmenu", event => event.preventDefault());
  mapInstance.on("rotate", () => {
    document.getElementById("compassNeedle").style.transform = `rotate(${-mapInstance.getBearing()}deg)`;
  });
  mapInstance.on("load", () => {
    initializeMapStyle("Interactive street map ready. Use the style selector to switch map views.");
  });
  mapInstance.on("style.load", () => {
    if (!mapInstance.isStyleLoaded()) return;
    initializeMapStyle("Map style ready. Map data is loading online.");
  });
  mapInstance.on("error", event => {
    if (!mapLoaded) setMapStatus("Map tiles could not be loaded. Check your internet connection.", true);
    else if (event?.sourceId === "basemap") setMapStatus("Map base tiles are unavailable. Check your internet connection.", true);
    else if (event?.sourceId === "terrain-dem") setMapStatus("Elevation tiles are unavailable. The map can still be viewed in 2D; terrain is not simulated.", true);
    if (event?.error) console.warn("Map service reported an error.", event.error);
  });
  mapInstance.on("click", "barangay-fills", event => {
    const feature = event.features?.[0];
    if (feature) selectBarangay(feature.properties.name, true);
  });
  mapInstance.on("click", "barangay-location-points", event => {
    const feature = event.features?.[0];
    if (feature) selectBarangay(feature.properties.name, true);
  });
  mapInstance.on("click", "destination-points", event => {
    const feature = event.features?.[0];
    if (!feature) return;
    const coordinates = feature.geometry.coordinates;
    const name = html(feature.properties.name);
    if (feature.properties.streetViewUrl) {
      const imageUrl = html(feature.properties.streetViewImageUrl);
      const streetViewUrl = html(feature.properties.streetViewUrl);
      new maplibregl.Popup({ closeButton: true, maxWidth: "320px" })
        .setLngLat(coordinates)
        .setHTML(`<strong>${name}</strong><br>Google Street View panorama${imageUrl ? `<a href="${streetViewUrl}" target="_blank" rel="noopener"><img src="${imageUrl}" alt="Street View panorama at Ginatilan town center" style="display:block;width:100%;height:auto;margin:8px 0;border-radius:4px"></a>` : ""}<a href="${streetViewUrl}" target="_blank" rel="noopener">Open Street View</a>`)
        .addTo(mapInstance);
      return;
    }
    const osmUrl = `https://www.openstreetmap.org/${encodeURIComponent(feature.properties.osmType)}/${encodeURIComponent(feature.properties.osmId)}`;
    const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${coordinates[1]},${coordinates[0]}`;
    new maplibregl.Popup({ closeButton: true, maxWidth: "260px" }).setLngLat(coordinates).setHTML(`<strong>${name}</strong><br>${html(feature.properties.kind)} · OpenStreetMap<br><a href="${osmUrl}" target="_blank" rel="noopener">View source</a> · <a href="${directionsUrl}" target="_blank" rel="noopener">Directions</a>`).addTo(mapInstance);
  });
  mapInstance.on("click", "water-sources", event => {
    const feature = event.features?.[0];
    if (!feature) return;
    const point = feature.geometry.coordinates;
    const properties = feature.properties;
    new maplibregl.Popup({ closeButton: true }).setLngLat(point).setHTML(`<strong>${html(properties.name)}</strong><br>${html(properties.type)} · ${num(properties.available)} L/day available<br>${html(properties.barangay || "No served barangay assigned")}`).addTo(mapInstance);
  });
  mapInstance.on("mouseenter", "barangay-fills", () => { mapInstance.getCanvas().style.cursor = "pointer"; });
  mapInstance.on("mouseleave", "barangay-fills", () => { mapInstance.getCanvas().style.cursor = "grab"; });
  mapInstance.on("mouseenter", "barangay-location-points", () => { mapInstance.getCanvas().style.cursor = "pointer"; });
  mapInstance.on("mouseleave", "barangay-location-points", () => { mapInstance.getCanvas().style.cursor = "grab"; });
  let hoveredFeatureId = null;
  mapInstance.on("mousemove", "barangay-fills", event => {
    const feature = event.features?.[0];
    if (!feature) return;
    if (hoveredFeatureId !== null) mapInstance.setFeatureState({ source: "barangays", id: hoveredFeatureId }, { hover: false });
    hoveredFeatureId = feature.properties.featureId;
    mapInstance.setFeatureState({ source: "barangays", id: hoveredFeatureId }, { hover: true });
  });
  mapInstance.on("mouseleave", "barangay-fills", () => {
    if (hoveredFeatureId !== null) mapInstance.setFeatureState({ source: "barangays", id: hoveredFeatureId }, { hover: false });
    hoveredFeatureId = null;
  });
  document.getElementById("mapStyle").addEventListener("change", event => {
    mapInstance.setStyle(mapStyleDefinition(event.target.value), { diff: false });
  });
  document.getElementById("zoomIn").addEventListener("click", () => mapInstance.zoomIn({ duration: 250 }));
  document.getElementById("zoomOut").addEventListener("click", () => mapInstance.zoomOut({ duration: 250 }));
  document.getElementById("resetMap").addEventListener("click", () => {
    setMap3dEnabled(true, false);
    mapInstance.easeTo({
      center: ginatilanCenter,
      zoom: mapDefaultView.zoom,
      pitch: mapDefaultView.pitch,
      bearing: mapDefaultView.bearing,
      duration: 650
    });
  });
  document.getElementById("compassMap").addEventListener("click", () => mapInstance.easeTo({ bearing: 0, duration: 450 }));
  document.getElementById("toggle3d").addEventListener("click", event => {
    setMap3dEnabled(!map3dEnabled, true);
  });
  document.getElementById("fullscreenMap").addEventListener("click", async () => {
    const box = document.querySelector(".map-box");
    if (!document.fullscreenElement) await box.requestFullscreen();
    else await document.exitFullscreen();
    mapInstance.resize();
  });
  document.querySelectorAll("[data-layer]").forEach(input => input.addEventListener("change", () => {
    const layerIds = {
      boundaries: ["barangay-fills", "barangay-borders", "barangay-labels", "barangay-location-points", "barangay-location-labels"],
      destinations: ["destination-points", "destination-labels"],
      sources: ["water-sources", "water-source-labels"],
      routes: ["water-pipes-casing", "water-pipes"]
    }[input.dataset.layer];
    layerIds.forEach(id => {
      if (mapInstance.getLayer(id)) mapInstance.setLayoutProperty(id, "visibility", input.checked ? "visible" : "none");
    });
  }));
  document.getElementById("mapSearch").addEventListener("input", event => filterMarkers(event.target.value));
}

function initializeMapStyle(status) {
  const wasMapLoaded = mapLoaded;
  try {
    if (map3dEnabled) applyMapTerrain();
    else mapInstance.setPitch(0);
    installMapLayers();
    mapLoaded = true;
    refreshMapData();
    if (!mapFeaturesRequested) {
      mapFeaturesRequested = true;
      loadGinatilanFeatures();
    }
    if (selectedBarangay) selectBarangay(selectedBarangay, !wasMapLoaded);
    setMapStatus(status);
  } catch (error) {
    console.error("Could not initialize or restore map layers.", error);
    setMapStatus(`Map layer initialization failed: ${error.message}`, true);
  }
}

function installMapLayers() {
  if (!mapInstance || !mapInstance.isStyleLoaded()) return;
  const empty = { type: "FeatureCollection", features: [] };
  const sources = [
    ["barangays", { type: "geojson", data: empty, promoteId: "featureId" }],
    ["barangay-locations", { type: "geojson", data: empty }],
    ["destinations", { type: "geojson", data: empty }],
    ["water-sources", { type: "geojson", data: empty }],
    ["water-pipes", { type: "geojson", data: empty }]
  ];
  sources.forEach(([id, source]) => { if (!mapInstance.getSource(id)) mapInstance.addSource(id, source); });
  if (!mapInstance.getLayer("barangay-fills")) mapInstance.addLayer({
    id: "barangay-fills", source: "barangays", type: "fill",
    paint: {
      "fill-color": ["case", ["boolean", ["feature-state", "selected"], false], "#2874df", ["==", ["get", "waterStatus"], "shortage"], "#d94f54", ["==", ["get", "waterStatus"], "low"], "#e6a32d", ["==", ["get", "waterStatus"], "sufficient"], "#15966c", ["boolean", ["feature-state", "hover"], false], "#54a67a", ["get", "boundaryColor"]],
      "fill-opacity": ["case", ["boolean", ["feature-state", "selected"], false], 0.38, 0.18]
    }
  });
  if (!mapInstance.getLayer("barangay-borders")) mapInstance.addLayer({
    id: "barangay-borders", source: "barangays", type: "line",
    paint: { "line-color": ["case", ["boolean", ["feature-state", "selected"], false], "#155bbb", "#315e80"], "line-width": ["case", ["boolean", ["feature-state", "selected"], false], 3, 1.7], "line-opacity": 0.9 }
  });
  if (!mapInstance.getLayer("barangay-labels")) mapInstance.addLayer({
    id: "barangay-labels", source: "barangays", type: "symbol",
    layout: { "text-field": ["get", "name"], "text-size": ["interpolate", ["linear"], ["zoom"], 10, 10, 14, 13], "text-font": ["Noto Sans Regular"], "text-allow-overlap": false },
    paint: { "text-color": "#24384e", "text-halo-color": "#ffffff", "text-halo-width": 1.6 }
  });
  if (!mapInstance.getLayer("barangay-location-points")) mapInstance.addLayer({
    id: "barangay-location-points", source: "barangay-locations", type: "circle",
    paint: {
      "circle-radius": 10,
      "circle-color": ["case", ["boolean", ["get", "selected"], false], "#d94f54", "#2874df"],
      "circle-stroke-color": "#fff",
      "circle-stroke-width": 3
    }
  });
  if (!mapInstance.getLayer("barangay-location-labels")) mapInstance.addLayer({
    id: "barangay-location-labels", source: "barangay-locations", type: "symbol",
    layout: { "text-field": ["get", "name"], "text-size": 12, "text-font": ["Noto Sans Regular"], "text-offset": [0, 1.4], "text-anchor": "top", "text-allow-overlap": true },
    paint: { "text-color": "#a8323c", "text-halo-color": "#fff", "text-halo-width": 2 }
  });
  if (!mapInstance.getLayer("destination-points")) mapInstance.addLayer({
    id: "destination-points", source: "destinations", type: "circle",
    paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 5, 15, 8], "circle-color": ["case", ["==", ["get", "kind"], "Street View panorama"], "#e98732", "#8f57d7"], "circle-stroke-color": "#fff", "circle-stroke-width": 2 }
  });
  if (!mapInstance.getLayer("destination-labels")) mapInstance.addLayer({
    id: "destination-labels", source: "destinations", type: "symbol",
    layout: { "text-field": ["get", "name"], "text-size": 10, "text-font": ["Noto Sans Regular"], "text-offset": [0, 1.3], "text-anchor": "top", "text-optional": true },
    paint: { "text-color": ["case", ["==", ["get", "kind"], "Street View panorama"], "#8a4c26", "#613a9c"], "text-halo-color": "#fff", "text-halo-width": 1.5 }
  });
  if (!mapInstance.getLayer("water-sources")) mapInstance.addLayer({
    id: "water-sources", source: "water-sources", type: "circle",
    paint: { "circle-radius": 7, "circle-color": ["case", ["==", ["get", "type"], "Storage tank"], "#e98732", ["==", ["get", "type"], "Reservoir"], "#e98732", "#2778dc"], "circle-stroke-color": "#fff", "circle-stroke-width": 2 }
  });
  if (!mapInstance.getLayer("water-source-labels")) mapInstance.addLayer({
    id: "water-source-labels", source: "water-sources", type: "symbol",
    layout: { "text-field": ["get", "name"], "text-size": 10, "text-font": ["Noto Sans Regular"], "text-offset": [0, 1.3], "text-anchor": "top", "text-optional": true },
    paint: { "text-color": "#164f93", "text-halo-color": "#fff", "text-halo-width": 1.5 }
  });
  if (!mapInstance.getLayer("water-pipes-casing")) mapInstance.addLayer({
    id: "water-pipes-casing", source: "water-pipes", type: "line",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#082d50",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 7, 13, 9, 18, 14, 22, 18],
      "line-opacity": 0.95
    }
  });
  if (!mapInstance.getLayer("water-pipes")) mapInstance.addLayer({
    id: "water-pipes", source: "water-pipes", type: "line",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#009cff",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3.5, 13, 5.5, 18, 9, 22, 12],
      "line-opacity": 1
    }
  });
  const buildingSource = mapInstance.getSource("openmaptiles") ? "openmaptiles" : null;
  if (buildingSource && !mapInstance.getLayer("buildings-3d")) {
    const before = mapInstance.getStyle().layers.find(layer => layer.type === "symbol" && layer.layout?.["text-field"]);
    try {
      mapInstance.addLayer({
        id: "buildings-3d",
        source: buildingSource,
        "source-layer": "building",
        type: "fill-extrusion",
        minzoom: 14,
        filter: ["any", ["has", "render_height"], ["has", "height"]],
        paint: {
          "fill-extrusion-color": "#aebac7",
          "fill-extrusion-height": ["to-number", ["coalesce", ["get", "render_height"], ["get", "height"]], 0],
          "fill-extrusion-base": ["to-number", ["coalesce", ["get", "render_min_height"], ["get", "min_height"]], 0],
          "fill-extrusion-opacity": 0.72
        }
      }, before?.id);
    } catch (error) { console.warn("3D building layer is unavailable in this street style.", error); }
  }
  document.querySelectorAll("[data-layer]").forEach(input => {
    const layerIds = {
      boundaries: ["barangay-fills", "barangay-borders", "barangay-labels", "barangay-location-points", "barangay-location-labels"],
      destinations: ["destination-points", "destination-labels"],
      sources: ["water-sources", "water-source-labels"],
      routes: ["water-pipes-casing", "water-pipes"]
    }[input.dataset.layer];
    layerIds.forEach(id => {
      if (mapInstance.getLayer(id)) mapInstance.setLayoutProperty(id, "visibility", input.checked ? "visible" : "none");
    });
  });
}
