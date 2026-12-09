"use strict";

function joinOsmRings(members, role) {
  const remaining = members
    .filter(member => member.type === "way" && member.role === role && Array.isArray(member.geometry) && member.geometry.length > 1)
    .map(member => member.geometry.map(point => [point.lon, point.lat]));
  const rings = [];
  while (remaining.length) {
    const ring = remaining.shift();
    let joined = true;
    while (!samePoint(ring[0], ring[ring.length - 1]) && joined) {
      joined = false;
      for (let index = 0; index < remaining.length; index += 1) {
        const next = remaining[index];
        if (samePoint(ring[ring.length - 1], next[0])) ring.push(...next.slice(1));
        else if (samePoint(ring[ring.length - 1], next[next.length - 1])) ring.push(...next.slice(0, -1).reverse());
        else if (samePoint(ring[0], next[next.length - 1])) ring.unshift(...next.slice(0, -1));
        else if (samePoint(ring[0], next[0])) ring.unshift(...next.slice(1).reverse());
        else continue;
        remaining.splice(index, 1);
        joined = true;
        break;
      }
    }
    if (ring.length >= 4 && samePoint(ring[0], ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}

function relationFeature(element) {
  if (!element.tags?.name || !Array.isArray(element.members)) return null;
  const outer = joinOsmRings(element.members, "outer");
  if (!outer.length) return null;
  const inner = joinOsmRings(element.members, "inner");
  const polygons = outer.map(ring => [ring]);
  for (const hole of inner) {
    const polygon = polygons.find(candidate => {
      const xs = candidate[0].map(point => point[0]), ys = candidate[0].map(point => point[1]);
      return hole[0][0] >= Math.min(...xs) && hole[0][0] <= Math.max(...xs) && hole[0][1] >= Math.min(...ys) && hole[0][1] <= Math.max(...ys);
    });
    if (polygon) polygon.push(hole);
  }
  return {
    type: "Feature",
    id: element.id,
    properties: { ...element.tags, osmId: element.id, featureId: `relation-${element.id}` },
    geometry: { type: "MultiPolygon", coordinates: polygons }
  };
}

function destinationFeature(element) {
  const point = element.lat !== undefined ? element : element.center;
  if (!element.tags?.name || !point || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) return null;
  return {
    name: element.tags.name,
    lat: point.lat,
    lon: point.lon,
    osmId: element.id,
    osmType: element.type,
    kind: element.tags.waterway === "waterfall" ? "Waterfall" : "Tourist destination"
  };
}

function waterPipeFeature(element) {
  const tags = element.tags || {};
  const isWaterPipeline = tags.man_made === "pipeline" && tags.substance === "water";
  const isPressurisedWaterway = tags.waterway === "pressurised" && (!tags.substance || tags.substance === "water");
  if (element.type !== "way" || (!isWaterPipeline && !isPressurisedWaterway) || !Array.isArray(element.geometry)) return null;
  const coordinates = element.geometry
    .filter(point => Number.isFinite(point.lon) && Number.isFinite(point.lat))
    .map(point => [point.lon, point.lat]);
  if (coordinates.length < 2) return null;
  return {
    type: "Feature",
    properties: { name: tags.name || "Mapped water pipe", osmId: element.id },
    geometry: { type: "LineString", coordinates }
  };
}

async function loadGinatilanFeatures() {
  const query = '[out:json][timeout:12];rel(17513386);map_to_area->.municipality;(relation["boundary"="administrative"]["admin_level"="8"](area.municipality);nwr["name"~"Inambakan Falls|Dao Falls|Kabutongan Falls|Palanas.*Beach|Stairway to Heaven|Salamanca Campsite|Bamboo Beachhouse",i](area.municipality);way["man_made"="pipeline"]["substance"="water"](area.municipality);way["waterway"="pressurised"](area.municipality););out geom center;';
  const endpoints = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
  let responseData = null;
  for (const endpoint of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(`${endpoint}?data=${encodeURIComponent(query)}`, { signal: controller.signal });
      if (!response.ok) throw new Error(`OpenStreetMap query returned HTTP ${response.status}.`);
      responseData = await response.json();
      break;
    } catch (error) {
      console.warn(`Could not load mapped Ginatilan boundaries from ${endpoint}.`, error);
    } finally {
      clearTimeout(timer);
    }
  }
  if (!responseData) {
    renderBarangayList();
    document.getElementById("barangayCoverage").textContent = "Boundary service unavailable; no boundary coordinates are fabricated.";
    setMapStatus("OpenStreetMap boundary service is unavailable. The base map remains usable; boundaries are not guessed.", true);
    return;
  }
  const elements = Array.isArray(responseData.elements) ? responseData.elements : [];
  mapBoundaries = elements
    .filter(element => element.type === "relation" && element.tags?.admin_level === "8")
    .map(relationFeature)
    .filter(Boolean);
  mapPipeFeatures = elements.map(waterPipeFeature).filter(Boolean);
  const mappedPlaces = elements.map(destinationFeature).filter(Boolean);
  for (const place of mappedPlaces) {
    if (!mapDestinations.some(existing => existing.name.toLocaleLowerCase() === place.name.toLocaleLowerCase())) mapDestinations.push(place);
  }
  mapDestinations.sort((a, b) => a.name.localeCompare(b.name));
  renderDestinationList();
  renderBarangayList();
  refreshMapData();
  const count = mapBoundaries.length;
  document.getElementById("barangayCoverage").textContent = `${count} mapped boundary${count === 1 ? "" : "ies"} found in OpenStreetMap`;
  updateMapTotals();
  const streetViewCount = mapDestinations.filter(place => place.streetViewUrl).length;
  const destinationCount = mapDestinations.length - streetViewCount;
  const pipeCount = mapPipeFeatures.length;
  setMapStatus(count
    ? `${count} mapped barangay boundaries, ${pipeCount} mapped water pipe segment${pipeCount === 1 ? "" : "s"}, ${destinationCount} destination coordinates, and ${streetViewCount} Street View panorama${streetViewCount === 1 ? "" : "s"} available.`
    : `No barangay polygons are mapped here in OpenStreetMap. ${pipeCount} mapped water pipe segment${pipeCount === 1 ? "" : "s"} and ${destinationCount} destination coordinates are available; no boundary shapes or pipe routes are fabricated.`,
    count === 0);
  if (selectedBarangay) selectBarangay(selectedBarangay, true);
}

function featureCenter(feature) {
  const polygons = feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  let areaTotal = 0, xTotal = 0, yTotal = 0;
  for (const polygon of polygons) {
    const ring = polygon[0];
    let twiceArea = 0, x = 0, y = 0;
    for (let index = 0; index < ring.length - 1; index += 1) {
      const cross = ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1];
      twiceArea += cross;
      x += (ring[index][0] + ring[index + 1][0]) * cross;
      y += (ring[index][1] + ring[index + 1][1]) * cross;
    }
    if (Math.abs(twiceArea) > 1e-12) {
      const area = Math.abs(twiceArea / 2);
      areaTotal += area;
      xTotal += x / (3 * twiceArea) * area;
      yTotal += y / (3 * twiceArea) * area;
    }
  }
  if (areaTotal) return [xTotal / areaTotal, yTotal / areaTotal];
  const points = polygons.flat(2);
  return points.length ? [points.reduce((total, point) => total + point[0], 0) / points.length, points.reduce((total, point) => total + point[1], 0) / points.length] : null;
}

function waterStatusFor(name) {
  const area = state.areas.find(item => item.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
  const assigned = state.sources.filter(source => source.barangay?.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
  if (!area || !assigned.length) return "";
  const demand = n(area.population) * n(state.perPerson);
  const supply = sum(assigned, "available");
  return demand > supply ? "shortage" : supply <= demand * (1 + n(state.threshold) / 100) ? "low" : "sufficient";
}

function refreshMapData() {
  if (!mapLoaded || !mapInstance.getSource("barangays")) return;
  const boundaryColors = ["#9ab8d2", "#9ac5ae", "#d4b28b", "#9ba6d1", "#c5a0be", "#8fbfc1", "#d5a39a", "#a9bd83", "#d6c07e", "#8eaac2", "#b3a5d0", "#95b899", "#d1a888", "#91b8cb"];
  const boundaries = mapBoundaries.map((feature, index) => ({
    ...feature,
    properties: { ...feature.properties, featureId: `barangay-${index}`, boundaryColor: boundaryColors[index % boundaryColors.length], waterStatus: waterStatusFor(feature.properties.name) }
  }));
  const destinations = mapDestinations.map(place => ({
    type: "Feature",
    properties: {
      name: place.name,
      kind: place.kind,
      osmId: place.osmId,
      osmType: place.osmType || "node",
      streetViewUrl: place.streetViewUrl || "",
      streetViewImageUrl: place.streetViewImageUrl || ""
    },
    geometry: { type: "Point", coordinates: [place.lon, place.lat] }
  }));
  const selectedLocation = barangayLocations.get(normalizeMapName(selectedBarangay));
  const hasBoundary = mapBoundaries.some(feature => normalizeMapName(feature.properties.name) === normalizeMapName(selectedBarangay));
  const locationFeatures = selectedLocation && !hasBoundary ? [{
    type: "Feature",
    properties: { name: selectedLocation.name, selected: true },
    geometry: { type: "Point", coordinates: [selectedLocation.lon, selectedLocation.lat] }
  }] : [];
  const hasCoordinates = source => source.latitude !== "" && source.latitude !== null && source.latitude !== undefined &&
    source.longitude !== "" && source.longitude !== null && source.longitude !== undefined &&
    Number.isFinite(Number(source.latitude)) && Number.isFinite(Number(source.longitude));
  const shared = mapStore.get();
  const sources = state.sources.filter(hasCoordinates).map(source => {
    const sharedSource = shared.sources.find(item => item.id === String(source.id));
    return ({
    type: "Feature",
    properties: { id: source.id, name: source.name, type: source.type, available: n(sharedSource?.capacity ?? source.available), active: sharedSource?.active !== false, barangay: source.barangay || "" },
    geometry: { type: "Point", coordinates: [Number(source.longitude), Number(source.latitude)] }
    });
  });
  mapInstance.getSource("barangays").setData({ type: "FeatureCollection", features: boundaries });
  mapInstance.getSource("barangay-locations").setData({ type: "FeatureCollection", features: locationFeatures });
  mapInstance.getSource("destinations").setData({ type: "FeatureCollection", features: destinations });
  mapInstance.getSource("water-sources").setData({ type: "FeatureCollection", features: sources });
  mapInstance.getSource("water-pipes").setData({ type: "FeatureCollection", features: mapPipeFeatures });
  if (selectedBarangay) selectBarangay(selectedBarangay, false);
}

function featureBounds(feature) {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const visit = coordinates => {
    if (!Array.isArray(coordinates)) return;
    if (typeof coordinates[0] === "number" && typeof coordinates[1] === "number") {
      bounds[0] = Math.min(bounds[0], coordinates[0]);
      bounds[1] = Math.min(bounds[1], coordinates[1]);
      bounds[2] = Math.max(bounds[2], coordinates[0]);
      bounds[3] = Math.max(bounds[3], coordinates[1]);
      return;
    }
    coordinates.forEach(visit);
  };
  visit(feature.geometry?.coordinates);
  return Number.isFinite(bounds[0]) ? [[bounds[0], bounds[1]], [bounds[2], bounds[3]]] : null;
}
