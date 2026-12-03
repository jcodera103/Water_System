"use strict";

function field(label, name, value, type, attrs) {
  const required = ["location", "latitude", "longitude", "barangay"].includes(name) ? "" : "required";
  return `<div class="field"><label for="record-${name}">${label}</label><input id="record-${name}" name="${name}" type="${type || "text"}" value="${html(value ?? "")}" ${attrs || ""} ${required}></div>`;
}

function selectField(label, name, value, options) {
  return `<div class="field"><label for="record-${name}">${label}</label><select id="record-${name}" name="${name}" required>${options.map(option => `<option ${option === value ? "selected" : ""}>${html(option)}</option>`).join("")}</select></div>`;
}

function openModal(type, id) {
  modalType = type;
  editId = id || "";
  const existing = id ? ({ source: state.sources, area: state.areas, school: state.schools, barangay: state.barangays }[type] || []).find(row => row.id === id) : null;
  const title = `${existing ? "Edit" : "Add"} ${{ source: "water source", area: "area record", school: "school", barangay: "barangay" }[type]}`;
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalSub").textContent = type === "source" ? "Enter the daily production, available volume, storage, and distribution. Coordinates and a served barangay are optional and only used for map placement." : type === "area" ? "Enter an area's household and resident totals." : type === "school" ? "Enter the school name as it should appear in the list." : "Enter the barangay name and its map point in decimal degrees. The point is used for search and map focus.";
  document.getElementById("modalSave").textContent = existing ? "Save changes" : "Add record";
  if (type === "school" || type === "barangay") {
    document.getElementById("modalFields").innerHTML = type === "school"
      ? `<div class="form-grid">${field("School name", "name", existing?.name || "")}</div>`
      : `<div class="form-grid">${field("Barangay name", "name", existing?.name || "")}${selectField("Place type", "type", existing?.type || "village", ["village", "quarter"])}${field("Latitude", "latitude", existing?.lat ?? "", "number", 'min="-90" max="90" step="any" required')}${field("Longitude", "longitude", existing?.lon ?? "", "number", 'min="-180" max="180" step="any" required')}</div>`;
    document.getElementById("modalBackdrop").classList.add("open");
    setTimeout(() => document.querySelector("#modalFields input, #modalFields select")?.focus(), 0);
    return;
  }
  document.getElementById("modalFields").innerHTML = type === "source"
    ? `<div class="form-grid">${field("Source name", "name", existing?.name || "")}${selectField("Source type", "type", existing?.type || "Spring", ["Spring", "Deep well", "Reservoir", "Storage tank", "Other"])}${field("Daily production (L/day)", "production", existing?.production ?? "", "number", 'min="0" max="1000000000" step="1"')}${field("Daily available supply (L/day)", "available", existing?.available ?? "", "number", 'min="0" max="1000000000" step="1"')}${field("Storage capacity (m³)", "storage", existing?.storage ?? "0", "number", 'min="0" max="1000000000" step="0.1"')}${field("Daily distribution (L/day)", "distribution", existing?.distribution ?? "0", "number", 'min="0" max="1000000000" step="1"')}${field("Location note (optional)", "location", existing?.location || "")}${field("Latitude (optional)", "latitude", existing?.latitude ?? "", "number", 'min="-90" max="90" step="any"')}${field("Longitude (optional)", "longitude", existing?.longitude ?? "", "number", 'min="-180" max="180" step="any"')}${field("Served barangay (optional)", "barangay", existing?.barangay || "", "text", 'list="barangayOptions" placeholder="Use a mapped barangay name"')}<datalist id="barangayOptions">${barangayNames.map(name => `<option value="${html(name)}"></option>`).join("")}</datalist></div>`
    : `<div class="form-grid">${field("Area / barangay name", "name", existing?.name || "")}${field("Number of households", "households", existing?.households ?? "", "number", 'min="0" max="10000000" step="1"')}${field("Number of residents", "population", existing?.population ?? "", "number", 'min="0" max="100000000" step="1"')}</div>`;
  document.getElementById("modalBackdrop").classList.add("open");
  setTimeout(() => document.querySelector("#modalFields input, #modalFields select")?.focus(), 0);
}

function closeModal() {
  document.getElementById("modalBackdrop").classList.remove("open");
  document.getElementById("recordForm").reset();
  editId = "";
}
