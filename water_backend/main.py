import json
import math
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from db import connect, init_db

app = FastAPI(title="Ginatilan Water System API")
init_db()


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

class HouseholdIn(BaseModel):
    barangay: str
    code: Optional[str] = None
    name: Optional[str] = None
    members: Optional[int] = None
    meter_no: Optional[str] = None
    status: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None

class FacilityPositionIn(BaseModel):
    lat: Optional[float] = None
    lon: Optional[float] = None
    daily_demand_lpd: Optional[float] = None

class PipeIn(BaseModel):
    coordinates: List[List[float]]          # [[lon, lat], [lon, lat], ...]
    name: Optional[str] = None
    source: Optional[str] = None            # water source name
    barangay: Optional[str] = None
    diameter_mm: Optional[float] = None
    material: Optional[str] = None
    status: Optional[str] = None


# ---------- helpers ----------
def barangay_id(con, name: str) -> int:
    row = con.execute("SELECT id FROM barangays WHERE lower(name)=lower(?)", (name,)).fetchone()
    if not row:
        raise HTTPException(404, f"Unknown barangay: {name}")
    return row["id"]

def validate_daily_volume(value: Optional[float], label: str):
    if value is not None and (not math.isfinite(value) or value < 0):
        raise HTTPException(400, f"{label} must be a non-negative number of liters.")

def rows(con, sql, args=()):
    return [dict(r) for r in con.execute(sql, args).fetchall()]

def point(props, lon, lat):
    return {"type": "Feature", "properties": props,
            "geometry": {"type": "Point", "coordinates": [lon, lat]}}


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
                                   w.available_lpd, w.lat, w.lon, w.remarks
                            FROM water_sources w JOIN barangays b ON b.id=w.barangay_id
                            ORDER BY b.name, w.name""")

@app.post("/api/sources")
def add_source(s: SourceIn):
    validate_daily_volume(s.available_lpd, "Available supply")
    with connect() as con:
        bid = barangay_id(con, s.barangay)
        cur = con.execute("""INSERT INTO water_sources (name, barangay_id, type, status, available_lpd, lat, lon, remarks)
                             VALUES (?,?,?,?,?,?,?,?)""",
                          (s.name, bid, s.type, s.status, s.available_lpd, s.lat, s.lon, s.remarks))
        return {"id": cur.lastrowid}

@app.put("/api/sources/{source_id}")
def update_source(source_id: int, s: SourceIn):
    validate_daily_volume(s.available_lpd, "Available supply")
    with connect() as con:
        bid = barangay_id(con, s.barangay)
        cur = con.execute("""UPDATE water_sources SET name=?, barangay_id=?, type=?, status=?,
                             available_lpd=?, lat=?, lon=?, remarks=? WHERE id=?""",
                          (s.name, bid, s.type, s.status, s.available_lpd, s.lat, s.lon, s.remarks, source_id))
        if not cur.rowcount:
            raise HTTPException(404, "Source not found")
        return {"updated": source_id}


# ---------- households ----------
@app.get("/api/households")
def list_households():
    with connect() as con:
        return rows(con, """SELECT h.id, h.code, h.name, b.name AS barangay, h.members,
                                   h.meter_no, h.status, h.lat, h.lon
                            FROM households h JOIN barangays b ON b.id=h.barangay_id""")

@app.post("/api/households")
def add_household(h: HouseholdIn):
    with connect() as con:
        bid = barangay_id(con, h.barangay)
        cur = con.execute("""INSERT INTO households (code, name, barangay_id, members, meter_no, status, lat, lon)
                             VALUES (?,?,?,?,?,?,?,?)""",
                          (h.code, h.name, bid, h.members, h.meter_no, h.status, h.lat, h.lon))
        return {"id": cur.lastrowid}

@app.delete("/api/households/{household_id}")
def delete_household(household_id: int):
    with connect() as con:
        con.execute("DELETE FROM households WHERE id=?", (household_id,))
        return {"deleted": household_id}


# ---------- non-household facilities ----------
@app.get("/api/facilities")
def list_facilities():
    with connect() as con:
        return rows(con, """SELECT id, category, name, barangay, lat, lon, position_source, remarks,
                                   daily_demand_lpd
                            FROM facilities ORDER BY category, name""")

@app.put("/api/facilities/{facility_id}")
def update_facility(facility_id: int, update: FacilityPositionIn):
    fields_set = getattr(update, "model_fields_set", update.__fields_set__)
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
    if not assignments:
        raise HTTPException(400, "Provide coordinates or a daily demand value.")
    with connect() as con:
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
        cur = con.execute("""INSERT INTO pipes (name, source_id, barangay_id, diameter_mm, material, status, coordinates)
                             VALUES (?,?,?,?,?,?,?)""",
                          (p.name, sid, bid, p.diameter_mm, p.material, p.status, json.dumps(p.coordinates)))
        return {"id": cur.lastrowid}


# ---------- map layers (GeoJSON for MapLibre / Folium / Google Maps) ----------
@app.get("/api/map")
def map_layers():
    with connect() as con:
        sources = [point({"layer": "source", "name": r["name"], "barangay": r["barangay"], "type": r["type"],
                          "available_lpd": r["available_lpd"]}, r["lon"], r["lat"])
                   for r in rows(con, """SELECT w.name, b.name AS barangay, w.type, w.available_lpd, w.lat, w.lon
                                         FROM water_sources w JOIN barangays b ON b.id=w.barangay_id
                                         WHERE w.lat IS NOT NULL AND w.lon IS NOT NULL""")]
        houses = [point({"layer": "household", "code": r["code"], "name": r["name"], "barangay": r["barangay"],
                         "members": r["members"], "meter_no": r["meter_no"], "simulated": bool(r["simulated"])}, r["lon"], r["lat"])
                  for r in rows(con, """SELECT h.code, h.name, b.name AS barangay, h.members, h.meter_no, h.lat, h.lon, h.simulated
                                        FROM households h JOIN barangays b ON b.id=h.barangay_id
                                        WHERE h.lat IS NOT NULL AND h.lon IS NOT NULL""")]
        facilities = [point({"category": r["category"], "name": r["name"], "barangay": r["barangay"],
                             "simulated": r["position_source"] == "simulated"}, r["lon"], r["lat"])
                      for r in rows(con, """SELECT category, name, barangay, lat, lon, position_source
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

            properties = {"layer": "pipe", "name": r["name"], "diameter_mm": r["diameter_mm"],
                          "material": r["material"], "status": r["status"], "kind": kind}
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
