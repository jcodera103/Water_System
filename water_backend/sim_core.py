import json
import math
import random


def _rows(con, sql, args=()):
    return [dict(row) for row in con.execute(sql, args).fetchall()]


def _distance_m(lon1, lat1, lon2, lat2):
    radius = 6371000
    lat1_rad, lat2_rad = math.radians(lat1), math.radians(lat2)
    delta_lat = lat2_rad - lat1_rad
    delta_lon = math.radians(lon2 - lon1)
    value = math.sin(delta_lat / 2) ** 2 + math.cos(lat1_rad) * math.cos(lat2_rad) * math.sin(delta_lon / 2) ** 2
    return radius * 2 * math.atan2(math.sqrt(value), math.sqrt(1 - value))


def _point_nearest_on_line(lon, lat, coordinates):
    best = None
    scale_y = 111320
    scale_x = scale_y * math.cos(math.radians(lat))
    for start, end in zip(coordinates, coordinates[1:]):
        ax, ay = (start[0] - lon) * scale_x, (start[1] - lat) * scale_y
        bx, by = (end[0] - lon) * scale_x, (end[1] - lat) * scale_y
        dx, dy = bx - ax, by - ay
        denominator = dx * dx + dy * dy
        fraction = 0 if denominator == 0 else max(0, min(1, -(ax * dx + ay * dy) / denominator))
        nearest_lon = start[0] + fraction * (end[0] - start[0])
        nearest_lat = start[1] + fraction * (end[1] - start[1])
        distance = math.hypot(ax + fraction * dx, ay + fraction * dy)
        if best is None or distance < best[2]:
            best = (nearest_lon, nearest_lat, distance)
    return best


def _line_length_m(coordinates):
    return sum(_distance_m(a[0], a[1], b[0], b[1]) for a, b in zip(coordinates, coordinates[1:]))


def _line_distance_m(first, second):
    distances = [
        _point_nearest_on_line(point[0], point[1], second)[2]
        for point in first
    ] + [
        _point_nearest_on_line(point[0], point[1], first)[2]
        for point in second
    ]
    return min(distances) if distances else math.inf


def _pipe_kind(name):
    if name.startswith("Trunk main"):
        return "trunk"
    if name.startswith("Branch main"):
        return "branch"
    if name.startswith("Service hose -"):
        return "hose"
    if name.startswith("Facility line -"):
        return "facility"
    return None


def create_scenario_household(con, lat, lon, barangay_id=None, elevation_m=None, elevation_source=None):
    if barangay_id is None:
        barangays = _rows(con, """SELECT id, lat, lon FROM barangays
                                  WHERE lat IS NOT NULL AND lon IS NOT NULL""")
        if not barangays:
            raise ValueError("No geolocated barangays are available.")
        nearest_barangay = min(barangays, key=lambda row: _distance_m(lon, lat, row["lon"], row["lat"]))
        barangay_id = nearest_barangay["id"]

    existing_codes = {row["code"] for row in _rows(
        con, "SELECT code FROM households WHERE code IS NOT NULL")}
    sequence = 1
    while f"SIM-{sequence:04d}" in existing_codes:
        sequence += 1
    code = f"SIM-{sequence:04d}"
    cur = con.execute(
        """INSERT INTO households
           (code, name, barangay_id, members, status, lat, lon, simulated, position_source,
            elevation_m, elevation_source, is_scenario)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,1)""",
        (code, "Scenario household", barangay_id, 4, "scenario", lat, lon, 1, "scenario",
         elevation_m, elevation_source or ("manual" if elevation_m is not None else None))
    )
    household_id = cur.lastrowid

    candidates = []
    for pipe in _rows(con, """SELECT id, name, diameter_mm, material, coordinates FROM pipes
                              WHERE material='Steel'
                                AND (name LIKE 'Trunk main%' OR name LIKE 'Branch main%')"""):
        coordinates = json.loads(pipe["coordinates"])
        closest = _point_nearest_on_line(lon, lat, coordinates)
        if closest:
            candidates.append((closest[2], pipe, closest[:2]))
    nearest = min(candidates, key=lambda item: item[0]) if candidates else None
    hose_length = nearest[0] if nearest and nearest[0] <= 600 else None
    warning = None
    if hose_length is not None:
        _, _, connection = nearest
        con.execute(
            """INSERT INTO pipes (name, diameter_mm, material, status, coordinates, is_scenario)
               VALUES (?,?,?,?,?,1)""",
            (f"Service hose - {code}", 20, "Service hose", "scenario",
             json.dumps([[lon, lat], list(connection)]))
        )
    else:
        warning = "No steel main is within 600 m; household added without a hose."
    return {"id": household_id, "code": code, "hose_length_m": hose_length,
            "warning": warning, "barangay_id": barangay_id}


