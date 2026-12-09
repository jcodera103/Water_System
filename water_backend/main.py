import csv
import json
import math
from io import BytesIO, StringIO
from pathlib import Path
from typing import List, Optional
from urllib.parse import parse_qs

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool
from docx import Document
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from db import connect, init_db
from sim_core import create_scenario_household
from sim_routes import router as simulation_router

app = FastAPI(title="Ginatilan Water System API")
init_db()
app.include_router(simulation_router)


# ---------- request models ----------
class SourceIn(BaseModel):
    name: str
    barangay: str
    type: Optional[str] = None
    status: Optional[str] = None
    available_lpd: Optional[float] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    remarks: Optional[str] = None
    elevation_m: Optional[float] = None

class HouseholdIn(BaseModel):
    barangay: str
    code: Optional[str] = None
    name: Optional[str] = Field(default=None, max_length=160)
    members: Optional[int] = Field(default=None, ge=0, le=50)
    meter_no: Optional[str] = None
    status: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    elevation_m: Optional[float] = None

class HouseholdUpdateIn(BaseModel):
    name: Optional[str] = Field(default=None, max_length=160)
    members: Optional[int] = Field(default=None, ge=0, le=50)

class FacilityPositionIn(BaseModel):
    lat: Optional[float] = None
    lon: Optional[float] = None
    daily_demand_lpd: Optional[float] = None
    elevation_m: Optional[float] = None

class PipeIn(BaseModel):
    coordinates: List[List[float]]          # [[lon, lat], [lon, lat], ...]
    name: Optional[str] = None
    source: Optional[str] = None            # water source name
    barangay: Optional[str] = None
    diameter_mm: Optional[float] = None
    material: Optional[str] = None
    status: Optional[str] = None

class SimulationRunIn(BaseModel):
    condition: Optional[str] = None
    yield_pct: Optional[float] = None
    growth_pct: float = 0
    per_household_lpd: float = 600
    buffer_pct: float = 10
    source_yield_pct: dict[str, float] = Field(default_factory=dict)
    headroom_pct: dict[str, float] = Field(default_factory=dict)

class ScenarioHouseholdIn(BaseModel):
    lat: float
    lon: float
    elevation_m: Optional[float] = None

class HouseholdPositionIn(BaseModel):
    lat: Optional[float] = None
    lon: Optional[float] = None
    elevation_m: Optional[float] = None

class PipeUpdateIn(BaseModel):
    diameter_mm: Optional[float] = None
    closed: Optional[bool] = None
    coordinates: Optional[List[List[float]]] = None
    geometry: Optional[dict] = None


# ---------- helpers ----------
SIM_CONDITIONS = {"wet": 115, "normal": 100, "dry": 75, "drought": 50, "severe_drought": 30}
ASSUMED_SPRING_YIELD_LPD = 10000

def barangay_id(con, name: str) -> int:
    row = con.execute("SELECT id FROM barangays WHERE lower(name)=lower(?)", (name,)).fetchone()
    if not row:
        raise HTTPException(404, f"Unknown barangay: {name}")
    return row["id"]

def validate_daily_volume(value: Optional[float], label: str):
    if value is not None and (not math.isfinite(value) or value < 0):
        raise HTTPException(400, f"{label} must be a non-negative number of liters.")

def validate_elevation(value: Optional[float]):
    if value is not None and (not math.isfinite(value) or not -500 <= value <= 10000):
        raise HTTPException(400, "Elevation must be between -500 and 10,000 m.")

def rows(con, sql, args=()):
    return [dict(r) for r in con.execute(sql, args).fetchall()]

def point(props, lon, lat):
    return {"type": "Feature", "properties": props,
            "geometry": {"type": "Point", "coordinates": [lon, lat]}}

def validate_coordinates(lat: float, lon: float):
    if not math.isfinite(lat) or not -90 <= lat <= 90:
        raise HTTPException(400, "Latitude must be between -90 and 90.")
    if not math.isfinite(lon) or not -180 <= lon <= 180:
        raise HTTPException(400, "Longitude must be between -180 and 180.")

def line_nearest_point(lon: float, lat: float, coordinates):
    """Return the nearest point on a line and its distance in meters."""
    best = None
    meters_per_degree_lat = 111320
    meters_per_degree_lon = meters_per_degree_lat * math.cos(math.radians(lat))
    for start, end in zip(coordinates, coordinates[1:]):
        ax = (start[0] - lon) * meters_per_degree_lon
        ay = (start[1] - lat) * meters_per_degree_lat
        bx = (end[0] - lon) * meters_per_degree_lon
        by = (end[1] - lat) * meters_per_degree_lat
        dx, dy = bx - ax, by - ay
        length_squared = dx * dx + dy * dy
        fraction = 0 if length_squared == 0 else max(0, min(1, -(ax * dx + ay * dy) / length_squared))
        point_lon = start[0] + fraction * (end[0] - start[0])
        point_lat = start[1] + fraction * (end[1] - start[1])
        distance = math.hypot(ax + fraction * dx, ay + fraction * dy)
        if best is None or distance < best[2]:
            best = (point_lon, point_lat, distance)
    return best

