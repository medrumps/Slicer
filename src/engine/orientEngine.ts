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
    let detailOverhangPenalty = 0;
    let upperDetailOverhangPenalty = 0;
    let flatPeelArea = 0;

    // Coarse 5mm XZ grid to count scattered downward-facing local minima (islands like feather tips & fingers!)
    const cellLowest = new Map<string, number>();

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

      const rny = e[1] * tr.nx + e[5] * tr.ny + e[9] * tr.nz;
      if (rny <= criticalCos) {
        overhangArea += tr.area * (1 + Math.abs(rny) * 0.5);
        // Strongly protect high-detail sculpted areas (faces, hood rims, fingers, feathers) from facing down!
        const detCost = tr.area * tr.detailWeight * (1 + Math.abs(rny));
        detailOverhangPenalty += detCost;
        // Overhangs high up on the model (like hood rims over eyes or chins over chests) force ugly long/mini supports!
        if (wy > 0) {
          upperDetailOverhangPenalty += detCost * 1.4;
        }

        const key = `${Math.floor(wx / 5)},${Math.floor(wz / 5)}`;
        const prev = cellLowest.get(key);
        if (prev === undefined || wy < prev) {
          cellLowest.set(key, wy);
        }
      }
      if (rny < -0.95) {
        flatPeelArea += tr.area;
      }
    }

    const sizeX = maxX - minX;
    const sizeY = Math.max(1, maxY - minY);
    const sizeZ = maxZ - minZ;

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

    // Center-of-mass relative height (0 = heavy bulk at bottom, 1 = heavy bulk at top -> prefer bulk DOWN!)
    const rotComY = e[1] * comX + e[5] * comY + e[9] * comZ;
    const comRatio = (rotComY - minY) / sizeY; // lower is better (bulk at bottom, fine tips pointing up!)

    // Printer build-volume fit penalty (allow up to width-2 / depth-2 so 40°-45° tilted busts fit!)
    // Also test if rotating 90° around Y (swapping sizeX <-> sizeZ) makes it fit cleanly!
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
      // Strongly prefer aligning the longer horizontal axis along the wider printer axis (X=130mm)
      if (!needsYaw90 && printer.widthMm > printer.depthMm && sizeZ > sizeX + 4 && sizeZ <= maxW && sizeX <= maxD) {
        needsYaw90 = true;
      }
    }

    // Mild inversion penalty: only flip a piece 180° upside-down when it genuinely eliminates
    // many scattered downward tips (like feather tips on wings or downward fingers on arms),
    // rather than flipping an upright bust/torso onto its head!
    const isInverted = Math.abs(rx) > (100 * Math.PI) / 180;
    const inversionThreshold = isInverted ? 220 : 0;

    const cost =
      overhangArea * 1.1 +
      detailOverhangPenalty * 2.1 + // Protects faces, fingers, feathers!
      upperDetailOverhangPenalty * 1.5 + // Penalizes hood-over-face / chin-over-chest overhangs!
      downwardIslandCount * 58.0 + // Huge incentive to point feathers & fingers UPWARD!
      flatPeelArea * 1.6 +
      comRatio * totalArea * 0.14 +
      sizeY * 0.6 +
      inversionThreshold +
      boundsPenalty;

    return { cost, overhangArea, height: sizeY, needsYaw90 };
  };

  const baseline = scoreOrientation(model.rotation[0], model.rotation[1], model.rotation[2]);

  // Comprehensive candidate set:
  // Includes upright tilts (tilting back/forward/sideways 25°..55° so faces point UP!)
  // AND 180° inverted + tilted orientations (so wings & arms with downward feathers/fingers flip UPWARD!)
  const candidates: [number, number, number][] = [];
  const d2r = (d: number) => (d * Math.PI) / 180;
  const keepY = model.rotation[1];

  // Upright & tilted orientations
  for (const dx of [-55, -40, -30, -20, 0, 20, 30, 40, 55]) {
    for (const dz of [-45, -25, 0, 25, 45]) {
      candidates.push([d2r(dx), keepY, d2r(dz)]);
    }
  }
  // Inverted (180° flip) & tilted orientations (crucial for wings & arms!)
  for (const dx of [135, 150, 165, 180, -165, -150, -135]) {
    for (const dz of [-35, -18, 0, 18, 35]) {
      candidates.push([d2r(dx), keepY, d2r(dz)]);
    }
  }
  // 90° side-lay orientations (great for wide bases like skirt base!)
  for (const [dx, dz] of [
    [90, 0],
    [-90, 0],
    [0, 90],
    [0, -90],
    [90, 30],
    [90, -30],
    [-90, 30],
    [-90, -30],
  ]) {
    candidates.push([d2r(dx), keepY, d2r(dz)]);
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
