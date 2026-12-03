import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ROUTES, VEHICLES } from '../src/data/config';
import { RoutePath } from '../src/game/RoutePath';
import { vehicleIntersectsBox, vehicleOutsideBounds } from '../src/game/Collision';
import { evaluateStopAlignment } from '../src/game/StopRules';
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

test('vehicle collision uses the full oriented body, including front overhang', () => {
  const frontWall = { minX: -3, maxX: 3, minZ: -7, maxZ: -5.5 };
  assert.equal(vehicleIntersectsBox({ x: 0, z: 0 }, 0, 1.25, 6, frontWall), true);
  assert.equal(vehicleIntersectsBox({ x: 0, z: 2 }, 0, 1.25, 1.35, frontWall), false);
  assert.equal(vehicleIntersectsBox({ x: 0, z: 0 }, Math.PI / 2, 1.25, 6, {
    minX: 5.5, maxX: 8, minZ: -2, maxZ: 2
  }), true);
  assert.equal(vehicleIntersectsBox({ x: 0, z: 0 }, 0, 1.25, 6, {
    minX: 2.4, maxX: 8, minZ: -2, maxZ: 2
  }), false);
  assert.equal(vehicleOutsideBounds({ x: 616, z: 0 }, Math.PI / 2, 1.25, 6), true);
  assert.equal(vehicleOutsideBounds({ x: 600, z: 0 }, Math.PI / 2, 1.25, 6), false);
});

test('stop alignment gates boarding and awards precise parking', () => {
  const stop = new THREE.Vector3();
  const tangent = new THREE.Vector3(0, 0, 1);
  const exact = evaluateStopAlignment(new THREE.Vector3(), stop, tangent);
  assert.equal(exact.canBoard, true);
  assert.equal(exact.bonus, 200);
  assert.equal(evaluateStopAlignment(new THREE.Vector3(0, 0, 4), stop, tangent).bonus, 75);
  assert.equal(evaluateStopAlignment(new THREE.Vector3(0, 0, 7), stop, tangent).canBoard, true);
  assert.equal(evaluateStopAlignment(new THREE.Vector3(0, 0, 9), stop, tangent).canBoard, false);
  assert.equal(evaluateStopAlignment(new THREE.Vector3(-4.2, 0, 0), stop, tangent).canBoard, false);
});

test('route projection lands on segments and preserves continuous progress', () => {
  const path = new RoutePath(ROUTES[0]);
  const expectedDistance = 47.35;
  const expected = path.atDistance(expectedDistance);
  const nearest = path.nearest(expected.point.clone());
  assert.ok(nearest.distance < 1e-9);
  assert.ok(Math.abs(nearest.progress - expectedDistance) < 1e-8);
  assert.ok(nearest.tangent.distanceTo(expected.tangent) < 1e-9);
});

test('both overhead contacts remain on wires through every route corner', () => {
  ROUTES.forEach((route) => {
    const path = new RoutePath(route);
    let maximumGap = 0;
    for (let distance = 0; distance < path.length; distance += 4) {
      const sample = path.atDistance(distance);
      const right = new THREE.Vector3(-sample.tangent.z, 0, sample.tangent.x);
      const rear = sample.point.clone().addScaledVector(sample.tangent, -4.7);
      for (const offset of [-0.5, 0.5]) {
        const position = rear.clone().addScaledVector(right, offset).setY(5.62);
        const contact = path.nearestOffset(position, offset, sample.index, 5.62);
        maximumGap = Math.max(maximumGap, contact.distance);
        assert.equal(contact.point.y, 5.62);
      }
    }
    assert.ok(maximumGap < 1.1, `${route.id}: overhead gap was ${maximumGap.toFixed(3)} m`);
  });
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
  bus.root.updateMatrixWorld(true);
  const bodyRotation = bus.body.getWorldQuaternion(new THREE.Quaternion());
  const visualForward = new THREE.Vector3(0, 0, 1).applyQuaternion(bodyRotation);
  const visualRight = new THREE.Vector3(-1, 0, 0).applyQuaternion(bodyRotation);
  assert.ok(visualForward.distanceTo(bus.forward) < 1e-8, '3D body must face the physical direction of travel');
  assert.ok(visualRight.distanceTo(bus.right) < 1e-8, '3D right side must match physical right during a turn');
});