def haversine_meters(lon1: float, lat1: float, lon2: float, lat2: float):
    radius = 6371000
    lat1_rad, lat2_rad = math.radians(lat1), math.radians(lat2)
    delta_lat = lat2_rad - lat1_rad
    delta_lon = math.radians(lon2 - lon1)
    value = math.sin(delta_lat / 2) ** 2 + math.cos(lat1_rad) * math.cos(lat2_rad) * math.sin(delta_lon / 2) ** 2
    return radius * 2 * math.atan2(math.sqrt(value), math.sqrt(1 - value))


# ---------- reference data ----------
@app.get("/api/barangays")
def barangays():
    with connect() as con:
        return rows(con, """
            SELECT b.name, b.lat, b.lon,
                   (SELECT count FROM consumers c WHERE c.barangay_id=b.id) AS consumers,
                   (SELECT count(*) FROM water_sources w WHERE w.barangay_id=b.id) AS sources,
                   (SELECT count(*) FROM households h WHERE h.barangay_id=b.id) AS households_recorded
            FROM barangays b ORDER BY b.name""")

@app.get("/api/consumption")
def consumption():
    with connect() as con:
        return rows(con, """SELECT b.name AS barangay, c.period, c.m3
                            FROM consumption c JOIN barangays b ON b.id=c.barangay_id
                            ORDER BY b.name, c.period""")

@app.get("/api/shortages")
def shortages():
    with connect() as con:
        return rows(con, """SELECT s.year, s.period, b.name AS barangay
                            FROM shortages s JOIN barangays b ON b.id=s.barangay_id
                            ORDER BY s.year, b.name""")

@app.get("/api/summary/{barangay}")
def summary(barangay: str):
    with connect() as con:
        bid = barangay_id(con, barangay)
        return {
            "barangay": barangay,
            "consumers": con.execute("SELECT count FROM consumers WHERE barangay_id=?", (bid,)).fetchone()["count"],
            "households_recorded": con.execute("SELECT count(*) n FROM households WHERE barangay_id=?", (bid,)).fetchone()["n"],
            "sources": rows(con, "SELECT name, type, status, available_lpd FROM water_sources WHERE barangay_id=?", (bid,)),
            "consumption_m3": rows(con, "SELECT period, m3 FROM consumption WHERE barangay_id=? ORDER BY period", (bid,)),
            "shortages": rows(con, "SELECT year, period FROM shortages WHERE barangay_id=? ORDER BY year", (bid,)),
            "pipes": con.execute("SELECT count(*) n FROM pipes WHERE barangay_id=?", (bid,)).fetchone()["n"],
        }


# ---------- water sources ----------
@app.get("/api/sources")
def list_sources():
    with connect() as con:
        return rows(con, """SELECT w.id, w.name, b.name AS barangay, w.type, w.status,
                                   w.available_lpd, w.lat, w.lon, w.remarks,
                                   w.elevation_m, w.elevation_source
                            FROM water_sources w JOIN barangays b ON b.id=w.barangay_id
                            ORDER BY b.name, w.name""")

@app.post("/api/sources")
def add_source(s: SourceIn):
    validate_daily_volume(s.available_lpd, "Available supply")
    validate_elevation(s.elevation_m)
    with connect() as con:
        bid = barangay_id(con, s.barangay)
        cur = con.execute("""INSERT INTO water_sources
                             (name, barangay_id, type, status, available_lpd, lat, lon, remarks,
                              elevation_m, elevation_source)
                             VALUES (?,?,?,?,?,?,?,?,?,?)""",
                          (s.name, bid, s.type, s.status, s.available_lpd, s.lat, s.lon, s.remarks,
                           s.elevation_m, "manual" if s.elevation_m is not None else None))
        return {"id": cur.lastrowid}

@app.put("/api/sources/{source_id}")
def update_source(source_id: int, s: SourceIn):
    validate_daily_volume(s.available_lpd, "Available supply")
    validate_elevation(s.elevation_m)
    with connect() as con:
        bid = barangay_id(con, s.barangay)
        fields_set = getattr(s, "model_fields_set", s.__fields_set__)
        current = con.execute("SELECT lat, lon FROM water_sources WHERE id=?", (source_id,)).fetchone()
        if not current:
            raise HTTPException(404, "Source not found")
        moved = current["lat"] != s.lat or current["lon"] != s.lon
        if "elevation_m" in fields_set:
            elevation_update = ", elevation_m=?, elevation_source='manual'"
        elif moved:
            elevation_update = ", elevation_m=NULL, elevation_source=NULL"
        else:
            elevation_update = ""
        values = [s.name, bid, s.type, s.status, s.available_lpd, s.lat, s.lon, s.remarks]
        if "elevation_m" in fields_set:
            values.append(s.elevation_m)
        values.append(source_id)
        cur = con.execute(f"""UPDATE water_sources SET name=?, barangay_id=?, type=?, status=?,
                             available_lpd=?, lat=?, lon=?, remarks=?{elevation_update} WHERE id=?""",
                          values)
        if not cur.rowcount:
            raise HTTPException(404, "Source not found")
        return {"updated": source_id}


