import { BUILTIN_PRINTER_PRESETS } from './presets';
export type { ResinProfile } from './presets';
export {
  BUILTIN_PRINTER_PRESETS,
  BUILTIN_RESIN_PRESETS,
  loadCustomPrinters,
  saveCustomPrinters,
  loadCustomResins,
  saveCustomResins,
} from './presets';

export interface PrinterProfile {
  id: string;
  brand?: string;
  name: string;
  widthMm: number;   // X
  depthMm: number;   // Y (Z in Three.js)
  heightMm: number;  // Z (Y in Three.js)
  resX: number;
  resY: number;
  pixelSizeMm: number;
  outputFormat: string;
  /** True for Chitu printers whose physical LCD is portrait (e.g. LD-002H: 1620x2560) while the 3D bed is shown landscape */
  ctbPortraitLcd?: boolean;
  isCustom?: boolean;
}

export const PRINTER_PRESETS: PrinterProfile[] = BUILTIN_PRINTER_PRESETS;

export interface PrintSettings {
  layerHeightMm: number;
  bottomLayers: number;
  bottomExposureSec: number;
  normalExposureSec: number;
  liftDistanceMm: number;
  liftSpeedMmMin: number;
  retractSpeedMmMin: number;
  lightOffDelaySec: number;
  resinPricePerLiter: number;
  antiAliasingLevel: 1 | 2 | 4;
  /** Bottom-layer horizontal shrink (mm) to prevent elephant foot / tight pin joints (0.0 - 0.4 mm) */
  elephantFootCompMm?: number;
  /** Number of gradual exposure transition layers between bottom and normal layers (0 - 15) */
  transitionLayers?: number;
  /** Two-Stage Motion Control (TSMC): fast Stage-2 lift distance (mm, 0 = single stage) */
  liftDistance2Mm?: number;
  /** Two-Stage Motion Control (TSMC): fast Stage-2 lift speed (mm/min) */
  liftSpeed2MmMin?: number;
  /** Two-Stage Motion Control (TSMC): slow Stage-2 final retract speed (mm/min) */
  retractSpeed2MmMin?: number;
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  layerHeightMm: 0.05,
  bottomLayers: 6,
  bottomExposureSec: 15,
  normalExposureSec: 2.0,
  liftDistanceMm: 6,
  liftSpeedMmMin: 65,
  retractSpeedMmMin: 150,
  lightOffDelaySec: 1.5,
  resinPricePerLiter: 180,
  antiAliasingLevel: 2,
  elephantFootCompMm: 0.15,
  transitionLayers: 6,
  liftDistance2Mm: 3,
  liftSpeed2MmMin: 180,
  retractSpeed2MmMin: 50,
};

export type SupportStyle = 'eco-tree' | 'light' | 'medium' | 'heavy';

export interface SupportSettings {
  style: SupportStyle;
  overhangAngleDeg: number;
  density: number; // 0.2 - 1.0
  tipDiameterMm: number;
  tipPenetrationMm: number; // 0.0 - 0.6 mm into model along -normal
  tipLengthMm: number;      // 0.8 - 4.5 mm tapered tip neck length
  solidAnchorBoost: number; // 0.0 - 0.6 extra tip boost on solid heavy parts
  shaftDiameterMm: number;
  baseDiameterMm: number;
  baseHeightMm: number;
  zLiftMm: number;
  enableMerging: boolean;
  mergeRadiusMm: number;
  enableCrossBracing: boolean;
  braceRadiusMm: number;
  braceDiameterMm: number;
  protectIslands: boolean;
  enableUnifiedRaft: boolean;
  raftThicknessMm: number;
  enableMiniSupports: boolean;
  enableInternalSupports: boolean;
}

export const SUPPORT_PRESETS: Record<SupportStyle, Partial<SupportSettings>> = {
  'eco-tree': {
    style: 'eco-tree',
    tipDiameterMm: 0.30,
    tipPenetrationMm: 0.14,
    shaftDiameterMm: 1.05,
    baseDiameterMm: 3.0,
    baseHeightMm: 0.7,
    enableMerging: true,
    mergeRadiusMm: 11,
    enableCrossBracing: true,
    braceRadiusMm: 16,
    braceDiameterMm: 0.62,
  },
  light: {
    style: 'light',
    tipDiameterMm: 0.24,
    tipPenetrationMm: 0.10,
    shaftDiameterMm: 0.85,
    baseDiameterMm: 2.4,
    baseHeightMm: 0.6,
    enableMerging: true,
    mergeRadiusMm: 9,
    enableCrossBracing: true,
    braceRadiusMm: 14,
    braceDiameterMm: 0.55,
  },
  medium: {
    style: 'medium',
    tipDiameterMm: 0.42,
    tipPenetrationMm: 0.18,
    shaftDiameterMm: 1.25,
    baseDiameterMm: 3.4,
    baseHeightMm: 0.8,
    enableMerging: true,
    mergeRadiusMm: 10,
    enableCrossBracing: true,
    braceRadiusMm: 15,
    braceDiameterMm: 0.7,
  },
  heavy: {
    style: 'heavy',
    tipDiameterMm: 0.60,
    tipPenetrationMm: 0.24,
    shaftDiameterMm: 1.7,
    baseDiameterMm: 4.4,
    baseHeightMm: 1.0,
    enableMerging: false,
    mergeRadiusMm: 6,
    enableCrossBracing: true,
    braceRadiusMm: 18,
    braceDiameterMm: 0.85,
  },
};

