import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export const formatTime = (hours: number) => `${Math.floor(hours).toString().padStart(2, '0')}:${Math.floor((hours % 1) * 60).toString().padStart(2, '0')}`;

export function seededRandom(seed = 1234567) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

export function box(
  w: number, h: number, d: number,
  material: THREE.Material | THREE.Material[],
  radius = 0,
  segments = 2
) {
  const geometry = radius > 0
    ? new RoundedBoxGeometry(w, h, d, segments, Math.min(radius, w / 2, h / 2, d / 2))
    : new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function cylinderBetween(
  start: THREE.Vector3,
  end: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  radialSegments = 8
) {
  const direction = new THREE.Vector3().subVectors(end, start);
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, direction.length(), radialSegments),
    material
  );
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.castShadow = true;
  return mesh;
}

export function updateCylinderBetween(mesh: THREE.Mesh, start: THREE.Vector3, end: THREE.Vector3) {
  const direction = new THREE.Vector3().subVectors(end, start);
  const length = direction.length();
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.scale.set(1, length / (mesh.geometry as THREE.CylinderGeometry).parameters.height, 1);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
}

export function canvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, canvas, ctx };
}

export function textTexture(text: string, options: {
  width?: number; height?: number; background?: string; color?: string;
  fontSize?: number; fontWeight?: number; subtext?: string; align?: CanvasTextAlign;
} = {}) {
  const width = options.width ?? 512;
  const height = options.height ?? 128;
  return canvasTexture(width, height, (ctx, w, h) => {
    ctx.fillStyle = options.background ?? '#10191c';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = options.align ?? 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = options.color ?? '#e9fff8';
    ctx.font = `${options.fontWeight ?? 700} ${options.fontSize ?? 54}px Manrope, Arial, sans-serif`;
    const x = options.align === 'left' ? 22 : w / 2;
    ctx.fillText(text, x, options.subtext ? h * 0.4 : h / 2, w - 30);
    if (options.subtext) {
      ctx.fillStyle = '#9fb0b2';
      ctx.font = `500 ${Math.round((options.fontSize ?? 54) * 0.36)}px Manrope, Arial, sans-serif`;
      ctx.fillText(options.subtext, x, h * 0.76, w - 30);
    }
  }).texture;
}

export function planeLabel(texture: THREE.Texture, width: number, height: number) {
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, toneMapped: false });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
}

export function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Points) {
      child.geometry?.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((material) => {
        if (!material) return;
        // Shared textures are owned by the asset manager/world and intentionally retained.
        material.dispose();
      });
    }
  });
  object.removeFromParent();
}

export function mergeStaticMeshes(root: THREE.Object3D, directOnly = false, includeTransparent = false) {
  root.updateWorldMatrix(true, true);
  const inverseRoot = root.matrixWorld.clone().invert();
  const batches = new Map<string, { material: THREE.Material; meshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] }>();
  const candidates: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh || object instanceof THREE.SkinnedMesh) return;
    if (directOnly && object.parent !== root) return;
    const material = object.material;
    if (Array.isArray(material) || (material.transparent && !includeTransparent)) return;
    candidates.push(object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>);
  });
  for (const mesh of candidates) {
    const key = mesh.material.uuid;
    const batch = batches.get(key) ?? { material: mesh.material, meshes: [] };
    batch.meshes.push(mesh);
    batches.set(key, batch);
  }
  for (const batch of batches.values()) {
    if (batch.meshes.length < 2) continue;
    const geometries = batch.meshes.map((mesh) => {
      const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      const relative = inverseRoot.clone().multiply(mesh.matrixWorld);
      geometry.applyMatrix4(relative);
      return geometry;
    });
    const mergedGeometry = mergeGeometries(geometries, false);
    geometries.forEach((geometry) => geometry.dispose());
    if (!mergedGeometry) continue;
    const merged = new THREE.Mesh(mergedGeometry, batch.material);
    merged.castShadow = batch.meshes.some((mesh) => mesh.castShadow);
    merged.receiveShadow = batch.meshes.some((mesh) => mesh.receiveShadow);
    merged.name = `Merged ${batch.meshes.length} static parts`;
    batch.meshes.forEach((mesh) => mesh.removeFromParent());
    root.add(merged);
  }
}

export function normalizeModel(model: THREE.Object3D, targetHeight: number) {
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const scale = targetHeight / Math.max(size.y, 0.001);
  model.scale.multiplyScalar(scale);
  bounds.setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= bounds.min.y;
  return model;
}
