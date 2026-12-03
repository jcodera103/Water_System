"""Replaces the household dots on the System map with a cardboard-house icon.

Usage (inside the folder with index.html, AFTER patch_index.py has been run):
    python patch_house_icon.py
- Makes a backup first: index.html.bak2
- Safe to re-run; stops without changing anything if the expected code isn't found.
"""
import re
import shutil
import sys
from pathlib import Path

TARGET = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("index.html")

HELPER = r'''      const HOUSE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="100" viewBox="0 0 120 100"> <defs> <linearGradient id="w" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#cf9470"/><stop offset="1" stop-color="#bd7f59"/></linearGradient> <linearGradient id="r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c58a64"/><stop offset="1" stop-color="#ad6f49"/></linearGradient> </defs> <ellipse cx="60" cy="95" rx="54" ry="4" fill="#000" opacity=".18"/> <path d="M4 90 L14 83 H110 L116 90 V95 H4 Z" fill="#b9825d"/> <rect x="4" y="90" width="112" height="5" fill="#7a5238"/> <path d="M4 92.5 H116" stroke="#c9a07a" stroke-width="1.6" stroke-dasharray="2 1.6"/> <rect x="73" y="26" width="11" height="22" fill="#a96f4a"/><rect x="71" y="23" width="15" height="5" fill="#b87a53"/> <rect x="14" y="46" width="50" height="42" fill="url(#w)"/> <rect x="60" y="46" width="4" height="42" fill="#a96d48" opacity=".55"/> <path d="M8 49 L39 13 L70 49 L64 49 L39 20 L14 49 Z" fill="#9f6340"/> <path d="M10 50 L39 15 L68 50 Z" fill="url(#r)" opacity="0"/> <path d="M14 46 L39 17 L64 46 Z" fill="url(#w)"/> <circle cx="39" cy="35" r="6.5" fill="#46291a"/><path d="M39 28.5 V41.5 M32.5 35 H45.5" stroke="#c98e68" stroke-width="1.6"/> <rect x="20" y="57" width="10" height="20" fill="#46291a"/><path d="M25 57 V77 M20 66 H30" stroke="#c98e68" stroke-width="1.5"/> <rect x="48" y="57" width="10" height="20" fill="#46291a"/><path d="M53 57 V77 M48 66 H58" stroke="#c98e68" stroke-width="1.5"/> <path d="M33 88 V73 A6 6 0 0 1 45 73 V88 Z" fill="#2f1a10"/><path d="M33 88 V73 A6 6 0 0 1 45 73" fill="none" stroke="#8c5a3a" stroke-width="1.4"/> <rect x="64" y="64" width="42" height="24" fill="#b87b56"/> <path d="M60 66 L85 40 L110 66 Z" fill="#c9906b"/><path d="M60 66 L85 40 L110 66" fill="none" stroke="#9f6340" stroke-width="2.2"/> <rect x="70" y="70" width="11" height="6" fill="#46291a"/><rect x="86" y="70" width="11" height="6" fill="#46291a"/> <rect x="70" y="79" width="11" height="6" fill="#46291a"/><rect x="86" y="79" width="11" height="6" fill="#46291a"/> </svg>`;
      function ensureHouseIcon() {
        return new Promise(resolve => {
          if (mapInstance.hasImage("house-cardboard")) return resolve();
          const img = new Image(120, 100);
          img.onload = () => {
            try { if (!mapInstance.hasImage("house-cardboard")) mapInstance.addImage("house-cardboard", img, { pixelRatio: 2 }); }
            catch (error) { console.warn("Could not add the house icon.", error); }
            resolve();
          };
          img.onerror = () => resolve();
          img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(HOUSE_SVG);
        });
      }

'''

NEW_LAYER = r'''await ensureHouseIcon();
          if (!mapInstance.getLayer("db-households")) {
            if (mapInstance.hasImage("house-cardboard")) mapInstance.addLayer({ id: "db-households", source: "db-households", type: "symbol",
              layout: { "icon-image": "house-cardboard", "icon-anchor": "bottom", "icon-allow-overlap": true, "icon-ignore-placement": true,
                        "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.16, 14, 0.26, 16, 0.5, 18, 0.95] } });
            else mapInstance.addLayer({ id: "db-households", source: "db-households", type: "circle",
              paint: { "circle-radius": 3, "circle-color": ["get", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": 0.6 } });
          }'''

OLD_LAYER = re.compile(r'if \(!mapInstance\.getLayer\("db-households"\)\) mapInstance\.addLayer\(\{ id: "db-households".*?"circle-opacity": 0\.9 \} \}\);', re.S)
FUNC_ANCHOR = "      async function loadBackendLayers() {"


def main():
    if not TARGET.exists():
        sys.exit(f"Cannot find {TARGET}.")
    text = TARGET.read_text(encoding="utf-8")
    if "house-cardboard" in text:
        sys.exit("The house icon is already installed. Nothing to do.")
    if "loadBackendLayers" not in text:
        sys.exit("Run patch_index.py first: the backend layers are not in this index.html yet.")
    found = (len(OLD_LAYER.findall(text)), text.count(FUNC_ANCHOR))
    if found != (1, 1):
        sys.exit(f"Stopped without changing anything: expected 1 household layer and 1 function, found {found}.\n"
                 "Send me the lines around 'db-households' in index.html.")
    shutil.copyfile(TARGET, TARGET.with_name(TARGET.name + ".bak2"))
    text = OLD_LAYER.sub(lambda m: NEW_LAYER, text, count=1)
    text = text.replace(FUNC_ANCHOR, HELPER + FUNC_ANCHOR, 1)
    TARGET.write_text(text, encoding="utf-8")
    print("Patched", TARGET, "(backup saved as", TARGET.name + ".bak2)")


if __name__ == "__main__":
    main()
