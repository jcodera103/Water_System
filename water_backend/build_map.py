"""Builds map.html with Folium from water.db (the same data your API serves).

Run:  python build_map.py      -> creates map.html and opens it in your browser.
Household AND water-source positions are SIMULATED until real GPS points are entered.
"""
import math
import random
import webbrowser
from pathlib import Path

import folium

from db import connect

COLORS = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#008080", "#9a6324",
          "#800000", "#808000", "#000075", "#e377c2", "#17becf", "#ff7f0e", "#2ca02c", "#7f7f7f"]
M_PER_DEG = 111_320
CENTER = (9.5692142, 123.3176995)            # Ginatilan town center (as in your page)
OUT = Path(__file__).with_name("map.html")


def sim_source_points(rng, lat, lon, n):
    """Spread n water sources 300-700 m east (inland) of the barangay point."""
    pts = []
    for _ in range(n):
        r, t = rng.uniform(300, 700), rng.uniform(-math.pi / 3, math.pi / 3)
        pts.append((lat + r * math.sin(t) / M_PER_DEG,
                    lon + r * math.cos(t) / (M_PER_DEG * math.cos(math.radians(lat)))))
    return pts


def build():
    con = connect()
    m = folium.Map(location=CENTER, zoom_start=13, tiles="OpenStreetMap", prefer_canvas=True)
    folium.TileLayer(
        tiles="https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        attr="Imagery © Esri, Earthstar Geographics", name="Satellite").add_to(m)

    shortage = {}
    for r in con.execute("""SELECT b.name, s.year, s.period FROM shortages s
                            JOIN barangays b ON b.id = s.barangay_id ORDER BY s.year"""):
        shortage.setdefault(r["name"], []).append(f'{r["year"]}: {r["period"]}')

    barangays = con.execute("""SELECT b.id, b.name, b.lat, b.lon,
                               (SELECT count FROM consumers c WHERE c.barangay_id = b.id) AS consumers
                               FROM barangays b ORDER BY b.name""").fetchall()
    places = folium.FeatureGroup(name="Barangays (shortage = red)")
    sources_group = folium.FeatureGroup(name="Water sources (simulated positions)")
    rng = random.Random(7)

    for i, b in enumerate(barangays):
        color = COLORS[i % len(COLORS)]
        sources = [r["name"] for r in con.execute(
            "SELECT name FROM water_sources WHERE barangay_id = ? ORDER BY name", (b["id"],))]
        latest = con.execute("""SELECT m3 FROM consumption WHERE barangay_id = ?
                                AND period = '2026 (Jan-Aug)'""", (b["id"],)).fetchone()
        short = shortage.get(b["name"], [])

        if b["lat"] is not None:
            html = (f"<b>{b['name']}</b><br>Consumers: {b['consumers'] or 0}"
                    f"<br>Water sources: {len(sources)}"
                    f"<br>Jan–Aug 2026: {latest['m3']:,.0f} m³" if latest else f"<b>{b['name']}</b>")
            if short:
                html += "<br><span style='color:#d94f54'><b>Water shortage:</b><br>" + "<br>".join(short) + "</span>"
            folium.CircleMarker((b["lat"], b["lon"]), radius=9, color="#d94f54" if short else "#102b55",
                                weight=3, fill=True, fill_color=color, fill_opacity=0.9,
                                popup=folium.Popup(html, max_width=260), tooltip=b["name"]).add_to(places)
            for (la, lo), name in zip(sim_source_points(rng, b["lat"], b["lon"], len(sources)), sources):
                folium.Marker((la, lo), tooltip=name, icon=folium.Icon(color="blue", icon="tint", prefix="fa"),
                              popup=folium.Popup(f"<b>{name}</b><br>Barangay: {b['name']}"
                                                 "<br><i>Position simulated</i>", max_width=240)).add_to(sources_group)

        homes = folium.FeatureGroup(name=f"Households – {b['name']}", show=b["lat"] is not None)
        for h in con.execute("""SELECT code, lat, lon FROM households
                                WHERE barangay_id = ? AND lat IS NOT NULL""", (b["id"],)):
            folium.CircleMarker((h["lat"], h["lon"]), radius=3, color=color, weight=1, fill=True,
                                fill_opacity=0.8, tooltip=f"{h['code']} (simulated)").add_to(homes)
        homes.add_to(m)

    places.add_to(m)
    sources_group.add_to(m)
    folium.LayerControl(collapsed=False).add_to(m)
    m.get_root().html.add_child(folium.Element(
        "<div style='position:fixed;bottom:20px;left:20px;z-index:9999;background:#fff;padding:8px 10px;"
        "border:1px solid #999;border-radius:6px;font:12px Arial'>Household and water-source positions "
        "are <b>simulated</b> until real GPS points are entered.</div>"))
    m.save(OUT)
    print("Saved", OUT)
    webbrowser.open(OUT.as_uri())


if __name__ == "__main__":
    build()
