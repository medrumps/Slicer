import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DrainHole } from '../types/slicer';
import { computeMeshVolumeMm3 } from './geometryUtils';

/**
 * Strips attributes to position + normal and ensures non-indexed geometry for CSG/merge consistency.
 */
function sanitizeForCSG(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = raw.index ? raw.toNonIndexed() : raw.clone();
  for (const attr of Object.keys(geo.attributes)) {
    if (attr !== 'position' && attr !== 'normal') {
      geo.deleteAttribute(attr);
    }
  }
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  return geo;
}

/**
 * Flips triangle winding order so normals point inward (for hollow inner cavity shells).
 */
function flipGeometryWinding(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i += 3) {
    const x1 = pos.getX(i + 1),
      y1 = pos.getY(i + 1),
      z1 = pos.getZ(i + 1);
    const x2 = pos.getX(i + 2),
      y2 = pos.getY(i + 2),
      z2 = pos.getZ(i + 2);
    pos.setXYZ(i + 1, x2, y2, z2);
    pos.setXYZ(i + 2, x1, y1, z1);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/**
 * Fast Surface Nets isosurface extractor on a 3D scalar field.
 * Produces a smooth, watertight triangle mesh at field === 0 (negative = inside cavity).
 */
function extractSurfaceNets(
  field: Float32Array,
  nx: number,
  ny: number,
  nz: number,
  origin: THREE.Vector3,
  step: number
): THREE.BufferGeometry | null {
  const idx = (x: number, y: number, z: number) => x + nx * (y + ny * z);

  // Store vertex index per active cell (x in [0..nx-2], y in [0..ny-2], z in [0..nz-2])
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const vertices: number[] = [];

  const cornerOffsets = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [0, 1, 1],
    [1, 1, 1],
  ];

  const cubeEdges = [
    [0, 1], [2, 3], [4, 5], [6, 7],
    [0, 2], [1, 3], [4, 6], [5, 7],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];

  // 1. Place one vertex inside each cell that crosses zero
  for (let z = 0; z < nz - 1; z++) {
    for (let y = 0; y < ny - 1; y++) {
      for (let x = 0; x < nx - 1; x++) {
        const vals = new Float32Array(8);
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [dx, dy, dz] = cornerOffsets[c];
          const v = field[idx(x + dx, y + dy, z + dz)];
          vals[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;

        let sx = 0,
          sy = 0,
          sz = 0,
          count = 0;
        for (let e = 0; e < 12; e++) {
          const [c0, c1] = cubeEdges[e];
          const v0 = vals[c0];
          const v1 = vals[c1];
          if ((v0 < 0) === (v1 < 0)) continue;
          const t = v0 / (v0 - v1);
          const o0 = cornerOffsets[c0];
          const o1 = cornerOffsets[c1];
          sx += o0[0] + (o1[0] - o0[0]) * t;
          sy += o0[1] + (o1[1] - o0[1]) * t;
          sz += o0[2] + (o1[2] - o0[2]) * t;
          count++;
        }

        if (count > 0) {
          cellVert[idx(x, y, z)] = vertices.length / 3;
          vertices.push(
            origin.x + (x + sx / count) * step,
            origin.y + (y + sy / count) * step,
            origin.z + (z + sz / count) * step
          );
        }
      }
    }
  }

  if (vertices.length === 0) return null;

  // 2. Emit quads (as 2 triangles) for every sign-changing grid edge
  const indices: number[] = [];
  const pushQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) {
      indices.push(a, c, b, a, d, c);
    } else {
      indices.push(a, b, c, a, c, d);
    }
  };

  for (let z = 1; z < nz - 1; z++) {
    for (let y = 1; y < ny - 1; y++) {
      for (let x = 1; x < nx - 1; x++) {
        const v0 = field[idx(x, y, z)];
        const inside0 = v0 < 0;

        // Edge along +X
        if (x < nx - 2) {
          const inside1 = field[idx(x + 1, y, z)] < 0;
          if (inside0 !== inside1) {
            pushQuad(
              cellVert[idx(x, y - 1, z - 1)],
              cellVert[idx(x, y, z - 1)],
              cellVert[idx(x, y, z)],
              cellVert[idx(x, y - 1, z)],
              !inside0
            );
          }
        }

        // Edge along +Y
        if (y < ny - 2) {
          const inside1 = field[idx(x, y + 1, z)] < 0;
          if (inside0 !== inside1) {
            pushQuad(
              cellVert[idx(x - 1, y, z - 1)],
              cellVert[idx(x - 1, y, z)],
              cellVert[idx(x, y, z)],
              cellVert[idx(x, y, z - 1)],
              !inside0
            );
          }
        }

        // Edge along +Z
        if (z < nz - 2) {
          const inside1 = field[idx(x, y, z + 1)] < 0;
          if (inside0 !== inside1) {
            pushQuad(
              cellVert[idx(x - 1, y - 1, z)],
              cellVert[idx(x, y - 1, z)],
              cellVert[idx(x, y, z)],
              cellVert[idx(x - 1, y, z)],
              !inside0
            );
          }
        }
      }
    }
  }

  if (indices.length === 0) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  const nonIdx = geo.toNonIndexed();
  nonIdx.computeVertexNormals();
  return nonIdx;
}

