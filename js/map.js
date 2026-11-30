/**
 * Мировая карта на тайловом пирамидальном слое.
 *
 * Полноразмерная карта — 86400 × 43200 px (8 исходных тайлов Blue Marble).
 * Игровые мировые координаты оставлены 28800 × 14400 px, как раньше; тайлы
 * уровня 0 рисуются в 3 раза крупнее мировых пикселей, поэтому при
 * максимальном зуме (3×) карта показывается 1:1 с исходником.
 *
 * Уровни:
 *   0 — 86400 × 43200 (полное разрешение)
 *   1 — 43200 × 21600
 *   ...
 *   6 —  1350 ×   675 (быстрый запасной слой)
 */
export class WorldMap {
  constructor(options = {}) {
    this.tilesUrl = options.tilesUrl || 'tiles';
    this.tileSize = options.tileSize || 2160;
    this.maxLevel = options.maxLevel !== undefined ? options.maxLevel : 6;
    this.resolutionScale = options.resolutionScale || 3;

    // Игровые мировые координаты (совместимы с границами стран и камерой).
    this.width = options.worldWidth || 28800;
    this.height = options.worldHeight || 14400;
    this.fullWidth = this.width * this.resolutionScale;
    this.fullHeight = this.height * this.resolutionScale;

    this.baseImage = null;
    this.ready = false;

    // Географические границы текстуры (полная карта мира)
    this.lonMin = -180;
    this.lonMax = 180;
    this.latMin = -90;
    this.latMax = 90;

    // Камера (в мировых пикселях)
    this.camera = { x: 0, y: 0 };
    this.zoom = 0.09;
    this.minZoom = 0.09;  // 9%
    this.maxZoom = 3;     // 300% — на этом зуме тайлы уровня 0 идут 1:1

    // Целевая позиция камеры для плавного перемещения
    this.target = { x: 0, y: 0, zoom: 0.09 };
    this.lerp = 0.12;

    // Кэш тайлов: ключ "level/x/y"
    this.tileCache = new Map();
    this.maxCachedTiles = 32;
    this._tick = 0;
    this._visibleKeys = new Set();

    this._loadBase();
  }

