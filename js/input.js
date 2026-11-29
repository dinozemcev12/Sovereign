/**
 * Ввод: мышь, касания, колёсико, клавиатура.
 * Отдаёт нормализованные события в игру.
 */
export class Input {
  constructor(element) {
    this.element = element;

    this.mouse = { x: 0, y: 0, worldX: 0, worldY: 0 };
    this.pointerDown = false;
    this.pointerStart = { x: 0, y: 0 };
    this.dragDelta = { x: 0, y: 0 };

    this.keys = new Set();
    this.wheelDelta = 0;

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp   = this._onPointerUp.bind(this);
    this._onWheel       = this._onWheel.bind(this);

    this._attach();
  }

  _attach() {
    const el = this.element;
    el.addEventListener('pointerdown',  this._onPointerDown, { passive: false });
    el.addEventListener('pointermove',  this._onPointerMove, { passive: false });
    el.addEventListener('pointerup',    this._onPointerUp,   { passive: false });
    el.addEventListener('pointerleave', this._onPointerUp,   { passive: false });
    el.addEventListener('wheel',        this._onWheel,       { passive: false });
  }

  _onPointerDown(e) {
    this.pointerDown = true;
    this.dragDelta = { x: 0, y: 0 };
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;
  }

  _onPointerMove(e) {
    if (this.pointerDown) {
      // Накапливаем инкрементальный сдвиг (не от начала клика, а от прошлой позиции)
      this.dragDelta.x += e.clientX - this.mouse.x;
      this.dragDelta.y += e.clientY - this.mouse.y;
    }
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;
  }

  _onPointerUp() {
    this.pointerDown = false;
    this.dragDelta = { x: 0, y: 0 };
  }

  _onWheel(e) {
    e.preventDefault();
    this.wheelDelta = -Math.sign(e.deltaY);
  }

  _onKeyDown(e) { this.keys.add(e.code); }
  _onKeyUp(e)   { this.keys.delete(e.code); }

  isKey(code) { return this.keys.has(code); }

  consumeWheel() {
    const d = this.wheelDelta;
    this.wheelDelta = 0;
    return d;
  }

  consumeDrag() {
    const d = { ...this.dragDelta };
    this.dragDelta = { x: 0, y: 0 };
    return d;
  }

  /**
   * Перевести экранные координаты в мировые с учётом камеры.
   * @param {number} cx камера X в пикселях мира
   * @param {number} cy камера Y в пикселях мира
   * @param {number} zoom масштаб
   * @param {number} screenW ширина экрана
   * @param {number} screenH высота экрана
   */
  screenToWorld(cx, cy, zoom, screenW, screenH) {
    const sx = (this.mouse.x - screenW / 2) / zoom + cx;
    const sy = (this.mouse.y - screenH / 2) / zoom + cy;
    return { x: sx, y: sy };
  }
}
