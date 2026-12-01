import re
import shutil
import sys

PATH = "index.html"
MARKER = "db-house-icons"

PATTERN = re.compile(
    r'if \(!mapInstance\.getLayer\("db-households"\)\) mapInstance\.addLayer\(\{ id: "db-households".*?"circle-opacity": 0\.9 \} \}\);',
    re.DOTALL,
)

with open(PATH, "r", encoding="utf-8", newline="") as f:
    text = f.read()

if MARKER in text:
    print("Already patched. Nothing to do.")
    sys.exit(0)

matches = PATTERN.findall(text)
if len(matches) != 1:
    print(f"Stopped without changing anything: expected 1 match for the household layer, found {len(matches)}.")
    print("Send me this message.")
    sys.exit(1)

nl = "\r\n" if "\r\n" in text else "\n"

block = """/* db-house-icons */
if (!mapInstance.getLayer("db-households")) {
  const houseColors = [...new Set(backendMap.households.features.map(f => f.properties.color))];
  houseColors.forEach(color => {
    const imageId = "house-" + color;
    if (mapInstance.hasImage(imageId)) return;
    const size = 32;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext("2d");
    g.beginPath();
    g.moveTo(16, 3); g.lineTo(30, 16); g.lineTo(26, 16); g.lineTo(26, 29);
    g.lineTo(6, 29); g.lineTo(6, 16); g.lineTo(2, 16); g.closePath();
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 2.5;
    g.lineJoin = "round";
    g.strokeStyle = "#ffffff";
    g.stroke();
    g.fillStyle = "#ffffff";
    g.fillRect(13, 19, 6, 10);
    mapInstance.addImage(imageId, g.getImageData(0, 0, size, size), { pixelRatio: 2 });
  });
  mapInstance.addLayer({ id: "db-households", source: "db-households", type: "symbol",
    layout: {
      "icon-image": ["concat", "house-", ["get", "color"]],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.5, 15, 1, 18, 1.5],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true
    } });
}"""

m = PATTERN.search(text)
line_start = text.rfind("\n", 0, m.start()) + 1
indent = text[line_start:m.start()]
if indent.strip():
    indent = ""

replacement = nl.join((indent + line) if i > 0 else line for i, line in enumerate(block.splitlines()))
new_text = text[:m.start()] + replacement + text[m.end():]

shutil.copyfile(PATH, PATH + ".bak4")
with open(PATH, "w", encoding="utf-8", newline="") as f:
    f.write(new_text)

print(f"Patched {PATH} (backup saved as {PATH}.bak4)")
