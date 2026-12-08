import * as THREE from 'three';
import { ADDITION, Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { ModelInstance, Vec3 } from '../types/slicer';
import { getGeometry, normalizeGeometry } from './geometryUtils';

export interface CutAndKeyResult {
  bottom: { geometry: THREE.BufferGeometry; size: Vec3; volumeMm3: number; originalCenter: Vec3 };
  top: { geometry: THREE.BufferGeometry; size: Vec3; volumeMm3: number; originalCenter: Vec3 };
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
 * Finds the exact interior centroid and local span of the largest solid cross-section
 * intersecting the horizontal plane `Y = cutY`, so the alignment pin NEVER lands in empty air
 * on asymmetric or multi-limb meshes (like `legs.stl` or curved `body.stl`).
 */
function findCrossSectionPinCenter(
  geo: THREE.BufferGeometry,
  cutY: number,
  fallbackX: number,
  fallbackZ: number,
  fallbackSpan: number
): { x: number; z: number; localSpan: number } {
  const pos = geo.getAttribute('position');
  if (!pos || pos.count < 9) {
    return { x: fallbackX, z: fallbackZ, localSpan: fallbackSpan };
  }

  const crossPts: [number, number][] = [];
  const triCount = Math.floor(pos.count / 3);
  const stride = Math.max(1, Math.floor(triCount / 80_000));

  for (let t = 0; t < triCount; t += stride) {
    const i = t * 3;
    const y0 = pos.getY(i);
    const y1 = pos.getY(i + 1);
    const y2 = pos.getY(i + 2);
    const minY = Math.min(y0, y1, y2);
    const maxY = Math.max(y0, y1, y2);
    if (minY > cutY || maxY < cutY) continue;

    // Interpolate edges that cross Y = cutY
    const verts: [number, number, number][] = [
      [pos.getX(i), y0, pos.getZ(i)],
      [pos.getX(i + 1), y1, pos.getZ(i + 1)],
      [pos.getX(i + 2), y2, pos.getZ(i + 2)],
    ];
    for (let e = 0; e < 3; e++) {
      const a = verts[e];
      const b = verts[(e + 1) % 3];
      if ((a[1] <= cutY && b[1] >= cutY) || (b[1] <= cutY && a[1] >= cutY)) {
        const dy = b[1] - a[1];
        const frac = Math.abs(dy) > 1e-6 ? (cutY - a[1]) / dy : 0.5;
        crossPts.push([a[0] + (b[0] - a[0]) * frac, a[2] + (b[2] - a[2]) * frac]);
      }
    }
  }

  if (crossPts.length < 4) {
    return { x: fallbackX, z: fallbackZ, localSpan: fallbackSpan };
  }

  // Group cross-section points into coarse 6mm grid connected components to pick the LARGEST solid island
  // (e.g. if cutting across two legs, put the pin solidly inside the thicker leg instead of in the air between them!)
  const cell = 6.0;
  const buckets = new Map<string, [number, number][]>();
  for (const pt of crossPts) {
    const key = `${Math.floor(pt[0] / cell)},${Math.floor(pt[1] / cell)}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(pt);
  }

  const visited = new Set<string>();
  let bestCluster: [number, number][] = [];

  for (const key of buckets.keys()) {
    if (visited.has(key)) continue;
    const queue = [key];
    visited.add(key);
    const cluster: [number, number][] = [];

    while (queue.length > 0) {
      const cur = queue.pop()!;
      const pts = buckets.get(cur);
      if (pts) cluster.push(...pts);
      const [gx, gz] = cur.split(',').map(Number);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (dx === 0 && dz === 0) continue;
          const nk = `${gx + dx},${gz + dz}`;
          if (buckets.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            queue.push(nk);
          }
        }
      }
    }

    if (cluster.length > bestCluster.length) {
      bestCluster = cluster;
    }
  }

  let sx = 0;
  let sz = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const [px, pz] of bestCluster) {
    sx += px;
    sz += pz;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (pz < minZ) minZ = pz;
    if (pz > maxZ) maxZ = pz;
  }

  const cx = sx / bestCluster.length;
  const cz = sz / bestCluster.length;
  const localSpan = Math.min(maxX - minX, maxZ - minZ);
  return { x: cx, z: cz, localSpan: Math.max(1, localSpan) };
}

/**
 * Splits a model horizontally at `cutPercent` (15..85%) using CSG,
 * optionally adding a physical alignment pin (key) placed accurately inside the
 * real cross-section at `cutY` and a matching socket (+0.25mm resin clearance) on the top half!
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

  try {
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

    // Add physical alignment pin (key) + socket centered inside the ACTUAL cross-section at cutY!
    if (addAlignmentPin) {
      const pinPos = findCrossSectionPinCenter(
        working,
        cutY,
        center.x,
        center.z,
        Math.min(size.x, size.z)
      );
      if (pinPos.localSpan > 3.2) {
        const safePinR = Math.min(pinRadiusMm, pinPos.localSpan * 0.26);
        const safePinH = Math.min(pinHeightMm, size.y * 0.16);

        const pinGeo = cleanGeo(
          new THREE.CylinderGeometry(safePinR * 0.9, safePinR, safePinH * 1.4, 14)
        );
        pinGeo.translate(pinPos.x, cutY + safePinH * 0.3, pinPos.z);
        const pinBrush = new Brush(pinGeo);
        pinBrush.updateMatrixWorld();

        const socketGeo = cleanGeo(
          new THREE.CylinderGeometry(safePinR + 0.25, safePinR + 0.3, safePinH * 1.5 + 0.4, 14)
        );
        socketGeo.translate(pinPos.x, cutY + safePinH * 0.3, pinPos.z);
        const socketBrush = new Brush(socketGeo);
        socketBrush.updateMatrixWorld();

        bottomBrush = evaluator.evaluate(bottomBrush, pinBrush, ADDITION);
        topBrush = evaluator.evaluate(topBrush, socketBrush, SUBTRACTION);
      }
    }

    const bottomNorm = normalizeGeometry(cleanGeo(bottomBrush.geometry));
    const topNorm = normalizeGeometry(cleanGeo(topBrush.geometry));

    if (bottomNorm.volumeMm3 < 1 || topNorm.volumeMm3 < 1) return null;

    return {
      bottom: bottomNorm,
      top: topNorm,
    };
  } catch (err) {
    console.error('Cut & Key CSG failed:', err);
    return null;
  }
}