  _loadBase() {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      this.baseImage = img;
      this.ready = true;
      this._placeInitialCamera();
      if (typeof this.onReady === 'function') this.onReady();
    };
    img.onerror = () => {
      console.error(`Не удалось загрузить базовый тайл карты: ${this.tilesUrl}/${this.maxLevel}/0_0.jpg`);
      this.ready = true;
      this._placeInitialCamera();
      if (typeof this.onReady === 'function') this.onReady();
    };
    img.src = `${this.tilesUrl}/${this.maxLevel}/0_0.jpg`;
  }

  _placeInitialCamera() {
    // Стартовый центр: Европа / Западная Россия (~30°E, 50°N)
    const startLon = 30;
    const startLat = 50;
    this.camera.x = this.lonToX(startLon);
    this.camera.y = this.latToY(startLat);
    this.target.x = this.camera.x;
    this.target.y = this.camera.y;
    this._clampCamera();
  }

  move(dx, dy) {
    this.target.x += dx;
    this.target.y += dy;
    this._clampCamera();
  }

  zoomAt(delta, screenX, screenY, screenW, screenH) {
    const before = this.target.zoom;
    const after = Math.min(
      this.maxZoom,
      Math.max(this.minZoom, before * Math.pow(1.1, delta))
    );

    const cx = screenW / 2;
    const cy = screenH / 2;
    const wx = (screenX - cx) / before + this.target.x;
    const wy = (screenY - cy) / before + this.target.y;

    this.target.zoom = after;
    this.target.x = wx - (screenX - cx) / after;
    this.target.y = wy - (screenY - cy) / after;

    this._clampCamera();
  }

  lonToX(lon) {
    return ((lon - this.lonMin) / (this.lonMax - this.lonMin)) * this.width;
  }

  latToY(lat) {
    return ((this.latMax - lat) / (this.latMax - this.latMin)) * this.height;
  }

  resetView() {
    const startLon = 30;
    const startLat = 50;
    this.target.x = this.lonToX(startLon);
    this.target.y = this.latToY(startLat);
    this.target.zoom = this.minZoom;
  }

  _clampCamera() {
    const zoom = this.target.zoom;
    const hw = window.innerWidth  / 2 / zoom;
    const hh = window.innerHeight / 2 / zoom;

    if (hw >= this.width / 2) {
      this.target.x = this.width / 2;
    } else {
      this.target.x = Math.min(Math.max(this.target.x, hw), this.width - hw);
    }
    if (hh >= this.height / 2) {
      this.target.y = this.height / 2;
    } else {
      this.target.y = Math.min(Math.max(this.target.y, hh), this.height - hh);
    }
  }

  update(dt) {
    const k = 1 - Math.pow(1 - this.lerp, dt * 60);
    this.camera.x += (this.target.x - this.camera.x) * k;
    this.camera.y += (this.target.y - this.camera.y) * k;
    this.zoom += (this.target.zoom - this.zoom) * k;
  }

  _levelWidth(level) {
    return Math.floor(this.fullWidth / Math.pow(2, level));
  }

  _levelHeight(level) {
    return Math.floor(this.fullHeight / Math.pow(2, level));
  }

  /**
   * Выбрать уровень так, чтобы тайлы были примерно 1:1 с экраном.
   * При zoom >= 1.5 используется полное разрешение (уровень 0).
   */
  _pickLevel(zoom) {
    const raw = Math.floor(Math.log2(this.resolutionScale / Math.max(zoom, 1e-6)));
    return Math.min(this.maxLevel, Math.max(0, raw));
  }

  _getTile(level, x, y) {
    const key = `${level}/${x}/${y}`;
    let entry = this.tileCache.get(key);

    if (!entry) {
      const img = new Image();
      img.decoding = 'async';
      entry = { img, loaded: false, failed: false, lastUsed: 0 };
      img.onload = () => {
        entry.loaded = true;
        this._evict();
      };
      img.onerror = () => {
        entry.failed = true;
        console.warn(`Не удалось загрузить тайл: ${img.src}`);
      };
      img.src = `${this.tilesUrl}/${level}/${x}_${y}.jpg`;
      this.tileCache.set(key, entry);
    }

    entry.lastUsed = ++this._tick;
    this._visibleKeys.add(key);
    return entry;
  }

  _evict() {
    if (this.tileCache.size <= this.maxCachedTiles) return;

    let oldestKey = null;
    let oldestTick = Infinity;
    for (const [key, entry] of this.tileCache) {
      if (!entry.loaded) continue;
      if (this._visibleKeys.has(key)) continue;
      if (entry.lastUsed < oldestTick) {
        oldestTick = entry.lastUsed;
        oldestKey = key;
      }
    }
    if (oldestKey) this.tileCache.delete(oldestKey);
  }

  draw(ctx) {
    if (!this.ready) return;

    const screenW = ctx.canvas.width;
    const screenH = ctx.canvas.height;
    const zoom = this.zoom;

    ctx.save();

    // Центр экрана — якорь камеры; zoom — мировой масштаб
    ctx.translate(screenW / 2, screenH / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Быстрый запасной слой: вся карта в низком разрешении
    if (this.baseImage) {
      ctx.drawImage(this.baseImage, 0, 0, this.width, this.height);
    }

    const level = this._pickLevel(zoom);
    const levelWidth = this._levelWidth(level);
    const levelHeight = this._levelHeight(level);
    const scale = this.width / levelWidth; // мировых пикселей на пиксель уровня

    const cols = Math.ceil(levelWidth / this.tileSize);
    const rows = Math.ceil(levelHeight / this.tileSize);

    const worldLeft = this.camera.x - screenW / 2 / zoom;
    const worldTop = this.camera.y - screenH / 2 / zoom;
    const worldRight = this.camera.x + screenW / 2 / zoom;
    const worldBottom = this.camera.y + screenH / 2 / zoom;

    const margin = 1;
    let x0 = Math.floor(worldLeft / scale / this.tileSize) - margin;
    let y0 = Math.floor(worldTop / scale / this.tileSize) - margin;
    let x1 = Math.floor(worldRight / scale / this.tileSize) + margin;
    let y1 = Math.floor(worldBottom / scale / this.tileSize) + margin;

    x0 = Math.max(0, x0);
    y0 = Math.max(0, y0);
    x1 = Math.min(cols - 1, x1);
    y1 = Math.min(rows - 1, y1);

    const tiles = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const tw = Math.min(this.tileSize, levelWidth - x * this.tileSize);
        const th = Math.min(this.tileSize, levelHeight - y * this.tileSize);
        const wx = x * this.tileSize * scale;
        const wy = y * this.tileSize * scale;
        const ww = tw * scale;
        const wh = th * scale;
        const cx = wx + ww / 2;
        const cy = wy + wh / 2;
        const dist = (cx - this.camera.x) ** 2 + (cy - this.camera.y) ** 2;
        tiles.push({ x, y, wx, wy, ww, wh, dist });
      }
    }

    // Ближние к центру тайлы запрашиваются/рисуются первыми
    tiles.sort((a, b) => a.dist - b.dist);

    this._visibleKeys.clear();
    const bleed = 0.5 / zoom; // перекрытие ~0.5 экранного пикселя, чтобы не было швов

    for (const t of tiles) {
      const entry = this._getTile(level, t.x, t.y);
      if (entry.loaded) {
        ctx.drawImage(
          entry.img,
          t.wx - bleed, t.wy - bleed,
          t.ww + bleed * 2, t.wh + bleed * 2
        );
      }
    }

    ctx.restore();

    this._evict();
  }
}
