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
 * Checks if a line segment (a -> b) intersects any model BVH (ignoring tiny tolerance near tip contact).
 */
function segmentHitsAnyMesh(
  a: THREE.Vector3,
  b: THREE.Vector3,
  bvhs: MeshBVH[],
  endTrim = 0.65
): boolean {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len <= endTrim * 2) return false;

  dir.divideScalar(len);
  const origin = a.clone().addScaledVector(dir, endTrim);
  const maxDist = len - endTrim * 2;
  const ray = new THREE.Ray(origin, dir);

  for (const bvh of bvhs) {
    const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
    if (hit && hit.distance < maxDist) {
      return true;
    }
  }
  return false;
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

  const worldMeshes: { model: ModelInstance; geometry: THREE.BufferGeometry; bvh: MeshBVH }[] = [];
  for (const m of models) {
    // When enableInternalSupports is false, analyze the outer shell so we don't clutter hollow interiors.
    // When enableInternalSupports is true on a hollowed model, analyze the hollowed mesh so the inner ceiling gets supported!
    const useOriginal = !settings.enableInternalSupports && m.hollow.enabled;
    const built = buildWorldMeshWithBVH(m, useOriginal);
    if (built) worldMeshes.push({ model: m, ...built });
  }

  const allBvhs = worldMeshes.map((w) => w.bvh);
  const rawCandidates: CandidatePoint[] = [];

  const criticalCos = -Math.cos((settings.overhangAngleDeg * Math.PI) / 180);
  // Tighter spatial spacing so sharp rims & overhang spans never get skipped
  const spacingMm = 8.6 - settings.density * 5.8;

  for (const { model, geometry, bvh } of worldMeshes) {
    const pos = geometry.getAttribute('position');
    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const triNormal = new THREE.Vector3();
    const centroid = new THREE.Vector3();

    // 1. Fine 1.8mm grid-based Island (Local Z/Y Minima) detection catches sharp spikes, chins & rims
    const cellSize = 1.8;
    const lowestInCell = new Map<string, { point: THREE.Vector3; normal: THREE.Vector3 }>();

    const triCount = Math.floor(pos.count / 3);
    for (let t = 0; t < triCount; t++) {
      const i = t * 3;
      v0.fromBufferAttribute(pos, i);
      v1.fromBufferAttribute(pos, i + 1);
      v2.fromBufferAttribute(pos, i + 2);

      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      triNormal.crossVectors(e1, e2);
      const area = triNormal.length() * 0.5;
      if (area < 0.0005) continue;
      triNormal.normalize();

      // Track lowest downward-facing vertex per XY cell for island detection
      if (settings.protectIslands && triNormal.y < -0.1) {
        for (const v of [v0, v1, v2]) {
          if (v.y < 0.45) continue; // Already resting on build plate
          const key = `${Math.floor(v.x / cellSize)},${Math.floor(v.z / cellSize)}`;
          const prev = lowestInCell.get(key);
          if (!prev || v.y < prev.point.y) {
            lowestInCell.set(key, { point: v.clone(), normal: triNormal.clone() });
          }
        }
      }

      // 2. Overhang face detection (centroid + lowest vertex of steep overhang edges/rims)
      if (triNormal.y <= criticalCos) {
        centroid.copy(v0).add(v1).add(v2).divideScalar(3);
        if (centroid.y >= 0.45) {
          const isFlat = triNormal.y < -0.88;
          rawCandidates.push({
            modelId: model.id,
            point: centroid.clone(),
            normal: triNormal.clone(),
            isIsland: false,
            loadClass: isFlat && area > 2.0 ? 'heavy' : area > 0.6 ? 'medium' : 'light',
            priority: Math.abs(triNormal.y) * 12 + Math.min(area, 10) - centroid.y * 0.02,
          });
        }
        // Also include the lowest vertex of large overhang triangles so rims/corners get supported!
        const lowestV = v0.y <= v1.y && v0.y <= v2.y ? v0 : v1.y <= v2.y ? v1 : v2;
        if (lowestV.y >= 0.45 && area > 0.35) {
          rawCandidates.push({
            modelId: model.id,
            point: lowestV.clone(),
            normal: triNormal.clone(),
            isIsland: false,
            loadClass: 'medium',
            priority: Math.abs(triNormal.y) * 14 - lowestV.y * 0.03,
          });
        }
      }
    }

    // Confirm local minima islands by checking neighboring cells & downward ray
    if (settings.protectIslands) {
      for (const [key, entry] of lowestInCell.entries()) {
        const [cx, cz] = key.split(',').map(Number);
        let isLocalMin = true;
        for (let dx = -1; dx <= 1 && isLocalMin; dx++) {
          for (let dz = -1; dz <= 1 && isLocalMin; dz++) {
            if (dx === 0 && dz === 0) continue;
            const neighbor = lowestInCell.get(`${cx + dx},${cz + dz}`);
            if (neighbor && neighbor.point.y < entry.point.y - 0.35) {
              isLocalMin = false;
            }
          }
        }
        if (isLocalMin) {
          // Verify no geometry immediately below this point within 2.5mm
          const downRay = new THREE.Ray(
            new THREE.Vector3(entry.point.x, entry.point.y - 0.15, entry.point.z),
            new THREE.Vector3(0, -1, 0)
          );
          const hit = bvh.raycastFirst(downRay, THREE.DoubleSide);
          if (!hit || hit.distance > 2.5) {
            rawCandidates.push({
              modelId: model.id,
              point: entry.point,
              normal: entry.normal,
              isIsland: true,
              loadClass: 'heavy',
              priority: 1000 - entry.point.y, // Highest priority!
            });
          }
        }
      }
    }
  }

  // Sort by priority (islands first, then sharpest/lowest overhangs)
  rawCandidates.sort((a, b) => b.priority - a.priority);

  // Poisson-like spatial thinning so supports are evenly distributed and economical
  const selected: CandidatePoint[] = [];
  for (const cand of rawCandidates) {
    const minDist = cand.isIsland ? Math.max(2.6, spacingMm * 0.55) : spacingMm;
    let tooClose = false;
    for (const s of selected) {
      const dx = cand.point.x - s.point.x;
      const dy = cand.point.y - s.point.y;
      const dz = cand.point.z - s.point.z;
      const d = Math.sqrt(dx * dx + dy * dy * 0.5 + dz * dz);
      if (d < minDist) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      selected.push(cand);
    }
    if (selected.length >= 220) break; // safety cap for interactive speed
  }

  // Build tip endpoints (short tapered stem descending from contact point)
  interface PendingTip {
    id: string;
    cand: CandidatePoint;
    tipEnd: THREE.Vector3;
    tipRadius: number;
    branchRadius: number;
  }

  const pendingTips: PendingTip[] = selected.map((cand) => {
    const loadMult = cand.loadClass === 'heavy' ? 1.22 : cand.loadClass === 'medium' ? 1.0 : 0.86;
    const tipRadius = (settings.tipDiameterMm / 2) * loadMult;
    const branchRadius = Math.max(tipRadius * 1.45, (settings.shaftDiameterMm / 2) * 0.72 * loadMult);

    const tipLen = Math.min(2.2, Math.max(0.8, cand.point.y * 0.4));
    // Step slightly outward along normal and downward
    const tipDir = new THREE.Vector3(cand.normal.x * 0.28, -1, cand.normal.z * 0.28).normalize();
    const tipEnd = cand.point.clone().addScaledVector(tipDir, tipLen);
    if (tipEnd.y < settings.baseHeightMm + 0.4) {
      tipEnd.y = Math.max(settings.baseHeightMm + 0.2, cand.point.y * 0.5);
    }

    return {
      id: nextId('sup'),
      cand,
      tipEnd,
      tipRadius,
      branchRadius,
    };
  });

  // Separate Mini-Supports (part-to-part) from plate-bound tips before clustering
  const miniSupports: SupportItem[] = [];
  const plateBoundTips: PendingTip[] = [];

  for (const tip of pendingTips) {
    if (settings.enableMiniSupports && tip.tipEnd.y > 4.0) {
      const downRay = new THREE.Ray(
        new THREE.Vector3(tip.tipEnd.x, tip.tipEnd.y - 0.1, tip.tipEnd.z),
        new THREE.Vector3(0, -1, 0)
      );
      let closestHitDist = Infinity;
      let hitPoint: THREE.Vector3 | null = null;
      for (const bvh of allBvhs) {
        const hit = bvh.raycastFirst(downRay, THREE.DoubleSide);
        if (hit && hit.distance > 1.2 && hit.distance < 16.0 && hit.distance < closestHitDist) {
          closestHitDist = hit.distance;
          hitPoint = hit.point.clone();
        }
      }
      if (hitPoint && hitPoint.y > 1.2) {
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
    // Sort by height descending so upper branches cluster naturally
    const indices = plateBoundTips
      .map((_, i) => i)
      .sort((a, b) => plateBoundTips[b].tipEnd.y - plateBoundTips[a].tipEnd.y);

    for (const i of indices) {
      if (used.has(i)) continue;
      const seed = plateBoundTips[i];
      const cluster: PendingTip[] = [seed];
      used.add(i);

      // Find up to 4 nearby tips within mergeRadiusMm (horizontally) and similar height band
      for (const j of indices) {
        if (used.has(j) || cluster.length >= 5) continue;
        const other = plateBoundTips[j];
        const horizDist = Math.hypot(
          seed.tipEnd.x - other.tipEnd.x,
          seed.tipEnd.z - other.tipEnd.z
        );
        const vertDiff = Math.abs(seed.tipEnd.y - other.tipEnd.y);

        if (horizDist <= settings.mergeRadiusMm && vertDiff <= settings.mergeRadiusMm * 1.15) {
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

  // Convert clusters into Trunks + Supports, checking BVH collision
  const trunks: SupportTrunk[] = [];
  const supports: SupportItem[] = [...miniSupports];

  for (const cluster of clusters) {
    const trunkId = nextId('trk');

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

    // Calculate max horizontal spread to ensure branch angle >= ~48° (self-supporting!)
    let maxHoriz = 0;
    for (const tip of cluster) {
      const h = Math.hypot(tip.tipEnd.x - cx, tip.tipEnd.z - cz);
      if (h > maxHoriz) maxHoriz = h;
    }

    const dropBelowMin = cluster.length > 1 ? Math.max(2.2, maxHoriz * 1.05) : 0.1;
    let junctionY = Math.max(settings.baseHeightMm + 0.8, minY - dropBelowMin);

    // Check if vertical trunk from (cx, junctionY, cz) to (cx, 0, cz) collides with model
    let baseX = cx;
    let baseZ = cz;
    const topVec = new THREE.Vector3(cx, junctionY, cz);
    const baseVec = new THREE.Vector3(baseX, settings.baseHeightMm, baseZ);

    if (segmentHitsAnyMesh(topVec, baseVec, allBvhs, 0.5)) {
      // Try routing base outward in 8 directions to clear the model silhouette
      const angles = [0, 45, 90, 135, 180, 225, 270, 315];
      let cleared = false;
      for (const offset of [4, 8, 13]) {
        for (const deg of angles) {
          const rad = (deg * Math.PI) / 180;
          const testX = cx + Math.cos(rad) * offset;
          const testZ = cz + Math.sin(rad) * offset;
          const testBase = new THREE.Vector3(testX, settings.baseHeightMm, testZ);
          if (!segmentHitsAnyMesh(topVec, testBase, allBvhs, 0.5)) {
            baseX = testX;
            baseZ = testZ;
            cleared = true;
            break;
          }
        }
        if (cleared) break;
      }
    }

    // Economical trunk radius: scales gently with branch count (not linearly!)
    // And when cross-bracing is active, trunks can be 12% slimmer without losing rigidity
    const braceSlimFactor = settings.enableCrossBracing ? 0.88 : 1.0;
    const clusterScale = 1 + Math.min(cluster.length - 1, 4) * 0.11;
    const trunkRadius = (settings.shaftDiameterMm / 2) * clusterScale * braceSlimFactor;
    const baseRadius = (settings.baseDiameterMm / 2) * (1 + Math.min(cluster.length - 1, 3) * 0.08);

    const trunk: SupportTrunk = {
      id: trunkId,
      topPoint: [cx, junctionY, cz],
      basePoint: [baseX, 0, baseZ],
      radius: trunkRadius,
      baseRadius,
      baseHeight: settings.baseHeightMm,
      supportIds: cluster.map((c) => c.id),
    };
    trunks.push(trunk);

    for (const tip of cluster) {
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

  // 4. Cross-Bracing (Conexões Cruzadas entre troncos próximos)
  const braces: SupportBrace[] = [];
  if (settings.enableCrossBracing && trunks.length >= 2) {
    const paired = new Set<string>();
    const braceRadius = settings.braceDiameterMm / 2;

    for (let i = 0; i < trunks.length; i++) {
      const a = trunks[i];
      // Find up to 2 nearest neighbors within braceRadiusMm
      const neighbors: { idx: number; dist: number }[] = [];
      for (let j = 0; j < trunks.length; j++) {
        if (i === j) continue;
        const b = trunks[j];
        const d = Math.hypot(a.basePoint[0] - b.basePoint[0], a.basePoint[2] - b.basePoint[2]);
        if (d >= 2.5 && d <= settings.braceRadiusMm) {
          neighbors.push({ idx: j, dist: d });
        }
      }
      neighbors.sort((u, v) => u.dist - v.dist);

      for (const n of neighbors.slice(0, 2)) {
        const pairKey = i < n.idx ? `${i}-${n.idx}` : `${n.idx}-${i}`;
        if (paired.has(pairKey)) continue;
        paired.add(pairKey);

        const b = trunks[n.idx];
        const maxSharedH = Math.min(a.topPoint[1], b.topPoint[1]);
        const minH = settings.baseHeightMm + 1.2;
        if (maxSharedH - minH < 4.5) continue;

        // Place X-bracing tiers every ~13mm vertically
        const tierHeight = Math.min(13, Math.max(5.5, n.dist * 0.95));
        for (let y = minH; y + 3.5 <= maxSharedH; y += tierHeight) {
          const yTop = Math.min(y + tierHeight * 0.85, maxSharedH - 0.5);

          const pA1 = interpolateTrunk(a, y);
          const pB2 = interpolateTrunk(b, yTop);
          const pB1 = interpolateTrunk(b, y);
          const pA2 = interpolateTrunk(a, yTop);

          if (!segmentHitsAnyMesh(pA1, pB2, allBvhs, 0.35)) {
            braces.push({
              id: nextId('brc'),
              trunkAId: a.id,
              trunkBId: b.id,
              start: [pA1.x, pA1.y, pA1.z],
              end: [pB2.x, pB2.y, pB2.z],
              radius: braceRadius,
            });
          }
          if (!segmentHitsAnyMesh(pB1, pA2, allBvhs, 0.35)) {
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
 * Creates a single manual support at a user-clicked 3D point on a model.
 */
export function createManualSupport(
  modelId: string,
  contactPoint: Vec3,
  contactNormal: Vec3,
  settings: SupportSettings
): { support: SupportItem; trunk: SupportTrunk } {
  const trunkId = nextId('trk');
  const supId = nextId('sup');
  const tipRadius = settings.tipDiameterMm / 2;
  const branchRadius = Math.max(tipRadius * 1.45, (settings.shaftDiameterMm / 2) * 0.8);
  const trunkRadius = settings.shaftDiameterMm / 2;

  const tipLen = Math.min(2.0, Math.max(0.7, contactPoint[1] * 0.35));
  const tipEnd: Vec3 = [
    contactPoint[0] + contactNormal[0] * 0.3,
    Math.max(settings.baseHeightMm + 0.5, contactPoint[1] - tipLen),
    contactPoint[2] + contactNormal[2] * 0.3,
  ];

  const trunk: SupportTrunk = {
    id: trunkId,
    topPoint: tipEnd,
    basePoint: [tipEnd[0], 0, tipEnd[2]],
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

  const junctionY = Math.max(settings.baseHeightMm + 0.8, minY - Math.max(2.0, maxHoriz * 0.95));
  const newTrunkId = nextId('trk');
  const newTrunk: SupportTrunk = {
    id: newTrunkId,
    topPoint: [cx, junctionY, cz],
    basePoint: [cx, 0, cz],
    radius: (settings.shaftDiameterMm / 2) * (1 + Math.min(targetSupports.length - 1, 4) * 0.1),
    baseRadius: (settings.baseDiameterMm / 2) * 1.12,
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