# ---------- households ----------
@app.get("/api/households")
def list_households():
    with connect() as con:
        return rows(con, """SELECT h.id, h.code, h.name, b.name AS barangay, h.members,
                                   h.meter_no, h.status, h.lat, h.lon, h.elevation_m,
                                   h.elevation_source, h.position_source
                            FROM households h JOIN barangays b ON b.id=h.barangay_id""")

@app.post("/api/households")
def add_household(h: HouseholdIn):
    validate_elevation(h.elevation_m)
    if (h.lat is None) != (h.lon is None):
        raise HTTPException(400, "Provide both latitude and longitude.")
    if h.lat is not None:
        validate_coordinates(h.lat, h.lon)
    with connect() as con:
        bid = barangay_id(con, h.barangay)
        cur = con.execute("""INSERT INTO households
                             (code, name, barangay_id, members, meter_no, status, lat, lon,
                              elevation_m, elevation_source, is_scenario)
                             VALUES (?,?,?,?,?,?,?,?,?,?,0)""",
                          (h.code, h.name, bid, h.members, h.meter_no, h.status, h.lat, h.lon,
                           h.elevation_m, "manual" if h.elevation_m is not None else None))
        return {"id": cur.lastrowid}

@app.delete("/api/households/{household_id}")
def delete_household(household_id: int):
    with connect() as con:
        household = con.execute(
            "SELECT code, is_scenario FROM households WHERE id=?", (household_id,)
        ).fetchone()
        if not household:
            raise HTTPException(404, "Household not found")
        if not household["is_scenario"]:
            raise HTTPException(403, "Only scenario households can be removed.")
        if household["code"]:
            con.execute("DELETE FROM pipes WHERE name=? AND is_scenario=1",
                        (f"Service hose - {household['code']}",))
        con.execute("DELETE FROM households WHERE id=?", (household_id,))
        return {"deleted": household_id}

@app.put("/api/households/{household_id}")
def move_household(household_id: int, position: HouseholdPositionIn):
    fields_set = getattr(position, "model_fields_set", position.__fields_set__)
    has_position = "lat" in fields_set or "lon" in fields_set
    with connect() as con:
        household = con.execute(
            "SELECT code, lat, lon, is_scenario FROM households WHERE id=?", (household_id,)
        ).fetchone()
        if not household:
            raise HTTPException(404, "Household not found")
        if has_position and not household["is_scenario"]:
            raise HTTPException(403, "Original household locations are fixed.")
        if has_position and ("lat" not in fields_set or "lon" not in fields_set):
            raise HTTPException(400, "Provide both latitude and longitude.")
        if not has_position and "elevation_m" not in fields_set:
            raise HTTPException(400, "Provide coordinates or an elevation.")
        if "elevation_m" in fields_set:
            validate_elevation(position.elevation_m)
        if has_position:
            if position.lat is None or position.lon is None:
                raise HTTPException(400, "Provide both latitude and longitude.")
            validate_coordinates(position.lat, position.lon)
            values = [position.lat, position.lon]
            if "elevation_m" in fields_set:
                elevation_update = ", elevation_m=?, elevation_source='manual'"
                values.append(position.elevation_m)
            else:
                elevation_update = ", elevation_m=NULL, elevation_source=NULL"
            values.append(household_id)
            con.execute(f"UPDATE households SET lat=?, lon=?{elevation_update} WHERE id=?", values)
        else:
            con.execute(
                "UPDATE households SET elevation_m=?, elevation_source='manual' WHERE id=?",
                (position.elevation_m, household_id)
            )
        if has_position and household["code"]:
            hose = con.execute("SELECT id, coordinates FROM pipes WHERE name=? AND is_scenario=1",
                               (f"Service hose - {household['code']}",)).fetchone()
            if hose:
                coordinates = json.loads(hose["coordinates"])
                previous = [household["lon"], household["lat"]]
                if coordinates and haversine_meters(
                        coordinates[0][0], coordinates[0][1], previous[0], previous[1]) <= \
                        haversine_meters(coordinates[-1][0], coordinates[-1][1], previous[0], previous[1]):
                    coordinates[0] = [position.lon, position.lat]
                else:
                    coordinates[-1] = [position.lon, position.lat]
                con.execute("UPDATE pipes SET coordinates=? WHERE id=?",
                            (json.dumps(coordinates), hose["id"]))
        return {"updated": household_id}

