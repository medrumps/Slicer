import {
  Plate,
  PlateMetrics,
  PrinterProfile,
  PrintSettings,
  SupportBrace,
  SupportItem,
  SupportTrunk,
  Vec3,
} from '../types/slicer';
import { computeModelWorldBounds, getPlateOutOfBoundsViolations } from './nestingEngine';

function dist3(a: Vec3, b: Vec3): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Volume of a truncated cone (frustum) in mm^3 */
export function frustumVolumeMm3(r1: number, r2: number, h: number): number {
  return (Math.PI * h * (r1 * r1 + r1 * r2 + r2 * r2)) / 3;
}

export function computeSupportsVolumeMm3(
  supports: SupportItem[],
  trunks: SupportTrunk[],
  braces: SupportBrace[]
): number {
  let vol = 0;
  const trunkMap = new Map<string, SupportTrunk>();
  for (const t of trunks) {
    trunkMap.set(t.id, t);
    const trunkH = dist3(t.topPoint, [t.basePoint[0], t.baseHeight, t.basePoint[2]]);
    vol += frustumVolumeMm3(t.radius, t.radius * 1.08, Math.max(0, trunkH));
    // Base pad (raft disc)
    vol += frustumVolumeMm3(t.baseRadius, t.baseRadius * 0.85, t.baseHeight);
    // Junction sphere
    vol += (4 / 3) * Math.PI * Math.pow(t.radius * 1.1, 3);
  }

  for (const s of supports) {
    const tipH = dist3(s.contactPoint, s.tipEndPoint);
    vol += frustumVolumeMm3(s.tipRadius, s.branchRadius, tipH);
    if (s.isMiniSupport && s.miniAnchorPoint) {
      const miniH = dist3(s.tipEndPoint, s.miniAnchorPoint);
      vol += frustumVolumeMm3(s.branchRadius, s.tipRadius * 1.1, miniH);
      continue;
    }
    const trunk = trunkMap.get(s.trunkId);
    if (trunk) {
      const branchH = dist3(s.tipEndPoint, trunk.topPoint);
      if (branchH > 0.05) {
        vol += frustumVolumeMm3(s.branchRadius, Math.max(s.branchRadius, trunk.radius * 0.9), branchH);
      }
    }
  }

  for (const b of braces) {
    const h = dist3(b.start, b.end);
    vol += frustumVolumeMm3(b.radius, b.radius, h);
  }

  return vol;
}

/**
 * Trapezoidal Z-axis stepper motion time (seconds) accounting for real firmware acceleration/deceleration.
 * Chitu / Creality / Elegoo Z-leadscrews accelerate at ~3.5 mm/s² (not instantaneous).
 */
function trapezoidalMoveTimeSec(distanceMm: number, speedMmMin: number, accelMmS2 = 3.5): number {
  const d = Math.max(0, distanceMm);
  const v = Math.max(0.05, speedMmMin / 60); // mm/s
  if (d <= 0) return 0;
  const accelDist = (v * v) / accelMmS2; // distance needed to accelerate + decelerate
  if (d >= accelDist) {
    return d / v + v / accelMmS2;
  }
  return 2 * Math.sqrt(d / accelMmS2);
}

export function calculatePlateMetrics(
  plate: Plate,
  settings: PrintSettings,
  printer: PrinterProfile
): PlateMetrics {
  let modelVolumeMm3 = 0;
  let maxHeightMm = 0;

  for (const m of plate.models) {
    const scaleVol = Math.abs(m.scale[0] * m.scale[1] * m.scale[2]);
    modelVolumeMm3 += m.baseVolumeMm3 * scaleVol;
    const b = computeModelWorldBounds(m);
    if (b.maxY > maxHeightMm) maxHeightMm = b.maxY;
  }

  const outOfBounds = getPlateOutOfBoundsViolations(plate, printer).length > 0;

  const supportVolumeMm3 = computeSupportsVolumeMm3(
    plate.supports,
    plate.trunks,
    plate.braces
  );

  const modelVolumeMl = modelVolumeMm3 / 1000;
  const supportVolumeMl = supportVolumeMm3 / 1000;
  const totalVolumeMl = modelVolumeMl + supportVolumeMl;
  const estimatedCost = (totalVolumeMl / 1000) * settings.resinPricePerLiter;

  const layerCount =
    maxHeightMm > 0 ? Math.ceil(maxHeightMm / Math.max(0.01, settings.layerHeightMm)) : 0;

  let estimatedTimeSec = 0;
  if (layerCount > 0) {
    // Realistic Chitu MSLA timing:
    // 1. Trapezoidal Z-stepper acceleration/deceleration (~3.5 mm/s²) on Stage-1 + optional Stage-2 (TSMC)
    // 2. Per-layer USB .ctb decode + FPGA/LCD frame push + UV settle (~0.46s/layer)
    // 3. Initial Z-homing + final Z-park (~45s per plate)
    const liftDist2 = Math.max(0, settings.liftDistance2Mm ?? 0);
    const liftTimeSec =
      trapezoidalMoveTimeSec(settings.liftDistanceMm, settings.liftSpeedMmMin) +
      (liftDist2 > 0
        ? trapezoidalMoveTimeSec(liftDist2, settings.liftSpeed2MmMin ?? 180)
        : 0);
    const retractTimeSec =
      liftDist2 > 0
        ? trapezoidalMoveTimeSec(liftDist2, settings.retractSpeedMmMin) +
          trapezoidalMoveTimeSec(settings.liftDistanceMm, settings.retractSpeed2MmMin ?? 65)
        : trapezoidalMoveTimeSec(settings.liftDistanceMm, settings.retractSpeedMmMin);

    const firmwareLcdOverheadSec = 0.46;
    const homingAndParkSec = 45;
    const cycleOverhead =
      liftTimeSec + retractTimeSec + settings.lightOffDelaySec + firmwareLcdOverheadSec;

    const bottomCount = Math.min(layerCount, settings.bottomLayers);
    const transCount = Math.min(
      Math.max(0, layerCount - bottomCount),
      Math.max(0, Math.round(settings.transitionLayers ?? 0))
    );
    const normalCount = Math.max(0, layerCount - bottomCount - transCount);

    // Transition layers interpolate linearly between bottomExposureSec and normalExposureSec (average = midpoint)
    const avgTransExp = (settings.bottomExposureSec + settings.normalExposureSec) * 0.5;

    estimatedTimeSec =
      homingAndParkSec +
      bottomCount * (settings.bottomExposureSec + cycleOverhead) +
      transCount * (avgTransExp + cycleOverhead) +
      normalCount * (settings.normalExposureSec + cycleOverhead);
  }

  return {
    plateId: plate.id,
    plateName: plate.name,
    modelCount: plate.models.length,
    supportCount: plate.supports.length,
    modelVolumeMl,
    supportVolumeMl,
    totalVolumeMl,
    estimatedCost,
    maxHeightMm,
    layerCount,
    estimatedTimeSec,
    outOfBounds,
  };
}

export function formatDuration(seconds: number): string {
  if (seconds <= 0) return '0m';
  const totalMins = Math.round(seconds / 60);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs === 0) return `${mins}m`;
  return `${hrs}h ${mins.toString().padStart(2, '0')}m`;
}
