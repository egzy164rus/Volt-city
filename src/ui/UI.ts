import {
  createIcons, Play, Settings, CircleHelp, Volume2, VolumeX, ChevronRight, ChevronLeft,
  BusFront, Map, Wallet, Star, Gauge, Users, Clock3, CloudSun, Pause, Camera,
  Lightbulb, DoorOpen, DoorClosed, ParkingCircle, ArrowUp, ArrowDown, Minus,
  CloudRain, Snowflake, Sun, Leaf, Trees, Cloud, RotateCcw, LogOut, Wrench,
  Check, Lock, Download, X, SteeringWheel, CircleStop, Zap, ZapOff, Wind,
  MapPin, Navigation, TriangleAlert, Trophy, Route, Keyboard, Smartphone,
  Vibrate, Maximize, MonitorCog, Cloudy, Power, Circle, Siren, MoveLeft,
  MoveRight, Sparkles, CloudFog, CalendarDays, Award, Coins, Flag, Info
} from 'lucide';
import { ROUTES, SEASON_LABELS, VEHICLES, type Quality, type SaveData, type Season, type VehicleConfig, type Weather } from '../data/config';
import type { RoutePath } from '../game/RoutePath';
import type { StopData } from '../game/World';
import type { Trolleybus } from '../game/Trolleybus';
import { clamp, formatTime } from '../game/utils';

const iconSet = {
  Play, Settings, CircleHelp, Volume2, VolumeX, ChevronRight, ChevronLeft,
  BusFront, Map, Wallet, Star, Gauge, Users, Clock3, CloudSun, Pause, Camera,
  Lightbulb, DoorOpen, DoorClosed, ParkingCircle, ArrowUp, ArrowDown, Minus,
  CloudRain, Snowflake, Sun, Leaf, Trees, Cloud, RotateCcw, LogOut, Wrench,
  Check, Lock, Download, X, SteeringWheel, CircleStop, Zap, ZapOff, Wind,
  MapPin, Navigation, TriangleAlert, Trophy, Route, Keyboard, Smartphone,
  Vibrate, Maximize, MonitorCog, Cloudy, Power, Circle, Siren, MoveLeft,
  MoveRight, Sparkles, CloudFog, CalendarDays, Award, Coins, Flag, Info
};

export interface UIActions {
  start: () => void;
  selectVehicle: (id: string) => void;
  selectRoute: (id: string) => void;
  pause: () => void;
  resume: () => void;
  restart: () => void;
  exit: () => void;
  gear: (gear: -1 | 0 | 1) => void;
  parking: () => void;
  doors: () => void;
  camera: () => void;
  lights: () => void;
  indicator: (side: -1 | 0 | 1) => void;
  wipers: () => void;
  horn: () => void;
  setting: (key: string, value: unknown) => void;
  install: () => void;
}

export interface HUDData {
  bus: Trolleybus;
  routeNumber: string;
  routeName: string;
  nextStop: string;
  stopDistance: number;
  stopIndex: number;
  stopCount: number;
  onboard: number;
  schedule: number;
  season: Season;
  weather: Weather;
  time: number;
  score: number;
  speedLimit: number;
  cameraMode: number;
}

export class UI {
  actions: UIActions | null = null;
  private toastTimer = 0;
  private lastDashUpdate = 0;
  private installAvailable = false;
  private lastPowerStatus = '';
  private lastDoorStatus = '';

  constructor(private app: HTMLElement) {
    app.innerHTML = this.template();
    document.getElementById('app-version')!.textContent = `${__APP_VERSION__} · ${__BUILD_ID__}`;
    createIcons({ icons: iconSet, attrs: { 'stroke-width': 1.8 } });
    this.bindStaticEvents();
  }

