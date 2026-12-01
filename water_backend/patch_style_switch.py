import shutil
import sys

PATH = "index.html"
MARKER = "db-restore-on-idle"
ANCHOR = 'document.getElementById("mapStyle").addEventListener("change"'

with open(PATH, "r", encoding="utf-8", newline="") as f:
    text = f.read()

if MARKER in text:
    print("Already patched. Nothing to do.")
    sys.exit(0)

count = text.count(ANCHOR)
if count != 1:
    print(f"Stopped without changing anything: expected 1 match for the style selector, found {count}.")
    print("Send me this message.")
    sys.exit(1)

nl = "\r\n" if "\r\n" in text else "\n"

block = """/* db-restore-on-idle */
let dbRestoring = false;
mapInstance.on("idle", () => {
  if (dbRestoring || !backendMap || mapInstance.getLayer("db-households")) return;
  dbRestoring = true;
  loadBackendLayers().then(() => {
    [["toggleDbHouseholds", ["db-households"]], ["toggleDbSources", ["db-sources", "db-source-labels"]], ["toggleDbBarangays", ["db-barangays"]]].forEach(([cid, ids]) => {
      const box = document.getElementById(cid);
      if (box && !box.checked) ids.forEach(id => { if (mapInstance.getLayer(id)) mapInstance.setLayoutProperty(id, "visibility", "none"); });
    });
  }).finally(() => { dbRestoring = false; });
});
"""

idx = text.index(ANCHOR)
line_start = text.rfind("\n", 0, idx) + 1
indent = text[line_start:idx]
if indent.strip():
    indent = ""

insert = "".join(indent + line + nl for line in block.splitlines())
new_text = text[:line_start] + insert + text[line_start:]

shutil.copyfile(PATH, PATH + ".bak2")
with open(PATH, "w", encoding="utf-8", newline="") as f:
    f.write(new_text)

print(f"Patched {PATH} (backup saved as {PATH}.bak2)")
