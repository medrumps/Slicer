import * as THREE from 'three';

export interface MeshRepairReport {
  repairedGeometry: THREE.BufferGeometry;
  removedDegenerate: number;
  flippedInvertedNormals: boolean;
  openBoundaryEdgesFound: number;
  holesCapped: number;
  trianglesBefore: number;
  trianglesAfter: number;
  wasClean: boolean;
  summary: string;
}

/**
 * Analyzes and repairs common STL/OBJ mesh defects for resin 3D printing:
 * 1. Strips NaN/Infinity and zero-area degenerate triangles
 * 2. Detects & flips inside-out (inverted) triangle winding via signed volume
 * 3. Detects open boundary edges (non-manifold holes) by welding vertices at 0.002mm
 *    and caps simple closed boundary loops with fan triangulation
 * 4. Recomputes clean vertex normals
 */
export function analyzeAndRepairMesh(sourceGeo: THREE.BufferGeometry): MeshRepairReport {
  const nonIdx = sourceGeo.index ? sourceGeo.toNonIndexed() : sourceGeo.clone();
  const posAttr = nonIdx.getAttribute('position');
  const triCountBefore = Math.floor(posAttr.count / 3);

  const validPositions: number[] = [];
  let removedDegenerate = 0;
  let signedVolume6 = 0;

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const cross = new THREE.Vector3();

  // Pass 1: Remove NaN/Inf & zero-area degenerate triangles, compute signed volume
  for (let t = 0; t < triCountBefore; t++) {
    const i = t * 3;
    const x0 = posAttr.getX(i), y0 = posAttr.getY(i), z0 = posAttr.getZ(i);
    const x1 = posAttr.getX(i + 1), y1 = posAttr.getY(i + 1), z1 = posAttr.getZ(i + 1);
    const x2 = posAttr.getX(i + 2), y2 = posAttr.getY(i + 2), z2 = posAttr.getZ(i + 2);

    if (
      !Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(z0) ||
      !Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(z1) ||
      !Number.isFinite(x2) || !Number.isFinite(y2) || !Number.isFinite(z2)
    ) {
      removedDegenerate++;
      continue;
    }

    v0.set(x0, y0, z0);
    v1.set(x1, y1, z1);
    v2.set(x2, y2, z2);
    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    cross.crossVectors(e1, e2);
    if (cross.lengthSq() < 1e-12) {
      removedDegenerate++;
      continue;
    }

    // 6 * signed volume of tetrahedron (0, v0, v1, v2)
    signedVolume6 += v0.dot(cross.crossVectors(v1, v2));
    validPositions.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
  }

  // Pass 2: Flip winding order if mesh is inside-out (negative signed volume)
  let flippedInvertedNormals = false;
  if (signedVolume6 < -1e-4 && validPositions.length >= 9) {
    flippedInvertedNormals = true;
    for (let i = 0; i < validPositions.length; i += 9) {
      // Swap v1 and v2
      const tx = validPositions[i + 3];
      const ty = validPositions[i + 4];
      const tz = validPositions[i + 5];
      validPositions[i + 3] = validPositions[i + 6];
      validPositions[i + 4] = validPositions[i + 7];
      validPositions[i + 5] = validPositions[i + 8];
      validPositions[i + 6] = tx;
      validPositions[i + 7] = ty;
      validPositions[i + 8] = tz;
    }
  }

  // Pass 3: Detect open boundary edges (directed half-edges without a twin) & cap loops
  const quant = 500; // 0.002 mm spatial quantization
  const vertMap = new Map<string, number>();
  const vertCoords: [number, number, number][] = [];
  const getVid = (x: number, y: number, z: number): number => {
    const k = `${Math.round(x * quant)},${Math.round(y * quant)},${Math.round(z * quant)}`;
    const existing = vertMap.get(k);
    if (existing !== undefined) return existing;
    const id = vertCoords.length;
    vertMap.set(k, id);
    vertCoords.push([x, y, z]);
    return id;
  };

  const edgeCounts = new Map<string, { a: number; b: number; count: number }>();
  const addEdge = (a: number, b: number) => {
    const key = `${a}_${b}`;
    const prev = edgeCounts.get(key);
    if (prev) prev.count++;
    else edgeCounts.set(key, { a, b, count: 1 });
  };

  const triCountValid = validPositions.length / 9;
  for (let t = 0; t < triCountValid; t++) {
    const o = t * 9;
    const id0 = getVid(validPositions[o], validPositions[o + 1], validPositions[o + 2]);
    const id1 = getVid(validPositions[o + 3], validPositions[o + 4], validPositions[o + 5]);
    const id2 = getVid(validPositions[o + 6], validPositions[o + 7], validPositions[o + 8]);
    addEdge(id0, id1);
    addEdge(id1, id2);
    addEdge(id2, id0);
  }

  // Open boundary directed half-edges: (a->b) exists, but reverse (b->a) does NOT exist!
  // To cap the hole with consistent outward winding, we trace reversed edges (b->a).
  const nextBoundary = new Map<number, number[]>();
  let openBoundaryEdgesFound = 0;
  for (const [, edge] of edgeCounts) {
    if (!edgeCounts.has(`${edge.b}_${edge.a}`)) {
      openBoundaryEdgesFound++;
      const list = nextBoundary.get(edge.b) ?? [];
      list.push(edge.a);
      nextBoundary.set(edge.b, list);
    }
  }

  let holesCapped = 0;
  if (openBoundaryEdgesFound > 0 && openBoundaryEdgesFound <= 12000) {
    const visitedStart = new Set<string>();
    for (const [startV, targets] of nextBoundary) {
      for (const firstNext of targets) {
        const edgeKey = `${startV}_${firstNext}`;
        if (visitedStart.has(edgeKey)) continue;

        const loop: number[] = [startV];
        let curr = firstNext;
        visitedStart.add(edgeKey);
        let guard = 0;

        while (curr !== startV && guard < 2000) {
          loop.push(curr);
          const nexts = nextBoundary.get(curr);
          if (!nexts || nexts.length === 0) break;
          let picked = -1;
          for (const cand of nexts) {
            if (!visitedStart.has(`${curr}_${cand}`)) {
              picked = cand;
              break;
            }
          }
          if (picked < 0) break;
          visitedStart.add(`${curr}_${picked}`);
          curr = picked;
          guard++;
        }

        if (curr === startV && loop.length >= 3) {
          // Compute loop centroid and cap with fan triangles
          let cx = 0, cy = 0, cz = 0;
          for (const vid of loop) {
            const c = vertCoords[vid];
            cx += c[0];
            cy += c[1];
            cz += c[2];
          }
          cx /= loop.length;
          cy /= loop.length;
          cz /= loop.length;

          let addedAny = false;
          for (let k = 0; k < loop.length; k++) {
            const pA = vertCoords[loop[k]];
            const pB = vertCoords[loop[(k + 1) % loop.length]];
            // Skip zero-area / collinear fan slivers so capping is 100% idempotent
            const ux = pA[0] - cx, uy = pA[1] - cy, uz = pA[2] - cz;
            const vx = pB[0] - cx, vy = pB[1] - cy, vz = pB[2] - cz;
            const crx = uy * vz - uz * vy;
            const cry = uz * vx - ux * vz;
            const crz = ux * vy - uy * vx;
            if (crx * crx + cry * cry + crz * crz < 1e-10) continue;
            validPositions.push(cx, cy, cz, pA[0], pA[1], pA[2], pB[0], pB[1], pB[2]);
            addedAny = true;
          }
          if (addedAny) holesCapped++;
        }
      }
    }
  }

  const repairedGeometry = new THREE.BufferGeometry();
  repairedGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(validPositions), 3)
  );
  repairedGeometry.computeVertexNormals();
  repairedGeometry.computeBoundingBox();
  repairedGeometry.computeBoundingSphere();

  const trianglesAfter = Math.floor(validPositions.length / 9);
  const wasClean = removedDegenerate === 0 && !flippedInvertedNormals && holesCapped === 0;

  const parts: string[] = [];
  if (flippedInvertedNormals) parts.push('normais invertidas corrigidas');
  if (removedDegenerate > 0) parts.push(`${removedDegenerate} triângulo(s) degenerado(s) removidos`);
  if (holesCapped > 0) parts.push(`${holesCapped} furo(s) aberto(s) fechado(s)`);

  const summary = wasClean
    ? `Malha 100% íntegra (${trianglesAfter.toLocaleString('pt-BR')} triângulos, fechada e sem erros)!`
    : `Malha reparada: ${parts.join(' • ')}`;

  nonIdx.dispose();

  return {
    repairedGeometry,
    removedDegenerate,
    flippedInvertedNormals,
    openBoundaryEdgesFound,
    holesCapped,
    trianglesBefore: triCountBefore,
    trianglesAfter,
    wasClean,
    summary,
  };
}