export const DEFAULT_SUPPORT_SETTINGS: SupportSettings = {
  style: 'eco-tree',
  overhangAngleDeg: 45,
  density: 0.55,
  tipDiameterMm: 0.30,
  tipPenetrationMm: 0.14,
  tipLengthMm: 2.2,
  solidAnchorBoost: 0.30,
  shaftDiameterMm: 1.05,
  baseDiameterMm: 3.0,
  baseHeightMm: 0.7,
  zLiftMm: 5.0,
  enableMerging: true,
  mergeRadiusMm: 11,
  enableCrossBracing: true,
  braceRadiusMm: 16,
  braceDiameterMm: 0.62,
  protectIslands: true,
  enableUnifiedRaft: true,
  raftThicknessMm: 0.9,
  enableMiniSupports: true,
  enableInternalSupports: false,
};

const SUPPORT_SETTINGS_KEY = 'resinflow_support_settings_v1';

export function loadSavedSupportSettings(): SupportSettings {
  try {
    const raw = localStorage.getItem(SUPPORT_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SUPPORT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<SupportSettings>;
    return { ...DEFAULT_SUPPORT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SUPPORT_SETTINGS };
  }
}

export function saveSupportSettings(settings: SupportSettings): void {
  try {
    localStorage.setItem(SUPPORT_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export type Vec3 = [number, number, number];

export interface DrainHole {
  id: string;
  localPoint: Vec3;
  localNormal: Vec3;
  diameterMm: number;
  depthMm: number;
}

export interface HollowConfig {
  enabled: boolean;
  wallThicknessMm: number;
  quality: 'fast' | 'medium' | 'high';
  savedVolumeMm3: number;
  savingsPercent: number;
}

export interface SupportBlockerZone {
  id: string;
  localCenter: Vec3;
  radiusMm: number;
}

export interface ModelInstance {
  id: string;
  name: string;
  geometryId: string;
  originalGeometryId: string;
  position: Vec3; // Three.js coords: [X, Y (height), Z (depth)]
  rotation: Vec3; // radians
  scale: Vec3;
  baseVolumeMm3: number;
  originalVolumeMm3: number;
  baseSize: Vec3; // [widthX, heightY, depthZ] at scale 1
  /** Original mesh center in STL/OBJ world coordinates (Y-up) before centering, used to reconstruct assembled height */
  originalCenter?: Vec3;
  color: string;
  hollow: HollowConfig;
  drainHoles: DrainHole[];
  blockedZones?: SupportBlockerZone[];
}

export interface SupportStrut {
  id: string;
  start: Vec3;
  end: Vec3;
  startRadius: number;
  endRadius: number;
  kind: 'tip' | 'branch' | 'trunk' | 'base' | 'brace';
}

export interface SupportItem {
  id: string;
  modelId: string;
  contactPoint: Vec3;
  contactNormal: Vec3;
  tipEndPoint: Vec3;
  trunkId: string;
  isIsland: boolean;
  isMiniSupport?: boolean;
  miniAnchorPoint?: Vec3; // part-to-part anchor on lower solid surface
  isInternal?: boolean;
  loadClass: 'light' | 'medium' | 'heavy';
  tipRadius: number;
  branchRadius: number;
  penetrationMm?: number;
  /** Optional ORA-style sliding Knot height along the host trunk's vertical axis */
  knotY?: number;
}

export interface SupportTrunk {
  id: string;
  topPoint: Vec3; // junction where branches meet
  basePoint: Vec3; // on build plate (y = 0)
  radius: number;
  baseRadius: number;
  baseHeight: number;
  supportIds: string[];
}

export interface SupportBrace {
  id: string;
  trunkAId: string;
  trunkBId: string;
  start: Vec3;
  end: Vec3;
  radius: number;
}

export interface SupportStats {
  totalSupports: number;
  islandCount: number;
  overhangCount: number;
  miniSupportCount: number;
  trunkCount: number;
  braceCount: number;
  straightVolumeMm3: number;
  optimizedVolumeMm3: number;
  savingsPercent: number;
}

export interface Plate {
  id: string;
  name: string;
  models: ModelInstance[];
  supports: SupportItem[];
  trunks: SupportTrunk[];
  braces: SupportBrace[];
  unifiedRaft: boolean;
  raftThicknessMm: number;
  supportStats: SupportStats;
}

export interface PlateMetrics {
  plateId: string;
  plateName: string;
  modelCount: number;
  supportCount: number;
  modelVolumeMl: number;
  supportVolumeMl: number;
  totalVolumeMl: number;
  estimatedCost: number;
  maxHeightMm: number;
  layerCount: number;
  estimatedTimeSec: number;
  outOfBounds: boolean;
}

export type ActiveTool =
  | 'select'
  | 'move'
  | 'rotate'
  | 'scale'
  | 'add-support'
  | 'add-micro-support'
  | 'delete-support'
  | 'add-hole'
  | 'paint-split'
  | 'measure'
  | 'lay-flat'
  | 'block-support'
  | 'add-branch';

export type ViewMode = 'single' | 'overview';
