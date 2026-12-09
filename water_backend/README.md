# Ginatilan Water System – Python backend

Setup (Python 3.10+):

    pip install -r requirements.txt
    python seed.py                 # creates water.db and loads the provided sheets
    python generate_households.py  # one household per consumer, randomly placed (simulated)
    python seed_facilities.py      # OSM name matches or spaced simulated facility positions
    uvicorn main:app --reload

Open http://localhost:8000/docs to try every endpoint.
Copy your index.html into this folder to have it served at http://localhost:8000/

Key endpoints: /api/map (GeoJSON layers), /api/barangays, /api/sources,
/api/households (GET/POST), /api/households/{id} (PATCH household name/member count;
PUT position/elevation; DELETE scenario households only), /api/facilities, /api/pipes,
/api/consumption, /api/shortages, /api/summary/{barangay}

Add a household:  POST /api/households  {"barangay":"Palanas","name":"Dela Cruz","lat":9.553,"lon":123.316}
Update a facility position: PUT /api/facilities/{id} {"lat":9.553,"lon":123.316}
Add a pipe:       POST /api/pipes  {"source":"Banahaw Spring","barangay":"Palanas",
                  "coordinates":[[123.316,9.553],[123.318,9.555]]}

Facility positions that do not match a named OpenStreetMap feature are simulated,
are marked as such on the map, and are not survey-verified.