/**
 * Generates the inner cavity mesh inset by `wallThicknessMm` from `outerGeometry`.
 */
function buildInnerCavityGeometry(
  outerGeometry: THREE.BufferGeometry,
  wallThicknessMm: number,
  quality: 'fast' | 'medium' | 'high'
): THREE.BufferGeometry | null {
  outerGeometry.computeBoundingBox();
  const bb = outerGeometry.boundingBox!;
  const size = new THREE.Vector3();
  bb.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z);
  if (maxDim <= wallThicknessMm * 2.1) return null;

  const targetRes = quality === 'high' ? 68 : quality === 'medium' ? 50 : 36;
  const step = maxDim / targetRes;

  const nx = Math.max(8, Math.ceil(size.x / step) + 3);
  const ny = Math.max(8, Math.ceil(size.y / step) + 3);
  const nz = Math.max(8, Math.ceil(size.z / step) + 3);

  const origin = new THREE.Vector3(bb.min.x - step, bb.min.y - step, bb.min.z - step);
  const bvh = new MeshBVH(outerGeometry);

  const field = new Float32Array(nx * ny * nz).fill(wallThicknessMm);
  const votes = new Uint8Array(nx * ny * nz);
  const idx = (x: number, y: number, z: number) => x + nx * (y + ny * z);

  // Robust 3-axis majority-vote parity raycast (+Y, +X, +Z) with tiny sub-micron jitter
  // to avoid edge-grazing parity errors that cause external "skewer" artifacts.
  const collectCleanHits = (ray: THREE.Ray, axis: 'x' | 'y' | 'z'): number[] => {
    const hits = bvh.raycast(ray, THREE.DoubleSide);
    if (hits.length < 2) return [];
    const vals = hits.map((h) => h.point[axis]).sort((a, b) => a - b);
    const clean: number[] = [];
    for (const v of vals) {
      if (clean.length === 0 || v - clean[clean.length - 1] > 1e-4) {
        clean.push(v);
      }
    }
    // If an odd number of hits occurred due to grazing an edge/vertex, discard this ray's vote
    if (clean.length % 2 !== 0) return [];
    return clean;
  };

  const ray = new THREE.Ray();

  // Pass 1: +Y columns
  ray.direction.set(0, 1, 0);
  for (let z = 1; z < nz - 1; z++) {
    const wz = origin.z + z * step + 1.37e-5;
    for (let x = 1; x < nx - 1; x++) {
      const wx = origin.x + x * step + 2.11e-5;
      ray.origin.set(wx, origin.y - 2, wz);
      const cleanYs = collectCleanHits(ray, 'y');
      if (cleanYs.length < 2) continue;

      let hitIdx = 0;
      for (let y = 1; y < ny - 1; y++) {
        const wy = origin.y + y * step;
        while (hitIdx < cleanYs.length && cleanYs[hitIdx] < wy) hitIdx++;
        if (hitIdx % 2 === 1) votes[idx(x, y, z)]++;
      }
    }
  }

  // Pass 2: +X rows
  ray.direction.set(1, 0, 0);
  for (let z = 1; z < nz - 1; z++) {
    const wz = origin.z + z * step - 1.73e-5;
    for (let y = 1; y < ny - 1; y++) {
      const wy = origin.y + y * step + 1.91e-5;
      ray.origin.set(origin.x - 2, wy, wz);
      const cleanXs = collectCleanHits(ray, 'x');
      if (cleanXs.length < 2) continue;

      let hitIdx = 0;
      for (let x = 1; x < nx - 1; x++) {
        const wx = origin.x + x * step;
        while (hitIdx < cleanXs.length && cleanXs[hitIdx] < wx) hitIdx++;
        if (hitIdx % 2 === 1) votes[idx(x, y, z)]++;
      }
    }
  }

  // Pass 3: +Z rows
  ray.direction.set(0, 0, 1);
  for (let y = 1; y < ny - 1; y++) {
    const wy = origin.y + y * step - 1.57e-5;
    for (let x = 1; x < nx - 1; x++) {
      const wx = origin.x + x * step - 2.29e-5;
      ray.origin.set(wx, wy, origin.z - 2);
      const cleanZs = collectCleanHits(ray, 'z');
      if (cleanZs.length < 2) continue;

      let hitIdx = 0;
      for (let z = 1; z < nz - 1; z++) {
        const wz = origin.z + z * step;
        while (hitIdx < cleanZs.length && cleanZs[hitIdx] < wz) hitIdx++;
        if (hitIdx % 2 === 1) votes[idx(x, y, z)]++;
      }
    }
  }

  const pt = new THREE.Vector3();
  const hitTarget = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  let hasDeepInterior = false;

  // Only voxels confirmed inside by at least 2 of 3 orthogonal axes (and not on outer grid boundary)
  for (let z = 1; z < nz - 1; z++) {
    const wz = origin.z + z * step;
    for (let y = 1; y < ny - 1; y++) {
      const wy = origin.y + y * step;
      for (let x = 1; x < nx - 1; x++) {
        if (votes[idx(x, y, z)] < 2) continue;
        const wx = origin.x + x * step;
        pt.set(wx, wy, wz);
        const closest = bvh.closestPointToPoint(pt, hitTarget);
        const dist = closest ? closest.distance : 0;
        const phi = wallThicknessMm - dist; // negative = inside hollow cavity
        field[idx(x, y, z)] = phi;
        if (phi < 0) hasDeepInterior = true;
      }
    }
  }

  if (!hasDeepInterior) return null;

  return extractSurfaceNets(field, nx, ny, nz, origin, step);
}

