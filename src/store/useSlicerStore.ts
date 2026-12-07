import { create } from 'zustand';
import {
  ActiveTool,
  DEFAULT_PRINT_SETTINGS,
  DEFAULT_SUPPORT_SETTINGS,
  HollowConfig,
  ModelInstance,
  Plate,
  PRINTER_PRESETS,
  PrinterProfile,
  PrintSettings,
  SUPPORT_PRESETS,
  SupportSettings,
  SupportStyle,
  Vec3,
  ViewMode,
} from '../types/slicer';
import {
  clampPositionAbovePlate,
  computeCenterYForBottom,
  createDemoGeometry,
  getGeometry,
  parseModelFile,
  registerGeometry,
} from '../engine/geometryUtils';
import { hollowAndDrillGeometry } from '../engine/hollowEngine';
import { findOptimalOrientation } from '../engine/orientEngine';
import { cutModelWithKey } from '../engine/cutEngine';
import { computeCompactNesting } from '../engine/nestingEngine';
import { exportProjectToFile, importProjectFromFile } from '../engine/projectIO';
import { buildFallenAngelProject } from '../engine/fallenAngelLoader';
import {
  autoSegmentModel,
  clearPaintRegions,
  mergePaintedRegions,
  paintModelAtWorldPoint,
  splitModelByPaintedRegions,
} from '../engine/paintSplitEngine';
import * as THREE from 'three';
import {
  computeSupportStats,
  connectSupportsManually,
  createManualSupport,
  fuseSupportsIntoOneTrunk,
  generateSmartSupportsForPlate,
} from '../engine/supportEngine';

