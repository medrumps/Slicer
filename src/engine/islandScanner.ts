import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { Plate, Vec3 } from '../types/slicer';
import { getGeometry } from './geometryUtils';

export interface DetectedIsland3D {
  id: string;
  modelId: string;
  modelName: string;
  point: Vec3;
  normal: Vec3;
  heightMm: number;
}

/**
 * Fast 3D topological + BVH prominence island scanner (inspired by ORA DragonFruit IslandScan).
 * Finds every floating local Y-minimum on the active plate that does NOT yet have a nearby support tip.
 */
export function scanPlateUnsupportedIslands(plate: Plate): DetectedIsland3D[] {
  const results: DetectedIsland3D[] = [];
  if (plate.models.length === 0) return results;

  const downDir = new THREE.Vector3(0, -1, 0);

  for (const model of plate.models) {
    const baseGeo = getGeometry(model.geometryId);
    if (!baseGeo) continue;

    const worldGeo = baseGeo.index ? baseGeo.toNonIndexed() : baseGeo.clone();
    const mat = new THREE.Matrix4().compose(
      new THREE.Vector3(...model.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...model.rotation)),
      new THREE.Vector3(...model.scale)
    );
    worldGeo.applyMatrix4(mat);
    worldGeo.computeVertexNormals();
    const bvh = new MeshBVH(worldGeo);

    const wMm = model.baseSize[0] * Math.abs(model.scale[0]);
    const hMm = model.baseSize[1] * Math.abs(model.scale[1]);
    const dMm = model.baseSize[2] * Math.abs(model.scale[2]);
    const maxDimMm = Math.max(wMm, hMm, dMm);
    const sizeScale = Math.max(0.58, Math.min(1.0, (maxDimMm - 18) / 72));

    const pos = worldGeo.getAttribute('position');
    const triCount = Math.floor(pos.count / 3);

    // Spatial vertex weld hash (0.12mm grid) for exact topological local Y-minima
    const cellInv = 1 / 0.12;
    const vertMap = new Map<string, number>();
    const vPosX: number[] = [];
    const vPosY: number[] = [];
    const vPosZ: number[] = [];
    const vNormX: number[] = [];
    const vNormY: number[] = [];
    const vNormZ: number[] = [];
    const hasLowerNb: number[] = [];

    const getVid = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
      const key = `${Math.round(x * cellInv)},${Math.round(y * cellInv)},${Math.round(z * cellInv)}`;
      const ex = vertMap.get(key);
      if (ex !== undefined) {
        vNormX[ex] += nx;
        vNormY[ex] += ny;
        vNormZ[ex] += nz;
        return ex;
      }
      const id = vPosX.length;
      vertMap.set(key, id);
      vPosX.push(x);
      vPosY.push(y);
      vPosZ.push(z);
      vNormX.push(nx);
      vNormY.push(ny);
      vNormZ.push(nz);
      hasLowerNb.push(0);
      return id;
    };

    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const nVec = new THREE.Vector3();

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      v0.fromBufferAttribute(pos, i0);
      v1.fromBufferAttribute(pos, i0 + 1);
      v2.fromBufferAttribute(pos, i0 + 2);
      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      nVec.crossVectors(e1, e2);
      if (nVec.lengthSq() < 1e-10) continue;
      nVec.normalize();

      const id0 = getVid(v0.x, v0.y, v0.z, nVec.x, nVec.y, nVec.z);
      const id1 = getVid(v1.x, v1.y, v1.z, nVec.x, nVec.y, nVec.z);
      const id2 = getVid(v2.x, v2.y, v2.z, nVec.x, nVec.y, nVec.z);

      const y0 = vPosY[id0];
      const y1 = vPosY[id1];
      const y2 = vPosY[id2];

      if (y0 > y1 + 0.015) hasLowerNb[id0] = 1;
      else if (y1 > y0 + 0.015) hasLowerNb[id1] = 1;
      if (y1 > y2 + 0.015) hasLowerNb[id1] = 1;
      else if (y2 > y1 + 0.015) hasLowerNb[id2] = 1;
      if (y2 > y0 + 0.015) hasLowerNb[id2] = 1;
      else if (y0 > y2 + 0.015) hasLowerNb[id0] = 1;
    }

    const probeR = Math.max(0.16, 0.35 * sizeScale);
    const clearDist = Math.max(0.65, 1.2 * sizeScale);
    const probeOffsets: [number, number][] = [
      [0, 0],
      [probeR, 0],
      [-probeR, 0],
      [0, probeR],
      [0, -probeR],
    ];

    const rawIslands: { point: THREE.Vector3; normal: THREE.Vector3 }[] = [];
    for (let vid = 0; vid < vPosX.length; vid++) {
      if (hasLowerNb[vid] !== 0) continue;
      if (vPosY[vid] < 0.65) continue;
      const nLen = Math.hypot(vNormX[vid], vNormY[vid], vNormZ[vid]) || 1;
      // Ignore near-vertical ZBrush cloth/muscle creases (only flag true downward-facing island tips!)
      if (vNormY[vid] / nLen > -0.35) continue;
      const pt = new THREE.Vector3(vPosX[vid], vPosY[vid], vPosZ[vid]);

      let clearCount = 0;
      let centerClear = false;
      for (let k = 0; k < probeOffsets.length; k++) {
        const [ox, oz] = probeOffsets[k];
        const hit = bvh.raycastFirst(
          new THREE.Ray(new THREE.Vector3(pt.x + ox, pt.y - 0.1, pt.z + oz), downDir),
          THREE.DoubleSide
        );
        if (!hit || hit.distance > clearDist) {
          clearCount++;
          if (k === 0) centerClear = true;
        }
      }
      if (centerClear && clearCount >= 4) {
        rawIslands.push({
          point: pt,
          normal: new THREE.Vector3(vNormX[vid] / nLen, vNormY[vid] / nLen, vNormZ[vid] / nLen),
        });
      }
    }

    // Deduplicate nearby island vertices
    const dedupSq = Math.pow(Math.max(0.95, 2.0 * sizeScale), 2);
    rawIslands.sort((a, b) => a.point.y - b.point.y);
    const kept: { point: THREE.Vector3; normal: THREE.Vector3 }[] = [];
    for (const isl of rawIslands) {
      if (!kept.some((k) => isl.point.distanceToSquared(k.point) < dedupSq)) {
        kept.push(isl);
      }
    }

    // Filter out islands that ALREADY have a support tip nearby
    const coveredDistSq = Math.pow(Math.max(1.2, 2.0 * sizeScale), 2);
    const modSupports = plate.supports.filter((s) => s.modelId === model.id);
    for (const isl of kept) {
      const alreadySupported = modSupports.some((s) => {
        const dx = s.contactPoint[0] - isl.point.x;
        const dy = s.contactPoint[1] - isl.point.y;
        const dz = s.contactPoint[2] - isl.point.z;
        return dx * dx + dy * dy + dz * dz <= coveredDistSq;
      });
      if (!alreadySupported) {
        results.push({
          id: `isl3d_${results.length + 1}`,
          modelId: model.id,
          modelName: model.name,
          point: [isl.point.x, isl.point.y, isl.point.z],
          normal: [isl.normal.x, isl.normal.y, isl.normal.z],
          heightMm: isl.point.y,
        });
      }
    }

    worldGeo.dispose();
  }

  results.sort((a, b) => a.heightMm - b.heightMm);
  return results;
}