/**
 * Builds a cylinder geometry oriented along the drain hole normal, piercing from outside into the cavity.
 * Uses 12 radial segments for fast, clean CSG boolean performance on high-poly meshes.
 */
function buildDrainHoleCylinder(hole: DrainHole): THREE.BufferGeometry {
  const r = hole.diameterMm / 2;
  const len = hole.depthMm;
  const cyl = new THREE.CylinderGeometry(r, r, len, 12, 1, false);

  const normal = new THREE.Vector3(...hole.localNormal).normalize();
  const pos = new THREE.Vector3(...hole.localPoint);
  // Center cylinder slightly inward along -normal so it cleanly pierces both outer and inner wall
  const center = pos.clone().addScaledVector(normal, -len * 0.35);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  const mat = new THREE.Matrix4().compose(center, quat, new THREE.Vector3(1, 1, 1));
  cyl.applyMatrix4(mat);
  return sanitizeForCSG(cyl);
}

// Cache computed inner cavities per original geometry + wallThickness + quality so we NEVER re-run Voxel SDF unnecessarily
const cavityCache = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry | null>>();

function getCachedInnerCavity(
  originalGeo: THREE.BufferGeometry,
  cleanOuter: THREE.BufferGeometry,
  wallThicknessMm: number,
  quality: 'fast' | 'medium' | 'high'
): THREE.BufferGeometry | null {
  const key = `${wallThicknessMm.toFixed(2)}_${quality}`;
  let geoMap = cavityCache.get(originalGeo);
  if (!geoMap) {
    geoMap = new Map();
    cavityCache.set(originalGeo, geoMap);
  }
  if (geoMap.has(key)) {
    const cached = geoMap.get(key);
    return cached ? cached.clone() : null;
  }
  const built = buildInnerCavityGeometry(cleanOuter.clone(), wallThicknessMm, quality);
  geoMap.set(key, built ? built.clone() : null);
  return built;
}

