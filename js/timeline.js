/**
 * Timeline module — управляет игровым временем, скоростью и паузой.
 * Время начинается с 1 января 2000 года.
 * Скорость 1×: 1 секунда реального времени = 1 час игрового времени.
 * Время обновляется дискретно по часам (секунды не отображаются).
 */

export class Timeline {
  constructor(options = {}) {
    this.startDate = new Date('2000-01-01T00:00:00Z');
    this.currentDate = options.currentDate ? new Date(options.currentDate) : new Date(this.startDate);
    this.speed = 1; // 1x, 2x, 3x, 4x, 5x
    this.isPaused = false;
    this.lastTimestamp = 0;
    this.animationFrameId = null;
    this.accumulatedMs = 0; // Накопленное время для дискретного перехода часов
    
    // Коллбэки
    this.onTimeChange = options.onTimeChange || (() => {});
    this.onSpeedChange = options.onSpeedChange || (() => {});
    this.onPauseChange = options.onPauseChange || (() => {});
    
    // DOM элементы
    this.dateElement = document.getElementById('timeline-date');
    this.pauseBtn = document.getElementById('timeline-pause');
    this.pauseLabel = document.getElementById('timeline-pause-label');
    this.speedButtons = document.querySelectorAll('.speed-btn');
    
    this.initControls();
    this.updateDisplay();
  }
  
  initControls() {
    // Пауза/Плей
    this.pauseBtn.addEventListener('click', () => this.togglePause());
    
    // Кнопки скорости
    this.speedButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const speed = parseInt(btn.dataset.speed, 10);
        this.setSpeed(speed);
      });
    });
    
    // Горячие клавиши
    document.addEventListener('keydown', (e) => {
      // Пробел — пауза/плей
      if (e.code === 'Space' && !e.target.matches('input, textarea, button')) {
        e.preventDefault();
        this.togglePause();
      }
      // Цифры 1-5 — скорость
      if (e.key >= '1' && e.key <= '5' && !e.target.matches('input, textarea')) {
        this.setSpeed(parseInt(e.key, 10));
      }
    });
  }
  
  setSpeed(speed) {
    if (speed < 1 || speed > 5) return;
    this.speed = speed;
    this.accumulatedMs = 0; // Сбрасываем накопленное время при смене скорости
    
    // Обновляем активную кнопку
    this.speedButtons.forEach(btn => {
      btn.classList.toggle('active', parseInt(btn.dataset.speed, 10) === speed);
    });
    
    this.onSpeedChange(speed);
  }
  
  togglePause() {
    this.isPaused = !this.isPaused;
    this.pauseBtn.classList.toggle('paused', this.isPaused);
    this.pauseBtn.setAttribute('aria-label', this.isPaused ? 'Продолжить' : 'Пауза');
    this.pauseBtn.title = this.isPaused ? 'Продолжить (Пробел)' : 'Пауза (Пробел)';
    if (this.pauseLabel) {
      this.pauseLabel.textContent = this.isPaused ? 'Продолжить' : 'Пауза';
    }
    this.onPauseChange(this.isPaused);
    
    if (!this.isPaused) {
      this.lastTimestamp = performance.now();
      this.accumulatedMs = 0; // Сбрасываем накопленное время при снятии с паузы
      this.animationFrameId = requestAnimationFrame((ts) => this.tick(ts));
    } else {
      cancelAnimationFrame(this.animationFrameId);
    }
  }
  
  start() {
    if (this.isPaused) return;
    this.lastTimestamp = performance.now();
    this.accumulatedMs = 0;
    this.animationFrameId = requestAnimationFrame((ts) => this.tick(ts));
  }
  
  stop() {
    cancelAnimationFrame(this.animationFrameId);
  }
  
  tick(timestamp) {
    if (this.isPaused) return;
    
    const deltaMs = timestamp - this.lastTimestamp;
    this.lastTimestamp = timestamp;
    
    // Вычисляем приращение игрового времени
    // speed 1: 1 сек реального = 1 час игрового
    // speed 2: 1 сек реального = 2 часа игрового
    // speed 3: 1 сек реального = 3 часа игрового
    // speed 4: 0.1 сек реального = 1 час игрового (10 часов/сек)
    // speed 5: 0.05 сек реального = 1 час игрового (20 часов/сек)
    let hoursPerSecond;
    if (this.speed === 4) hoursPerSecond = 10;
    else if (this.speed === 5) hoursPerSecond = 20;
    else hoursPerSecond = this.speed;
    const gameTimePerRealMs = (hoursPerSecond * 3600000) / 1000; // мс игрового времени за 1 мс реального
    const gameDeltaMs = deltaMs * gameTimePerRealMs;
    
    // Накапливаем время и переключаем часы дискретно
    this.accumulatedMs += gameDeltaMs;
    const hoursToAdd = Math.floor(this.accumulatedMs / 3600000);
    
    if (hoursToAdd > 0) {
      this.currentDate = new Date(this.currentDate.getTime() + hoursToAdd * 3600000);
      this.accumulatedMs -= hoursToAdd * 3600000;
      this.updateDisplay();
      this.onTimeChange(this.currentDate);
    }
    
    this.animationFrameId = requestAnimationFrame((ts) => this.tick(ts));
  }
  
  updateDisplay() {
    if (!this.dateElement) return;
    
    // Форматируем дату на русском: день, месяц, год, часы:минуты (без секунд)
    const options = {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'UTC'
    };
    
    const formatter = new Intl.DateTimeFormat('ru-RU', options);
    this.dateElement.textContent = formatter.format(this.currentDate);
  }
  
  // Получить текущую дату
  getDate() {
    return new Date(this.currentDate);
  }
  
  // Установить конкретную дату
  setDate(date) {
    this.currentDate = new Date(date);
    this.updateDisplay();
    this.onTimeChange(this.currentDate);
  }
  
  // Сбросить к началу
  reset() {
    this.currentDate = new Date(this.startDate);
    this.updateDisplay();
    this.onTimeChange(this.currentDate);
  }
  
  // Получить текущую скорость
  getSpeed() {
    return this.speed;
  }
  
  // Проверить паузу
  getPaused() {
    return this.isPaused;
  }
}

export default Timeline;
