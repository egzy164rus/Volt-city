import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import type { GameAssets } from './Assets';
import type { StopData } from './World';
import type { Trolleybus } from './Trolleybus';
import { box, mergeStaticMeshes, normalizeModel, seededRandom } from './utils';

type PersonStatus = 'waiting' | 'boarding' | 'alighting' | 'done';
interface Person {
  mesh: THREE.Group;
  status: PersonStatus;
  stopIndex: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  progress: number;
  phase: number;
}

export class PassengerSystem {
  readonly group = new THREE.Group();
  private people: Person[] = [];
  private templates: THREE.Group[] = [];
  private seatedTemplate: THREE.Group | null = null;
  private seated: THREE.Group[] = [];
  private random = seededRandom(55411);
  private attachedBus: Trolleybus | null = null;

  constructor(private scene: THREE.Scene, assets: GameAssets) {
    this.group.name = 'Passengers';
    this.scene.add(this.group);
    assets.people.forEach((model) => {
      if (!model.children.length) return;
      let skinned = false;
      model.traverse((object) => { if (object instanceof THREE.SkinnedMesh) skinned = true; });
      // Rigged source models stay in the asset library; static variants are much cheaper for crowds.
      if (skinned) return;
      const wrapper = new THREE.Group();
      const normalized = normalizeModel(model, 1.72);
      wrapper.add(normalized);
      mergeStaticMeshes(wrapper);
      this.templates.push(wrapper);
    });
    if (!this.templates.length) this.templates.push(this.makeFallbackPerson(0x526f7c));
    if (assets.seated.children.length) {
      const wrapper = new THREE.Group();
      wrapper.add(normalizeModel(assets.seated, 1.28));
      mergeStaticMeshes(wrapper);
      this.seatedTemplate = wrapper;
    }
  }

  private makeFallbackPerson(color: number) {
    const group = new THREE.Group();
    const clothing = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xc99979, roughness: 0.9 });
    const body = box(0.45, 0.72, 0.26, clothing, 0.12);
    body.position.y = 1.02;
    group.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), skin);
    head.position.y = 1.54;
    group.add(head);
    for (const side of [-1, 1]) {
      const leg = box(0.14, 0.63, 0.17, clothing, 0.06);
      leg.position.set(side * 0.12, 0.35, 0);
      group.add(leg);
    }
    return group;
  }

  private createPerson(index: number) {
    const source = this.templates[index % this.templates.length];
    const mesh = cloneSkeleton(source) as THREE.Group;
    mesh.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return mesh;
  }

  setStops(stops: StopData[]) {
    this.people.forEach((person) => person.mesh.removeFromParent());
    this.people = [];
    stops.forEach((stop) => {
      stop.waiting = 3 + Math.floor(this.random() * 6);
      const right = new THREE.Vector3(-stop.tangent.z, 0, stop.tangent.x);
      for (let i = 0; i < stop.waiting; i++) {
        const mesh = this.createPerson(i + stop.index);
        const position = stop.waitingPosition.clone()
          .addScaledVector(stop.tangent, (i - stop.waiting / 2) * 0.72)
          .addScaledVector(right, 0.4 + (i % 2) * 0.7);
        mesh.position.copy(position);
        mesh.rotation.y = Math.atan2(-right.x, -right.z) + (this.random() - 0.5) * 0.4;
        this.group.add(mesh);
        this.people.push({
          mesh, status: 'waiting', stopIndex: stop.index, from: position.clone(), to: position.clone(),
          progress: 0, phase: this.random() * Math.PI * 2
        });
      }
    });
  }

  attachBus(bus: Trolleybus) {
    this.seated.forEach((person) => person.removeFromParent());
    this.seated = [];
    this.attachedBus = bus;
    if (!this.seatedTemplate) return;
    const rows = Math.min(6, Math.floor((bus.config.length - 4) / 1.55));
    const doorPositions = [bus.config.length / 2 - 1.5, 0, -bus.config.length / 2 + 1.55];
    for (let row = 0; row < rows; row++) {
      for (const side of [-1, 1]) {
        const z = -bus.config.length / 2 + 2.25 + row * 1.55;
        if (side === -1 && doorPositions.some((doorZ) => Math.abs(doorZ - z) < 0.9)) continue;
        const person = cloneSkeleton(this.seatedTemplate) as THREE.Group;
        person.position.set(side * 0.76, 0.78, z);
        person.rotation.y = 0;
        person.visible = false;
        bus.body.add(person);
        this.seated.push(person);
      }
    }
  }

  setOnboard(count: number) {
    this.seated.forEach((person, index) => { person.visible = index < Math.min(count, this.seated.length); });
  }

  beginExchange(stop: StopData, bus: Trolleybus, onboard: number) {
    const alighting = Math.min(onboard, Math.floor(this.random() * Math.min(5, onboard + 1)));
    const available = Math.max(0, bus.config.capacity - (onboard - alighting));
    const waitingPeople = this.people.filter((person) => person.status === 'waiting' && person.stopIndex === stop.index);
    const boarding = Math.min(waitingPeople.length, available, 8);
    const door = bus.getDoorWorldPosition(1).setY(0.15);

    waitingPeople.slice(0, boarding).forEach((person, i) => {
      person.status = 'boarding';
      person.from.copy(person.mesh.position);
      person.to.copy(door).addScaledVector(bus.forward, (i - boarding / 2) * 0.12);
      person.progress = -i * 0.16;
    });
    stop.waiting = Math.max(0, stop.waiting - boarding);

    for (let i = 0; i < alighting; i++) {
      const mesh = this.createPerson(i + stop.index + 1);
      mesh.position.copy(door);
      const target = stop.waitingPosition.clone().addScaledVector(stop.tangent, (i - alighting / 2) * 0.8);
      this.group.add(mesh);
      this.people.push({
        mesh, status: 'alighting', stopIndex: stop.index, from: door.clone(), to: target,
        progress: -i * 0.25, phase: this.random() * Math.PI * 2
      });
    }
    return { boarding, alighting, duration: 2.4 + Math.max(boarding, alighting) * 0.45 };
  }

  get exchanging() {
    return this.people.some((person) => person.status === 'boarding' || person.status === 'alighting');
  }

  update(dt: number, elapsed: number, focus: THREE.Vector3) {
    for (const person of this.people) {
      if (person.status === 'waiting') {
        person.mesh.visible = person.mesh.position.distanceToSquared(focus) < 170 * 170;
        person.mesh.position.y = person.from.y + Math.sin(elapsed * 1.4 + person.phase) * 0.008;
        continue;
      }
      if (person.status === 'done') continue;
      person.mesh.visible = true;
      person.progress += dt * 0.55;
      if (person.progress < 0) continue;
      const t = Math.min(person.progress, 1);
      person.mesh.position.lerpVectors(person.from, person.to, t);
      person.mesh.position.y = THREE.MathUtils.lerp(person.from.y, person.to.y, t) + Math.abs(Math.sin(t * 18)) * 0.025;
      const direction = person.to.clone().sub(person.from);
      person.mesh.rotation.y = Math.atan2(direction.x, direction.z);
      if (t >= 1) {
        if (person.status === 'boarding') {
          person.status = 'done';
          person.mesh.visible = false;
        } else {
          person.status = 'done';
          // Alighting passengers remain by the shelter briefly, then leave the simulation.
          person.mesh.visible = false;
        }
      }
    }
  }
}
