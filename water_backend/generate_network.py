"""Builds a SCHEMATIC water network and stores it in the `pipes` table:

  trunk   (steel, 150 mm)  water source -> into its barangay
  branch  (steel, 100 mm)  main line spreading through the households (a spanning tree)
  service (PE hose, 20 mm) one small hose from the nearest main to EACH house
  facility (PE, 50/32 mm) one service line from the nearest main to EACH facility

Also gives any water source without coordinates a SIMULATED position, 300-700 m east
(inland) of its barangay point. Sources that already have positions are never moved.
Barangays with households but no listed source (San Roque) are fed by the nearest barangay
that has sources (Poblacion's spring is named "Banahaw-San Roque Spring"). Check that assumption.

Pipe routes are straight-line and SCHEMATIC, not surveyed. Re-running replaces only the
generated pipes (status 'schematic'); pipes you enter yourself are kept.

Run:  python generate_network.py
"""
import json
import math
import random

from db import connect, init_db

SEED = 11
M = 111_320
HOUSES_PER_BRANCH_HUB = 30


def to_xy(lat, lon, lat0, lon0):
    return ((lon - lon0) * M * math.cos(math.radians(lat0)), (lat - lat0) * M)


def to_ll(x, y, lat0, lon0):
    return (lat0 + y / M, lon0 + x / (M * math.cos(math.radians(lat0))))


def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def kmeans(points, k, rng, iters=15):
    centers = rng.sample(points, k)
    for _ in range(iters):
        groups = [[] for _ in centers]
        for p in points:
            groups[min(range(len(centers)), key=lambda i: dist(p, centers[i]))].append(p)
        centers = [(sum(p[0] for p in g) / len(g), sum(p[1] for p in g) / len(g)) if g else centers[i]
                   for i, g in enumerate(groups)]
    return centers


def prim(nodes):
    """Minimum spanning tree over node positions, grown from node 0. Returns (i, j) edges."""
    inside, edges = {0}, []
    while len(inside) < len(nodes):
        i, j = min(((i, j) for i in inside for j in range(len(nodes)) if j not in inside),
                   key=lambda e: dist(nodes[e[0]], nodes[e[1]]))
        inside.add(j)
        edges.append((i, j))
    return edges


def nearest_on_segment(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length2 = dx * dx + dy * dy
    t = 0 if length2 == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2))
    q = (a[0] + t * dx, a[1] + t * dy)
    return q, dist(p, q)


def ensure_columns(con):
    cols = {r["name"] for r in con.execute("PRAGMA table_info(pipes)")}
    if "pipe_type" not in cols:
        con.execute("ALTER TABLE pipes ADD COLUMN pipe_type TEXT")
    if "household_id" not in cols:
        con.execute("ALTER TABLE pipes ADD COLUMN household_id INTEGER")