def calculate_pressure(points, sources, pipes, per_household_lpd, settings,
                       head_boost_m=None, prv_psi=None, peak_factor=None):
    head_boost_m = head_boost_m or {}
    prv_psi = prv_psi or {}
    peak_factor = settings["peak_factor"] if peak_factor is None else peak_factor

    trunks, branches = [], []
    terminals = {}
    for original in pipes:
        pipe = dict(original)
        pipe["coordinates"] = json.loads(pipe["coordinates"]) if isinstance(pipe["coordinates"], str) else pipe["coordinates"]
        pipe["kind"] = _pipe_kind(pipe.get("name") or "")
        pipe["closed"] = (pipe.get("status") or "").lower() == "closed"
        if pipe["kind"] is None or len(pipe["coordinates"]) < 2:
            continue
        if pipe["kind"] == "trunk" and pipe.get("source_id") is not None:
            trunks.append(pipe)
        elif pipe["kind"] == "branch":
            branches.append(pipe)
        elif pipe["kind"] in ("hose", "facility"):
            terminals[pipe["name"]] = pipe

    sources_by_id = {str(source["id"]): source for source in sources}
    route_by_point = {}
    point_demands = {}
    status_items = []

    for point in points:
        kind = point["type"]
        point_id = str(point["id"])
        point_key = (kind, point_id)
        target_lon, target_lat = point.get("lon"), point.get("lat")
        terminal_name = (f"Service hose - {point.get('code')}" if kind == "household"
                         else f"Facility line - {point.get('name')}")
        terminal = terminals.get(terminal_name)
        route = None
        source = None
        disconnected_reason = None
        if target_lon is None or target_lat is None or terminal is None or terminal["closed"]:
            disconnected_reason = "disconnected"
        else:
            house_endpoints = terminal["coordinates"]
            nearest_end = min(house_endpoints, key=lambda pair: _distance_m(
                target_lon, target_lat, pair[0], pair[1]))
            connection = house_endpoints[-1] if nearest_end == house_endpoints[0] else house_endpoints[0]
            close_branches = []
            if not terminal["closed"]:
                for branch in branches:
                    if branch["closed"]:
                        continue
                    if point.get("barangay_id") is not None and branch.get("barangay_id") != point["barangay_id"]:
                        continue
                    nearest = _point_nearest_on_line(connection[0], connection[1], branch["coordinates"])
                    if nearest and nearest[2] <= 75:
                        close_branches.append((nearest[2], branch))
            if close_branches:
                branch = min(close_branches, key=lambda item: item[0])[1]
                trunk_options = [
                    (_line_distance_m(branch["coordinates"], trunk["coordinates"]), trunk)
                    for trunk in trunks if not trunk["closed"]
                ]
                trunk_options = [item for item in trunk_options if item[0] <= 75]
                if trunk_options:
                    trunk = min(trunk_options, key=lambda item: item[0])[1]
                    source = sources_by_id.get(str(trunk.get("source_id")))
                    if source:
                        route = [trunk, branch, terminal]
            if route is None:
                trunk_options = [
                    (_point_nearest_on_line(connection[0], connection[1], trunk["coordinates"])[2], trunk)
                    for trunk in trunks if not trunk["closed"]
                ]
                trunk_options = [item for item in trunk_options if item[0] <= 75]
                if trunk_options:
                    trunk = min(trunk_options, key=lambda item: item[0])[1]
                    source = sources_by_id.get(str(trunk.get("source_id")))
                    if source:
                        route = [trunk, terminal]
            if route is None:
                disconnected_reason = "disconnected"

        if kind == "household":
            demand = per_household_lpd
        else:
            demand = float(point.get("daily_demand_lpd") or 0)
        point_demands[point_key] = demand
        if route:
            route_by_point[point_key] = (route, source)
        status_items.append({
            "type": kind, "id": point["id"],
            "name": (point.get("code") or point.get("name") or "") if kind == "household"
                    else (point.get("name") or ""),
            "barangay": point.get("barangay") or "", "elevation_m": point.get("elevation_m"),
            "_key": point_key, "_route": route, "_source": source, "_disconnected": disconnected_reason
        })

    flow_by_pipe = {}
    for key, (route, _) in route_by_point.items():
        for pipe in route:
            flow_by_pipe[str(pipe["id"])] = flow_by_pipe.get(str(pipe["id"]), 0) + point_demands[key]

    results = []
    for item in status_items:
        route = item.pop("_route")
        source = item.pop("_source")
        disconnected_reason = item.pop("_disconnected")
        item.pop("_key")
        if disconnected_reason or not route or not source:
            item.update({"psi": None, "status": "disconnected", "limited_by": "disconnected"})
            results.append(item)
            continue
        if source.get("elevation_m") is None or item["elevation_m"] is None:
            item.update({"psi": None, "status": "no elevation", "limited_by": "no elevation"})
            results.append(item)
            continue

        static_head = float(source["elevation_m"]) + float(head_boost_m.get(str(source["id"]), 0)) - float(item["elevation_m"])
        remaining_head = static_head - settings["minor_loss_m"]
        friction_total = 0
        pipe_losses = []
        pressure_limited = False
        pipe_size_failure = False
        for pipe in route:
            diameter_mm = float(pipe.get("diameter_mm") or 0)
            if diameter_mm <= 0:
                pipe_size_failure = True
                break
            diameter_m = diameter_mm / 1000
            flow_m3_s = flow_by_pipe.get(str(pipe["id"]), 0) / 1000 / 86400 * peak_factor
            material = (pipe.get("material") or "").strip().lower()
            coefficient = 150 if material in ("pe", "hdpe", "ldpe") or "polyethylene" in material else 130
            friction = 10.67 * _line_length_m(pipe["coordinates"]) * flow_m3_s ** 1.852 / (
                coefficient ** 1.852 * diameter_m ** 4.87)
            friction_total += friction
            pipe_losses.append((friction, diameter_mm))
            remaining_head -= friction
            cap = prv_psi.get(str(pipe["id"]))
            if cap is not None:
                cap_head = float(cap) / 1.422
                if remaining_head > cap_head:
                    remaining_head = cap_head
                    pressure_limited = True

        psi = None if pipe_size_failure else remaining_head * 1.422
        if pipe_size_failure:
            status = "no service"
            limited_by = "pipe size"
        elif pressure_limited:
            limited_by = "pressure-reducing valve"
        elif (pipe_losses and max(pipe_losses, key=lambda item: item[0])[0] > 1
              and max(pipe_losses, key=lambda item: item[0])[1] <= 32):
            limited_by = "pipe size"
        elif friction_total > settings["minor_loss_m"]:
            limited_by = "friction"
        else:
            limited_by = "static head"
        if not pipe_size_failure:
            if psi < settings["min_psi"]:
                status = "no service"
            elif psi < settings["low_psi"]:
                status = "low"
            elif psi <= settings["max_psi"]:
                status = "ok"
            else:
                status = "excess"
        item.update({"psi": psi, "status": status, "limited_by": limited_by})
        results.append(item)

    counts = {}
    barangay_counts = {}
    numeric_pressures = []
    for result in results:
        counts[result["status"]] = counts.get(result["status"], 0) + 1
        barangay = result["barangay"] or "Unassigned"
        by_status = barangay_counts.setdefault(barangay, {})
        by_status[result["status"]] = by_status.get(result["status"], 0) + 1
        if result["psi"] is not None:
            numeric_pressures.append(result["psi"])
    summary = {
        "min_psi": min(numeric_pressures) if numeric_pressures else None,
        "avg_psi": sum(numeric_pressures) / len(numeric_pressures) if numeric_pressures else None,
        "max_psi": max(numeric_pressures) if numeric_pressures else None,
        "counts": counts,
        "by_barangay": [{"barangay": name, "counts": by_status}
                        for name, by_status in sorted(barangay_counts.items())]
    }
    return {"summary": summary, "points": results}


def choose_auto_household_candidates(houses, count, zone):
    if not houses:
        raise ValueError("No houses have elevations in this barangay. Fill elevations first.")
    ordered = sorted(houses, key=lambda house: house["elevation_m"])
    low_elevation = ordered[0]["elevation_m"]
    high_elevation = ordered[-1]["elevation_m"]
    low = [house for house in ordered if house["elevation_m"] == low_elevation]
    high = [house for house in ordered if house["elevation_m"] == high_elevation]
    placed = []
    for _ in range(count):
        selected_zone = random.choice(("hill", "lowland")) if zone == "mixed" else zone
        candidates = high if selected_zone == "hill" else low
        house = random.choice(candidates)
        offset_lat = random.uniform(-0.00004, 0.00004)
        offset_lon = random.uniform(-0.00004, 0.00004)
        placed.append({
            "lat": house["lat"] + offset_lat,
            "lon": house["lon"] + offset_lon,
            "elevation_m": house["elevation_m"],
            "elevation_source": house.get("elevation_source") or "lookup"
        })
    return placed
