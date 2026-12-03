import * as THREE from 'three';

export interface StopAlignment {
  longitudinal: number;
  lateral: number;
  longitudinalError: number;
  lateralError: number;
  canBoard: boolean;
  bonus: number;
}

export function evaluateStopAlignment(
  busPosition: THREE.Vector3,
  stopPosition: THREE.Vector3,
  tangent: THREE.Vector3
): StopAlignment {
  const relative = busPosition.clone().sub(stopPosition);
  const right = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
  const direction = tangent.clone().setY(0).normalize();
  const longitudinal = relative.dot(direction);
  const lateral = relative.dot(right);
  const longitudinalError = Math.abs(longitudinal);
  const lateralError = Math.abs(lateral);
  const canBoard = longitudinalError <= 8.5 && lateralError <= 3.8;
  const bonus = longitudinalError <= 2.2 && lateralError <= 1.4
    ? 200
    : longitudinalError <= 5 && lateralError <= 2.5 ? 75 : 0;
  return { longitudinal, lateral, longitudinalError, lateralError, canBoard, bonus };
}
