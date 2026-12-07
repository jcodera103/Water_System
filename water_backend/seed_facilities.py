"""Seed named non-household facilities and approximate their positions.

OSM name matches are used when available. Other positions are deterministic
simulated points and must not be treated as surveyed locations.
"""
import json
import math
import re
import time
import unicodedata
import urllib.parse
import urllib.request
from difflib import SequenceMatcher
from pathlib import Path

from db import connect, init_db

ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
CACHE = Path(__file__).with_name("facilities_osm_cache.json")
BBOX = (9.53, 123.29, 9.63, 123.38)
TOWN_CENTER = (9.5692142, 123.3176995)
METERS_PER_DEGREE = 111_320
GOLDEN_ANGLE = math.pi * (3 - math.sqrt(5))
GENERIC_NAME_TOKENS = {
    "barangay", "brgy", "care", "center", "centre", "covered", "court",
    "elementary", "hall", "high", "integrated", "national", "school", "senior",
}

FACILITIES = [
    ("school", "GINATILAN INTEGRATED SCHOOL (ELEMENTARY)", None),
    ("school", "GINATILAN INTEGRATED SCHOOL 2 ( ELEMENTARY)", None),
    ("school", "CAÑORONG ELEMENTARY SCHOOL", "Cañorong"),
    ("school", "GUIWANON ELEMENTARY SCHOOL", "Guiwanon"),
    ("school", "GUIWANON HIGH SCHOOL", "Guiwanon"),
    ("school", "KABATUAN ELEMENTARY SCHOOL", None),
    ("school", "KABATUAN ELEMENTARY SCHOOL 2", None),
    ("school", "PALANAS DAY CARE CENTER", "Palanas"),
    ("school", "PALANAS ELEMENTARY SCHOOL", "Palanas"),
    ("school", "SALAMANCA ELEMENTARY SCHOOL", "Salamanca"),
    ("school", "SALAMANCA NATIONAL HIGH SCHOOL", "Salamanca"),
    ("school", "ANTONIO SINGCO SENIOR HIGH SCHOOL", None),
    ("school", "MANGACO INTEGRATED SCHOOL", "Mangaco"),
    ("barangay_hall", "GUIWANON BRGY. HALL", "Guiwanon"),
    ("barangay_hall", "GUIWANON COVERED COURT", "Guiwanon"),
    ("barangay_hall", "PALANAS BRGY. HALL", "Palanas"),
    ("barangay_hall", "POBLACION BRGY. HALL", "Poblacion"),
    ("barangay_hall", "SALAMANCA BRGY. HALL", "Salamanca"),
    ("barangay_hall", "SAN ROQUE BRGY. HALL", "San Roque"),
    ("commercial", "ALOBA, RUNIQUIZA", None),
    ("commercial", "ARANAS, JESUS", None),
    ("commercial", "ATILLO, MERILYN (PURELYN )6", None),
    ("commercial", "ATILLO, MERILYN (PURELYN )5", None),
    ("commercial", "BAHENTING, MARGARITA (BEACH)", None),
    ("commercial", "BARRIGA, RIZA (ECO OIL)", None),
    ("commercial", "BILOCURA, MARICEL ( MOUNTAIN RESORT)", None),
    ("commercial", "BITANGGA, KIM BRYAN", None),
    ("commercial", "PETRO GAZZ VENTURE PHILS.", None),
    ("commercial", "DONQUE, MARBIEN", None),
    ("commercial", "FEHRINGER, MARICEL BEACH", None),
    ("commercial", "FLORES, VICTORINO", None),
    ("commercial", "HANDOG, MARITES", None),
    ("commercial", "M. LHUILLER PAWNSHOP", None),
    ("commercial", "MATAS, TAMMY MACAPOBRE (BAJENTING RESORT)", None),
    ("commercial", "PALAWAN PAWNSHOP", None),
    ("commercial", "QUINTANA, ROGER (RO-EV PHARMACY & GENERAL MERCHANDISE CORP.)", None),
    ("commercial", "SINGCO, WILFIE JOHN ( BAKESHOP)", None),
    ("commercial", "SINGCO, WILFRED", None),
    ("commercial", "SINGCO WILFIE JOHN", None),
    ("commercial", "THIBERT, MARIDEE (SEAJOUR BEACH RESORT)", None),
    ("commercial", "TOLABING, ALDWIN", None),
    ("commercial", "TULABING, EDWIN", None),
    ("commercial", "TUDLAS, GREGG JASON (UNCLE G REFILLING STATION)", None),
    ("commercial", "VILLAREN, KAREN ( HAYAG BEACH)", None),
]


def overpass(query):
    last_error = None
    for endpoint in ENDPOINTS:
        for _ in range(2):
            try:
                request = urllib.request.Request(
                    endpoint,
                    data=urllib.parse.urlencode({"data": query}).encode(),
                    headers={"User-Agent": "GinatilanWaterSystem/1.0"},
                )
                with urllib.request.urlopen(request, timeout=120) as response:
                    return json.load(response)
            except Exception as error:
                last_error = error
                time.sleep(3)
    raise RuntimeError(f"OpenStreetMap (Overpass) is unreachable: {last_error}")


def fetch_osm():
    if CACHE.exists():
        data = json.loads(CACHE.read_text(encoding="utf-8"))
        if not isinstance(data.get("elements"), list):
            raise ValueError(f"{CACHE.name} does not contain an OSM elements list.")
        print("Using cached OpenStreetMap data:", CACHE.name)
        return data

    south, west, north, east = BBOX
    query = (
        f'[out:json][timeout:90];nwr["name"]({south},{west},{north},{east});'
        "out center tags;"
    )
    data = overpass(query)
    if not isinstance(data.get("elements"), list):
        raise ValueError("The OpenStreetMap response does not contain an elements list.")
    CACHE.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    print(f"Downloaded {len(data['elements'])} named OpenStreetMap features (cached).")
    return data


