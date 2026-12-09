"use strict";

const KEY = "ginatilan-water-demo-v1";

const MONITOR_KEY = "ginatilan-barangay-water-records-v1";

const MONITOR_PERIODS = [
  { key: "2023", label: "2023" },
  { key: "2024", label: "2024" },
  { key: "2025", label: "2025" },
  { key: "2026", label: "January–August 2026" }
];

const MONITOR_REPORTED_TOTALS = { "2023": 460535, "2024": 758690, "2025": 698067, "2026": 525358 };

const monitorInitial = {
  nextId: 1,
  consumption: [
    { id: "mc1", name: "Calabawan", "2023": 23250, "2024": 26984, "2025": 25509, "2026": 16529, remarks: "" },
    { id: "mc2", name: "Cambagte", "2023": 76, "2024": 49, "2025": 107, "2026": 38, remarks: "" },
    { id: "mc3", name: "Cañorong", "2023": 3446, "2024": 5821, "2025": 6697, "2026": 5739, remarks: "" },
    { id: "mc4", name: "Guiwanon", "2023": 38956, "2024": 115172, "2025": 94955, "2026": 66493, remarks: "" },
    { id: "mc5", name: "Looc", "2023": 33458, "2024": 61443, "2025": 63681, "2026": 49034, remarks: "" },
    { id: "mc6", name: "Malatbo", "2023": 10463, "2024": 17795, "2025": 15677, "2026": 9996, remarks: "" },
    { id: "mc7", name: "Mangaco", "2023": 12580, "2024": 9643, "2025": 13696, "2026": 5861, remarks: "" },
    { id: "mc8", name: "Palanas", "2023": 70167, "2024": 91556, "2025": 92213, "2026": 84716, remarks: "" },
    { id: "mc9", name: "Poblacion", "2023": 230911, "2024": 289736, "2025": 288579, "2026": 193522, remarks: "" },
    { id: "mc10", name: "Salamanca", "2023": 1438, "2024": 2069, "2025": 46887, "2026": 1724, remarks: "" },
    { id: "mc11", name: "San Roque", "2023": 35032, "2024": 136675, "2025": 13332, "2026": 90605, remarks: "" },
    { id: "mc12", name: "Looc, Malabuyoc", "2023": 758, "2024": 1747, "2025": 1734, "2026": 1101, remarks: "" }
  ],
  consumers: [
    { id: "mu1", name: "Calabawan", count: 87, date: "As of September 2026", remarks: "" },
    { id: "mu2", name: "Cambagte", count: 1, date: "As of September 2026", remarks: "" },
    { id: "mu3", name: "Cañorong", count: 39, date: "As of September 2026", remarks: "" },
    { id: "mu4", name: "Guiwanon", count: 207, date: "As of September 2026", remarks: "" },
    { id: "mu5", name: "Looc", count: 193, date: "As of September 2026", remarks: "" },
    { id: "mu6", name: "Malatbo", count: 95, date: "As of September 2026", remarks: "" },
    { id: "mu7", name: "Mangaco", count: 85, date: "As of September 2026", remarks: "" },
    { id: "mu8", name: "Palanas", count: 378, date: "As of September 2026", remarks: "" },
    { id: "mu9", name: "Poblacion", count: 702, date: "As of September 2026", remarks: "" },
    { id: "mu10", name: "Salamanca", count: 26, date: "As of September 2026", remarks: "" },
    { id: "mu11", name: "San Roque", count: 437, date: "As of September 2026", remarks: "" },
    { id: "mu12", name: "Looc, Malabuyoc", count: 17, date: "As of September 2026", remarks: "" }
  ],
  assignedSources: [
    ["Calabawan", "Inambakan Source"], ["Calabawan", "Kasaksakan Source 1"], ["Calabawan", "Kasaksakan Source 2"], ["Calabawan", "Kasaksakan Source 3"], ["Calabawan", "Kampooc Source"], ["Calabawan", "Bulo-Bulo Spring 1"], ["Calabawan", "Bulo-Bulo Spring 2"], ["Calabawan", "Bulo-Bulo Spring 3"],
    ["Cambagte", "Huyong-Huyong Spring 1"], ["Cambagte", "Huyong-Huyong Spring 2"], ["Cambagte", "Tambakan Spring 1"], ["Cambagte", "Tambakan Spring 2"], ["Cambagte", "Tambakan Spring 3"],
    ["Cañorong", "Upper Cantias Spring"], ["Cañorong", "Cantias Spring 2"], ["Cañorong", "Bulo-Bulo Spring"],
    ["Guiwanon", "Tinundan Spring"], ["Looc", "Hilog Spring"],
    ["Malatbo", "Kangalsi Spring"], ["Malatbo", "Ka-Botoy Spring"], ["Malatbo", "Kasaksakan Spring"], ["Malatbo", "Sima Spring"],
    ["Mangaco", "Navy Spring"], ["Mangaco", "Kamongco Spring"], ["Mangaco", "Kabalingkong Spring"], ["Mangaco", "Talawagan Spring"],
    ["Palanas", "Banahaw Spring"], ["Palanas", "Ka-Ading Spring"], ["Palanas", "Ka-Meyon Spring"], ["Palanas", "Tamba Spring"], ["Palanas", "Makupa Spring"], ["Palanas", "Ka-Ipilan Spring"], ["Palanas", "Linao Spring"],
    ["Poblacion", "Banahaw-San Roque Spring"],
    ["Salamanca", "Bayabas Spring"], ["Salamanca", "Bandera Spring"], ["Salamanca", "Semie 1 Spring"], ["Salamanca", "Bamboo Spring"]
  ].map((item, index) => ({ id: `ms${index + 1}`, barangay: item[0], name: item[1], type: "", status: "", remarks: "" }))
};

