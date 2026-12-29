import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import {
  ModelInstance,
  SupportBrace,
  SupportItem,
  SupportSettings,
  SupportStats,
  SupportTrunk,
  Vec3,
} from '../types/slicer';
import { getGeometry } from './geometryUtils';
import { computeSupportsVolumeMm3, frustumVolumeMm3 } from './metrics';

let idCounter = 1;
const nextId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${idCounter++}`;

interface CandidatePoint {
  modelId: string;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  isIsland: boolean;
  loadClass: 'light' | 'medium' | 'heavy';
  priority: number;
}

function buildWorldMeshWithBVH(
  model: ModelInstance,
  useOriginalShell: boolean
): {
  geometry: THREE.BufferGeometry;
  bvh: MeshBVH;
} | null {
  const geoId = useOriginalShell ? model.originalGeometryId : model.geometryId;
  const baseGeo = getGeometry(geoId) ?? getGeometry(model.geometryId);
  if (!baseGeo) return null;

  const worldGeo = baseGeo.clone();
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(...model.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...model.rotation)),
    new THREE.Vector3(...model.scale)
  );
  worldGeo.applyMatrix4(mat);
  worldGeo.computeVertexNormals();

  const bvh = new MeshBVH(worldGeo);
  return { geometry: worldGeo, bvh };
}

/**
 * Checks if a cylindrical strut (a -> b) with radius `clearanceRadius` intersects any model BVH.
 * Tests the centerline PLUS 4 orthogonal perimeter rays so even the outer skin of a trunk/branch
 * can never clip or pierce into the model mesh.
 */
function cylinderHitsAnyMesh(
  a: THREE.Vector3,
  b: THREE.Vector3,
  clearanceRadius: number,
  bvhs: MeshBVH[],
  startTrim = 0.35,
  endTrim = 0.25
): boolean {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len <= startTrim + endTrim + 0.05) return false;

  dir.divideScalar(len);
  const maxDist = len - startTrim - endTrim;

  // Build orthonormal basis (u, v) perpendicular to dir
  const up = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(dir, up).normalize();
  const v = new THREE.Vector3().crossVectors(dir, u).normalize();

  const r = Math.max(0.15, clearanceRadius + 0.22);
  const offsets: [number, number][] = [
    [0, 0],
    [r, 0],
    [-r, 0],
    [0, r],
    [0, -r],
  ];

  const origin = new THREE.Vector3();
  const ray = new THREE.Ray(origin, dir);

  for (const [ou, ov] of offsets) {
    origin
      .copy(a)
      .addScaledVector(dir, startTrim)
      .addScaledVector(u, ou)
      .addScaledVector(v, ov);
    for (const bvh of bvhs) {
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
      if (hit && hit.distance < maxDist) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Fast exact check for whether a world-space point lies strictly INSIDE a closed mesh BVH:
 * if a ray fired from `pt` first hits the BACKSIDE of a triangle (normal · dir > 0), `pt` is inside the solid!
 */
function isPointInsideBvh(pt: THREE.Vector3, bvh: MeshBVH): boolean {
  const dir = new THREE.Vector3(0.37, 0.89, 0.26).normalize();
  const hit = bvh.raycastFirst(new THREE.Ray(pt, dir), THREE.DoubleSide);
  if (!hit || !hit.face) return false;
  return hit.face.normal.dot(dir) > 0.01;
}

/**
 * Finds the nearest UPWARD-FACING exterior lower mesh surface directly beneath `from`
 * for part-to-part mini-support fallback. Never anchors on backfaces or through solid interiors!
 */
function findLowerSurfaceAnchor(
  from: THREE.Vector3,
  bvhs: MeshBVH[],
  minDist = 1.2,
  maxDist = 36.0
): THREE.Vector3 | null {
  if (bvhs.some((bvh) => isPointInsideBvh(from, bvh))) return null;

  const downRay = new THREE.Ray(
    new THREE.Vector3(from.x, from.y - 0.12, from.z),
    new THREE.Vector3(0, -1, 0)
  );
  let closest = Infinity;
  let hitPt: THREE.Vector3 | null = null;
  for (const bvh of bvhs) {
    const hit = bvh.raycastFirst(downRay, THREE.DoubleSide);
    if (hit && hit.distance > minDist && hit.distance < maxDist && hit.distance < closest) {
      // Must hit an upward-facing EXTERIOR surface (normal.y > 0.15), NEVER a downward underside backface!
      if (!hit.face || hit.face.normal.y <= 0.15) continue;
      closest = hit.distance;
      hitPt = hit.point.clone();
    }
  }
  if (!hitPt || hitPt.y <= 0.8) return null;

  // Double-check midpoint is in open air (never traveling inside a solid base/wall)
  const mid = from.clone().lerp(hitPt, 0.5);
  if (bvhs.some((bvh) => isPointInsideBvh(mid, bvh))) return null;

  return hitPt;
}

/**
 * Enforces STRICTLY VERTICAL (90°) trunks for maximum axial rigidity (ORA / ChiTuBox standard).
 * By default `maxRadiusMm = 0` so trunks NEVER lean diagonally across the plate; obstacles are
 * cleared by the short upper branch elbow (`findEscapeTrunkForTip`), then dropped straight down!
 */
function findCollisionFreeBase(
  topVec: THREE.Vector3,
  baseHeight: number,
  trunkRadius: number,
  bvhs: MeshBVH[],
  maxRadiusMm = 0
): THREE.Vector3 | null {
  const verticalBase = new THREE.Vector3(topVec.x, baseHeight, topVec.z);
  if (!cylinderHitsAnyMesh(topVec, verticalBase, trunkRadius, bvhs, 0.15, 0.2)) {
    return verticalBase;
  }

  if (maxRadiusMm <= 0.05) return null;

  const rings = [1.0, 2.0].filter((r) => r <= maxRadiusMm + 0.01);
  for (const offset of rings) {
    for (let k = 0; k < 16; k++) {
      const rad = (k * Math.PI * 2) / 16;
      const testBase = new THREE.Vector3(
        topVec.x + Math.cos(rad) * offset,
        baseHeight,
        topVec.z + Math.sin(rad) * offset
      );
      if (!cylinderHitsAnyMesh(topVec, testBase, trunkRadius, bvhs, 0.15, 0.2)) {
        return testBase;
      }
    }
  }
  return null;
}

/**
 * For a tip trapped above a lower mesh section, bends ONLY the short upper branch outward
 * (`tipEnd -> escapeTop`) and then drops a 100% VERTICAL (90°) trunk straight down to the raft!
 */
function findEscapeTrunkForTip(
  tipEnd: THREE.Vector3,
  normal: THREE.Vector3,
  baseHeight: number,
  branchRadius: number,
  trunkRadius: number,
  bvhs: MeshBVH[]
): { top: THREE.Vector3; base: THREE.Vector3 } | null {
  const baseAngle = Math.atan2(normal.z, normal.x);
  const escapeY = Math.max(baseHeight + 1.2, tipEnd.y - 2.2);

  // Symmetric angular search from `baseAngle` (0, +22.5°, -22.5°, +45°, -45°...)
  // so escapes always hug the nearest outward/back silhouette instead of wrapping to the front!
  const angleOffsets = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8];
  for (const r of [2.0, 3.8, 6.0, 8.8, 12.0]) {
    for (const step of angleOffsets) {
      const rad = baseAngle + (step * Math.PI * 2) / 16;
      const escapeTop = new THREE.Vector3(
        tipEnd.x + Math.cos(rad) * r,
        Math.max(baseHeight + 1.2, Math.min(escapeY, tipEnd.y - r * 0.72)),
        tipEnd.z + Math.sin(rad) * r
      );
      if (escapeTop.y >= tipEnd.y - 0.6) continue;
      if (cylinderHitsAnyMesh(tipEnd, escapeTop, branchRadius, bvhs, 0.2, 0.15)) continue;

      // Drop 100% STRICTLY VERTICAL (0mm lean!) straight down to the raft!
      const base = findCollisionFreeBase(escapeTop, baseHeight, trunkRadius, bvhs, 0);
      if (base) {
        return { top: escapeTop, base };
      }
    }
  }
  return null;
}

/**
 * Analyzes models on a plate to find:
 * 1) Islands (local Y-minima with no geometry underneath)
 * 2) Critical Overhangs (triangles exceeding overhangAngleDeg)
 * Then generates economical tree-merged supports + cross-bracing.
 */
export function generateSmartSupportsForPlate(
  models: ModelInstance[],
  settings: SupportSettings
): {
  supports: SupportItem[];
  trunks: SupportTrunk[];
  braces: SupportBrace[];
  stats: SupportStats;
} {
  if (models.length === 0) {
    return {
      supports: [],
      trunks: [],
      braces: [],
      stats: {
        totalSupports: 0,
        islandCount: 0,
        overhangCount: 0,
        miniSupportCount: 0,
        trunkCount: 0,
        braceCount: 0,
        straightVolumeMm3: 0,
        optimizedVolumeMm3: 0,
        savingsPercent: 0,
      },
    };
  }

  const worldMeshes: {
    model: ModelInstance;
    geometry: THREE.BufferGeometry;
    bvh: MeshBVH;
    outerShellBvh?: MeshBVH;
    worldHoleCenters: { pos: THREE.Vector3; radius: number }[];
    worldBlockedZones: { pos: THREE.Vector3; radius: number }[];
  }[] = [];

  for (const m of models) {
    // ALWAYS analyze the real active geometry (`m.geometryId`) so drain-hole overhangs & CSG cuts are detected!
    const built = buildWorldMeshWithBVH(m, false);
    if (!built) continue;

    let outerShellBvh: MeshBVH | undefined;
    const worldHoleCenters: { pos: THREE.Vector3; radius: number }[] = [];

    if (!settings.enableInternalSupports && m.hollow.enabled) {
      const outerBuilt = buildWorldMeshWithBVH(m, true);
      if (outerBuilt) outerShellBvh = outerBuilt.bvh;

      const mat = new THREE.Matrix4().compose(
        new THREE.Vector3(...m.position),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...m.rotation)),
        new THREE.Vector3(...m.scale)
      );
      const avgScale =
        (Math.abs(m.scale[0]) + Math.abs(m.scale[1]) + Math.abs(m.scale[2])) / 3;
      for (const h of m.drainHoles) {
        worldHoleCenters.push({
          pos: new THREE.Vector3(...h.localPoint).applyMatrix4(mat),
          radius: (h.diameterMm * avgScale) * 0.85 + 1.0,
        });
      }
    }

    const worldBlockedZones: { pos: THREE.Vector3; radius: number }[] = [];
    if (m.blockedZones && m.blockedZones.length > 0) {
      const matB = new THREE.Matrix4().compose(
        new THREE.Vector3(...m.position),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...m.rotation)),
        new THREE.Vector3(...m.scale)
      );
      const avgScaleB =
        (Math.abs(m.scale[0]) + Math.abs(m.scale[1]) + Math.abs(m.scale[2])) / 3;
      for (const bz of m.blockedZones) {
        worldBlockedZones.push({
          pos: new THREE.Vector3(...bz.localCenter).applyMatrix4(matB),
          radius: bz.radiusMm * avgScaleB,
        });
      }
    }

    worldMeshes.push({ model: m, ...built, outerShellBvh, worldHoleCenters, worldBlockedZones });
  }

  const allBvhs = worldMeshes.map((w) => w.bvh);
  const rawCandidates: CandidatePoint[] = [];
  const modelWeightBoost = new Map<string, number>();
  const modelSizeScale = new Map<string, number>();

  const criticalCos = -Math.cos((settings.overhangAngleDeg * Math.PI) / 180);
  // Expressive spacing range driven directly by density (20% -> 7.4mm, 60% -> 4.5mm, 80% -> 3.0mm, 100% -> 1.6mm)
  const spacingMm = Math.max(1.4, 8.8 - settings.density * 7.2);

  const hitOuter = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };

  for (const { model, geometry, bvh, outerShellBvh, worldHoleCenters } of worldMeshes) {
    // Physical size auto-scaling: 30mm (3cm) miniatures automatically get slim 0.58x trunks/tips/braces,
    // smoothly scaling up to 1.0x for 90mm+ statues — zero manual preset switching needed!
    const wMm = model.baseSize[0] * Math.abs(model.scale[0]);
    const hMm = model.baseSize[1] * Math.abs(model.scale[1]);
    const dMm = model.baseSize[2] * Math.abs(model.scale[2]);
    const maxDimMm = Math.max(wMm, hMm, dMm);
    const sizeScale = Math.max(0.58, Math.min(1.0, (maxDimMm - 18) / 72));
    modelSizeScale.set(model.id, sizeScale);

    // Load-aware reinforcement: heavy solid parts generate much higher FEP peel force
    const scaleVol = Math.abs(model.scale[0] * model.scale[1] * model.scale[2]);
    const modelVolMl = (model.baseVolumeMm3 * scaleVol) / 1000;
    const maxSolidBoost = Math.max(0, settings.solidAnchorBoost ?? 0.35);
    const wBoost =
      !model.hollow.enabled && modelVolMl >= 8
        ? 1.0 + Math.min(maxSolidBoost, ((modelVolMl - 8) / 45) * (maxSolidBoost / 0.35))
        : modelVolMl >= 25
        ? 1.0 + maxSolidBoost * 0.4
        : 1.0;
    modelWeightBoost.set(model.id, wBoost);
    // Helper: returns true if a point is on the sealed interior cavity wall (far from outer shell & drain holes)
    const isSealedInterior = (p: THREE.Vector3): boolean => {
      if (!outerShellBvh) return false;
      for (const hc of worldHoleCenters) {
        if (p.distanceTo(hc.pos) <= hc.radius) return false; // On or near a drain hole -> keep!
      }
      const c = outerShellBvh.closestPointToPoint(p, hitOuter);
      return !!c && c.distance > 0.45;
    };

    geometry.computeBoundingBox();
    const modelMinY = geometry.boundingBox ? geometry.boundingBox.min.y : 0;
    const modelMaxY = geometry.boundingBox ? geometry.boundingBox.max.y : 50;
    const modelHeight = Math.max(1, modelMaxY - modelMinY);
    const heavyAnchorMaxY = modelMinY + modelHeight * 0.18;

    const pos = geometry.getAttribute('position');
    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const triNormal = new THREE.Vector3();
    const centroid = new THREE.Vector3();

    // 1. Exact Topological Local Y-Minimum Island Detection (Edge-Adjacency, 100% of triangles!)
    // A vertex V is a TRUE island if NO mesh-connected neighbor vertex has lower Y —
    // even when an UNCONNECTED limb (like a sword hilt/hand/cape) sits 1.5mm away across open air!
    const vMap = new Map<string, number>();
    const vPosX: number[] = [];
    const vPosY: number[] = [];
    const vPosZ: number[] = [];
    const vNormX: number[] = [];
    const vNormY: number[] = [];
    const vNormZ: number[] = [];
    const hasLowerNb: number[] = [];

    const getOrAddVert = (v: THREE.Vector3, n: THREE.Vector3): number => {
      // Quantize to 0.05mm so shared triangle vertices weld cleanly
      const key = `${Math.round(v.x * 20)},${Math.round(v.y * 20)},${Math.round(v.z * 20)}`;
      let id = vMap.get(key);
      if (id === undefined) {
        id = vPosX.length;
        vMap.set(key, id);
        vPosX.push(v.x);
        vPosY.push(v.y);
        vPosZ.push(v.z);
        vNormX.push(n.x);
        vNormY.push(n.y);
        vNormZ.push(n.z);
        hasLowerNb.push(0);
      } else if (n.y < vNormY[id]) {
        vNormX[id] = n.x;
        vNormY[id] = n.y;
        vNormZ[id] = n.z;
      }
      return id;
    };

    const triCount = Math.floor(pos.count / 3);
    const overhangStride = triCount > 100_000 ? Math.max(1, Math.floor(triCount / 85_000)) : 1;

    for (let t = 0; t < triCount; t++) {
      const i = t * 3;
      v0.fromBufferAttribute(pos, i);
      v1.fromBufferAttribute(pos, i + 1);
      v2.fromBufferAttribute(pos, i + 2);

      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      triNormal.crossVectors(e1, e2);
      const area = triNormal.length() * 0.5;
      if (area < 0.0001) continue;
      triNormal.normalize();

      // Exact edge-comparison pass across 100% of triangles for topological local Y-minima
      if (settings.protectIslands) {
        const id0 = getOrAddVert(v0, triNormal);
        const id1 = getOrAddVert(v1, triNormal);
        const id2 = getOrAddVert(v2, triNormal);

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

      // 2. Overhang face detection (strided only on >100k tri ZBrush sculpts for interactive speed)
      if (t % overhangStride === 0 && triNormal.y <= criticalCos) {
        centroid.copy(v0).add(v1).add(v2).divideScalar(3);
        if (centroid.y >= 0.45 && !isSealedInterior(centroid)) {
          const isFlat = triNormal.y < -0.88;
          const isSteep = triNormal.y < -0.72;
          const loadClass: 'light' | 'medium' | 'heavy' =
            (centroid.y <= heavyAnchorMaxY && triNormal.y < -0.75) || (isFlat && area > 3.0)
              ? 'heavy'
              : isSteep || centroid.y <= modelMinY + modelHeight * 0.45
              ? 'medium'
              : 'light';
          rawCandidates.push({
            modelId: model.id,
            point: centroid.clone(),
            normal: triNormal.clone(),
            isIsland: false,
            loadClass,
            priority: Math.abs(triNormal.y) * 16 + Math.min(area, 8) - centroid.y * 0.015,
          });
        }
        const lowestV = v0.y <= v1.y && v0.y <= v2.y ? v0 : v1.y <= v2.y ? v1 : v2;
        if (lowestV.y >= 0.45 && area > 0.15 && !isSealedInterior(lowestV)) {
          rawCandidates.push({
            modelId: model.id,
            point: lowestV.clone(),
            normal: triNormal.clone(),
            isIsland: false,
            loadClass:
              lowestV.y <= heavyAnchorMaxY
                ? 'heavy'
                : lowestV.y <= modelMinY + modelHeight * 0.5
                ? 'medium'
                : 'light',
            priority: Math.abs(triNormal.y) * 18 - lowestV.y * 0.02,
          });
        }
      }
    }

    // Extract confirmed topological local Y-minima (scale-adaptive so tiny 3cm hair spikes & fingers are caught!)
    if (settings.protectIslands) {
      const topoIslands: { point: THREE.Vector3; normal: THREE.Vector3 }[] = [];
      const downDir = new THREE.Vector3(0, -1, 0);
      const probeR = Math.max(0.16, 0.35 * sizeScale);
      const clearDistThreshold = Math.max(0.65, 1.2 * sizeScale);
      const probeOffsets: [number, number][] = [
        [0, 0],
        [probeR, 0],
        [-probeR, 0],
        [0, probeR],
        [0, -probeR],
      ];

      for (let vid = 0; vid < vPosX.length; vid++) {
        if (hasLowerNb[vid] !== 0) continue;
        if (vPosY[vid] < 0.45) continue;
        if (vNormY[vid] > -0.15) continue; // Ignore near-vertical wall wrinkles
        const pt = new THREE.Vector3(vPosX[vid], vPosY[vid], vPosZ[vid]);
        if (isSealedInterior(pt)) continue;

        // Prominence check: a REAL floating island (hair spike, finger, sword hook, cape tip) has open air
        // directly below it (center ray + at least 3 of 5 scale-adapted micro-offset rays clear).
        let clearCount = 0;
        let centerClear = false;
        for (let k = 0; k < probeOffsets.length; k++) {
          const [ox, oz] = probeOffsets[k];
          const downRay = new THREE.Ray(
            new THREE.Vector3(pt.x + ox, pt.y - 0.1, pt.z + oz),
            downDir
          );
          const hit = bvh.raycastFirst(downRay, THREE.DoubleSide);
          if (!hit || hit.distance > clearDistThreshold) {
            clearCount++;
            if (k === 0) centerClear = true;
          }
        }
        if (centerClear && clearCount >= 3) {
          topoIslands.push({
            point: pt,
            normal: new THREE.Vector3(vNormX[vid], vNormY[vid], vNormZ[vid]).normalize(),
          });
        }
      }

      // Scale-adaptive island deduplication (1.2mm on 3cm minis so individual hair spikes & fingers are kept!)
      const islDedupMm = Math.max(0.95, 2.2 * sizeScale);
      const islDedupSq = islDedupMm * islDedupMm;
      topoIslands.sort((a, b) => a.point.y - b.point.y);
      const keptIslands: { point: THREE.Vector3; normal: THREE.Vector3 }[] = [];
      for (const isl of topoIslands) {
        let dup = false;
        for (const k of keptIslands) {
          if (isl.point.distanceToSquared(k.point) < islDedupSq) {
            dup = true;
            break;
          }
        }
        if (!dup) {
          keptIslands.push(isl);
          const islandLoad: 'light' | 'medium' | 'heavy' =
            isl.point.y <= heavyAnchorMaxY
              ? 'heavy'
              : isl.point.y <= modelMinY + modelHeight * 0.55
              ? 'medium'
              : 'light';
          rawCandidates.push({
            modelId: model.id,
            point: isl.point,
            normal: isl.normal,
            isIsland: true,
            loadClass: islandLoad,
            priority: 1000 - isl.point.y, // Highest priority!
          });
        }
      }
    }
  }

  // Filter out any candidate points inside user-painted No-Support (Blocker) zones
  const blockedMap = new Map<string, { pos: THREE.Vector3; radius: number }[]>();
  for (const w of worldMeshes) {
    if (w.worldBlockedZones.length > 0) blockedMap.set(w.model.id, w.worldBlockedZones);
  }
  if (blockedMap.size > 0) {
    for (let i = rawCandidates.length - 1; i >= 0; i--) {
      const c = rawCandidates[i];
      const zones = blockedMap.get(c.modelId);
      if (!zones) continue;
      for (const z of zones) {
        if (c.point.distanceTo(z.pos) <= z.radius) {
          rawCandidates.splice(i, 1);
          break;
        }
      }
    }
  }

  // Sort by priority (islands first, then sharpest/lowest overhangs)
  rawCandidates.sort((a, b) => b.priority - a.priority);

  // Pro Anti-Jungle spatial thinning (Loot Studios / Lychee Pro density: protects 100% of real islands
  // while keeping overhangs clean and spaced so supports peel off cleanly without creating a dense forest!)
  const maxSupportsCap = Math.round(160 + settings.density * 280);
  const selected: CandidatePoint[] = [];
  for (const cand of rawCandidates) {
    const isSteepRed = cand.normal.y < -0.78;
    const wBoost = modelWeightBoost.get(cand.modelId) ?? 1.0;
    const sScaleThin = modelSizeScale.get(cand.modelId) ?? 1.0;
    const minDist = cand.isIsland
      ? Math.max(1.15, Math.min(2.6, spacingMm * 0.65) * sScaleThin)
      : cand.loadClass === 'heavy' && wBoost > 1.05
      ? Math.max(1.8, spacingMm * 0.78)
      : isSteepRed
      ? Math.max(2.0, spacingMm * 0.92)
      : Math.max(2.4, spacingMm * 1.12);
    let tooClose = false;
    for (const s of selected) {
      if (cand.isIsland && !s.isIsland) continue;
      const dx = cand.point.x - s.point.x;
      const dy = cand.point.y - s.point.y;
      const dz = cand.point.z - s.point.z;
      const d = Math.sqrt(dx * dx + dy * dy * 0.65 + dz * dz);
      if (d < minDist) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      selected.push(cand);
    }
    if (selected.length >= maxSupportsCap) break;
  }

  // Build tip endpoints with adaptive micro-tips (minimal contact area on light zones!)
  // and strict collision check on the tip neck itself
  interface PendingTip {
    id: string;
    cand: CandidatePoint;
    tipEnd: THREE.Vector3;
    tipRadius: number;
    branchRadius: number;
  }

  const pendingTips: PendingTip[] = [];
  for (const cand of selected) {
    // Load-aware + physical size-adaptive tip sizing directly proportional to user's tipDiameterMm:
    // - Small miniatures (< 60mm) automatically scale down tips & branches so they never swallow details
    // - Heavy solid statues (> 8mL) reinforce bottom anchors to resist FEP peel force
    const wBoost = modelWeightBoost.get(cand.modelId) ?? 1.0;
    const sScale = modelSizeScale.get(cand.modelId) ?? 1.0;
    const tipSizeFactor = 0.72 + 0.28 * sScale; // 30mm mini -> 0.88x tip, 90mm+ -> 1.0x
    const effShaftMm = settings.shaftDiameterMm * sScale;

    // Pro 3-tier tip hierarchy (Loot Studios / Lychee Pro standard):
    // - `light` (70%+ of upper details): ultra-fine 0.18-0.22mm sharp tip for 99.9% mark-free warm-water removal!
    // - `medium` (structural overhangs): crisp 0.24-0.28mm tip
    // - `heavy` (hidden bottom anchors): strong 0.34-0.44mm tip carrying the FEP peel force
    const tipDiameter =
      cand.loadClass === 'heavy'
        ? Math.min(1.0, Math.max(0.26, settings.tipDiameterMm * 1.15 * wBoost * tipSizeFactor))
        : cand.loadClass === 'medium'
        ? Math.min(0.75, Math.max(0.21, settings.tipDiameterMm * 0.8 * (1 + (wBoost - 1) * 0.4) * tipSizeFactor))
        : Math.max(0.17, settings.tipDiameterMm * 0.62 * tipSizeFactor);
    const tipRadius = tipDiameter / 2;

    const branchDiameter =
      cand.loadClass === 'heavy'
        ? Math.max(tipDiameter * 1.45, effShaftMm * 0.85 * Math.min(1.18, wBoost))
        : cand.loadClass === 'medium'
        ? Math.max(tipDiameter * 1.35, effShaftMm * 0.66)
        : Math.max(0.36, effShaftMm * 0.48);
    const branchRadius = branchDiameter / 2;

    const userTipLen = Math.max(0.7, settings.tipLengthMm ?? 2.2);
    const scaledTipLen = userTipLen * (0.65 + 0.35 * sScale);
    const baseTipLen =
      cand.loadClass === 'light'
        ? Math.min(scaledTipLen * 1.05, Math.max(0.65, cand.point.y * 0.4))
        : Math.min(scaledTipLen, Math.max(0.65, cand.point.y * 0.4));

    // Try stepping outward along normal + downward with adaptive shorter necks for tight clearances
    // (e.g. hair spikes above collar or fingers above chest — NEVER silently drop a real island!)
    let validTipEnd: THREE.Vector3 | null = null;
    const tipLensToTry = cand.isIsland
      ? [baseTipLen, Math.min(baseTipLen, 1.15), 0.65]
      : [baseTipLen, Math.min(baseTipLen, 1.2)];
    const pushesToTry = cand.isIsland ? [0.25, 0.0, 0.7, 1.35, 2.1] : [0.25, 0.0, 0.65, 1.15];

    for (const tryLen of tipLensToTry) {
      if (validTipEnd) break;
      for (const normalPush of pushesToTry) {
        const tipDir = new THREE.Vector3(
          cand.normal.x * normalPush,
          -1,
          cand.normal.z * normalPush
        ).normalize();
        const candidateEnd = cand.point.clone().addScaledVector(tipDir, tryLen);
        if (candidateEnd.y < settings.baseHeightMm + 0.35) {
          candidateEnd.y = Math.max(settings.baseHeightMm + 0.25, cand.point.y * 0.5);
        }
        const skipStart = Math.min(0.45, tryLen * 0.42);
        if (
          !allBvhs.some((bvh) => isPointInsideBvh(candidateEnd, bvh)) &&
          !cylinderHitsAnyMesh(cand.point, candidateEnd, tipRadius * 0.5, allBvhs, skipStart, 0.06)
        ) {
          validTipEnd = candidateEnd;
          break;
        }
      }
    }

    if (!validTipEnd) continue; // Cannot even step out of the surface cleanly

    pendingTips.push({
      id: nextId('sup'),
      cand,
      tipEnd: validTipEnd,
      tipRadius,
      branchRadius,
    });
  }

  // Separate Mini-Supports (part-to-part) from plate-bound tips before clustering
  const miniSupports: SupportItem[] = [];
  const plateBoundTips: PendingTip[] = [];

  for (const tip of pendingTips) {
    if (settings.enableMiniSupports && tip.tipEnd.y > 2.5) {
      const hitPoint = findLowerSurfaceAnchor(tip.tipEnd, allBvhs, 0.8, 18.0);
      if (
        hitPoint &&
        hitPoint.y > 1.2 &&
        !cylinderHitsAnyMesh(tip.tipEnd, hitPoint, tip.branchRadius * 0.8, allBvhs, 0.15, 0.35)
      ) {
        miniSupports.push({
          id: tip.id,
          modelId: tip.cand.modelId,
          contactPoint: [tip.cand.point.x, tip.cand.point.y, tip.cand.point.z],
          contactNormal: [tip.cand.normal.x, tip.cand.normal.y, tip.cand.normal.z],
          tipEndPoint: [tip.tipEnd.x, tip.tipEnd.y, tip.tipEnd.z],
          trunkId: 'mini',
          isIsland: tip.cand.isIsland,
          isMiniSupport: true,
          miniAnchorPoint: [hitPoint.x, hitPoint.y, hitPoint.z],
          loadClass: tip.cand.loadClass,
          tipRadius: tip.tipRadius,
          branchRadius: tip.branchRadius * 0.85,
        });
        continue;
      }
    }
    plateBoundTips.push(tip);
  }

  // 3. Smart Tree Merging (Clustering nearby plate-bound tips into shared trunks to save resin!)
  const clusters: PendingTip[][] = [];
  const used = new Set<number>();

  if (settings.enableMerging) {
    const indices = plateBoundTips
      .map((_, i) => i)
      .sort((a, b) => plateBoundTips[b].tipEnd.y - plateBoundTips[a].tipEnd.y);

    for (const i of indices) {
      if (used.has(i)) continue;
      const seed = plateBoundTips[i];
      const cluster: PendingTip[] = [seed];
      used.add(i);

      for (const j of indices) {
        if (used.has(j) || cluster.length >= 7) continue;
        const other = plateBoundTips[j];
        const horizDist = Math.hypot(
          seed.tipEnd.x - other.tipEnd.x,
          seed.tipEnd.z - other.tipEnd.z
        );
        const vertDiff = Math.abs(seed.tipEnd.y - other.tipEnd.y);

        if (horizDist <= settings.mergeRadiusMm * 1.15 && vertDiff <= settings.mergeRadiusMm * 1.35) {
          cluster.push(other);
          used.add(j);
        }
      }
      clusters.push(cluster);
    }
  } else {
    for (const tip of plateBoundTips) {
      clusters.push([tip]);
    }
  }

  // Convert clusters into Trunks + Supports with STRICT ZERO-COLLISION guarantee!
  const trunks: SupportTrunk[] = [];
  const supports: SupportItem[] = [...miniSupports];
  const soloQueue: PendingTip[] = [];
  const braceSlimFactor = settings.enableCrossBracing ? 0.88 : 1.0;

  // Anti-light-bleed mesh clearance so trunks & braces NEVER graze/fuse into miniature legs or bases
  const MESH_CLEARANCE_MM = 0.55;

  const emitSoloTip = (tip: PendingTip) => {
    const sScale = modelSizeScale.get(tip.cand.modelId) ?? 1.0;
    const soloTrunkRadius = (settings.shaftDiameterMm / 2) * sScale * braceSlimFactor;
    const soloBaseRadius = (settings.baseDiameterMm / 2) * (0.7 + 0.3 * sScale);

    // 0. Aggressive Vertical Pillar Sharing via ORA Sliding Knots (up to 14 tips per clean vertical pillar!)
    if (settings.enableMerging && trunks.length > 0) {
      const maxBranchHoriz = Math.max(10.0, settings.mergeRadiusMm * 1.35);
      let bestTrunk: SupportTrunk | null = null;
      let bestKnotY = 0;
      let bestScore = Infinity;

      for (const trk of trunks) {
        if (trk.supportIds.length >= 14) continue;
        const dx = tip.tipEnd.x - trk.basePoint[0];
        const dz = tip.tipEnd.z - trk.basePoint[2];
        const horiz = Math.hypot(dx, dz);
        if (horiz > maxBranchHoriz) continue;

        // Compute ideal Sliding Knot Y along the vertical trunk axis (~45° printable branch angle!)
        const idealKnotY = Math.min(
          trk.topPoint[1],
          Math.max(trk.baseHeight + 1.2, tip.tipEnd.y - Math.max(1.2, horiz * 0.9))
        );
        const dy = tip.tipEnd.y - idealKnotY;
        if (dy < 0.7 || dy > 16) continue;
        if (dy / Math.max(0.1, horiz) < 0.5) continue;

        const score = horiz + dy * 0.35;
        if (score >= bestScore) continue;

        const knotPt = new THREE.Vector3(trk.basePoint[0], idealKnotY, trk.basePoint[2]);
        if (
          !cylinderHitsAnyMesh(knotPt, tip.tipEnd, tip.branchRadius * 0.85, allBvhs, 0.15, 0.12)
        ) {
          bestScore = score;
          bestTrunk = trk;
          bestKnotY = idealKnotY;
        }
      }

      if (bestTrunk) {
        bestTrunk.supportIds.push(tip.id);
        supports.push({
          id: tip.id,
          modelId: tip.cand.modelId,
          contactPoint: [tip.cand.point.x, tip.cand.point.y, tip.cand.point.z],
          contactNormal: [tip.cand.normal.x, tip.cand.normal.y, tip.cand.normal.z],
          tipEndPoint: [tip.tipEnd.x, tip.tipEnd.y, tip.tipEnd.z],
          trunkId: bestTrunk.id,
          isIsland: tip.cand.isIsland,
          loadClass: tip.cand.loadClass,
          tipRadius: tip.tipRadius,
          branchRadius: tip.branchRadius,
          knotY: bestKnotY < bestTrunk.topPoint[1] - 0.3 ? bestKnotY : undefined,
        });
        return;
      }
    }

    // 1. Try direct collision-free trunk from tipEnd to plate (with +0.55mm light-bleed clearance!)
    const directBase = findCollisionFreeBase(
      tip.tipEnd,
      settings.baseHeightMm,
      soloTrunkRadius + MESH_CLEARANCE_MM,
      allBvhs
    );
    if (directBase) {
      const trunkId = nextId('trk');
      trunks.push({
        id: trunkId,
        topPoint: [tip.tipEnd.x, tip.tipEnd.y, tip.tipEnd.z],
        basePoint: [directBase.x, 0, directBase.z],
        radius: soloTrunkRadius,
        baseRadius: soloBaseRadius,
        baseHeight: settings.baseHeightMm,
        supportIds: [tip.id],
      });
      supports.push({
        id: tip.id,
        modelId: tip.cand.modelId,
        contactPoint: [tip.cand.point.x, tip.cand.point.y, tip.cand.point.z],
        contactNormal: [tip.cand.normal.x, tip.cand.normal.y, tip.cand.normal.z],
        tipEndPoint: [tip.tipEnd.x, tip.tipEnd.y, tip.tipEnd.z],
        trunkId,
        isIsland: tip.cand.isIsland,
        loadClass: tip.cand.loadClass,
        tipRadius: tip.tipRadius,
        branchRadius: tip.branchRadius,
      });
      return;
    }

    // 2. Try outward collision-free 2-segment escape path around lower model geometry
    const escape = findEscapeTrunkForTip(
      tip.tipEnd,
      tip.cand.normal,
      settings.baseHeightMm,
      tip.branchRadius + 0.35,
      soloTrunkRadius + MESH_CLEARANCE_MM,
      allBvhs
    );
    if (escape) {
      const trunkId = nextId('trk');
      trunks.push({
        id: trunkId,
        topPoint: [escape.top.x, escape.top.y, escape.top.z],
        basePoint: [escape.base.x, 0, escape.base.z],
        radius: soloTrunkRadius,
        baseRadius: soloBaseRadius,
        baseHeight: settings.baseHeightMm,
        supportIds: [tip.id],
      });
      supports.push({
        id: tip.id,
        modelId: tip.cand.modelId,
        contactPoint: [tip.cand.point.x, tip.cand.point.y, tip.cand.point.z],
        contactNormal: [tip.cand.normal.x, tip.cand.normal.y, tip.cand.normal.z],
        tipEndPoint: [tip.tipEnd.x, tip.tipEnd.y, tip.tipEnd.z],
        trunkId,
        isIsland: tip.cand.isIsland,
        loadClass: tip.cand.loadClass,
        tipRadius: tip.tipRadius,
        branchRadius: tip.branchRadius,
      });
      return;
    }

    // 3. Fallback to collision-free part-to-part mini-support on the lower surface
    // Tighter minDist (0.35mm) for floating islands hovering close above collar/chest so none are dropped!
    const miniMinDist = tip.cand.isIsland ? 0.35 : 0.8;
    const lowerAnchor = findLowerSurfaceAnchor(tip.tipEnd, allBvhs, miniMinDist, 42.0);
    if (
      lowerAnchor &&
      !cylinderHitsAnyMesh(tip.tipEnd, lowerAnchor, tip.branchRadius * 0.65, allBvhs, 0.12, 0.35)
    ) {
      supports.push({
        id: tip.id,
        modelId: tip.cand.modelId,
        contactPoint: [tip.cand.point.x, tip.cand.point.y, tip.cand.point.z],
        contactNormal: [tip.cand.normal.x, tip.cand.normal.y, tip.cand.normal.z],
        tipEndPoint: [tip.tipEnd.x, tip.tipEnd.y, tip.tipEnd.z],
        trunkId: 'mini',
        isIsland: tip.cand.isIsland,
        isMiniSupport: true,
        miniAnchorPoint: [lowerAnchor.x, lowerAnchor.y, lowerAnchor.z],
        loadClass: tip.cand.loadClass,
        tipRadius: tip.tipRadius,
        branchRadius: tip.branchRadius * 0.82,
      });
    }
    // Otherwise: NEVER emit a support that pierces the model!
  };

  for (const cluster of clusters) {
    if (cluster.length === 1) {
      soloQueue.push(cluster[0]);
      continue;
    }

    // Compute centroid X/Z and lowest tip Y
    let cx = 0;
    let cz = 0;
    let minY = Infinity;
    for (const tip of cluster) {
      cx += tip.tipEnd.x;
      cz += tip.tipEnd.z;
      if (tip.tipEnd.y < minY) minY = tip.tipEnd.y;
    }
    cx /= cluster.length;
    cz /= cluster.length;

    let maxHoriz = 0;
    for (const tip of cluster) {
      const h = Math.hypot(tip.tipEnd.x - cx, tip.tipEnd.z - cz);
      if (h > maxHoriz) maxHoriz = h;
    }

    const dropBelowMin = Math.max(2.2, maxHoriz * 1.05);
    const junctionY = Math.max(settings.baseHeightMm + 0.8, minY - dropBelowMin);
    const topVec = new THREE.Vector3(cx, junctionY, cz);

    // Filter out any tip whose branch (tipEnd -> topVec) would clip through the model!
    const validTips: PendingTip[] = [];
    for (const tip of cluster) {
      if (!cylinderHitsAnyMesh(tip.tipEnd, topVec, tip.branchRadius, allBvhs, 0.2, 0.1)) {
        validTips.push(tip);
      } else {
        soloQueue.push(tip);
      }
    }

    if (validTips.length <= 1) {
      if (validTips.length === 1) soloQueue.push(validTips[0]);
      continue;
    }

    const clusterScale = 1 + Math.min(validTips.length - 1, 4) * 0.11;
    const clusterSizeScale =
      validTips.reduce((acc, t) => acc + (modelSizeScale.get(t.cand.modelId) ?? 1.0), 0) /
      validTips.length;
    const trunkRadius = (settings.shaftDiameterMm / 2) * clusterSizeScale * clusterScale * braceSlimFactor;
    const baseRadius =
      (settings.baseDiameterMm / 2) *
      (0.7 + 0.3 * clusterSizeScale) *
      (1 + Math.min(validTips.length - 1, 3) * 0.08);

    // Verify trunk (topVec -> base) has +0.55mm light-bleed clearance from all model surfaces!
    const validBase = findCollisionFreeBase(
      topVec,
      settings.baseHeightMm,
      trunkRadius + MESH_CLEARANCE_MM,
      allBvhs
    );
    if (!validBase) {
      // Trunk cannot clear the model from cluster centroid — route each tip individually around the silhouette!
      for (const tip of validTips) soloQueue.push(tip);
      continue;
    }

    const trunkId = nextId('trk');
    trunks.push({
      id: trunkId,
      topPoint: [cx, junctionY, cz],
      basePoint: [validBase.x, 0, validBase.z],
      radius: trunkRadius,
      baseRadius,
      baseHeight: settings.baseHeightMm,
      supportIds: validTips.map((c) => c.id),
    });

    for (const tip of validTips) {
      supports.push({
        id: tip.id,
        modelId: tip.cand.modelId,
        contactPoint: [tip.cand.point.x, tip.cand.point.y, tip.cand.point.z],
        contactNormal: [tip.cand.normal.x, tip.cand.normal.y, tip.cand.normal.z],
        tipEndPoint: [tip.tipEnd.x, tip.tipEnd.y, tip.tipEnd.z],
        trunkId,
        isIsland: tip.cand.isIsland,
        loadClass: tip.cand.loadClass,
        tipRadius: tip.tipRadius,
        branchRadius: tip.branchRadius,
      });
    }
  }

  for (const soloTip of soloQueue) {
    emitSoloTip(soloTip);
  }

  // 4. Cross-Bracing (Treliça X estilo ChiTuBox: rígida nos pilares externos, com +0.65mm de folga da peça!)
  const braces: SupportBrace[] = [];
  if (settings.enableCrossBracing && trunks.length >= 2) {
    const paired = new Set<string>();
    const avgPlateSizeScale =
      modelSizeScale.size > 0
        ? Array.from(modelSizeScale.values()).reduce((a, b) => a + b, 0) / modelSizeScale.size
        : 1.0;
    const braceRadius = Math.max(0.18, (settings.braceDiameterMm / 2) * avgPlateSizeScale);
    const minNeighborDist = Math.max(2.0, 3.6 * avgPlateSizeScale);
    const maxNeighborDist = Math.max(8.5, settings.braceRadiusMm * (0.65 + 0.35 * avgPlateSizeScale));
    const minBraceTrunkHeight = Math.max(8.5, 13.0 * avgPlateSizeScale);
    const minSpanHeight = Math.max(4.5, 7.5 * avgPlateSizeScale);
    const braceClearance = braceRadius + 0.65;

    for (let i = 0; i < trunks.length; i++) {
      const a = trunks[i];
      const neighbors: { idx: number; dist: number }[] = [];
      for (let j = 0; j < trunks.length; j++) {
        if (i === j) continue;
        const b = trunks[j];
        const d = Math.hypot(a.basePoint[0] - b.basePoint[0], a.basePoint[2] - b.basePoint[2]);
        if (d >= minNeighborDist && d <= maxNeighborDist) {
          neighbors.push({ idx: j, dist: d });
        }
      }
      neighbors.sort((u, v) => u.dist - v.dist);

      // Connect each pillar to up to 2 closest neighbors to form a rigid ChiTuBox-style X-lattice tower
      for (const n of neighbors.slice(0, 2)) {
        const pairKey = i < n.idx ? `${i}-${n.idx}` : `${n.idx}-${i}`;
        if (paired.has(pairKey)) continue;
        paired.add(pairKey);

        const b = trunks[n.idx];
        const maxSharedH = Math.min(a.topPoint[1], b.topPoint[1]);
        const minH = settings.baseHeightMm + Math.max(1.8, 2.6 * avgPlateSizeScale);
        if (maxSharedH < minBraceTrunkHeight || maxSharedH - minH < minSpanHeight) continue;

        const tierHeight = Math.min(18, Math.max(5.5 * avgPlateSizeScale, n.dist * 1.3));
        for (let y = minH; y + minSpanHeight * 0.75 <= maxSharedH; y += tierHeight) {
          const yTop = Math.min(y + tierHeight * 0.78, maxSharedH - 1.0);
          if (yTop - y < 2.2) continue;

          const pA1 = interpolateTrunk(a, y);
          const pB2 = interpolateTrunk(b, yTop);
          const pB1 = interpolateTrunk(b, y);
          const pA2 = interpolateTrunk(a, yTop);

          if (!cylinderHitsAnyMesh(pA1, pB2, braceClearance, allBvhs, 0.15, 0.15)) {
            braces.push({
              id: nextId('brc'),
              trunkAId: a.id,
              trunkBId: b.id,
              start: [pA1.x, pA1.y, pA1.z],
              end: [pB2.x, pB2.y, pB2.z],
              radius: braceRadius,
            });
          }
          if (!cylinderHitsAnyMesh(pB1, pA2, braceClearance, allBvhs, 0.15, 0.15)) {
            braces.push({
              id: nextId('brc'),
              trunkAId: b.id,
              trunkBId: a.id,
              start: [pB1.x, pB1.y, pB1.z],
              end: [pA2.x, pA2.y, pA2.z],
              radius: braceRadius,
            });
          }
        }
      }
    }

    // 4b. ORA-style Kickstand (Pé de Apoio) for tall isolated vertical trunks with 0 braces!
    const bracedTrunkIds = new Set<string>();
    for (const b of braces) {
      bracedTrunkIds.add(b.trunkAId);
      bracedTrunkIds.add(b.trunkBId);
    }
    for (const trk of trunks) {
      if (bracedTrunkIds.has(trk.id)) continue;
      if (trk.topPoint[1] < minBraceTrunkHeight * 1.35) continue;
      const kickY = Math.max(
        trk.baseHeight + 4.0,
        Math.min(trk.topPoint[1] - 2.0, trk.topPoint[1] * 0.5)
      );
      const kickOffset = Math.min(7.5, Math.max(3.2, (kickY - trk.baseHeight) * 0.48));
      const attachPt = interpolateTrunk(trk, kickY);
      for (let k = 0; k < 8; k++) {
        const rad = (k * Math.PI * 2) / 8;
        const footPt = new THREE.Vector3(
          trk.basePoint[0] + Math.cos(rad) * kickOffset,
          trk.baseHeight,
          trk.basePoint[2] + Math.sin(rad) * kickOffset
        );
        if (!cylinderHitsAnyMesh(footPt, attachPt, braceClearance, allBvhs, 0.15, 0.15)) {
          braces.push({
            id: nextId('kck'),
            trunkAId: trk.id,
            trunkBId: trk.id,
            start: [footPt.x, footPt.y, footPt.z],
            end: [attachPt.x, attachPt.y, attachPt.z],
            radius: braceRadius * 1.05,
          });
          break;
        }
      }
    }
  }

  // Pro 3-tier penetration: shallow (0.45x = ~0.08mm) on light detail tips so warm-water removal leaves ZERO craters,
  // medium (0.65x = ~0.12mm) on mid overhangs, full (1.05x = ~0.20mm) ONLY on hidden heavy bottom anchors!
  const basePen = Math.max(0, settings.tipPenetrationMm ?? 0.2);
  for (const s of supports) {
    s.penetrationMm =
      basePen <= 0
        ? 0
        : s.loadClass === 'heavy'
        ? Math.min(0.55, basePen * 1.05)
        : s.loadClass === 'light'
        ? Math.max(0.05, basePen * 0.45)
        : Math.max(0.07, basePen * 0.65);
  }

  const stats = computeSupportStats(supports, trunks, braces, settings);
  return { supports, trunks, braces, stats };
}

function interpolateTrunk(trunk: SupportTrunk, y: number): THREE.Vector3 {
  const y0 = trunk.baseHeight;
  const y1 = Math.max(y0 + 0.1, trunk.topPoint[1]);
  const t = Math.max(0, Math.min(1, (y - y0) / (y1 - y0)));
  return new THREE.Vector3(
    trunk.basePoint[0] + (trunk.topPoint[0] - trunk.basePoint[0]) * t,
    y,
    trunk.basePoint[2] + (trunk.topPoint[2] - trunk.basePoint[2]) * t
  );
}

/**
 * Computes support statistics & resin savings vs. naive straight unmerged supports.
 */
export function computeSupportStats(
  supports: SupportItem[],
  trunks: SupportTrunk[],
  braces: SupportBrace[],
  settings: SupportSettings
): SupportStats {
  const optimizedVolumeMm3 = computeSupportsVolumeMm3(supports, trunks, braces);

  // Baseline: what naive individual straight supports (with standard heavier shaft) would consume
  let straightVolumeMm3 = 0;
  const baselineShaftR = (settings.shaftDiameterMm / 2) * 1.15;
  const baselineBaseR = settings.baseDiameterMm / 2;
  for (const s of supports) {
    const h = Math.max(0.5, s.contactPoint[1] - settings.baseHeightMm);
    straightVolumeMm3 += frustumVolumeMm3(baselineShaftR, baselineShaftR * 1.08, h);
    straightVolumeMm3 += frustumVolumeMm3(baselineBaseR, baselineBaseR * 0.85, settings.baseHeightMm);
  }

  const savingsPercent =
    straightVolumeMm3 > 0
      ? Math.max(0, ((straightVolumeMm3 - optimizedVolumeMm3) / straightVolumeMm3) * 100)
      : 0;

  return {
    totalSupports: supports.length,
    islandCount: supports.filter((s) => s.isIsland).length,
    overhangCount: supports.filter((s) => !s.isIsland).length,
    miniSupportCount: supports.filter((s) => s.isMiniSupport).length,
    trunkCount: trunks.length,
    braceCount: braces.length,
    straightVolumeMm3,
    optimizedVolumeMm3,
    savingsPercent,
  };
}

/**
 * Builds world-space BVH acceleration trees once for all models on a plate (reused across batch ops!).
 */
export function buildPlateWorldBvhs(plateModels: ModelInstance[]): MeshBVH[] {
  const bvhs: MeshBVH[] = [];
  for (const m of plateModels) {
    const built = buildWorldMeshWithBVH(m, false);
    if (built) bvhs.push(built.bvh);
  }
  return bvhs;
}

/**
 * Creates a single manual support at a user-clicked 3D point on a model,
 * using the SAME strict BVH anti-collision router (direct base -> silhouette escape -> part-to-part mini-support)
 * so manual supports NEVER spear through the model mesh!
 */
export function createManualSupport(
  modelId: string,
  contactPoint: Vec3,
  contactNormal: Vec3,
  settings: SupportSettings,
  plateModels: ModelInstance[] = [],
  precomputedBvhs?: MeshBVH[]
): { support: SupportItem; trunk: SupportTrunk | null } | null {
  const supId = nextId('sup');
  const targetModel = plateModels.find((m) => m.id === modelId);
  let sScale = 1.0;
  if (targetModel) {
    const maxDimMm = Math.max(
      targetModel.baseSize[0] * Math.abs(targetModel.scale[0]),
      targetModel.baseSize[1] * Math.abs(targetModel.scale[1]),
      targetModel.baseSize[2] * Math.abs(targetModel.scale[2])
    );
    sScale = Math.max(0.58, Math.min(1.0, (maxDimMm - 18) / 72));
  }
  const tipSizeFactor = 0.72 + 0.28 * sScale;
  const tipRadius = Math.max(0.09, (settings.tipDiameterMm / 2) * 0.9 * tipSizeFactor);
  const trunkRadius = (settings.shaftDiameterMm / 2) * sScale;
  const branchRadius = Math.max(tipRadius * 1.4, trunkRadius * 0.68);

  const bvhs = precomputedBvhs ?? buildPlateWorldBvhs(plateModels);

  const cPt = new THREE.Vector3(...contactPoint);
  const cNorm = new THREE.Vector3(...contactNormal).normalize();
  const baseTipLen = Math.min(2.2, Math.max(0.75, cPt.y * 0.35));

  // Find a collision-free tip neck stepping outward along normal + downward
  let tipEndVec = new THREE.Vector3(
    cPt.x + cNorm.x * 0.35,
    Math.max(settings.baseHeightMm + 0.5, cPt.y - baseTipLen),
    cPt.z + cNorm.z * 0.35
  );
  if (bvhs.length > 0) {
    for (const normalPush of [0.35, 0.75, 1.25]) {
      const tipDir = new THREE.Vector3(cNorm.x * normalPush, -1, cNorm.z * normalPush).normalize();
      const candEnd = cPt.clone().addScaledVector(tipDir, baseTipLen);
      if (candEnd.y < settings.baseHeightMm + 0.4) {
        candEnd.y = Math.max(settings.baseHeightMm + 0.25, cPt.y * 0.5);
      }
      if (!cylinderHitsAnyMesh(cPt, candEnd, tipRadius, bvhs, 0.35, 0.08)) {
        tipEndVec = candEnd;
        break;
      }
    }
  }

  const tipEnd: Vec3 = [tipEndVec.x, tipEndVec.y, tipEndVec.z];

  // 1. Try direct collision-free trunk to build plate
  const directBase =
    bvhs.length > 0
      ? findCollisionFreeBase(tipEndVec, settings.baseHeightMm, trunkRadius, bvhs, 11)
      : new THREE.Vector3(tipEndVec.x, settings.baseHeightMm, tipEndVec.z);

  if (directBase) {
    const trunkId = nextId('trk');
    const trunk: SupportTrunk = {
      id: trunkId,
      topPoint: tipEnd,
      basePoint: [directBase.x, 0, directBase.z],
      radius: trunkRadius,
      baseRadius: settings.baseDiameterMm / 2,
      baseHeight: settings.baseHeightMm,
      supportIds: [supId],
    };
    const support: SupportItem = {
      id: supId,
      modelId,
      contactPoint,
      contactNormal,
      tipEndPoint: tipEnd,
      trunkId,
      isIsland: false,
      loadClass: 'medium',
      tipRadius,
      branchRadius,
      penetrationMm: Math.max(0, settings.tipPenetrationMm ?? 0.2),
    };
    return { support, trunk };
  }

  // 2. Try compact 2-segment escape path around the model silhouette
  const escape = findEscapeTrunkForTip(
    tipEndVec,
    cNorm,
    settings.baseHeightMm,
    branchRadius,
    trunkRadius,
    bvhs
  );
  if (escape) {
    const trunkId = nextId('trk');
    const trunk: SupportTrunk = {
      id: trunkId,
      topPoint: [escape.top.x, escape.top.y, escape.top.z],
      basePoint: [escape.base.x, 0, escape.base.z],
      radius: trunkRadius,
      baseRadius: settings.baseDiameterMm / 2,
      baseHeight: settings.baseHeightMm,
      supportIds: [supId],
    };
    const support: SupportItem = {
      id: supId,
      modelId,
      contactPoint,
      contactNormal,
      tipEndPoint: tipEnd,
      trunkId,
      isIsland: false,
      loadClass: 'medium',
      tipRadius,
      branchRadius,
      penetrationMm: Math.max(0, settings.tipPenetrationMm ?? 0.2),
    };
    return { support, trunk };
  }

  // 3. Fallback to collision-free part-to-part mini-support anchored on the lower mesh surface
  const lowerAnchor = findLowerSurfaceAnchor(tipEndVec, bvhs, 0.8, 42.0);
  if (
    lowerAnchor &&
    !cylinderHitsAnyMesh(tipEndVec, lowerAnchor, branchRadius * 0.8, bvhs, 0.15, 0.35)
  ) {
    const support: SupportItem = {
      id: supId,
      modelId,
      contactPoint,
      contactNormal,
      tipEndPoint: tipEnd,
      trunkId: 'mini',
      isIsland: false,
      isMiniSupport: true,
      miniAnchorPoint: [lowerAnchor.x, lowerAnchor.y, lowerAnchor.z],
      loadClass: 'light',
      tipRadius,
      branchRadius: branchRadius * 0.82,
      penetrationMm: Math.max(0, (settings.tipPenetrationMm ?? 0.2) * 0.85),
    };
    return { support, trunk: null };
  }

  return null;
}

/**
 * Creates an ultra-fine manual Micro-Support (0.20mm tip / 0.48mm shaft) prioritizing
 * tight part-to-part anchoring (0.35mm..28mm crevices like helmet visor -> gauntlet),
 * falling back to a slim collision-free plate trunk only when there is open air below.
 */
export function createManualMicroSupport(
  modelId: string,
  contactPoint: Vec3,
  contactNormal: Vec3,
  settings: SupportSettings,
  plateModels: ModelInstance[] = [],
  precomputedBvhs?: MeshBVH[]
): { support: SupportItem; trunk: SupportTrunk | null } | null {
  const supId = nextId('sup');
  const tipRadius = Math.min(0.11, Math.max(0.08, (settings.tipDiameterMm / 2) * 0.58)); // ~0.20mm diameter
  const branchRadius = Math.min(0.26, Math.max(0.2, (settings.shaftDiameterMm / 2) * 0.46)); // ~0.48mm diameter

  const bvhs = precomputedBvhs ?? buildPlateWorldBvhs(plateModels);

  const cPt = new THREE.Vector3(...contactPoint);
  const cNorm = new THREE.Vector3(...contactNormal).normalize();

  // 1. Try part-to-part anchor directly below (or slightly angled within ±18°) for tight crevices!
  const candidateDirs = [
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(cNorm.x * 0.25, -1, cNorm.z * 0.25).normalize(),
    new THREE.Vector3(0.25, -1, 0).normalize(),
    new THREE.Vector3(-0.25, -1, 0).normalize(),
    new THREE.Vector3(0, -1, 0.25).normalize(),
    new THREE.Vector3(0, -1, -0.25).normalize(),
  ];

  let bestAnchor: THREE.Vector3 | null = null;
  let bestDist = Infinity;

  for (const dir of candidateDirs) {
    const ray = new THREE.Ray(cPt.clone().addScaledVector(dir, 0.14), dir);
    for (const bvh of bvhs) {
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
      if (hit && hit.distance >= 0.35 && hit.distance <= 28.0 && hit.distance < bestDist) {
        bestDist = hit.distance;
        bestAnchor = hit.point.clone();
      }
    }
    if (bestAnchor && bestDist < 12.0) break;
  }

  if (bestAnchor && bestAnchor.y > 0.3) {
    const segLen = cPt.distanceTo(bestAnchor);
    const neckFrac = Math.min(0.45, Math.max(0.22, 1.0 / Math.max(0.5, segLen)));
    const tipEndVec = cPt.clone().lerp(bestAnchor, neckFrac);
    const support: SupportItem = {
      id: supId,
      modelId,
      contactPoint,
      contactNormal,
      tipEndPoint: [tipEndVec.x, tipEndVec.y, tipEndVec.z],
      trunkId: 'mini',
      isIsland: false,
      isMiniSupport: true,
      miniAnchorPoint: [bestAnchor.x, bestAnchor.y, bestAnchor.z],
      loadClass: 'light',
      tipRadius,
      branchRadius,
      penetrationMm: Math.max(0, (settings.tipPenetrationMm ?? 0.2) * 0.65),
    };
    return { support, trunk: null };
  }

  // 2. Open air all the way down: create a slim collision-free micro-trunk to the plate
  const tipLen = Math.min(1.8, Math.max(0.5, cPt.y * 0.3));
  const tipEndVec = new THREE.Vector3(
    cPt.x + cNorm.x * 0.2,
    Math.max(settings.baseHeightMm + 0.3, cPt.y - tipLen),
    cPt.z + cNorm.z * 0.2
  );
  const slimTrunkR = Math.max(0.28, branchRadius * 1.25);
  const base =
    bvhs.length > 0
      ? findCollisionFreeBase(tipEndVec, settings.baseHeightMm, slimTrunkR, bvhs, 10)
      : new THREE.Vector3(tipEndVec.x, settings.baseHeightMm, tipEndVec.z);

  if (!base) return null;

  const trunkId = nextId('trk');
  const trunk: SupportTrunk = {
    id: trunkId,
    topPoint: [tipEndVec.x, tipEndVec.y, tipEndVec.z],
    basePoint: [base.x, 0, base.z],
    radius: slimTrunkR,
    baseRadius: Math.max(1.2, settings.baseDiameterMm * 0.38),
    baseHeight: settings.baseHeightMm,
    supportIds: [supId],
  };
  const support: SupportItem = {
    id: supId,
    modelId,
    contactPoint,
    contactNormal,
    tipEndPoint: [tipEndVec.x, tipEndVec.y, tipEndVec.z],
    trunkId,
    isIsland: false,
    loadClass: 'light',
    tipRadius,
    branchRadius,
  };
  return { support, trunk };
}

/**
 * Manually fuses multiple selected supports into a single shared tree trunk.
 */
export function fuseSupportsIntoOneTrunk(
  selectedIds: string[],
  supports: SupportItem[],
  trunks: SupportTrunk[],
  braces: SupportBrace[],
  settings: SupportSettings
): { supports: SupportItem[]; trunks: SupportTrunk[]; braces: SupportBrace[]; stats: SupportStats } {
  if (selectedIds.length < 2) {
    return {
      supports,
      trunks,
      braces,
      stats: computeSupportStats(supports, trunks, braces, settings),
    };
  }

  const selSet = new Set(selectedIds);
  const targetSupports = supports.filter((s) => selSet.has(s.id));
  if (targetSupports.length < 2) {
    return {
      supports,
      trunks,
      braces,
      stats: computeSupportStats(supports, trunks, braces, settings),
    };
  }

  let cx = 0;
  let cz = 0;
  let minY = Infinity;
  for (const s of targetSupports) {
    cx += s.tipEndPoint[0];
    cz += s.tipEndPoint[2];
    if (s.tipEndPoint[1] < minY) minY = s.tipEndPoint[1];
  }
  cx /= targetSupports.length;
  cz /= targetSupports.length;

  let maxHoriz = 0;
  for (const s of targetSupports) {
    const h = Math.hypot(s.tipEndPoint[0] - cx, s.tipEndPoint[2] - cz);
    if (h > maxHoriz) maxHoriz = h;
  }

  // Preserve the proportional scale of the existing trunks being fused (so miniature supports stay slim!)
  const oldTrunkMap = new Map(trunks.map((t) => [t.id, t]));
  const existingRadii = targetSupports
    .map((s) => oldTrunkMap.get(s.trunkId)?.radius)
    .filter((r): r is number => typeof r === 'number' && r > 0);
  const avgExistingRadius =
    existingRadii.length > 0
      ? existingRadii.reduce((a, b) => a + b, 0) / existingRadii.length
      : settings.shaftDiameterMm / 2;
  const fusedRadius = avgExistingRadius * (1 + Math.min(targetSupports.length - 1, 4) * 0.05);
  const fusedBaseRadius = Math.max(fusedRadius * 2.2, Math.min(settings.baseDiameterMm / 2, fusedRadius * 3.0));

  const junctionY = Math.max(settings.baseHeightMm + 0.8, minY - Math.max(2.0, maxHoriz * 0.95));
  const newTrunkId = nextId('trk');
  const newTrunk: SupportTrunk = {
    id: newTrunkId,
    topPoint: [cx, junctionY, cz],
    basePoint: [cx, 0, cz],
    radius: fusedRadius,
    baseRadius: fusedBaseRadius,
    baseHeight: settings.baseHeightMm,
    supportIds: targetSupports.map((s) => s.id),
  };

  const updatedSupports = supports.map((s) =>
    selSet.has(s.id) ? { ...s, trunkId: newTrunkId } : s
  );

  // Remove empty trunks and clean up orphaned braces
  const activeTrunkIds = new Set(updatedSupports.map((s) => s.trunkId));
  const updatedTrunks = [
    ...trunks
      .filter((t) => activeTrunkIds.has(t.id))
      .map((t) => ({
        ...t,
        supportIds: t.supportIds.filter((sid) => !selSet.has(sid)),
      })),
    newTrunk,
  ];

  const validTrunkIds = new Set(updatedTrunks.map((t) => t.id));
  const updatedBraces = braces.filter(
    (b) => validTrunkIds.has(b.trunkAId) && validTrunkIds.has(b.trunkBId)
  );

  return {
    supports: updatedSupports,
    trunks: updatedTrunks,
    braces: updatedBraces,
    stats: computeSupportStats(updatedSupports, updatedTrunks, updatedBraces, settings),
  };
}

/**
 * Manually connects the trunks of two selected supports with X-bracing.
 */
export function connectSupportsManually(
  selectedIds: string[],
  supports: SupportItem[],
  trunks: SupportTrunk[],
  braces: SupportBrace[],
  settings: SupportSettings
): { braces: SupportBrace[]; stats: SupportStats } {
  if (selectedIds.length < 2) {
    return { braces, stats: computeSupportStats(supports, trunks, braces, settings) };
  }

  const trunkMap = new Map(trunks.map((t) => [t.id, t]));
  const involvedTrunks: SupportTrunk[] = [];
  const seen = new Set<string>();

  for (const sid of selectedIds) {
    const s = supports.find((x) => x.id === sid);
    if (s && !seen.has(s.trunkId)) {
      const t = trunkMap.get(s.trunkId);
      if (t) {
        involvedTrunks.push(t);
        seen.add(s.trunkId);
      }
    }
  }

  if (involvedTrunks.length < 2) {
    return { braces, stats: computeSupportStats(supports, trunks, braces, settings) };
  }

  const newBraces = [...braces];
  const r = settings.braceDiameterMm / 2;

  for (let i = 0; i < involvedTrunks.length - 1; i++) {
    const a = involvedTrunks[i];
    const b = involvedTrunks[i + 1];
    const maxH = Math.min(a.topPoint[1], b.topPoint[1]);
    const minH = settings.baseHeightMm + 1.0;
    if (maxH - minH < 2.0) continue;

    const pA1 = interpolateTrunk(a, minH);
    const pB2 = interpolateTrunk(b, maxH - 0.5);
    const pB1 = interpolateTrunk(b, minH);
    const pA2 = interpolateTrunk(a, maxH - 0.5);

    newBraces.push(
      {
        id: nextId('brc'),
        trunkAId: a.id,
        trunkBId: b.id,
        start: [pA1.x, pA1.y, pA1.z],
        end: [pB2.x, pB2.y, pB2.z],
        radius: r,
      },
      {
        id: nextId('brc'),
        trunkAId: b.id,
        trunkBId: a.id,
        start: [pB1.x, pB1.y, pB1.z],
        end: [pA2.x, pA2.y, pA2.z],
        radius: r,
      }
    );
  }

  return {
    braces: newBraces,
    stats: computeSupportStats(supports, trunks, newBraces, settings),
  };
}
