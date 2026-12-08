import * as THREE from 'three';
import { ModelInstance, Vec3 } from '../types/slicer';
import { getGeometry, normalizeGeometry } from './geometryUtils';

export interface RegionColorDef {
  id: number;
  name: string;
  hex: string;
  rgb: [number, number, number];
}

export const REGION_PALETTE: RegionColorDef[] = [
  { id: 0, name: 'Parte 1 (Azul)', hex: '#38bdf8', rgb: [0.22, 0.74, 0.97] },
  { id: 1, name: 'Parte 2 (Coral)', hex: '#fb7185', rgb: [0.98, 0.44, 0.52] },
  { id: 2, name: 'Parte 3 (Esmeralda)', hex: '#34d399', rgb: [0.2, 0.83, 0.6] },
  { id: 3, name: 'Parte 4 (Âmbar)', hex: '#fbbf24', rgb: [0.98, 0.75, 0.14] },
  { id: 4, name: 'Parte 5 (Violeta)', hex: '#a78bfa', rgb: [0.65, 0.55, 0.98] },
  { id: 5, name: 'Parte 6 (Laranja)', hex: '#fb923c', rgb: [0.98, 0.57, 0.24] },
  { id: 6, name: 'Parte 7 (Rosa)', hex: '#f472b6', rgb: [0.96, 0.45, 0.71] },
  { id: 7, name: 'Parte 8 (Lima)', hex: '#a3e635', rgb: [0.64, 0.9, 0.21] },
];

// In-memory map: modelId -> Uint8Array (length = triangleCount, each entry = regionId 0..7)
const paintRegistry = new Map<string, Uint8Array>();
// Cached local triangle centroids per geometry so 3D brushing on 800k-tri meshes is blazing fast
const centroidCache = new WeakMap<THREE.BufferGeometry, Float32Array>();

function getOrBuildCentroids(geo: THREE.BufferGeometry): Float32Array {
  const cached = centroidCache.get(geo);
  if (cached) return cached;
  const pos = geo.getAttribute('position');
  const triCount = Math.floor(pos.count / 3);
  const out = new Float32Array(triCount * 3);
  for (let t = 0; t < triCount; t++) {
    const i = t * 3;
    const o = t * 3;
    out[o] = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    out[o + 1] = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    out[o + 2] = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
  }
  centroidCache.set(geo, out);
  return out;
}

export function getPaintRegions(modelId: string): Uint8Array | undefined {
  return paintRegistry.get(modelId);
}

export function clearPaintRegions(modelId: string): void {
  paintRegistry.delete(modelId);
}

export function ensurePaintRegions(model: ModelInstance): Uint8Array | null {
  const geo = getGeometry(model.geometryId);
  if (!geo) return null;
  const pos = geo.getAttribute('position');
  if (!pos) return null;
  const triCount = Math.floor(pos.count / 3);
  const existing = paintRegistry.get(model.id);
  if (existing && existing.length === triCount) return existing;
  const arr = new Uint8Array(triCount); // all start as Region 0
  paintRegistry.set(model.id, arr);
  return arr;
}

export interface RegionSummary {
  id: number;
  triCount: number;
  percent: number;
}

export function getRegionSummaries(modelId: string): RegionSummary[] {
  const arr = paintRegistry.get(modelId);
  if (!arr || arr.length === 0) return [];
  const counts = new Int32Array(REGION_PALETTE.length);
  for (let i = 0; i < arr.length; i++) {
    const r = arr[i];
    if (r < counts.length) counts[r]++;
  }
  const out: RegionSummary[] = [];
  for (let id = 0; id < counts.length; id++) {
    if (counts[id] > 0) {
      out.push({
        id,
        triCount: counts[id],
        percent: (counts[id] / arr.length) * 100,
      });
    }
  }
  return out;
}

/**
 * Paints all triangles whose centroid falls within `brushRadiusMm` of `worldHitPoint`.
 */