@app.patch("/api/households/{household_id}")
def update_household(household_id: int, household: HouseholdUpdateIn):
    fields_set = getattr(household, "model_fields_set", household.__fields_set__)
    updates = []
    values = []
    if "name" in fields_set:
        updates.append("name=?")
        name = household.name.strip() if household.name is not None else ""
        values.append(name or None)
    if "members" in fields_set:
        updates.append("members=?")
        values.append(household.members)
    if not updates:
        raise HTTPException(400, "Provide a household name or member count to update.")
    with connect() as con:
        cur = con.execute(
            f"UPDATE households SET {', '.join(updates)} WHERE id=?",
            [*values, household_id],
        )
        if not cur.rowcount:
            raise HTTPException(404, "Household not found")
        return {"updated": household_id}


# ---------- non-household facilities ----------
@app.get("/api/facilities")
def list_facilities():
    with connect() as con:
        return rows(con, """SELECT id, category, name, barangay, lat, lon, position_source, remarks,
                                   daily_demand_lpd, elevation_m, elevation_source
                            FROM facilities ORDER BY category, name""")

@app.put("/api/facilities/{facility_id}")
def update_facility(facility_id: int, update: FacilityPositionIn):
    fields_set = getattr(update, "model_fields_set", update.__fields_set__)
    if "elevation_m" in fields_set:
        validate_elevation(update.elevation_m)
    has_position = "lat" in fields_set or "lon" in fields_set
    if has_position:
        if update.lat is None or not math.isfinite(update.lat) or not -90 <= update.lat <= 90:
            raise HTTPException(400, "Latitude must be between -90 and 90.")
        if update.lon is None or not math.isfinite(update.lon) or not -180 <= update.lon <= 180:
            raise HTTPException(400, "Longitude must be between -180 and 180.")
    if "daily_demand_lpd" in fields_set:
        validate_daily_volume(update.daily_demand_lpd, "Daily demand")
    assignments = []
    values = []
    if has_position:
        assignments.extend(["lat=?", "lon=?", "position_source='manual'", "remarks='Coordinates entered manually.'"])
        values.extend([update.lat, update.lon])
    if "daily_demand_lpd" in fields_set:
        assignments.append("daily_demand_lpd=?")
        values.append(update.daily_demand_lpd)
    if "elevation_m" in fields_set:
        assignments.extend(["elevation_m=?", "elevation_source='manual'"])
        values.append(update.elevation_m)
    if not assignments:
        raise HTTPException(400, "Provide coordinates, elevation, or a daily demand value.")
    with connect() as con:
        current = con.execute("SELECT lat, lon FROM facilities WHERE id=?", (facility_id,)).fetchone()
        if not current:
            raise HTTPException(404, "Facility not found")
        moved = has_position and (current["lat"] != update.lat or current["lon"] != update.lon)
        if moved and "elevation_m" not in fields_set:
            assignments.extend(["elevation_m=NULL", "elevation_source=NULL"])
        cur = con.execute(f"UPDATE facilities SET {', '.join(assignments)} WHERE id=?",
                          (*values, facility_id))
        if not cur.rowcount:
            raise HTTPException(404, "Facility not found")
        return {"updated": facility_id, "position_source": "manual" if has_position else None}


# ---------- pipes ----------
@app.get("/api/pipes")
def list_pipes():
    with connect() as con:
        out = rows(con, "SELECT * FROM pipes")
        for p in out:
            p["coordinates"] = json.loads(p["coordinates"])
        return out

@app.post("/api/pipes")
def add_pipe(p: PipeIn):
    if len(p.coordinates) < 2:
        raise HTTPException(400, "A pipe needs at least two [lon, lat] points")
    with connect() as con:
        sid = None
        if p.source:
            row = con.execute("SELECT id FROM water_sources WHERE lower(name)=lower(?)", (p.source,)).fetchone()
            if not row:
                raise HTTPException(404, f"Unknown water source: {p.source}")
            sid = row["id"]
        bid = barangay_id(con, p.barangay) if p.barangay else None
        cur = con.execute("""INSERT INTO pipes
                             (name, source_id, barangay_id, diameter_mm, material, status, coordinates, is_scenario)
                             VALUES (?,?,?,?,?,?,?,0)""",
                          (p.name, sid, bid, p.diameter_mm, p.material, p.status, json.dumps(p.coordinates)))
        return {"id": cur.lastrowid}

