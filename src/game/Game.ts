import * as THREE from 'three';
import { ROUTES, VEHICLES, type Quality, type RouteConfig, type SaveData, type Season, type VehicleConfig, type Weather } from '../data/config';
import { UI, type UIActions } from '../ui/UI';
import { AssetManager, type GameAssets } from './Assets';
import { AudioEngine } from './AudioEngine';
import { InputManager } from './InputManager';
import { PassengerSystem } from './Passengers';
import { SaveManager } from './SaveManager';
import { evaluateStopAlignment } from './StopRules';
import { TrafficSystem } from './Traffic';
import { Trolleybus, type DriveInput } from './Trolleybus';
import { World, type StopData } from './World';
import { clamp, damp } from './utils';

type GameState = 'loading' | 'menu' | 'playing' | 'paused' | 'results';
interface Exchange {
  stop: StopData;
  boarding: number;
  alighting: number;
  duration: number;
  elapsed: number;
  bonus: number;
}

export class Game {
  readonly actions: UIActions;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private assets!: GameAssets;
  private world!: World;
  private traffic!: TrafficSystem;
  private passengers!: PassengerSystem;
  private bus!: Trolleybus;
  private save = new SaveManager();
  private input = new InputManager();
  private audio = new AudioEngine();
  private state: GameState = 'loading';
  private route: RouteConfig = ROUTES[0];
  private vehicle: VehicleConfig = VEHICLES[0];
  private clock = new THREE.Timer();
  private elapsed = 0;
  private accumulator = 0;
  private currentInput: DriveInput = { steer: 0, throttle: 0, brake: 0 };
  private cameraMode = 0;
  private cameraInitialized = false;
  private nextStop = 0;
  private exchange: Exchange | null = null;
  private pathHint = -1;
  private shiftElapsed = 0;
  private gameTime = 16.5;
  private score = 100;
  private totalPassengers = 0;
  private shiftEarnings = 0;
  private redLightCooldown = 0;
  private speedingTimer = 0;
  private cameraShake = 0;
  private debug = false;
  private fps = 60;
  private frameCount = 0;
  private fpsTimer = 0;
  private minimapTimer = 0;
  private viewportWidth = 0;
  private viewportHeight = 0;

  constructor(private ui: UI) {
    this.route = ROUTES.find((route) => route.id === this.save.data.selectedRoute) ?? ROUTES[0];
    this.vehicle = VEHICLES.find((vehicle) => vehicle.id === this.save.data.selectedVehicle) ?? VEHICLES[0];
    this.actions = {
      start: () => this.startShift(),
      selectVehicle: (id) => this.selectVehicle(id),
      selectRoute: (id) => this.selectRoute(id),
      pause: () => this.pause(),
      resume: () => this.resume(),
      restart: () => this.startShift(),
      exit: () => this.exitToMenu(),
      gear: (gear) => this.setGear(gear),
      parking: () => this.toggleParking(),
      doors: () => this.toggleDoors(),
      camera: () => this.cycleCamera(),
      lights: () => this.toggleLights(),
      indicator: (side) => this.setIndicator(side),
      wipers: () => this.toggleWipers(),
      horn: () => { void this.audio.resume(); this.audio.horn(); },
      setting: (key, value) => this.changeSetting(key, value),
      install: () => this.installApp()
    };
  }

  async initialize() {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.save.data.settings.quality !== 'low', powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = this.save.data.settings.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.08, 1500);
    this.resize();