export function paintModelAtWorldPoint(
  model: ModelInstance,
  worldPoint: Vec3,
  brushRadiusMm: number,
  regionId: number
): boolean {
  const geo = getGeometry(model.geometryId);
  if (!geo) return false;
  const arr = ensurePaintRegions(model);
  if (!arr) return false;

  const centroids = getOrBuildCentroids(geo);
  const triCount = arr.length;

  // Transform world brush center into model's local space for blazing-fast distance check
  const worldMat = new THREE.Matrix4().compose(
    new THREE.Vector3(...model.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...model.rotation)),
    new THREE.Vector3(...model.scale)
  );
  const invMat = worldMat.clone().invert();
  const localCenter = new THREE.Vector3(...worldPoint).applyMatrix4(invMat);

  const avgScale =
    (Math.abs(model.scale[0]) + Math.abs(model.scale[1]) + Math.abs(model.scale[2])) / 3;
  const localRadius = brushRadiusMm / Math.max(0.05, avgScale);
  const rSq = localRadius * localRadius;
  const lx = localCenter.x;
  const ly = localCenter.y;
  const lz = localCenter.z;

  let changed = false;
  for (let t = 0; t < triCount; t++) {
    const o = t * 3;
    const dx = centroids[o] - lx;
    if (dx > localRadius || dx < -localRadius) continue;
    const dy = centroids[o + 1] - ly;
    if (dy > localRadius || dy < -localRadius) continue;
    const dz = centroids[o + 2] - lz;
    if (dx * dx + dy * dy + dz * dz <= rSq) {
      if (arr[t] !== regionId) {
        arr[t] = regionId;
        changed = true;
      }
    }
  }

  return changed;
}

/**
 * Automatic Smart Segmentation (Pintura Automática):
 * Segments the 3D mesh into `k` clean anatomical/geometric regions using
 * K-Means++ on normalized triangle centroids + normals, followed by spatial smoothing.
 */
export function autoSegmentModel(model: ModelInstance, numRegions: number): RegionSummary[] {
  const geo = getGeometry(model.geometryId);
  if (!geo) return [];
  const pos = geo.getAttribute('position');
  if (!pos || pos.count < 9) return [];

  const triCount = Math.floor(pos.count / 3);
  const k = Math.max(2, Math.min(REGION_PALETTE.length, numRegions));

  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const size = new THREE.Vector3();
  bb.getSize(size);
  const invSpan = 1 / Math.max(1e-4, Math.max(size.x, size.y, size.z));

  // Feature vector per triangle: [nx_pos, ny_pos, nz_pos, normalX * 0.25, normalY * 0.25, normalZ * 0.25]
  const feats = new Float32Array(triCount * 6);
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i = t * 3;
    v0.fromBufferAttribute(pos, i);
    v1.fromBufferAttribute(pos, i + 1);
    v2.fromBufferAttribute(pos, i + 2);

    const cx = ((v0.x + v1.x + v2.x) / 3 - bb.min.x) * invSpan;
    const cy = ((v0.y + v1.y + v2.y) / 3 - bb.min.y) * invSpan;
    const cz = ((v0.z + v1.z + v2.z) / 3 - bb.min.z) * invSpan;

    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    n.crossVectors(e1, e2).normalize();

    const f = t * 6;
    feats[f] = cx;
    feats[f + 1] = cy;
    feats[f + 2] = cz;
    feats[f + 3] = n.x * 0.22;
    feats[f + 4] = n.y * 0.22;
    feats[f + 5] = n.z * 0.22;
  }

  // Deterministic K-Means++ initialization (farthest-point seeding for crisp limb/part separation)
  const centers = new Float32Array(k * 6);
  // Seed 0: lowest Y triangle
  let seed0 = 0;
  let minCy = Infinity;
  for (let t = 0; t < triCount; t++) {
    if (feats[t * 6 + 1] < minCy) {
      minCy = feats[t * 6 + 1];
      seed0 = t;
    }
  }
  for (let d = 0; d < 6; d++) centers[d] = feats[seed0 * 6 + d];

  const minDistSq = new Float32Array(triCount).fill(Infinity);
  const sampleStride = Math.max(1, Math.floor(triCount / 8000));

  for (let c = 1; c < k; c++) {
    const prevOff = (c - 1) * 6;
    let farthestIdx = 0;
    let maxD = -1;

    for (let t = 0; t < triCount; t += sampleStride) {
      const f = t * 6;
      let d2 = 0;
      for (let d = 0; d < 6; d++) {
        const diff = feats[f + d] - centers[prevOff + d];
        d2 += diff * diff;
      }
      if (d2 < minDistSq[t]) minDistSq[t] = d2;
      if (minDistSq[t] > maxD) {
        maxD = minDistSq[t];
        farthestIdx = t;
      }
    }
    const cOff = c * 6;
    for (let d = 0; d < 6; d++) centers[cOff + d] = feats[farthestIdx * 6 + d];
  }

  // Run 10 Lloyd K-Means iterations on a representative sample (<= 24k tris) for 10x speed on 800k+ ZBrush sculpts,
  // then assign all triCount triangles in 1 tight linear pass!
  const assign = new Uint8Array(triCount);
  const sum = new Float32Array(k * 6);
  const cnt = new Int32Array(k);
  const lloydStride = Math.max(1, Math.floor(triCount / 24_000));

  for (let iter = 0; iter < 10; iter++) {
    sum.fill(0);
    cnt.fill(0);

    for (let t = 0; t < triCount; t += lloydStride) {
      const f = t * 6;
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const cOff = c * 6;
        let d2 = 0;
        for (let d = 0; d < 6; d++) {
          const diff = feats[f + d] - centers[cOff + d];
          d2 += diff * diff;
        }
        if (d2 < bestD) {
          bestD = d2;
          bestC = c;
        }
      }
      cnt[bestC]++;
      const sOff = bestC * 6;
      for (let d = 0; d < 6; d++) sum[sOff + d] += feats[f + d];
    }

    for (let c = 0; c < k; c++) {
      if (cnt[c] > 0) {
        const inv = 1 / cnt[c];
        const cOff = c * 6;
        for (let d = 0; d < 6; d++) centers[cOff + d] = sum[cOff + d] * inv;
      }
    }
  }

  // Final full assignment pass across all triangles
  for (let t = 0; t < triCount; t++) {
    const f = t * 6;
    let bestC = 0;
    let bestD = Infinity;
    for (let c = 0; c < k; c++) {
      const cOff = c * 6;
      let d2 = 0;
      for (let d = 0; d < 6; d++) {
        const diff = feats[f + d] - centers[cOff + d];
        d2 += diff * diff;
      }
      if (d2 < bestD) {
        bestD = d2;
        bestC = c;
      }
    }
    assign[t] = bestC;
  }

  paintRegistry.set(model.id, assign);
  return getRegionSummaries(model.id);
}