@app.put("/api/pipes/{pipe_id}")
def update_pipe(pipe_id: int, update: PipeUpdateIn):
    fields_set = getattr(update, "model_fields_set", update.__fields_set__)
    with connect() as con:
        pipe = con.execute("SELECT is_scenario FROM pipes WHERE id=?", (pipe_id,)).fetchone()
        if not pipe:
            raise HTTPException(404, "Pipe not found")
        has_geometry = "coordinates" in fields_set or "geometry" in fields_set
        if has_geometry and not pipe["is_scenario"]:
            raise HTTPException(403, "Original pipe locations are fixed.")

    assignments = []
    values = []
    if "diameter_mm" in fields_set:
        if update.diameter_mm is not None and (
                not math.isfinite(update.diameter_mm) or update.diameter_mm < 0):
            raise HTTPException(400, "Pipe diameter must be a non-negative number.")
        assignments.append("diameter_mm=?")
        values.append(update.diameter_mm)
    if "closed" in fields_set:
        assignments.append("status=?")
        values.append("closed" if update.closed else "open")
    if "coordinates" in fields_set and "geometry" in fields_set:
        raise HTTPException(400, "Provide coordinates or geometry, not both.")
    coordinates = update.coordinates
    if "geometry" in fields_set:
        geometry = update.geometry
        if not geometry or geometry.get("type") != "LineString":
            raise HTTPException(400, "Pipe geometry must be a LineString.")
        coordinates = geometry.get("coordinates")
    if has_geometry:
        if not isinstance(coordinates, list) or len(coordinates) < 2:
            raise HTTPException(400, "A pipe needs at least two [lon, lat] points.")
        for coordinate in coordinates:
            if not isinstance(coordinate, (list, tuple)) or len(coordinate) != 2:
                raise HTTPException(400, "Pipe coordinates must be [lon, lat] pairs.")
            if any(not isinstance(value, (int, float)) or isinstance(value, bool) for value in coordinate):
                raise HTTPException(400, "Pipe coordinates must be numeric.")
            validate_coordinates(coordinate[1], coordinate[0])
        assignments.append("coordinates=?")
        values.append(json.dumps(coordinates))
    if not assignments:
        raise HTTPException(400, "Provide a diameter, valve state, or coordinates.")
    with connect() as con:
        cur = con.execute(f"UPDATE pipes SET {', '.join(assignments)} WHERE id=?",
                          (*values, pipe_id))
        if not cur.rowcount:
            raise HTTPException(404, "Pipe not found")
        return {"updated": pipe_id}

@app.delete("/api/pipes/{pipe_id}")
def delete_pipe(pipe_id: int):
    with connect() as con:
        pipe = con.execute("SELECT is_scenario FROM pipes WHERE id=?", (pipe_id,)).fetchone()
        if not pipe:
            raise HTTPException(404, "Pipe not found")
        if not pipe["is_scenario"]:
            raise HTTPException(403, "Only scenario pipes can be removed.")
        con.execute("DELETE FROM pipes WHERE id=?", (pipe_id,))
        return {"deleted": pipe_id}


# ---------- scenario simulation ----------
@app.get("/api/sim/conditions")
def simulation_conditions():
    return SIM_CONDITIONS