const yieldFrame = () => new Promise<void>((r) => setTimeout(r, 12));

/**
 * Async version of `buildInnerCavityGeometry` that yields between major stages
 * so the browser renders smooth animated progress bars without freezing the UI.
 */
async function buildInnerCavityGeometryAsync(
  outerGeometry: THREE.BufferGeometry,
  wallThicknessMm: number,
  quality: 'fast' | 'medium' | 'high',
  onProgress?: (pct: number, stage: string) => void
): Promise<THREE.BufferGeometry | null> {
  outerGeometry.computeBoundingBox();
  const bb = outerGeometry.boundingBox!;
  const size = new THREE.Vector3();
  bb.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z);
  if (maxDim <= wallThicknessMm * 2.1) return null;

  const targetRes = quality === 'high' ? 68 : quality === 'medium' ? 50 : 36;
  const step = maxDim / targetRes;

  const nx = Math.max(8, Math.ceil(size.x / step) + 3);
  const ny = Math.max(8, Math.ceil(size.y / step) + 3);
  const nz = Math.max(8, Math.ceil(size.z / step) + 3);

  const origin = new THREE.Vector3(bb.min.x - step, bb.min.y - step, bb.min.z - step);

  onProgress?.(10, 'Indexando malha 3D (BVH)...');
  await yieldFrame();
  const bvh = new MeshBVH(outerGeometry);

  const field = new Float32Array(nx * ny * nz).fill(wallThicknessMm);
  const votes = new Uint8Array(nx * ny * nz);
  const idx = (x: number, y: number, z: number) => x + nx * (y + ny * z);

  const collectCleanHits = (ray: THREE.Ray, axis: 'x' | 'y' | 'z'): number[] => {
    const hits = bvh.raycast(ray, THREE.DoubleSide);
    if (hits.length < 2) return [];
    const vals = hits.map((h) => h.point[axis]).sort((a, b) => a - b);
    const clean: number[] = [];
    for (const v of vals) {
      if (clean.length === 0 || v - clean[clean.length - 1] > 1e-4) {
        clean.push(v);
      }
    }
    if (clean.length % 2 !== 0) return [];
    return clean;
  };

  const ray = new THREE.Ray();

  onProgress?.(24, 'Mapeando interior da peça (Eixo Y)...');
  await yieldFrame();
  ray.direction.set(0, 1, 0);
  for (let z = 1; z < nz - 1; z++) {
    const wz = origin.z + z * step + 1.37e-5;
    for (let x = 1; x < nx - 1; x++) {
      const wx = origin.x + x * step + 2.11e-5;
      ray.origin.set(wx, origin.y - 2, wz);
      const cleanYs = collectCleanHits(ray, 'y');
      if (cleanYs.length < 2) continue;
      let hitIdx = 0;
      for (let y = 1; y < ny - 1; y++) {
        const wy = origin.y + y * step;
        while (hitIdx < cleanYs.length && cleanYs[hitIdx] < wy) hitIdx++;
        if (hitIdx % 2 === 1) votes[idx(x, y, z)]++;
      }
    }
  }

  onProgress?.(40, 'Mapeando interior da peça (Eixo X)...');
  await yieldFrame();
  ray.direction.set(1, 0, 0);
  for (let z = 1; z < nz - 1; z++) {
    const wz = origin.z + z * step - 1.73e-5;
    for (let y = 1; y < ny - 1; y++) {
      const wy = origin.y + y * step + 1.91e-5;
      ray.origin.set(origin.x - 2, wy, wz);
      const cleanXs = collectCleanHits(ray, 'x');
      if (cleanXs.length < 2) continue;
      let hitIdx = 0;
      for (let x = 1; x < nx - 1; x++) {
        const wx = origin.x + x * step;
        while (hitIdx < cleanXs.length && cleanXs[hitIdx] < wx) hitIdx++;
        if (hitIdx % 2 === 1) votes[idx(x, y, z)]++;
      }
    }
  }

  onProgress?.(55, 'Mapeando interior da peça (Eixo Z)...');
  await yieldFrame();
  ray.direction.set(0, 0, 1);
  for (let y = 1; y < ny - 1; y++) {
    const wy = origin.y + y * step - 1.57e-5;
    for (let x = 1; x < nx - 1; x++) {
      const wx = origin.x + x * step - 2.29e-5;
      ray.origin.set(wx, wy, origin.z - 2);
      const cleanZs = collectCleanHits(ray, 'z');
      if (cleanZs.length < 2) continue;
      let hitIdx = 0;
      for (let z = 1; z < nz - 1; z++) {
        const wz = origin.z + z * step;
        while (hitIdx < cleanZs.length && cleanZs[hitIdx] < wz) hitIdx++;
        if (hitIdx % 2 === 1) votes[idx(x, y, z)]++;
      }
    }
  }

  onProgress?.(68, 'Calculando espessura de parede (SDF)...');
  await yieldFrame();
  const pt = new THREE.Vector3();
  const hitTarget = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  let hasDeepInterior = false;

  for (let z = 1; z < nz - 1; z++) {
    const wz = origin.z + z * step;
    for (let y = 1; y < ny - 1; y++) {
      const wy = origin.y + y * step;
      for (let x = 1; x < nx - 1; x++) {
        if (votes[idx(x, y, z)] < 2) continue;
        const wx = origin.x + x * step;
        pt.set(wx, wy, wz);
        const closest = bvh.closestPointToPoint(pt, hitTarget);
        const dist = closest ? closest.distance : 0;
        const phi = wallThicknessMm - dist;
        field[idx(x, y, z)] = phi;
        if (phi < 0) hasDeepInterior = true;
      }
    }
    if (z % 12 === 0) {
      const sdfPct = 68 + Math.round((z / (nz - 1)) * 18);
      onProgress?.(sdfPct, 'Calculando espessura de parede (SDF)...');
      await yieldFrame();
    }
  }

  if (!hasDeepInterior) return null;

  onProgress?.(88, 'Gerando cavidade interna (Surface Nets)...');
  await yieldFrame();
  return extractSurfaceNets(field, nx, ny, nz, origin, step);
}