const barangayNames = ["Anao", "Cagsing", "Calabawan", "Cañorong", "Cambagte", "Campisong", "Guiwanon", "Looc", "Malatbo", "Mangaco", "Poblacion", "Salamanca", "San Roque", "Palanas"];

const barangayLocationRecords = [
  ["Anao", "village", 9.6045713, 123.3494431, 3674533926],
  ["Cagsing", "village", 9.5827103, 123.3432215, 8869459959],
  ["Calabawan", "village", 9.5674270, 123.3334039, 10125275658],
  ["Cañorong", "village", 9.5474936, 123.3456833, 8870817963],
  ["Cambagte", "village", 9.5810045, 123.3603072, 8869440991],
  ["Campisong", "village", 9.6070666, 123.3341221, 8870729657],
  ["Guiwanon", "village", 9.5884660, 123.3166789, 8870822749],
  ["Looc", "village", 9.6036615, 123.3186873, 8870822754],
  ["Malatbo", "village", 9.5746101, 123.3291962, 10125284550],
  ["Mangaco", "village", 9.5606257, 123.3459842, 8870875823],
  ["Poblacion", "quarter", 9.5709393, 123.3139456, 9641893768],
  ["Salamanca", "village", 9.5917769, 123.3581125, 8870891165],
  ["San Roque", "quarter", 9.5664498, 123.3120006, 8870711903],
  ["Palanas", "village", 9.5529050, 123.3159247, 8870818033]
];