@app.post("/api/sim/run")
def run_simulation(request: SimulationRunIn):
    yield_pct = request.yield_pct
    if yield_pct is None:
        if request.condition not in SIM_CONDITIONS:
            raise HTTPException(400, "Choose a known water condition or provide a custom yield percentage.")
        yield_pct = SIM_CONDITIONS[request.condition]
    if not math.isfinite(yield_pct) or not 0 <= yield_pct <= 150:
        raise HTTPException(400, "Spring yield must be between 0 and 150 percent.")
    if not math.isfinite(request.growth_pct) or not 0 <= request.growth_pct <= 100:
        raise HTTPException(400, "Population growth must be between 0 and 100 percent.")
    if not math.isfinite(request.per_household_lpd) or not 0 <= request.per_household_lpd <= 1000000:
        raise HTTPException(400, "Per-household demand must be between 0 and 1,000,000 L/day.")
    if not math.isfinite(request.buffer_pct) or not 0 <= request.buffer_pct <= 1000:
        raise HTTPException(400, "The low-supply buffer must be between 0 and 1,000 percent.")
    for label, percentages in (("Source yield", request.source_yield_pct),
                               ("Barangay headroom", request.headroom_pct)):
        if any(not math.isfinite(value) or not 0 <= value <= 150 for value in percentages.values()):
            raise HTTPException(400, f"{label} percentages must be between 0 and 150.")

    def status_for(supply, demand):
        if demand > supply:
            return "shortage"
        if supply <= demand * (1 + request.buffer_pct / 100):
            return "low"
        return "sufficient"

    with connect() as con:
        barangay_rows = rows(con, """
            SELECT b.name,
                   COALESCE((SELECT c.count FROM consumers c WHERE c.barangay_id=b.id
                             ORDER BY c.as_of DESC, c.id DESC LIMIT 1), 0) AS consumers
            FROM barangays b ORDER BY b.name""")
        sources = rows(con, """SELECT w.id, w.name, b.name AS barangay, w.available_lpd
                               FROM water_sources w JOIN barangays b ON b.id=w.barangay_id
                               ORDER BY b.name, w.name""")
        mains = rows(con, """SELECT id, source_id, diameter_mm, status FROM pipes
                             WHERE source_id IS NOT NULL AND material='Steel'
                               AND (name LIKE 'Trunk main%' OR name LIKE 'Branch main%')""")
        scenario_counts = {
            row["barangay"]: row["count"]
            for row in rows(con, """SELECT b.name AS barangay, count(*) AS count
                                    FROM households h JOIN barangays b ON b.id=h.barangay_id
                                    WHERE h.is_scenario=1 GROUP BY b.name""")
        }

    pipes_by_source = {}
    for pipe in mains:
        pipes_by_source.setdefault(pipe["source_id"], []).append(pipe)
    sources_by_barangay = {}
    for source in sources:
        linked_pipes = pipes_by_source.get(source["id"], [])
        open_pipes = [pipe for pipe in linked_pipes if (pipe["status"] or "").lower() != "closed"]
        pipe_limit = sum(
            40000 * (max(0, pipe["diameter_mm"] or 0) / 100) ** 2 for pipe in open_pipes
        )
        override = request.source_yield_pct.get(str(source["id"]), 100)
        spring_yield = (source["available_lpd"] if source["available_lpd"] is not None
                        else ASSUMED_SPRING_YIELD_LPD) * yield_pct / 100 * override / 100
        connected = bool(open_pipes)
        effective = min(spring_yield, pipe_limit) if connected else 0
        limited_by = "disconnected" if not connected else "pipe" if pipe_limit < spring_yield else "spring"
        sources_by_barangay.setdefault(source["barangay"], []).append({
            "id": source["id"], "name": source["name"], "yield_lpd": spring_yield,
            "pipe_limit_lpd": pipe_limit if connected else 0, "effective_lpd": effective,
            "limited_by": limited_by
        })

    groups = []
    for barangay in barangay_rows:
        name = barangay["name"]
        base_consumers = barangay["consumers"]
        added_scenario = scenario_counts.get(name, 0)
        if not base_consumers and not added_scenario and name not in sources_by_barangay:
            continue
        growth_pct = max(0, request.growth_pct - request.headroom_pct.get(name, 0))
        growth_households = math.ceil(base_consumers * growth_pct / 100)
        consumers = base_consumers + added_scenario
        total_households = consumers + growth_households
        demand = total_households * request.per_household_lpd
        group_sources = sources_by_barangay.get(name, [])
        supply = sum(source["effective_lpd"] for source in group_sources)
        balance = supply - demand
        coverage = supply / demand * 100 if demand else 100 if supply else 0
        unserved = min(total_households, math.ceil(max(0, demand - supply) /
                                                    request.per_household_lpd)) \
            if request.per_household_lpd else 0
        groups.append({
            "feeder": name, "barangays": [name], "consumers": consumers,
            "added_households": added_scenario + growth_households,
            "unserved_households": unserved, "demand_lpd": demand, "supply_lpd": supply,
            "coverage_pct": coverage, "status": status_for(supply, demand), "sources": group_sources
        })

    demand = sum(group["demand_lpd"] for group in groups)
    supply = sum(group["supply_lpd"] for group in groups)
    return {
        "totals": {"demand_lpd": demand, "supply_lpd": supply,
                   "balance_lpd": supply - demand, "status": status_for(supply, demand)},
        "groups": groups
    }

@app.post("/api/sim/household")
def add_scenario_household(position: ScenarioHouseholdIn):
    validate_coordinates(position.lat, position.lon)
    validate_elevation(position.elevation_m)
    with connect() as con:
        try:
            result = create_scenario_household(
                con, position.lat, position.lon, elevation_m=position.elevation_m,
                elevation_source="manual" if position.elevation_m is not None else None
            )
        except ValueError as error:
            raise HTTPException(503, str(error))
        result.pop("barangay_id", None)
        return result

@app.delete("/api/sim/scenario")
def reset_scenario():
    with connect() as con:
        deleted_pipes = con.execute("DELETE FROM pipes WHERE is_scenario=1").rowcount
        deleted_households = con.execute("DELETE FROM households WHERE is_scenario=1").rowcount
        return {"deleted_households": deleted_households, "deleted_pipes": deleted_pipes}


