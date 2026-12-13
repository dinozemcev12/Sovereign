// Coarse, deterministic terrain belts for the world map. Coordinates follow
// the map's equirectangular projection; values are gameplay terrain classes.
const BELTS = [
  { name: 'Andes', type: 'mountain', points: [[-72,-55],[-70,-35],[-71,-15],[-76,0],[ -77,10]] },
  { name: 'Rockies', type: 'mountain', points: [[-112,30],[-112,40],[-110,50],[-115,60]] },
  { name: 'Sierra Madre', type: 'hill', points: [[-106,18],[-103,25],[-105,32]] },
  { name: 'Appalachians', type: 'hill', points: [[-82,32],[-79,38],[-74,45]] },
  { name: 'Alps', type: 'mountain', points: [[-5,44],[5,46],[12,47],[19,46]] },
  { name: 'Pyrenees', type: 'mountain', points: [[-2,43],[3,42]] },
  { name: 'Carpathians', type: 'mountain', points: [[17,47],[23,48],[27,46]] },
  { name: 'Caucasus', type: 'mountain', points: [[39,43],[46,42]] },
  { name: 'Urals', type: 'mountain', points: [[58,52],[60,58],[61,65]] },
  { name: 'Himalaya', type: 'mountain', points: [[69,35],[78,31],[88,28],[98,28]] },
  { name: 'Hindu Kush', type: 'mountain', points: [[63,36],[70,35],[75,37]] },
  { name: 'Tian Shan', type: 'mountain', points: [[70,42],[80,43],[88,41]] },
  { name: 'Kunlun', type: 'mountain', points: [[77,36],[88,35],[98,36]] },
  { name: 'Zagros', type: 'mountain', points: [[44,36],[49,32],[54,29]] },
  { name: 'Atlas', type: 'mountain', points: [[-10,32],[-2,33],[7,35]] },
  { name: 'Ethiopian Highlands', type: 'hill', points: [[35,7],[39,11],[43,12]] },
  { name: 'Drakensberg', type: 'mountain', points: [[27,-29],[30,-31],[30,-34]] },
  { name: 'Great Dividing Range', type: 'hill', points: [[146,-17],[150,-25],[149,-33],[146,-38]] },
  { name: 'Japan Alps', type: 'mountain', points: [[136,35],[138,37],[140,39]] },
  { name: 'New Zealand Alps', type: 'mountain', points: [[169,-44],[171,-42],[173,-40]] },
];

const TERRAIN = {
  plains: { speed: 1, defense: 1, supply: 1, color: 'rgba(99, 160, 83, 0.16)' },
  hills: { speed: 0.78, defense: 1.18, supply: 0.82, color: 'rgba(201, 157, 77, 0.38)' },
  mountains: { speed: 0.48, defense: 1.42, supply: 0.62, color: 'rgba(176, 103, 72, 0.58)' },
};
const terrainCache = new Map();
const projectedBelts = new WeakMap();

function distanceToSegment(lon, lat, a, b) {
  const cosLat = Math.cos(lat * Math.PI / 180);
  const px = lon * cosLat, py = lat;
  const ax = a[0] * cosLat, ay = a[1];
  const bx = b[0] * cosLat, by = b[1];
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

export function getTerrainAt(map, x, y) {
  const cellKey = `${Math.floor(x / 96)},${Math.floor(y / 96)}`;
  if (terrainCache.has(cellKey)) return terrainCache.get(cellKey);
  const lon = map.lonMin + x / map.width * (map.lonMax - map.lonMin);
  const lat = map.latMax - y / map.height * (map.latMax - map.latMin);
  let terrain = 'plains';
  for (const belt of BELTS) {
    let distance = Infinity;
    for (let i = 1; i < belt.points.length; i++) {
      distance = Math.min(distance, distanceToSegment(lon, lat, belt.points[i - 1], belt.points[i]));
    }
    const threshold = belt.type === 'mountain' ? 1.05 : 1.5;
    if (belt.type === 'mountain' && distance <= threshold) {
      terrainCache.set(cellKey, TERRAIN.mountains);
      return TERRAIN.mountains;
    }
    if (distance <= threshold * (belt.type === 'mountain' ? 2.7 : 1)) terrain = 'hills';
  }
  const result = TERRAIN[terrain];
  terrainCache.set(cellKey, result);
  if (terrainCache.size > 30000) terrainCache.clear();
  return result;
}

export function drawTerrain(map, countries, ctx) {
  const zoom = map.zoom;
  const viewW = ctx.canvas.width / zoom, viewH = ctx.canvas.height / zoom;
  const view = { left: map.camera.x - viewW / 2, right: map.camera.x + viewW / 2,
    top: map.camera.y - viewH / 2, bottom: map.camera.y + viewH / 2 };
  ctx.save();
  ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-map.camera.x, -map.camera.y);
  let belts = projectedBelts.get(map);
  if (!belts) {
    belts = BELTS.map((belt) => {
      const points = belt.points.map(([lon, lat]) => ({ x: map.lonToX(lon), y: map.latToY(lat) }));
      return { points,
        minX: Math.min(...points.map((point) => point.x)), maxX: Math.max(...points.map((point) => point.x)),
        minY: Math.min(...points.map((point) => point.y)), maxY: Math.max(...points.map((point) => point.y)) };
    });
    projectedBelts.set(map, belts);
  }
  for (const country of countries.countries.values()) {
    const box = countries._getCountryBBox(country.iso3, country);
    if (!box || box.maxX < view.left || box.minX > view.right || box.maxY < view.top || box.minY > view.bottom) continue;
    const relevantBelts = belts.filter((belt) => {
      const padX = map.width / 360 * 4, padY = map.height / 180 * 4;
      return belt.maxX + padX >= box.minX && belt.minX - padX <= box.maxX
        && belt.maxY + padY >= box.minY && belt.minY - padY <= box.maxY;
    });
    if (!relevantBelts.length) continue;
    const path = countries._getOrCreatePath(country.iso3);
    if (!path) continue;
    ctx.save();
    ctx.clip(path);
    for (const belt of relevantBelts) {
      ctx.beginPath();
      belt.points.forEach((point, index) => {
        if (index) ctx.lineTo(point.x, point.y); else ctx.moveTo(point.x, point.y);
      });
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (belt.type === 'mountain') {
        ctx.strokeStyle = TERRAIN.hills.color;
        ctx.lineWidth = map.width / 360 * 5;
        ctx.stroke();
        ctx.strokeStyle = TERRAIN.mountains.color;
        ctx.lineWidth = map.width / 360 * 2.2;
        ctx.stroke();
      } else {
        ctx.strokeStyle = TERRAIN.hills.color;
        ctx.lineWidth = map.width / 360 * 3.2;
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

export const TERRAIN_LEGEND = TERRAIN;
