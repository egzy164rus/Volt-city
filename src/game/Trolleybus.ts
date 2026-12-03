import * as THREE from 'three';
import type { VehicleConfig } from '../data/config';
import { box, canvasTexture, clamp, cylinderBetween, damp, mergeStaticMeshes, planeLabel, textTexture, updateCylinderBetween } from './utils';

export interface DriveInput {
  steer: number;
  throttle: number;
  brake: number;
}

interface DoorPanel {
  mesh: THREE.Group;
  baseZ: number;
  side: number;
}

export class Trolleybus {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  private readonly visualRoot = new THREE.Group();
  readonly config: VehicleConfig;
  speed = 0;
  heading = 0;
  steering = 0;
  acceleration = 0;
  gear: -1 | 0 | 1 = 0;
  parkingBrake = true;
  doorsTarget = 0;
  doorAmount = 0;
  lights = false;
  indicator: -1 | 0 | 1 = 0;
  hazards = false;
  wipers = false;
  powerConnected = true;
  pneumaticPressure = 7.8;
  onboard = 0;
  odometer = 0;
  condition = 100;
  offroad = false;
  collisionCooldown = 0;
  hardBrakeCooldown = 0;
  private wheels: { pivot: THREE.Group; front: boolean }[] = [];
  private doorPanels: DoorPanel[] = [];
  private poles: THREE.Mesh[] = [];
  private poleShoes: THREE.Mesh[] = [];
  private poleTargets: (THREE.Vector3 | null)[] = [null, null];
  private headlights: THREE.MeshStandardMaterial[] = [];
  private indicators: THREE.MeshStandardMaterial[] = [];
  private headlamps: THREE.SpotLight[] = [];
  private steeringWheel = new THREE.Group();
  private wiperArms: THREE.Group[] = [];
  private wiperPhase = 0;
  private dash: { ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture } | null = null;
  private routeNumber = '01';
  private destinationMaterial: THREE.MeshBasicMaterial | null = null;
  private lastSpeed = 0;

  constructor(config: VehicleConfig) {
    this.config = config;
    this.root.name = `Trolleybus ${config.name}`;
    this.visualRoot.rotation.y = Math.PI;
    this.root.add(this.visualRoot);
    this.visualRoot.add(this.body);
    this.buildModel();
    this.addContactShadow();
    this.reset(new THREE.Vector3(), new THREE.Vector3(0, 0, 1));
  }