# ---------- map layers (GeoJSON for MapLibre / Folium / Google Maps) ----------
@app.get("/api/map")
def map_layers():
    with connect() as con:
        sources = [point({"id": r["id"], "layer": "source", "name": r["name"], "barangay": r["barangay"], "type": r["type"],
                          "available_lpd": r["available_lpd"], "elevation_m": r["elevation_m"],
                          "elevation_source": r["elevation_source"]}, r["lon"], r["lat"])
                   for r in rows(con, """SELECT w.id, w.name, b.name AS barangay, w.type, w.available_lpd,
                                                w.lat, w.lon, w.elevation_m, w.elevation_source
                                         FROM water_sources w JOIN barangays b ON b.id=w.barangay_id
                                         WHERE w.lat IS NOT NULL AND w.lon IS NOT NULL""")]
        houses = [point({"id": r["id"], "layer": "household", "code": r["code"], "name": r["name"], "barangay": r["barangay"],
                         "members": r["members"], "meter_no": r["meter_no"], "simulated": bool(r["simulated"]),
                         "scenario": bool(r["is_scenario"]), "is_scenario": bool(r["is_scenario"]),
                         "locked": not bool(r["is_scenario"]), "elevation_m": r["elevation_m"],
                         "elevation_source": r["elevation_source"]}, r["lon"], r["lat"])
                  for r in rows(con, """SELECT h.id, h.code, h.name, b.name AS barangay, h.members, h.meter_no,
                                               h.lat, h.lon, h.simulated, h.position_source, h.is_scenario,
                                               h.elevation_m, h.elevation_source
                                        FROM households h JOIN barangays b ON b.id=h.barangay_id
                                        WHERE h.lat IS NOT NULL AND h.lon IS NOT NULL""")]
        facilities = [point({"id": r["id"], "category": r["category"], "name": r["name"], "barangay": r["barangay"],
                             "simulated": r["position_source"] == "simulated", "elevation_m": r["elevation_m"],
                             "elevation_source": r["elevation_source"]}, r["lon"], r["lat"])
                      for r in rows(con, """SELECT id, category, name, barangay, lat, lon, position_source,
                                                   elevation_m, elevation_source
                                            FROM facilities WHERE lat IS NOT NULL AND lon IS NOT NULL
                                            ORDER BY category, name""")]
        facility_categories = {
            f"Facility line - {r['name']}": r["category"]
            for r in rows(con, "SELECT name, category FROM facilities")
        }
        pipes = []
        for r in rows(con, "SELECT * FROM pipes"):
            name = r["name"] or ""
            if name.startswith("Trunk main -"):
                kind = "trunk"
            elif name.startswith("Branch main"):
                kind = "branch"
            elif name.startswith("Service hose -"):
                kind = "hose"
            elif name.startswith("Facility line -"):
                kind = "facility"
            else:
                kind = None

            properties = {"id": r["id"], "layer": "pipe", "name": r["name"], "diameter_mm": r["diameter_mm"],
                          "material": r["material"], "status": r["status"],
                          "closed": (r["status"] or "").lower() == "closed", "kind": kind,
                          "scenario": bool(r["is_scenario"]), "is_scenario": bool(r["is_scenario"]),
                          "locked": not bool(r["is_scenario"])}
            if kind == "facility":
                properties["category"] = facility_categories.get(name)
            pipes.append({"type": "Feature", "properties": properties,
                          "geometry": {"type": "LineString", "coordinates": json.loads(r["coordinates"])}})
        places = [point({"layer": "barangay", "name": r["name"], "consumers": r["consumers"]}, r["lon"], r["lat"])
                  for r in rows(con, """SELECT b.name, b.lat, b.lon,
                                        (SELECT count FROM consumers c WHERE c.barangay_id=b.id) AS consumers
                                        FROM barangays b WHERE b.lat IS NOT NULL""")]
    fc = lambda feats: {"type": "FeatureCollection", "features": feats}
    return {"barangays": fc(places), "sources": fc(sources), "households": fc(houses),
            "facilities": fc(facilities), "pipes": fc(pipes)}


# ---------- serve the existing page ----------
INDEX = Path(__file__).with_name("index.html")
SPRING_ICON = Path(__file__).with_name("static") / "spring-icon.png"

@app.get("/static/spring-icon.png")
def spring_icon():
    if not SPRING_ICON.is_file():
        raise HTTPException(404, "Spring icon not found")
    return FileResponse(SPRING_ICON, media_type="image/png")

@app.get("/")
def home():
    if INDEX.exists():
        return FileResponse(INDEX)
    return {"message": "API running. Put index.html next to main.py, or open /docs."}