  private template() {
    return `
      <canvas id="game-canvas" aria-label="3D-симулятор троллейбуса"></canvas>
      <div class="vignette"></div>

      <section id="loading-screen" class="screen loading-screen">
        <div class="loading-brand">
          <div class="brand-symbol"><i data-lucide="zap"></i></div>
          <div class="brand-word">VOLT<span>CITY</span></div>
          <p>СИМУЛЯТОР ТРОЛЛЕЙБУСА</p>
        </div>
        <div class="loading-bottom">
          <div class="loading-meta"><span id="loading-label">Инициализация городских систем</span><b id="loading-percent">0%</b></div>
          <div class="loading-track"><div id="loading-bar"></div></div>
          <small>3D-ГОРОД · КОНТАКТНАЯ СЕТЬ · ПАССАЖИРЫ</small>
        </div>
      </section>

      <section id="menu-screen" class="screen menu-screen hidden">
        <header class="menu-header">
          <div class="brand compact"><div class="brand-symbol"><i data-lucide="zap"></i></div><div class="brand-word">VOLT<span>CITY</span></div></div>
          <div class="menu-header-actions">
            <div class="profile-pill"><div class="level-ring">7</div><div><small>УРОВЕНЬ ВОДИТЕЛЯ</small><b id="profile-xp">68% до 8 уровня</b></div></div>
            <button class="icon-button" id="install-button" title="Установить приложение"><i data-lucide="download"></i></button>
            <button class="icon-button" id="help-button" title="Обучение"><i data-lucide="circle-help"></i></button>
            <button class="icon-button" id="settings-button" title="Настройки"><i data-lucide="settings"></i></button>
          </div>
        </header>
        <div class="menu-content">
          <div class="eyebrow"><span></span> ГОРОДСКОЙ ПЕРЕВОЗЧИК · СМЕНА 16</div>
          <h1>Город слушает<br><em>твой маршрут.</em></h1>
          <p class="menu-lead">Садись за руль современного троллейбуса.<br>Живой трафик. Реальная физика. Каждая остановка важна.</p>
          <div class="menu-actions">
            <button class="primary-button xl" id="start-button"><span class="play-disc"><i data-lucide="play"></i></span><span><small id="start-route-label">МАРШРУТ 01 · ЦЕНТРАЛЬНАЯ</small><b>Начать смену</b></span><i data-lucide="chevron-right"></i></button>
            <button class="secondary-button" id="menu-help"><i data-lucide="keyboard"></i><span>Как играть</span></button>
          </div>
          <div class="menu-stats">
            <div><i data-lucide="wallet"></i><span><small>БАЛАНС</small><b id="menu-money">12 400 ₽</b></span></div>
            <div><i data-lucide="star"></i><span><small>РЕЙТИНГ</small><b id="menu-rating">4.85</b></span></div>
            <div><i data-lucide="route"></i><span><small>РЕЙСОВ</small><b id="menu-routes">0</b></span></div>
          </div>
        </div>
        <div class="menu-bottom-cards">
          <button class="selection-card" id="garage-button"><div class="selection-icon"><i data-lucide="bus-front"></i></div><div><small>ВАШ ТРОЛЛЕЙБУС</small><b id="menu-vehicle-name">ВОЛТ 1210</b><span id="menu-vehicle-spec">12 м · 84 места</span></div><i data-lucide="chevron-right"></i></button>
          <button class="selection-card" id="routes-button"><div class="selection-icon blue"><i data-lucide="map"></i></div><div><small>ТЕКУЩИЙ МАРШРУТ</small><b id="menu-route-name">01 · Центральная</b><span id="menu-route-spec">6 остановок · 1,4 км</span></div><i data-lucide="chevron-right"></i></button>
          <div class="city-status"><span class="live-dot"></span><div><small>ГОРОД ОНЛАЙН</small><b id="menu-season">Лето · 16:30</b></div><i data-lucide="cloud-sun"></i></div>
        </div>
        <footer class="menu-footer"><span>VOLT TRANSPORT SYSTEMS</span><span>ВЕРСИЯ <b id="app-version"></b> · PWA · <button class="app-update" type="button">ОБНОВИТЬ</button></span></footer>
      </section>

      <section id="garage-screen" class="screen panel-screen hidden">
        <header class="panel-header"><button class="back-button" data-close-panel><i data-lucide="chevron-left"></i> Назад</button><div><small>АВТОПАРК</small><h2>Выберите троллейбус</h2></div><div class="wallet-pill"><i data-lucide="wallet"></i><b id="garage-money">12 400 ₽</b></div></header>
        <div id="vehicle-list" class="vehicle-list"></div>
        <div class="panel-hint"><i data-lucide="info"></i> Характеристики влияют на разгон, торможение, радиус поворота и вместимость.</div>
      </section>

      <section id="routes-screen" class="screen panel-screen hidden">
        <header class="panel-header"><button class="back-button" data-close-panel><i data-lucide="chevron-left"></i> Назад</button><div><small>ГОРОДСКАЯ СЕТЬ</small><h2>Выберите маршрут</h2></div><div class="network-badge"><span class="live-dot"></span> 4 линии активны</div></header>
        <div id="route-list" class="route-list"></div>
        <div class="panel-hint"><i data-lucide="navigation"></i> Контактная сеть, остановки и расписание перестраиваются под выбранную линию.</div>
      </section>

      <section id="game-ui" class="screen game-ui hidden">
        <div class="game-topbar">
          <div class="route-hud"><span id="hud-route-number">01</span><div><small>ВАШ МАРШРУТ</small><b id="hud-route-name">Центральная</b></div></div>
          <div class="next-stop-card"><div class="stop-icon"><i data-lucide="map-pin"></i></div><div><small id="hud-stop-counter">СЛЕДУЮЩАЯ ОСТАНОВКА · 1/6</small><b id="hud-next-stop">Площадь Света</b><span id="hud-stop-distance">120 м · по расписанию</span></div><div class="schedule-good" id="hud-schedule">+00:00</div></div>
          <div class="top-actions"><div class="weather-pill" id="weather-button"><i data-lucide="cloud-sun"></i><span id="hud-time">16:30</span></div><button class="icon-button" id="pause-button"><i data-lucide="pause"></i></button></div>
        </div>

        <div class="minimap-shell"><div class="minimap-head"><span><i data-lucide="navigation"></i> МАРШРУТ</span><b id="minimap-progress">0%</b></div><canvas id="minimap" width="360" height="300"></canvas><div class="minimap-legend"><span><i class="legend-dot current"></i>ВЫ</span><span><i class="legend-dot stop"></i>ОСТАНОВКА</span></div></div>

        <div class="vehicle-status">
          <div id="power-status" class="status-chip good"><i data-lucide="zap"></i><span>600 V</span></div>
          <div id="door-status" class="status-chip"><i data-lucide="door-closed"></i><span>Двери закрыты</span></div>
          <div class="status-chip"><i data-lucide="users"></i><span id="hud-passengers">0 / 84</span></div>
        </div>

        <div class="left-tools game-control">
          <button id="camera-button" class="tool-button" title="Камера (C)"><i data-lucide="camera"></i><span>Камера</span></button>
          <button id="lights-button" class="tool-button" title="Фары (L)"><i data-lucide="lightbulb"></i><span>Фары</span></button>
          <button id="wipers-button" class="tool-button" title="Дворники (V)"><i data-lucide="wind"></i><span>Дворники</span></button>
        </div>

        <div class="right-tools game-control">
          <div class="indicator-pair"><button id="indicator-left" title="Левый поворот"><i data-lucide="move-left"></i></button><button id="hazards-button" title="Аварийная сигнализация"><i data-lucide="siren"></i></button><button id="indicator-right" title="Правый поворот"><i data-lucide="move-right"></i></button></div>
          <button id="doors-button" class="door-button"><i data-lucide="door-open"></i><span>ДВЕРИ</span><small>E</small></button>
          <button id="horn-button" class="tool-button compact" title="Сигнал (H)"><i data-lucide="volume-2"></i><span>Сигнал</span></button>
        </div>

        <div id="steering-control" class="steering-control game-control" aria-label="Руль">
          <div class="wheel-ticks"></div>
          <div id="steering-wheel" class="steering-wheel">
            <div class="wheel-rim"></div><div class="wheel-spoke s1"></div><div class="wheel-spoke s2"></div><div class="wheel-spoke s3"></div><div class="wheel-hub"><i data-lucide="zap"></i></div>
          </div>
          <span class="control-caption" id="steering-direction">РУЛЬ</span>
        </div>

        <div class="center-console">
          <div class="speedometer"><svg viewBox="0 0 160 92"><path class="speed-track" d="M20 80 A60 60 0 1 1 140 80"/><path id="speed-arc" class="speed-arc" d="M20 80 A60 60 0 1 1 140 80" pathLength="100"/></svg><div class="speed-value"><b id="hud-speed">0</b><span>км/ч</span></div><div class="speed-limit" id="hud-speed-limit">40</div></div>
          <div class="traction-bar"><span>ТЯГА</span><div><i id="traction-fill"></i></div><span>ТОРМОЗ</span><div class="brake"><i id="brake-fill"></i></div></div>
        </div>

        <div class="drive-controls game-control">
          <div class="gear-selector"><button data-gear="-1">R</button><button data-gear="0" class="active">N</button><button data-gear="1">D</button></div>
          <button id="parking-button" class="parking-button active"><i data-lucide="parking-circle"></i><span>РУЧНИК</span><small>SPACE</small></button>
          <div class="pedals">
            <div id="brake-pedal" class="pedal brake-pedal game-control"><div class="pedal-fill"></div><div class="pedal-grip"></div><i data-lucide="chevron-left"></i><span>ТОРМОЗ</span></div>
            <div id="throttle-pedal" class="pedal throttle-pedal game-control"><div class="pedal-fill"></div><div class="pedal-grip"></div><i data-lucide="chevron-right"></i><span>ТЯГА</span></div>
          </div>
        </div>

        <div id="stop-action" class="stop-action hidden"><div class="stop-action-icon"><i data-lucide="door-open"></i></div><div><b id="stop-action-title">Остановитесь и откройте двери</b><span id="stop-action-subtitle">Посадка начнётся автоматически</span><div class="boarding-track"><i id="boarding-progress"></i></div></div></div>
        <div id="tutorial-card" class="tutorial-card"><span class="tutorial-step" id="tutorial-step">01</span><div><small>ПЕРВАЯ СМЕНА</small><b id="tutorial-text">Выберите D и отпустите ручник</b></div><button id="tutorial-close"><i data-lucide="x"></i></button></div>
        <div id="game-toast" class="toast hidden"><i data-lucide="check"></i><span></span></div>
        <div id="debug-overlay" class="debug-overlay hidden"></div>
      </section>

      <div id="pause-modal" class="modal-backdrop hidden"><div class="modal pause-modal"><div class="modal-eyebrow">СМЕНА ПРИОСТАНОВЛЕНА</div><h2>Пауза</h2><p id="pause-route">Маршрут 01 · Центральная</p><button class="primary-button" id="resume-button"><i data-lucide="play"></i> Продолжить рейс</button><div class="modal-button-row"><button class="secondary-button" id="pause-settings"><i data-lucide="settings"></i> Настройки</button><button class="secondary-button" id="restart-button"><i data-lucide="rotate-ccw"></i> Заново</button></div><button class="text-button danger" id="exit-button"><i data-lucide="log-out"></i> Завершить смену</button><small class="pause-tip">Прогресс текущего рейса будет сброшен</small></div></div>

      <div id="settings-modal" class="modal-backdrop hidden"><div class="modal settings-modal"><header><div><small>СИСТЕМА</small><h2>Настройки</h2></div><button class="icon-button" data-close-modal><i data-lucide="x"></i></button></header><div class="settings-grid">
        <section><h3><i data-lucide="calendar-days"></i> Город и погода</h3><label>Сезон</label><div class="segmented four" id="season-options"><button data-value="spring"><i data-lucide="leaf"></i>Весна</button><button data-value="summer"><i data-lucide="sun"></i>Лето</button><button data-value="autumn"><i data-lucide="trees"></i>Осень</button><button data-value="winter"><i data-lucide="snowflake"></i>Зима</button></div><label>Осадки</label><div class="segmented" id="weather-options"><button data-value="clear"><i data-lucide="sun"></i>Ясно</button><button data-value="rain"><i data-lucide="cloud-rain"></i>Дождь</button><button data-value="snow"><i data-lucide="snowflake"></i>Снег</button></div><label class="range-label">Время суток <b id="time-value">16:30</b></label><input id="time-setting" type="range" min="0" max="23.99" step="0.1" value="16.5"></section>
        <section><h3><i data-lucide="monitor-cog"></i> Графика и звук</h3><label>Качество</label><div class="segmented" id="quality-options"><button data-value="low">Низкое</button><button data-value="medium">Среднее</button><button data-value="high">Высокое</button></div><label class="range-label">Общая громкость <b id="volume-value">65%</b></label><input id="volume-setting" type="range" min="0" max="1" step="0.05" value="0.65"><h3 class="settings-subhead"><i data-lucide="steering-wheel"></i> Управление</h3><label class="range-label">Чувствительность руля <b id="sensitivity-value">100%</b></label><input id="sensitivity-setting" type="range" min="0.5" max="1.6" step="0.1" value="1"><label class="range-label">Масштаб кнопок <b id="scale-value">100%</b></label><input id="scale-setting" type="range" min="0.8" max="1.25" step="0.05" value="1"></section>
      </div><div class="toggle-row"><div><b>Автовозврат руля</b><span>Плавно возвращать колёса в прямое положение</span></div><button id="autocenter-toggle" class="toggle active"><i></i></button></div><div class="toggle-row"><div><b>Режим левши</b><span>Поменять местами руль и педали</span></div><button id="lefthand-toggle" class="toggle"><i></i></button></div><footer><span>Настройки сохраняются автоматически</span><button class="text-button app-update" type="button">Обновить игру</button><button class="primary-button small" data-close-modal>Готово</button></footer></div></div>

      <div id="help-modal" class="modal-backdrop hidden"><div class="modal help-modal"><header><div><small>ПЕРВАЯ СМЕНА</small><h2>Как водить троллейбус</h2></div><button class="icon-button" data-close-modal><i data-lucide="x"></i></button></header><div class="help-steps"><div><span>01</span><i data-lucide="power"></i><section><b>Подготовьте троллейбус</b><p>Выберите передачу <strong>D</strong>, отпустите ручник и плавно нажмите педаль тяги. Штанги должны находиться под проводами.</p></section></div><div><span>02</span><i data-lucide="map-pin"></i><section><b>Обслуживайте остановки</b><p>Остановитесь в светящейся зоне, полностью затормозите и нажмите «Двери». Посадка и высадка начнутся автоматически.</p></section></div><div><span>03</span><i data-lucide="zap"></i><section><b>Следите за контактной сетью</b><p>Вне проводов тяга отключается. Модели с автономным ходом продолжат движение медленно, классика будет двигаться по инерции.</p></section></div><div><span>04</span><i data-lucide="star"></i><section><b>Берегите пассажиров</b><p>Плавно разгоняйтесь и тормозите. Соблюдайте скорость, светофоры и расписание — это повышает доход и рейтинг.</p></section></div></div><div class="keymap"><span><kbd>W / S</kbd> Тяга / тормоз</span><span><kbd>A / D</kbd> Руль</span><span><kbd>E</kbd> Двери</span><span><kbd>C</kbd> Камера</span><span><kbd>Space</kbd> Ручник</span><span><kbd>L</kbd> Фары</span></div><button class="primary-button" data-close-modal>Понятно, за руль</button></div></div>

      <div id="results-modal" class="modal-backdrop hidden"><div class="modal results-modal"><div class="result-badge"><i data-lucide="award"></i></div><small>СМЕНА ЗАВЕРШЕНА</small><h2>Маршрут пройден!</h2><p id="result-route">01 · Центральная</p><div class="result-stars" id="result-stars">★★★★★</div><div class="result-grid"><div><i data-lucide="users"></i><b id="result-passengers">0</b><span>Пассажиров</span></div><div><i data-lucide="coins"></i><b id="result-money">+0 ₽</b><span>Заработано</span></div><div><i data-lucide="gauge"></i><b id="result-score">100%</b><span>Качество</span></div></div><div class="result-xp"><span>ОПЫТ ВОДИТЕЛЯ</span><b id="result-xp">+250 XP</b><div><i id="result-xp-bar"></i></div></div><button class="primary-button" id="result-restart"><i data-lucide="rotate-ccw"></i> Ещё один рейс</button><button class="text-button" id="result-menu">Вернуться в город</button></div></div>

      <div id="global-toast" class="toast global-toast hidden"><i data-lucide="check"></i><span></span></div>
      <div id="rotate-screen"><div class="rotate-phone"><i data-lucide="smartphone"></i></div><h2>Поверните устройство</h2><p>VOLT City создан для горизонтального управления</p><i data-lucide="rotate-ccw"></i></div>
    `;
  }