/**
 * Unifies multiple selected painted regions into a single color/part ID!
 */
export function mergePaintedRegions(modelId: string, regionIds: number[]): number | null {
  const arr = paintRegistry.get(modelId);
  if (!arr || regionIds.length < 2) return null;

  const sorted = [...new Set(regionIds)].sort((a, b) => a - b);
  const targetId = sorted[0];
  const mergeSet = new Set(sorted);

  for (let i = 0; i < arr.length; i++) {
    if (mergeSet.has(arr[i])) {
      arr[i] = targetId;
    }
  }
  return targetId;
}

/**
 * Builds a BufferGeometry with per-vertex colors reflecting each triangle's painted region.
 * Regions in `selectedRegionIds` are brightened so the user sees which regions will be merged!
 */
export function buildPaintedGeometry(
  baseGeo: THREE.BufferGeometry,
  modelId: string,
  selectedRegionIds: number[]
): THREE.BufferGeometry {
  const geo = baseGeo.clone();
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const arr = paintRegistry.get(modelId);
  const selSet = new Set(selectedRegionIds);

  const triCount = Math.floor(pos.count / 3);
  for (let t = 0; t < triCount; t++) {
    const rid = arr ? arr[t] : 0;
    const def = REGION_PALETTE[rid] ?? REGION_PALETTE[0];
    const boost = selSet.has(rid) ? 1.25 : 0.92;
    const r = Math.min(1, def.rgb[0] * boost);
    const g = Math.min(1, def.rgb[1] * boost);
    const b = Math.min(1, def.rgb[2] * boost);

    for (let v = 0; v < 3; v++) {
      const idx = (t * 3 + v) * 3;
      colors[idx] = r;
      colors[idx + 1] = g;
      colors[idx + 2] = b;
    }
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Closes open boundary edges of a split triangle soup with a centroid fan cap
 * so each separated region forms a closed solid suitable for hollowing & GPU slicing.
 */
function capOpenBoundaryEdges(positions: number[]): number[] {
  const quant = (v: number) => Math.round(v * 1000);
  const vKey = (x: number, y: number, z: number) => `${quant(x)},${quant(y)},${quant(z)}`;

  // Directed edge count: interior edges appear in opposite directions; boundary edges appear once!
  const edgeMap = new Map<
    string,
    { a: [number, number, number]; b: [number, number, number]; count: number }
  >();

  const addEdge = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number
  ) => {
    const ka = vKey(ax, ay, az);
    const kb = vKey(bx, by, bz);
    const revKey = `${kb}|${ka}`;
    const rev = edgeMap.get(revKey);
    if (rev && rev.count > 0) {
      rev.count--;
      if (rev.count === 0) edgeMap.delete(revKey);
      return;
    }
    const fwdKey = `${ka}|${kb}`;
    const fwd = edgeMap.get(fwdKey);
    if (fwd) {
      fwd.count++;
    } else {
      edgeMap.set(fwdKey, { a: [ax, ay, az], b: [bx, by, bz], count: 1 });
    }
  };

  for (let i = 0; i < positions.length; i += 9) {
    addEdge(positions[i], positions[i + 1], positions[i + 2], positions[i + 3], positions[i + 4], positions[i + 5]);
    addEdge(positions[i + 3], positions[i + 4], positions[i + 5], positions[i + 6], positions[i + 7], positions[i + 8]);
    addEdge(positions[i + 6], positions[i + 7], positions[i + 8], positions[i], positions[i + 1], positions[i + 2]);
  }

  if (edgeMap.size === 0) return positions;

  // Group open boundary edges into SEPARATE connected boundary loops (so a region cut at
  // multiple openings — e.g. neck + waist — caps each opening cleanly around its OWN centroid!)
  const adj = new Map<string, string[]>();
  const edgeKeys = [...edgeMap.keys()];
  const edgeEndpoints = new Map<string, [string, string]>();

  for (const ek of edgeKeys) {
    const [ka, kb] = ek.split('|');
    edgeEndpoints.set(ek, [ka, kb]);
    let la = adj.get(ka);
    if (!la) {
      la = [];
      adj.set(ka, la);
    }
    la.push(ek);
    let lb = adj.get(kb);
    if (!lb) {
      lb = [];
      adj.set(kb, lb);
    }
    lb.push(ek);
  }

  const visited = new Set<string>();
  const out = [...positions];

  for (const startEk of edgeKeys) {
    if (visited.has(startEk)) continue;
    const queue = [startEk];
    visited.add(startEk);
    const loopEdges: { a: [number, number, number]; b: [number, number, number] }[] = [];

    while (queue.length > 0) {
      const cur = queue.pop()!;
      const e = edgeMap.get(cur);
      if (e) loopEdges.push(e);
      const pair = edgeEndpoints.get(cur);
      if (!pair) continue;
      for (const vk of pair) {
        const neighbors = adj.get(vk);
        if (!neighbors) continue;
        for (const nek of neighbors) {
          if (!visited.has(nek)) {
            visited.add(nek);
            queue.push(nek);
          }
        }
      }
    }

    if (loopEdges.length === 0) continue;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const e of loopEdges) {
      cx += e.a[0] + e.b[0];
      cy += e.a[1] + e.b[1];
      cz += e.a[2] + e.b[2];
    }
    const invN = 1 / (loopEdges.length * 2);
    cx *= invN;
    cy *= invN;
    cz *= invN;

    for (const e of loopEdges) {
      // Reversed edge (b -> a -> loopCentroid) creates outward-facing cap triangles
      out.push(e.b[0], e.b[1], e.b[2], e.a[0], e.a[1], e.a[2], cx, cy, cz);
    }
  }
  return out;
}