/**
 * Async version of `hollowAndDrillGeometry` with smooth live progress updates.
 */
export async function hollowAndDrillGeometryAsync(
  originalGeo: THREE.BufferGeometry,
  wallThicknessMm: number,
  quality: 'fast' | 'medium' | 'high',
  drainHoles: DrainHole[],
  onProgress?: (pct: number, stage: string) => void
): Promise<{
  geometry: THREE.BufferGeometry;
  volumeMm3: number;
  cavityVolumeMm3: number;
  hollowed: boolean;
}> {
  onProgress?.(5, 'Preparando geometria original...');
  await yieldFrame();
  const cleanOuter = sanitizeForCSG(originalGeo);
  const outerVol = computeMeshVolumeMm3(cleanOuter);

  const key = `${wallThicknessMm.toFixed(2)}_${quality}`;
  let geoMap = cavityCache.get(originalGeo);
  if (!geoMap) {
    geoMap = new Map();
    cavityCache.set(originalGeo, geoMap);
  }

  let cavity: THREE.BufferGeometry | null;
  if (geoMap.has(key)) {
    onProgress?.(85, 'Reaproveitando cavidade em cache...');
    await yieldFrame();
    const cached = geoMap.get(key);
    cavity = cached ? cached.clone() : null;
  } else {
    cavity = await buildInnerCavityGeometryAsync(
      cleanOuter.clone(),
      wallThicknessMm,
      quality,
      onProgress
    );
    geoMap.set(key, cavity ? cavity.clone() : null);
  }

  if (!cavity) {
    return { geometry: cleanOuter, volumeMm3: outerVol, cavityVolumeMm3: 0, hollowed: false };
  }

  const cavityVol = computeMeshVolumeMm3(cavity);
  const invertedCavity = sanitizeForCSG(flipGeometryWinding(cavity));
  const hollowShell = mergeGeometries([sanitizeForCSG(cleanOuter), invertedCavity], false);
  if (!hollowShell) {
    return { geometry: cleanOuter, volumeMm3: outerVol, cavityVolumeMm3: 0, hollowed: false };
  }

  const baseHollowVol = Math.max(outerVol * 0.05, outerVol - cavityVol);
  if (drainHoles.length === 0) {
    onProgress?.(100, 'Peça vazada com sucesso!');
    return {
      geometry: hollowShell,
      volumeMm3: baseHollowVol,
      cavityVolumeMm3: cavityVol,
      hollowed: true,
    };
  }

  onProgress?.(94, `Aplicando ${drainHoles.length} furo(s) de drenagem...`);
  await yieldFrame();
  try {
    const evaluator = new Evaluator();
    evaluator.useGroups = false;
    evaluator.attributes = ['position', 'normal'];

    const shellBrush = new Brush(sanitizeForCSG(hollowShell));
    shellBrush.updateMatrixWorld();

    const holeGeos = drainHoles.map((h) => buildDrainHoleCylinder(h));
    const mergedHoles =
      holeGeos.length === 1 ? holeGeos[0] : mergeGeometries(holeGeos, false) ?? holeGeos[0];
    const holesBrush = new Brush(sanitizeForCSG(mergedHoles));
    holesBrush.updateMatrixWorld();

    const resultBrush = evaluator.evaluate(shellBrush, holesBrush, SUBTRACTION);
    const finalGeo = sanitizeForCSG(resultBrush.geometry);
    finalGeo.computeVertexNormals();

    const computedVol = computeMeshVolumeMm3(finalGeo);
    const safeVol = computedVol > 0 && computedVol < outerVol ? computedVol : baseHollowVol;
    onProgress?.(100, 'Concluído!');
    return {
      geometry: finalGeo,
      volumeMm3: safeVol,
      cavityVolumeMm3: Math.max(0, outerVol - safeVol),
      hollowed: true,
    };
  } catch (err) {
    console.warn('CSG fallback to merged hollow shell:', err);
    return {
      geometry: hollowShell,
      volumeMm3: baseHollowVol,
      cavityVolumeMm3: cavityVol,
      hollowed: true,
    };
  }
}

