"""Build the game's two geometry levels from the CIA 2000 world boundary layer."""

import gzip
import json
import pathlib
import re
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).parent
SOURCE = ROOT / ".historical_2000.json"
SERVICE = "https://services.arcgis.com/8df8p0NlLFEShl0r/arcgis/rest/services/Historic_National_Boundaries_NEW/FeatureServer/0/query"
ALIASES = {
    "BHS": "Bahamas",
    "BRN": "Brunei Darussalam",
    "CIV": "Côte d'Ivoire",
    "COD": "Congo DRC",
    "COG": "Congo",
    "MKD": "The Former Yugoslav Republic of Macedonia",
    "PSE": "Palestinian Territory",
    "TZA": "Tanzania",
    "USA": "United States",
}


def download_source():
    query = urllib.parse.urlencode({
        "where": "1=1", "outFields": "NAME_2", "outSR": "4326",
        "f": "geojson", "returnGeometry": "true",
    })
    with urllib.request.urlopen(f"{SERVICE}?{query}", timeout=60) as response:
        SOURCE.write_bytes(response.read())


def point_segment_distance_sq(point, start, end):
    dx, dy = end[0] - start[0], end[1] - start[1]
    length_sq = dx * dx + dy * dy
    t = 0 if not length_sq else max(0, min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / length_sq))
    return (point[0] - start[0] - t * dx) ** 2 + (point[1] - start[1] - t * dy) ** 2


def simplify_open(points, tolerance_sq):
    if len(points) <= 2:
        return points
    keep = bytearray(len(points))
    keep[0] = keep[-1] = 1
    stack = [(0, len(points) - 1)]
    while stack:
        start, end = stack.pop()
        farthest, max_distance = -1, tolerance_sq
        for i in range(start + 1, end):
            distance = point_segment_distance_sq(points[i], points[start], points[end])
            if distance > max_distance:
                farthest, max_distance = i, distance
        if farthest >= 0:
            keep[farthest] = 1
            stack.extend(((start, farthest), (farthest, end)))
    return [point for i, point in enumerate(points) if keep[i]]


def simplify_ring(points, tolerance):
    if len(points) <= 4 or tolerance <= 0:
        return points
    closed = points[0] == points[-1]
    ring = points[:-1] if closed else points
    if len(ring) <= 3:
        return points

    def farthest_from(index):
        anchor = ring[index]
        return max(range(len(ring)), key=lambda i: (ring[i][0] - anchor[0]) ** 2 + (ring[i][1] - anchor[1]) ** 2)

    first = farthest_from(0)
    second = farthest_from(first)

    def arc(start, end):
        out, index = [], start
        while True:
            out.append(ring[index])
            if index == end:
                return out
            index = (index + 1) % len(ring)

    a = simplify_open(arc(first, second), tolerance * tolerance)
    b = simplify_open(arc(second, first), tolerance * tolerance)
    result = a[:-1] + b[:-1]
    if len(result) < 3:
        return points
    if closed:
        result.append(result[0])
    return result


def simplify_geometry(geometry, tolerance):
    kind = geometry["type"]
    coordinates = geometry["coordinates"]
    if kind == "Polygon":
        simplified = [[simplify_ring(ring, tolerance) for ring in coordinates]]
        return {"type": kind, "coordinates": simplified[0]}
    if kind == "MultiPolygon":
        return {
            "type": kind,
            "coordinates": [[simplify_ring(ring, tolerance) for ring in polygon] for polygon in coordinates],
        }
    return geometry


def iter_rings(geometry):
    if geometry["type"] == "Polygon":
        yield from geometry["coordinates"]
    elif geometry["type"] == "MultiPolygon":
        for polygon in geometry["coordinates"]:
            yield from polygon


def main():
    if not SOURCE.exists():
        download_source()
    historical = json.loads(SOURCE.read_text(encoding="utf-8"))
    current = json.loads((ROOT / "countries_2000_proper.geojson").read_text(encoding="utf-8"))
    natural_earth = json.loads((ROOT / "countries_natural_earth.geojson").read_text(encoding="utf-8"))
    name_by_iso = {feature["id"]: feature["properties"]["name"] for feature in natural_earth["features"]}
    normalize = lambda name: re.sub(r"[^a-z0-9]", "", name.casefold())
    by_name = {normalize(feature["properties"]["NAME_2"]): feature for feature in historical["features"]}
    current["features"] = [feature for feature in current["features"] if feature["properties"].get("owner") != "CS-KM"]
    serbia = by_name[normalize("Serbia")]["geometry"]
    montenegro = by_name[normalize("Montenegro")]["geometry"]
    yugoslavia_polygons = []
    for geometry in (serbia, montenegro):
        if geometry["type"] == "Polygon":
            yugoslavia_polygons.append(geometry["coordinates"])
        elif geometry["type"] == "MultiPolygon":
            yugoslavia_polygons.extend(geometry["coordinates"])
    yugoslavia = {
        "type": "Feature",
        "properties": {
            "ISO_A3": "YUG", "NAME": "Yugoslavia", "ADMIN": "Yugoslavia",
            "owner": "YUG", "name_ru": "\u042e\u0433\u043e\u0441\u043b\u0430\u0432\u0438\u044f",
        },
        "geometry": {"type": "MultiPolygon", "coordinates": yugoslavia_polygons},
    }
    current["features"] = [feature for feature in current["features"] if feature["properties"].get("owner") != "YUG"]
    current["features"].append(yugoslavia)
    details, missing = [], []
    total_base, total_detail = 0, 0

    for feature in current["features"]:
        owner = feature["properties"].get("owner")
        historical_name = ALIASES.get(owner, name_by_iso.get(owner, ""))
        if owner == "YUG":
            detail_geometry = yugoslavia["geometry"]
        else:
            source = by_name.get(normalize(historical_name))
            if not source:
                missing.append(owner)
                continue
            detail_geometry = source["geometry"]
        feature["geometry"] = simplify_geometry(detail_geometry, 0.03)
        detail_geometry = simplify_geometry(detail_geometry, 0.003)
        details.append({"type": "Feature", "properties": {"owner": owner}, "geometry": detail_geometry})
        total_base += sum(len(ring) for ring in iter_rings(feature["geometry"]))
        total_detail += sum(len(ring) for ring in iter_rings(detail_geometry))

    (ROOT / "countries_2000_proper.geojson").write_text(
        json.dumps(current, separators=(",", ":")), encoding="utf-8",
    )
    payload = json.dumps({"type": "FeatureCollection", "features": details}, separators=(",", ":")).encode()
    output = ROOT / "countries_2000_detail.geojson.gz"
    output.write_bytes(gzip.compress(payload, compresslevel=9, mtime=0))
    print(f"historical countries: {len(details)}, base vertices: {total_base}, detail vertices: {total_detail}, missing: {missing}, gzip bytes: {output.stat().st_size}")


if __name__ == "__main__":
    main()
