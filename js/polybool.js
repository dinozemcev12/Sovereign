/**
 * Точное булево отсечение полигонов (Greiner–Hormann с защитой от вырожденных вершин)
 * для реального изменения границ стран в мирном договоре.
 *
 * Все координаты — [lon, lat].
 */

function createVertex(x, y) {
  return {
    x,
    y,
    next: null,
    prev: null,
    nextPoly: null,
    neighbor: null,
    intersect: false,
    entry: false,
    visited: false,
    alpha: 0,
  };
}

function ringToLinked(ring) {
  if (!ring || ring.length < 3) return null;
  // Убираем замыкающую дублирующую точку
  const pts = ring.slice();
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (Math.abs(first[0] - last[0]) < 1e-10 && Math.abs(first[1] - last[1]) < 1e-10) {
    pts.pop();
  }
  if (pts.length < 3) return null;

  let head = null;
  let prev = null;
  for (let i = 0; i < pts.length; i++) {
    const v = createVertex(pts[i][0], pts[i][1]);
    if (!head) head = v;
    if (prev) {
      prev.next = v;
      v.prev = prev;
    }
    prev = v;
  }
  prev.next = head;
  head.prev = prev;
  return head;
}

function pointInRing(x, y, ringHead) {
  if (!ringHead) return false;
  let inside = false;
  let curr = ringHead;
  do {
    const next = curr.next;
    if ((curr.y > y) !== (next.y > y)) {
      const ix = curr.x + ((y - curr.y) * (next.x - curr.x)) / (next.y - curr.y);
      if (x < ix) inside = !inside;
    }
    curr = next;
  } while (curr !== ringHead);
  return inside;
}

function segmentIntersect(p1, p2, q1, q2) {
  const rX = p2.x - p1.x;
  const rY = p2.y - p1.y;
  const sX = q2.x - q1.x;
  const sY = q2.y - q1.y;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-12) return null;

  const qpX = q1.x - p1.x;
  const qpY = q1.y - p1.y;
  const ua = (qpX * sY - qpY * sX) / denom;
  const ub = (qpX * rY - qpY * rX) / denom;

  if (ua > 1e-9 && ua < 1 - 1e-9 && ub > 1e-9 && ub < 1 - 1e-9) {
    return {
      x: p1.x + ua * rX,
      y: p1.y + ua * rY,
      ua,
      ub,
    };
  }
  return null;
}

function insertSorted(start, end, v) {
  let curr = start;
  while (curr !== end && curr.alpha < v.alpha) {
    curr = curr.next;
  }
  v.next = curr;
  v.prev = curr.prev;
  curr.prev.next = v;
  curr.prev = v;
}

function nextNonIntersect(v) {
  let curr = v;
  while (curr && curr.intersect) {
    curr = curr.next;
    if (curr === v) break;
  }
  return curr;
}

function ringArea(ring) {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return Math.abs(area) * 0.5;
}

