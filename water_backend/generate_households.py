"""Creates one household per consumer in each barangay (the September 2026 counts),
placed at random around the barangay's map point.

POSITIONS ARE SIMULATED (households.simulated = 1) until real GPS points replace them.
Re-running replaces only the simulated households; real ones you add are kept.
"""
import math
import random

from db import connect, init_db

SEED = 2026                 # same seed -> same layout every run
MIN_SPACING_M = 10          # no two houses closer than this within a barangay
M_PER_DEG = 111_320
# Coastal barangays: houses are placed on the inland (east) side so none land in the sea.
# This is an assumption from the map; adjust if a barangay looks wrong.
COASTAL = {"Poblacion", "San Roque", "Palanas", "Guiwanon", "Looc"}


def generate():
    init_db()
    rng = random.Random(SEED)
    summary = []
    with connect() as con:
        con.execute("DELETE FROM households WHERE simulated = 1 AND is_scenario = 0")
        barangays = con.execute("""SELECT b.id, b.name, b.lat, b.lon, c.count
                                   FROM barangays b JOIN consumers c ON c.barangay_id = b.id
                                   ORDER BY b.name""").fetchall()
        for b in barangays:
            n = b["count"] or 0
            radius = 120 + 14 * math.sqrt(n)            # spread grows with the number of houses
            placed, grid = 0, set()
            for i in range(1, n + 1):
                lat = lon = None
                if b["lat"] is not None:
                    for _ in range(200):                # retry until spacing is respected
                        r = radius * math.sqrt(rng.random())
                        t = rng.uniform(-math.pi / 2, math.pi / 2) if b["name"] in COASTAL else rng.uniform(0, 2 * math.pi)
                        dx, dy = r * math.cos(t), r * math.sin(t)
                        cell = (round(dx / MIN_SPACING_M), round(dy / MIN_SPACING_M))
                        near = any((cell[0] + a, cell[1] + c) in grid for a in (-1, 0, 1) for c in (-1, 0, 1))
                        if not near:
                            grid.add(cell)
                            lat = b["lat"] + dy / M_PER_DEG
                            lon = b["lon"] + dx / (M_PER_DEG * math.cos(math.radians(b["lat"])))
                            break
                con.execute("""INSERT INTO households
                               (code, barangay_id, status, lat, lon, simulated, is_scenario)
                               VALUES (?,?,?,?,?,1,0)""",
                            (f"B{b['id']:02d}-{i:04d}", b["id"], "Active", lat, lon))
                placed += lat is not None
            summary.append((b["name"], n, placed))
    for name, n, placed in summary:
        note = "" if placed == n else "  (no map point for this barangay: saved without coordinates)"
        print(f"{name:16} consumers {n:>4} -> households {n:>4}, placed on map {placed:>4}{note}")
    print("Total households:", sum(n for _, n, _ in summary))


if __name__ == "__main__":
    generate()
