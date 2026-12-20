"""Convert the repository's GeoJSON to the native game's compact map format."""
import json, struct
from decimal import Decimal
from pathlib import Path
root = Path(__file__).resolve().parents[1]
out = root / "native/assets/world.bin"
def u32(f, n): f.write(struct.pack("<I", n))
def string(f, s):
    b = str(s or "").encode("utf-8")
    u32(f, len(b)); f.write(b)
def js_number(n):
    # Match JavaScript's decimal formatting for the coordinates used in city IDs.
    if n == 0: return "0"
    s = repr(n)
    if 1e-6 <= abs(n) < 1e21:
        s = format(Decimal(s), "f")
        return s.rstrip("0").rstrip(".") if "." in s else s
    return s.replace("e-0", "e-").replace("e+0", "e+")
with out.open("wb") as f:
    f.write(b"SVW2")
    features = json.loads((root / "data/countries_2000_proper.geojson").read_text(encoding="utf-8"))["features"]
    u32(f, len(features))
    for feature in features:
        p = feature["properties"]
        string(f, feature.get("id") or p.get("owner"))
        string(f, p.get("name"))
        string(f, p.get("name_ru") or p.get("name"))
        g = feature["geometry"]
        polygons = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"] if g["type"] == "MultiPolygon" else []
        u32(f, len(polygons))
        for polygon in polygons:
            u32(f, len(polygon))
            for ring in polygon:
                u32(f, len(ring))
                for lon, lat, *_ in ring: f.write(struct.pack("<ff", lon + 180, 90 - lat))
    cities = json.loads((root / "data/cities_expanded.geojson").read_text(encoding="utf-8"))["features"]
    u32(f, len(cities))
    for city in cities:
        p = city["properties"]
        string(f, p.get("name_ru") or p.get("name"))
        string(f, p.get("name_en") or p.get("name"))
        lon, lat, *_ = city["geometry"]["coordinates"]
        f.write(struct.pack("<ffI", lon + 180, 90 - lat, max(0, int(p.get("pop_max") or 0))))
print(out, out.stat().st_size)

# Keep the original web city identifiers and source country alongside the map.
# Their order matches the city records in world.bin.
ids_out = root / "native/assets/world_ids.bin"
with ids_out.open("wb") as f:
    f.write(b"SVI1")
    u32(f, len(cities))
    seen = set()
    for city in cities:
        p = city["properties"]
        lon, lat, *_ = city["geometry"]["coordinates"]
        source = p.get("adm0_a3") or ""
        city_id = f"{source or 'UNK'}_{p.get('name') or 'unknown'}_{js_number(lon)}_{js_number(lat)}"
        if city_id in seen: raise ValueError(f"Duplicate city ID: {city_id}")
        seen.add(city_id)
        country = "YUG" if source in ("SRB", "MNE", "CS-KM") else source
        string(f, city_id)
        string(f, country)
print(ids_out, ids_out.stat().st_size)