function clipRings(subjectPts, clipPts, mode) {
  // Лёгкое смещение клипера, чтобы избежать вырожденных совпадений вершин на рёбрах
  const jitteredClip = clipPts.map(([x, y], i) => [x + 1.37e-7 * (i % 2 ? 1 : -1), y + 1.73e-7 * (i % 3 ? 1 : -1)]);
  const subj = ringToLinked(subjectPts);
  const clip = ringToLinked(jitteredClip);
  if (!subj || !clip) return [];

  // Фаза 1: поиск всех пересечений
  let hasIntersections = false;
  let s = subj;
  do {
    const sNext = nextNonIntersect(s.next);
    if (!s.intersect) {
      let c = clip;
      do {
        const cNext = nextNonIntersect(c.next);
        if (!c.intersect) {
          const hit = segmentIntersect(s, sNext, c, cNext);
          if (hit) {
            hasIntersections = true;
            const iS = createVertex(hit.x, hit.y);
            const iC = createVertex(hit.x, hit.y);
            iS.intersect = true;
            iC.intersect = true;
            iS.alpha = hit.ua;
            iC.alpha = hit.ub;
            iS.neighbor = iC;
            iC.neighbor = iS;
            insertSorted(s.next, sNext, iS);
            insertSorted(c.next, cNext, iC);
          }
        }
        c = cNext;
      } while (c !== clip);
    }
    s = sNext;
  } while (s !== subj);

  if (!hasIntersections) {
    const subjInsideClip = pointInRing(subj.x, subj.y, clip);
    const clipInsideSubj = pointInRing(clip.x, clip.y, subj);
    if (mode === 'intersect') {
      if (subjInsideClip) return [subjectPts];
      if (clipInsideSubj) return [clipPts];
      return [];
    }
    if (mode === 'difference') {
      if (subjInsideClip) return [];
      // Если clip полностью внутри subj — возвращаем исходный внешний контур (дырка обработается отдельно или как вырез)
      return [subjectPts];
    }
    return [];
  }

  // Фаза 2: разметка entry/exit
  const markRing = (head, otherHead, startInside) => {
    let status = startInside;
    let curr = head;
    do {
      if (curr.intersect) {
        curr.entry = status;
        status = !status;
      }
      curr = curr.next;
    } while (curr !== head);
  };

  const subjStartsInside = pointInRing(subj.x, subj.y, clip);
  const clipStartsInside = pointInRing(clip.x, clip.y, subj);

  // Для intersect: subj entry = !subjStartsInside, clip entry = !clipStartsInside
  // Для difference (subj \ clip): subj entry = subjStartsInside, clip entry = !clipStartsInside
  markRing(subj, clip, mode === 'intersect' ? !subjStartsInside : subjStartsInside);
  markRing(clip, subj, !clipStartsInside);

  // Фаза 3: сбор результирующих контуров
  const result = [];
  let currStart = subj;
  let safety = 0;
  do {
    if (currStart.intersect && !currStart.visited) {
      const poly = [];
      let curr = currStart;
      let forward = true;
      let steps = 0;
      do {
        if (steps++ > 10000) break;
        curr.visited = true;
        if (curr.neighbor) curr.neighbor.visited = true;
        poly.push([curr.x, curr.y]);
        forward = curr.entry;
        do {
          curr = forward ? curr.next : curr.prev;
          if (!curr || steps++ > 10000) break;
          poly.push([curr.x, curr.y]);
        } while (!curr.intersect && curr !== currStart);
        curr = curr.neighbor;
      } while (curr && curr !== currStart && !curr.visited && safety++ < 20000);

      if (poly.length >= 3) {
        poly.push([...poly[0]]);
        if (ringArea(poly) > 1e-8) {
          result.push(poly);
        }
      }
    }
    currStart = currStart.next;
  } while (currStart !== subj && safety++ < 20000);

  return result;
}

/**
 * Разделяет GeoJSON-геометрию страны по замкнутому полигону (в [lon, lat]).
 * Возвращает { insidePolygons, outsidePolygons } в формате MultiPolygon.coordinates.
 */
export function splitGeometryByPolygon(geom, clipRing) {
  if (!geom || !clipRing || clipRing.length < 3) {
    return { insidePolygons: [], outsidePolygons: [] };
  }
  const normalizedClip = clipRing.slice();
  const f = normalizedClip[0];
  const l = normalizedClip[normalizedClip.length - 1];
  if (f[0] !== l[0] || f[1] !== l[1]) normalizedClip.push([...f]);

  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  const insidePolygons = [];
  const outsidePolygons = [];

  for (const poly of polys) {
    const outer = poly[0];
    if (!outer || outer.length < 3) continue;

    const inParts = clipRings(outer, normalizedClip, 'intersect');
    for (const part of inParts) {
      insidePolygons.push([part]);
    }

    const outParts = clipRings(outer, normalizedClip, 'difference');
    for (const part of outParts) {
      // Если клип полностью внутри outer (без пересечений рёбер), добавляем его как дырку
      if (outParts.length === 1 && outParts[0] === outer && inParts.length === 1) {
        outsidePolygons.push([part, normalizedClip]);
      } else {
        outsidePolygons.push([part]);
      }
    }
  }

  return { insidePolygons, outsidePolygons };
}
