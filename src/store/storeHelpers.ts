import {
  ActiveTool,
  DEFAULT_SUPPORT_SETTINGS,
  HollowConfig,
  ModelInstance,
  Plate,
  PrinterProfile,
  PrintSettings,
  ResinProfile,
  SupportBrace,
  SupportItem,
  SupportSettings,
  SupportStyle,
  SupportTrunk,
  Vec3,
  ViewMode,
} from '../types/slicer';
import { createDemoGeometry, registerGeometry } from '../engine/geometryUtils';
import { computeSupportStats, generateSmartSupportsForPlate } from '../engine/supportEngine';
import { DetectedIsland3D } from '../engine/islandScanner';

export const MODEL_COLORS = ['#60a5fa', '#38bdf8', '#818cf8', '#34d399', '#a78bfa', '#f472b6'];

let uidCounter = 1;
export const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${uidCounter++}`;

export const emptyStats = () => ({
  totalSupports: 0,
  islandCount: 0,
  overhangCount: 0,
  miniSupportCount: 0,
  trunkCount: 0,
  braceCount: 0,
  straightVolumeMm3: 0,
  optimizedVolumeMm3: 0,
  savingsPercent: 0,
});

export const defaultHollow = (): HollowConfig => ({
  enabled: false,
  wallThicknessMm: 2.0,
  quality: 'medium',
  savedVolumeMm3: 0,
  savingsPercent: 0,
});

export interface HistorySnapshot {
  plates: Plate[];
  activePlateId: string;
}

export interface ClipboardEntry {
  model: ModelInstance;
  supports: SupportItem[];
  trunks: SupportTrunk[];
  braces: SupportBrace[];
}

export function extractSupportsForModel(
  plate: Plate,
  modelId: string
): Omit<ClipboardEntry, 'model'> {
  const supports = plate.supports.filter((s) => s.modelId === modelId);
  const supIds = new Set(supports.map((s) => s.id));
  const trunks = plate.trunks.filter(
    (t) => t.supportIds.length > 0 && t.supportIds.every((sid) => supIds.has(sid))
  );
  const trunkIds = new Set(trunks.map((t) => t.id));
  const braces = plate.braces.filter(
    (b) => trunkIds.has(b.trunkAId) && trunkIds.has(b.trunkBId)
  );
  return {
    supports: supports.map((s) => ({
      ...s,
      contactPoint: [...s.contactPoint] as Vec3,
      contactNormal: [...s.contactNormal] as Vec3,
      tipEndPoint: [...s.tipEndPoint] as Vec3,
      miniAnchorPoint: s.miniAnchorPoint ? ([...s.miniAnchorPoint] as Vec3) : undefined,
    })),
    trunks: trunks.map((t) => ({
      ...t,
      topPoint: [...t.topPoint] as Vec3,
      basePoint: [...t.basePoint] as Vec3,
      supportIds: [...t.supportIds],
    })),
    braces: braces.map((b) => ({
      ...b,
      start: [...b.start] as Vec3,
      end: [...b.end] as Vec3,
    })),
  };
}

export function cloneSupportsWithOffset(
  bundle: Omit<ClipboardEntry, 'model'>,
  newModelId: string,
  dx: number,
  dy: number,
  dz: number
): Omit<ClipboardEntry, 'model'> {
  const supIdMap = new Map<string, string>();
  const trunkIdMap = new Map<string, string>();

  for (const s of bundle.supports) supIdMap.set(s.id, uid('sup'));
  for (const t of bundle.trunks) trunkIdMap.set(t.id, uid('trk'));

  const shift = (p: Vec3): Vec3 => [p[0] + dx, p[1] + dy, p[2] + dz];

  const supports: SupportItem[] = bundle.supports.map((s) => ({
    ...s,
    id: supIdMap.get(s.id)!,
    modelId: newModelId,
    trunkId: s.trunkId === 'mini' ? 'mini' : trunkIdMap.get(s.trunkId) ?? s.trunkId,
    contactPoint: shift(s.contactPoint),
    contactNormal: [...s.contactNormal] as Vec3,
    tipEndPoint: shift(s.tipEndPoint),
    miniAnchorPoint: s.miniAnchorPoint ? shift(s.miniAnchorPoint) : undefined,
  }));

  const trunks: SupportTrunk[] = bundle.trunks.map((t) => ({
    ...t,
    id: trunkIdMap.get(t.id)!,
    topPoint: shift(t.topPoint),
    basePoint: [t.basePoint[0] + dx, 0, t.basePoint[2] + dz] as Vec3,
    supportIds: t.supportIds.map((sid) => supIdMap.get(sid) ?? sid),
  }));

  const braces: SupportBrace[] = bundle.braces.map((b) => ({
    ...b,
    id: uid('brc'),
    trunkAId: trunkIdMap.get(b.trunkAId) ?? b.trunkAId,
    trunkBId: trunkIdMap.get(b.trunkBId) ?? b.trunkBId,
    start: shift(b.start),
    end: shift(b.end),
  }));

  return { supports, trunks, braces };
}

export function clonePlatesForHistory(plates: Plate[]): Plate[] {
  return structuredClone(plates);
}

export function removeSupportsForModel(
  plate: Plate,
  modelId: string,
  settings: SupportSettings
): Pick<Plate, 'supports' | 'trunks' | 'braces' | 'supportStats'> {
  const supports = plate.supports.filter((s) => s.modelId !== modelId);
  const activeTrunkIds = new Set(supports.map((s) => s.trunkId));
  const trunks = plate.trunks
    .filter((t) => activeTrunkIds.has(t.id))
    .map((t) => ({
      ...t,
      supportIds: t.supportIds.filter((sid) => supports.some((s) => s.id === sid)),
    }));
  const validTrunkIds = new Set(trunks.map((t) => t.id));
  const braces = plate.braces.filter(
    (b) => validTrunkIds.has(b.trunkAId) && validTrunkIds.has(b.trunkBId)
  );
  return {
    supports,
    trunks,
    braces,
    supportStats: computeSupportStats(supports, trunks, braces, settings),
  };
}

export function translateSupportsForModel(
  plate: Plate,
  modelId: string,
  dx: number,
  dy: number,
  dz: number,
  settings: SupportSettings
): Pick<Plate, 'supports' | 'trunks' | 'braces' | 'supportStats'> {
  if (Math.abs(dx) < 1e-5 && Math.abs(dy) < 1e-5 && Math.abs(dz) < 1e-5) {
    return {
      supports: plate.supports,
      trunks: plate.trunks,
      braces: plate.braces,
      supportStats: plate.supportStats,
    };
  }

  const movedTrunkIds = new Set<string>();
  const supports = plate.supports.map((s) => {
    if (s.modelId !== modelId) return s;
    movedTrunkIds.add(s.trunkId);
    return {
      ...s,
      contactPoint: [
        s.contactPoint[0] + dx,
        Math.max(0.1, s.contactPoint[1] + dy),
        s.contactPoint[2] + dz,
      ] as Vec3,
      tipEndPoint: [
        s.tipEndPoint[0] + dx,
        Math.max(settings.baseHeightMm + 0.2, s.tipEndPoint[1] + dy),
        s.tipEndPoint[2] + dz,
      ] as Vec3,
    };
  });

  if (movedTrunkIds.size === 0) {
    return {
      supports: plate.supports,
      trunks: plate.trunks,
      braces: plate.braces,
      supportStats: plate.supportStats,
    };
  }

  const trunks = plate.trunks.map((t) => {
    if (!movedTrunkIds.has(t.id)) return t;
    return {
      ...t,
      basePoint: [t.basePoint[0] + dx, 0, t.basePoint[2] + dz] as Vec3,
      topPoint: [
        t.topPoint[0] + dx,
        Math.max(t.baseHeight + 0.35, t.topPoint[1] + dy),
        t.topPoint[2] + dz,
      ] as Vec3,
    };
  });

  const trunkMap = new Map(trunks.map((t) => [t.id, t]));
  const braces = plate.braces
    .map((b) => {
      const aMoved = movedTrunkIds.has(b.trunkAId);
      const bMoved = movedTrunkIds.has(b.trunkBId);
      if (!aMoved && !bMoved) return b;
      return {
        ...b,
        start: aMoved
          ? ([b.start[0] + dx, b.start[1] + dy, b.start[2] + dz] as Vec3)
          : b.start,
        end: bMoved ? ([b.end[0] + dx, b.end[1] + dy, b.end[2] + dz] as Vec3) : b.end,
      };
    })
    .filter((b) => {
      const ta = trunkMap.get(b.trunkAId);
      const tb = trunkMap.get(b.trunkBId);
      if (!ta || !tb) return false;
      const minY = settings.baseHeightMm + 0.3;
      return (
        b.start[1] >= minY &&
        b.end[1] >= minY &&
        b.start[1] <= ta.topPoint[1] + 0.1 &&
        b.end[1] <= tb.topPoint[1] + 0.1
      );
    });

  return {
    supports,
    trunks,
    braces,
    supportStats: computeSupportStats(supports, trunks, braces, settings),
  };
}

export function createInitialPlates(): { plates: Plate[]; activePlateId: string } {
  const bust = createDemoGeometry('miniature-bust');
  const bustGeoId = uid('geo');
  registerGeometry(bustGeoId, bust.geometry);

  const arch = createDemoGeometry('overhang-arch');
  const archGeoId = uid('geo');
  registerGeometry(archGeoId, arch.geometry);

  const plate1Id = 'plate_1';
  const plate2Id = 'plate_2';

  const bustModel: ModelInstance = {
    id: uid('mdl'),
    name: bust.name,
    geometryId: bustGeoId,
    originalGeometryId: bustGeoId,
    position: [0, bust.size[1] / 2 + 5, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    baseVolumeMm3: bust.volumeMm3,
    originalVolumeMm3: bust.volumeMm3,
    baseSize: bust.size,
    color: MODEL_COLORS[0],
    hollow: defaultHollow(),
    drainHoles: [],
  };

  const archModel: ModelInstance = {
    id: uid('mdl'),
    name: arch.name,
    geometryId: archGeoId,
    originalGeometryId: archGeoId,
    position: [0, arch.size[1] / 2 + 5, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    baseVolumeMm3: arch.volumeMm3,
    originalVolumeMm3: arch.volumeMm3,
    baseSize: arch.size,
    color: MODEL_COLORS[1],
    hollow: defaultHollow(),
    drainHoles: [],
  };

  const p1Sup = generateSmartSupportsForPlate([bustModel], DEFAULT_SUPPORT_SETTINGS);

  const plates: Plate[] = [
    {
      id: plate1Id,
      name: 'Placa 1',
      models: [bustModel],
      supports: p1Sup.supports,
      trunks: p1Sup.trunks,
      braces: p1Sup.braces,
      unifiedRaft: DEFAULT_SUPPORT_SETTINGS.enableUnifiedRaft,
      raftThicknessMm: DEFAULT_SUPPORT_SETTINGS.raftThicknessMm,
      supportStats: p1Sup.stats,
    },
    {
      id: plate2Id,
      name: 'Placa 2',
      models: [archModel],
      supports: [],
      trunks: [],
      braces: [],
      unifiedRaft: DEFAULT_SUPPORT_SETTINGS.enableUnifiedRaft,
      raftThicknessMm: DEFAULT_SUPPORT_SETTINGS.raftThicknessMm,
      supportStats: emptyStats(),
    },
  ];

  return { plates, activePlateId: plate1Id };
}

export interface SlicerState {
  printer: PrinterProfile;
  customPrinters: PrinterProfile[];
  activeResinId: string;
  customResins: ResinProfile[];
  printSettings: PrintSettings;
  supportSettings: SupportSettings;
  plates: Plate[];
  activePlateId: string;
  viewMode: ViewMode;
  activeTool: ActiveTool;
  selectionMode: 'single' | 'multi';
  selectedModelId: string | null;
  selectedModelIds: string[];
  selectedSupportIds: string[];
  activeSupportSection: 'tip' | 'branch' | 'trunk' | 'base';
  clipboardModels: ClipboardEntry[];
  measurePoints: Vec3[];
  detectedIslands3D: DetectedIsland3D[];
  cameraFocusRequest: { point: Vec3; seq: number } | null;
  showOverhangHeatmap: boolean;
  showBuildVolume: boolean;
  supportVisibility: 'all' | 'tips-only' | 'hidden';
  assemblyPreview: boolean;
  assemblyRotateX90: boolean;
  xrayMode: boolean;
  clippingPercent: number;
  clippingInverted: boolean;
  hollowWallMm: number;
  hollowQuality: 'fast' | 'medium' | 'high';
  drainHoleDiameterMm: number;
  drainHoleDepthMm: number;
  paintBrushRadiusMm: number;
  paintActiveRegion: number;
  paintAutoCount: number;
  selectedPaintRegions: number[];
  paintVersion: number;
  statusMessage: string | null;
  loadingBanner: string | null;
  loadingTitle: string | null;
  loadingProgress: number | null;
  historyPast: HistorySnapshot[];
  historyFuture: HistorySnapshot[];

  // Plate & Project Actions
  undo: () => void;
  redo: () => void;
  saveProject: () => void;
  loadProject: (file: File) => Promise<void>;
  loadFallenAngelChallenge: () => Promise<void>;
  setPrinter: (printerId: string) => void;
  addCustomPrinter: (printer: Omit<PrinterProfile, 'id' | 'isCustom' | 'pixelSizeMm'>) => void;
  deleteCustomPrinter: (printerId: string) => void;
  selectResinProfile: (resinId: string) => void;
  saveCurrentAsResinProfile: (name: string, description?: string) => void;
  deleteCustomResin: (resinId: string) => void;
  updatePrintSettings: (patch: Partial<PrintSettings>) => void;
  updateSupportSettings: (patch: Partial<SupportSettings>) => void;
  applySupportPreset: (style: SupportStyle) => void;
  setActivePlate: (plateId: string) => void;
  setViewMode: (mode: ViewMode) => void;
  setActiveTool: (tool: ActiveTool) => void;
  toggleOverhangHeatmap: () => void;
  toggleBuildVolume: () => void;
  cycleSupportVisibility: () => void;
  toggleAssemblyPreview: () => void;
  toggleAssemblyRotateX90: () => void;
  setStatusMessage: (msg: string | null) => void;
  addPlate: () => void;
  duplicatePlate: (plateId: string) => void;
  removePlate: (plateId: string) => void;
  renamePlate: (plateId: string, name: string) => void;

  // Model & Selection Actions
  setSelectionMode: (mode: 'single' | 'multi') => void;
  selectModel: (modelId: string | null, multi?: boolean) => void;
  selectAllModelsAllPlates: () => void;
  scaleSelectedModelsByFactor: (fx: number, fy: number, fz: number) => void;
  setSelectedModelsUniformScale: (scaleVal: number) => void;
  scaleAssemblyToHeight: (targetHeightMm: number) => void;
  importFiles: (files: FileList | File[]) => Promise<void>;
  addDemoModel: (
    kind: 'miniature-bust' | 'overhang-arch' | 'calibration-cube' | 'resin-calibration'
  ) => void;
  updateModelTransform: (
    modelId: string,
    patch: Partial<Pick<ModelInstance, 'position' | 'rotation' | 'scale'>>
  ) => void;
  dropSelectedModelToBed: (liftMm?: number) => void;
  autoOrientSelectedModel: (withSupports?: boolean, allPlates?: boolean) => void;
  centerSelectedModel: () => void;
  duplicateSelectedModel: () => void;
  copySelectedModels: () => void;
  pasteClipboardModels: () => void;
  deleteSelectedModel: () => void;
  moveModelToPlate: (modelId: string, targetPlateId: string) => void;
  moveSelectedModelsToPlate: (targetPlateId: string | '__new__') => void;
  autoArrangeActivePlate: () => void;
  cutSelectedModel: (cutPercent: number, addPin: boolean, sendTopToNewPlate: boolean) => void;
  repairSelectedModelMesh: () => void;
  layModelFlatOnFace: (modelId: string, worldNormal: Vec3) => void;
  mirrorSelectedModel: (axis: 'x' | 'y' | 'z') => void;
  fillActivePlateWithSelected: () => void;
  addSupportBlockerZone: (modelId: string, localCenter: Vec3, radiusMm?: number) => void;
  clearSupportBlockerZones: (modelId: string) => void;
  addMeasurePoint: (pt: Vec3) => void;
  clearMeasurePoints: () => void;

  // Hollow & Paint-to-Split Actions
  toggleXrayMode: () => void;
  setClippingPercent: (pct: number) => void;
  toggleClippingInverted: () => void;
  setHollowParams: (patch: {
    hollowWallMm?: number;
    hollowQuality?: 'fast' | 'medium' | 'high';
    drainHoleDiameterMm?: number;
    drainHoleDepthMm?: number;
  }) => void;
  hollowSelectedModel: () => void;
  restoreSelectedModelSolid: () => void;
  addDrainHoleAt: (modelId: string, worldPoint: Vec3, worldNormal: Vec3) => void;
  clearDrainHolesSelectedModel: () => void;
  setPaintParams: (patch: {
    paintBrushRadiusMm?: number;
    paintActiveRegion?: number;
    paintAutoCount?: number;
  }) => void;
  toggleSelectPaintRegion: (regionId: number) => void;
  paintAtWorldPoint: (modelId: string, point: Vec3) => void;
  autoPaintSelectedModel: () => void;
  mergeSelectedPaintRegions: () => void;
  splitPaintedSelectedModel: (sendToNewPlates: boolean) => void;
  clearPaintSelectedModel: () => void;

  // Support Actions
  toggleSelectSupport: (
    supportId: string,
    multi: boolean,
    part?: 'tip' | 'branch' | 'trunk' | 'base'
  ) => void;
  setActiveSupportSection: (part: 'tip' | 'branch' | 'trunk' | 'base') => void;
  adjustSelectedSupportSectionRadius: (deltaSteps: number) => void;
  moveSupportControlPoint: (
    supportId: string,
    part: 'tip' | 'branch' | 'trunk' | 'base',
    pos: Vec3
  ) => void;
  addBranchToSelectedSupport: (modelId: string, point: Vec3, normal: Vec3) => void;
  scanIslands3DActivePlate: () => void;
  clearDetectedIslands3D: () => void;
  supportAllDetectedIslands3D: () => void;
  requestCameraFocusOnPoint: (point: Vec3) => void;
  clearSupportSelection: () => void;
  generateSupportsActivePlate: () => void;
  generateSupportsAllPlates: () => void;
  clearSupportsActivePlate: () => void;
  addManualSupportAt: (modelId: string, point: Vec3, normal: Vec3) => void;
  addManualMicroSupportAt: (modelId: string, point: Vec3, normal: Vec3) => void;
  addSupportsAtWorldPoints: (points: Vec3[]) => void;
  deleteSupportById: (supportId: string) => void;
  fuseSelectedSupports: () => void;
  connectSelectedSupports: () => void;
}