/**
 * Fast incremental single-hole CSG subtraction on an ALREADY hollowed shell.
 * Avoids recomputing Voxel SDF, cavity boolean, and previous holes!
 */
export function drillSingleHoleIncremental(
  currentGeo: THREE.BufferGeometry,
  hole: DrainHole,
  fallbackVolumeMm3: number
): { geometry: THREE.BufferGeometry; volumeMm3: number } {
  const cleanBase = sanitizeForCSG(currentGeo);
  try {
    const evaluator = new Evaluator();
    evaluator.useGroups = false;
    evaluator.attributes = ['position', 'normal'];

    const baseBrush = new Brush(cleanBase);
    baseBrush.updateMatrixWorld();

    const holeBrush = new Brush(buildDrainHoleCylinder(hole));
    holeBrush.updateMatrixWorld();

    const resultBrush = evaluator.evaluate(baseBrush, holeBrush, SUBTRACTION);
    const finalGeo = sanitizeForCSG(resultBrush.geometry);
    finalGeo.computeVertexNormals();

    const holeVolApprox = Math.PI * (hole.diameterMm / 2) ** 2 * (hole.depthMm * 0.4);
    const computedVol = computeMeshVolumeMm3(finalGeo);
    const safeVol =
      computedVol > 0 && computedVol <= fallbackVolumeMm3 * 1.05
        ? computedVol
        : Math.max(fallbackVolumeMm3 * 0.05, fallbackVolumeMm3 - holeVolApprox);

    return { geometry: finalGeo, volumeMm3: safeVol };
  } catch (err) {
    console.warn('Incremental CSG drill fallback:', err);
    return { geometry: cleanBase, volumeMm3: fallbackVolumeMm3 };
  }
}

