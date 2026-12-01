"""Loads the reference data from the provided sheets. Safe to re-run."""
from db import connect, init_db

# Barangay place points (OpenStreetMap) used by the existing map page.
BARANGAYS = {
    "Anao": (9.6045713, 123.3494431), "Cagsing": (9.5827103, 123.3432215),
    "Calabawan": (9.5674270, 123.3334039), "Cañorong": (9.5474936, 123.3456833),
    "Cambagte": (9.5810045, 123.3603072), "Campisong": (9.6070666, 123.3341221),
    "Guiwanon": (9.5884660, 123.3166789), "Looc": (9.6036615, 123.3186873),
    "Malatbo": (9.5746101, 123.3291962), "Mangaco": (9.5606257, 123.3459842),
    "Poblacion": (9.5709393, 123.3139456), "Salamanca": (9.5917769, 123.3581125),
    "San Roque": (9.5664498, 123.3120006), "Palanas": (9.5529050, 123.3159247),
    "Looc, Malabuyoc": (None, None),   # different municipality; no point provided
}

# m3 (cb/m): 2023, 2024, 2025, Jan-Aug 2026
CONSUMPTION = {
    "Calabawan": (23250, 26984, 25509, 16529), "Cambagte": (76, 49, 107, 38),
    "Cañorong": (3446, 5821, 6697, 5739), "Guiwanon": (38956, 115172, 94955, 66493),
    "Looc": (33458, 61443, 63681, 49034), "Malatbo": (10463, 17795, 15677, 9996),
    "Mangaco": (12580, 9643, 13696, 5861), "Palanas": (70167, 91556, 127213, 84716),
    "Poblacion": (230911, 289736, 288579, 193522), "Salamanca": (1438, 2069, 46887, 1724),
    "San Roque": (35032, 136675, 13332, 90605), "Looc, Malabuyoc": (758, 1747, 1734, 1101),
}
PERIODS = ("2023", "2024", "2025", "2026 (Jan-Aug)")
PRINTED_TOTALS = (460535, 758690, 698067, 525358)

CONSUMERS = {
    "Calabawan": 87, "Cambagte": 1, "Cañorong": 39, "Guiwanon": 207, "Looc": 193,
    "Malatbo": 95, "Mangaco": 85, "Palanas": 378, "Poblacion": 702,
    "Salamanca": 26, "San Roque": 437, "Looc, Malabuyoc": 17,
}

SOURCES = {   # names exactly as printed on the sheet
    "Calabawan": ["Inambakan Source", "Kasaksakan Source 1", "Kasaksakan Source 2",
                  "Kasaksakan Source 3", "Kampoo Source", "Bulo-Bulo Spring 1",
                  "Bulo-Bulo Spring 2", "Bulo-Bulo Spring 3"],
    "Cambagte": ["Huyong-Huyong Spring 1", "Huyong-Huyong Spring 2",
                 "Tambakan Spring 1", "Tambakan Spring 2", "Tambakan Spring 3"],
    "Cañorong": ["Upper Cantias Spring", "Cantias Spring 2", "Bulo-Bulo Spring"],
    "Guiwanon": ["Tinumdan Spring"], "Looc": ["Hilog Spring"],
    "Malatbo": ["Kangalis Spring", "Ka-Botoy Spring", "Kasaksakan Spring", "Sima Spring"],
    "Mangaco": ["Navy Spring", "Kamongco Spring", "Kabalingkong Spring", "Talawgan Spring"],
    "Palanas": ["Banahaw Spring", "Ka-Ading Spring", "Ka-Meyon Spring", "Tamba Spring",
                "Makupa Spring", "Ka-Ipilan Spring", "Linao Spring"],
    "Poblacion": ["Banahaw-San Roque Spring"],
    "Salamanca": ["Bayabas Spring", "Bandera Spring", "Semie 1 Spring", "Bamboo Spring"],
}

SHORTAGES = [  # (year, period, barangays)
    (2024, "April - September", ["Cañorong", "Palanas", "Salamanca"]),
    (2025, "April - June", ["Cañorong", "Palanas", "Salamanca"]),
    (2026, "May - September", ["Cañorong", "Palanas", "Salamanca"]),
]

def seed():
    init_db()
    with connect() as con:
        ids = {}
        for name, (lat, lon) in BARANGAYS.items():
            con.execute("INSERT OR IGNORE INTO barangays (name, lat, lon) VALUES (?,?,?)", (name, lat, lon))
            ids[name] = con.execute("SELECT id FROM barangays WHERE name=?", (name,)).fetchone()[0]
        for name, values in CONSUMPTION.items():
            for period, m3 in zip(PERIODS, values):
                con.execute("INSERT OR REPLACE INTO consumption (barangay_id, period, m3) VALUES (?,?,?)", (ids[name], period, m3))
        for name, count in CONSUMERS.items():
            con.execute("INSERT OR REPLACE INTO consumers (barangay_id, count, as_of) VALUES (?,?,?)", (ids[name], count, "September 2026"))
        for name, sources in SOURCES.items():
            for s in sources:
                con.execute("INSERT OR IGNORE INTO water_sources (name, barangay_id, type) VALUES (?,?,?)", (s, ids[name], None))
        con.execute("DELETE FROM shortages")
        for year, period, names in SHORTAGES:
            for name in names:
                con.execute("INSERT INTO shortages (barangay_id, year, period) VALUES (?,?,?)", (ids[name], year, period))
        # integrity check against the totals printed on the sheet
        for i, (period, printed) in enumerate(zip(PERIODS, PRINTED_TOTALS)):
            calc = sum(v[i] for v in CONSUMPTION.values())
            print(f"{period:16} calculated {calc:>8,} | printed {printed:>8,} | {'OK' if calc == printed else 'MISMATCH'}")
    print("Seeded:", len(BARANGAYS), "barangays,", sum(map(len, SOURCES.values())), "water sources")

if __name__ == "__main__":
    seed()