  private bindStaticEvents() {
    const click = (id: string, callback: () => void) => document.getElementById(id)?.addEventListener('click', callback);
    document.querySelectorAll('.app-update').forEach((button) => button.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('volt-check-update'));
    }));
    click('start-button', () => this.actions?.start());
    click('garage-button', () => this.showPanel('garage-screen'));
    click('routes-button', () => this.showPanel('routes-screen'));
    document.querySelectorAll('[data-close-panel]').forEach((button) => button.addEventListener('click', () => this.showPanel('menu-screen')));
    click('settings-button', () => this.openModal('settings-modal'));
    click('help-button', () => this.openModal('help-modal'));
    click('menu-help', () => this.openModal('help-modal'));
    click('pause-button', () => this.actions?.pause());
    click('resume-button', () => this.actions?.resume());
    click('restart-button', () => this.actions?.restart());
    click('exit-button', () => this.actions?.exit());
    click('pause-settings', () => this.openModal('settings-modal'));
    click('camera-button', () => this.actions?.camera());
    click('lights-button', () => this.actions?.lights());
    click('wipers-button', () => this.actions?.wipers());
    click('doors-button', () => this.actions?.doors());
    click('parking-button', () => this.actions?.parking());
    click('horn-button', () => this.actions?.horn());
    click('indicator-left', () => this.actions?.indicator(-1));
    click('indicator-right', () => this.actions?.indicator(1));
    click('hazards-button', () => this.actions?.indicator(0));
    click('install-button', () => this.actions?.install());
    click('weather-button', () => this.openModal('settings-modal'));
    click('tutorial-close', () => document.getElementById('tutorial-card')?.classList.add('hidden'));
    click('result-restart', () => this.actions?.restart());
    click('result-menu', () => this.actions?.exit());
    document.querySelectorAll('[data-close-modal]').forEach((button) => button.addEventListener('click', () => {
      (button.closest('.modal-backdrop') as HTMLElement).classList.add('hidden');
    }));
    document.querySelectorAll('[data-gear]').forEach((button) => button.addEventListener('click', () => {
      this.actions?.gear(Number((button as HTMLElement).dataset.gear) as -1 | 0 | 1);
    }));
    this.bindSettingGroup('season-options', 'season');
    this.bindSettingGroup('weather-options', 'weather');
    this.bindSettingGroup('quality-options', 'quality');
    this.bindRange('time-setting', 'time', (value) => formatTime(value), 'time-value');
    this.bindRange('volume-setting', 'volume', (value) => `${Math.round(value * 100)}%`, 'volume-value');
    this.bindRange('sensitivity-setting', 'wheelSensitivity', (value) => `${Math.round(value * 100)}%`, 'sensitivity-value');
    this.bindRange('scale-setting', 'controlScale', (value) => `${Math.round(value * 100)}%`, 'scale-value');
    click('autocenter-toggle', () => {
      const button = document.getElementById('autocenter-toggle')!;
      button.classList.toggle('active');
      this.actions?.setting('autoCenter', button.classList.contains('active'));
    });
    click('lefthand-toggle', () => {
      const button = document.getElementById('lefthand-toggle')!;
      button.classList.toggle('active');
      this.actions?.setting('leftHanded', button.classList.contains('active'));
    });
  }

  private bindSettingGroup(id: string, key: string) {
    document.getElementById(id)?.querySelectorAll('button').forEach((button) => button.addEventListener('click', () => {
      this.actions?.setting(key, (button as HTMLElement).dataset.value);
      this.setGroupValue(id, (button as HTMLElement).dataset.value!);
    }));
  }

  private bindRange(id: string, key: string, format: (value: number) => string, output: string) {
    document.getElementById(id)?.addEventListener('input', (event) => {
      const value = Number((event.target as HTMLInputElement).value);
      document.getElementById(output)!.textContent = format(value);
      this.actions?.setting(key, value);
    });
  }

  private setGroupValue(id: string, value: string) {
    document.getElementById(id)?.querySelectorAll('button').forEach((button) => button.classList.toggle('active', (button as HTMLElement).dataset.value === value));
  }

  showPanel(id: string) {
    ['menu-screen', 'garage-screen', 'routes-screen'].forEach((screen) => document.getElementById(screen)?.classList.toggle('hidden', screen !== id));
  }

  openModal(id: string) { document.getElementById(id)?.classList.remove('hidden'); }
  closeModal(id: string) { document.getElementById(id)?.classList.add('hidden'); }

  setLoading(progress: number, label: string) {
    const percent = Math.round(progress * 100);
    (document.getElementById('loading-bar')!).style.width = `${percent}%`;
    document.getElementById('loading-percent')!.textContent = `${percent}%`;
    document.getElementById('loading-label')!.textContent = label;
  }

  finishLoading() {
    this.setLoading(1, 'Город готов к смене');
    setTimeout(() => {
      document.getElementById('loading-screen')?.classList.add('fade-out');
      setTimeout(() => document.getElementById('loading-screen')?.classList.add('hidden'), 550);
    }, 350);
  }

  showMenu(save: SaveData) {
    this.showPanel('menu-screen');
    document.getElementById('game-ui')?.classList.add('hidden');
    ['pause-modal', 'results-modal', 'settings-modal'].forEach((id) => this.closeModal(id));
    this.updateSave(save);
  }

  showGame() {
    ['menu-screen', 'garage-screen', 'routes-screen'].forEach((id) => document.getElementById(id)?.classList.add('hidden'));
    document.getElementById('game-ui')?.classList.remove('hidden');
    ['pause-modal', 'results-modal', 'settings-modal'].forEach((id) => this.closeModal(id));
    document.getElementById('tutorial-card')?.classList.remove('hidden');
  }

  updateSave(save: SaveData) {
    const vehicle = VEHICLES.find((item) => item.id === save.selectedVehicle) ?? VEHICLES[0];
    const route = ROUTES.find((item) => item.id === save.selectedRoute) ?? ROUTES[0];
    document.getElementById('menu-money')!.textContent = `${save.money.toLocaleString('ru-RU')} ₽`;
    document.getElementById('garage-money')!.textContent = `${save.money.toLocaleString('ru-RU')} ₽`;
    document.getElementById('menu-rating')!.textContent = save.rating.toFixed(2);
    document.getElementById('menu-routes')!.textContent = String(save.totalRoutes);
    document.getElementById('menu-vehicle-name')!.textContent = vehicle.name;
    document.getElementById('menu-vehicle-spec')!.textContent = `${vehicle.length.toFixed(1)} м · ${vehicle.capacity} мест`;
    document.getElementById('menu-route-name')!.textContent = `${route.number} · ${route.name}`;
    document.getElementById('start-route-label')!.textContent = `МАРШРУТ ${route.number} · ${route.name.toUpperCase()}`;
    document.getElementById('menu-season')!.textContent = `${SEASON_LABELS[save.settings.season]} · ${formatTime(save.settings.time)}`;
    document.getElementById('profile-xp')!.textContent = `${save.xp}% до ${save.level + 1} уровня`;
    (document.querySelector('.level-ring') as HTMLElement).textContent = String(save.level);
    this.setGroupValue('season-options', save.settings.season);
    this.setGroupValue('weather-options', save.settings.weather);
    this.setGroupValue('quality-options', save.settings.quality);
    (document.getElementById('time-setting') as HTMLInputElement).value = String(save.settings.time);
    (document.getElementById('volume-setting') as HTMLInputElement).value = String(save.settings.volume);
    (document.getElementById('sensitivity-setting') as HTMLInputElement).value = String(save.settings.wheelSensitivity);
    (document.getElementById('scale-setting') as HTMLInputElement).value = String(save.settings.controlScale);
    document.getElementById('time-value')!.textContent = formatTime(save.settings.time);
    document.getElementById('volume-value')!.textContent = `${Math.round(save.settings.volume * 100)}%`;
    document.getElementById('sensitivity-value')!.textContent = `${Math.round(save.settings.wheelSensitivity * 100)}%`;
    document.getElementById('scale-value')!.textContent = `${Math.round(save.settings.controlScale * 100)}%`;
    document.getElementById('autocenter-toggle')!.classList.toggle('active', save.settings.autoCenter);
    document.getElementById('lefthand-toggle')!.classList.toggle('active', save.settings.leftHanded);
    document.body.classList.toggle('left-handed', save.settings.leftHanded);
    document.documentElement.style.setProperty('--control-scale', String(save.settings.controlScale));
    this.renderVehicles(save);
    this.renderRoutes(save);
  }

  private renderVehicles(save: SaveData) {
    const list = document.getElementById('vehicle-list')!;
    list.innerHTML = VEHICLES.map((vehicle) => {
      const owned = save.owned.includes(vehicle.id);
      const selected = save.selectedVehicle === vehicle.id;
      return `<article class="vehicle-card ${selected ? 'selected' : ''}" data-vehicle="${vehicle.id}" style="--vehicle-accent:${vehicle.accent}">
        <div class="vehicle-art"><div class="vehicle-art-glow"></div><div class="bus-silhouette"><span></span><i></i><i></i><b></b></div><div class="vehicle-number">${vehicle.id === 'm18' ? '18' : vehicle.id === 'r10' ? '10' : '12'}<small>m</small></div></div>
        <div class="vehicle-info"><div class="vehicle-title"><span>${vehicle.year}</span><h3>${vehicle.name}</h3><p>${vehicle.description}</p></div><div class="vehicle-specs"><div><i data-lucide="gauge"></i><b>${vehicle.maxSpeed}</b><span>км/ч</span></div><div><i data-lucide="users"></i><b>${vehicle.capacity}</b><span>мест</span></div><div><i data-lucide="zap"></i><b>${vehicle.autonomous ? '25' : '—'}</b><span>автономия</span></div></div><button class="vehicle-select ${selected ? 'selected' : ''}">${selected ? '<i data-lucide="check"></i> Выбран' : owned ? 'Выбрать' : `<i data-lucide="lock"></i> ${vehicle.price.toLocaleString('ru-RU')} ₽`}</button></div>
      </article>`;
    }).join('');
    list.querySelectorAll('[data-vehicle]').forEach((card) => card.addEventListener('click', () => this.actions?.selectVehicle((card as HTMLElement).dataset.vehicle!)));
    createIcons({ icons: iconSet });
  }

  private renderRoutes(save: SaveData) {
    const list = document.getElementById('route-list')!;
    list.innerHTML = ROUTES.map((route) => {
      const selected = save.selectedRoute === route.id;
      const length = ((route.right - route.left + route.top - route.bottom) * 2 / 1000).toFixed(1);
      return `<button class="route-card ${selected ? 'selected' : ''}" data-route="${route.id}" style="--route-color:${route.color}"><span class="route-number">${route.number}</span><div class="route-card-info"><small>ГОРОДСКОЙ МАРШРУТ</small><h3>${route.name}</h3><p>${route.description}</p><div><span><i data-lucide="map-pin"></i>${route.stopCount} остановок</span><span><i data-lucide="route"></i>${length} км</span><span><i data-lucide="clock-3"></i>~${route.stopCount * 2} мин</span></div></div><div class="route-line"><i></i><i></i><i></i><i></i></div><span class="route-selected">${selected ? '<i data-lucide="check"></i>' : '<i data-lucide="chevron-right"></i>'}</span></button>`;
    }).join('');
    list.querySelectorAll('[data-route]').forEach((card) => card.addEventListener('click', () => {
      this.actions?.selectRoute((card as HTMLElement).dataset.route!);
      this.showPanel('menu-screen');
    }));
    createIcons({ icons: iconSet });
  }

  updateHUD(data: HUDData, input: { throttle: number; brake: number; steer: number }) {
    document.getElementById('game-ui')!.classList.toggle('cabin-camera', data.cameraMode === 1);
    document.getElementById('steering-direction')!.textContent = Math.abs(input.steer) < 0.04 ? 'РУЛЬ' : input.steer > 0 ? 'РУЛЬ · ПРАВО' : 'РУЛЬ · ЛЕВО';
    const now = performance.now();
    document.getElementById('hud-speed')!.textContent = String(Math.round(data.bus.speedKmh));
    (document.getElementById('speed-arc') as unknown as SVGPathElement).style.strokeDashoffset = String(100 - clamp(data.bus.speedKmh / 80 * 100, 0, 100));
    document.getElementById('traction-fill')!.style.width = `${input.throttle * 100}%`;
    document.getElementById('brake-fill')!.style.width = `${input.brake * 100}%`;
    if (now - this.lastDashUpdate < 100) return;
    this.lastDashUpdate = now;
    document.getElementById('hud-route-number')!.textContent = data.routeNumber;
    document.getElementById('hud-route-name')!.textContent = data.routeName;
    document.getElementById('hud-next-stop')!.textContent = data.nextStop;
    document.getElementById('hud-stop-counter')!.textContent = `СЛЕДУЮЩАЯ ОСТАНОВКА · ${Math.min(data.stopIndex + 1, data.stopCount)}/${data.stopCount}`;
    document.getElementById('hud-stop-distance')!.textContent = data.stopDistance > 999 ? `${(data.stopDistance / 1000).toFixed(1)} км` : `${Math.max(0, Math.round(data.stopDistance))} м`;
    const schedule = document.getElementById('hud-schedule')!;
    schedule.textContent = data.schedule >= 0 ? `+${Math.abs(Math.round(data.schedule))} сек` : `−${Math.abs(Math.round(data.schedule))} сек`;
    schedule.className = data.schedule < 45 ? 'schedule-good' : 'schedule-late';
    document.getElementById('hud-time')!.textContent = formatTime(data.time);
    document.getElementById('hud-passengers')!.textContent = `${data.onboard} / ${data.bus.config.capacity}`;
    document.getElementById('hud-speed-limit')!.textContent = String(data.speedLimit);
    document.getElementById('minimap-progress')!.textContent = `${Math.round(data.stopIndex / data.stopCount * 100)}%`;
    const power = document.getElementById('power-status')!;
    const powerKey = `${data.bus.powerConnected}-${data.bus.config.autonomous}`;
    power.className = `status-chip ${data.bus.powerConnected ? 'good' : 'warning'}`;
    if (powerKey !== this.lastPowerStatus) {
      power.innerHTML = `<i data-lucide="${data.bus.powerConnected ? 'zap' : 'zap-off'}"></i><span>${data.bus.powerConnected ? '600 V' : data.bus.config.autonomous ? 'Автономный ход' : 'Нет контакта'}</span>`;
      this.lastPowerStatus = powerKey;
      createIcons({ icons: iconSet });
    }
    const door = document.getElementById('door-status')!;
    const doorOpen = data.bus.doorAmount > 0.05;
    door.className = `status-chip ${doorOpen ? 'warning' : ''}`;
    if (String(doorOpen) !== this.lastDoorStatus) {
      door.innerHTML = `<i data-lucide="${doorOpen ? 'door-open' : 'door-closed'}"></i><span>${doorOpen ? 'Двери открыты' : 'Двери закрыты'}</span>`;
      this.lastDoorStatus = String(doorOpen);
      createIcons({ icons: iconSet });
    }
    document.getElementById('doors-button')!.classList.toggle('active', data.bus.doorsOpen);
    document.getElementById('parking-button')!.classList.toggle('active', data.bus.parkingBrake);
    document.getElementById('lights-button')!.classList.toggle('active', data.bus.lights);
    document.getElementById('wipers-button')!.classList.toggle('active', data.bus.wipers);
    document.getElementById('indicator-left')!.classList.toggle('active', data.bus.indicator === -1 || data.bus.hazards);
    document.getElementById('indicator-right')!.classList.toggle('active', data.bus.indicator === 1 || data.bus.hazards);
    document.getElementById('hazards-button')!.classList.toggle('active', data.bus.hazards);
    document.querySelectorAll('[data-gear]').forEach((button) => button.classList.toggle('active', Number((button as HTMLElement).dataset.gear) === data.bus.gear));
    this.updateTutorial(data.bus);
  }

  private updateTutorial(bus: Trolleybus) {
    const card = document.getElementById('tutorial-card')!;
    if (card.classList.contains('hidden')) return;
    let step = '01';
    let text = 'Выберите D и отпустите ручник';
    if (bus.gear === 1 && !bus.parkingBrake && bus.speedKmh < 2) { step = '02'; text = 'Плавно нажмите педаль тяги'; }
    if (bus.speedKmh >= 2) { step = '03'; text = 'Следуйте к первой остановке'; }
    if (bus.odometer > 0.12) { step = '04'; text = 'Остановитесь в зоне и откройте двери'; }
    if (bus.onboard > 0 || bus.odometer > 0.5) card.classList.add('hidden');
    document.getElementById('tutorial-step')!.textContent = step;
    document.getElementById('tutorial-text')!.textContent = text;
  }

  updateStopAction(visible: boolean, title: string, subtitle: string, progress = 0) {
    const element = document.getElementById('stop-action')!;
    element.classList.toggle('hidden', !visible);
    if (!visible) return;
    document.getElementById('stop-action-title')!.textContent = title;
    document.getElementById('stop-action-subtitle')!.textContent = subtitle;
    document.getElementById('boarding-progress')!.style.width = `${progress * 100}%`;
  }

  drawMinimap(path: RoutePath, bus: Trolleybus, stops: StopData[], nextStop: number) {
    const canvas = document.getElementById('minimap') as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const padding = 34;
    const xs = path.points.map((point) => point.x), zs = path.points.map((point) => point.z);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
    const scale = Math.min((w - padding * 2) / Math.max(maxX - minX, 1), (h - padding * 2) / Math.max(maxZ - minZ, 1));
    const project = (point: { x: number; z: number }) => ({
      x: padding + (point.x - minX) * scale + (w - padding * 2 - (maxX - minX) * scale) / 2,
      y: h - padding - (point.z - minZ) * scale - (h - padding * 2 - (maxZ - minZ) * scale) / 2
    });
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    path.points.forEach((point, i) => { const p = project(point); if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(180,220,215,.16)';
    ctx.lineWidth = 14;
    ctx.stroke();
    ctx.strokeStyle = '#64dcb5';
    ctx.lineWidth = 3;
    ctx.stroke();
    stops.forEach((stop, index) => {
      const p = project(stop.position);
      ctx.beginPath(); ctx.arc(p.x, p.y, index === nextStop ? 8 : 5, 0, Math.PI * 2);
      ctx.fillStyle = stop.serviced ? '#617572' : index === nextStop ? '#e9ffb6' : '#263e3d';
      ctx.fill(); ctx.strokeStyle = '#85e9c5'; ctx.lineWidth = 2; ctx.stroke();
    });
    const p = project(bus.root.position);
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(bus.forward.x, bus.forward.z));
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8, 8); ctx.lineTo(0, 5); ctx.lineTo(-8, 8); ctx.closePath();
    ctx.fillStyle = '#ffffff'; ctx.shadowColor = '#69e4ba'; ctx.shadowBlur = 12; ctx.fill(); ctx.restore();
  }

  toast(message: string, type: 'success' | 'warning' | 'error' = 'success') {
    const inGame = !document.getElementById('game-ui')!.classList.contains('hidden');
    const toast = document.getElementById(inGame ? 'game-toast' : 'global-toast')!;
    toast.className = `toast ${inGame ? '' : 'global-toast'} ${type}`;
    toast.querySelector('span')!.textContent = message;
    const icon = type === 'success' ? 'check' : 'triangle-alert';
    toast.querySelector('i')?.remove();
    toast.insertAdjacentHTML('afterbegin', `<i data-lucide="${icon}"></i>`);
    createIcons({ icons: iconSet });
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => toast.classList.add('hidden'), 2600);
  }

  showPause(route: string) {
    document.getElementById('pause-route')!.textContent = route;
    this.openModal('pause-modal');
  }

  showResults(route: string, passengers: number, money: number, score: number) {
    this.closeModal('pause-modal');
    document.getElementById('result-route')!.textContent = route;
    document.getElementById('result-passengers')!.textContent = String(passengers);
    document.getElementById('result-money')!.textContent = `+${money.toLocaleString('ru-RU')} ₽`;
    document.getElementById('result-score')!.textContent = `${Math.round(score)}%`;
    const stars = Math.max(1, Math.round(score / 20));
    document.getElementById('result-stars')!.textContent = '★'.repeat(stars) + '☆'.repeat(5 - stars);
    document.getElementById('result-xp')!.textContent = `+${Math.round(120 + score * 2)} XP`;
    document.getElementById('result-xp-bar')!.style.width = `${clamp(score, 0, 100)}%`;
    this.openModal('results-modal');
  }

  setDebug(text: string, visible: boolean) {
    const debug = document.getElementById('debug-overlay')!;
    debug.classList.toggle('hidden', !visible);
    debug.textContent = text;
  }

  setInstallAvailable(available: boolean) {
    this.installAvailable = available;
    document.getElementById('install-button')?.classList.toggle('install-highlight', available);
  }

  setUpdateAvailable(available: boolean) {
    document.querySelectorAll('.app-update').forEach((element) => {
      const button = element as HTMLButtonElement;
      button.classList.toggle('update-available', available);
      if (available) button.textContent = 'ОБНОВИТЬ!';
    });
  }
}