const verifiedDestinations = [
  { name: "Inambakan Falls", lat: 9.5685884, lon: 123.3384531, osmId: 1913636049, osmType: "node", kind: "Waterfall" },
  { name: "Kabutongan Falls", lat: 9.6137334, lon: 123.3301924, osmId: 6780443286, osmType: "node", kind: "Waterfall" },
  {
    name: "Ginatilan town center · Street View",
    lat: 9.5692142,
    lon: 123.3176995,
    kind: "Street View panorama",
    streetViewUrl: "https://www.google.com/maps/@9.5692142,123.3176995,26a,75y,94.47h,77.08t/data=!3m7!1e1!3m5!1sKNmYmdmXf_rAC-10oVRdpw!2e0!6shttps:%2F%2Fstreetviewpixels-pa.clients6.google.com%2Fv1%2Fthumbnail%3Fcb_client%3Dmaps_sv.tactile%26w%3D900%26h%3D600%26pitch%3D12.922028156414385%26panoid%3DKNmYmdmXf_rAC-10oVRdpw%26yaw%3D94.47213209277051!7i16384!8i8192?entry=ttu",
    streetViewImageUrl: "https://streetviewpixels-pa.clients6.google.com/v1/thumbnail?cb_client=maps_sv.tactile&w=900&h=600&pitch=12.922028156414385&panoid=KNmYmdmXf_rAC-10oVRdpw&yaw=94.47213209277051"
  }
];

const ginatilanCenter = [123.3176995, 9.5692142];

const mapDefaultView = { zoom: 13, pitch: 55, bearing: -18 };

const initial = {
  sample: true,
  sources: [
    { id: "s1", name: "Sample Spring A", type: "Spring", production: 96000, available: 84000, storage: 0, distribution: 76000, location: "Illustrative upland site" },
    { id: "s2", name: "Sample Deep Well A", type: "Deep well", production: 72000, available: 68000, storage: 0, distribution: 61000, location: "Illustrative service area" },
    { id: "s3", name: "Sample Reservoir A", type: "Reservoir", production: 58000, available: 54000, storage: 180, distribution: 49000, location: "Illustrative central zone" },
    { id: "s4", name: "Sample Spring B", type: "Spring", production: 51000, available: 46000, storage: 0, distribution: 41000, location: "Illustrative upland site" },
    { id: "s5", name: "Sample Storage Tank A", type: "Storage tank", production: 0, available: 32000, storage: 95, distribution: 29000, location: "Illustrative distribution point" }
  ],
  areas: [
    { id: "a1", name: "Sample Area A", households: 275, population: 1100 },
    { id: "a2", name: "Sample Area B", households: 240, population: 960 },
    { id: "a3", name: "Sample Area C", households: 315, population: 1260 }
  ],
  perPerson: 68,
  commercial: 10000,
  public: 7000,
  dashOverrides: {},
  threshold: 10,
  popGrowth: 1.2,
  useGrowth: 0.4,
  supplyChange: -0.5,
  schools: [
    { id: "sc1", name: "GINATILAN INTEGRATED SCHOOL (ELEMENTARY)" },
    { id: "sc2", name: "GINATILAN INTEGRATED SCHOOL 2 ( ELEMENTARY)" },
    { id: "sc3", name: "CAÑORONG ELEMENTARY SCHOOL" },
    { id: "sc4", name: "GUIWANON ELEMENTARY SCHOOL" },
    { id: "sc5", name: "GUIWANON HIGH SCHOOL" },
    { id: "sc6", name: "KABATUAN ELEMENTARY SCHOOL" },
    { id: "sc7", name: "KABATUAN ELEMENTARY SCHOOL 2" },
    { id: "sc8", name: "PALANAS DAY CARE CENTER" },
    { id: "sc9", name: "PALANAS ELEMENTARY SCHOOL" },
    { id: "sc10", name: "SALAMANCA ELEMENTARY SCHOOL" },
    { id: "sc11", name: "SALAMANCA NATIONAL HIGH SCHOOL" },
    { id: "sc12", name: "ANTONIO SINGCO SENIOR HIGH SCHOOL" },
    { id: "sc13", name: "MANGACO INTEGRATED SCHOOL" }
  ],
  barangays: barangayLocationRecords.map(([name, type, lat, lon, osmId], index) => ({ id: `b${index + 1}`, name, type, lat, lon, osmId }))
};
