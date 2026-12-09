"""Places each barangay's households (= its consumers) on REAL OpenStreetMap geometry.

Order of preference for every barangay:
  1. mapped buildings (building centroids, houses/'yes' only)
  2. points beside mapped roads (10-18 m off the centerline)
  3. random scatter around the barangay point (last resort)
Houses are weighted toward the barangay center and kept >= 10 m apart.
Positions are still SIMULATED (we do not know which building is which consumer),
but they sit on real buildings/roads and never in the sea.

First run needs internet (downloads OSM data, then caches it in osm_cache.json).
Run:  python realistic_households.py
"""
import json
import math
import random
import time
import urllib.parse
import urllib.request
from pathlib import Path

from db import connect, init_db

SEED = 2026
BBOX = (9.53, 123.29, 9.63, 123.38)           # south, west, north, east (Ginatilan area)
ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
CACHE = Path(__file__).with_name("osm_cache.json")
M_PER_DEG = 111_320
MAX_R = 1800            # a building/road point farther than this from any barangay point is ignored
MIN_SPACING = 10        # meters between two houses
SKIP_BUILDINGS = {"commercial", "industrial", "retail", "school", "church", "chapel", "civic", "public",
                  "government", "hospital", "warehouse", "shed", "garage", "garages", "roof", "service",
                  "barn", "farm_auxiliary", "kindergarten", "university", "mosque", "hotel", "transportation"}
ROAD_TYPES = "primary|secondary|tertiary|unclassified|residential|service|track"


def meters(lat1, lon1, lat2, lon2):
    return math.hypot((lat2 - lat1) * M_PER_DEG, (lon2 - lon1) * M_PER_DEG * math.cos(math.radians(lat1)))


def overpass(query):
    last = None
    for endpoint in ENDPOINTS:
        for _ in range(2):
            try:
                req = urllib.request.Request(endpoint, data=urllib.parse.urlencode({"data": query}).encode(),
                                             headers={"User-Agent": "GinatilanWaterSystem/1.0"})
                with urllib.request.urlopen(req, timeout=120) as response:
                    return json.load(response)
            except Exception as error:      # network/timeouts: try the next attempt or mirror
                last = error
                time.sleep(3)
    raise RuntimeError(f"OpenStreetMap (Overpass) is unreachable: {last}")


def fetch_osm():
    if CACHE.exists():
        print("Using cached OpenStreetMap data:", CACHE.name)
        return json.loads(CACHE.read_text(encoding="utf-8"))
    s, w, n, e = BBOX
    mid_lat, mid_lon = (s + n) / 2, (w + e) / 2
    tiles = [(s, w, mid_lat, mid_lon), (s, mid_lon, mid_lat, e), (mid_lat, w, n, mid_lon), (mid_lat, mid_lon, n, e)]
    buildings, roads, seen = [], [], set()
    for i, (a, b, c, d) in enumerate(tiles, 1):
        print(f"Downloading OpenStreetMap tile {i}/4 ...")
        for el in overpass(f'[out:json][timeout:90];way["building"]({a},{b},{c},{d});out center tags;')["elements"]:
            center, kind = el.get("center"), (el.get("tags") or {}).get("building", "yes")
            key = (round(center["lat"], 6), round(center["lon"], 6)) if center else None
            if center and kind not in SKIP_BUILDINGS and key not in seen:
                seen.add(key)
                buildings.append([center["lat"], center["lon"]])
        for el in overpass(f'[out:json][timeout:90];way["highway"~"^({ROAD_TYPES})$"]({a},{b},{c},{d});out geom;')["elements"]:
            if el.get("geometry"):
                roads.append([[p["lat"], p["lon"]] for p in el["geometry"]])
    data = {"buildings": buildings, "roads": roads}
    CACHE.write_text(json.dumps(data), encoding="utf-8")
    print(f"Downloaded {len(buildings)} buildings and {len(roads)} road segments (cached).")
    return data


def nearest(points, lat, lon):
    best, best_d = None, 1e12
    for name, (plat, plon) in points.items():
        d = meters(plat, plon, lat, lon)
        if d < best_d:
            best, best_d = name, d
    return best, best_d