  private buildModel() {
    const { width: w, length: l, height: h, accent, color } = this.config;
    const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.28, roughness: 0.3 });
    const accentMat = new THREE.MeshStandardMaterial({ color: accent, metalness: 0.22, roughness: 0.34 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x111b20, metalness: 0.35, roughness: 0.38 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x28353a, metalness: 0.65, roughness: 0.25 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x111315, roughness: 0.88 });
    const rim = new THREE.MeshStandardMaterial({ color: 0x87979a, metalness: 0.85, roughness: 0.26 });
    const glass = new THREE.MeshStandardMaterial({
      color: 0x7296a0, metalness: 0.16, roughness: 0.2, transparent: true,
      opacity: 0.24, depthWrite: false, side: THREE.DoubleSide
    });
    const interior = new THREE.MeshStandardMaterial({ color: 0xb7c2bd, roughness: 0.8, side: THREE.DoubleSide });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x244b53, roughness: 0.82 });

    // Floor, lower shell and roof are separate so the player can actually occupy the cabin.
    const floor = box(w - 0.12, 0.18, l - 0.18, dark, 0.06);
    floor.position.y = 0.66;
    this.body.add(floor);
    const roof = box(w, 0.18, l - 0.06, paint, 0.09);
    roof.position.y = h - 0.1;
    this.body.add(roof);
    const roofPod = box(w * 0.66, 0.24, l * 0.36, paint, 0.1);
    roofPod.position.set(0, h + 0.09, -l * 0.12);
    this.body.add(roofPod);

    const doorPositions = [l / 2 - 1.5, 0, -l / 2 + 1.55].sort((a, b) => a - b);
    for (const side of [-1, 1]) {
      const intervals: [number, number][] = [];
      if (side === -1) {
        let cursor = -l / 2 + 0.04;
        for (const doorZ of doorPositions) {
          intervals.push([cursor, doorZ - 0.68]);
          cursor = doorZ + 0.68;
        }
        intervals.push([cursor, l / 2 - 0.04]);
      } else intervals.push([-l / 2 + 0.04, l / 2 - 0.04]);
      for (const [start, end] of intervals) {
        if (end - start < 0.08) continue;
        const lower = box(0.12, 0.9, end - start, paint, 0.025);
        lower.position.set(side * (w / 2 - 0.04), 1.07, (start + end) / 2);
        this.body.add(lower);
        const stripe = box(0.135, 0.24, end - start, accentMat, 0.018);
        stripe.position.set(side * (w / 2 + 0.008), 1.28, (start + end) / 2);
        this.body.add(stripe);
      }
      const topRail = box(0.1, 0.18, l - 0.12, paint, 0.025);
      topRail.position.set(side * (w / 2 - 0.03), h - 0.37, 0);
      this.body.add(topRail);
    }

    // Side glazing and structural pillars.
    const windowBottom = 1.51;
    const windowHeight = h - windowBottom - 0.47;
    for (const side of [-1, 1]) {
      const count = Math.max(5, Math.round(l / 1.65));
      const pane = l / count;
      for (let i = 0; i < count; i++) {
        const z = -l / 2 + pane * (i + 0.5);
        const inDoor = side === -1 && doorPositions.some((doorZ) => Math.abs(doorZ - z) < 0.86);
        if (!inDoor) {
          const window = box(0.035, windowHeight, pane - 0.12, glass, 0.025);
          window.position.set(side * (w / 2 + 0.008), windowBottom + windowHeight / 2, z);
          window.castShadow = false;
          this.body.add(window);
        }
        const pillar = box(0.1, windowHeight + 0.18, 0.1, trim, 0.02);
        pillar.position.set(side * (w / 2 - 0.02), windowBottom + windowHeight / 2, -l / 2 + pane * i);
        this.body.add(pillar);
      }
    }

    // Front and rear faces.
    for (const end of [-1, 1]) {
      const z = end * (l / 2 - 0.02);
      const lower = box(w - 0.06, 0.98, 0.13, paint, 0.07);
      lower.position.set(0, 1.08, z);
      this.body.add(lower);
      const windshield = box(w - 0.28, 1.35, 0.04, glass, 0.08);
      windshield.position.set(0, 2.18, end * (l / 2 + 0.035));
      windshield.castShadow = false;
      this.body.add(windshield);
      const bumper = box(w - 0.14, 0.18, 0.18, dark, 0.06);
      bumper.position.set(0, 0.73, end * (l / 2 + 0.03));
      this.body.add(bumper);
      const top = box(w - 0.05, 0.28, 0.14, paint, 0.05);
      top.position.set(0, h - 0.3, z);
      this.body.add(top);
    }

    // Three working double doors on the right side (model -X becomes vehicle +X after visualRoot).
    for (const doorZ of doorPositions) {
      for (const edge of [-1, 1]) {
        const seal = box(0.11, 2.18, 0.085, dark, 0.018);
        seal.position.set(-w / 2 - 0.01, 1.69, doorZ + edge * 0.68);
        this.body.add(seal);
      }
      const header = box(0.11, 0.1, 1.43, dark, 0.018);
      header.position.set(-w / 2 - 0.01, 2.76, doorZ);
      this.body.add(header);
      for (const side of [-1, 1]) {
        const panel = new THREE.Group();
        const frame = box(0.075, 2.13, 0.61, trim, 0.035);
        frame.position.y = 1.69;
        panel.add(frame);
        const pane = box(0.082, 1.42, 0.49, glass, 0.025);
        pane.position.set(0.006, 1.91, 0);
        pane.castShadow = false;
        panel.add(pane);
        const kick = box(0.086, 0.4, 0.51, accentMat, 0.02);
        kick.position.set(0.008, 0.92, 0);
        panel.add(kick);
        const baseZ = doorZ + side * 0.315;
        panel.position.set(-w / 2 - 0.025, 0, baseZ);
        this.body.add(panel);
        this.doorPanels.push({ mesh: panel, baseZ, side });
      }
    }

    // Axle positions match the configured physical wheelbase. The rear axle is the turning reference.
    const frontAxleZ = l / 2 - 2.05;
    const rearAxleZ = frontAxleZ - this.config.wheelbase;
    const wheelZ = [frontAxleZ, rearAxleZ];
    if (l > 14) wheelZ.push(rearAxleZ - 1.45);
    for (const z of wheelZ) {
      for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.rotation.order = 'YXZ';
        pivot.position.set(side * (w / 2 - 0.04), 0.5, z);
        const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.32, 20), rubber);
        tire.rotation.z = Math.PI / 2;
        tire.castShadow = true;
        pivot.add(tire);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.335, 16), rim);
        hub.rotation.z = Math.PI / 2;
        pivot.add(hub);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.345, 12), dark);
        cap.rotation.z = Math.PI / 2;
        pivot.add(cap);
        // Asymmetric tread and raised spokes make real wheel rotation visible instead of "gliding".
        for (let treadIndex = 0; treadIndex < 14; treadIndex++) {
          const angle = treadIndex / 14 * Math.PI * 2;
          const tread = box(0.355, 0.045, 0.12, rubber, 0.008);
          tread.position.set(0, Math.cos(angle) * 0.477, Math.sin(angle) * 0.477);
          tread.rotation.x = angle;
          pivot.add(tread);
        }
        for (let spokeIndex = 0; spokeIndex < 5; spokeIndex++) {
          const angle = spokeIndex / 5 * Math.PI * 2;
          const spoke = box(0.345, 0.055, 0.21, rim, 0.01);
          spoke.position.set(0, -Math.sin(angle) * 0.105, Math.cos(angle) * 0.105);
          spoke.rotation.x = angle;
          pivot.add(spoke);
        }
        // Batch within the animated pivot: visual detail adds no extra draw calls per tread block.
        mergeStaticMeshes(pivot, true);
        this.body.add(pivot);
        this.wheels.push({ pivot, front: z === frontAxleZ });
      }
    }

    // Headlights, tail lights and turn signals.
    for (const end of [-1, 1]) {
      for (const side of [-1, 1]) {
        const isFront = end === 1;
        const material = new THREE.MeshStandardMaterial({
          color: isFront ? 0xe8f4ef : 0xa92824,
          emissive: isFront ? 0xdfffea : 0xe3271f,
          emissiveIntensity: isFront ? 0.15 : 0.35,
          roughness: 0.25
        });
        const lamp = box(0.36, 0.18, 0.08, material, 0.04);
        lamp.position.set(side * (w * 0.32), 1.02, end * (l / 2 + 0.09));
        this.body.add(lamp);
        if (isFront) this.headlights.push(material);
        const signalMat = new THREE.MeshStandardMaterial({ color: 0xe78d28, emissive: 0xff8a18, emissiveIntensity: 0.03 });
        const signal = box(0.16, 0.16, 0.085, signalMat, 0.025);
        signal.position.set(side * (w * 0.43), 1.06, end * (l / 2 + 0.09));
        this.body.add(signal);
        this.indicators.push(signalMat);
      }
    }

    for (const side of [-1, 1]) {
      const light = new THREE.SpotLight(0xdfffea, 0, 45, Math.PI / 7, 0.55, 1.3);
      light.position.set(side * 0.72, 1.12, l / 2 + 0.15);
      light.target.position.set(side * 0.6, 0.4, l / 2 + 24);
      light.castShadow = false;
      this.visualRoot.add(light, light.target);
      this.headlamps.push(light);
    }

    // Route display and side livery.
    this.destinationMaterial = new THREE.MeshBasicMaterial({ map: this.makeDestinationTexture(), toneMapped: false });
    const destination = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.66, 0.35), this.destinationMaterial);
    destination.position.set(0, h - 0.35, l / 2 + 0.095);
    this.body.add(destination);
    for (const side of [-1, 1]) {
      const logo = planeLabel(textTexture('VOLT  /  CITY', { width: 512, height: 100, background: '#00000000', color: '#15262a', fontSize: 47, fontWeight: 800 }), 3.3, 0.64);
      logo.material.transparent = true;
      logo.position.set(side * (w / 2 + 0.075), 1.03, 1.8);
      logo.rotation.y = side * Math.PI / 2;
      this.body.add(logo);
    }

    // Cabin and passenger saloon.
    const ceiling = box(w - 0.24, 0.04, l - 0.4, interior);
    ceiling.position.y = h - 0.23;
    this.body.add(ceiling);
    for (let z = -l / 2 + 2.2; z < l / 2 - 2.5; z += 1.55) {
      for (const side of [-1, 1]) {
        if (side === -1 && doorPositions.some((doorZ) => Math.abs(doorZ - z) < 0.9)) continue;
        const seat = box(0.56, 0.16, 0.58, seatMat, 0.08);
        seat.position.set(side * 0.78, 1.05, z);
        this.body.add(seat);
        const back = box(0.56, 0.7, 0.14, seatMat, 0.07);
        back.position.set(side * 0.78, 1.38, z - 0.25);
        back.rotation.x = -0.08;
        this.body.add(back);
      }
    }
    for (let z = -l / 2 + 2; z < l / 2 - 1; z += 3.2) {
      const handrail = cylinderBetween(new THREE.Vector3(-0.95, h - 0.45, z), new THREE.Vector3(0.95, h - 0.45, z), 0.025, rim, 6);
      this.body.add(handrail);
    }

    const dashboard = box(w - 0.25, 0.42, 0.66, dark, 0.1);
    dashboard.position.set(0, 1.43, l / 2 - 0.64);
    dashboard.rotation.x = -0.08;
    this.body.add(dashboard);
    const dashData = canvasTexture(512, 220, () => {});
    this.dash = dashData;
    const dashScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.31), new THREE.MeshBasicMaterial({ map: dashData.texture, toneMapped: false }));
    dashScreen.position.set(0.59, 1.75, l / 2 - 0.99);
    dashScreen.rotation.set(-0.13, Math.PI, 0);
    this.body.add(dashScreen);

    const steeringColumn = cylinderBetween(
      new THREE.Vector3(0.63, 1.39, l / 2 - 0.88),
      new THREE.Vector3(0.63, 1.51, l / 2 - 1.26), 0.045, dark, 10
    );
    this.body.add(steeringColumn);
    this.steeringWheel.position.set(0.63, 1.52, l / 2 - 1.28);
    this.steeringWheel.rotation.x = -0.36;
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.035, 10, 32), dark);
    this.steeringWheel.add(wheel);
    for (const angle of [0, Math.PI * 2 / 3, Math.PI * 4 / 3]) {
      const spoke = box(0.035, 0.25, 0.025, trim, 0.01);
      spoke.position.set(Math.sin(angle) * 0.12, Math.cos(angle) * 0.12, 0);
      spoke.rotation.z = -angle;
      this.steeringWheel.add(spoke);
    }
    const centreMark = box(0.1, 0.035, 0.025, accentMat, 0.008);
    centreMark.position.set(0, 0.275, 0.038);
    this.steeringWheel.add(centreMark);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 16), dark);
    hub.rotation.x = Math.PI / 2;
    this.steeringWheel.add(hub);
    this.body.add(this.steeringWheel);
    const driverSeat = box(0.58, 0.18, 0.62, seatMat, 0.08);
    driverSeat.position.set(0.63, 1.05, l / 2 - 2.05);
    this.body.add(driverSeat);
    const driverBack = box(0.58, 0.82, 0.16, seatMat, 0.08);
    driverBack.position.set(0.63, 1.45, l / 2 - 2.34);
    this.body.add(driverBack);

    // Mirrors.
    for (const side of [-1, 1]) {
      const arm = cylinderBetween(
        new THREE.Vector3(side * (w / 2 - 0.12), 2.72, l / 2 - 0.1),
        new THREE.Vector3(side * (w / 2 + 0.52), 2.56, l / 2 + 0.26), 0.026, trim, 6
      );
      this.body.add(arm);
      const mirror = box(0.28, 0.48, 0.08, dark, 0.05);
      mirror.position.set(side * (w / 2 + 0.52), 2.49, l / 2 + 0.28);
      this.body.add(mirror);
      const mirrorGlass = box(0.22, 0.4, 0.015, rim, 0.03);
      mirrorGlass.position.set(side * (w / 2 + 0.52), 2.49, l / 2 + 0.235);
      this.body.add(mirrorGlass);
    }

    // Windscreen wipers visible both inside and outside.
    for (const x of [-0.55, 0.55]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 1.54, l / 2 + 0.09);
      const arm = box(0.025, 0.78, 0.025, dark, 0.008);
      arm.position.y = 0.36;
      pivot.add(arm);
      const blade = box(0.38, 0.025, 0.035, dark, 0.008);
      blade.position.y = 0.73;
      pivot.add(blade);
      pivot.rotation.z = x < 0 ? -0.42 : 0.42;
      this.body.add(pivot);
      this.wiperArms.push(pivot);
    }

    // Twin trolley poles. Their tips are five metres behind the roof mount.
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x39494c, metalness: 0.8, roughness: 0.28 });
    for (const side of [-1, 1]) {
      const start = new THREE.Vector3(side * 0.42, h + 0.16, -0.3);
      const end = new THREE.Vector3(side * 0.5, 5.62, -4.75);
      const pole = cylinderBetween(start, end, 0.035, poleMat, 8);
      this.visualRoot.add(pole);
      this.poles.push(pole);
      const shoe = box(0.22, 0.07, 0.38, dark, 0.025);
      shoe.position.copy(end);
      this.visualRoot.add(shoe);
      this.poleShoes.push(shoe);
    }

    this.body.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = object.castShadow && !object.material.transparent;
        object.receiveShadow = true;
      }
    });
    // Static shell, seats and trim become a handful of draw calls; moving groups stay independent.
    mergeStaticMeshes(this.body, true, true);
  }

  private addContactShadow() {
    const width = 64;
    const height = 128;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const nx = (x / (width - 1) - 0.5) * 2;
        const ny = (y / (height - 1) - 0.5) * 2;
        const falloff = Math.max(0, 1 - nx * nx - ny * ny);
        const index = (y * width + x) * 4;
        data[index] = 0;
        data[index + 1] = 0;
        data[index + 2] = 0;
        data[index + 3] = Math.round(falloff * falloff * 150);
      }
    }
    const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
    texture.needsUpdate = true;
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(this.config.width + 2.2, this.config.length + 1.4), material);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.008;
    shadow.renderOrder = 1;
    shadow.castShadow = false;
    shadow.receiveShadow = false;
    this.root.add(shadow);
  }

  private makeDestinationTexture() {
    return textTexture(`${this.routeNumber}  ЦЕНТРАЛЬНАЯ`, {
      width: 768, height: 100, background: '#101c1c', color: '#d8ff87', fontSize: 43, fontWeight: 700
    });
  }

  setRoute(number: string, name: string) {
    this.routeNumber = number;
    if (this.destinationMaterial) {
      this.destinationMaterial.map?.dispose();
      this.destinationMaterial.map = textTexture(`${number}  ${name.toUpperCase()}`, {
        width: 768, height: 100, background: '#101c1c', color: '#d8ff87', fontSize: 40, fontWeight: 700
      });
      this.destinationMaterial.needsUpdate = true;
    }
  }

  reset(position: THREE.Vector3, tangent: THREE.Vector3) {
    this.root.position.copy(position).setY(0.005);
    this.heading = Math.atan2(tangent.x, -tangent.z);
    this.root.rotation.y = -this.heading;
    this.speed = 0;
    this.steering = 0;
    this.gear = 0;
    this.parkingBrake = true;
    this.doorsTarget = 0;
    this.doorAmount = 0;
    this.onboard = 0;
    this.condition = 100;
    this.offroad = false;
    this.pneumaticPressure = 7.8;
    this.powerConnected = true;
    this.poleTargets = [null, null];
  }

  private get rearAxleOffset() {
    return this.config.wheelbase - (this.config.length / 2 - 2.05);
  }

  get forward() {
    return new THREE.Vector3(Math.sin(this.heading), 0, -Math.cos(this.heading));
  }

  get right() {
    return new THREE.Vector3(Math.cos(this.heading), 0, Math.sin(this.heading));
  }

  get contactPoint() {
    return this.root.position.clone().addScaledVector(this.forward, -4.7);
  }

  getPoleContactPoints() {
    return [1, -1].map((side) => this.contactPoint.clone().addScaledVector(this.right, side * 0.5).setY(5.62));
  }

  setOverheadContacts(targets: readonly (THREE.Vector3 | null)[]) {
    this.poleTargets = [targets[0]?.clone() ?? null, targets[1]?.clone() ?? null];
  }

  get speedKmh() {
    return Math.abs(this.speed * 3.6);
  }

  get doorsOpen() {
    return this.doorsTarget > 0.5;
  }

  toggleDoors() {
    if (this.speedKmh > 1.5) return false;
    this.doorsTarget = this.doorsTarget > 0.5 ? 0 : 1;
    return true;
  }

  setLights(enabled: boolean) {
    this.lights = enabled;
    this.headlights.forEach((material) => { material.emissiveIntensity = enabled ? 3 : 0.15; });
    this.headlamps.forEach((light) => { light.intensity = enabled ? 55 : 0; });
  }

  updatePhysics(dt: number, input: DriveInput, grip: number) {
    this.doorAmount = damp(this.doorAmount, this.doorsTarget, 4.6, dt);
    if (Math.abs(this.doorAmount - this.doorsTarget) < 0.002) this.doorAmount = this.doorsTarget;
    this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
    this.hardBrakeCooldown = Math.max(0, this.hardBrakeCooldown - dt);
    const steerLimit = 1 / (1 + this.speedKmh * 0.055);
    this.steering = damp(this.steering, clamp(input.steer, -1, 1) * steerLimit, 5.8, dt);
    const canDrive = this.gear !== 0 && !this.parkingBrake && this.doorAmount < 0.04 && this.condition > 0;
    const reserve = this.config.autonomous && !this.powerConnected;
    const hasPower = this.powerConnected || reserve;
    const powerFactor = reserve ? 0.38 : 1;
    const throttle = canDrive && hasPower ? input.throttle * powerFactor : 0;
    const brake = clamp(input.brake + (this.parkingBrake ? 1 : 0), 0, 1);
    const previousSpeed = this.speed;
    const maxMs = (reserve ? 25 : this.config.maxSpeed) / 3.6;

    if (throttle > 0 && Math.abs(this.speed) < maxMs) {
      const speedFade = 1 - Math.min(Math.abs(this.speed) / maxMs, 0.92) * 0.68;
      this.speed += this.gear * throttle * this.config.acceleration * speedFade * grip * dt;
    }

    const rolling = (this.offroad ? 0.52 : 0.085) + Math.abs(this.speed) * 0.0035;
    if (Math.abs(this.speed) > 0.001) {
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), rolling * dt);
      const brakeDecel = this.config.brakeForce * brake * grip * dt;
      this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), brakeDecel);
    }
    if (this.gear === 0 && Math.abs(this.speed) < 0.12 && brake > 0) this.speed = 0;
    if (this.parkingBrake && Math.abs(this.speed) < 0.15) this.speed = 0;
    this.speed = clamp(this.speed, -maxMs * 0.35, maxMs);

    const steeringAngle = this.steering * 0.56;
    const yaw = Math.abs(this.speed) > 0.015
      ? (this.speed / this.config.wheelbase) * Math.tan(steeringAngle) * dt
      : 0;
    // Integrate the rear axle along its old heading, then rebuild the body centre from the new heading.
    // This preserves the no-slip rear contact patch instead of moving the whole bus sideways.
    const rearAxlePosition = this.root.position.clone().addScaledVector(this.forward, -this.rearAxleOffset);
    rearAxlePosition.addScaledVector(this.forward, this.speed * dt);
    this.heading += yaw;
    this.root.position.copy(rearAxlePosition).addScaledVector(this.forward, this.rearAxleOffset);
    this.root.rotation.y = -this.heading;
    this.root.position.y = 0.005;
    this.odometer += Math.abs(this.speed * dt) / 1000;
    this.acceleration = damp(this.acceleration, (this.speed - previousSpeed) / Math.max(dt, 0.001), 7, dt);
    this.lastSpeed = previousSpeed;

    // Brake use consumes a little air; the compressor restores it continuously.
    this.pneumaticPressure = clamp(this.pneumaticPressure + (0.055 - input.brake * 0.11) * dt, 4.8, 8.2);
  }

  updateVisual(dt: number, elapsed: number) {
    for (const panel of this.doorPanels) {
      panel.mesh.position.z = panel.baseZ + panel.side * this.doorAmount * 0.5;
      panel.mesh.position.x = -this.config.width / 2 - 0.025 - this.doorAmount * 0.06;
    }
    const roll = clamp(-this.steering * this.speed * 0.009, -0.075, 0.075);
    const pitch = clamp(-this.acceleration * 0.009, -0.045, 0.05);
    this.body.rotation.z = damp(this.body.rotation.z, roll, 5, dt);
    this.body.rotation.x = damp(this.body.rotation.x, pitch, 5, dt);
    this.body.position.y = damp(this.body.position.y, 0, 8, dt);

    for (const wheel of this.wheels) {
      wheel.pivot.rotation.y = wheel.front ? -this.steering * 0.56 : 0;
      wheel.pivot.rotation.x += this.speed * dt / 0.5;
    }
    this.steeringWheel.rotation.z = this.steering * Math.PI * 2.2;

    const flash = Math.sin(elapsed * Math.PI * 2.4) > 0;
    const signalOn = this.hazards || this.indicator !== 0;
    this.indicators.forEach((material, index) => {
      const sideMatches = this.hazards || this.indicator === 0 || (index % 2 === (this.indicator === 1 ? 1 : 0));
      material.emissiveIntensity = signalOn && sideMatches && flash ? 4 : 0.03;
    });

    if (this.wipers) this.wiperPhase += dt * 3.5;
    this.wiperArms.forEach((arm, index) => {
      const target = this.wipers ? Math.sin(this.wiperPhase) * 0.68 : (index === 0 ? -0.42 : 0.42);
      arm.rotation.z = this.wipers ? target : damp(arm.rotation.z, target, 4, dt);
    });

    const poleStartY = this.config.height + 0.16;
    this.poles.forEach((pole, index) => {
      const side = index === 0 ? -1 : 1;
      const start = new THREE.Vector3(side * 0.42, poleStartY, -0.3);
      const target = this.poleTargets[index];
      const end = target
        ? this.visualRoot.worldToLocal(target.clone())
        : new THREE.Vector3(side * 0.5, this.powerConnected ? 5.62 : 5.38, -4.75);
      updateCylinderBetween(pole, start, end);
      this.poleShoes[index].position.copy(end);
    });

    this.updateDashboard(elapsed);
  }

  private updateDashboard(elapsed: number) {
    if (!this.dash || Math.floor(elapsed * 10) === Math.floor((elapsed - 0.016) * 10)) return;
    const { ctx, texture } = this.dash;
    ctx.fillStyle = '#071417';
    ctx.fillRect(0, 0, 512, 220);
    ctx.fillStyle = this.powerConnected ? '#70efbd' : '#f0b45c';
    ctx.fillRect(0, 0, 8, 220);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#90a8aa';
    ctx.font = '600 25px Manrope, Arial';
    ctx.fillText('VOLT DRIVE', 28, 39);
    ctx.fillStyle = '#effff9';
    ctx.font = '700 92px Manrope, Arial';
    ctx.fillText(Math.round(this.speedKmh).toString(), 26, 137);
    ctx.font = '600 24px Manrope, Arial';
    ctx.fillStyle = '#90a8aa';
    ctx.fillText('км/ч', 170, 135);
    ctx.fillStyle = this.powerConnected ? '#70efbd' : '#ef7b68';
    ctx.font = '700 26px Manrope, Arial';
    ctx.fillText(this.powerConnected ? '600 V' : 'НЕТ СЕТИ', 300, 78);
    ctx.fillStyle = '#d6e5e2';
    ctx.fillText(`${this.pneumaticPressure.toFixed(1)} bar`, 300, 122);
    ctx.fillStyle = this.doorAmount > 0.05 ? '#f0b45c' : '#70efbd';
    ctx.fillText(this.doorAmount > 0.05 ? 'ДВЕРИ ОТКРЫТЫ' : 'ДВЕРИ ЗАКРЫТЫ', 28, 190);
    texture.needsUpdate = true;
  }

  getCabinView() {
    const position = this.visualRoot.localToWorld(new THREE.Vector3(0.63, 2.04, this.config.length / 2 - 2.02));
    const target = this.visualRoot.localToWorld(new THREE.Vector3(0.5, 1.38, this.config.length / 2 + 15));
    return { position, target };
  }

  getChaseView(distance = 14) {
    const position = this.root.position.clone().addScaledVector(this.forward, -distance).add(new THREE.Vector3(0, 5.5, 0));
    const target = this.root.position.clone().addScaledVector(this.forward, 4).add(new THREE.Vector3(0, 1.45, 0));
    return { position, target };
  }

  getOrbitView(angle: number) {
    const target = this.root.position.clone().add(new THREE.Vector3(0, 1.65, 0));
    const position = target.clone().add(new THREE.Vector3(Math.sin(angle) * 13, 5.4, Math.cos(angle) * 13));
    return { position, target };
  }

  getDoorWorldPosition(index = 1) {
    const zPositions = [this.config.length / 2 - 1.5, 0, -this.config.length / 2 + 1.55];
    return this.visualRoot.localToWorld(new THREE.Vector3(-this.config.width / 2 - 0.7, 0, zPositions[index]));
  }
}