/**
 * Hollows a model geometry with exact wall thickness and optionally punches physical drain holes via CSG.
 */
export function hollowAndDrillGeometry(
  originalGeo: THREE.BufferGeometry,
  wallThicknessMm: number,
  quality: 'fast' | 'medium' | 'high',
  drainHoles: DrainHole[]
): {
  geometry: THREE.BufferGeometry;
  volumeMm3: number;
  cavityVolumeMm3: number;
  hollowed: boolean;
} {
  const cleanOuter = sanitizeForCSG(originalGeo);
  const outerVol = computeMeshVolumeMm3(cleanOuter);

  const cavity = getCachedInnerCavity(originalGeo, cleanOuter, wallThicknessMm, quality);
  if (!cavity) {
    return {
      geometry: cleanOuter,
      volumeMm3: outerVol,
      cavityVolumeMm3: 0,
      hollowed: false,
    };
  }

  const cavityVol = computeMeshVolumeMm3(cavity);
  const invertedCavity = sanitizeForCSG(flipGeometryWinding(cavity));
  // Merging outer shell + inverted inner cavity is mathematically identical to outer - cavity
  // and runs in ~2ms instead of running a massive full-mesh CSG subtraction!
  const hollowShell = mergeGeometries([sanitizeForCSG(cleanOuter), invertedCavity], false);
  if (!hollowShell) {
    return {
      geometry: cleanOuter,
      volumeMm3: outerVol,
      cavityVolumeMm3: 0,
      hollowed: false,
    };
  }

  const baseHollowVol = Math.max(outerVol * 0.05, outerVol - cavityVol);
  if (drainHoles.length === 0) {
    return {
      geometry: hollowShell,
      volumeMm3: baseHollowVol,
      cavityVolumeMm3: cavityVol,
      hollowed: true,
    };
  }

  // Punch all drain holes in ONE single merged CSG pass against the instant hollowShell!
  try {
    const evaluator = new Evaluator();
    evaluator.useGroups = false;
    evaluator.attributes = ['position', 'normal'];

    const shellBrush = new Brush(sanitizeForCSG(hollowShell));
    shellBrush.updateMatrixWorld();

    const holeGeos = drainHoles.map((h) => buildDrainHoleCylinder(h));
    const mergedHoles =
      holeGeos.length === 1 ? holeGeos[0] : mergeGeometries(holeGeos, false) ?? holeGeos[0];
    const holesBrush = new Brush(sanitizeForCSG(mergedHoles));
    holesBrush.updateMatrixWorld();

    const resultBrush = evaluator.evaluate(shellBrush, holesBrush, SUBTRACTION);
    const finalGeo = sanitizeForCSG(resultBrush.geometry);
    finalGeo.computeVertexNormals();

    const computedVol = computeMeshVolumeMm3(finalGeo);
    const safeVol =
      computedVol > 0 && computedVol < outerVol ? computedVol : baseHollowVol;

    return {
      geometry: finalGeo,
      volumeMm3: safeVol,
      cavityVolumeMm3: Math.max(0, outerVol - safeVol),
      hollowed: true,
    };
  } catch (err) {
    console.warn('CSG fallback to merged hollow shell:', err);
    return {
      geometry: hollowShell,
      volumeMm3: baseHollowVol,
      cavityVolumeMm3: cavityVol,
      hollowed: true,
    };
  }
}