test('turning has no sideways slip at the rear axle', () => {
  const bus = readyBus();
  bus.speed = 5;
  bus.steering = 1;
  const oldForward = bus.forward.clone();
  const oldRight = bus.right.clone();
  const rearOffset = bus.config.wheelbase - (bus.config.length / 2 - 2.05);
  const oldRear = bus.root.position.clone().addScaledVector(oldForward, -rearOffset);
  const oldCentre = bus.root.position.clone();
  bus.updatePhysics(1 / 60, { steer: 1, throttle: 0, brake: 0 }, 1);
  const newRear = bus.root.position.clone().addScaledVector(bus.forward, -rearOffset);
  const rearTravel = newRear.sub(oldRear);
  assert.ok(Math.abs(rearTravel.dot(oldRight)) < 1e-9, 'rear contact patch must not move sideways');
  assert.ok(rearTravel.dot(oldForward) > 0, 'rear axle must keep rolling forward');
  assert.ok(bus.root.position.clone().sub(oldCentre).dot(oldRight) > 0, 'body centre follows the right turn');
});

test('doors are on the right side and the driver sits on the left', () => {
  const bus = readyBus();
  const doorOffset = bus.getDoorWorldPosition().sub(bus.root.position);
  assert.ok(doorOffset.dot(bus.right) > 0, 'door must be on the vehicle right');
  const cabinOffset = bus.getCabinView().position.sub(bus.root.position);
  assert.ok(cabinOffset.dot(bus.right) < 0, 'driver must be on the vehicle left');
  assert.ok(cabinOffset.dot(bus.forward) > 0, 'driver must face the front compartment');
});

test('visual steering wheel and front wheels follow right input', () => {
  const bus = readyBus();
  bus.steering = 1;
  bus.updateVisual(1 / 60, 1);
  const internals = bus as unknown as {
    steeringWheel: THREE.Group;
    wheels: { pivot: THREE.Group; front: boolean }[];
  };
  assert.ok(internals.steeringWheel.rotation.z > 0);
  bus.root.updateMatrixWorld(true);
  const wheelTop = new THREE.Vector3(0, 1, 0).applyQuaternion(internals.steeringWheel.getWorldQuaternion(new THREE.Quaternion()));
  assert.ok(wheelTop.dot(bus.right) > 0, '12 o’clock mark must move right (clockwise) for right input');
  internals.wheels.filter((wheel) => wheel.front).forEach((wheel) => {
    const wheelForward = new THREE.Vector3(0, 0, 1).applyQuaternion(wheel.pivot.getWorldQuaternion(new THREE.Quaternion()));
    assert.ok(wheelForward.dot(bus.right) > 0, 'front tyre must point toward the vehicle right');
  });
  internals.wheels.filter((wheel) => !wheel.front).forEach((wheel) => {
    assert.equal(wheel.pivot.rotation.y, 0, 'rear axle must never steer');
  });
  internals.wheels.forEach((wheel) => {
    const contact = bus.root.position.y + wheel.pivot.position.y - 0.5;
    assert.ok(Math.abs(contact - 0.005) < 0.0001, 'tyres must touch the road surface');
  });
});

test('visible wheels roll by travelled distance without free spinning', () => {
  const bus = readyBus();
  const internals = bus as unknown as { wheels: { pivot: THREE.Group; front: boolean }[] };
  const wheel = internals.wheels[0].pivot;
  bus.updateVisual(0.5, 0);
  assert.equal(wheel.rotation.x, 0);
  bus.speed = 3;
  bus.updateVisual(0.25, 0.5);
  assert.ok(Math.abs(wheel.rotation.x - 1.5) < 1e-9, '0.75 m travelled must rotate a 0.5 m tyre by 1.5 rad');
  bus.speed = -2;
  bus.updateVisual(0.25, 1);
  assert.ok(Math.abs(wheel.rotation.x - 0.5) < 1e-9, 'reverse must rotate tyres backwards');
});

test('pole shoes stay attached to their world-space overhead targets', () => {
  const bus = readyBus();
  const targets = bus.getPoleContactPoints();
  bus.setOverheadContacts(targets);
  bus.updateVisual(1 / 60, 1);
  const internals = bus as unknown as { poleShoes: THREE.Mesh[] };
  bus.root.updateMatrixWorld(true);
  internals.poleShoes.forEach((shoe, index) => {
    const world = shoe.getWorldPosition(new THREE.Vector3());
    assert.ok(world.distanceTo(targets[index]) < 1e-8, `pole ${index} missed its wire`);
  });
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
