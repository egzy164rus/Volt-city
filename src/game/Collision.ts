export interface BoxCollider2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Point2D {
  x: number;
  z: number;
}

/** 2D separating-axis test for the trolleybus OBB against a building AABB. */
export function vehicleIntersectsBox(
  position: Point2D,
  heading: number,
  halfWidth: number,
  halfLength: number,
  box: BoxCollider2D
) {
  const forwardX = Math.sin(heading);
  const forwardZ = -Math.cos(heading);
  const rightX = Math.cos(heading);
  const rightZ = Math.sin(heading);
  const centerX = (box.minX + box.maxX) * 0.5;
  const centerZ = (box.minZ + box.maxZ) * 0.5;
  const boxHalfX = (box.maxX - box.minX) * 0.5;
  const boxHalfZ = (box.maxZ - box.minZ) * 0.5;
  const dx = position.x - centerX;
  const dz = position.z - centerZ;

  const projectedX = halfWidth * Math.abs(rightX) + halfLength * Math.abs(forwardX);
  if (Math.abs(dx) > boxHalfX + projectedX) return false;
  const projectedZ = halfWidth * Math.abs(rightZ) + halfLength * Math.abs(forwardZ);
  if (Math.abs(dz) > boxHalfZ + projectedZ) return false;

  const boxOnRight = boxHalfX * Math.abs(rightX) + boxHalfZ * Math.abs(rightZ);
  if (Math.abs(dx * rightX + dz * rightZ) > halfWidth + boxOnRight) return false;
  const boxOnForward = boxHalfX * Math.abs(forwardX) + boxHalfZ * Math.abs(forwardZ);
  if (Math.abs(dx * forwardX + dz * forwardZ) > halfLength + boxOnForward) return false;
  return true;
}

export function vehicleOutsideBounds(
  position: Point2D,
  heading: number,
  halfWidth: number,
  halfLength: number,
  bound = 620
) {
  const forwardX = Math.sin(heading);
  const forwardZ = -Math.cos(heading);
  const rightX = Math.cos(heading);
  const rightZ = Math.sin(heading);
  const extentX = halfWidth * Math.abs(rightX) + halfLength * Math.abs(forwardX);
  const extentZ = halfWidth * Math.abs(rightZ) + halfLength * Math.abs(forwardZ);
  return Math.abs(position.x) + extentX > bound || Math.abs(position.z) + extentZ > bound;
}