def road_points(roads, rng):
    """Points every ~12 m along each road, pushed 10-18 m to a random side."""
    out = []
    for line in roads:
        for (la1, lo1), (la2, lo2) in zip(line, line[1:]):
            length = meters(la1, lo1, la2, lo2)
            if length < 1:
                continue
            ang = math.atan2((la2 - la1) * M_PER_DEG, (lo2 - lo1) * M_PER_DEG * math.cos(math.radians(la1)))
            for k in range(max(1, int(length // 12))):
                t = (k + 0.5) / max(1, int(length // 12))
                side = rng.choice((-1, 1)) * rng.uniform(10, 18)
                lat = la1 + (la2 - la1) * t + (side * math.sin(ang + math.pi / 2)) / M_PER_DEG
                lon = lo1 + (lo2 - lo1) * t + (side * math.cos(ang + math.pi / 2)) / (M_PER_DEG * math.cos(math.radians(la1)))
                out.append((lat, lon))
    return out


def pick(candidates, center, need, taken, rng, scale):
    """Weighted pick (closer to center = likelier), keeping MIN_SPACING from already chosen points."""
    keyed = sorted(((rng.random() ** (1 / max(1e-6, math.exp(-meters(center[0], center[1], la, lo) / scale))), (la, lo))
                    for la, lo in candidates), reverse=True)
    chosen = []
    for _, (la, lo) in keyed:
        if len(chosen) >= need:
            break
        cell = (round((la - center[0]) * M_PER_DEG / MIN_SPACING), round((lo - center[1]) * M_PER_DEG / MIN_SPACING))
        if any((cell[0] + a, cell[1] + b) in taken for a in (-1, 0, 1) for b in (-1, 0, 1)):
            continue
        taken.add(cell)
        chosen.append((la, lo))
    return chosen


def scatter(center, n, radius, taken, rng):
    out = []
    for _ in range(n * 40):
        if len(out) >= n:
            break
        r, t = radius * math.sqrt(rng.random()), rng.uniform(-math.pi / 2, math.pi / 2)   # inland (east) side
        la = center[0] + r * math.sin(t) / M_PER_DEG
        lo = center[1] + r * math.cos(t) / (M_PER_DEG * math.cos(math.radians(center[0])))
        cell = (round((la - center[0]) * M_PER_DEG / MIN_SPACING), round((lo - center[1]) * M_PER_DEG / MIN_SPACING))
        if not any((cell[0] + a, cell[1] + b) in taken for a in (-1, 0, 1) for b in (-1, 0, 1)):
            taken.add(cell)
            out.append((la, lo))
    return out


def generate():
    init_db()
    osm = fetch_osm()
    rng = random.Random(SEED)
    with connect() as con:
        all_points = {r["name"]: (r["lat"], r["lon"]) for r in con.execute(
            "SELECT name, lat, lon FROM barangays WHERE lat IS NOT NULL")}
        cons = {r["name"]: (r["id"], r["count"]) for r in con.execute(
            "SELECT b.name, b.id, c.count FROM barangays b JOIN consumers c ON c.barangay_id=b.id")}
        # give every OSM building / road point to its nearest barangay point
        b_by, r_by = {n: [] for n in all_points}, {n: [] for n in all_points}
        for la, lo in osm["buildings"]:
            name, d = nearest(all_points, la, lo)
            if d <= MAX_R:
                b_by[name].append((la, lo))
        for la, lo in road_points(osm["roads"], rng):
            name, d = nearest(all_points, la, lo)
            if d <= MAX_R:
                r_by[name].append((la, lo))

        con.execute("DELETE FROM households WHERE simulated = 1 AND is_scenario = 0")
        total = 0
        for name, (bid, n) in sorted(cons.items()):
            n = n or 0
            center = all_points.get(name)
            placed = []                                  # (lat, lon, source)
            if center:
                taken, scale = set(), 350 + 25 * math.sqrt(n)
                for la, lo in pick(b_by[name], center, n, taken, rng, scale):
                    placed.append((la, lo, "osm_building"))
                for la, lo in pick(r_by[name], center, n - len(placed), taken, rng, scale):
                    placed.append((la, lo, "osm_road"))
                for la, lo in scatter(center, n - len(placed), 150 + 14 * math.sqrt(n), taken, rng):
                    placed.append((la, lo, "random"))
            placed += [(None, None, "random")] * (n - len(placed))      # no map point (e.g. Looc, Malabuyoc)
            for i, (la, lo, src) in enumerate(placed, 1):
                con.execute("""INSERT INTO households
                               (code, barangay_id, status, lat, lon, simulated, position_source, is_scenario)
                               VALUES (?,?,?,?,?,1,?,0)""", (f"B{bid:02d}-{i:04d}", bid, "Active", la, lo, src))
            kinds = {k: sum(1 for p in placed if p[2] == k) for k in ("osm_building", "osm_road", "random")}
            print(f"{name:16} households {n:>4} | buildings {kinds['osm_building']:>4} | roads {kinds['osm_road']:>4} | random {kinds['random']:>4}")
            total += n
    print("Total households:", total)


if __name__ == "__main__":
    generate()
