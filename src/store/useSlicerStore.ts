import { create } from 'zustand';
import {
  BUILTIN_RESIN_PRESETS,
  DEFAULT_PRINT_SETTINGS,
  loadCustomPrinters,
  loadCustomResins,
  loadSavedSupportSettings,
  PRINTER_PRESETS,
} from '../types/slicer';
import { createInitialPlates, SlicerState } from './storeHelpers';
import { createPlateSlice } from './slices/plateSlice';
import { createModelSlice } from './slices/modelSlice';
import { createHollowAndPaintSlice } from './slices/hollowAndPaintSlice';
import { createSupportSlice } from './slices/supportSlice';

const initial = createInitialPlates();
const initialModelId = initial.plates[0].models[0]?.id ?? null;

export const useSlicerStore = create<SlicerState>((...a) => ({
  // Initial State
  printer: PRINTER_PRESETS[0], // Creality LD-002H
  customPrinters: loadCustomPrinters(),
  activeResinId: BUILTIN_RESIN_PRESETS[0].id,
  customResins: loadCustomResins(),
  printSettings: { ...DEFAULT_PRINT_SETTINGS },
  supportSettings: loadSavedSupportSettings(),
  plates: initial.plates,
  activePlateId: initial.activePlateId,
  viewMode: 'single',
  activeTool: 'select',
  selectionMode: 'single',
  selectedModelId: initialModelId,
  selectedModelIds: initialModelId ? [initialModelId] : [],
  selectedSupportIds: [],
  activeSupportSection: 'tip',
  clipboardModels: [],
  measurePoints: [],
  detectedIslands3D: [],
  cameraFocusRequest: null,
  showOverhangHeatmap: false,
  showBuildVolume: true,
  supportVisibility: 'all',
  assemblyPreview: false,
  assemblyRotateX90: false,
  xrayMode: false,
  clippingPercent: 0,
  clippingInverted: true,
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
  loadingTitle: null,
  loadingProgress: null,
  historyPast: [],
  historyFuture: [],

  // Modular Action Slices
  ...createPlateSlice(...a),
  ...createModelSlice(...a),
  ...createHollowAndPaintSlice(...a),
  ...createSupportSlice(...a),
}));
