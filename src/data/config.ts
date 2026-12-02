export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type Weather = 'clear' | 'rain' | 'snow';
export type Quality = 'low' | 'medium' | 'high';

export interface VehicleConfig {
  id: string;
  name: string;
  shortName: string;
  year: number;
  description: string;
  length: number;
  width: number;
  height: number;
  mass: number;
  capacity: number;
  maxSpeed: number;
  acceleration: number;
  brakeForce: number;
  wheelbase: number;
  color: string;
  accent: string;
  price: number;
  autonomous: boolean;
}

export const VEHICLES: VehicleConfig[] = [
  {
    id: 'v12', name: 'ВОЛТ 1210 «Городской»', shortName: 'Городской', year: 2024,
    description: 'Сбалансированный низкопольный троллейбус для городских маршрутов.',
    length: 12, width: 2.55, height: 3.35, mass: 11800, capacity: 84,
    maxSpeed: 72, acceleration: 1.35, brakeForce: 4.2, wheelbase: 5.9,
    color: '#e8f0ed', accent: '#54d6ae', price: 0, autonomous: true
  },
  {
    id: 'c12', name: 'ВОЛТ 1220 «Комфорт»', shortName: 'Комфорт', year: 2025,
    description: 'Тихий привод, усиленная климатическая система и мягкая подвеска.',
    length: 12.4, width: 2.55, height: 3.4, mass: 12400, capacity: 88,
    maxSpeed: 76, acceleration: 1.48, brakeForce: 4.4, wheelbase: 6,
    color: '#e8edf5', accent: '#6f9eff', price: 32000, autonomous: true
  },
  {
    id: 'r10', name: 'ВОЛТ 108 «Наследие»', shortName: 'Наследие', year: 1982,
    description: 'Короткая классика с реостатным торможением и живым характером.',
    length: 10.4, width: 2.5, height: 3.25, mass: 10200, capacity: 67,
    maxSpeed: 62, acceleration: 1.12, brakeForce: 3.8, wheelbase: 5.1,
    color: '#f0e5c8', accent: '#df665b', price: 18000, autonomous: false
  },
  {
    id: 'm18', name: 'ВОЛТ 1880 «Мегаполис»', shortName: 'Мегаполис', year: 2025,
    description: 'Сочленённый троллейбус повышенной вместимости для загруженных линий.',
    length: 16.2, width: 2.55, height: 3.45, mass: 16800, capacity: 132,
    maxSpeed: 70, acceleration: 1.18, brakeForce: 4.5, wheelbase: 8.4,
    color: '#edeef0', accent: '#efb64d', price: 58000, autonomous: true
  }
];

export interface RouteConfig {
  id: string;
  number: string;
  name: string;
  description: string;
  left: number;
  right: number;
  bottom: number;
  top: number;
  stopCount: number;
  interval: number;
  color: string;
}

export const ROUTES: RouteConfig[] = [
  { id: 'central', number: '01', name: 'Центральная', description: 'Депо → Сити → Парк → Депо', left: -186, right: 186, bottom: -186, top: 186, stopCount: 6, interval: 42, color: '#65e2ba' },
  { id: 'river', number: '04', name: 'Набережная', description: 'Вокзал → Набережная → Университет', left: -366, right: 186, bottom: -366, top: 186, stopCount: 8, interval: 48, color: '#72a7ff' },
  { id: 'garden', number: '07', name: 'Садовая', description: 'Ботанический сад → Рынок → Театр', left: -186, right: 366, bottom: -186, top: 366, stopCount: 8, interval: 46, color: '#e9b35b' },
  { id: 'outer', number: '12', name: 'Окружная', description: 'Большой круг через пять районов', left: -366, right: 366, bottom: -366, top: 366, stopCount: 10, interval: 45, color: '#d488ff' }
];

export const STOP_NAMES = [
  'Депо · Северное', 'Площадь Света', 'Городской сад', 'Театр', 'Музей города',
  'Центральный рынок', 'Набережная', 'Университет', 'Вокзал', 'Деловой квартал',
  'Парк Победы', 'Библиотека', 'Спортивная', 'Технопарк', 'Южный вокзал'
];

export const SEASON_LABELS: Record<Season, string> = {
  spring: 'Весна', summer: 'Лето', autumn: 'Осень', winter: 'Зима'
};

export const DEFAULT_SAVE = {
  money: 12400,
  rating: 4.85,
  level: 7,
  xp: 68,
  selectedVehicle: 'v12',
  selectedRoute: 'central',
  owned: ['v12'],
  totalPassengers: 0,
  totalRoutes: 0,
  settings: {
    season: 'summer' as Season,
    weather: 'clear' as Weather,
    time: 16.5,
    quality: 'medium' as Quality,
    volume: 0.65,
    wheelSensitivity: 1,
    controlScale: 1,
    leftHanded: false,
    autoCenter: true,
    camera: 0
  }
};

export type SaveData = typeof DEFAULT_SAVE;
