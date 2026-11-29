/**
 * Мировая карта.
 * Загружает текстуру, управляет камерой (позиция + зум) и рисует карту на canvas.
 */
export class Map {
  constructor(textureUrl) {
    this.textureUrl = textureUrl;
    this.image = null;           // оригинал (100%)
    this.mips = [];              // mip-уровни: [0.5, 0.25, 0.125]
    this.ready = false;
    this.width = 0;
    this.height = 0;

    // Географические границы текстуры (map.png: 23232×12000 — обрезан слева на 11.52°)
    this.lonMin = -168.48;
    this.lonMax = 180;
    this.latMin = -90;
    this.latMax = 90;

    // Камера (в пикселях мира)
    this.camera = { x: 0, y: 0 };
    this.zoom = 0.09;
    this.minZoom = 0.09;  // 9%
    this.maxZoom = 3;     // 300%

    // Целевая позиция камеры для плавного перемещения
    this.target = { x: 0, y: 0, zoom: 0.09 };
    this.lerp = 0.12; // скорость следования камеры

    this._loadTexture();
  }

  _loadTexture() {
    const img = new Image();
    img.onload = () => {
      this.image = img;
      this.width = img.width;
      this.height = img.height;
      this._generateMips();
      this.ready = true;
      // Стартовый центр: Европа / Западная Россия (~30°E, 50°N)
      const startLon = 30;   // 30° в.д.
      const startLat = 50;   // 50° с.ш.
      this.camera.x = this.lonToX(startLon);
      this.camera.y = this.latToY(startLat);
      this.target.x = this.camera.x;
      this.target.y = this.camera.y;
      this._clampCamera();

      if (typeof this.onReady === 'function') this.onReady();
    };
    img.onerror = () => {
      console.error(`Не удалось загрузить текстуру карты: ${this.textureUrl}`);
    };
    img.src = this.textureUrl;
  }

  _generateMips() {
    // Создаём 4 mip-уровня: 50%, 25%, 12.5%, 6.25%
    const scales = [0.5, 0.25, 0.125, 0.0625];
    this.mips = scales.map(scale => {
      const w = Math.round(this.width * scale);
      const h = Math.round(this.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.image, 0, 0, w, h);
      return { scale, width: w, height: h, canvas };
    });
    console.log(`Mip-уровни созданы:`, this.mips.map(m => `${(m.scale*100)}% (${m.width}×${m.height})`).join(', '));
  }

  /**
   * Переместить камеру на delta (пиксели мира).
   */
  move(dx, dy) {
    this.target.x += dx;
    this.target.y += dy;
    this._clampCamera();
  }

  /**
   * Изменить зум вокруг точки экрана (screenX, screenY).
   * Камера и мир — одно пространство (мировые пиксели).
   */
  zoomAt(delta, screenX, screenY, screenW, screenH) {
    const before = this.target.zoom;
    const after = Math.min(
      this.maxZoom,
      Math.max(this.minZoom, before * Math.pow(1.1, delta))
    );

    const cx = screenW / 2;
    const cy = screenH / 2;
    // Мировая точка под курсором (используем target, чтобы не было дрейфа)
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
    this.target.zoom = 0.09;
  }

  _clampCamera() {
    // Не даём камере уезжать за границы карты (мировые пиксели).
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

  /**
   * Плавная анимация камеры.
   */
  update(dt) {
    const k = 1 - Math.pow(1 - this.lerp, dt * 60);
    this.camera.x += (this.target.x - this.camera.x) * k;
    this.camera.y += (this.target.y - this.camera.y) * k;
    this.zoom += (this.target.zoom - this.zoom) * k;
  }

  /**
   * Выбрать mip-уровень по заданному зому.
   * Переключение ровно на scale мипа (0.5, 0.25, 0.125, 0.0625).
   */
  _pickMipByZoom(z) {
    if (z >= 0.5) return null;           // 100% — оригинал
    if (z >= 0.25) return this.mips[0];  // 50%
    if (z >= 0.125) return this.mips[1]; // 25%
    if (z >= 0.0625) return this.mips[2]; // 12.5%
    return this.mips[3];                  // 6.25%
  }

  /**
   * Эффективный масштаб отрисовки для заданного raw-зума.
   * Учитывает mip-уровень, который будет использован при этом зуме.
   */
  _effectiveZoom(z) {
    const mip = this._pickMipByZoom(z);
    return mip ? z / mip.scale : z;
  }

  /**
   * Выбрать mip-уровень по текущему интерполированному зуму (для отрисовки).
   */
  _pickMip() {
    return this._pickMipByZoom(this.zoom);
  }

  /**
   * Рисование карты с учётом камеры и зума.
   * Камера в мировых пикселях (0..width, 0..height).
   * Мип рисуется растянутым до мировых размеров — координаты всегда совпадают.
   */
  draw(ctx) {
    if (!this.ready || !this.image) return;

    const screenW = ctx.canvas.width;
    const screenH = ctx.canvas.height;

    const mip = this._pickMip();
    const src = mip ? mip.canvas : this.image;

    ctx.save();

    // Центр экрана — якорь камеры; zoom — мировой масштаб
    ctx.translate(screenW / 2, screenH / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    // Рисуем источник (мип или оригинал) растянутым на весь мир (0..width, 0..height)
    ctx.drawImage(src, 0, 0, this.width, this.height);

    ctx.restore();
  }

  _drawGrid(ctx) {
    // Слабая сетка каждые 2000 пикселей мира
    ctx.save();
    ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1 / this.zoom;
    ctx.beginPath();

    const step = 2000;
    const startX = Math.floor(this.camera.x / step) * step;
    const endX   = startX + Math.ceil(ctx.canvas.width  / this.zoom / step) * step + step;
    const startY = Math.floor(this.camera.y / step) * step;
    const endY   = startY + Math.ceil(ctx.canvas.height / this.zoom / step) * step + step;

    for (let x = startX; x <= endX; x += step) {
      ctx.moveTo(x, startY);
      ctx.lineTo(x, endY);
    }
    for (let y = startY; y <= endY; y += step) {
      ctx.moveTo(startX, y);
      ctx.lineTo(endX, y);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.font = `bold ${12 / this.zoom}px "Unbounded", sans-serif`;
    ctx.fillText(`0,0`, startX + 4, startY + 14 / this.zoom);

    ctx.restore();
  }
}
