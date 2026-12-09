import json
import math
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import urlopen

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from db import connect
from sim_core import calculate_pressure, choose_auto_household_candidates, create_scenario_household


router = APIRouter()
ELEVATION_CACHE = Path(__file__).with_name("elevation_cache.json")
DEFAULT_SETTINGS = {
    "min_psi": 7.0,
    "low_psi": 15.0,
    "max_psi": 100.0,
    "peak_factor": 3.0,
    "minor_loss_m": 1.0,
}


class PressureRunIn(BaseModel):
    settings: dict[str, float] = Field(default_factory=dict)
    head_boost_m: dict[str, float] = Field(default_factory=dict)
    prv_psi: dict[str, float] = Field(default_factory=dict)
    peak_factor: float | None = None
    per_household_lpd: float = 600


class PressureSettingsIn(BaseModel):
    min_psi: float | None = None
    low_psi: float | None = None
    max_psi: float | None = None
    peak_factor: float | None = None
    minor_loss_m: float | None = None


class AutoHouseholdsIn(BaseModel):
    count: int = 1
    zone: str
    barangay: str


def _validate_settings(settings):
    for key, value in settings.items():
        if key not in DEFAULT_SETTINGS or value is None or not math.isfinite(value):
            raise HTTPException(400, f"Invalid pressure setting: {key}.")
        if key in ("min_psi", "low_psi", "max_psi") and not 0 <= value <= 300:
            raise HTTPException(400, f"{key} must be between 0 and 300 psi.")
        if key == "peak_factor" and not 0.1 <= value <= 20:
            raise HTTPException(400, "Peak factor must be between 0.1 and 20.")
        if key == "minor_loss_m" and not 0 <= value <= 100:
            raise HTTPException(400, "Minor loss must be between 0 and 100 m.")


def _stored_settings(con):
    settings = dict(DEFAULT_SETTINGS)
    for row in con.execute("SELECT name, value FROM sim_settings"):
        if row["name"] in settings:
            settings[row["name"]] = float(row["value"])
    return settings


def _cache_key(lat, lon):
    return f"{lat:.6f},{lon:.6f}"


