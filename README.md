# safetyroad-
my site
UrbanRoads — Mobile (SVG map)

Run locally:
1. Put all files (index.html, style.css, app.js, config.example.js, regions.geojson, mock_feed.json) into one folder.
2. Copy config.example.js -> config.js and adjust if needed.
3. Start server:
   python -m http.server 8000
4. Open http://localhost:8000

Notes:
- The app uses a local SVG map (regions.geojson). Replace with a more detailed GeoJSON if needed.
- Reports are saved in localStorage (key: urban_local_reports_v1).
- "AI check" is a simulated client-side verification for demo only.
- The maps/ folder includes previous map demos (svg_map and yandex_map) for reference.