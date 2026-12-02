import * as THREE from 'three';
import type { RouteConfig } from '../data/config';

export interface NearestPathPoint {
  index: number;
  distance: number;
  progress: number;
  point: THREE.Vector3;
  tangent: THREE.Vector3;
}

export class RoutePath {
  readonly points: THREE.Vector3[] = [];
  readonly cumulative: number[] = [];
  readonly length: number;
  readonly closed = true;

  constructor(public config: RouteConfig, step = 3, reverse = false) {
    const { left: l, right: r, bottom: b, top: t } = config;
    const radius = Math.min(24, (r - l) / 5, (t - b) / 5);
    const raw: THREE.Vector3[] = [];
    const line = (x1: number, z1: number, x2: number, z2: number) => {
      const length = Math.hypot(x2 - x1, z2 - z1);
      const count = Math.max(2, Math.ceil(length / step));
      for (let i = 0; i < count; i++) {
        const f = i / count;
        raw.push(new THREE.Vector3(THREE.MathUtils.lerp(x1, x2, f), 0, THREE.MathUtils.lerp(z1, z2, f)));
      }
    };
    const arc = (cx: number, cz: number, start: number, end: number) => {
      const count = Math.ceil(Math.abs(end - start) * radius / step);
      for (let i = 0; i < count; i++) {
        const a = THREE.MathUtils.lerp(start, end, i / count);
        raw.push(new THREE.Vector3(cx + Math.cos(a) * radius, 0, cz + Math.sin(a) * radius));
      }
    };

    // Clockwise route: north on the western road, then right turns around the block.
    line(l, b + radius, l, t - radius);
    arc(l + radius, t - radius, Math.PI, Math.PI / 2);
    line(l + radius, t, r - radius, t);
    arc(r - radius, t - radius, Math.PI / 2, 0);
    line(r, t - radius, r, b + radius);
    arc(r - radius, b + radius, 0, -Math.PI / 2);
    line(r - radius, b, l + radius, b);
    arc(l + radius, b + radius, -Math.PI / 2, -Math.PI);
    if (reverse) raw.reverse();
    this.points.push(...raw);

    let total = 0;
    this.cumulative.push(0);
    for (let i = 0; i < this.points.length; i++) {
      const next = this.points[(i + 1) % this.points.length];
      total += this.points[i].distanceTo(next);
      this.cumulative.push(total);
    }
    this.length = total;
  }

  sampleAt(index: number) {
    const i = ((index % this.points.length) + this.points.length) % this.points.length;
    const next = (i + 1) % this.points.length;
    const point = this.points[i].clone();
    const tangent = this.points[next].clone().sub(point).normalize();
    return { point, tangent, progress: this.cumulative[i] };
  }

  atDistance(distance: number) {
    const d = ((distance % this.length) + this.length) % this.length;
    let low = 0;
    let high = this.points.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (this.cumulative[mid + 1] < d) low = mid + 1;
      else if (this.cumulative[mid] > d) high = mid - 1;
      else { low = mid; break; }
    }
    const i = Math.min(low, this.points.length - 1);
    const segmentLength = this.cumulative[i + 1] - this.cumulative[i];
    const f = segmentLength > 0 ? (d - this.cumulative[i]) / segmentLength : 0;
    const next = (i + 1) % this.points.length;
    const point = this.points[i].clone().lerp(this.points[next], f);
    const tangent = this.points[next].clone().sub(this.points[i]).normalize();
    return { point, tangent, index: i };
  }

  nearest(position: THREE.Vector3, hint = -1): NearestPathPoint {
    let bestIndex = 0;
    let bestDistanceSq = Infinity;
    let bestFraction = 0;
    const bestPoint = new THREE.Vector3();
    const bestTangent = new THREE.Vector3(0, 0, 1);
    const check = (i: number) => {
      const start = this.points[i];
      const end = this.points[(i + 1) % this.points.length];
      const dx = end.x - start.x;
      const dz = end.z - start.z;
      const lengthSq = dx * dx + dz * dz;
      const fraction = lengthSq > 0
        ? THREE.MathUtils.clamp(((position.x - start.x) * dx + (position.z - start.z) * dz) / lengthSq, 0, 1)
        : 0;
      const x = start.x + dx * fraction;
      const z = start.z + dz * fraction;
      const distanceSq = (position.x - x) ** 2 + (position.z - z) ** 2;
      if (distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        bestIndex = i;
        bestFraction = fraction;
        bestPoint.set(x, 0, z);
        bestTangent.set(dx, 0, dz).normalize();
      }
    };
    const searchAll = () => {
      bestDistanceSq = Infinity;
      for (let i = 0; i < this.points.length; i++) check(i);
    };
    if (hint >= 0) {
      // Search path segments, not sparse vertices: power contact stays stable between route samples.
      for (let offset = -35; offset <= 55; offset++) check((hint + offset + this.points.length) % this.points.length);
      if (bestDistanceSq > 2500) searchAll();
    } else searchAll();
    const segmentLength = this.cumulative[bestIndex + 1] - this.cumulative[bestIndex];
    return {
      index: bestIndex,
      distance: Math.sqrt(bestDistanceSq),
      progress: this.cumulative[bestIndex] + segmentLength * bestFraction,
      point: bestPoint.clone(),
      tangent: bestTangent.clone()
    };
  }

  nearestOffset(position: THREE.Vector3, offset: number, hint = -1, y = 0): NearestPathPoint {
    const nearest = this.nearest(position, hint);
    const right = new THREE.Vector3(-nearest.tangent.z, 0, nearest.tangent.x);
    nearest.point.addScaledVector(right, offset).setY(y);
    nearest.distance = Math.hypot(position.x - nearest.point.x, position.z - nearest.point.z);
    return nearest;
  }

  offsetPoints(offset: number, y = 0) {
    return this.points.map((point, i) => {
      const next = this.points[(i + 1) % this.points.length];
      const tangent = next.clone().sub(point).normalize();
      const right = new THREE.Vector3(-tangent.z, 0, tangent.x);
      return point.clone().addScaledVector(right, offset).setY(y);
    });
  }
}
