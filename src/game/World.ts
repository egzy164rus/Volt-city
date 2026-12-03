import * as THREE from 'three';
import type { Quality, RouteConfig, Season, Weather } from '../data/config';
import { STOP_NAMES } from '../data/config';
import type { GameAssets } from './Assets';
import { vehicleIntersectsBox, vehicleOutsideBounds } from './Collision';
import { RoutePath } from './RoutePath';
import { box, canvasTexture, clamp, cylinderBetween, mergeStaticMeshes, planeLabel, seededRandom, textTexture } from './utils';

export interface StopData {
  index: number;
  name: string;
  distance: number;
  position: THREE.Vector3;
  waitingPosition: THREE.Vector3;
  tangent: THREE.Vector3;
  group: THREE.Group;
  marker: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  waiting: number;
  serviced: boolean;
}

interface RouteWorld {
  group: THREE.Group;
  path: RoutePath;
  stops: StopData[];
}

interface BuildingCollider {
  minX: number; maxX: number; minZ: number; maxZ: number;
}

export class World {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  readonly hemisphere: THREE.HemisphereLight;
  readonly routePath?: RoutePath;
  path!: RoutePath;
  stops: StopData[] = [];
  season: Season = 'summer';
  weather: Weather = 'clear';
  time = 16.5;
  private routeCache = new Map<string, RouteWorld>();
  private activeRoute: RouteWorld | null = null;
  private groundMaterial: THREE.MeshStandardMaterial;
  private sidewalkMaterial: THREE.MeshStandardMaterial;
  private roadMaterials: THREE.MeshStandardMaterial[] = [];
  private foliage: THREE.InstancedMesh | null = null;
  private treeData: { position: THREE.Vector3; scale: number; variation: number }[] = [];
  private precipitation: THREE.Points;
  private precipitationPositions: Float32Array;
  private lampMaterial: THREE.MeshStandardMaterial;
  private buildingColliders: BuildingCollider[] = [];
  private random = seededRandom(20261202);
  private sunOffset = new THREE.Vector3(-180, 260, -100);
  private grid = [-540, -360, -180, 0, 180, 360, 540];
  private roadWidth = 22;

