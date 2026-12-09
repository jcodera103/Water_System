import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).with_name("water.db")

SCHEMA = """
CREATE TABLE IF NOT EXISTS barangays (
    id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL,
    lat REAL, lon REAL, population INTEGER
);
CREATE TABLE IF NOT EXISTS consumption (          -- m3 (cb/m) per period
    id INTEGER PRIMARY KEY, barangay_id INTEGER NOT NULL REFERENCES barangays(id),
    period TEXT NOT NULL, m3 REAL, UNIQUE (barangay_id, period)
);
CREATE TABLE IF NOT EXISTS consumers (            -- number of consumers
    id INTEGER PRIMARY KEY, barangay_id INTEGER NOT NULL REFERENCES barangays(id),
    count INTEGER, as_of TEXT, UNIQUE (barangay_id, as_of)
);
CREATE TABLE IF NOT EXISTS water_sources (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL,
    barangay_id INTEGER NOT NULL REFERENCES barangays(id),
    type TEXT, status TEXT, available_lpd REAL,   -- L/day, unknown until provided
    lat REAL, lon REAL, remarks TEXT, UNIQUE (barangay_id, name)
);
CREATE TABLE IF NOT EXISTS households (
    id INTEGER PRIMARY KEY, code TEXT, name TEXT,
    barangay_id INTEGER NOT NULL REFERENCES barangays(id),
    members INTEGER, meter_no TEXT, status TEXT, lat REAL, lon REAL,
    simulated INTEGER NOT NULL DEFAULT 0,  -- 1 = generated position, not surveyed
    position_source TEXT NOT NULL DEFAULT 'random',  -- random | osm_building | osm_road
    is_scenario INTEGER NOT NULL DEFAULT 0 CHECK (is_scenario IN (0, 1))
);
CREATE TABLE IF NOT EXISTS facilities (
    id INTEGER PRIMARY KEY,
    category TEXT NOT NULL CHECK (category IN ('school', 'barangay_hall', 'commercial')),
    name TEXT NOT NULL,
    barangay TEXT,
    lat REAL,
    lon REAL,
    position_source TEXT NOT NULL CHECK (position_source IN ('osm_named', 'simulated', 'manual')),
    remarks TEXT,
    daily_demand_lpd REAL,
    UNIQUE (category, name)
);
CREATE TABLE IF NOT EXISTS pipes (
    id INTEGER PRIMARY KEY, name TEXT, source_id INTEGER REFERENCES water_sources(id),
    barangay_id INTEGER REFERENCES barangays(id),
    diameter_mm REAL, material TEXT, status TEXT,
    coordinates TEXT NOT NULL,                    -- JSON [[lon,lat],[lon,lat],...]
    is_scenario INTEGER NOT NULL DEFAULT 0 CHECK (is_scenario IN (0, 1))
);
CREATE TABLE IF NOT EXISTS shortages (
    id INTEGER PRIMARY KEY, barangay_id INTEGER NOT NULL REFERENCES barangays(id),
    year INTEGER NOT NULL, period TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sim_settings (
    name TEXT PRIMARY KEY, value REAL NOT NULL
);
"""

def connect():
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    return con

def init_db():
    with connect() as con:
        con.executescript(SCHEMA)
        cols = [r["name"] for r in con.execute("PRAGMA table_info(households)")]
        if "simulated" not in cols:   # upgrade an older water.db
            con.execute("ALTER TABLE households ADD COLUMN simulated INTEGER NOT NULL DEFAULT 0")
        if "position_source" not in cols:
            con.execute("ALTER TABLE households ADD COLUMN position_source TEXT NOT NULL DEFAULT 'random'")
        if "is_scenario" not in cols:
            con.execute("ALTER TABLE households ADD COLUMN is_scenario INTEGER NOT NULL DEFAULT 0 CHECK (is_scenario IN (0, 1))")
        pipe_cols = [r["name"] for r in con.execute("PRAGMA table_info(pipes)")]
        if "is_scenario" not in pipe_cols:
            con.execute("ALTER TABLE pipes ADD COLUMN is_scenario INTEGER NOT NULL DEFAULT 0 CHECK (is_scenario IN (0, 1))")
        for table in ("households", "water_sources", "facilities"):
            table_cols = [r["name"] for r in con.execute(f"PRAGMA table_info({table})")]
            if "elevation_m" not in table_cols:
                con.execute(f"ALTER TABLE {table} ADD COLUMN elevation_m REAL")
            if "elevation_source" not in table_cols:
                con.execute(f"ALTER TABLE {table} ADD COLUMN elevation_source TEXT")
        facility_cols = [r["name"] for r in con.execute("PRAGMA table_info(facilities)")]
        if "daily_demand_lpd" not in facility_cols:
            con.execute("ALTER TABLE facilities ADD COLUMN daily_demand_lpd REAL")
        con.executemany(
            "INSERT OR IGNORE INTO sim_settings (name, value) VALUES (?, ?)",
            (("min_psi", 7), ("low_psi", 15), ("max_psi", 100),
             ("peak_factor", 3), ("minor_loss_m", 1))
        )