def _read_elevation_cache():
    if not ELEVATION_CACHE.exists():
        return {}
    try:
        cache = json.loads(ELEVATION_CACHE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise HTTPException(500, f"Could not read the elevation cache: {error}")
    if not isinstance(cache, dict):
        raise HTTPException(500, "The elevation cache has an invalid format.")
    return cache


def _lookup_elevations(locations, cache):
    missing = [location for location in locations if _cache_key(*location) not in cache]
    looked_up = 0
    offline = False
    for start in range(0, len(missing), 100):
        batch = missing[start:start + 100]
        params = urlencode({
            "latitude": ",".join(str(point[0]) for point in batch),
            "longitude": ",".join(str(point[1]) for point in batch),
        })
        try:
            with urlopen(f"https://api.open-meteo.com/v1/elevation?{params}", timeout=15) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except (URLError, TimeoutError, OSError, json.JSONDecodeError):
            offline = True
            break
        elevations = payload.get("elevation")
        if not isinstance(elevations, list) or len(elevations) != len(batch):
            raise HTTPException(502, "Open-Meteo returned an unexpected elevation response.")
        for location, elevation in zip(batch, elevations):
            if elevation is not None and math.isfinite(float(elevation)):
                cache[_cache_key(*location)] = float(elevation)
                looked_up += 1
    if looked_up:
        try:
            ELEVATION_CACHE.write_text(json.dumps(cache, separators=(",", ":")), encoding="utf-8")
        except OSError as error:
            raise HTTPException(500, f"Could not write the elevation cache: {error}")
    return cache, offline


@router.post("/api/elevation/fill")
def fill_elevations():
    table_specs = (
        ("households", "id, lat, lon"),
        ("water_sources", "id, lat, lon"),
        ("facilities", "id, lat, lon"),
    )
    with connect() as con:
        pending = {}
        for table, columns in table_specs:
            pending[table] = [
                dict(row) for row in con.execute(
                    f"SELECT {columns} FROM {table} WHERE elevation_m IS NULL")
            ]
        locations = sorted({
            (row["lat"], row["lon"])
            for records in pending.values() for row in records
            if row["lat"] is not None and row["lon"] is not None
        })
        cache, offline = _lookup_elevations(locations, _read_elevation_cache())
        updated = 0
        skipped = 0
        for table, records in pending.items():
            for row in records:
                if row["lat"] is None or row["lon"] is None:
                    skipped += 1
                    continue
                elevation = cache.get(_cache_key(row["lat"], row["lon"]))
                if elevation is None:
                    skipped += 1
                    continue
                con.execute(
                    f"UPDATE {table} SET elevation_m=?, elevation_source='lookup' "
                    "WHERE id=? AND elevation_m IS NULL",
                    (elevation, row["id"])
                )
                updated += 1
    return {"updated": updated, "skipped": skipped, "offline": offline,
            "message": "Elevation lookup unavailable; remaining rows were skipped." if offline else None}


@router.get("/api/sim/settings")
def get_pressure_settings():
    with connect() as con:
        return _stored_settings(con)


@router.put("/api/sim/settings")
def update_pressure_settings(update: PressureSettingsIn):
    fields_set = getattr(update, "model_fields_set", update.__fields_set__)
    changes = {key: getattr(update, key) for key in fields_set}
    _validate_settings(changes)
    with connect() as con:
        settings = _stored_settings(con)
        settings.update(changes)
        if not settings["min_psi"] <= settings["low_psi"] <= settings["max_psi"]:
            raise HTTPException(400, "Pressure limits must satisfy min <= low <= max.")
        con.executemany(
            "INSERT INTO sim_settings (name, value) VALUES (?, ?) "
            "ON CONFLICT(name) DO UPDATE SET value=excluded.value",
            list(changes.items())
        )
        return settings


@router.post("/api/sim/pressure")
def run_pressure(request: PressureRunIn):
    if not math.isfinite(request.per_household_lpd) or not 0 <= request.per_household_lpd <= 1000000:
        raise HTTPException(400, "Per-household demand must be between 0 and 1,000,000 L/day.")
    _validate_settings(request.settings)
    if request.peak_factor is not None and (
            not math.isfinite(request.peak_factor) or not 0.1 <= request.peak_factor <= 20):
        raise HTTPException(400, "Peak factor must be between 0.1 and 20.")
    if any(not math.isfinite(value) or not 0 <= value <= 500
           for value in request.head_boost_m.values()):
        raise HTTPException(400, "Spring head boost must be between 0 and 500 m.")
    if any(not math.isfinite(value) or not 0 <= value <= 300
           for value in request.prv_psi.values()):
        raise HTTPException(400, "PRV pressure must be between 0 and 300 psi.")

    with connect() as con:
        settings = _stored_settings(con)
        settings.update(request.settings)
        if not settings["min_psi"] <= settings["low_psi"] <= settings["max_psi"]:
            raise HTTPException(400, "Pressure limits must satisfy min <= low <= max.")
        points = [
            {"type": "household", **dict(row)}
            for row in con.execute("""SELECT h.id, h.code, h.name, b.id AS barangay_id,
                                             b.name AS barangay, h.lat, h.lon, h.elevation_m
                                      FROM households h JOIN barangays b ON b.id=h.barangay_id""")
        ]
        points.extend(
            {"type": "facility", **dict(row)}
            for row in con.execute("""SELECT f.id, f.name, f.barangay, b.id AS barangay_id,
                                             f.lat, f.lon, f.elevation_m, f.daily_demand_lpd
                                      FROM facilities f LEFT JOIN barangays b
                                        ON lower(b.name)=lower(f.barangay)""")
        )
        sources = [dict(row) for row in con.execute(
            "SELECT id, name, elevation_m FROM water_sources")]
        pipes = [dict(row) for row in con.execute("SELECT * FROM pipes")]
    return calculate_pressure(
        points, sources, pipes, request.per_household_lpd, settings,
        request.head_boost_m, request.prv_psi, request.peak_factor
    )


@router.post("/api/sim/household/auto")
def add_auto_households(request: AutoHouseholdsIn):
    if not 1 <= request.count <= 100:
        raise HTTPException(400, "Count must be between 1 and 100.")
    if request.zone not in ("hill", "lowland", "mixed"):
        raise HTTPException(400, "Zone must be hill, lowland, or mixed.")
    with connect() as con:
        barangay = con.execute(
            "SELECT id, name FROM barangays WHERE lower(name)=lower(?)", (request.barangay,)
        ).fetchone()
        if not barangay:
            raise HTTPException(404, f"Unknown barangay: {request.barangay}")
        houses = [dict(row) for row in con.execute(
            """SELECT lat, lon, elevation_m, elevation_source FROM households
               WHERE barangay_id=? AND position_source!='scenario'
                 AND lat IS NOT NULL AND lon IS NOT NULL AND elevation_m IS NOT NULL""",
            (barangay["id"],)
        )]
        try:
            locations = choose_auto_household_candidates(houses, request.count, request.zone)
        except ValueError as error:
            raise HTTPException(400, str(error))
        created = []
        for location in locations:
            result = create_scenario_household(
                con, location["lat"], location["lon"], barangay["id"],
                location["elevation_m"], location["elevation_source"]
            )
            result["elevation_m"] = location["elevation_m"]
            created.append(result)
    return {"count": len(created), "barangay": barangay["name"], "zone": request.zone,
            "households": created}


@router.delete("/api/sim/household/{household_id}")
def delete_scenario_household(household_id: int):
    with connect() as con:
        household = con.execute(
            "SELECT code, is_scenario FROM households WHERE id=?", (household_id,)
        ).fetchone()
        if not household:
            raise HTTPException(404, "Household not found")
        if not household["is_scenario"]:
            raise HTTPException(403, "Only scenario households can be removed with this endpoint.")
        if household["code"]:
            con.execute("DELETE FROM pipes WHERE name=? AND is_scenario=1",
                        (f"Service hose - {household['code']}",))
        con.execute("DELETE FROM households WHERE id=?", (household_id,))
    return {"deleted": household_id}


@router.delete("/api/sim/pipe/{pipe_id}")
def delete_scenario_pipe(pipe_id: int):
    with connect() as con:
        pipe = con.execute("SELECT is_scenario FROM pipes WHERE id=?", (pipe_id,)).fetchone()
        if not pipe:
            raise HTTPException(404, "Pipe not found")
        if not pipe["is_scenario"]:
            raise HTTPException(403, "Only scenario pipes can be removed with this endpoint.")
        con.execute("DELETE FROM pipes WHERE id=?", (pipe_id,))
    return {"deleted": pipe_id}
