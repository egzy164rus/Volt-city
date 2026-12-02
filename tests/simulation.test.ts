import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ROUTES, VEHICLES } from '../src/data/config';
import { RoutePath } from '../src/game/RoutePath';
import { Trolleybus } from '../src/game/Trolleybus';

// CanvasTextures only need this small 2D surface during headless physics tests.
const context2d = {
  fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '',
  fillRect() {}, fillText() {}, beginPath() {}, arc() {}, fill() {}, stroke() {},
  clearRect() {}, save() {}, restore() {}, translate() {}, rotate() {}, moveTo() {}, lineTo() {}, closePath() {}
};
(globalThis as unknown as { document: unknown }).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => context2d })
};

const neutral = { steer: 0, throttle: 0, brake: 0 };
const throttle = { steer: 0, throttle: 1, brake: 0 };

function readyBus(index = 0) {
  const bus = new Trolleybus(VEHICLES[index]);
  bus.reset(new THREE.Vector3(), new THREE.Vector3(0, 0, 1));
  bus.gear = 1;
  bus.parkingBrake = false;
  bus.powerConnected = true;
  return bus;
}

test('all fleet and route configurations are unique and valid', () => {
  assert.equal(VEHICLES.length, 4);
  assert.equal(ROUTES.length, 4);
  assert.equal(new Set(VEHICLES.map((vehicle) => vehicle.id)).size, 4);
  assert.equal(new Set(ROUTES.map((route) => route.id)).size, 4);
  VEHICLES.forEach((vehicle) => {
    assert.ok(vehicle.mass > 5000);
    assert.ok(vehicle.capacity > 30);
    assert.ok(vehicle.brakeForce > vehicle.acceleration);
  });
});

test('route path closes, wraps and finds the nearest point', () => {
  const path = new RoutePath(ROUTES[0]);
  assert.ok(path.length > 1200 && path.length < 1800);
  const start = path.atDistance(0);
  const wrapped = path.atDistance(path.length);
  assert.ok(start.point.distanceTo(wrapped.point) < 3.1);
  const sample = path.atDistance(220);
  const nearest = path.nearest(sample.point);
  assert.ok(nearest.distance < 3.1);
  assert.ok(nearest.tangent.length() > 0.99);
});

test('powered trolleybus accelerates and travels with physical inertia', () => {
  const bus = readyBus();
  for (let i = 0; i < 600; i++) bus.updatePhysics(1 / 60, throttle, 1);
  assert.ok(bus.speedKmh > 30, `speed was ${bus.speedKmh}`);
  assert.ok(bus.root.position.z > 40, `distance was ${bus.root.position.z}`);
  const before = bus.speed;
  bus.updatePhysics(1 / 60, neutral, 1);
  assert.ok(bus.speed < before && bus.speed > 0);
});

test('open doors and neutral gear block traction', () => {
  const bus = readyBus();
  bus.doorsTarget = 1;
  bus.doorAmount = 1;
  for (let i = 0; i < 60; i++) bus.updatePhysics(1 / 60, throttle, 1);
  assert.equal(bus.speed, 0);
  bus.doorAmount = 0;
  bus.doorsTarget = 0;
  bus.gear = 0;
  bus.updatePhysics(1 / 60, throttle, 1);
  assert.equal(bus.speed, 0);
});

test('loss of overhead power stops classic traction but reserve moves modern bus', () => {
  const classic = readyBus(2);
  classic.powerConnected = false;
  for (let i = 0; i < 120; i++) classic.updatePhysics(1 / 60, throttle, 1);
  assert.equal(classic.speed, 0);

  const modern = readyBus(0);
  modern.powerConnected = false;
  for (let i = 0; i < 120; i++) modern.updatePhysics(1 / 60, throttle, 1);
  assert.ok(modern.speed > 0);
  assert.ok(modern.speedKmh <= 25);
});

test('right steering turns toward the vehicle right side', () => {
  const bus = readyBus();
  bus.speed = 5;
  const initialHeading = bus.heading;
  for (let i = 0; i < 60; i++) bus.updatePhysics(1 / 60, { steer: 1, throttle: 0, brake: 0 }, 1);
  assert.ok(bus.heading > initialHeading);
  assert.ok(bus.forward.x < 0, 'northbound bus must turn toward negative X in this world');
});

test('winter and snow reduce available grip', () => {
  const dry = readyBus();
  const icy = readyBus();
  for (let i = 0; i < 180; i++) {
    dry.updatePhysics(1 / 60, throttle, 1);
    icy.updatePhysics(1 / 60, throttle, 0.67 * 0.72);
  }
  assert.ok(icy.speedKmh < dry.speedKmh * 0.75);
});
