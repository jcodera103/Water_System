"""Adds the backend map layers (households, water sources, barangays) to index.html.

Usage (run inside the same folder as index.html):  python patch_index.py
- Makes a backup first: index.html.bak
- Safe to re-run: it does nothing if the page is already patched.
- If an expected line can't be found, it stops WITHOUT changing the file.
"""
import re
import shutil
import sys
from pathlib import Path

TARGET = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("index.html")

FUNCTION = r'''      const API_BASE = location.protocol === "file:" ? "http://localhost:8000" : "";
      const DB_COLORS = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#008080", "#9a6324", "#800000", "#808000", "#000075", "#e377c2", "#17becf", "#ff7f0e", "#2ca02c", "#7f7f7f"];
      let backendMap = null;
      let backendHandlersReady = false;

      async function loadBackendLayers() {
        try {
          if (!backendMap) {
            const response = await fetch(`${API_BASE}/api/map`);
            if (!response.ok) throw new Error(`The backend returned HTTP ${response.status}.`);
            backendMap = await response.json();
            const names = [...new Set(backendMap.barangays.features.map(f => f.properties.name))].sort();
            const colorOf = name => DB_COLORS[Math.max(0, names.indexOf(name)) % DB_COLORS.length];
            backendMap.households.features.forEach(f => { f.properties.color = colorOf(f.properties.barangay); });
            backendMap.barangays.features.forEach(f => { f.properties.color = colorOf(f.properties.name); });
          }
          const sets = [["db-barangays", backendMap.barangays], ["db-households", backendMap.households], ["db-sources", backendMap.sources]];
          sets.forEach(([id, data]) => {
            if (mapInstance.getSource(id)) mapInstance.getSource(id).setData(data);
            else mapInstance.addSource(id, { type: "geojson", data });
          });
          if (!mapInstance.getLayer("db-households")) mapInstance.addLayer({ id: "db-households", source: "db-households", type: "circle",
            paint: { "circle-radius": 3, "circle-color": ["get", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": 0.6, "circle-opacity": 0.9 } });
          if (!mapInstance.getLayer("db-barangays")) mapInstance.addLayer({ id: "db-barangays", source: "db-barangays", type: "circle",
            paint: { "circle-radius": 9, "circle-color": ["get", "color"], "circle-stroke-width": 3,
                     "circle-stroke-color": ["case", ["!=", ["get", "shortage"], ""], "#d94f54", "#102b55"] } });
          if (!mapInstance.getLayer("db-sources")) mapInstance.addLayer({ id: "db-sources", source: "db-sources", type: "circle",
            paint: { "circle-radius": 7, "circle-color": "#1f78ff", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
          if (!mapInstance.getLayer("db-source-labels")) mapInstance.addLayer({ id: "db-source-labels", source: "db-sources", type: "symbol", minzoom: 13,
            layout: { "text-field": ["get", "name"], "text-size": 10, "text-font": ["Noto Sans Regular"], "text-offset": [0, 1.3], "text-anchor": "top", "text-optional": true },
            paint: { "text-color": "#164f93", "text-halo-color": "#fff", "text-halo-width": 1.5 } });
          if (!backendHandlersReady) {
            backendHandlersReady = true;
            const popup = (event, content) => new maplibregl.Popup({ maxWidth: "260px" }).setLngLat(event.lngLat).setHTML(content).addTo(mapInstance);
            mapInstance.on("click", "db-barangays", event => { const p = event.features[0].properties;
              popup(event, `<strong>${html(p.name)}</strong><br>Consumers: ${num(p.consumers)}<br>Water sources: ${num(p.sources)}${p.shortage ? `<br><span style="color:#d94f54"><strong>Water shortage:</strong><br>${html(p.shortage).replace(/; /g, "<br>")}</span>` : ""}`); });
            mapInstance.on("click", "db-sources", event => { const p = event.features[0].properties;
              popup(event, `<strong>${html(p.name)}</strong><br>Barangay: ${html(p.barangay)}${p.simulated === true || p.simulated === "true" ? "<br><em>Position simulated</em>" : ""}`); });
            mapInstance.on("click", "db-households", event => { const p = event.features[0].properties;
              popup(event, `<strong>Household ${html(p.code)}</strong><br>${html(p.barangay)}<br><em>Position simulated</em>`); });
            ["db-barangays", "db-sources", "db-households"].forEach(id => {
              mapInstance.on("mouseenter", id, () => { mapInstance.getCanvas().style.cursor = "pointer"; });
              mapInstance.on("mouseleave", id, () => { mapInstance.getCanvas().style.cursor = "grab"; });
            });
            const toggle = (checkboxId, layerIds) => document.getElementById(checkboxId).addEventListener("change", event => {
              layerIds.forEach(id => { if (mapInstance.getLayer(id)) mapInstance.setLayoutProperty(id, "visibility", event.target.checked ? "visible" : "none"); });
            });
            toggle("toggleDbHouseholds", ["db-households"]);
            toggle("toggleDbSources", ["db-sources", "db-source-labels"]);
            toggle("toggleDbBarangays", ["db-barangays"]);
          }
          setMapStatus(`Backend data loaded: ${backendMap.households.features.length} households and ${backendMap.sources.features.length} water sources. Household and source positions are simulated.`);
        } catch (error) {
          console.error("Could not load backend map data.", error);
          setMapStatus("Backend not reachable. Start it with: python -m uvicorn main:app --reload, then open http://localhost:8000", true);
        }
      }

'''

LEGEND = ('<label><input type="checkbox" checked id="toggleDbBarangays"> Barangays (shortage = red outline)</label>'
          '<label><input type="checkbox" checked id="toggleDbHouseholds"> Households (simulated) <i class="map-dot" style="background:#e6194b"></i></label>'
          '<label><input type="checkbox" checked id="toggleDbSources"> Water sources (simulated) <i class="map-dot" style="background:#1f78ff"></i></label>')
CSS = "<style>.map-legend { max-height: calc(100% - 24px); overflow-y: auto; }</style>\n"

A_ANCHOR = "      function initializeMapStyle(status) {"
B_ANCHOR = "          if (!mapFeaturesRequested) {"
C_PATTERN = re.compile(r'(<label><input[^>]*data-layer="routes"[^>]*>.*?</label>)')
D_ANCHOR = "</head>"


def main():
    if not TARGET.exists():
        sys.exit(f"Cannot find {TARGET}. Copy index.html into this folder first.")
    text = TARGET.read_text(encoding="utf-8")
    if "loadBackendLayers" in text:
        sys.exit("index.html is already patched. Nothing to do.")
    checks = [("function spot", text.count(A_ANCHOR)), ("call spot", text.count(B_ANCHOR)),
              ("legend spot", len(C_PATTERN.findall(text))), ("</head>", text.count(D_ANCHOR))]
    for label, found in checks:
        if found != 1:
            sys.exit(f"Stopped without changing anything: expected 1 match for the {label}, found {found}.\n"
                     "This index.html differs from the version I was given; send me the lines around it.")
    shutil.copyfile(TARGET, TARGET.with_name(TARGET.name + ".bak"))
    text = text.replace(A_ANCHOR, FUNCTION + A_ANCHOR)
    text = text.replace(B_ANCHOR, "          loadBackendLayers();\n" + B_ANCHOR)
    text = C_PATTERN.sub(lambda m: m.group(1) + LEGEND, text, count=1)
    text = text.replace(D_ANCHOR, CSS + D_ANCHOR)
    TARGET.write_text(text, encoding="utf-8")
    print("Patched", TARGET, "(backup saved as", TARGET.name + ".bak)")


if __name__ == "__main__":
    main()