    this.assets = await new AssetManager().load((progress, label) => this.ui.setLoading(progress * 0.72, label));
    this.ui.setLoading(0.78, 'Строим городские кварталы');
    await new Promise((resolve) => setTimeout(resolve, 30));
    this.world = new World(this.scene, this.assets, this.save.data.settings.quality);
    this.world.setSeason(this.save.data.settings.season);
    this.world.setWeather(this.save.data.settings.weather);
    this.world.setTime(this.save.data.settings.time);
    this.ui.setLoading(0.88, 'Прокладываем маршруты и контактную сеть');
    this.world.setRoute(this.route);
    this.bus = new Trolleybus(this.vehicle);
    this.scene.add(this.bus.root);
    this.bus.setRoute(this.route.number, this.route.name);
    this.bus.setLights(this.save.data.settings.time < 8 || this.save.data.settings.time > 19);
    this.traffic = new TrafficSystem(this.scene);
    this.passengers = new PassengerSystem(this.scene, this.assets);
    this.passengers.attachBus(this.bus);
    this.passengers.setStops(this.world.stops);
    this.placeMenuBus();
    this.applyQuality(this.save.data.settings.quality);
    this.bindInputs();
    this.ui.actions = this.actions;
    this.ui.updateSave(this.save.data);
    this.ui.setLoading(1, 'Город готов к смене');
    this.state = 'menu';
    this.ui.showMenu(this.save.data);
    this.ui.finishLoading();
    this.clock.connect(document);
    this.clock.reset();
    this.loop();
  }

  private bindInputs() {
    this.input.sensitivity = this.save.data.settings.wheelSensitivity;
    this.input.autoCenter = this.save.data.settings.autoCenter;
    this.audio.setVolume(this.save.data.settings.volume);
    this.input.bindWheel(document.getElementById('steering-control')!, document.getElementById('steering-wheel')!);
    this.input.bindPedal(document.getElementById('throttle-pedal')!, 'throttle');
    this.input.bindPedal(document.getElementById('brake-pedal')!, 'brake');
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    screen.orientation?.addEventListener('change', () => this.resize());
    document.addEventListener('fullscreenchange', () => this.resize());
    window.addEventListener('keydown', (event) => {
      if ((event.target as HTMLElement).matches('input')) return;
      if (event.repeat && !['KeyH'].includes(event.code)) return;
      switch (event.code) {
        case 'Escape': this.state === 'playing' ? this.pause() : this.state === 'paused' ? this.resume() : null; break;
        case 'KeyE': if (this.state === 'playing') this.toggleDoors(); break;
        case 'KeyC': if (this.state === 'playing') this.cycleCamera(); break;
        case 'KeyL': if (this.state === 'playing') this.toggleLights(); break;
        case 'KeyV': if (this.state === 'playing') this.toggleWipers(); break;
        case 'KeyH': if (this.state === 'playing') { void this.audio.resume(); this.audio.horn(); } break;
        case 'Space': if (this.state === 'playing') this.toggleParking(); break;
        case 'Digit1': if (this.state === 'playing') this.setGear(-1); break;
        case 'Digit2': if (this.state === 'playing') this.setGear(0); break;
        case 'Digit3': if (this.state === 'playing') this.setGear(1); break;
        case 'KeyQ': if (this.state === 'playing') this.setIndicator(-1); break;
        case 'KeyR': if (this.state === 'playing') this.setIndicator(1); break;
        case 'F3': event.preventDefault(); this.debug = !this.debug; break;
      }
    });
    document.addEventListener('pointerdown', () => { void this.audio.resume(); }, { once: true });
  }

  private resize() {
    if (!this.renderer || !this.camera) return;
    const canvas = this.renderer.domElement;
    // CSS owns the display size; the drawing buffer follows its actual layout size.
    // Some Android/PWA rotations do not deliver resize, so the loop also checks these values.
    const width = Math.max(1, Math.round(canvas.clientWidth || window.innerWidth));
    const height = Math.max(1, Math.round(canvas.clientHeight || window.innerHeight));
    if (width === this.viewportWidth && height === this.viewportHeight) return;
    this.viewportWidth = width;
    this.viewportHeight = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.applyQuality(this.save.data.settings.quality);
  }

  private placeMenuBus() {
    const sample = this.world.path.atDistance(0);
    this.bus.reset(sample.point, sample.tangent);
    this.bus.root.position.addScaledVector(this.bus.right, 0.2);
    this.bus.parkingBrake = true;
    this.bus.gear = 0;
    this.cameraInitialized = false;
  }

  private startShift() {
    void this.audio.resume();
    this.route = ROUTES.find((route) => route.id === this.save.data.selectedRoute) ?? ROUTES[0];
    this.world.setRoute(this.route);
    const sample = this.world.path.atDistance(0);
    this.bus.reset(sample.point, sample.tangent);
    this.bus.setRoute(this.route.number, this.route.name);
    this.bus.setLights(this.gameTime < 8 || this.gameTime > 19);
    this.passengers.attachBus(this.bus);
    this.passengers.setStops(this.world.stops);
    this.passengers.setOnboard(0);
    this.traffic.reset();
    this.nextStop = 0;
    this.exchange = null;
    this.pathHint = -1;
    this.shiftElapsed = 0;
    this.gameTime = this.save.data.settings.time;
    this.score = 100;
    this.totalPassengers = 0;
    this.shiftEarnings = 0;
    this.redLightCooldown = 0;
    this.speedingTimer = 0;
    this.accumulator = 0;
    this.cameraMode = this.save.data.settings.camera;
    this.cameraInitialized = false;
    this.input.reset();
    this.input.enabled = true;
    this.state = 'playing';
    this.ui.showGame();
    this.ui.toast(`Маршрут ${this.route.number} · выезжаем из депо`);
    this.audio.chime();
    if (matchMedia('(pointer: coarse)').matches && screen.orientation?.lock) {
      screen.orientation.lock('landscape').catch(() => {}).finally(() => this.resize());
    }
  }

  private pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.enabled = false;
    this.input.reset();
    this.ui.showPause(`${this.route.number} · ${this.route.name}`);
  }

  private resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.input.enabled = true;
    this.ui.closeModal('pause-modal');
    this.clock.reset();
  }

  private exitToMenu() {
    this.state = 'menu';
    this.input.enabled = false;
    this.input.reset();
    this.exchange = null;
    this.ui.showMenu(this.save.data);
    this.placeMenuBus();
  }

  private selectVehicle(id: string) {
    const vehicle = VEHICLES.find((item) => item.id === id);
    if (!vehicle || vehicle.id === this.vehicle.id) return;
    const owned = this.save.data.owned.includes(id);
    if (!owned) {
      if (this.save.data.money < vehicle.price) {
        this.ui.toast(`Нужно ещё ${(vehicle.price - this.save.data.money).toLocaleString('ru-RU')} ₽`, 'warning');
        return;
      }
      this.save.data.money -= vehicle.price;
      this.save.data.owned.push(id);
    }
    this.save.data.selectedVehicle = id;
    this.vehicle = vehicle;
    this.save.save();
    this.scene.remove(this.bus.root);
    this.bus = new Trolleybus(vehicle);
    this.scene.add(this.bus.root);
    this.bus.setRoute(this.route.number, this.route.name);
    this.bus.setLights(this.save.data.settings.time < 8 || this.save.data.settings.time > 19);
    this.passengers.attachBus(this.bus);
    this.placeMenuBus();
    this.ui.updateSave(this.save.data);
    this.audio.click();
  }

  private selectRoute(id: string) {
    const route = ROUTES.find((item) => item.id === id);
    if (!route) return;
    this.route = route;
    this.save.data.selectedRoute = id;
    this.save.save();
    this.world.setRoute(route);
    this.bus.setRoute(route.number, route.name);
    this.passengers.setStops(this.world.stops);
    this.placeMenuBus();
    this.ui.updateSave(this.save.data);
    this.audio.click();
  }

  private setGear(gear: -1 | 0 | 1) {
    if (this.bus.speedKmh > 2 || this.bus.doorAmount > 0.04) {
      this.ui.toast('Остановитесь и закройте двери перед переключением', 'warning');
      return;
    }
    this.bus.gear = gear;
    this.audio.click();
  }

  private toggleParking() {
    if (this.bus.speedKmh > 2) {
      this.ui.toast('Ручник можно включить только после остановки', 'warning');
      return;
    }
    this.bus.parkingBrake = !this.bus.parkingBrake;
    this.audio.pneumatic();
  }

  private toggleDoors() {
    if (this.exchange) {
      this.ui.toast('Дождитесь окончания посадки и высадки', 'warning');
      return;
    }
    if (!this.bus.toggleDoors()) {
      this.ui.toast('Для открытия дверей полностью остановитесь', 'warning');
      return;
    }
    this.audio.pneumatic();
  }

  private cycleCamera() {
    this.cameraMode = (this.cameraMode + 1) % 3;
    this.save.data.settings.camera = this.cameraMode;
    this.save.save();
    this.cameraInitialized = false;
    this.ui.toast(['Камера · следящая', 'Камера · кабина водителя', 'Камера · обзор сбоку'][this.cameraMode]);
  }

  private toggleLights() {
    this.bus.setLights(!this.bus.lights);
    this.audio.click();
  }

  private toggleWipers() {
    this.bus.wipers = !this.bus.wipers;
    this.audio.click();
  }

  private setIndicator(side: -1 | 0 | 1) {
    if (side === 0) {
      this.bus.hazards = !this.bus.hazards;
      this.bus.indicator = 0;
    } else {
      this.bus.hazards = false;
      this.bus.indicator = this.bus.indicator === side ? 0 : side;
    }
    this.audio.click();
  }

  private changeSetting(key: string, value: unknown) {
    (this.save.data.settings as unknown as Record<string, unknown>)[key] = value;
    switch (key) {
      case 'season': this.world.setSeason(value as Season); this.world.setTime(this.gameTime); break;
      case 'weather': this.world.setWeather(value as Weather); break;
      case 'time': this.gameTime = Number(value); this.world.setTime(this.gameTime); break;
      case 'quality': this.applyQuality(value as Quality); break;
      case 'volume': this.audio.setVolume(Number(value)); break;
      case 'wheelSensitivity': this.input.sensitivity = Number(value); break;
      case 'controlScale': document.documentElement.style.setProperty('--control-scale', String(value)); break;
      case 'leftHanded': document.body.classList.toggle('left-handed', Boolean(value)); break;
      case 'autoCenter': this.input.autoCenter = Boolean(value); break;
    }
    this.save.save();
  }

  private applyQuality(quality: Quality) {
    if (!this.renderer) return;
    const ratio = quality === 'low' ? Math.min(devicePixelRatio, 1) * 0.8 : quality === 'medium' ? Math.min(devicePixelRatio, 1.4) : Math.min(devicePixelRatio, 1.8);
    this.renderer.setPixelRatio(ratio);
    this.renderer.shadowMap.enabled = quality !== 'low';
    if (this.world) this.world.sun.castShadow = quality !== 'low';
  }

  private installApp() {
    const event = (window as unknown as { deferredInstallPrompt?: { prompt: () => void; userChoice: Promise<{ outcome: string }> } }).deferredInstallPrompt;
    if (event) {
      event.prompt();
      void event.userChoice.then(() => {
        (window as unknown as { deferredInstallPrompt?: unknown }).deferredInstallPrompt = undefined;
        this.ui.setInstallAvailable(false);
      });
    } else {
      this.ui.toast('В меню браузера выберите «Установить приложение»');
    }
  }

  private updatePhysics(dt: number) {
    const previousPosition = this.bus.root.position.clone();
    const previousHeading = this.bus.heading;
    const nearest = this.world.path.nearest(this.bus.root.position, this.pathHint);
    this.pathHint = nearest.index;
    const hadPower = this.bus.powerConnected;
    const contactRange = hadPower ? 3.05 : 2.65;
    const poleContacts = this.bus.getPoleContactPoints().map((position, index) =>
      this.world.path.nearestOffset(position, index === 0 ? 0.5 : -0.5, this.pathHint, 5.62)
    );
    this.bus.powerConnected = poleContacts.every((contact) => contact.distance < contactRange);
    this.bus.setOverheadContacts(poleContacts.map((contact) => contact.distance < contactRange ? contact.point : null));
    if (hadPower && !this.bus.powerConnected) {
      this.ui.toast(this.bus.config.autonomous ? 'Контакт потерян · включён автономный ход' : 'Штанги сошли с проводов · вернитесь под контактную сеть', 'warning');
    }
    this.bus.offroad = !this.world.isRoad(this.bus.root.position);
    this.bus.updatePhysics(dt, this.currentInput, this.world.grip * (this.bus.offroad ? 0.64 : 1));

    if (this.world.collides(this.bus.root.position, this.bus.config.width / 2, this.bus.config.length / 2 - 0.12, this.bus.heading)) {
      this.bus.root.position.copy(previousPosition);
      this.bus.heading = previousHeading;
      this.bus.root.rotation.y = -previousHeading;
      if (this.bus.collisionCooldown <= 0) {
        this.bus.speed *= -0.08;
        this.bus.condition = Math.max(0, this.bus.condition - 2);
        this.bus.collisionCooldown = 2;
        this.onCollision('Столкновение со зданием · −5 баллов', 5);
      } else this.bus.speed = 0;
    }
    this.traffic.update(dt, this.bus, () => this.onCollision('Дорожное столкновение · −8 баллов', 8));
    this.redLightCooldown = Math.max(0, this.redLightCooldown - dt);
    if (this.redLightCooldown <= 0 && this.traffic.busRunsRed(this.bus)) {
      this.redLightCooldown = 4;
      this.score = Math.max(0, this.score - 4);
      this.ui.toast('Проезд на красный · −4 балла', 'error');
    }
    if (this.bus.speedKmh > 53) {
      this.speedingTimer += dt;
      if (this.speedingTimer > 6) {
        this.speedingTimer = 0;
        this.score = Math.max(0, this.score - 2);
        this.ui.toast('Превышение скорости · −2 балла', 'warning');
      }
    } else this.speedingTimer = Math.max(0, this.speedingTimer - dt * 2);
    if (this.bus.acceleration < -3.7 && this.bus.speedKmh > 16 && this.bus.hardBrakeCooldown <= 0) {
      this.bus.hardBrakeCooldown = 5;
      this.score = Math.max(0, this.score - 1);
      this.ui.toast('Резкое торможение · пассажиры недовольны', 'warning');
    }
  }

  private onCollision(message: string, penalty: number) {
    this.score = Math.max(0, this.score - penalty);
    this.cameraShake = 0.6;
    this.audio.collision();
    this.ui.toast(message, 'error');
    if (navigator.vibrate) navigator.vibrate(80);
  }

  private updateStop(dt: number) {
    const stop = this.world.stops[this.nextStop];
    if (!stop) return;
    const distance = this.bus.root.position.distanceTo(stop.position);
    if (this.exchange) {
      this.exchange.elapsed += dt;
      const progress = clamp(this.exchange.elapsed / this.exchange.duration, 0, 1);
      this.ui.updateStopAction(true, 'Идёт посадка и высадка', `${this.exchange.alighting} вышло · ${this.exchange.boarding} ожидает посадки`, progress);
      if (progress >= 1) {
        this.bus.onboard = Math.max(0, this.bus.onboard - this.exchange.alighting + this.exchange.boarding);
        this.totalPassengers += this.exchange.boarding;
        const stopBonus = this.exchange.bonus;
        this.shiftEarnings += this.exchange.boarding * 110 + stopBonus;
        this.passengers.setOnboard(this.bus.onboard);
        this.exchange.stop.serviced = true;
        this.exchange.stop.marker.material.color.set(0x5f7570);
        this.exchange = null;
        this.audio.chime();
        this.ui.updateStopAction(true, 'Посадка завершена', stopBonus ? `Точная остановка · +${stopBonus} ₽ · закройте двери` : 'Закройте двери и продолжите маршрут', 1);
        if (stopBonus) this.ui.toast(`Точная остановка · +${stopBonus} ₽`);
      }
      return;
    }

    if (stop.serviced) {
      if (!this.bus.doorsOpen && this.bus.doorAmount < 0.04) {
        if (this.nextStop >= this.world.stops.length - 1) {
          this.finishShift();
          return;
        }
        this.nextStop++;
        this.ui.toast(`Следующая остановка: ${this.world.stops[this.nextStop].name}`);
        this.audio.chime();
      } else {
        this.ui.updateStopAction(true, 'Посадка завершена', 'Закройте двери и продолжите маршрут', 1);
      }
      return;
    }

    if (distance < 42) {
      const alignment = evaluateStopAlignment(this.bus.root.position, stop.position, stop.tangent);
      if (distance < 17 && this.bus.speedKmh < 0.8) {
        if (!alignment.canBoard) {
          const title = alignment.longitudinalError > 8.5
            ? alignment.longitudinal > 0 ? 'Остановка позади · аккуратно сдайте назад' : 'Подайте немного вперёд'
            : 'Выровняйтесь в светящейся остановочной зоне';
          const subtitle = alignment.lateralError > 3.8
            ? alignment.lateral > 0 ? 'Сместитесь левее к центру полосы' : 'Сместитесь правее к остановке'
            : 'Центр кузова должен находиться внутри разметки';
          this.ui.updateStopAction(true, title, subtitle);
        } else if (this.bus.doorsOpen && this.bus.doorAmount > 0.92) {
          const result = this.passengers.beginExchange(stop, this.bus, this.bus.onboard);
          this.exchange = { stop, ...result, elapsed: 0, bonus: alignment.bonus };
          this.ui.updateStopAction(true, 'Идёт посадка и высадка', `${stop.waiting} пассажиров на остановке`, 0);
        } else if (this.bus.doorsOpen) {
          this.ui.updateStopAction(true, 'Двери открываются', 'Посадка начнётся после полного открытия створок');
        } else {
          this.ui.updateStopAction(true, 'Откройте двери для посадки', `${stop.waiting} пассажиров ожидают · кнопка E`);
        }
      } else {
        this.ui.updateStopAction(true, distance < 17 ? 'Полностью остановите троллейбус' : 'Остановочная зона впереди', 'Сбавьте скорость и остановитесь в разметке');
      }
    } else this.ui.updateStopAction(false, '', '');
  }

  private finishShift() {
    this.state = 'results';
    this.input.enabled = false;
    this.input.reset();
    const qualityBonus = Math.round(this.score * 8);
    const money = this.shiftEarnings + qualityBonus;
    const data = this.save.data;
    data.money += money;
    data.totalPassengers += this.totalPassengers;
    data.totalRoutes += 1;
    data.xp += Math.round(120 + this.score * 2);
    while (data.xp >= 100) { data.xp -= 100; data.level++; }
    data.rating = clamp(data.rating * 0.85 + (this.score / 20) * 0.15, 1, 5);
    data.settings.time = this.gameTime % 24;
    this.save.save();
    this.ui.updateSave(data);
    this.ui.showResults(`${this.route.number} · ${this.route.name}`, this.totalPassengers, money, this.score);
    this.audio.chime();
  }

  private updateCamera(dt: number) {
    let view: { position: THREE.Vector3; target: THREE.Vector3 };
    if (this.state === 'menu' || this.state === 'loading') {
      this.camera.setViewOffset(this.viewportWidth, this.viewportHeight, -this.viewportWidth * 0.16, 0, this.viewportWidth, this.viewportHeight);
      view = this.bus.getOrbitView(-1.08 + Math.sin(this.elapsed * 0.11) * 0.055);
      view.position.y = this.bus.root.position.y + 4.1;
    } else if (this.cameraMode === 1) {
      this.camera.clearViewOffset();
      view = this.bus.getCabinView();
      this.camera.position.copy(view.position);
      this.camera.lookAt(view.target);
      this.camera.fov = damp(this.camera.fov, 67, 7, dt);
      this.camera.updateProjectionMatrix();
      return;
    } else if (this.cameraMode === 2) {
      this.camera.clearViewOffset();
      view = this.bus.getOrbitView(1.34);
      view.position.copy(this.bus.root.position)
        .addScaledVector(this.bus.right, 11)
        .addScaledVector(this.bus.forward, 6)
        .add(new THREE.Vector3(0, 4.6, 0));
      view.target.copy(this.bus.root.position).add(new THREE.Vector3(0, 1.5, 0));
    } else {
      this.camera.clearViewOffset();
      view = this.bus.getChaseView(13 + Math.min(this.bus.speedKmh * 0.045, 3));
    }
    const smoothing = this.cameraInitialized ? 5.5 : 100;
    this.camera.position.lerp(view.position, 1 - Math.exp(-smoothing * dt));
    if (this.cameraShake > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake * 0.4;
      this.cameraShake = damp(this.cameraShake, 0, 7, dt);
    }
    this.camera.lookAt(view.target);
    this.camera.fov = damp(this.camera.fov, 58 + Math.min(this.bus.speedKmh * 0.05, 4), 5, dt);
    this.camera.updateProjectionMatrix();
    this.cameraInitialized = true;
  }

  private updateUI(dt: number) {
    const stop = this.world.stops[this.nextStop] ?? this.world.stops[this.world.stops.length - 1];
    const distance = stop ? this.bus.root.position.distanceTo(stop.position) : 0;
    const expected = stop ? stop.distance / 6.5 + this.nextStop * 24 : 0;
    this.ui.updateHUD({
      bus: this.bus,
      routeNumber: this.route.number,
      routeName: this.route.name,
      nextStop: stop?.name ?? 'Маршрут завершён',
      stopDistance: distance,
      stopIndex: this.nextStop,
      stopCount: this.world.stops.length,
      onboard: this.bus.onboard,
      schedule: this.shiftElapsed - expected,
      season: this.save.data.settings.season,
      weather: this.save.data.settings.weather,
      time: this.gameTime,
      score: this.score,
      speedLimit: 40,
      cameraMode: this.cameraMode
    }, this.currentInput);
    this.minimapTimer -= dt;
    if (this.minimapTimer <= 0) {
      this.minimapTimer = 0.15;
      this.ui.drawMinimap(this.world.path, this.bus, this.world.stops, this.nextStop);
    }
  }

  private loop = (timestamp?: number) => {
    requestAnimationFrame(this.loop);
    this.resize();
    this.clock.update(timestamp);
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.1);
    const simulationDt = Math.min(rawDt, 0.5);
    this.elapsed += dt;
    this.frameCount++;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.75) {
      this.fps = this.frameCount / this.fpsTimer;
      this.frameCount = 0;
      this.fpsTimer = 0;
    }

    if (this.state === 'playing') {
      this.currentInput = this.input.update(simulationDt);
      this.accumulator = Math.min(this.accumulator + simulationDt, 0.5);
      const fixed = 1 / 60;
      while (this.accumulator >= fixed) {
        this.updatePhysics(fixed);
        this.accumulator -= fixed;
      }
      this.shiftElapsed += simulationDt;
      this.gameTime = (this.gameTime + simulationDt * 0.002) % 24;
      this.world.setTime(this.gameTime);
      this.updateStop(simulationDt);
      this.updateUI(dt);
    } else if (this.state === 'menu') {
      this.currentInput = { steer: 0, throttle: 0, brake: 0 };
      this.traffic.update(dt, this.bus, () => {});
    }

    this.bus.updateVisual(this.state === 'playing' ? simulationDt : dt, this.elapsed);
    this.passengers.update(this.state === 'playing' ? simulationDt : dt, this.elapsed, this.bus.root.position);
    this.world.update(dt, this.camera, this.bus.root.position);
    this.updateCamera(dt);
    this.audio.update(dt, this.bus.speedKmh, this.currentInput.throttle, this.bus.powerConnected, this.bus.hazards || this.bus.indicator !== 0);
    if (this.debug) {
      const info = this.renderer.info.render;
      this.ui.setDebug(`FPS ${this.fps.toFixed(0)}\nDraw calls ${info.calls}\nTriangles ${info.triangles.toLocaleString()}\nSpeed ${this.bus.speedKmh.toFixed(1)} km/h\nSteer ${this.currentInput.steer.toFixed(2)} · Heading ${(this.bus.heading * 180 / Math.PI).toFixed(0)}°\nPower ${this.bus.powerConnected ? '600V' : 'OFF'}\nPosition ${this.bus.root.position.x.toFixed(0)}, ${this.bus.root.position.z.toFixed(0)}`, true);
    } else this.ui.setDebug('', false);
    this.renderer.render(this.scene, this.camera);
  };
}