def generate():
    init_db()
    rng = random.Random(SEED)
    with connect() as con:
        ensure_columns(con)
        bar = {r["id"]: dict(r) for r in con.execute("SELECT id, name, lat, lon FROM barangays")}

        # 1) give unplaced sources a simulated position
        placed = 0
        for s in con.execute("SELECT id, barangay_id FROM water_sources WHERE lat IS NULL").fetchall():
            b = bar[s["barangay_id"]]
            if b["lat"] is None:
                continue
            r, t = rng.uniform(300, 700), rng.uniform(-math.pi / 3, math.pi / 3)
            con.execute("UPDATE water_sources SET lat=?, lon=?, remarks='Position simulated' WHERE id=?",
                        (b["lat"] + r * math.sin(t) / M, b["lon"] + r * math.cos(t) / (M * math.cos(math.radians(b["lat"]))), s["id"]))
            placed += 1
        print(f"Placed {placed} water sources with simulated positions.")

        sources, houses = {}, {}
        for s in con.execute("SELECT id, name, barangay_id, lat, lon FROM water_sources WHERE lat IS NOT NULL"):
            sources.setdefault(s["barangay_id"], []).append(dict(s))
        for h in con.execute("""SELECT id, code, barangay_id, lat, lon FROM households
                                WHERE lat IS NOT NULL AND is_scenario=0"""):
            houses.setdefault(h["barangay_id"], []).append(dict(h))
        facilities = [dict(r) for r in con.execute(
            "SELECT id, category, name, barangay, lat, lon FROM facilities ORDER BY category, name"
        )]
        barangay_ids = {row["name"].casefold(): bid for bid, row in bar.items()}

        # 2) decide which barangay's sources feed which households
        groups = {}
        for bid, hh in houses.items():
            if bid in sources:
                groups.setdefault(bid, []).append(bid)
            elif bar[bid]["lat"] is not None and sources:
                feeder = min(sources, key=lambda sid: dist(to_xy(bar[bid]["lat"], bar[bid]["lon"], bar[sid]["lat"], bar[sid]["lon"]), (0, 0)))
                groups.setdefault(feeder, []).append(bid)
                print(f"  {bar[bid]['name']} has no listed source: connected to {bar[feeder]['name']}'s network (assumption).")

        con.execute("DELETE FROM pipes WHERE status = 'schematic' AND is_scenario=0")
        totals = {"trunk": 0, "branch": 0, "service": 0}
        length = {"trunk": 0.0, "branch": 0.0, "service": 0.0}
        main_segments = []

        def add(name, kind, diameter, material, sid, bid, hid, pts, lat0, lon0):
            coords = [[round(to_ll(x, y, lat0, lon0)[1], 7), round(to_ll(x, y, lat0, lon0)[0], 7)] for x, y in pts]
            con.execute("""INSERT INTO pipes
                           (name, source_id, barangay_id, diameter_mm, material, status, coordinates,
                            pipe_type, household_id, is_scenario)
                           VALUES (?,?,?,?,?,'schematic',?,?,?,0)""",
                        (name, sid, bid, diameter, material, json.dumps(coords), kind, hid))
            line_length = sum(dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
            if kind in totals:
                totals[kind] += 1
                length[kind] += line_length
            if kind in ("trunk", "branch"):
                main_segments.append(coords)
            return line_length

        for feeder, served in groups.items():
            lat0, lon0 = bar[feeder]["lat"], bar[feeder]["lon"]
            hh = [h for bid in served for h in houses[bid]]
            hxy = [to_xy(h["lat"], h["lon"], lat0, lon0) for h in hh]
            cx, cy = sum(p[0] for p in hxy) / len(hxy), sum(p[1] for p in hxy) / len(hxy)
            hub = min(hxy, key=lambda p: dist(p, (cx, cy)))
            k = max(1, min(len(hxy), round(len(hxy) / HOUSES_PER_BRANCH_HUB)))
            nodes = [hub] + [to_xy(s["lat"], s["lon"], lat0, lon0) for s in sources[feeder]] + kmeans(hxy, k, rng)
            n_src = len(sources[feeder])
            edges = prim(nodes)
            segs = []
            for n, (i, j) in enumerate(edges, 1):
                src_node = j if 1 <= j <= n_src else (i if 1 <= i <= n_src else None)
                if src_node is not None:
                    s = sources[feeder][src_node - 1]
                    add(f"Trunk main - {s['name']}", "trunk", 150, "Steel", s["id"], feeder, None, [nodes[i], nodes[j]], lat0, lon0)
                else:
                    add(f"Branch main {n} - {bar[feeder]['name']}", "branch", 100, "Steel", None, feeder, None, [nodes[i], nodes[j]], lat0, lon0)
                segs.append((nodes[i], nodes[j]))
            for h, p in zip(hh, hxy):
                best = min((nearest_on_segment(p, a, b) for a, b in segs), key=lambda r: r[1])
                add(f"Service hose - {h['code']}", "service", 20, "PE hose", None, h["barangay_id"], h["id"], [best[0], p], lat0, lon0)

        facility_counts = {"school": 0, "barangay_hall": 0, "commercial": 0}
        facility_lengths = []
        facility_diameters = {"school": 50, "barangay_hall": 50, "commercial": 32}
        for facility in facilities:
            if facility["lat"] is None or facility["lon"] is None:
                print(f"Skipped facility without coordinates: {facility['name']}")
                continue
            if not main_segments:
                print(f"Skipped facility without a trunk or branch main: {facility['name']}")
                continue

            facility_point = (0, 0)
            nearest = None
            for segment in main_segments:
                a_lon, a_lat = segment[0]
                b_lon, b_lat = segment[-1]
                a = to_xy(a_lat, a_lon, facility["lat"], facility["lon"])
                b = to_xy(b_lat, b_lon, facility["lat"], facility["lon"])
                point_on_main, distance = nearest_on_segment(facility_point, a, b)
                if nearest is None or distance < nearest[0]:
                    nearest = (distance, point_on_main)

            category = facility["category"]
            line_name = f"Facility line - {facility['name']}"
            barangay_id = barangay_ids.get(facility["barangay"].casefold()) if facility["barangay"] else None
            line_length = add(
                line_name, "facility", facility_diameters[category], "PE", None, barangay_id, None,
                [nearest[1], facility_point], facility["lat"], facility["lon"]
            )
            facility_counts[category] += 1
            facility_lengths.append((line_name, line_length))

        print("\nGenerated pipes:")
        for kind in ("trunk", "branch", "service"):
            print(f"  {kind:8} {totals[kind]:>5} pipes, {length[kind] / 1000:6.2f} km total")
        if totals["service"]:
            print(f"  average hose length: {length['service'] / totals['service']:.0f} m")
        print("\nGenerated facility service lines (schematic; facility positions may be simulated):")
        for category in ("school", "barangay_hall", "commercial"):
            print(f"  {category:12} {facility_counts[category]:>4} lines")
        if facility_lengths:
            average_length = sum(length_m for _, length_m in facility_lengths) / len(facility_lengths)
            longest_name, longest_length = max(facility_lengths, key=lambda row: row[1])
            print(f"  average line length: {average_length:.0f} m")
            print(f"  longest line: {longest_name} ({longest_length:.0f} m)")
            for name, length_m in facility_lengths:
                if length_m > 300:
                    print(f"  WARNING: {name} is {length_m:.0f} m long (>300 m).")


if __name__ == "__main__":
    generate()
