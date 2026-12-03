import * as THREE from 'three';
import type { RouteConfig } from '../data/config';
import { RoutePath } from './RoutePath';
import { box, clamp, damp, mergeStaticMeshes, seededRandom } from './utils';
import type { Trolleybus } from './Trolleybus';

interface TrafficCar {
  path: RoutePath;
  distance: number;
  speed: number;
  cruise: number;
  color: THREE.Color;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  length: number;
}

interface SignalHead {
  ns: THREE.MeshStandardMaterial;
  ew: THREE.MeshStandardMaterial;
}

const routeFor = (left: number, right: number, bottom: number, top: number): RouteConfig => ({
  id: `traffic-${left}-${right}-${bottom}-${top}`, number: '0', name: 'Traffic', description: '',
  left, right, bottom, top, stopCount: 0, interval: 0, color: '#ffffff'
});

export class TrafficSystem {
  readonly group = new THREE.Group();
  private cars: TrafficCar[] = [];
  private bodies: THREE.InstancedMesh;
  private cabins: THREE.InstancedMesh;
  private wheels: THREE.InstancedMesh;
  private lights: SignalHead[] = [];
  private elapsed = 0;
  private random = seededRandom(9042);
  private dummy = new THREE.Object3D();
  private collisionLatch = false;

  constructor(private scene: THREE.Scene) {
    this.group.name = 'AI traffic';
    this.scene.add(this.group);
    const paths = [
      new RoutePath(routeFor(-166, 166, -166, 166), 5),
      new RoutePath(routeFor(-174, 174, -174, 174), 5, true),
      new RoutePath(routeFor(-346, 346, -346, 346), 5),
      new RoutePath(routeFor(-14, 366, -366, 186), 5, true),
      new RoutePath(routeFor(-366, 14, -186, 366), 5)
    ];
    const count = 25;
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.4, roughness: 0.32 });
    const cabinMaterial = new THREE.MeshStandardMaterial({ color: 0x263c48, metalness: 0.45, roughness: 0.2 });
    const wheelMaterial = new THREE.MeshStandardMaterial({ color: 0x111315, roughness: 0.9 });
    this.bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(1.85, 0.68, 4.25), bodyMaterial, count);
    this.cabins = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.62, 2.15), cabinMaterial, count);
    this.wheels = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.34, 0.34, 0.22, 10), wheelMaterial, count * 4);
    this.bodies.castShadow = this.cabins.castShadow = true;
    this.bodies.receiveShadow = true;
    this.group.add(this.bodies, this.cabins, this.wheels);

    const palette = [0xdfe7e5, 0x3f5968, 0xd26755, 0xdaa94e, 0x608b7a, 0x33383e, 0x8797b5, 0xb8b3a8];
    for (let i = 0; i < count; i++) {
      const path = paths[i % paths.length];
      const distance = ((i * 0.381) % 1) * path.length;
      const sample = path.atDistance(distance);
      const color = new THREE.Color(palette[i % palette.length]);
      this.cars.push({
        path, distance, speed: 5 + this.random() * 4, cruise: 7.5 + this.random() * 5.5,
        color, position: sample.point, tangent: sample.tangent, length: 4.25
      });
      this.bodies.setColorAt(i, color);
    }
    if (this.bodies.instanceColor) this.bodies.instanceColor.needsUpdate = true;
    this.buildSignals();
    mergeStaticMeshes(this.group);
  }

  private buildSignals() {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x364245, metalness: 0.7, roughness: 0.4 });
    const housing = new THREE.MeshStandardMaterial({ color: 0x141c1d, roughness: 0.7 });
    for (const x of [-180, 0, 180]) {
      for (const z of [-180, 0, 180]) {
        const ns = new THREE.MeshStandardMaterial({ color: 0x254b3c, emissive: 0x42e69b, emissiveIntensity: 0.1 });
        const ew = new THREE.MeshStandardMaterial({ color: 0x4b2925, emissive: 0xf05442, emissiveIntensity: 0.1 });
        this.lights.push({ ns, ew });
        for (const orientation of [0, Math.PI / 2]) {
          const group = new THREE.Group();
          group.position.set(x + (orientation === 0 ? 12 : -12), 0, z + (orientation === 0 ? -12 : 12));
          group.rotation.y = orientation;
          const pole = box(0.11, 5.5, 0.11, poleMat, 0.025);
          pole.position.y = 2.75;
          group.add(pole);
          const head = box(0.48, 1.22, 0.4, housing, 0.07);
          head.position.set(0, 5.1, 0);
          group.add(head);
          const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12), orientation === 0 ? ns : ew);
          lamp.position.set(0, 4.82, 0.211);
          group.add(lamp);
          const topLamp = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12), orientation === 0 ? ew : ns);
          topLamp.position.set(0, 5.37, 0.211);
          group.add(topLamp);
          this.group.add(group);
        }
      }
    }
  }

  get nsGreen() {
    return this.elapsed % 34 < 17;
  }

  private isRed(position: THREE.Vector3, tangent: THREE.Vector3) {
    const ns = Math.abs(tangent.z) > Math.abs(tangent.x);
    const green = ns ? this.nsGreen : !this.nsGreen;
    if (green) return false;
    for (const x of [-540, -360, -180, 0, 180, 360, 540]) {
      for (const z of [-540, -360, -180, 0, 180, 360, 540]) {
        const dx = x - position.x;
        const dz = z - position.z;
        const ahead = dx * tangent.x + dz * tangent.z;
        const lateral = Math.abs(dx * tangent.z - dz * tangent.x);
        if (ahead > 2 && ahead < 11 && lateral < 3.2) return true;
      }
    }
    return false;
  }

  update(dt: number, bus: Trolleybus, onCollision: () => void) {
    this.elapsed += dt;
    this.collisionLatch = false;
    this.cars.forEach((car, index) => {
      const toBus = bus.root.position.clone().sub(car.position);
      const busAhead = toBus.dot(car.tangent);
      const busLateral = Math.abs(toBus.x * car.tangent.z - toBus.z * car.tangent.x);
      let target = car.cruise;
      if (busAhead > 0 && busAhead < 19 && busLateral < 3.6) target = 0;
      if (this.isRed(car.position, car.tangent)) target = 0;

      // Keep a safe gap from the next vehicle on the same path.
      for (const other of this.cars) {
        if (other === car || other.path !== car.path) continue;
        let gap = other.distance - car.distance;
        if (gap < 0) gap += car.path.length;
        if (gap > 0 && gap < 11) { target = 0; break; }
      }

      const toCar = car.position.clone().sub(bus.root.position);
      const alongBus = clamp(toCar.dot(bus.forward), -bus.config.length / 2, bus.config.length / 2);
      const closestPoint = bus.root.position.clone().addScaledVector(bus.forward, alongBus);
      const distanceToBus = car.position.distanceTo(closestPoint);
      if (distanceToBus < 2.2 && bus.collisionCooldown <= 0 && !this.collisionLatch) {
        this.collisionLatch = true;
        bus.collisionCooldown = 2;
        bus.speed *= 0.35;
        bus.condition = Math.max(0, bus.condition - 3);
        onCollision();
        target = 0;
      }
      car.speed = damp(car.speed, target, target === 0 ? 4 : 0.75, dt);
      car.distance = (car.distance + car.speed * dt) % car.path.length;
      const sample = car.path.atDistance(car.distance);
      car.position.copy(sample.point);
      car.tangent.copy(sample.tangent);
      const heading = Math.atan2(car.tangent.x, car.tangent.z);

      this.dummy.position.copy(car.position).setY(0.64);
      this.dummy.rotation.set(0, heading, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.bodies.setMatrixAt(index, this.dummy.matrix);
      this.dummy.position.copy(car.position).addScaledVector(car.tangent, -0.2).setY(1.25);
      this.dummy.updateMatrix();
      this.cabins.setMatrixAt(index, this.dummy.matrix);

      const right = new THREE.Vector3(car.tangent.z, 0, -car.tangent.x);
      const wheelOffsets = [
        right.clone().multiplyScalar(0.96).addScaledVector(car.tangent, 1.35),
        right.clone().multiplyScalar(-0.96).addScaledVector(car.tangent, 1.35),
        right.clone().multiplyScalar(0.96).addScaledVector(car.tangent, -1.35),
        right.clone().multiplyScalar(-0.96).addScaledVector(car.tangent, -1.35)
      ];
      wheelOffsets.forEach((offset, wheelIndex) => {
        this.dummy.position.copy(car.position).add(offset).setY(0.35);
        this.dummy.rotation.set(0, heading, Math.PI / 2);
        this.dummy.updateMatrix();
        this.wheels.setMatrixAt(index * 4 + wheelIndex, this.dummy.matrix);
      });
    });
    this.bodies.instanceMatrix.needsUpdate = true;
    this.cabins.instanceMatrix.needsUpdate = true;
    this.wheels.instanceMatrix.needsUpdate = true;
    this.lights.forEach((signal) => {
      signal.ns.emissiveIntensity = this.nsGreen ? 3 : 0.08;
      signal.ew.emissiveIntensity = this.nsGreen ? 0.08 : 3;
      signal.ns.color.set(this.nsGreen ? 0x42e69b : 0x8f3028);
      signal.ew.color.set(this.nsGreen ? 0x8f3028 : 0x42e69b);
    });
  }

  busRunsRed(bus: Trolleybus) {
    if (bus.speedKmh < 5) return false;
    return this.isRed(bus.root.position, bus.forward);
  }

  reset() {
    this.elapsed = 0;
    this.cars.forEach((car, i) => {
      car.distance = ((i * 0.381) % 1) * car.path.length;
      car.speed = 5;
    });
  }
}