const MODEL_COLORS = ['#60a5fa', '#38bdf8', '#818cf8', '#34d399', '#a78bfa', '#f472b6'];
let uidCounter = 1;
const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${uidCounter++}`;

const emptyStats = () => ({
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

interface HistorySnapshot {
  plates: Plate[];
  activePlateId: string;
}

function clonePlatesForHistory(plates: Plate[]): Plate[] {
  return structuredClone(plates);
}

function removeSupportsForModel(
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

function translateSupportsForModel(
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
      contactPoint: [s.contactPoint[0] + dx, Math.max(0.1, s.contactPoint[1] + dy), s.contactPoint[2] + dz] as Vec3,
      tipEndPoint: [s.tipEndPoint[0] + dx, Math.max(settings.baseHeightMm + 0.2, s.tipEndPoint[1] + dy), s.tipEndPoint[2] + dz] as Vec3,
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
      // Keep base anchored at Y = 0 on the build plate, move X/Z and stretch/shorten top Y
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
        end: bMoved
          ? ([b.end[0] + dx, b.end[1] + dy, b.end[2] + dz] as Vec3)
          : b.end,
      };
    })
    .filter((b) => {
      // Drop braces that got squished below base height or above their trunk top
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

const defaultHollow = (): HollowConfig => ({
  enabled: false,
  wallThicknessMm: 2.0,
  quality: 'medium',
  savedVolumeMm3: 0,
  savingsPercent: 0,
});

function createInitialPlates(): { plates: Plate[]; activePlateId: string } {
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

interface SlicerState {
  printer: PrinterProfile;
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
  showOverhangHeatmap: boolean;
  showBuildVolume: boolean;
  xrayMode: boolean;
  clippingPercent: number; // 10..100 (100 = no clipping)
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
  historyPast: HistorySnapshot[];
  historyFuture: HistorySnapshot[];

  // Actions
  undo: () => void;
  redo: () => void;
  saveProject: () => void;
  loadProject: (file: File) => Promise<void>;
  loadFallenAngelChallenge: () => Promise<void>;
  cutSelectedModel: (cutPercent: number, addPin: boolean, sendTopToNewPlate: boolean) => void;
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
  addSupportsAtWorldPoints: (points: Vec3[]) => void;
  setPrinter: (printerId: string) => void;
  updatePrintSettings: (patch: Partial<PrintSettings>) => void;
  updateSupportSettings: (patch: Partial<SupportSettings>) => void;
  applySupportPreset: (style: SupportStyle) => void;
  setActivePlate: (plateId: string) => void;
  setViewMode: (mode: ViewMode) => void;
  setActiveTool: (tool: ActiveTool) => void;
  setSelectionMode: (mode: 'single' | 'multi') => void;
  selectModel: (modelId: string | null, multi?: boolean) => void;
  selectAllModelsAllPlates: () => void;
  scaleSelectedModelsByFactor: (fx: number, fy: number, fz: number) => void;
  setSelectedModelsUniformScale: (scaleVal: number) => void;
  toggleSelectSupport: (supportId: string, multi: boolean) => void;
  clearSupportSelection: () => void;
  toggleOverhangHeatmap: () => void;
  toggleBuildVolume: () => void;
  toggleXrayMode: () => void;
  setClippingPercent: (pct: number) => void;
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
  setStatusMessage: (msg: string | null) => void;

  // Plate management
  addPlate: () => void;
  duplicatePlate: (plateId: string) => void;
  removePlate: (plateId: string) => void;
  renamePlate: (plateId: string, name: string) => void;

  // Model management
  importFiles: (files: FileList | File[]) => Promise<void>;
  addDemoModel: (kind: 'miniature-bust' | 'overhang-arch' | 'calibration-cube') => void;
  updateModelTransform: (
    modelId: string,
    patch: Partial<Pick<ModelInstance, 'position' | 'rotation' | 'scale'>>
  ) => void;
  dropSelectedModelToBed: (liftMm?: number) => void;
  autoOrientSelectedModel: (withSupports?: boolean) => void;
  centerSelectedModel: () => void;
  duplicateSelectedModel: () => void;
  deleteSelectedModel: () => void;
  moveModelToPlate: (modelId: string, targetPlateId: string) => void;
  autoArrangeActivePlate: () => void;

  // Smart Supports
  generateSupportsActivePlate: () => void;
  generateSupportsAllPlates: () => void;
  clearSupportsActivePlate: () => void;
  addManualSupportAt: (modelId: string, point: Vec3, normal: Vec3) => void;
  deleteSupportById: (supportId: string) => void;
  fuseSelectedSupports: () => void;
  connectSelectedSupports: () => void;
}

const initial = createInitialPlates();

export const useSlicerStore = create<SlicerState>((set, get) => ({
  printer: PRINTER_PRESETS[0], // Creality LD-002H
  printSettings: { ...DEFAULT_PRINT_SETTINGS },
  supportSettings: { ...DEFAULT_SUPPORT_SETTINGS },
  plates: initial.plates,
  activePlateId: initial.activePlateId,
  viewMode: 'single',
  activeTool: 'select',
  selectionMode: 'single',
  selectedModelId: initial.plates[0].models[0]?.id ?? null,
  selectedModelIds: initial.plates[0].models[0]?.id ? [initial.plates[0].models[0].id] : [],
  selectedSupportIds: [],
  showOverhangHeatmap: false,
  showBuildVolume: true,
  xrayMode: false,
  clippingPercent: 100,
  hollowWallMm: 2.0,
  hollowQuality: 'medium',
  drainHoleDiameterMm: 3.5,
  drainHoleDepthMm: 6.0,
  paintBrushRadiusMm: 6.0,
  paintActiveRegion: 1,
  paintAutoCount: 4,
  selectedPaintRegions: [],
  paintVersion: 0,
  statusMessage: 'Creality LD-002H carregada • 2 placas prontas para teste',
  loadingBanner: null,
  historyPast: [],
  historyFuture: [],

  undo: () =>
    set((s) => {
      if (s.historyPast.length === 0) return s;
      const prev = s.historyPast[s.historyPast.length - 1];
      const nextPast = s.historyPast.slice(0, -1);
      const currSnap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      return {
        plates: prev.plates,
        activePlateId: prev.activePlateId,
        historyPast: nextPast,
        historyFuture: [currSnap, ...s.historyFuture].slice(0, 30),
        selectedSupportIds: [],
        statusMessage: 'Ação desfeita (Ctrl+Z)',
      };
    }),

  redo: () =>
    set((s) => {
      if (s.historyFuture.length === 0) return s;
      const next = s.historyFuture[0];
      const nextFuture = s.historyFuture.slice(1);
      const currSnap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      return {
        plates: next.plates,
        activePlateId: next.activePlateId,
        historyPast: [...s.historyPast, currSnap].slice(-30),
        historyFuture: nextFuture,
        selectedSupportIds: [],
        statusMessage: 'Ação refeita (Ctrl+Y)',
      };
    }),

  saveProject: () => {
    const s = get();
    exportProjectToFile({
      printer: s.printer,
      printSettings: s.printSettings,
      supportSettings: s.supportSettings,
      activePlateId: s.activePlateId,
      plates: s.plates,
    });
    set({ statusMessage: `Projeto salvo (${s.plates.length} placas em .resinflow)` });
  },

  loadProject: async (file) => {
    try {
      const loaded = await importProjectFromFile(file);
      set({
        printer: loaded.printer,
        printSettings: { ...DEFAULT_PRINT_SETTINGS, ...loaded.printSettings },
        supportSettings: { ...DEFAULT_SUPPORT_SETTINGS, ...loaded.supportSettings },
        plates: loaded.plates,
        activePlateId: loaded.activePlateId || loaded.plates[0]?.id,
        selectedModelId: loaded.plates[0]?.models[0]?.id ?? null,
        selectedSupportIds: [],
        historyPast: [],
        historyFuture: [],
        statusMessage: `Projeto carregado: ${file.name} (${loaded.plates.length} placas)`,
      });
    } catch (err) {
      set({
        statusMessage: err instanceof Error ? err.message : 'Erro ao abrir arquivo .resinflow',
      });
    }
  },

  cutSelectedModel: (cutPercent, addPin, sendTopToNewPlate) =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const model = plate?.models.find((m) => m.id === s.selectedModelId);
      if (!plate || !model) {
        return { statusMessage: 'Selecione um modelo para cortar' };
      }
      const res = cutModelWithKey(model, cutPercent, addPin);
      if (!res) {
        return { statusMessage: 'Não foi possível dividir a malha nessa altura' };
      }

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };

      const botGeoId = uid('geo_cut_bot');
      const topGeoId = uid('geo_cut_top');
      registerGeometry(botGeoId, res.bottom.geometry);
      registerGeometry(topGeoId, res.top.geometry);

      const botModel: ModelInstance = {
        id: uid('mdl'),
        name: `${model.name} (Base)`,
        geometryId: botGeoId,
        originalGeometryId: botGeoId,
        position: [sendTopToNewPlate ? 0 : -res.bottom.size[0] * 0.6, res.bottom.size[1] / 2, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        baseVolumeMm3: res.bottom.volumeMm3,
        originalVolumeMm3: res.bottom.volumeMm3,
        baseSize: res.bottom.size,
        color: model.color,
        hollow: defaultHollow(),
        drainHoles: [],
      };

      const topModel: ModelInstance = {
        id: uid('mdl'),
        name: `${model.name} (Topo)`,
        geometryId: topGeoId,
        originalGeometryId: topGeoId,
        position: [sendTopToNewPlate ? 0 : res.top.size[0] * 0.6 + 4, res.top.size[1] / 2, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        baseVolumeMm3: res.top.volumeMm3,
        originalVolumeMm3: res.top.volumeMm3,
        baseSize: res.top.size,
        color: MODEL_COLORS[(plate.models.length + 1) % MODEL_COLORS.length],
        hollow: defaultHollow(),
        drainHoles: [],
      };

      const cleanedSup = removeSupportsForModel(plate, model.id, s.supportSettings);

      if (sendTopToNewPlate) {
        const newPlate: Plate = {
          id: uid('plate'),
          name: `Placa ${s.plates.length + 1} (Topo)`,
          models: [topModel],
          supports: [],
          trunks: [],
          braces: [],
          unifiedRaft: s.supportSettings.enableUnifiedRaft,
          raftThicknessMm: s.supportSettings.raftThicknessMm,
          supportStats: emptyStats(),
        };
        const nextPlates = [
          ...s.plates.map((p) =>
            p.id === s.activePlateId
              ? {
                  ...p,
                  ...cleanedSup,
                  models: [...p.models.filter((m) => m.id !== model.id), botModel],
                }
              : p
          ),
          newPlate,
        ];
        return {
          plates: nextPlates,
          selectedModelId: botModel.id,
          historyPast: [...s.historyPast, snap].slice(-30),
          historyFuture: [],
          statusMessage: `Peça dividida em ${cutPercent}%${addPin ? ' com pino de encaixe' : ''} • Topo enviado para ${newPlate.name}`,
        };
      }

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                ...cleanedSup,
                models: [...p.models.filter((m) => m.id !== model.id), botModel, topModel],
              }
            : p
        ),
        selectedModelId: botModel.id,
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage: `Peça dividida em ${cutPercent}%${addPin ? ' com pino de encaixe' : ''} na placa atual`,
      };
    }),

  setPaintParams: (patch) => set((s) => ({ ...s, ...patch })),

  toggleSelectPaintRegion: (regionId) =>
    set((s) => {
      const exists = s.selectedPaintRegions.includes(regionId);
      return {
        selectedPaintRegions: exists
          ? s.selectedPaintRegions.filter((id) => id !== regionId)
          : [...s.selectedPaintRegions, regionId],
      };
    }),

  paintAtWorldPoint: (modelId, point) =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const model = plate?.models.find((m) => m.id === modelId);
      if (!model) return s;
      const changed = paintModelAtWorldPoint(
        model,
        point,
        s.paintBrushRadiusMm,
        s.paintActiveRegion
      );
      if (!changed) return s;
      return { paintVersion: s.paintVersion + 1 };
    }),

  autoPaintSelectedModel: () =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const model = plate?.models.find((m) => m.id === s.selectedModelId);
      if (!model) return { statusMessage: 'Selecione um modelo para aplicar Pintura Automática' };
      const regions = autoSegmentModel(model, s.paintAutoCount);
      return {
        activeTool: 'paint-split',
        selectedPaintRegions: [],
        paintVersion: s.paintVersion + 1,
        statusMessage: `Pintura Automática dividiu "${model.name}" em ${regions.length} regiões — clique nas cores para unificar ou separar!`,
      };
    }),

  mergeSelectedPaintRegions: () =>
    set((s) => {
      if (!s.selectedModelId || s.selectedPaintRegions.length < 2) return s;
      const targetId = mergePaintedRegions(s.selectedModelId, s.selectedPaintRegions);
      if (targetId === null) return s;
      return {
        selectedPaintRegions: [targetId],
        paintActiveRegion: targetId,
        paintVersion: s.paintVersion + 1,
        statusMessage: `${s.selectedPaintRegions.length} regiões unificadas em uma única cor (Parte ${targetId + 1})!`,
      };
    }),

  splitPaintedSelectedModel: (sendToNewPlates) =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const model = plate?.models.find((m) => m.id === s.selectedModelId);
      if (!plate || !model) return { statusMessage: 'Selecione um modelo pintado para separar' };

      const parts = splitModelByPaintedRegions(model);
      if (parts.length < 2) {
        return {
          statusMessage:
            'Pinte pelo menos 2 cores diferentes (ou clique em Pintura Automática) antes de separar.',
        };
      }

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };

      const createdModels: ModelInstance[] = parts.map((part, idx) => {
        const geoId = uid('geo_paint_part');
        registerGeometry(geoId, part.geometry);
        const offsetX = sendToNewPlates ? 0 : (idx - (parts.length - 1) / 2) * (part.size[0] + 6);
        return {
          id: uid('mdl'),
          name: part.name,
          geometryId: geoId,
          originalGeometryId: geoId,
          position: [offsetX, part.size[1] / 2, 0] as Vec3,
          rotation: [0, 0, 0] as Vec3,
          scale: [1, 1, 1] as Vec3,
          baseVolumeMm3: part.volumeMm3,
          originalVolumeMm3: part.volumeMm3,
          baseSize: part.size,
          color: part.color,
          hollow: defaultHollow(),
          drainHoles: [],
        };
      });

      clearPaintRegions(model.id);
      const cleanedSup = removeSupportsForModel(plate, model.id, s.supportSettings);

      if (sendToNewPlates && createdModels.length > 1) {
        const firstPart = createdModels[0];
        const extraPlates: Plate[] = createdModels.slice(1).map((cm, idx) => ({
          id: uid('plate'),
          name: `Placa ${s.plates.length + idx + 1} — ${cm.name}`,
          models: [cm],
          supports: [],
          trunks: [],
          braces: [],
          unifiedRaft: s.supportSettings.enableUnifiedRaft,
          raftThicknessMm: s.supportSettings.raftThicknessMm,
          supportStats: emptyStats(),
        }));

        const nextPlates = [
          ...s.plates.map((p) =>
            p.id === s.activePlateId
              ? {
                  ...p,
                  ...cleanedSup,
                  models: [...p.models.filter((m) => m.id !== model.id), firstPart],
                }
              : p
          ),
          ...extraPlates,
        ];

        return {
          plates: nextPlates,
          activeTool: 'select',
          selectedModelId: firstPart.id,
          selectedModelIds: [firstPart.id],
          selectedPaintRegions: [],
          paintVersion: s.paintVersion + 1,
          historyPast: [...s.historyPast, snap].slice(-30),
          historyFuture: [],
          statusMessage: `"${model.name}" separado em ${createdModels.length} partes pintadas e distribuído em novas placas!`,
        };
      }

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                ...cleanedSup,
                models: [...p.models.filter((m) => m.id !== model.id), ...createdModels],
              }
            : p
        ),
        activeTool: 'select',
        selectedModelId: createdModels[0]?.id ?? null,
        selectedModelIds: createdModels[0] ? [createdModels[0].id] : [],
        selectedPaintRegions: [],
        paintVersion: s.paintVersion + 1,
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage: `"${model.name}" separado em ${createdModels.length} peças independentes na placa!`,
      };
    }),

  clearPaintSelectedModel: () =>
    set((s) => {
      if (!s.selectedModelId) return s;
      clearPaintRegions(s.selectedModelId);
      return {
        selectedPaintRegions: [],
        paintVersion: s.paintVersion + 1,
        statusMessage: 'Pintura de divisão removida do modelo',
      };
    }),

  addSupportsAtWorldPoints: (points) =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      if (!plate || points.length === 0) return s;
      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      const defaultModelId = plate.models[0]?.id ?? '';
      const newSupports = [...plate.supports];
      const newTrunks = [...plate.trunks];
      // Deduplicate nearby island points within 3mm
      const added: Vec3[] = [];
      for (const pt of points) {
        if (added.some((a) => Math.hypot(a[0] - pt[0], a[1] - pt[1], a[2] - pt[2]) < 3.0)) {
          continue;
        }
        added.push(pt);
        const { support, trunk } = createManualSupport(
          defaultModelId,
          pt,
          [0, -1, 0],
          s.supportSettings
        );
        support.isIsland = true;
        newSupports.push(support);
        newTrunks.push(trunk);
      }

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                supports: newSupports,
                trunks: newTrunks,
                supportStats: computeSupportStats(newSupports, newTrunks, p.braces, s.supportSettings),
              }
            : p
        ),
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage: `${added.length} suporte(s) adicionados diretamente nas ilhas detectadas!`,
      };
    }),

  loadFallenAngelChallenge: async () => {
    const s = get();
    if (s.loadingBanner) return;
    set({
      loadingBanner: 'Iniciando importação do Fallen Angel (9 peças LD-002H)...',
      statusMessage: 'Carregando projeto Fallen Angel...',
    });
    try {
      const res = await buildFallenAngelProject(s.supportSettings, (msg) => {
        set({ loadingBanner: msg, statusMessage: msg });
      });
      set({
        plates: res.plates,
        activePlateId: res.plates[0]?.id ?? '',
        viewMode: 'overview',
        selectedModelId: res.plates[0]?.models[0]?.id ?? null,
        selectedSupportIds: [],
        historyPast: [],
        historyFuture: [],
        loadingBanner: null,
        statusMessage: `Fallen Angel pronto! ${res.plates.length} placas • 9 peças (${res.hollowedCount}/9 vazadas) • ${res.totalSupports} suportes gerados`,
      });
    } catch (err) {
      set({
        loadingBanner: null,
        statusMessage:
          err instanceof Error ? err.message : 'Erro ao carregar peças do Fallen Angel',
      });
    }
  },

  setPrinter: (printerId) => {
    const found = PRINTER_PRESETS.find((p) => p.id === printerId);
    if (found) {
      set({ printer: found, statusMessage: `Impressora alterada para ${found.name}` });
    }
  },

  updatePrintSettings: (patch) =>
    set((s) => ({ printSettings: { ...s.printSettings, ...patch } })),

  updateSupportSettings: (patch) =>
    set((s) => ({ supportSettings: { ...s.supportSettings, ...patch } })),

  applySupportPreset: (style) =>
    set((s) => ({
      supportSettings: { ...s.supportSettings, ...SUPPORT_PRESETS[style], style },
      statusMessage: `Perfil de suporte "${style}" aplicado`,
    })),

  setActivePlate: (plateId) =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === plateId);
      const firstId = plate?.models[0]?.id ?? null;
      return {
        activePlateId: plateId,
        viewMode: 'single',
        selectedModelId: firstId,
        // Keep cross-plate multi-selection intact when in multi mode!
        selectedModelIds:
          s.selectionMode === 'multi'
            ? s.selectedModelIds
            : firstId
            ? [firstId]
            : [],
        selectedSupportIds: [],
      };
    }),

  setViewMode: (mode) => set({ viewMode: mode }),

  setActiveTool: (tool) => set({ activeTool: tool }),

  setSelectionMode: (mode) =>
    set((s) => ({
      selectionMode: mode,
      selectedModelIds:
        mode === 'single'
          ? s.selectedModelId
            ? [s.selectedModelId]
            : []
          : s.selectedModelIds.length > 0
          ? s.selectedModelIds
          : s.selectedModelId
          ? [s.selectedModelId]
          : [],
      statusMessage:
        mode === 'multi'
          ? 'Modo Multi-Seleção ativo — clique em peças de qualquer placa para selecionar juntas'
          : 'Modo Seleção Única (Single) ativo',
    })),

  selectModel: (modelId, multi = false) =>
    set((s) => {
      if (!modelId) {
        return { selectedModelId: null, selectedModelIds: [] };
      }
      const isMulti = multi || s.selectionMode === 'multi';
      if (!isMulti) {
        return { selectedModelId: modelId, selectedModelIds: [modelId] };
      }
      const exists = s.selectedModelIds.includes(modelId);
      const nextIds = exists
        ? s.selectedModelIds.filter((id) => id !== modelId)
        : [...s.selectedModelIds, modelId];
      return {
        selectedModelIds: nextIds,
        selectedModelId: exists ? nextIds[nextIds.length - 1] ?? null : modelId,
      };
    }),

  selectAllModelsAllPlates: () =>
    set((s) => {
      const allIds = s.plates.flatMap((p) => p.models.map((m) => m.id));
      return {
        selectionMode: 'multi',
        selectedModelIds: allIds,
        selectedModelId: s.selectedModelId ?? allIds[0] ?? null,
        statusMessage: `${allIds.length} peça(s) selecionadas em ${s.plates.length} placa(s) — alterações de escala aplicam em todas`,
      };
    }),

  scaleSelectedModelsByFactor: (fx, fy, fz) =>
    set((s) => {
      const targetIds = new Set(
        s.selectedModelIds.length > 0
          ? s.selectedModelIds
          : s.selectedModelId
          ? [s.selectedModelId]
          : []
      );
      if (targetIds.size === 0) return s;

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };

      let affectedCount = 0;
      const nextPlates = s.plates.map((p) => {
        let plateChanged = false;
        let updatedPlate: Plate = p;
        const nextModels = p.models.map((m) => {
          if (!targetIds.has(m.id)) return m;
          plateChanged = true;
          affectedCount++;
          const nextScale: Vec3 = [
            Math.max(0.05, Math.min(20, m.scale[0] * fx)),
            Math.max(0.05, Math.min(20, m.scale[1] * fy)),
            Math.max(0.05, Math.min(20, m.scale[2] * fz)),
          ];
          const safePos = clampPositionAbovePlate(
            m.geometryId,
            m.position,
            m.rotation,
            nextScale,
            0
          );
          if (updatedPlate.supports.some((sup) => sup.modelId === m.id)) {
            updatedPlate = {
              ...updatedPlate,
              ...removeSupportsForModel(updatedPlate, m.id, s.supportSettings),
            };
          }
          return { ...m, scale: nextScale, position: safePos };
        });
        return plateChanged ? { ...updatedPlate, models: nextModels } : p;
      });

      return {
        plates: nextPlates,
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        selectedSupportIds: [],
        statusMessage:
          affectedCount > 1
            ? `Escala sincronizada aplicada em ${affectedCount} peças em múltiplas placas (Ctrl+Z para desfazer)`
            : 'Escala da peça atualizada',
      };
    }),

  setSelectedModelsUniformScale: (scaleVal) =>
    set((s) => {
      const clamped = Math.max(0.05, Math.min(20, scaleVal));
      const targetIds = new Set(
        s.selectedModelIds.length > 0
          ? s.selectedModelIds
          : s.selectedModelId
          ? [s.selectedModelId]
          : []
      );
      if (targetIds.size === 0) return s;

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };

      let affectedCount = 0;
      const nextPlates = s.plates.map((p) => {
        let plateChanged = false;
        let updatedPlate: Plate = p;
        const nextModels = p.models.map((m) => {
          if (!targetIds.has(m.id)) return m;
          plateChanged = true;
          affectedCount++;
          const nextScale: Vec3 = [clamped, clamped, clamped];
          const safePos = clampPositionAbovePlate(
            m.geometryId,
            m.position,
            m.rotation,
            nextScale,
            0
          );
          if (updatedPlate.supports.some((sup) => sup.modelId === m.id)) {
            updatedPlate = {
              ...updatedPlate,
              ...removeSupportsForModel(updatedPlate, m.id, s.supportSettings),
            };
          }
          return { ...m, scale: nextScale, position: safePos };
        });
        return plateChanged ? { ...updatedPlate, models: nextModels } : p;
      });

      return {
        plates: nextPlates,
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        selectedSupportIds: [],
        statusMessage:
          affectedCount > 1
            ? `Escala ${Math.round(clamped * 100)}% aplicada em ${affectedCount} peças simultaneamente`
            : `Escala ajustada para ${Math.round(clamped * 100)}%`,
      };
    }),

  toggleSelectSupport: (supportId, multi) =>
    set((s) => {
      if (!multi) {
        return {
          selectedSupportIds: s.selectedSupportIds.includes(supportId) ? [] : [supportId],
        };
      }
      const exists = s.selectedSupportIds.includes(supportId);
      return {
        selectedSupportIds: exists
          ? s.selectedSupportIds.filter((id) => id !== supportId)
          : [...s.selectedSupportIds, supportId],
      };
    }),

  clearSupportSelection: () => set({ selectedSupportIds: [] }),

  toggleOverhangHeatmap: () => set((s) => ({ showOverhangHeatmap: !s.showOverhangHeatmap })),

  toggleBuildVolume: () => set((s) => ({ showBuildVolume: !s.showBuildVolume })),

  toggleXrayMode: () => set((s) => ({ xrayMode: !s.xrayMode })),

  setClippingPercent: (pct) => set({ clippingPercent: Math.max(5, Math.min(100, pct)) }),

  setHollowParams: (patch) => set((s) => ({ ...s, ...patch })),

  hollowSelectedModel: () =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const model = plate?.models.find((m) => m.id === s.selectedModelId);
      if (!plate || !model) {
        return { statusMessage: 'Selecione um modelo para vazar' };
      }
      const origGeo = getGeometry(model.originalGeometryId);
      if (!origGeo) return s;

      // Convert wall thickness into local space using average scale
      const avgScale = (Math.abs(model.scale[0]) + Math.abs(model.scale[1]) + Math.abs(model.scale[2])) / 3;
      const localWall = s.hollowWallMm / Math.max(0.1, avgScale);

      const res = hollowAndDrillGeometry(origGeo, localWall, s.hollowQuality, model.drainHoles);
      if (!res.hollowed) {
        return {
          statusMessage: `Modelo muito fino para parede de ${s.hollowWallMm} mm — tente reduzir a espessura.`,
        };
      }

      const newGeoId = uid('geo_hollow');
      registerGeometry(newGeoId, res.geometry);

      const savedMm3 = Math.max(0, model.originalVolumeMm3 - res.volumeMm3);
      const savingsPct =
        model.originalVolumeMm3 > 0 ? (savedMm3 / model.originalVolumeMm3) * 100 : 0;

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                models: p.models.map((m) =>
                  m.id === model.id
                    ? {
                        ...m,
                        geometryId: newGeoId,
                        baseVolumeMm3: res.volumeMm3,
                        hollow: {
                          enabled: true,
                          wallThicknessMm: s.hollowWallMm,
                          quality: s.hollowQuality,
                          savedVolumeMm3: savedMm3,
                          savingsPercent: savingsPct,
                        },
                      }
                    : m
                ),
              }
            : p
        ),
        statusMessage: `Peça vazada (parede ${s.hollowWallMm} mm) • Economia de ${(
          (savedMm3 * Math.abs(model.scale[0] * model.scale[1] * model.scale[2])) /
          1000
        ).toFixed(2)} mL (-${savingsPct.toFixed(0)}%)`,
      };
    }),

  restoreSelectedModelSolid: () =>
    set((s) => {
      if (!s.selectedModelId) return s;
      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                models: p.models.map((m) =>
                  m.id === s.selectedModelId
                    ? {
                        ...m,
                        geometryId: m.originalGeometryId,
                        baseVolumeMm3: m.originalVolumeMm3,
                        hollow: defaultHollow(),
                        drainHoles: [],
                      }
                    : m
                ),
              }
            : p
        ),
        statusMessage: 'Modelo restaurado para sólido original',
      };
    }),

  addDrainHoleAt: (modelId, worldPoint, worldNormal) =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const model = plate?.models.find((m) => m.id === modelId);
      if (!plate || !model) return s;

      const origGeo = getGeometry(model.originalGeometryId);
      if (!origGeo) return s;

      // Transform world hit point & normal into model's local coordinate space
      const worldMat = new THREE.Matrix4().compose(
        new THREE.Vector3(...model.position),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...model.rotation)),
        new THREE.Vector3(...model.scale)
      );
      const invMat = worldMat.clone().invert();
      const localPt = new THREE.Vector3(...worldPoint).applyMatrix4(invMat);
      const localNorm = new THREE.Vector3(...worldNormal)
        .transformDirection(invMat)
        .normalize();

      const avgScale = (Math.abs(model.scale[0]) + Math.abs(model.scale[1]) + Math.abs(model.scale[2])) / 3;
      const newHole = {
        id: uid('hole'),
        localPoint: [localPt.x, localPt.y, localPt.z] as Vec3,
        localNormal: [localNorm.x, localNorm.y, localNorm.z] as Vec3,
        diameterMm: s.drainHoleDiameterMm / Math.max(0.1, avgScale),
        depthMm: Math.max(s.drainHoleDepthMm, s.hollowWallMm * 2.5) / Math.max(0.1, avgScale),
      };

      const nextHoles = [...model.drainHoles, newHole];
      const wallMm = model.hollow.enabled ? model.hollow.wallThicknessMm : s.hollowWallMm;
      const localWall = wallMm / Math.max(0.1, avgScale);

      const res = hollowAndDrillGeometry(origGeo, localWall, s.hollowQuality, nextHoles);
      const newGeoId = uid('geo_hollow');
      registerGeometry(newGeoId, res.geometry);

      const savedMm3 = Math.max(0, model.originalVolumeMm3 - res.volumeMm3);
      const savingsPct =
        model.originalVolumeMm3 > 0 ? (savedMm3 / model.originalVolumeMm3) * 100 : 0;

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                models: p.models.map((m) =>
                  m.id === model.id
                    ? {
                        ...m,
                        geometryId: newGeoId,
                        baseVolumeMm3: res.volumeMm3,
                        hollow: {
                          enabled: res.hollowed,
                          wallThicknessMm: wallMm,
                          quality: s.hollowQuality,
                          savedVolumeMm3: savedMm3,
                          savingsPercent: savingsPct,
                        },
                        drainHoles: nextHoles,
                      }
                    : m
                ),
              }
            : p
        ),
        statusMessage: `Furo de drenagem Ø${s.drainHoleDiameterMm} mm perfurado (${nextHoles.length} furo(s))`,
      };
    }),

  clearDrainHolesSelectedModel: () =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const model = plate?.models.find((m) => m.id === s.selectedModelId);
      if (!plate || !model || model.drainHoles.length === 0) return s;

      const origGeo = getGeometry(model.originalGeometryId);
      if (!origGeo) return s;

      let nextGeoId = model.originalGeometryId;
      let nextVol = model.originalVolumeMm3;
      let nextHollow = defaultHollow();

      if (model.hollow.enabled) {
        const avgScale = (Math.abs(model.scale[0]) + Math.abs(model.scale[1]) + Math.abs(model.scale[2])) / 3;
        const res = hollowAndDrillGeometry(
          origGeo,
          model.hollow.wallThicknessMm / Math.max(0.1, avgScale),
          model.hollow.quality,
          []
        );
        if (res.hollowed) {
          nextGeoId = uid('geo_hollow');
          registerGeometry(nextGeoId, res.geometry);
          nextVol = res.volumeMm3;
          const savedMm3 = Math.max(0, model.originalVolumeMm3 - res.volumeMm3);
          nextHollow = {
            ...model.hollow,
            savedVolumeMm3: savedMm3,
            savingsPercent: model.originalVolumeMm3 > 0 ? (savedMm3 / model.originalVolumeMm3) * 100 : 0,
          };
        }
      }

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                models: p.models.map((m) =>
                  m.id === model.id
                    ? {
                        ...m,
                        geometryId: nextGeoId,
                        baseVolumeMm3: nextVol,
                        hollow: nextHollow,
                        drainHoles: [],
                      }
                    : m
                ),
              }
            : p
        ),
        statusMessage: 'Furos de drenagem removidos',
      };
    }),

  setStatusMessage: (msg) => set({ statusMessage: msg }),

  addPlate: () =>
    set((s) => {
      const idx = s.plates.length + 1;
      const newPlate: Plate = {
        id: uid('plate'),
        name: `Placa ${idx}`,
        models: [],
        supports: [],
        trunks: [],
        braces: [],
        unifiedRaft: s.supportSettings.enableUnifiedRaft,
        raftThicknessMm: s.supportSettings.raftThicknessMm,
        supportStats: emptyStats(),
      };
      return {
        plates: [...s.plates, newPlate],
        activePlateId: newPlate.id,
        viewMode: 'single',
        selectedModelId: null,
        selectedSupportIds: [],
        statusMessage: `${newPlate.name} criada`,
      };
    }),

  duplicatePlate: (plateId) =>
    set((s) => {
      const src = s.plates.find((p) => p.id === plateId);
      if (!src) return s;
      const copy: Plate = {
        ...src,
        id: uid('plate'),
        name: `${src.name} (Cópia)`,
        models: src.models.map((m) => ({ ...m, id: uid('mdl') })),
        supports: src.supports.map((x) => ({ ...x })),
        trunks: src.trunks.map((x) => ({ ...x })),
        braces: src.braces.map((x) => ({ ...x })),
        supportStats: { ...src.supportStats },
      };
      return {
        plates: [...s.plates, copy],
        activePlateId: copy.id,
        statusMessage: `${copy.name} criada`,
      };
    }),

  removePlate: (plateId) =>
    set((s) => {
      if (s.plates.length <= 1) return s;
      const next = s.plates.filter((p) => p.id !== plateId);
      const nextActive = s.activePlateId === plateId ? next[0].id : s.activePlateId;
      return {
        plates: next,
        activePlateId: nextActive,
        selectedModelId: null,
        selectedSupportIds: [],
      };
    }),

  renamePlate: (plateId, name) =>
    set((s) => ({
      plates: s.plates.map((p) => (p.id === plateId ? { ...p, name } : p)),
    })),

  importFiles: async (files) => {
    const fileArr = Array.from(files);
    const { activePlateId, supportSettings } = get();

    for (const file of fileArr) {
      try {
        const parsed = await parseModelFile(file);
        const geoId = uid('geo');
        registerGeometry(geoId, parsed.geometry);

        set((s) => {
          const plate = s.plates.find((p) => p.id === activePlateId);
          const offset = (plate?.models.length ?? 0) * 16;
          const newModel: ModelInstance = {
            id: uid('mdl'),
            name: parsed.name,
            geometryId: geoId,
            originalGeometryId: geoId,
            position: [offset % 40 - 10, parsed.size[1] / 2 + supportSettings.zLiftMm, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            baseVolumeMm3: parsed.volumeMm3,
            originalVolumeMm3: parsed.volumeMm3,
            baseSize: parsed.size,
            color: MODEL_COLORS[(plate?.models.length ?? 0) % MODEL_COLORS.length],
            hollow: defaultHollow(),
            drainHoles: [],
          };
          return {
            plates: s.plates.map((p) =>
              p.id === activePlateId ? { ...p, models: [...p.models, newModel] } : p
            ),
            selectedModelId: newModel.id,
            statusMessage: `Importado: ${parsed.name} (${(parsed.volumeMm3 / 1000).toFixed(2)} mL)`,
          };
        });
      } catch (err) {
        set({
          statusMessage: err instanceof Error ? err.message : 'Erro ao importar modelo',
        });
      }
    }
  },

  addDemoModel: (kind) => {
    const demo = createDemoGeometry(kind);
    const geoId = uid('geo');
    registerGeometry(geoId, demo.geometry);

    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const count = plate?.models.length ?? 0;
      const lift = kind === 'calibration-cube' ? 0 : s.supportSettings.zLiftMm;
      const offsetX = count === 0 ? 0 : ((count % 2 === 0 ? -1 : 1) * Math.min(35, count * 18));

      const newModel: ModelInstance = {
        id: uid('mdl'),
        name: demo.name,
        geometryId: geoId,
        originalGeometryId: geoId,
        position: [offsetX, demo.size[1] / 2 + lift, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        baseVolumeMm3: demo.volumeMm3,
        originalVolumeMm3: demo.volumeMm3,
        baseSize: demo.size,
        color: MODEL_COLORS[count % MODEL_COLORS.length],
        hollow: defaultHollow(),
        drainHoles: [],
      };

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId ? { ...p, models: [...p.models, newModel] } : p
        ),
        selectedModelId: newModel.id,
        statusMessage: `Adicionado modelo de teste: ${demo.name}`,
      };
    });
  },

  updateModelTransform: (modelId, patch) =>
    set((s) => {
      let removedSupportsMsg: string | null = null;
      const nextPlates = s.plates.map((p) => {
        if (p.id !== s.activePlateId) return p;
        const prevModel = p.models.find((m) => m.id === modelId);
        if (!prevModel) return p;

        const nextPos = patch.position ?? prevModel.position;
        const nextRot = patch.rotation ?? prevModel.rotation;
        const nextScale = patch.scale ?? prevModel.scale;
        // Safety floor clamp: lowest rotated vertex can NEVER go below Y = 0
        const safePos = clampPositionAbovePlate(
          prevModel.geometryId,
          nextPos,
          nextRot,
          nextScale,
          0
        );

        const rotChanged =
          Math.abs(nextRot[0] - prevModel.rotation[0]) > 1e-4 ||
          Math.abs(nextRot[1] - prevModel.rotation[1]) > 1e-4 ||
          Math.abs(nextRot[2] - prevModel.rotation[2]) > 1e-4;
        const scaleChanged =
          Math.abs(nextScale[0] - prevModel.scale[0]) > 1e-4 ||
          Math.abs(nextScale[1] - prevModel.scale[1]) > 1e-4 ||
          Math.abs(nextScale[2] - prevModel.scale[2]) > 1e-4;

        const models = p.models.map((m) =>
          m.id === modelId ? { ...m, position: safePos, rotation: nextRot, scale: nextScale } : m
        );

        const hasSupports = p.supports.some((sup) => sup.modelId === modelId);
        if ((rotChanged || scaleChanged) && hasSupports) {
          removedSupportsMsg =
            'Orientação/escala alterada — suportes da peça removidos automaticamente';
          return {
            ...p,
            models,
            ...removeSupportsForModel(p, modelId, s.supportSettings),
          };
        }

        const dx = safePos[0] - prevModel.position[0];
        const dy = safePos[1] - prevModel.position[1];
        const dz = safePos[2] - prevModel.position[2];

        return {
          ...p,
          models,
          ...translateSupportsForModel(p, modelId, dx, dy, dz, s.supportSettings),
        };
      });

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      return {
        plates: nextPlates,
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        ...(removedSupportsMsg ? { statusMessage: removedSupportsMsg, selectedSupportIds: [] } : {}),
      };
    }),

  dropSelectedModelToBed: (liftMm = 0) =>
    set((s) => {
      if (!s.selectedModelId) return s;
      const safeLift = Math.max(0, liftMm);
      return {
        plates: s.plates.map((p) => {
          if (p.id !== s.activePlateId) return p;
          const prevModel = p.models.find((m) => m.id === s.selectedModelId);
          if (!prevModel) return p;
          const exactY = computeCenterYForBottom(
            prevModel.geometryId,
            prevModel.rotation,
            prevModel.scale,
            safeLift
          );
          const dy = exactY - prevModel.position[1];
          const models = p.models.map((m) =>
            m.id === s.selectedModelId
              ? { ...m, position: [m.position[0], exactY, m.position[2]] as Vec3 }
              : m
          );
          return {
            ...p,
            models,
            ...translateSupportsForModel(p, prevModel.id, 0, dy, 0, s.supportSettings),
          };
        }),
        statusMessage:
          safeLift > 0
            ? `Modelo (e suportes) elevados +${safeLift} mm acima da placa`
            : 'Modelo apoiado exatamente sobre a placa (Z = 0)',
      };
    }),

  autoOrientSelectedModel: (withSupports = false) =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const model = plate?.models.find((m) => m.id === s.selectedModelId);
      if (!plate || !model) {
        return { statusMessage: 'Selecione um modelo para aplicar a rotação ideal' };
      }

      const result = findOptimalOrientation(model, s.supportSettings.overhangAngleDeg, s.printer);
      if (!result) return s;

      const targetBottom = withSupports ? s.supportSettings.zLiftMm : Math.max(s.supportSettings.zLiftMm, 0);
      const exactY = computeCenterYForBottom(
        model.geometryId,
        result.rotation,
        model.scale,
        targetBottom
      );

      const updatedModels = plate.models.map((m) =>
        m.id === model.id
          ? {
              ...m,
              rotation: result.rotation,
              position: [m.position[0], exactY, m.position[2]] as Vec3,
            }
          : m
      );

      if (withSupports) {
        const supRes = generateSmartSupportsForPlate(updatedModels, s.supportSettings);
        return {
          plates: s.plates.map((p) =>
            p.id === s.activePlateId
              ? {
                  ...p,
                  models: updatedModels,
                  supports: supRes.supports,
                  trunks: supRes.trunks,
                  braces: supRes.braces,
                  unifiedRaft: s.supportSettings.enableUnifiedRaft,
                  raftThicknessMm: s.supportSettings.raftThicknessMm,
                  supportStats: supRes.stats,
                }
              : p
          ),
          selectedSupportIds: [],
          statusMessage: `Rotação Ideal (${result.angleSummary}) + ${supRes.stats.totalSupports} suportes em ${supRes.stats.trunkCount} troncos (-${supRes.stats.savingsPercent.toFixed(0)}% resina)`,
        };
      }

      const hadSupports = plate.supports.some((sup) => sup.modelId === model.id);
      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                models: updatedModels,
                ...(hadSupports ? removeSupportsForModel(p, model.id, s.supportSettings) : {}),
              }
            : p
        ),
        selectedSupportIds: [],
        statusMessage: hadSupports
          ? `Rotação Ideal (${result.angleSummary}) • Suportes antigos removidos automaticamente`
          : `Rotação Ideal aplicada (${result.angleSummary}) • Overhangs reduzidos em ${result.overhangReductionPct.toFixed(0)}%`,
      };
    }),

  centerSelectedModel: () =>
    set((s) => {
      if (!s.selectedModelId) return s;
      return {
        plates: s.plates.map((p) => {
          if (p.id !== s.activePlateId) return p;
          const prev = p.models.find((m) => m.id === s.selectedModelId);
          if (!prev) return p;
          const dx = -prev.position[0];
          const dz = -prev.position[2];
          const models = p.models.map((m) =>
            m.id === s.selectedModelId ? { ...m, position: [0, m.position[1], 0] as Vec3 } : m
          );
          return {
            ...p,
            models,
            ...translateSupportsForModel(p, prev.id, dx, 0, dz, s.supportSettings),
          };
        }),
      };
    }),

  duplicateSelectedModel: () =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const src = plate?.models.find((m) => m.id === s.selectedModelId);
      if (!src || !plate) return s;
      const copy: ModelInstance = {
        ...src,
        id: uid('mdl'),
        name: `${src.name} (2)`,
        position: [src.position[0] + src.baseSize[0] * src.scale[0] + 6, src.position[1], src.position[2]],
      };
      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId ? { ...p, models: [...p.models, copy] } : p
        ),
        selectedModelId: copy.id,
      };
    }),

  deleteSelectedModel: () =>
    set((s) => {
      if (!s.selectedModelId) return s;
      const targetId = s.selectedModelId;
      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                models: p.models.filter((m) => m.id !== targetId),
                ...removeSupportsForModel(p, targetId, s.supportSettings),
              }
            : p
        ),
        selectedModelId: null,
        selectedSupportIds: [],
      };
    }),

  moveModelToPlate: (modelId, targetPlateId) =>
    set((s) => {
      if (targetPlateId === s.activePlateId) return s;
      const srcPlate = s.plates.find((p) => p.id === s.activePlateId);
      const model = srcPlate?.models.find((m) => m.id === modelId);
      if (!model) return s;

      return {
        plates: s.plates.map((p) => {
          if (p.id === s.activePlateId) {
            return {
              ...p,
              models: p.models.filter((m) => m.id !== modelId),
              supports: [],
              trunks: [],
              braces: [],
              supportStats: emptyStats(),
            };
          }
          if (p.id === targetPlateId) {
            return {
              ...p,
              models: [...p.models, { ...model, position: [0, model.position[1], 0] }],
            };
          }
          return p;
        }),
        selectedModelId: null,
        statusMessage: `Modelo movido para ${s.plates.find((p) => p.id === targetPlateId)?.name}`,
      };
    }),

  autoArrangeActivePlate: () =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      if (!plate || plate.models.length === 0) return s;
      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      const packed = computeCompactNesting(plate.models, s.printer, 4.5);

      let updatedPlate: Plate = { ...plate };
      const arranged = plate.models.map((m) => {
        const nextPos = packed.get(m.id) ?? m.position;
        const dx = nextPos[0] - m.position[0];
        const dz = nextPos[2] - m.position[2];
        const supPatch = translateSupportsForModel(
          updatedPlate,
          m.id,
          dx,
          0,
          dz,
          s.supportSettings
        );
        updatedPlate = { ...updatedPlate, ...supPatch };
        return { ...m, position: nextPos };
      });
      updatedPlate = { ...updatedPlate, models: arranged };

      return {
        plates: s.plates.map((p) => (p.id === s.activePlateId ? updatedPlate : p)),
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage: 'Auto-Nesting 2D compacto aplicado (com suportes sincronizados)',
      };
    }),

  generateSupportsActivePlate: () =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      if (!plate) return s;
      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      const res = generateSmartSupportsForPlate(plate.models, s.supportSettings);
      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                supports: res.supports,
                trunks: res.trunks,
                braces: res.braces,
                unifiedRaft: s.supportSettings.enableUnifiedRaft,
                raftThicknessMm: s.supportSettings.raftThicknessMm,
                supportStats: res.stats,
              }
            : p
        ),
        selectedSupportIds: [],
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage: `Gerados ${res.stats.totalSupports} suportes (${res.stats.miniSupportCount} mini, ${res.stats.trunkCount} troncos • -${res.stats.savingsPercent.toFixed(0)}% resina)`,
      };
    }),

  generateSupportsAllPlates: () =>
    set((s) => {
      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      let totalSups = 0;
      const nextPlates = s.plates.map((p) => {
        if (p.models.length === 0) return p;
        const res = generateSmartSupportsForPlate(p.models, s.supportSettings);
        totalSups += res.stats.totalSupports;
        return {
          ...p,
          supports: res.supports,
          trunks: res.trunks,
          braces: res.braces,
          unifiedRaft: s.supportSettings.enableUnifiedRaft,
          raftThicknessMm: s.supportSettings.raftThicknessMm,
          supportStats: res.stats,
        };
      });
      return {
        plates: nextPlates,
        selectedSupportIds: [],
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage: `Suportes otimizados gerados em todas as ${s.plates.length} placas (${totalSups} pontas)`,
      };
    }),

  clearSupportsActivePlate: () =>
    set((s) => ({
      plates: s.plates.map((p) =>
        p.id === s.activePlateId
          ? { ...p, supports: [], trunks: [], braces: [], supportStats: emptyStats() }
          : p
      ),
      selectedSupportIds: [],
      statusMessage: 'Suportes da placa removidos',
    })),

  addManualSupportAt: (modelId, point, normal) =>
    set((s) => {
      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      const { support, trunk } = createManualSupport(modelId, point, normal, s.supportSettings);
      return {
        plates: s.plates.map((p) => {
          if (p.id !== s.activePlateId) return p;
          const supports = [...p.supports, support];
          const trunks = [...p.trunks, trunk];
          return {
            ...p,
            supports,
            trunks,
            supportStats: computeSupportStats(supports, trunks, p.braces, s.supportSettings),
          };
        }),
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage: 'Suporte manual adicionado (Ctrl+Z para desfazer)',
      };
    }),

  deleteSupportById: (supportId) =>
    set((s) => {
      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      return {
        plates: s.plates.map((p) => {
          if (p.id !== s.activePlateId) return p;
          const supports = p.supports.filter((x) => x.id !== supportId);
          const activeTrunkIds = new Set(supports.map((x) => x.trunkId));
          const trunks = p.trunks
            .filter((t) => activeTrunkIds.has(t.id))
            .map((t) => ({ ...t, supportIds: t.supportIds.filter((id) => id !== supportId) }));
          const validTrunkIds = new Set(trunks.map((t) => t.id));
          const braces = p.braces.filter(
            (b) => validTrunkIds.has(b.trunkAId) && validTrunkIds.has(b.trunkBId)
          );
          return {
            ...p,
            supports,
            trunks,
            braces,
            supportStats: computeSupportStats(supports, trunks, braces, s.supportSettings),
          };
        }),
        selectedSupportIds: s.selectedSupportIds.filter((id) => id !== supportId),
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage: 'Suporte individual removido (Ctrl+Z para desfazer)',
      };
    }),

  fuseSelectedSupports: () =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      if (!plate || s.selectedSupportIds.length < 2) return s;
      const res = fuseSupportsIntoOneTrunk(
        s.selectedSupportIds,
        plate.supports,
        plate.trunks,
        plate.braces,
        s.supportSettings
      );
      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                supports: res.supports,
                trunks: res.trunks,
                braces: res.braces,
                supportStats: res.stats,
              }
            : p
        ),
        selectedSupportIds: [],
        statusMessage: `${s.selectedSupportIds.length} suportes fundidos em um único tronco!`,
      };
    }),

  connectSelectedSupports: () =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      if (!plate || s.selectedSupportIds.length < 2) return s;
      const res = connectSupportsManually(
        s.selectedSupportIds,
        plate.supports,
        plate.trunks,
        plate.braces,
        s.supportSettings
      );
      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? { ...p, braces: res.braces, supportStats: res.stats }
            : p
        ),
        selectedSupportIds: [],
        statusMessage: 'Conexões cruzadas adicionadas entre os suportes selecionados!',
      };
    }),
}));