export interface SplitPaintedPart {
  regionId: number;
  name: string;
  color: string;
  geometry: THREE.BufferGeometry;
  size: Vec3;
  volumeMm3: number;
}

/**
 * Splits a model into separate normalized solid geometries according to its painted regions.
 */
export function splitModelByPaintedRegions(model: ModelInstance): SplitPaintedPart[] {
  const baseGeo = getGeometry(model.geometryId);
  const arr = paintRegistry.get(model.id);
  if (!baseGeo || !arr) return [];

  // Bake current rotation & scale into working geometry
  const working = baseGeo.index ? baseGeo.toNonIndexed() : baseGeo.clone();
  const rotScale = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 0, 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...model.rotation)),
    new THREE.Vector3(...model.scale)
  );
  working.applyMatrix4(rotScale);

  const pos = working.getAttribute('position');
  const buckets = new Map<number, number[]>();

  const triCount = Math.min(arr.length, Math.floor(pos.count / 3));
  for (let t = 0; t < triCount; t++) {
    const rid = arr[t];
    let list = buckets.get(rid);
    if (!list) {
      list = [];
      buckets.set(rid, list);
    }
    const i = t * 3;
    list.push(
      pos.getX(i), pos.getY(i), pos.getZ(i),
      pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1),
      pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2)
    );
  }

  if (buckets.size < 2) return [];

  const parts: SplitPaintedPart[] = [];
  const sortedKeys = [...buckets.keys()].sort((a, b) => a - b);

  for (const rid of sortedKeys) {
    const rawPos = buckets.get(rid)!;
    if (rawPos.length < 27) continue; // skip tiny <3-tri speckles

    const cappedPos = capOpenBoundaryEdges(rawPos);
    const partGeo = new THREE.BufferGeometry();
    partGeo.setAttribute('position', new THREE.Float32BufferAttribute(cappedPos, 3));
    const norm = normalizeGeometry(partGeo);
    const def = REGION_PALETTE[rid] ?? REGION_PALETTE[0];

    parts.push({
      regionId: rid,
      name: `${model.name} (${def.name.split(' ')[0]} ${rid + 1})`,
      color: def.hex,
      geometry: norm.geometry,
      size: norm.size,
      volumeMm3: norm.volumeMm3,
    });
  }

  return parts;
}
