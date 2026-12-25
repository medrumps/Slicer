import { StateCreator } from 'zustand';
import {
  BUILTIN_RESIN_PRESETS,
  DEFAULT_PRINT_SETTINGS,
  DEFAULT_SUPPORT_SETTINGS,
  Plate,
  PRINTER_PRESETS,
  PrinterProfile,
  ResinProfile,
  saveCustomPrinters,
  saveCustomResins,
  saveSupportSettings,
  SUPPORT_PRESETS,
} from '../../types/slicer';
import { exportProjectToFile, importProjectFromFile } from '../../engine/projectIO';
import { buildFallenAngelProject } from '../../engine/fallenAngelLoader';
import {
  clonePlatesForHistory,
  emptyStats,
  HistorySnapshot,
  SlicerState,
  uid,
} from '../storeHelpers';

export const createPlateSlice: StateCreator<
  SlicerState,
  [],
  [],
  Pick<
    SlicerState,
    | 'undo'
    | 'redo'
    | 'saveProject'
    | 'loadProject'
    | 'loadFallenAngelChallenge'
    | 'setPrinter'
    | 'addCustomPrinter'
    | 'deleteCustomPrinter'
    | 'selectResinProfile'
    | 'saveCurrentAsResinProfile'
    | 'deleteCustomResin'
    | 'updatePrintSettings'
    | 'updateSupportSettings'
    | 'applySupportPreset'
    | 'setActivePlate'
    | 'setViewMode'
    | 'setActiveTool'
    | 'toggleOverhangHeatmap'
    | 'toggleBuildVolume'
    | 'cycleSupportVisibility'
    | 'toggleAssemblyPreview'
    | 'toggleAssemblyRotateX90'
    | 'setStatusMessage'
    | 'addPlate'
    | 'duplicatePlate'
    | 'removePlate'
    | 'renamePlate'
  >