  constructor(private scene: THREE.Scene, private assets: GameAssets, quality: Quality) {
    this.group.name = 'Open city';
    this.scene.add(this.group);
    this.scene.background = assets.sky;
    this.scene.environment = assets.sky;
    this.scene.backgroundBlurriness = 0.02;
    this.scene.backgroundIntensity = 0.85;
    this.scene.environmentIntensity = 0.75;
    this.scene.fog = new THREE.FogExp2(0xa9c3c5, 0.00072);

    this.hemisphere = new THREE.HemisphereLight(0xc8e8f2, 0x516454, 2.1);
    this.scene.add(this.hemisphere);
    this.sun = new THREE.DirectionalLight(0xfff1d4, 3.4);
    this.sun.position.set(-180, 260, -100);
    this.sun.castShadow = quality !== 'low';
    this.sun.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
    this.sun.shadow.camera.left = -95;
    this.sun.shadow.camera.right = 95;
    this.sun.shadow.camera.top = 95;
    this.sun.shadow.camera.bottom = -95;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 650;
    this.sun.shadow.bias = -0.0002;
    this.scene.add(this.sun, this.sun.target);

    this.groundMaterial = new THREE.MeshStandardMaterial({ color: 0x64765e, roughness: 1 });
    this.sidewalkMaterial = new THREE.MeshStandardMaterial({ color: 0xa7aaa4, roughness: 0.94 });
    this.lampMaterial = new THREE.MeshStandardMaterial({ color: 0xffe1a0, emissive: 0xffc46b, emissiveIntensity: 0.1 });
    this.buildGround();
    this.buildRoads();
    this.buildBlocksAndBuildings();
    this.buildStreetFurniture();
    this.buildDepot();
    mergeStaticMeshes(this.group);

    const count = quality === 'low' ? 450 : 1000;
    this.precipitationPositions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) this.resetPrecipitationParticle(i, new THREE.Vector3());
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.precipitationPositions, 3));
    const material = new THREE.PointsMaterial({ color: 0xd9ecff, size: 0.12, transparent: true, opacity: 0.7, depthWrite: false });
    this.precipitation = new THREE.Points(geometry, material);
    this.precipitation.frustumCulled = false;
    this.precipitation.visible = false;
    this.scene.add(this.precipitation);
  }

  private buildGround() {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), this.groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.09;
    ground.receiveShadow = true;
    this.group.add(ground);
  }

  private buildRoads() {
    const length = 1260;
    for (const horizontal of [false, true]) {
      const map = this.assets.asphalt.clone();
      map.needsUpdate = true;
      map.repeat.set(horizontal ? 105 : 2.2, horizontal ? 2.2 : 105);
      const normal = this.assets.asphaltNormal.clone();
      normal.needsUpdate = true;
      normal.repeat.copy(map.repeat);
      const material = new THREE.MeshStandardMaterial({
        map, normalMap: normal, normalScale: new THREE.Vector2(0.48, 0.48),
        color: 0x8d9494, roughness: 0.91, metalness: 0.02
      });
      this.roadMaterials.push(material);
      for (const coordinate of this.grid) {
        const geometry = horizontal ? new THREE.PlaneGeometry(length, this.roadWidth) : new THREE.PlaneGeometry(this.roadWidth, length);
        const road = new THREE.Mesh(geometry, material);
        road.rotation.x = -Math.PI / 2;
        road.position.set(horizontal ? 0 : coordinate, 0.005, horizontal ? coordinate : 0);
        road.receiveShadow = true;
        road.castShadow = false;
        this.group.add(road);
      }
    }

    const dashGeometry = new THREE.BoxGeometry(0.15, 0.018, 5.2);
    const dashMaterial = new THREE.MeshBasicMaterial({ color: 0xe7e5d6 });
    const transforms: THREE.Matrix4[] = [];
    const matrix = new THREE.Matrix4();
    for (const coordinate of this.grid) {
      for (let p = -610; p <= 610; p += 17) {
        if (this.grid.some((intersection) => Math.abs(p - intersection) < 15)) continue;
        matrix.makeTranslation(coordinate, 0.025, p);
        transforms.push(matrix.clone());
        matrix.makeRotationY(Math.PI / 2);
        matrix.setPosition(p, 0.026, coordinate);
        transforms.push(matrix.clone());
      }
    }
    const dashes = new THREE.InstancedMesh(dashGeometry, dashMaterial, transforms.length);
    transforms.forEach((transform, i) => dashes.setMatrixAt(i, transform));
    dashes.receiveShadow = true;
    this.group.add(dashes);

    const stripeTransforms: THREE.Matrix4[] = [];
    for (const x of this.grid) {
      for (const z of this.grid) {
        if ((Math.abs(x) + Math.abs(z)) > 720) continue;
        for (let i = -4; i <= 4; i++) {
          const m1 = new THREE.Matrix4().makeTranslation(x + i * 1.35, 0.03, z + 13.5);
          m1.multiply(new THREE.Matrix4().makeScale(0.62, 1, 4.4));
          stripeTransforms.push(m1);
          const m2 = new THREE.Matrix4().makeTranslation(x + i * 1.35, 0.03, z - 13.5);
          m2.multiply(new THREE.Matrix4().makeScale(0.62, 1, 4.4));
          stripeTransforms.push(m2);
          const m3 = new THREE.Matrix4().makeRotationY(Math.PI / 2);
          m3.setPosition(x + 13.5, 0.031, z + i * 1.35);
          m3.multiply(new THREE.Matrix4().makeScale(0.62, 1, 4.4));
          stripeTransforms.push(m3);
          const m4 = new THREE.Matrix4().makeRotationY(Math.PI / 2);
          m4.setPosition(x - 13.5, 0.031, z + i * 1.35);
          m4.multiply(new THREE.Matrix4().makeScale(0.62, 1, 4.4));
          stripeTransforms.push(m4);
        }
      }
    }
    const stripes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.018, 1), dashMaterial, stripeTransforms.length);
    stripeTransforms.forEach((transform, i) => stripes.setMatrixAt(i, transform));
    this.group.add(stripes);
  }

  private makeFacadeTexture(base: string, window: string, seed: number) {
    const random = seededRandom(seed);
    return canvasTexture(256, 512, (ctx, w, h) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      for (let y = 18; y < h - 12; y += 46) {
        ctx.fillStyle = 'rgba(0,0,0,.10)';
        ctx.fillRect(0, y + 31, w, 3);
        for (let x = 14; x < w - 10; x += 42) {
          const lit = random() > 0.78;
          ctx.fillStyle = lit ? '#c5b984' : window;
          ctx.fillRect(x, y, 25, 27);
          ctx.fillStyle = 'rgba(255,255,255,.16)';
          ctx.fillRect(x + 2, y + 2, 3, 23);
          ctx.fillStyle = 'rgba(0,0,0,.22)';
          ctx.fillRect(x, y + 27, 25, 3);
        }
      }
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = `rgba(0,0,0,${random() * 0.035})`;
        ctx.fillRect(random() * w, random() * h, 1, 8 + random() * 22);
      }
    }).texture;
  }

  private buildBlocksAndBuildings() {
    const palettes = [
      ['#9b9385', '#32434a'], ['#7f8b8c', '#273c47'], ['#b2a793', '#35434a'], ['#81776f', '#25363e']
    ];
    const materials = palettes.map(([base, window], i) => new THREE.MeshStandardMaterial({
      map: this.makeFacadeTexture(base, window, 50 + i), roughness: 0.84, metalness: 0.04
    }));
    const transforms: THREE.Matrix4[][] = palettes.map(() => []);
    const colors: THREE.Color[][] = palettes.map(() => []);
    const dummy = new THREE.Object3D();
    const blockCenters = [-450, -270, -90, 90, 270, 450];

    for (let ix = 0; ix < blockCenters.length; ix++) {
      for (let iz = 0; iz < blockCenters.length; iz++) {
        const cx = blockCenters[ix];
        const cz = blockCenters[iz];
        const isDepot = ix === 1 && iz === 2;
        const isPark = (ix === 2 && iz === 2) || (ix === 3 && iz === 4) || (ix === 4 && iz === 1);
        const sidewalk = box(158, 0.16, 158, this.sidewalkMaterial, 0.7);
        sidewalk.position.set(cx, 0.01, cz);
        sidewalk.castShadow = false;
        this.group.add(sidewalk);
        if (isDepot) continue;

        if (isPark) {
          const lawn = box(135, 0.08, 135, new THREE.MeshStandardMaterial({ color: 0x607e58, roughness: 1 }), 2);
          lawn.position.set(cx, 0.13, cz);
          lawn.castShadow = false;
          this.group.add(lawn);
          for (let t = 0; t < 24; t++) {
            this.treeData.push({
              position: new THREE.Vector3(cx + (this.random() - 0.5) * 122, 0.2, cz + (this.random() - 0.5) * 122),
              scale: 0.8 + this.random() * 0.75, variation: this.random()
            });
          }
          const pathMat = new THREE.MeshStandardMaterial({ color: 0xb9b19f, roughness: 1 });
          const pathA = box(4, 0.04, 132, pathMat);
          pathA.position.set(cx, 0.19, cz);
          pathA.castShadow = false;
          this.group.add(pathA);
          const pathB = box(132, 0.04, 4, pathMat);
          pathB.position.set(cx, 0.2, cz);
          pathB.castShadow = false;
          this.group.add(pathB);
          continue;
        }

        for (const ox of [-40, 40]) {
          for (const oz of [-40, 40]) {
            if (this.random() < 0.12) continue;
            const w = 30 + this.random() * 30;
            const d = 30 + this.random() * 30;
            const central = Math.abs(cx) < 150 && Math.abs(cz) < 150;
            const h = (central ? 30 : 15) + this.random() * (central ? 60 : 34);
            dummy.position.set(cx + ox + (this.random() - 0.5) * 8, h / 2 + 0.12, cz + oz + (this.random() - 0.5) * 8);
            dummy.scale.set(w, h, d);
            dummy.rotation.y = this.random() > 0.82 ? Math.PI / 2 : 0;
            dummy.updateMatrix();
            const palette = Math.floor(this.random() * palettes.length);
            transforms[palette].push(dummy.matrix.clone());
            const shade = 0.82 + this.random() * 0.25;
            colors[palette].push(new THREE.Color(shade, shade, shade));
            this.buildingColliders.push({
              minX: dummy.position.x - w / 2 - 1, maxX: dummy.position.x + w / 2 + 1,
              minZ: dummy.position.z - d / 2 - 1, maxZ: dummy.position.z + d / 2 + 1
            });
          }
        }

        // Trees along the pavement make every block feel occupied without adding draw calls.
        for (let t = 0; t < 5; t++) {
          const angle = this.random() * Math.PI * 2;
          const radius = 68 + this.random() * 5;
          this.treeData.push({
            position: new THREE.Vector3(cx + Math.sin(angle) * radius, 0.15, cz + Math.cos(angle) * radius),
            scale: 0.72 + this.random() * 0.52, variation: this.random()
          });
        }
      }
    }

    const geometry = new THREE.BoxGeometry(1, 1, 1);
    transforms.forEach((list, palette) => {
      const mesh = new THREE.InstancedMesh(geometry, materials[palette], list.length);
      list.forEach((matrix, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, colors[palette][i]);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.group.add(mesh);
    });
  }

  private buildStreetFurniture() {
    const trunkGeometry = new THREE.CylinderGeometry(0.22, 0.34, 3.2, 6);
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x554638, roughness: 1 });
    const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, this.treeData.length);
    const crownGeometry = new THREE.IcosahedronGeometry(2.25, 1);
    const crownMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94 });
    this.foliage = new THREE.InstancedMesh(crownGeometry, crownMaterial, this.treeData.length);
    const dummy = new THREE.Object3D();
    this.treeData.forEach((tree, i) => {
      dummy.position.copy(tree.position).add(new THREE.Vector3(0, 1.6 * tree.scale, 0));
      dummy.scale.set(tree.scale, tree.scale, tree.scale);
      dummy.rotation.y = tree.variation * Math.PI * 2;
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.copy(tree.position).add(new THREE.Vector3(0, 4.3 * tree.scale, 0));
      dummy.scale.set(tree.scale, tree.scale * (0.9 + tree.variation * 0.25), tree.scale);
      dummy.updateMatrix();
      this.foliage!.setMatrixAt(i, dummy.matrix);
    });
    trunks.castShadow = true;
    this.foliage.castShadow = true;
    this.foliage.receiveShadow = true;
    this.group.add(trunks, this.foliage);

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3f4a4c, metalness: 0.75, roughness: 0.35 });
    const polePositions: THREE.Vector3[] = [];
    for (const coordinate of [-360, 0, 360]) {
      for (let p = -520; p <= 520; p += 90) {
        polePositions.push(new THREE.Vector3(coordinate + 14, 0, p));
        polePositions.push(new THREE.Vector3(p, 0, coordinate - 14));
      }
    }
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.075, 0.12, 7, 6), poleMat, polePositions.length);
    const bulbs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.65, 0.18, 0.35), this.lampMaterial, polePositions.length);
    polePositions.forEach((position, i) => {
      dummy.position.copy(position).add(new THREE.Vector3(0, 3.5, 0));
      dummy.scale.set(1, 1, 1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);
      dummy.position.copy(position).add(new THREE.Vector3(0, 6.9, 0));
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
    });
    poles.castShadow = true;
    this.group.add(poles, bulbs);
  }

  private buildDepot() {
    const depot = new THREE.Group();
    depot.position.set(-257, 0.2, -90);
    const concrete = new THREE.MeshStandardMaterial({ color: 0x747e7d, roughness: 0.92 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b2b2e, metalness: 0.4, roughness: 0.45 });
    const accent = new THREE.MeshStandardMaterial({ color: 0x58d7ad, emissive: 0x164f40, emissiveIntensity: 0.5 });
    const yard = box(105, 0.08, 110, concrete);
    yard.position.y = 0.04;
    yard.castShadow = false;
    depot.add(yard);
    const building = box(50, 10, 70, dark, 0.4);
    building.position.set(-20, 5, 0);
    depot.add(building);
    for (const z of [-23, 0, 23]) {
      const bay = box(0.18, 6.2, 15, new THREE.MeshStandardMaterial({ color: 0x0a1113, roughness: 0.8 }));
      bay.position.set(5.05, 3.2, z);
      depot.add(bay);
      const strip = box(0.2, 0.16, 14.5, accent);
      strip.position.set(5.18, 6.5, z);
      depot.add(strip);
    }
    const sign = planeLabel(textTexture('VOLT  /  СЕВЕРНОЕ ДЕПО', { width: 768, height: 96, background: '#132326', color: '#baf7df', fontSize: 44 }), 26, 3.25);
    sign.position.set(5.2, 8.1, 0);
    sign.rotation.y = Math.PI / 2;
    depot.add(sign);
    for (let i = 0; i < 3; i++) {
      if (!this.assets.bus.children.length) break;
      const bus = this.assets.bus.clone(true);
      const bounds = new THREE.Box3().setFromObject(bus);
      const size = bounds.getSize(new THREE.Vector3());
      const scale = 10 / Math.max(size.x, size.z, 0.1);
      bus.scale.multiplyScalar(scale);
      bus.position.set(18, 0.1, -30 + i * 29);
      bus.rotation.y = Math.PI;
      depot.add(bus);
    }
    this.group.add(depot);
  }

  setRoute(config: RouteConfig) {
    if (this.activeRoute) this.activeRoute.group.visible = false;
    let route = this.routeCache.get(config.id);
    if (!route) {
      const group = new THREE.Group();
      group.name = `Route ${config.number}`;
      const path = new RoutePath(config);
      const stops = this.buildRouteInfrastructure(group, config, path);
      mergeStaticMeshes(group);
      route = { group, path, stops };
      this.routeCache.set(config.id, route);
      this.group.add(group);
    }
    route.group.visible = true;
    route.stops.forEach((stop) => {
      stop.serviced = false;
      stop.marker.material.color.set(config.color);
      stop.marker.material.opacity = 0.7;
    });
    this.activeRoute = route;
    this.path = route.path;
    this.stops = route.stops;
  }

  private buildRouteInfrastructure(group: THREE.Group, config: RouteConfig, path: RoutePath) {
    const wireMaterial = new THREE.LineBasicMaterial({ color: 0x263236 });
    for (const offset of [-0.5, 0.5]) {
      const geometry = new THREE.BufferGeometry().setFromPoints(path.offsetPoints(offset, 5.62));
      const wire = new THREE.LineLoop(geometry, wireMaterial);
      group.add(wire);
    }
    const supportMat = new THREE.MeshStandardMaterial({ color: 0x465256, metalness: 0.72, roughness: 0.4 });
    const wireCrossMat = new THREE.MeshStandardMaterial({ color: 0x303c40, metalness: 0.8, roughness: 0.3 });
    for (let distance = 30; distance < path.length; distance += 72) {
      const { point, tangent } = path.atDistance(distance);
      const right = new THREE.Vector3(-tangent.z, 0, tangent.x);
      const poleBase = point.clone().addScaledVector(right, 10.5);
      const pole = cylinderBetween(poleBase, poleBase.clone().add(new THREE.Vector3(0, 7.2, 0)), 0.09, supportMat, 7);
      group.add(pole);
      const armEnd = point.clone().setY(6.15);
      const arm = cylinderBetween(poleBase.clone().setY(6.8), armEnd, 0.045, supportMat, 6);
      group.add(arm);
      const crossA = point.clone().addScaledVector(right, -1.25).setY(5.85);
      const crossB = point.clone().addScaledVector(right, 1.25).setY(5.85);
      group.add(cylinderBetween(crossA, crossB, 0.025, wireCrossMat, 5));
    }

    const stops: StopData[] = [];
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x253a3e, metalness: 0.65, roughness: 0.32 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x9fc3c5, transparent: true, opacity: 0.2, roughness: 0.25, depthWrite: false });
    const benchMat = new THREE.MeshStandardMaterial({ color: 0x58716d, roughness: 0.75 });
    for (let i = 0; i < config.stopCount; i++) {
      const distance = ((i + 0.55) / config.stopCount) * path.length;
      const { point, tangent } = path.atDistance(distance);
      const right = new THREE.Vector3(-tangent.z, 0, tangent.x);
      const waitingPosition = point.clone().addScaledVector(right, 8.8).setY(0.18);
      const stopGroup = new THREE.Group();
      stopGroup.position.copy(waitingPosition);
      // Local +X points away from the road: glass and bench belong behind waiting passengers.
      stopGroup.rotation.y = Math.atan2(-tangent.x, -tangent.z);

      const markerMaterial = new THREE.MeshBasicMaterial({ color: config.color, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
      const marker = new THREE.Mesh(new THREE.RingGeometry(5.2, 5.65, 40, 1, 0, Math.PI * 1.65), markerMaterial);
      marker.rotation.x = -Math.PI / 2;
      marker.rotation.z = Math.PI / 2;
      marker.position.copy(point).setY(0.055);
      group.add(marker);

      const roof = box(2.3, 0.16, 5.8, frameMat, 0.08);
      roof.position.set(1.25, 3.05, 0);
      stopGroup.add(roof);
      const backGlass = box(0.05, 2.65, 5.4, glassMat);
      backGlass.position.set(2.25, 1.65, 0);
      backGlass.castShadow = false;
      stopGroup.add(backGlass);
      for (const z of [-2.65, 2.65]) {
        const pole = box(0.11, 3, 0.11, frameMat, 0.02);
        pole.position.set(1.25, 1.5, z);
        stopGroup.add(pole);
      }
      const bench = box(0.55, 0.12, 3.5, benchMat, 0.04);
      bench.position.set(1.7, 0.72, 0);
      stopGroup.add(bench);
      const signPole = box(0.09, 3.4, 0.09, frameMat, 0.02);
      signPole.position.set(-0.4, 1.7, -3.25);
      stopGroup.add(signPole);
      const name = STOP_NAMES[(i + Number(config.number)) % STOP_NAMES.length];
      const sign = planeLabel(textTexture(config.number, { width: 160, height: 200, background: '#142629', color: config.color, fontSize: 82, subtext: 'ОСТАНОВКА' }), 0.85, 1.08);
      sign.position.set(-0.4, 3.15, -3.25);
      sign.rotation.y = -Math.PI / 2;
      stopGroup.add(sign);
      const nameSign = planeLabel(textTexture(name, { width: 512, height: 80, background: '#142629', color: '#e8fff8', fontSize: 31 }), 2.8, 0.44);
      nameSign.position.set(1.13, 2.73, 0);
      nameSign.rotation.y = -Math.PI / 2;
      stopGroup.add(nameSign);

      group.add(stopGroup);
      stops.push({ index: i, name, distance, position: point, waitingPosition, tangent, group: stopGroup, marker, waiting: 0, serviced: false });
    }
    return stops;
  }

  setSeason(season: Season) {
    this.season = season;
    const settings = {
      spring: { ground: 0x657b5e, sidewalk: 0xa7aaa4, leaves: [0x6f9e67, 0x85ac70, 0xc08f9d], fog: 0xaac5c2 },
      summer: { ground: 0x64765e, sidewalk: 0xa7aaa4, leaves: [0x47734d, 0x5b8756, 0x6b945c], fog: 0xa9c3c5 },
      autumn: { ground: 0x756e50, sidewalk: 0xa5a39b, leaves: [0xba703d, 0xd49a45, 0x8f803d], fog: 0xb7b4a4 },
      winter: { ground: 0xcbd2cf, sidewalk: 0xc4cecd, leaves: [0x76817b, 0x909b94, 0xb4bdb7], fog: 0xc4d0d3 }
    }[season];
    this.groundMaterial.color.set(settings.ground);
    this.sidewalkMaterial.color.set(settings.sidewalk);
    if (this.scene.fog instanceof THREE.FogExp2) this.scene.fog.color.set(settings.fog);
    if (this.foliage) {
      this.treeData.forEach((tree, i) => {
        const color = new THREE.Color(settings.leaves[Math.floor(tree.variation * settings.leaves.length)]);
        if (season === 'winter') color.multiplyScalar(0.9);
        this.foliage!.setColorAt(i, color);
      });
      if (this.foliage.instanceColor) this.foliage.instanceColor.needsUpdate = true;
    }
    this.roadMaterials.forEach((material) => {
      material.roughness = season === 'winter' ? 0.48 : 0.91;
      material.color.set(season === 'winter' ? 0xa7b1b3 : 0x8d9494);
    });
  }

  setWeather(weather: Weather) {
    this.weather = weather;
    this.precipitation.visible = weather !== 'clear';
    const material = this.precipitation.material as THREE.PointsMaterial;
    if (weather === 'rain') {
      material.color.set(0xaac8dd);
      material.size = 0.075;
      material.opacity = 0.55;
      this.scene.fog && ((this.scene.fog as THREE.FogExp2).density = 0.00105);
    } else if (weather === 'snow') {
      material.color.set(0xf2f7ff);
      material.size = 0.24;
      material.opacity = 0.85;
      this.scene.fog && ((this.scene.fog as THREE.FogExp2).density = 0.0012);
    } else {
      this.scene.fog && ((this.scene.fog as THREE.FogExp2).density = 0.00072);
    }
  }

  setTime(time: number) {
    this.time = time;
    const angle = ((time - 6) / 24) * Math.PI * 2;
    const daylight = clamp(Math.sin((time - 6) / 12 * Math.PI), 0, 1);
    const twilight = clamp(daylight * 2.5 + 0.08, 0.08, 1);
    this.sunOffset.set(Math.cos(angle) * 280, Math.max(12, Math.sin(angle) * 320), Math.sin(angle) * 180);
    this.sun.position.copy(this.sunOffset);
    this.sun.intensity = 0.08 + daylight * 3.4;
    this.sun.color.set(daylight < 0.25 ? 0xffb07a : 0xfff1d4);
    this.hemisphere.intensity = 0.25 + daylight * 1.9;
    this.scene.backgroundIntensity = 0.12 + daylight * 0.78;
    this.scene.environmentIntensity = 0.16 + daylight * 0.68;
    this.lampMaterial.emissiveIntensity = daylight < 0.25 ? 4 : 0.1;
    if (this.scene.fog instanceof THREE.FogExp2) {
      const color = new THREE.Color(this.season === 'winter' ? 0xc4d0d3 : 0xa9c3c5);
      color.multiplyScalar(0.2 + twilight * 0.8);
      this.scene.fog.color.copy(color);
    }
  }

  get grip() {
    let grip = this.season === 'winter' ? 0.72 : 1;
    if (this.weather === 'rain') grip *= 0.86;
    if (this.weather === 'snow') grip *= 0.67;
    return grip;
  }

  isRoad(position: THREE.Vector3) {
    return this.grid.some((coordinate) => Math.abs(position.x - coordinate) < this.roadWidth / 2)
      || this.grid.some((coordinate) => Math.abs(position.z - coordinate) < this.roadWidth / 2);
  }

  collides(position: THREE.Vector3, halfWidth = 1.5, halfLength = halfWidth, heading = 0) {
    if (vehicleOutsideBounds(position, heading, halfWidth, halfLength)) return true;
    return this.buildingColliders.some((collider) => vehicleIntersectsBox(position, heading, halfWidth, halfLength, collider));
  }

  private resetPrecipitationParticle(index: number, center: THREE.Vector3) {
    this.precipitationPositions[index * 3] = center.x + (this.random() - 0.5) * 90;
    this.precipitationPositions[index * 3 + 1] = this.random() * 35;
    this.precipitationPositions[index * 3 + 2] = center.z + (this.random() - 0.5) * 90;
  }

  update(dt: number, camera: THREE.Camera, focus: THREE.Vector3) {
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).add(this.sunOffset);
    this.sun.shadow.camera.position.copy(this.sun.position);
    if (this.precipitation.visible) {
      const speed = this.weather === 'rain' ? 28 : 2.4;
      for (let i = 0; i < this.precipitationPositions.length / 3; i++) {
        this.precipitationPositions[i * 3 + 1] -= speed * dt;
        if (this.weather === 'snow') this.precipitationPositions[i * 3] += Math.sin(i + performance.now() * 0.001) * dt * 0.5;
        if (this.precipitationPositions[i * 3 + 1] < 0 || Math.abs(this.precipitationPositions[i * 3] - focus.x) > 55 || Math.abs(this.precipitationPositions[i * 3 + 2] - focus.z) > 55) {
          this.resetPrecipitationParticle(i, focus);
          this.precipitationPositions[i * 3 + 1] = 25 + this.random() * 10;
        }
      }
      (this.precipitation.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      this.precipitation.position.y = 0;
    }
    this.stops.forEach((stop, i) => {
      const active = !stop.serviced;
      stop.marker.rotation.z += dt * (active ? 0.16 : 0.04);
      stop.marker.material.opacity = active ? 0.48 + Math.sin(performance.now() * 0.003 + i) * 0.18 : 0.12;
    });
    camera.updateMatrixWorld();
  }
}