REPORT_EXPORTS = {
    "docx": (
        "ginatilan-water-report.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ),
    "xlsx": (
        "ginatilan-water-report.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ),
    "pdf": ("ginatilan-water-report.pdf", "application/pdf"),
    "csv": ("ginatilan-water-report.csv", "text/csv; charset=utf-8"),
}


async def read_report_snapshot(request: Request):
    content_type = request.headers.get("content-type", "").split(";", 1)[0].lower()
    body = await request.body()
    try:
        if content_type == "application/x-www-form-urlencoded":
            fields = parse_qs(body.decode("utf-8"), max_num_fields=5)
            serialized_report = fields.get("report", [None])[0]
            if serialized_report is None:
                raise HTTPException(400, "The report form field is required.")
            report = json.loads(serialized_report)
        elif content_type == "application/json":
            report = json.loads(body)
        else:
            raise HTTPException(415, "Send the report as JSON or a report form field.")
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise HTTPException(400, "The report payload is not valid JSON.") from error

    if (
        not isinstance(report, dict)
        or not isinstance(report.get("title"), str)
        or not isinstance(report.get("generated"), str)
        or not isinstance(report.get("sections"), list)
        or not report["sections"]
    ):
        raise HTTPException(422, "The report must include a sections list.")
    for section in report["sections"]:
        if (
            not isinstance(section, dict)
            or not isinstance(section.get("title"), str)
            or not isinstance(section.get("headers"), list)
            or not all(isinstance(header, str) for header in section["headers"])
            or not isinstance(section.get("rows"), list)
        ):
            raise HTTPException(422, "Each report section needs a title, headers, and rows.")
        if any(
            not isinstance(row, list)
            or len(row) != len(section["headers"])
            or any(value is not None and not isinstance(value, (str, int, float, bool)) for value in row)
            for row in section["rows"]
        ):
            raise HTTPException(422, "Report rows must match their section headings.")
    return report


def build_report_csv(report):
    output = StringIO(newline="")
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow([report.get("title", "Ginatilan Water System Report")])
    writer.writerow(["Generated", report.get("generated", "")])
    writer.writerow([])
    for section in report["sections"]:
        writer.writerow([section["title"]])
        writer.writerow(section["headers"])
        writer.writerows(section["rows"])
        writer.writerow([])
    return ("\ufeff" + output.getvalue()).encode("utf-8")


def build_report_xlsx(report):
    workbook = Workbook()
    workbook.remove(workbook.active)
    header_fill = PatternFill("solid", fgColor="173B70")
    header_font = Font(color="FFFFFF", bold=True)
    for index, section in enumerate(report["sections"], start=1):
        sheet_name = section["title"][:31] or f"Report {index}"
        sheet = workbook.create_sheet(sheet_name)
        sheet.append([report.get("title", "Ginatilan Water System Report")])
        sheet.append(["Generated", report.get("generated", "")])
        sheet.append([])
        sheet.append(section["headers"])
        for row in section["rows"]:
            sheet.append(row)
        for cell in sheet[4]:
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(wrap_text=True, vertical="top")
        for column_cells in sheet.columns:
            width = max(
                (len(str(cell.value or "")) for cell in column_cells),
                default=10,
            )
            sheet.column_dimensions[column_cells[0].column_letter].width = min(width + 2, 45)
        sheet.freeze_panes = "A5"
    output = BytesIO()
    workbook.save(output)
    return output.getvalue()


def build_report_docx(report):
    document = Document()
    document.add_heading(report.get("title", "Ginatilan Water System Report"), 0)
    document.add_paragraph(f"Generated: {report.get('generated', '')}")
    for section in report["sections"]:
        document.add_heading(section["title"], level=1)
        headers = section["headers"]
        if not headers:
            continue
        table = document.add_table(rows=1, cols=len(headers))
        table.style = "Table Grid"
        for cell, value in zip(table.rows[0].cells, headers):
            cell.text = str(value)
        for row in section["rows"]:
            cells = table.add_row().cells
            for index, cell in enumerate(cells):
                cell.text = "" if index >= len(row) or row[index] is None else str(row[index])
    output = BytesIO()
    document.save(output)
    return output.getvalue()


def build_report_pdf(report):
    output = BytesIO()
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(
        name="ReportCell",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=7,
        leading=9,
        spaceAfter=0,
    ))
    document = SimpleDocTemplate(
        output,
        pagesize=landscape(A4),
        rightMargin=15 * mm,
        leftMargin=15 * mm,
        topMargin=15 * mm,
        bottomMargin=15 * mm,
    )
    story = [
        Paragraph(report.get("title", "Ginatilan Water System Report"), styles["Title"]),
        Paragraph(f"Generated: {report.get('generated', '')}", styles["BodyText"]),
        Spacer(1, 8 * mm),
    ]
    page_width = landscape(A4)[0] - 30 * mm
    for section in report["sections"]:
        story.append(Paragraph(section["title"], styles["Heading2"]))
        headers = section["headers"]
        if not headers:
            continue
        rows = [headers, *section["rows"]]
        cell_rows = [
            [
                Paragraph(
                    str(value if value is not None else "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\n", "<br/>"),
                    styles["ReportCell"],
                )
                for value in row
            ]
            for row in rows
        ]
        table = Table(
            cell_rows,
            colWidths=[page_width / len(headers)] * len(headers),
            repeatRows=1,
            hAlign="LEFT",
        )
        table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#173B70")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#AAB7C7")),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 4),
            ("RIGHTPADDING", (0, 0), (-1, -1), 4),
            ("TOPPADDING", (0, 0), (-1, -1), 3),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ]))
        story.extend([table, Spacer(1, 5 * mm)])
    document.build(story)
    return output.getvalue()


@app.post("/api/reports/export/{file_format}")
async def export_report(file_format: str, request: Request):
    if file_format not in REPORT_EXPORTS:
        raise HTTPException(404, "Unsupported report format.")
    report = await read_report_snapshot(request)
    builders = {
        "docx": build_report_docx,
        "xlsx": build_report_xlsx,
        "pdf": build_report_pdf,
        "csv": build_report_csv,
    }
    content = await run_in_threadpool(builders[file_format], report)
    filename, media_type = REPORT_EXPORTS[file_format]
    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )
