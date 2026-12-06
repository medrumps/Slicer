import * as THREE from 'three';
import { ADDITION, Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { ModelInstance, Vec3 } from '../types/slicer';
import { getGeometry, normalizeGeometry } from './geometryUtils';

export interface CutAndKeyResult {
  bottom: { geometry: THREE.BufferGeometry; size: Vec3; volumeMm3: number };
  top: { geometry: THREE.BufferGeometry; size: Vec3; volumeMm3: number };
}

function cleanGeo(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
  }
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
}

/**
 * Splits a model horizontally at `cutPercent` (15..85%) using CSG,
 * optionally adding a physical alignment pin (key) on the bottom half
 * and a matching socket (+0.25mm resin clearance) on the top half!
 */
export function cutModelWithKey(
  model: ModelInstance,
  cutPercent: number,
  addAlignmentPin = true,
  pinRadiusMm = 2.4,
  pinHeightMm = 4.0
): CutAndKeyResult | null {
  const baseGeo = getGeometry(model.geometryId);
  if (!baseGeo) return null;

  // Bake current rotation & scale into working geometry so the cut is cleanly horizontal
  const working = cleanGeo(baseGeo);
  const rotScale = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 0, 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...model.rotation)),
    new THREE.Vector3(...model.scale)
  );
  working.applyMatrix4(rotScale);
  working.computeBoundingBox();
  const bb = working.boundingBox!;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bb.getSize(size);
  bb.getCenter(center);

  const cutY = bb.min.y + (Math.max(15, Math.min(85, cutPercent)) / 100) * size.y;
  const boxSpan = Math.max(size.x, size.y, size.z) * 2.5 + 20;

  // Upper half-space box (from cutY upward) -> subtracting it leaves BOTTOM half
  const upperBoxGeo = cleanGeo(new THREE.BoxGeometry(boxSpan, boxSpan, boxSpan));
  upperBoxGeo.translate(center.x, cutY + boxSpan / 2, center.z);

  // Lower half-space box (from cutY downward) -> subtracting it leaves TOP half
  const lowerBoxGeo = cleanGeo(new THREE.BoxGeometry(boxSpan, boxSpan, boxSpan));
  lowerBoxGeo.translate(center.x, cutY - boxSpan / 2, center.z);

  const evaluator = new Evaluator();
  evaluator.useGroups = false;
  evaluator.attributes = ['position', 'normal'];

  const modelBrush = new Brush(working);
  modelBrush.updateMatrixWorld();

  const upperBrush = new Brush(upperBoxGeo);
  upperBrush.updateMatrixWorld();

  const lowerBrush = new Brush(lowerBoxGeo);
  lowerBrush.updateMatrixWorld();

  let bottomBrush = evaluator.evaluate(modelBrush, upperBrush, SUBTRACTION);
  let topBrush = evaluator.evaluate(modelBrush, lowerBrush, SUBTRACTION);

  // Add physical alignment pin (key) + socket with 0.25mm tolerance
  if (addAlignmentPin && Math.min(size.x, size.z) > pinRadiusMm * 3) {
    const safePinR = Math.min(pinRadiusMm, Math.min(size.x, size.z) * 0.22);
    const safePinH = Math.min(pinHeightMm, size.y * 0.18);

    const pinGeo = cleanGeo(new THREE.CylinderGeometry(safePinR * 0.92, safePinR, safePinH * 1.4, 16));
    pinGeo.translate(center.x, cutY + safePinH * 0.3, center.z);
    const pinBrush = new Brush(pinGeo);
    pinBrush.updateMatrixWorld();

    const socketGeo = cleanGeo(
      new THREE.CylinderGeometry(safePinR + 0.25, safePinR + 0.3, safePinH * 1.5 + 0.4, 16)
    );
    socketGeo.translate(center.x, cutY + safePinH * 0.3, center.z);
    const socketBrush = new Brush(socketGeo);
    socketBrush.updateMatrixWorld();

    bottomBrush = evaluator.evaluate(bottomBrush, pinBrush, ADDITION);
    topBrush = evaluator.evaluate(topBrush, socketBrush, SUBTRACTION);
  }

  const bottomNorm = normalizeGeometry(cleanGeo(bottomBrush.geometry));
  const topNorm = normalizeGeometry(cleanGeo(topBrush.geometry));

  if (bottomNorm.volumeMm3 < 1 || topNorm.volumeMm3 < 1) return null;

  return {
    bottom: bottomNorm,
    top: topNorm,
  };
}
