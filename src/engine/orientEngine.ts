import * as THREE from 'three';
import { ModelInstance, PrinterProfile, Vec3 } from '../types/slicer';
import { getGeometry } from './geometryUtils';

export interface AutoOrientResult {
  rotation: Vec3;
  overhangReductionPct: number;
  estimatedHeightMm: number;
  angleSummary: string;
}

interface SampledTriangle {
  nx: number;
  ny: number;
  nz: number;
  area: number;
  detailWeight: number; // High for fine details (faces, fingers, feathers), low for flat cuts/backs
  cx: number;
  cy: number;
  cz: number;
}

/**
 * Pro Resin Miniature Auto-Orientation Engine:
 * Evaluates full 3D orientations (including 180° inversions + 25°–55° tilts) optimizing for:
 *  1) Protecting fine details (faces, fingers, hair, feathers) from downward-facing support marks
 *  2) Minimizing scattered downward islands (e.g. pointing feather tips & fingers UPWARD!)
 *  3) Placing heavier bulk / flat cut joints DOWNWARD toward the build plate
 *  4) Avoiding large flat faces parallel to the LCD (lower FEP peel force)
 *  5) Staying within printer build volume (when `printer` is provided)
 */
export function findOptimalOrientation(
  model: ModelInstance,
  overhangAngleDeg = 45,
  printer?: PrinterProfile
): AutoOrientResult | null {
  const geo = getGeometry(model.geometryId);
  if (!geo) return null;

  const pos = geo.getAttribute('position');
  if (!pos || pos.count < 3) return null;

  const triCount = Math.floor(pos.count / 3);
  const stride = Math.max(1, Math.floor(triCount / 2600));

  const tris: SampledTriangle[] = [];
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();

  const sx = Math.abs(model.scale[0]);
  const sy = Math.abs(model.scale[1]);
  const sz = Math.abs(model.scale[2]);

  let totalArea = 0;
  let comX = 0,
    comY = 0,
    comZ = 0;

  for (let t = 0; t < triCount; t += stride) {
    const i = t * 3;
    v0.fromBufferAttribute(pos, i).multiply(new THREE.Vector3(sx, sy, sz));
    v1.fromBufferAttribute(pos, i + 1).multiply(new THREE.Vector3(sx, sy, sz));
    v2.fromBufferAttribute(pos, i + 2).multiply(new THREE.Vector3(sx, sy, sz));

    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    n.crossVectors(e1, e2);
    const area = n.length() * 0.5;
    if (area < 1e-4) continue;
    n.normalize();

    const cx = (v0.x + v1.x + v2.x) / 3;
    const cy = (v0.y + v1.y + v2.y) / 3;
    const cz = (v0.z + v1.z + v2.z) / 3;

    // Fine sculpted triangles (eyelids, lips, fingers, feather tips) have tiny area -> high detailWeight!
    // Broad flat cut-faces & smooth backs have large area -> low detailWeight.
    const detailWeight = 1 / Math.sqrt(area + 0.08);

    tris.push({ nx: n.x, ny: n.y, nz: n.z, area, detailWeight, cx, cy, cz });
    totalArea += area;
    comX += cx * area;
    comY += cy * area;
    comZ += cz * area;
  }

  if (tris.length === 0 || totalArea <= 0) return null;
  comX /= totalArea;
  comY /= totalArea;
  comZ /= totalArea;

  // Detect if the model has a significant flat base (e.g. miniature round/square pedestal or flat cut joint).
  // Quantize triangle normals to ~10° buckets and find the largest planar cluster facing outward from the COM.
  const normalBuckets = new Map<string, { nx: number; ny: number; nz: number; area: number; cx: number; cy: number; cz: number }>();
  for (let i = 0; i < tris.length; i++) {
    const tr = tris[i];
    const kx = Math.round(tr.nx * 5);
    const ky = Math.round(tr.ny * 5);
    const kz = Math.round(tr.nz * 5);
    const key = `${kx},${ky},${kz}`;
    let b = normalBuckets.get(key);
    if (!b) {
      b = { nx: 0, ny: 0, nz: 0, area: 0, cx: 0, cy: 0, cz: 0 };
      normalBuckets.set(key, b);
    }
    b.nx += tr.nx * tr.area;
    b.ny += tr.ny * tr.area;
    b.nz += tr.nz * tr.area;
    b.cx += tr.cx * tr.area;
    b.cy += tr.cy * tr.area;
    b.cz += tr.cz * tr.area;
    b.area += tr.area;
  }

  let flatBaseNormal: THREE.Vector3 | null = null;
  let bestFlatArea = 0;
  for (const b of normalBuckets.values()) {
    if (b.area < totalArea * 0.02) continue; // Catch even 25mm/32mm pedestals on highly detailed miniatures!
    const avgN = new THREE.Vector3(b.nx, b.ny, b.nz);
    const coherence = avgN.length() / b.area; // ~1.0 means genuinely flat plane!
    if (coherence < 0.93) continue;
    avgN.normalize();
    // Must lie on the exterior of the model (outward from COM)
    const toPlane = new THREE.Vector3(
      b.cx / b.area - comX,
      b.cy / b.area - comY,
      b.cz / b.area - comZ
    );
    if (toPlane.dot(avgN) > 0 && b.area > bestFlatArea) {
      bestFlatArea = b.area;
      flatBaseNormal = avgN;
    }
  }

  const criticalCos = -Math.cos((overhangAngleDeg * Math.PI) / 180);

  const scoreOrientation = (rx: number, ry: number, rz: number) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
    const m = new THREE.Matrix4().makeRotationFromQuaternion(q);
    const e = m.elements;

    let minX = Infinity,
      maxX = -Infinity;
    let minY = Infinity,
      maxY = -Infinity;
    let minZ = Infinity,
      maxZ = -Infinity;

    let overhangArea = 0;
    let highOverhangCost = 0;
    let detailOverhangPenalty = 0;
    let upperDetailOverhangPenalty = 0;
    let flatPeelArea = 0;

    // Coarse 5mm XZ grid to count scattered downward-facing local minima (islands like feather tips & fingers!)
    const cellLowest = new Map<string, number>();

    // First pass: bounding box so we know exact normalized height (0 = bottom on plate, 1 = top)
    for (let i = 0; i < tris.length; i++) {
      const tr = tris[i];
      const wx = e[0] * tr.cx + e[4] * tr.cy + e[8] * tr.cz;
      const wy = e[1] * tr.cx + e[5] * tr.cy + e[9] * tr.cz;
      const wz = e[2] * tr.cx + e[6] * tr.cy + e[10] * tr.cz;
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wy < minY) minY = wy;
      if (wy > maxY) maxY = wy;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }

    const sizeX = maxX - minX;
    const sizeY = Math.max(1, maxY - minY);
    const sizeZ = maxZ - minZ;

    let bottomArea = 0;
    let topArea = 0;
    let upwardTopFlatArea = 0;

    for (let i = 0; i < tris.length; i++) {
      const tr = tris[i];
      const wx = e[0] * tr.cx + e[4] * tr.cy + e[8] * tr.cz;
      const wy = e[1] * tr.cx + e[5] * tr.cy + e[9] * tr.cz;
      const wz = e[2] * tr.cx + e[6] * tr.cy + e[10] * tr.cz;
      const relH = (wy - minY) / sizeY; // 0 = bottom, 1 = top

      if (relH <= 0.22) bottomArea += tr.area;
      if (relH >= 0.72) topArea += tr.area;

      const rny = e[1] * tr.nx + e[5] * tr.ny + e[9] * tr.nz;
      if (rny > 0.88 && relH >= 0.65) {
        // Giant flat face sitting at the TOP facing UP = upside-down pedestal!
        upwardTopFlatArea += tr.area * (1 + relH * 2);
      }
      if (rny <= criticalCos) {
        const oh = tr.area * (1 + Math.abs(rny) * 0.5);
        overhangArea += oh;
        // Overhangs high above the plate require tall, wobbly, resin-wasting supports (e.g. an upside-down base!)
        highOverhangCost += oh * (1 + relH * 2.4);

        // Strongly protect high-detail sculpted areas (faces, crowns, fingers, feathers) from facing down!
        const detCost = tr.area * tr.detailWeight * (1 + Math.abs(rny));
        detailOverhangPenalty += detCost;
        if (relH > 0.45) {
          upperDetailOverhangPenalty += detCost * 1.4;
        }

        const key = `${Math.floor(wx / 5)},${Math.floor(wz / 5)}`;
        const prev = cellLowest.get(key);
        if (prev === undefined || wy < prev) {
          cellLowest.set(key, wy);
        }
      }
      if (rny < -0.95) {
        // Flat faces parallel to the LCD create high peel force (especially bad if also high in the air!)
        flatPeelArea += tr.area * (1 + relH * 1.5);
      }
    }

    // Count local minima cells (tips pointing downward: fingers, feather tips, chin, hair strands)
    let downwardIslandCount = 0;
    for (const [key, yVal] of cellLowest.entries()) {
      const [cx, cz] = key.split(',').map(Number);
      let isLocalMin = true;
      for (let dx = -1; dx <= 1 && isLocalMin; dx++) {
        for (let dz = -1; dz <= 1 && isLocalMin; dz++) {
          if (dx === 0 && dz === 0) continue;
          const nb = cellLowest.get(`${cx + dx},${cz + dz}`);
          if (nb !== undefined && nb < yVal - 1.2) isLocalMin = false;
        }
      }
      if (isLocalMin) downwardIslandCount++;
    }

    // Center-of-mass relative height (0 = heavy bulk/base at bottom, 1 = heavy bulk at top -> MUST keep bulk DOWN!)
    const rotComY = e[1] * comX + e[5] * comY + e[9] * comZ;
    const comRatio = (rotComY - minY) / sizeY;

    // Inverted-pyramid penalty: prevents balancing a miniature on 2-3 tiny sword/crown tips with a heavy base on top!
    const topHeavyPenalty =
      (comRatio > 0.48 ? (comRatio - 0.48) * totalArea * 2.2 : 0) +
      (topArea > bottomArea * 1.4 ? (topArea - bottomArea * 1.4) * 1.35 : 0);

    // Printer build-volume fit penalty (allow up to width-2 / depth-2 so 35°-45° tilted busts fit!)
    let boundsPenalty = 0;
    let needsYaw90 = false;
    if (printer) {
      const maxW = printer.widthMm - 2;
      const maxD = printer.depthMm - 2;
      const maxH = printer.heightMm - 6;

      const penNormal =
        Math.max(0, sizeX - maxW) + Math.max(0, sizeZ - maxD) + Math.max(0, sizeY - maxH);
      const penSwapped =
        Math.max(0, sizeZ - maxW) + Math.max(0, sizeX - maxD) + Math.max(0, sizeY - maxH);

      if (penSwapped < penNormal - 0.5) {
        needsYaw90 = true;
        boundsPenalty = penSwapped * 600;
      } else {
        boundsPenalty = penNormal * 600;
      }
      if (!needsYaw90 && printer.widthMm > printer.depthMm && sizeZ > sizeX + 4 && sizeZ <= maxW && sizeX <= maxD) {
        needsYaw90 = true;
      }
    }

    // Scale-proportional inversion penalty (only when no flat base normal was detected;
    // when flatBaseNormal exists, qUpright + baseOrientationPenalty already guarantees upright orientation!)
    const isInverted = !flatBaseNormal && Math.abs(rx) > (100 * Math.PI) / 180;
    const inversionThreshold = isInverted ? totalArea * 0.28 + 350 : 0;

    // Hard physics guard when a flat base/pedestal is detected:
    // The base MUST stay at the bottom (ideally tilted 25°–50°, i.e. rotBaseNy in [-0.90, -0.60]),
    // NEVER flipped upside-down pointing upward!
    let baseOrientationPenalty = upwardTopFlatArea * 4.5;
    if (flatBaseNormal) {
      const rotBaseNy =
        e[1] * flatBaseNormal.x + e[5] * flatBaseNormal.y + e[9] * flatBaseNormal.z;
      if (rotBaseNy > -0.25) {
        // Base is sideways or upside-down at the top -> strictly forbidden!
        baseOrientationPenalty += 50000 + (rotBaseNy + 0.25) * 40000;
      } else if (rotBaseNy < -0.95) {
        // Base is completely flat parallel to LCD (0° tilt) -> mild nudge to tilt 25°–45° for lower peel force
        baseOrientationPenalty += bestFlatArea * 0.8;
      }
    }

    const cost =
      highOverhangCost * 1.15 +
      detailOverhangPenalty * 2.0 +
      upperDetailOverhangPenalty * 1.4 +
      downwardIslandCount * 42.0 +
      flatPeelArea * 1.8 +
      comRatio * totalArea * 0.45 +
      topHeavyPenalty +
      baseOrientationPenalty +
      sizeY * 0.8 +
      inversionThreshold +
      boundsPenalty;

    return { cost, overhangArea, height: sizeY, needsYaw90 };
  };

  const baseline = scoreOrientation(model.rotation[0], model.rotation[1], model.rotation[2]);

  // Build candidate set:
  // If a flat pedestal/base was detected (works for BOTH Z-up STLs AND ZBrush Y-up STLs!),
  // first compute `qUpright` aligning `flatBaseNormal -> (0, -1, 0)` so the base is ALWAYS at the bottom,
  // then test clean ergonomic tilts (0°, ±15°, ±25°, ±35°, ±45°, ±50°) relative to `qUpright`!
  const candidates: [number, number, number][] = [];
  const d2r = (d: number) => (d * Math.PI) / 180;
  const keepY = model.rotation[1];

  const tiltAngles = [-50, -40, -30, -20, -10, 0, 10, 20, 30, 40, 50];
  const sideAngles = [-40, -25, -12, 0, 12, 25, 40];

  if (flatBaseNormal) {
    const downVec = new THREE.Vector3(0, -1, 0);
    const qUpright = new THREE.Quaternion().setFromUnitVectors(
      flatBaseNormal.clone().normalize(),
      downVec
    );
    for (const dx of tiltAngles) {
      for (const dz of sideAngles) {
        if (Math.hypot(dx, dz) > 55) continue;
        const qTilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(d2r(dx), keepY, d2r(dz)));
        const qFinal = qTilt.multiply(qUpright.clone());
        const eu = new THREE.Euler().setFromQuaternion(qFinal, 'XYZ');
        candidates.push([eu.x, eu.y, eu.z]);
      }
    }
  } else {
    // Organic part without a flat pedestal: test upright tilts AND ±90° (for Y-up ZBrush parts)
    for (const dx of tiltAngles) {
      for (const dz of sideAngles) {
        if (Math.hypot(dx, dz) > 58) continue;
        candidates.push([d2r(dx), keepY, d2r(dz)]);
      }
    }
    for (const [dx, dz] of [
      [90, 0],
      [-90, 0],
      [0, 90],
      [0, -90],
      [90, 25],
      [90, -25],
      [-90, 25],
      [-90, -25],
    ]) {
      candidates.push([d2r(dx), keepY, d2r(dz)]);
    }
  }

  let bestRx = model.rotation[0];
  let bestRy = keepY;
  let bestRz = model.rotation[2];
  let bestScore = Infinity;
  let bestOverhang = baseline.overhangArea;
  let bestHeight = baseline.height;
  let bestNeedsYaw90 = false;

  for (const [rx, ry, rz] of candidates) {
    const res = scoreOrientation(rx, ry, rz);
    if (res.cost < bestScore) {
      bestScore = res.cost;
      bestRx = rx;
      bestRy = ry;
      bestRz = rz;
      bestOverhang = res.overhangArea;
      bestHeight = res.height;
      bestNeedsYaw90 = res.needsYaw90;
    }
  }

  // Local fine-tuning (±8° in 4° steps)
  const baseBestRx = bestRx;
  const baseBestRz = bestRz;
  for (const ddx of [-8, -4, 0, 4, 8]) {
    for (const ddz of [-8, -4, 0, 4, 8]) {
      const rx = baseBestRx + d2r(ddx);
      const rz = baseBestRz + d2r(ddz);
      const res = scoreOrientation(rx, bestRy, rz);
      if (res.cost < bestScore) {
        bestScore = res.cost;
        bestRx = rx;
        bestRz = rz;
        bestOverhang = res.overhangArea;
        bestHeight = res.height;
        bestNeedsYaw90 = res.needsYaw90;
      }
    }
  }

  // If aligning along the wider printer X-axis requires a 90° world-Y yaw, compose it cleanly!
  let finalRot: Vec3 = [bestRx, bestRy, bestRz];
  if (bestNeedsYaw90) {
    const qOrig = new THREE.Quaternion().setFromEuler(new THREE.Euler(bestRx, bestRy, bestRz));
    const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    const qFinal = qYaw.multiply(qOrig);
    const eFinal = new THREE.Euler().setFromQuaternion(qFinal, 'XYZ');
    finalRot = [eFinal.x, eFinal.y, eFinal.z];
  }

  const reductionPct =
    baseline.overhangArea > 0
      ? Math.max(0, ((baseline.overhangArea - bestOverhang) / baseline.overhangArea) * 100)
      : 0;

  const degX = Math.round((finalRot[0] * 180) / Math.PI);
  const degZ = Math.round((finalRot[2] * 180) / Math.PI);

  return {
    rotation: finalRot,
    overhangReductionPct: reductionPct,
    estimatedHeightMm: bestHeight,
    angleSummary: `X: ${degX}°, Y: ${degZ}°`,
  };
}