> = (set, get) => ({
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
    set({
      loadingTitle: 'Salvando Projeto (.resinflow)',
      loadingBanner: `Comprimindo ${s.plates.length} placa(s) em GZIP...`,
      loadingProgress: null,
    });
    void (async () => {
      try {
        await exportProjectToFile({
          printer: s.printer,
          printSettings: s.printSettings,
          supportSettings: s.supportSettings,
          activePlateId: s.activePlateId,
          plates: s.plates,
        });
        set({
          loadingBanner: null,
          loadingTitle: null,
          loadingProgress: null,
          statusMessage: `Projeto salvo compactado (${s.plates.length} placas em .resinflow)`,
        });
      } catch (err) {
        set({
          loadingBanner: null,
          loadingTitle: null,
          loadingProgress: null,
          statusMessage: err instanceof Error ? err.message : 'Erro ao salvar projeto',
        });
      }
    })();
  },

  loadProject: async (file) => {
    set({
      loadingTitle: 'Abrindo Projeto (.resinflow)',
      loadingBanner: `Carregando "${file.name}" (${(file.size / (1024 * 1024)).toFixed(1)} MB)...`,
      loadingProgress: null,
    });
    try {
      const loaded = await importProjectFromFile(file);
      const firstId = loaded.plates[0]?.models[0]?.id ?? null;
      // Merge with matching built-in preset so legacy .resinflow files inherit newer fields (e.g. ctbPortraitLcd)
      const matchedPreset = PRINTER_PRESETS.find((pr) => pr.id === loaded.printer?.id);
      const hydratedPrinter = matchedPreset
        ? { ...matchedPreset, ...loaded.printer, ctbPortraitLcd: loaded.printer.ctbPortraitLcd ?? matchedPreset.ctbPortraitLcd }
        : loaded.printer;
      set({
        printer: hydratedPrinter,
        printSettings: { ...DEFAULT_PRINT_SETTINGS, ...loaded.printSettings },
        supportSettings: { ...DEFAULT_SUPPORT_SETTINGS, ...loaded.supportSettings },
        plates: loaded.plates,
        activePlateId: loaded.activePlateId || loaded.plates[0]?.id,
        selectedModelId: firstId,
        selectedModelIds: firstId ? [firstId] : [],
        selectedSupportIds: [],
        historyPast: [],
        historyFuture: [],
        loadingBanner: null,
        loadingTitle: null,
        loadingProgress: null,
        statusMessage: `Projeto carregado: ${file.name} (${loaded.plates.length} placas)`,
      });
    } catch (err) {
      set({
        loadingBanner: null,
        loadingTitle: null,
        loadingProgress: null,
        statusMessage: err instanceof Error ? err.message : 'Erro ao abrir arquivo .resinflow',
      });
    }
  },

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
      const firstId = res.plates[0]?.models[0]?.id ?? null;
      set({
        plates: res.plates,
        activePlateId: res.plates[0]?.id ?? '',
        viewMode: 'overview',
        selectedModelId: firstId,
        selectedModelIds: firstId ? [firstId] : [],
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

  setPrinter: (printerId) =>
    set((s) => {
      const found =
        PRINTER_PRESETS.find((p) => p.id === printerId) ??
        s.customPrinters.find((p) => p.id === printerId);
      if (!found) return s;
      return {
        printer: found,
        statusMessage: `Impressora alterada para ${found.name} (${found.widthMm}×${found.depthMm}×${found.heightMm}mm)`,
      };
    }),

  addCustomPrinter: (input) =>
    set((s) => {
      const pixelSizeMm = Number((input.widthMm / Math.max(1, input.resX)).toFixed(3));
      const newPrinter: PrinterProfile = {
        ...input,
        id: uid('prn_custom'),
        brand: input.brand?.trim() || 'Customizada',
        name: input.name.trim() || 'Minha Impressora',
        pixelSizeMm,
        isCustom: true,
      };
      const nextCustom = [...s.customPrinters, newPrinter];
      saveCustomPrinters(nextCustom);
      return {
        customPrinters: nextCustom,
        printer: newPrinter,
        statusMessage: `Impressora "${newPrinter.name}" salva e selecionada!`,
      };
    }),

  deleteCustomPrinter: (printerId) =>
    set((s) => {
      const nextCustom = s.customPrinters.filter((p) => p.id !== printerId);
      saveCustomPrinters(nextCustom);
      const nextPrinter = s.printer.id === printerId ? PRINTER_PRESETS[0] : s.printer;
      return {
        customPrinters: nextCustom,
        printer: nextPrinter,
        statusMessage: 'Impressora customizada removida',
      };
    }),

  selectResinProfile: (resinId) =>
    set((s) => {
      const found =
        BUILTIN_RESIN_PRESETS.find((r) => r.id === resinId) ??
        s.customResins.find((r) => r.id === resinId);
      if (!found) return s;
      return {
        activeResinId: found.id,
        printSettings: { ...found.settings },
        statusMessage: `Resina "${found.name}" aplicada (${found.settings.layerHeightMm}mm • ${found.settings.normalExposureSec}s)`,
      };
    }),

  saveCurrentAsResinProfile: (name, description) =>
    set((s) => {
      const cleanName = name.trim() || `Minha Resina ${s.customResins.length + 1}`;
      const profile: ResinProfile = {
        id: uid('res_custom'),
        name: cleanName,
        description: description?.trim() || 'Perfil calibrado pelo usuário',
        colorHex: '#f59e0b',
        isCustom: true,
        settings: { ...s.printSettings },
      };
      const nextCustom = [...s.customResins, profile];
      saveCustomResins(nextCustom);
      return {
        customResins: nextCustom,
        activeResinId: profile.id,
        statusMessage: `Perfil de resina "${cleanName}" salvo neste navegador!`,
      };
    }),

  deleteCustomResin: (resinId) =>
    set((s) => {
      const nextCustom = s.customResins.filter((r) => r.id !== resinId);
      saveCustomResins(nextCustom);
      const nextActive =
        s.activeResinId === resinId ? BUILTIN_RESIN_PRESETS[0].id : s.activeResinId;
      return {
        customResins: nextCustom,
        activeResinId: nextActive,
        statusMessage: 'Perfil de resina customizado removido',
      };
    }),

  updatePrintSettings: (patch) =>
    set((s) => ({ printSettings: { ...s.printSettings, ...patch } })),

  updateSupportSettings: (patch) =>
    set((s) => {
      const next = { ...s.supportSettings, ...patch };
      saveSupportSettings(next);
      return { supportSettings: next };
    }),

  applySupportPreset: (style) =>
    set((s) => {
      const next = { ...s.supportSettings, ...SUPPORT_PRESETS[style], style };
      saveSupportSettings(next);
      return {
        supportSettings: next,
        statusMessage: `Perfil de suporte "${style}" aplicado`,
      };
    }),

  setActivePlate: (plateId) =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === plateId);
      const firstId = plate?.models[0]?.id ?? null;
      return {
        activePlateId: plateId,
        viewMode: 'single',
        assemblyPreview: false,
        selectedModelId: firstId,
        selectedModelIds:
          s.selectionMode === 'multi' ? s.selectedModelIds : firstId ? [firstId] : [],
        selectedSupportIds: [],
      };
    }),

  setViewMode: (mode) => set({ viewMode: mode, assemblyPreview: false }),

  setActiveTool: (tool) => set({ activeTool: tool }),

  toggleOverhangHeatmap: () => set((s) => ({ showOverhangHeatmap: !s.showOverhangHeatmap })),

  toggleBuildVolume: () => set((s) => ({ showBuildVolume: !s.showBuildVolume })),

  cycleSupportVisibility: () =>
    set((s) => {
      const next: 'all' | 'tips-only' | 'hidden' =
        s.supportVisibility === 'all'
          ? 'tips-only'
          : s.supportVisibility === 'tips-only'
          ? 'hidden'
          : 'all';
      const label =
        next === 'tips-only'
          ? 'Suportes: Só Pontas (troncos e travas ocultos — ideal p/ caçar ilhas!)'
          : next === 'hidden'
          ? 'Suportes: Ocultos'
          : 'Suportes: Todos visíveis';
      return { supportVisibility: next, statusMessage: label };
    }),

  toggleAssemblyPreview: () =>
    set((s) => ({
      assemblyPreview: !s.assemblyPreview,
      statusMessage: !s.assemblyPreview
        ? 'Prévia Montada ativa — conferindo altura real da peça sem alterar suas placas'
        : 'Voltando às placas de impressão',
    })),

  toggleAssemblyRotateX90: () =>
    set((s) => ({
      assemblyRotateX90: !s.assemblyRotateX90,
      statusMessage: !s.assemblyRotateX90
        ? 'Montagem girada +90° (modo ZBrush Y-up)'
        : 'Montagem no eixo padrão (Z-up)',
    })),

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
});
