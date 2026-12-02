import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

export interface GameAssets {
  asphalt: THREE.Texture;
  asphaltNormal: THREE.Texture;
  sky: THREE.DataTexture;
  bus: THREE.Group;
  people: THREE.Group[];
  seated: THREE.Group;
}

export class AssetManager {
  async load(onProgress: (progress: number, label: string) => void): Promise<GameAssets> {
    const textureLoader = new THREE.TextureLoader();
    const gltfLoader = new GLTFLoader();
    const tasks = [
      ['Асфальт и дорожные материалы', () => textureLoader.loadAsync('./assets/textures/asphalt.jpg')],
      ['Рельеф дорожного покрытия', () => textureLoader.loadAsync('./assets/textures/asphalt-normal.jpg')],
      ['Освещение и атмосфера', () => new HDRLoader().loadAsync('./assets/textures/city-sky.hdr')],
      ['Городской транспорт', () => gltfLoader.loadAsync('./assets/models/city-bus.glb')],
      ['Пассажиры', () => gltfLoader.loadAsync('./assets/models/passenger-male.glb')],
      ['Пассажиры и одежда', () => gltfLoader.loadAsync('./assets/models/passenger-female.glb')],
      ['Салон и посадка', () => gltfLoader.loadAsync('./assets/models/passenger-seated.glb')]
    ] as const;

    let complete = 0;
    const results = await Promise.all(tasks.map(async ([label, task]) => {
      try {
        const result = await task();
        complete++;
        onProgress(complete / tasks.length, label);
        return result;
      } catch (error) {
        console.warn(`Asset failed: ${label}`, error);
        complete++;
        onProgress(complete / tasks.length, `${label} — резервный материал`);
        return null;
      }
    }));

    const [asphaltResult, normalResult, skyResult, busResult, maleResult, femaleResult, seatedResult] = results as unknown as [
      THREE.Texture | null, THREE.Texture | null, THREE.DataTexture | null,
      GLTF | null, GLTF | null, GLTF | null, GLTF | null
    ];
    const asphalt = asphaltResult ?? this.fallbackTexture('#555b5d');
    asphalt.colorSpace = THREE.SRGBColorSpace;
    asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping;
    asphalt.anisotropy = 8;
    const asphaltNormal = normalResult ?? this.fallbackTexture('#8080ff');
    asphaltNormal.wrapS = asphaltNormal.wrapT = THREE.RepeatWrapping;
    asphaltNormal.anisotropy = 4;
    const sky = skyResult ?? new THREE.DataTexture(new Uint8Array([135, 180, 210, 255]), 1, 1);
    sky.mapping = THREE.EquirectangularReflectionMapping;

    return {
      asphalt,
      asphaltNormal,
      sky: sky as THREE.DataTexture,
      bus: (busResult?.scene ?? new THREE.Group()) as THREE.Group,
      people: [maleResult?.scene, femaleResult?.scene].filter(Boolean) as THREE.Group[],
      seated: (seatedResult?.scene ?? new THREE.Group()) as THREE.Group
    };
  }

  private fallbackTexture(color: string) {
    const data = new Uint8Array(4);
    const c = new THREE.Color(color);
    data[0] = c.r * 255; data[1] = c.g * 255; data[2] = c.b * 255; data[3] = 255;
    const texture = new THREE.DataTexture(data, 1, 1);
    texture.needsUpdate = true;
    return texture;
  }
}