def normalized(value):
    ascii_value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    text = re.sub(r"[^a-z0-9]+", " ", ascii_value.lower()).strip()
    return re.sub(r"\bbrgy\b", "barangay", text)


def name_score(target, candidate):
    target_numbers = re.findall(r"\d+", target)
    candidate_numbers = re.findall(r"\d+", candidate)
    if target_numbers != candidate_numbers:
        return 0.0

    target_variants = [target]
    if "(" in target:
        target_variants.append(target.split("(", 1)[0].strip())
    candidate_normalized = normalized(candidate)
    candidate_tokens = set(candidate_normalized.split())
    for variant in target_variants:
        target_tokens = set(normalized(variant).split())
        distinctive_tokens = target_tokens - GENERIC_NAME_TOKENS
        if distinctive_tokens and target_tokens <= candidate_tokens:
            return 1.0
    score = max(SequenceMatcher(None, normalized(variant), candidate_normalized).ratio()
                for variant in target_variants)
    return score if score >= 0.94 else 0.0


def element_coordinates(element):
    if element.get("type") == "node":
        lat, lon = element.get("lat"), element.get("lon")
    else:
        center = element.get("center") or {}
        lat, lon = center.get("lat"), center.get("lon")
    if lat is None or lon is None:
        return None
    lat, lon = float(lat), float(lon)
    if not math.isfinite(lat) or not math.isfinite(lon) or not -90 <= lat <= 90 or not -180 <= lon <= 180:
        return None
    return lat, lon


def find_osm_matches(elements):
    candidates = []
    for element in elements:
        tags = element.get("tags") or {}
        name = tags.get("name")
        coordinates = element_coordinates(element)
        if name and coordinates:
            candidates.append((element, name, coordinates))

    matches = []
    for category, name, barangay in FACILITIES:
        for element, osm_name, coordinates in candidates:
            score = name_score(name, osm_name)
            if score >= 0.80:
                matches.append((score, category, name, element, osm_name, coordinates))

    matches.sort(key=lambda match: (-match[0], match[1], match[2], match[3].get("type", ""), match[3].get("id", 0)))
    matched_facilities = set()
    matched_elements = set()
    result = {}
    for score, category, name, element, osm_name, coordinates in matches:
        element_key = (element.get("type"), element.get("id"))
        facility_key = (category, name)
        if facility_key in matched_facilities or element_key in matched_elements:
            continue
        result[facility_key] = (coordinates, osm_name, element_key, score)
        matched_facilities.add(facility_key)
        matched_elements.add(element_key)
    return result


def simulated_position(center, index):
    radius = 45 * math.sqrt(index + 1)
    angle = index * GOLDEN_ANGLE
    lat = center[0] + radius * math.sin(angle) / METERS_PER_DEGREE
    lon = center[1] + radius * math.cos(angle) / (
        METERS_PER_DEGREE * math.cos(math.radians(center[0]))
    )
    return lat, lon


def seed():
    init_db()
    try:
        osm_data = fetch_osm()
    except RuntimeError as error:
        print(f"Warning: {error}")
        print("No OSM positions could be checked; unlocated facilities will be simulated.")
        osm_data = {"elements": []}
    osm_matches = find_osm_matches(osm_data["elements"])

    with connect() as con:
        centers = {
            row["name"]: (row["lat"], row["lon"])
            for row in con.execute("SELECT name, lat, lon FROM barangays WHERE lat IS NOT NULL AND lon IS NOT NULL")
        }
        simulated_counts = {}
        for category, name, barangay in FACILITIES:
            key = (category, name)
            existing = con.execute(
                "SELECT position_source FROM facilities WHERE category=? AND name=?", key
            ).fetchone()
            if existing and existing["position_source"] == "manual":
                continue

            match = osm_matches.get(key)
            if match:
                (lat, lon), osm_name, (osm_type, osm_id), _score = match
                position_source = "osm_named"
                remarks = f"Matched OpenStreetMap {osm_type}/{osm_id}: {osm_name}"
            else:
                center = centers.get(barangay, TOWN_CENTER) if barangay else TOWN_CENTER
                group = barangay or "Ginatilan town center"
                index = simulated_counts.get(group, 0)
                simulated_counts[group] = index + 1
                lat, lon = simulated_position(center, index)
                position_source = "simulated"
                remarks = f"Simulated position near {group}; not survey-verified."

            con.execute(
                """INSERT INTO facilities (category, name, barangay, lat, lon, position_source, remarks)
                   VALUES (?,?,?,?,?,?,?)
                   ON CONFLICT(category, name) DO UPDATE SET
                     barangay=excluded.barangay,
                     lat=excluded.lat,
                     lon=excluded.lon,
                     position_source=excluded.position_source,
                     remarks=excluded.remarks
                   WHERE facilities.position_source != 'manual'""",
                (category, name, barangay, lat, lon, position_source, remarks),
            )

        category_counts = {
            row["category"]: row["count"]
            for row in con.execute("SELECT category, count(*) AS count FROM facilities GROUP BY category")
        }
        source_counts = {
            row["position_source"]: row["count"]
            for row in con.execute("SELECT position_source, count(*) AS count FROM facilities GROUP BY position_source")
        }

    print("Facility counts:", ", ".join(
        f"{category}={category_counts.get(category, 0)}"
        for category in ("school", "barangay_hall", "commercial")
    ))
    print("Position counts:", ", ".join(
        f"{source}={source_counts.get(source, 0)}"
        for source in ("osm_named", "simulated", "manual")
    ))


if __name__ == "__main__":
    seed()
