import * as THREE from 'three';
import { StateCreator } from 'zustand';
import { ModelInstance, Plate, PrinterProfile, Vec3 } from '../../types/slicer';

/**
 * Finds a clean non-overlapping (X, Z) spot on the build plate for a pasted/duplicated/moved model,
 * allowing repeated Ctrl+V to neatly fill the entire plate without stacking copies on top of each other.
 */
function findFreeSpotOnPlate(
  src: ModelInstance,
  existingModels: ModelInstance[],
  printer: PrinterProfile,
  gapMm = 4.0
): Vec3 {
  const srcBounds = computeModelWorldBounds(src);
  const w = Math.max(4, srcBounds.width);
  const d = Math.max(4, srcBounds.depth);
  const halfW = w / 2;
  const halfD = d / 2;
  const maxX = Math.max(0, printer.widthMm / 2 - halfW - 2);
  const maxZ = Math.max(0, printer.depthMm / 2 - halfD - 2);

  const existingBoxes = existingModels.map((m) => computeModelWorldBounds(m));
  const overlaps = (cx: number, cz: number) => {
    const minX = cx - halfW - gapMm;
    const maxBx = cx + halfW + gapMm;
    const minZ = cz - halfD - gapMm;
    const maxBz = cz + halfD + gapMm;
    for (const b of existingBoxes) {
      if (minX < b.maxX && maxBx > b.minX && minZ < b.maxZ && maxBz > b.minZ) {
        return true;
      }
    }
    return false;
  };

  if (existingBoxes.length === 0) {
    return [0, src.position[1], 0];
  }

  // First try right next to the source model (classic side-by-side Ctrl+V feel)
  const stepX = w + gapMm;
  const stepZ = d + gapMm;
  const quickCandidates: [number, number][] = [
    [src.position[0] + stepX, src.position[2]],
    [src.position[0] - stepX, src.position[2]],
    [src.position[0], src.position[2] + stepZ],
    [src.position[0], src.position[2] - stepZ],
  ];
  for (const [cx, cz] of quickCandidates) {
    if (Math.abs(cx) <= maxX && Math.abs(cz) <= maxZ && !overlaps(cx, cz)) {
      return [cx, src.position[1], cz];
    }
  }

  // Otherwise scan the entire build plate grid to fill empty space cleanly
  const scanStep = Math.max(4, Math.min(w, d) * 0.45);
  let bestSpot: [number, number] | null = null;
  let bestDist = Infinity;
  for (let z = -maxZ; z <= maxZ; z += scanStep) {
    for (let x = -maxX; x <= maxX; x += scanStep) {
      if (!overlaps(x, z)) {
        const dist = Math.hypot(x, z);
        if (dist < bestDist) {
          bestDist = dist;
          bestSpot = [x, z];
        }
      }
    }
  }
  if (bestSpot) {
    return [bestSpot[0], src.position[1], bestSpot[1]];
  }

  // Fallback: offset slightly so user can still see and drag it
  const offset = ((existingModels.length % 5) + 1) * 6;
  return [
    Math.min(maxX, Math.max(-maxX, src.position[0] + offset)),
    src.position[1],
    Math.min(maxZ, Math.max(-maxZ, src.position[2] + offset)),
  ];
}
import {
  clampPositionAbovePlate,
  computeCenterYForBottom,
  computeMeshVolumeMm3,
  createDemoGeometry,
  getGeometry,
  parseModelFile,
  registerGeometry,
} from '../../engine/geometryUtils';
import { findOptimalOrientation } from '../../engine/orientEngine';
import { cutModelWithKey } from '../../engine/cutEngine';
import { analyzeAndRepairMesh } from '../../engine/meshRepairEngine';
import {
  computeCompactNesting,
  computeModelWorldBounds,
  packModelsAcrossPlates,
} from '../../engine/nestingEngine';
import { computeAssemblyStats } from '../../engine/assemblyEngine';
import { generateSmartSupportsForPlate, computeSupportStats } from '../../engine/supportEngine';
import { parseChituboxFile } from '../../engine/chituboxParser';
import { parseLycheeOrCtpFile } from '../../engine/lysParser';
import {
  ClipboardEntry,
  clonePlatesForHistory,
  cloneSupportsWithOffset,
  defaultHollow,
  emptyStats,
  extractSupportsForModel,
  HistorySnapshot,
  MODEL_COLORS,
  removeSupportsForModel,
  SlicerState,
  translateSupportsForModel,
  uid,
} from '../storeHelpers';

export const createModelSlice: StateCreator<
  SlicerState,
  [],
  [],
  Pick<
    SlicerState,
    | 'setSelectionMode'
    | 'selectModel'
    | 'selectAllModelsAllPlates'
    | 'scaleSelectedModelsByFactor'
    | 'setSelectedModelsUniformScale'
    | 'scaleAssemblyToHeight'
    | 'importFiles'
    | 'addDemoModel'
    | 'updateModelTransform'
    | 'dropSelectedModelToBed'
    | 'autoOrientSelectedModel'
    | 'centerSelectedModel'
    | 'duplicateSelectedModel'
    | 'copySelectedModels'
    | 'pasteClipboardModels'
    | 'deleteSelectedModel'
    | 'moveModelToPlate'
    | 'moveSelectedModelsToPlate'
    | 'autoArrangeActivePlate'
    | 'cutSelectedModel'
    | 'repairSelectedModelMesh'
    | 'layModelFlatOnFace'
    | 'mirrorSelectedModel'
    | 'fillActivePlateWithSelected'
    | 'addSupportBlockerZone'
    | 'clearSupportBlockerZones'
    | 'addMeasurePoint'
    | 'clearMeasurePoints'
  >
> = (set, get) => ({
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
      if (!modelId) return { selectedModelId: null, selectedModelIds: [] };
      const isMulti = multi || s.selectionMode === 'multi';
      if (!isMulti) return { selectedModelId: modelId, selectedModelIds: [modelId] };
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

  scaleAssemblyToHeight: (targetHeightMm) =>
    set((s) => {
      if (!Number.isFinite(targetHeightMm) || targetHeightMm <= 1) return s;
      const stats = computeAssemblyStats(s.plates, s.assemblyRotateX90);
      if (stats.modelCount === 0 || stats.heightMm <= 0.1) return s;

      const factor = targetHeightMm / stats.heightMm;
      if (!Number.isFinite(factor) || Math.abs(factor - 1) < 1e-4) return s;

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };

      let totalScaled = 0;
      const nextPlates = s.plates.map((p) => {
        if (p.models.length === 0) return p;
        let updatedPlate: Plate = p;
        const nextModels = p.models.map((m) => {
          totalScaled++;
          const nextScale: Vec3 = [
            Math.max(0.05, Math.min(20, m.scale[0] * factor)),
            Math.max(0.05, Math.min(20, m.scale[1] * factor)),
            Math.max(0.05, Math.min(20, m.scale[2] * factor)),
          ];
          const safePos = clampPositionAbovePlate(m.geometryId, m.position, m.rotation, nextScale, 0);
          if (updatedPlate.supports.some((sup) => sup.modelId === m.id)) {
            updatedPlate = {
              ...updatedPlate,
              ...removeSupportsForModel(updatedPlate, m.id, s.supportSettings),
            };
          }
          return { ...m, scale: nextScale, position: safePos };
        });
        return { ...updatedPlate, models: nextModels };
      });

      return {
        plates: nextPlates,
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        selectedSupportIds: [],
        statusMessage: `Altura final do conjunto ajustada para ${targetHeightMm.toFixed(1)} mm (${totalScaled} peças escaladas em ${s.plates.length} placa(s))`,
      };
    }),

  importFiles: async (files) => {
    const fileArr = Array.from(files);
    const { activePlateId, supportSettings } = get();

    for (const file of fileArr) {
      try {
        if (file.name.toLowerCase().endsWith('.chitubox')) {
          set({
            loadingTitle: 'Importando Projeto ChiTuBox (.chitubox)',
            loadingBanner: `Lendo malhas e suportes de "${file.name}"...`,
            loadingProgress: null,
          });
          await new Promise((r) => setTimeout(r, 16));
          const parsed = await parseChituboxFile(file, supportSettings);

          set((s) => {
            const plate = s.plates.find((p) => p.id === activePlateId);
            const baseCount = plate?.models.length ?? 0;
            const newModels: ModelInstance[] = [];
            const addedSupports = [...(plate?.supports ?? [])];
            const addedTrunks = [...(plate?.trunks ?? [])];
            const addedBraces = [...(plate?.braces ?? [])];

            parsed.models.forEach((pm, idx) => {
              const geoId = uid('geo_cbx');
              const mdlId = uid('mdl');
              registerGeometry(geoId, pm.geometry);
              newModels.push({
                id: mdlId,
                name: pm.name,
                geometryId: geoId,
                originalGeometryId: geoId,
                position: pm.position,
                rotation: [0, 0, 0],
                scale: [1, 1, 1],
                baseVolumeMm3: pm.volumeMm3,
                originalVolumeMm3: pm.volumeMm3,
                baseSize: pm.size,
                originalCenter: pm.originalCenter,
                color: MODEL_COLORS[(baseCount + idx) % MODEL_COLORS.length],
                hollow: defaultHollow(),
                drainHoles: [],
              });
              for (const sup of pm.supports) {
                addedSupports.push({ ...sup, modelId: mdlId });
              }
              addedTrunks.push(...pm.trunks);
              addedBraces.push(...pm.braces);
            });

            const firstNewId = newModels[0]?.id ?? s.selectedModelId;
            return {
              plates: s.plates.map((p) =>
                p.id === activePlateId
                  ? {
                      ...p,
                      models: [...p.models, ...newModels],
                      supports: addedSupports,
                      trunks: addedTrunks,
                      braces: addedBraces,
                      supportStats: computeSupportStats(
                        addedSupports,
                        addedTrunks,
                        addedBraces,
                        s.supportSettings
                      ),
                    }
                  : p
              ),
              selectedModelId: firstNewId,
              selectedModelIds: newModels.map((m) => m.id),
              loadingBanner: null,
              loadingTitle: null,
              loadingProgress: null,
              statusMessage: `Importado .chitubox: ${file.name} (${newModels.length} peça(s) • ${parsed.totalSupports} suportes • ${parsed.totalTrunks} troncos • ${parsed.totalBraces} conexões)`,
            };
          });
          continue;
        }

        if (
          file.name.toLowerCase().endsWith('.lys') ||
          file.name.toLowerCase().endsWith('.lyt') ||
          file.name.toLowerCase().endsWith('.ctp')
        ) {
          set({
            loadingTitle: 'Importando Cena Lychee / ChiTuBox Pro',
            loadingBanner: `Extraindo malhas de "${file.name}"...`,
            loadingProgress: null,
          });
          await new Promise((r) => setTimeout(r, 16));
          const parsedMeshes = await parseLycheeOrCtpFile(file);

          set((s) => {
            const plate = s.plates.find((p) => p.id === activePlateId);
            const existingCount = plate?.models.length ?? 0;
            const newModels: ModelInstance[] = parsedMeshes.map((pm, idx) => {
              const geoId = uid('geo');
              registerGeometry(geoId, pm.geometry);
              const pos = clampPositionAbovePlate(
                geoId,
                [(idx - (parsedMeshes.length - 1) / 2) * 24, 0, 0],
                [0, 0, 0],
                [1, 1, 1],
                0
              );
              return {
                id: uid('mdl'),
                name: pm.name,
                geometryId: geoId,
                originalGeometryId: geoId,
                position: pos,
                rotation: [0, 0, 0],
                scale: [1, 1, 1],
                baseVolumeMm3: pm.volumeMm3,
                originalVolumeMm3: pm.volumeMm3,
                baseSize: pm.size,
                originalCenter: pm.originalCenter,
                color: MODEL_COLORS[(existingCount + idx) % MODEL_COLORS.length],
                hollow: defaultHollow(),
                drainHoles: [],
              };
            });

            return {
              plates: s.plates.map((p) =>
                p.id === activePlateId ? { ...p, models: [...p.models, ...newModels] } : p
              ),
              selectedModelId: newModels[0]?.id ?? s.selectedModelId,
              selectedModelIds: newModels[0] ? [newModels[0].id] : s.selectedModelIds,
              loadingBanner: null,
              loadingTitle: null,
              loadingProgress: null,
              statusMessage: `Importado ${file.name}: ${newModels.length} ${
                newModels.length === 1 ? 'malha extraída' : 'malhas extraídas'
              }!`,
            };
          });
          continue;
        }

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
            position: [(offset % 40) - 10, parsed.size[1] / 2 + supportSettings.zLiftMm, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            baseVolumeMm3: parsed.volumeMm3,
            originalVolumeMm3: parsed.volumeMm3,
            baseSize: parsed.size,
            originalCenter: parsed.originalCenter,
            color: MODEL_COLORS[(plate?.models.length ?? 0) % MODEL_COLORS.length],
            hollow: defaultHollow(),
            drainHoles: [],
          };
          return {
            plates: s.plates.map((p) =>
              p.id === activePlateId ? { ...p, models: [...p.models, newModel] } : p
            ),
            selectedModelId: newModel.id,
            selectedModelIds: [newModel.id],
            statusMessage: `Importado: ${parsed.name} (${(parsed.volumeMm3 / 1000).toFixed(2)} mL)`,
          };
        });
      } catch (err) {
        set({
          loadingBanner: null,
          loadingTitle: null,
          loadingProgress: null,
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
      const lift =
        kind === 'calibration-cube' || kind === 'resin-calibration'
          ? 0
          : s.supportSettings.zLiftMm;
      const offsetX = count === 0 ? 0 : (count % 2 === 0 ? -1 : 1) * Math.min(35, count * 18);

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
        selectedModelIds: [newModel.id],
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

        // Multi-selection translation: move all other selected models on the active plate together!
        const isMultiMove =
          !rotChanged &&
          !scaleChanged &&
          s.selectedModelIds.length > 1 &&
          s.selectedModelIds.includes(modelId) &&
          (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4 || Math.abs(dz) > 1e-4);

        if (isMultiMove) {
          const selSet = new Set(s.selectedModelIds);
          let updatedPlate: Plate = { ...p };
          const multiModels = p.models.map((m) => {
            if (!selSet.has(m.id)) return m;
            const movedPos =
              m.id === modelId
                ? safePos
                : clampPositionAbovePlate(
                    m.geometryId,
                    [m.position[0] + dx, m.position[1] + dy, m.position[2] + dz],
                    m.rotation,
                    m.scale,
                    0
                  );
            const mdx = movedPos[0] - m.position[0];
            const mdy = movedPos[1] - m.position[1];
            const mdz = movedPos[2] - m.position[2];
            updatedPlate = {
              ...updatedPlate,
              ...translateSupportsForModel(updatedPlate, m.id, mdx, mdy, mdz, s.supportSettings),
            };
            return { ...m, position: movedPos };
          });
          return { ...updatedPlate, models: multiModels };
        }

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
      const targetIds = new Set(
        s.selectedModelIds.length > 0
          ? s.selectedModelIds
          : s.selectedModelId
          ? [s.selectedModelId]
          : []
      );
      if (targetIds.size === 0) return s;

      const safeLift = Math.max(0, liftMm);
      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      let lastBottomMm = 0;

      const nextPlates = s.plates.map((p) => {
        if (p.id !== s.activePlateId) return p;
        let updatedPlate: Plate = p;
        const nextModels = p.models.map((m) => {
          if (!targetIds.has(m.id)) return m;
          const baseZeroY = computeCenterYForBottom(m.geometryId, m.rotation, m.scale, 0);
          // liftMm === 0 ("Na Mesa"): snap bottom to Z = 0.
          // liftMm > 0 ("+5mm"): INCREMENTALLY raise +liftMm on every click (0 -> 5 -> 10 -> 15...)!
          const nextY = safeLift > 0 ? Math.max(baseZeroY, m.position[1]) + safeLift : baseZeroY;
          const dy = nextY - m.position[1];
          lastBottomMm = Math.max(0, nextY - baseZeroY);
          if (Math.abs(dy) > 1e-4) {
            updatedPlate = {
              ...updatedPlate,
              ...translateSupportsForModel(updatedPlate, m.id, 0, dy, 0, s.supportSettings),
            };
          }
          return { ...m, position: [m.position[0], nextY, m.position[2]] as Vec3 };
        });
        return { ...updatedPlate, models: nextModels };
      });

      return {
        plates: nextPlates,
        historyPast: [...s.historyPast.slice(-24), snap],
        historyFuture: [],
        statusMessage:
          safeLift > 0
            ? `Elevado +${safeLift} mm (base agora a ${lastBottomMm.toFixed(1)} mm acima da placa)`
            : 'Modelo apoiado exatamente sobre a placa (Z = 0)',
      };
    }),

  autoOrientSelectedModel: (withSupports = false, allPlates = false) =>
    set((s) => {
      const allProjectModels = s.plates.flatMap((p) => p.models);
      if (allProjectModels.length === 0) {
        return { statusMessage: 'Adicione ao menos um modelo para aplicar a Mágica' };
      }

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };

      const selectedSet = new Set(
        s.selectedModelIds.length > 0
          ? s.selectedModelIds
          : s.selectedModelId
          ? [s.selectedModelId]
          : []
      );

      // Detect if selection spans multiple plates (e.g. after "Selecionar Todas" in Multi mode)
      const platesWithSelected = s.plates.filter((p) =>
        p.models.some((m) => selectedSet.has(m.id))
      );
      const runAcrossAllPlates =
        allPlates || s.viewMode === 'overview' || platesWithSelected.length > 1;

      // Mágica (withSupports = true): orienta, distribui/re-empacota em múltiplas placas e gera suportes em todas
      if (withSupports) {
        const targetBottom = s.supportSettings.zLiftMm;
        const activePlate = s.plates.find((p) => p.id === s.activePlateId) ?? s.plates[0];
        const sourceModels = runAcrossAllPlates
          ? allProjectModels
          : activePlate && activePlate.models.length > 0
          ? activePlate.models
          : allProjectModels;

        let lastAngleSummary = '';
        const orientedModels: ModelInstance[] = sourceModels.map((m) => {
          const result = findOptimalOrientation(m, s.supportSettings.overhangAngleDeg, s.printer);
          const nextRot = result ? result.rotation : m.rotation;
          if (result) lastAngleSummary = result.angleSummary;
          const exactY = computeCenterYForBottom(m.geometryId, nextRot, m.scale, targetBottom);
          return {
            ...m,
            rotation: nextRot,
            position: [m.position[0], exactY, m.position[2]] as Vec3,
          };
        });

        // Always run MaxRects + MABB Yaw packing (even for 1 piece, aligns long axis to the 130mm plate!)
        const packedGroups: ModelInstance[][] = packModelsAcrossPlates(
          orientedModels,
          s.printer,
          2.5
        );

        let totalSupports = 0;
        let totalTrunks = 0;
        let weightedSavingsSum = 0;

        const buildSupportedPlate = (group: ModelInstance[], id: string, name: string): Plate => {
          const supRes = generateSmartSupportsForPlate(group, s.supportSettings);
          totalSupports += supRes.stats.totalSupports;
          totalTrunks += supRes.stats.trunkCount;
          weightedSavingsSum +=
            supRes.stats.savingsPercent * Math.max(1, supRes.stats.totalSupports);
          return {
            id,
            name,
            models: group,
            supports: supRes.supports,
            trunks: supRes.trunks,
            braces: supRes.braces,
            unifiedRaft: s.supportSettings.enableUnifiedRaft,
            raftThicknessMm: s.supportSettings.raftThicknessMm,
            supportStats: supRes.stats,
          };
        };

        let nextPlates: Plate[];
        let nextActivePlateId = s.activePlateId;

        if (runAcrossAllPlates) {
          // Re-consolida TODAS as peças do projeto no número exato de placas necessárias
          nextPlates = packedGroups.map((group, idx) =>
            buildSupportedPlate(
              group,
              s.plates[idx]?.id ?? uid('plate'),
              `Placa ${idx + 1}`
            )
          );
          if (!nextPlates.some((p) => p.id === nextActivePlateId)) {
            nextActivePlateId = nextPlates[0].id;
          }
        } else {
          const firstGroup = packedGroups[0] ?? orientedModels;
          const updatedFirst = buildSupportedPlate(
            firstGroup,
            activePlate.id,
            activePlate.name
          );
          const extraPlates = packedGroups
            .slice(1)
            .map((group, idx) =>
              buildSupportedPlate(group, uid('plate'), `Placa ${s.plates.length + idx + 1}`)
            );
          nextPlates = [
            ...s.plates.map((p) => (p.id === activePlate.id ? updatedFirst : p)),
            ...extraPlates,
          ];
        }

        const avgSavings = totalSupports > 0 ? weightedSavingsSum / totalSupports : 0;
        const activeResultPlate =
          nextPlates.find((p) => p.id === nextActivePlateId) ?? nextPlates[0];
        const firstPlateModelId =
          activeResultPlate?.models.find((m) => m.id === s.selectedModelId)?.id ??
          activeResultPlate?.models[0]?.id ??
          null;

        const msg =
          packedGroups.length > 1
            ? `Mágica: ${orientedModels.length} peças orientadas, distribuídas em ${packedGroups.length} placas + ${totalSupports} suportes (-${avgSavings.toFixed(0)}% resina)`
            : orientedModels.length > 1
            ? `Mágica: ${orientedModels.length} peças orientadas e organizadas na placa + ${totalSupports} suportes (-${avgSavings.toFixed(0)}% resina)`
            : `Rotação Ideal (${lastAngleSummary}) + ${totalSupports} suportes em ${totalTrunks} troncos (-${avgSavings.toFixed(0)}% resina)`;

        return {
          plates: nextPlates,
          activePlateId: nextActivePlateId,
          selectedModelId: firstPlateModelId,
          selectedModelIds:
            s.selectionMode === 'multi'
              ? nextPlates.flatMap((p) => p.models.map((m) => m.id))
              : firstPlateModelId
              ? [firstPlateModelId]
              : [],
          selectedSupportIds: [],
          historyPast: [...s.historyPast, snap].slice(-30),
          historyFuture: [],
          statusMessage: msg,
        };
      }

      // Apenas Rotação Ideal (sem suportes): aplica em TODAS as peças selecionadas (inclusive em várias placas!)
      if (selectedSet.size === 0) {
        return { statusMessage: 'Selecione um ou mais modelos para aplicar a rotação ideal' };
      }

      const targetBottom = Math.max(s.supportSettings.zLiftMm, 0);
      let orientedCount = 0;
      let removedAnySupports = false;
      let lastAngleSummary = '';
      let lastReductionPct = 0;

      const nextPlates = s.plates.map((p) => {
        let plateChanged = false;
        let updatedPlate: Plate = p;
        const nextModels = p.models.map((m) => {
          if (!selectedSet.has(m.id)) return m;
          const result = findOptimalOrientation(m, s.supportSettings.overhangAngleDeg, s.printer);
          if (!result) return m;
          plateChanged = true;
          orientedCount++;
          lastAngleSummary = result.angleSummary;
          lastReductionPct = result.overhangReductionPct;
          const exactY = computeCenterYForBottom(
            m.geometryId,
            result.rotation,
            m.scale,
            targetBottom
          );
          if (updatedPlate.supports.some((sup) => sup.modelId === m.id)) {
            removedAnySupports = true;
            updatedPlate = {
              ...updatedPlate,
              ...removeSupportsForModel(updatedPlate, m.id, s.supportSettings),
            };
          }
          return {
            ...m,
            rotation: result.rotation,
            position: [m.position[0], exactY, m.position[2]] as Vec3,
          };
        });
        return plateChanged ? { ...updatedPlate, models: nextModels } : p;
      });

      if (orientedCount === 0) return s;

      return {
        plates: nextPlates,
        selectedSupportIds: [],
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage:
          orientedCount > 1
            ? `Rotação Ideal aplicada em ${orientedCount} peças${removedAnySupports ? ' • Suportes antigos removidos' : ''}`
            : removedAnySupports
            ? `Rotação Ideal (${lastAngleSummary}) • Suportes antigos removidos automaticamente`
            : `Rotação Ideal aplicada (${lastAngleSummary}) • Overhangs reduzidos em ${lastReductionPct.toFixed(0)}%`,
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
      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      const placedPos = findFreeSpotOnPlate(src, plate.models, s.printer);
      const newId = uid('mdl');
      const copy: ModelInstance = {
        ...src,
        id: newId,
        name: `${src.name.replace(/\s*\(\d+\)$/, '')} (${plate.models.length + 1})`,
        position: placedPos,
        rotation: [...src.rotation] as Vec3,
        scale: [...src.scale] as Vec3,
        hollow: { ...src.hollow },
        drainHoles: src.drainHoles.map((h) => ({ ...h })),
      };
      const dx = placedPos[0] - src.position[0];
      const dz = placedPos[2] - src.position[2];
      const bundle = extractSupportsForModel(plate, src.id);
      const clonedSup = cloneSupportsWithOffset(bundle, newId, dx, 0, dz);
      const nextSupports = [...plate.supports, ...clonedSup.supports];
      const nextTrunks = [...plate.trunks, ...clonedSup.trunks];
      const nextBraces = [...plate.braces, ...clonedSup.braces];

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                models: [...p.models, copy],
                supports: nextSupports,
                trunks: nextTrunks,
                braces: nextBraces,
                supportStats: computeSupportStats(nextSupports, nextTrunks, nextBraces, s.supportSettings),
              }
            : p
        ),
        selectedModelId: copy.id,
        selectedModelIds: [copy.id],
        historyPast: [...s.historyPast.slice(-24), snap],
        historyFuture: [],
        statusMessage:
          clonedSup.supports.length > 0
            ? `Peça duplicada com ${clonedSup.supports.length} suportes clonados: ${copy.name}`
            : `Peça duplicada: ${copy.name}`,
      };
    }),

  copySelectedModels: () =>
    set((s) => {
      const targetIds = new Set(
        s.selectedModelIds.length > 0
          ? s.selectedModelIds
          : s.selectedModelId
          ? [s.selectedModelId]
          : []
      );
      if (targetIds.size === 0) {
        return { statusMessage: 'Selecione uma ou mais peças antes de copiar (Ctrl+C)' };
      }
      const copied: ClipboardEntry[] = [];
      let totalSups = 0;
      for (const p of s.plates) {
        for (const m of p.models) {
          if (targetIds.has(m.id)) {
            const bundle = extractSupportsForModel(p, m.id);
            totalSups += bundle.supports.length;
            copied.push({
              model: {
                ...m,
                position: [...m.position] as Vec3,
                rotation: [...m.rotation] as Vec3,
                scale: [...m.scale] as Vec3,
                hollow: { ...m.hollow },
                drainHoles: m.drainHoles.map((h) => ({ ...h })),
              },
              ...bundle,
            });
          }
        }
      }
      if (copied.length === 0) return s;
      const supNote = totalSups > 0 ? ` (+ ${totalSups} suportes)` : '';
      return {
        clipboardModels: copied,
        statusMessage:
          copied.length === 1
            ? `Copiado: "${copied[0].model.name}"${supNote} — aperte Ctrl+V para colar nesta ou em outra placa`
            : `${copied.length} peças copiadas${supNote} — aperte Ctrl+V para colar em qualquer placa`,
      };
    }),

  pasteClipboardModels: () =>
    set((s) => {
      if (s.clipboardModels.length === 0) {
        return { statusMessage: 'Nenhuma peça copiada — selecione uma peça e aperte Ctrl+C primeiro' };
      }
      const targetPlate = s.plates.find((p) => p.id === s.activePlateId);
      if (!targetPlate) return s;

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };

      const workingModels = [...targetPlate.models];
      const workingSupports = [...targetPlate.supports];
      const workingTrunks = [...targetPlate.trunks];
      const workingBraces = [...targetPlate.braces];
      const pastedIds: string[] = [];
      let clonedSupCount = 0;

      for (const entry of s.clipboardModels) {
        const src = entry.model;
        const freePos = findFreeSpotOnPlate(src, workingModels, s.printer);
        const baseName = src.name.replace(/\s*\(\d+\)$/, '');
        const existingSame = workingModels.filter((m) => m.name.startsWith(baseName)).length;
        const newId = uid('mdl');
        const pasted: ModelInstance = {
          ...src,
          id: newId,
          name: existingSame > 0 ? `${baseName} (${existingSame + 1})` : baseName,
          position: freePos,
          rotation: [...src.rotation] as Vec3,
          scale: [...src.scale] as Vec3,
          hollow: { ...src.hollow },
          drainHoles: src.drainHoles.map((h) => ({ ...h })),
        };
        workingModels.push(pasted);
        pastedIds.push(newId);

        if (entry.supports.length > 0) {
          const dx = freePos[0] - src.position[0];
          const dz = freePos[2] - src.position[2];
          const cloned = cloneSupportsWithOffset(entry, newId, dx, 0, dz);
          workingSupports.push(...cloned.supports);
          workingTrunks.push(...cloned.trunks);
          workingBraces.push(...cloned.braces);
          clonedSupCount += cloned.supports.length;
        }
      }

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                models: workingModels,
                supports: workingSupports,
                trunks: workingTrunks,
                braces: workingBraces,
                supportStats: computeSupportStats(
                  workingSupports,
                  workingTrunks,
                  workingBraces,
                  s.supportSettings
                ),
              }
            : p
        ),
        selectedModelId: pastedIds[pastedIds.length - 1] ?? s.selectedModelId,
        selectedModelIds: pastedIds,
        historyPast: [...s.historyPast.slice(-24), snap],
        historyFuture: [],
        statusMessage:
          pastedIds.length === 1
            ? `Peça colada em ${targetPlate.name}${clonedSupCount > 0 ? ` com ${clonedSupCount} suportes` : ''} (${workingModels.length} peças na placa)`
            : `${pastedIds.length} peças coladas em ${targetPlate.name}${clonedSupCount > 0 ? ` (+${clonedSupCount} suportes)` : ''}`,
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
        selectedModelIds: s.selectedModelIds.filter((id) => id !== targetId),
        selectedSupportIds: [],
      };
    }),

  moveModelToPlate: (modelId, targetPlateId) =>
    set((s) => {
      const srcPlate = s.plates.find((p) => p.models.some((m) => m.id === modelId));
      if (!srcPlate || srcPlate.id === targetPlateId) return s;
      const model = srcPlate.models.find((m) => m.id === modelId);
      const dstPlate = s.plates.find((p) => p.id === targetPlateId);
      if (!model || !dstPlate) return s;

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      const freePos = findFreeSpotOnPlate(model, dstPlate.models, s.printer);

      return {
        plates: s.plates.map((p) => {
          if (p.id === srcPlate.id) {
            return {
              ...p,
              models: p.models.filter((m) => m.id !== modelId),
              ...removeSupportsForModel(p, modelId, s.supportSettings),
            };
          }
          if (p.id === targetPlateId) {
            return {
              ...p,
              models: [...p.models, { ...model, position: freePos }],
            };
          }
          return p;
        }),
        activePlateId: targetPlateId,
        selectedModelId: model.id,
        selectedModelIds: [model.id],
        historyPast: [...s.historyPast.slice(-24), snap],
        historyFuture: [],
        statusMessage: `"${model.name}" movido para ${dstPlate.name}`,
      };
    }),

  moveSelectedModelsToPlate: (targetPlateId) =>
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

      let nextPlates = s.plates;
      let destId = targetPlateId;
      let destName = '';

      if (targetPlateId === '__new__') {
        const newId = uid('plate');
        destName = `Placa ${s.plates.length + 1}`;
        const newPlate: Plate = {
          id: newId,
          name: destName,
          models: [],
          supports: [],
          trunks: [],
          braces: [],
          unifiedRaft: s.supportSettings.enableUnifiedRaft,
          raftThicknessMm: s.supportSettings.raftThicknessMm,
          supportStats: emptyStats(),
        };
        nextPlates = [...s.plates, newPlate];
        destId = newId;
      } else {
        const existing = s.plates.find((p) => p.id === targetPlateId);
        if (!existing) return s;
        destName = existing.name;
      }

      const movingEntries: ClipboardEntry[] = [];
      const strippedPlates = nextPlates.map((p) => {
        if (p.id === destId) return p;
        let updated: Plate = p;
        const remaining: ModelInstance[] = [];
        for (const m of p.models) {
          if (targetIds.has(m.id)) {
            const bundle = extractSupportsForModel(p, m.id);
            movingEntries.push({ model: m, ...bundle });
            updated = {
              ...updated,
              ...removeSupportsForModel(updated, m.id, s.supportSettings),
            };
          } else {
            remaining.push(m);
          }
        }
        return remaining.length !== p.models.length ? { ...updated, models: remaining } : p;
      });

      if (movingEntries.length === 0) return s;

      const finalPlates = strippedPlates.map((p) => {
        if (p.id !== destId) return p;
        const working = [...p.models];
        const workingSupports = [...p.supports];
        const workingTrunks = [...p.trunks];
        const workingBraces = [...p.braces];
        for (const entry of movingEntries) {
          const m = entry.model;
          const freePos = findFreeSpotOnPlate(m, working, s.printer);
          working.push({ ...m, position: freePos });
          if (entry.supports.length > 0) {
            const dx = freePos[0] - m.position[0];
            const dz = freePos[2] - m.position[2];
            const movedSup = cloneSupportsWithOffset(entry, m.id, dx, 0, dz);
            workingSupports.push(...movedSup.supports);
            workingTrunks.push(...movedSup.trunks);
            workingBraces.push(...movedSup.braces);
          }
        }
        return {
          ...p,
          models: working,
          supports: workingSupports,
          trunks: workingTrunks,
          braces: workingBraces,
          supportStats: computeSupportStats(
            workingSupports,
            workingTrunks,
            workingBraces,
            s.supportSettings
          ),
        };
      });

      return {
        plates: finalPlates,
        activePlateId: destId,
        selectedModelId: movingEntries[movingEntries.length - 1]?.model.id ?? null,
        selectedModelIds: movingEntries.map((e) => e.model.id),
        selectedSupportIds: [],
        historyPast: [...s.historyPast.slice(-24), snap],
        historyFuture: [],
        statusMessage:
          movingEntries.length === 1
            ? `"${movingEntries[0].model.name}" movido para ${destName}`
            : `${movingEntries.length} peças movidas para ${destName}`,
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
      const packed = computeCompactNesting(plate.models, s.printer, 2.5);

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
          selectedModelIds: [botModel.id],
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
        selectedModelIds: [botModel.id],
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage: `Peça dividida em ${cutPercent}%${addPin ? ' com pino de encaixe' : ''} na placa atual`,
      };
    }),

  repairSelectedModelMesh: () =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const model = plate?.models.find((m) => m.id === s.selectedModelId);
      if (!plate || !model) {
        return { statusMessage: 'Selecione uma peça para analisar e reparar a malha' };
      }
      const geo = getGeometry(model.geometryId);
      if (!geo) return s;

      const report = analyzeAndRepairMesh(geo);
      if (report.wasClean) {
        report.repairedGeometry.dispose();
        return { statusMessage: `${model.name}: ${report.summary}` };
      }

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      const newGeoId = uid('geo_rep');
      registerGeometry(newGeoId, report.repairedGeometry);
      const newVol = computeMeshVolumeMm3(report.repairedGeometry);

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
                        originalGeometryId: m.hollow.enabled ? m.originalGeometryId : newGeoId,
                        baseVolumeMm3: newVol,
                        originalVolumeMm3: m.hollow.enabled ? m.originalVolumeMm3 : newVol,
                      }
                    : m
                ),
              }
            : p
        ),
        historyPast: [...s.historyPast.slice(-24), snap],
        historyFuture: [],
        statusMessage: `${model.name}: ${report.summary}`,
      };
    }),

  layModelFlatOnFace: (modelId, worldNormal) =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const model = plate?.models.find((m) => m.id === modelId);
      if (!plate || !model) return s;

      const n = new THREE.Vector3(worldNormal[0], worldNormal[1], worldNormal[2]).normalize();
      if (n.lengthSq() < 1e-6) return s;

      const target = new THREE.Vector3(0, -1, 0);
      const qDelta = new THREE.Quaternion();
      const dot = n.dot(target);
      if (dot < -0.9999) {
        qDelta.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
      } else if (dot < 0.9999) {
        qDelta.setFromUnitVectors(n, target);
      }

      const qCur = new THREE.Quaternion().setFromEuler(new THREE.Euler(...model.rotation));
      const qNext = qDelta.multiply(qCur);
      const eNext = new THREE.Euler().setFromQuaternion(qNext, 'XYZ');
      const nextRot: Vec3 = [eNext.x, eNext.y, eNext.z];
      const nextY = computeCenterYForBottom(model.geometryId, nextRot, model.scale, 0);
      const nextPos: Vec3 = [model.position[0], nextY, model.position[2]];

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };

      const cleanedPlate = plate.supports.some((sup) => sup.modelId === model.id)
        ? { ...plate, ...removeSupportsForModel(plate, model.id, s.supportSettings) }
        : plate;

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...cleanedPlate,
                models: cleanedPlate.models.map((m) =>
                  m.id === model.id ? { ...m, rotation: nextRot, position: nextPos } : m
                ),
              }
            : p
        ),
        activeTool: 'select',
        selectedModelId: model.id,
        selectedModelIds: [model.id],
        selectedSupportIds: [],
        historyPast: [...s.historyPast.slice(-24), snap],
        historyFuture: [],
        statusMessage: `${model.name}: face apoiada perfeitamente plana na mesa (Y = 0)`,
      };
    }),

  mirrorSelectedModel: (axis) =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const model = plate?.models.find((m) => m.id === s.selectedModelId);
      if (!plate || !model) {
        return { statusMessage: 'Selecione uma peça para espelhar' };
      }

      const mirrorGeo = (geoId: string): string => {
        const src = getGeometry(geoId);
        if (!src) return geoId;
        const g = src.index ? src.toNonIndexed() : src.clone();
        const pos = g.getAttribute('position');
        const arr = pos.array as Float32Array;
        const axisIdx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i + axisIdx] = -arr[i + axisIdx];
        }
        // Flip triangle winding (swap v1 and v2) so normals stay outward & manifold for GPU slicing
        for (let i = 0; i < arr.length; i += 9) {
          for (let k = 0; k < 3; k++) {
            const tmp = arr[i + 3 + k];
            arr[i + 3 + k] = arr[i + 6 + k];
            arr[i + 6 + k] = tmp;
          }
        }
        pos.needsUpdate = true;
        g.computeVertexNormals();
        g.computeBoundingBox();
        g.computeBoundingSphere();
        const newId = uid('geo_mir');
        registerGeometry(newId, g);
        return newId;
      };

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };

      const newGeoId = mirrorGeo(model.geometryId);
      const newOrigGeoId =
        model.originalGeometryId === model.geometryId
          ? newGeoId
          : mirrorGeo(model.originalGeometryId);

      const safePos = clampPositionAbovePlate(
        newGeoId,
        model.position,
        model.rotation,
        model.scale,
        0
      );

      const cleanedPlate = plate.supports.some((sup) => sup.modelId === model.id)
        ? { ...plate, ...removeSupportsForModel(plate, model.id, s.supportSettings) }
        : plate;

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...cleanedPlate,
                models: cleanedPlate.models.map((m) =>
                  m.id === model.id
                    ? {
                        ...m,
                        geometryId: newGeoId,
                        originalGeometryId: newOrigGeoId,
                        position: safePos,
                      }
                    : m
                ),
              }
            : p
        ),
        selectedSupportIds: [],
        historyPast: [...s.historyPast.slice(-24), snap],
        historyFuture: [],
        statusMessage: `${model.name} espelhada no eixo ${axis.toUpperCase()} (normais preservadas)`,
      };
    }),

  fillActivePlateWithSelected: () =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const src = plate?.models.find((m) => m.id === s.selectedModelId);
      if (!plate || !src) {
        return { statusMessage: 'Selecione uma peça para preencher a placa' };
      }

      const margin = 2.0;
      const gap = 2.5;
      const srcBounds = computeModelWorldBounds(src);
      const halfW = srcBounds.width / 2;
      const halfD = srcBounds.depth / 2;
      const maxX = s.printer.widthMm / 2 - margin - halfW;
      const maxZ = s.printer.depthMm / 2 - margin - halfD;
      if (maxX < 0 || maxZ < 0) {
        return { statusMessage: 'A peça selecionada já ocupa quase toda a placa' };
      }

      const existingBoxes = plate.models.map((m) => {
        const b = computeModelWorldBounds(m);
        return { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
      });

      const overlapsAny = (cx: number, cz: number) => {
        const cMinX = cx - halfW - gap;
        const cMaxX = cx + halfW + gap;
        const cMinZ = cz - halfD - gap;
        const cMaxZ = cz + halfD + gap;
        return existingBoxes.some(
          (b) => !(cMaxX <= b.minX || cMinX >= b.maxX || cMaxZ <= b.minZ || cMinZ >= b.maxZ)
        );
      };

      const stepX = Math.max(2, Math.min(6, srcBounds.width * 0.25));
      const stepZ = Math.max(2, Math.min(6, srcBounds.depth * 0.25));

      const srcBundle = extractSupportsForModel(plate, src.id);
      const addedModels: ModelInstance[] = [];
      let allSupports = [...plate.supports];
      let allTrunks = [...plate.trunks];
      let allBraces = [...plate.braces];
      const MAX_COPIES = 64;

      for (let z = -maxZ; z <= maxZ + 0.01 && addedModels.length < MAX_COPIES; z += stepZ) {
        for (let x = -maxX; x <= maxX + 0.01 && addedModels.length < MAX_COPIES; x += stepX) {
          const cx = Math.min(maxX, x);
          const cz = Math.min(maxZ, z);
          if (overlapsAny(cx, cz)) continue;

          const newId = uid('mdl');
          const dx = cx - src.position[0];
          const dz = cz - src.position[2];
          const copyIdx = plate.models.length + addedModels.length + 1;

          const copy: ModelInstance = {
            ...src,
            id: newId,
            name: `${src.name.replace(/\s*\(\d+\)$/, '')} (${copyIdx})`,
            position: [cx, src.position[1], cz],
            rotation: [...src.rotation] as Vec3,
            scale: [...src.scale] as Vec3,
            hollow: { ...src.hollow },
          };
          addedModels.push(copy);
          existingBoxes.push({
            minX: cx - halfW,
            maxX: cx + halfW,
            minZ: cz - halfD,
            maxZ: cz + halfD,
          });

          if (srcBundle.supports.length > 0) {
            const cloned = cloneSupportsWithOffset(srcBundle, newId, dx, 0, dz);
            allSupports.push(...cloned.supports);
            allTrunks.push(...cloned.trunks);
            allBraces.push(...cloned.braces);
          }
        }
      }

      if (addedModels.length === 0) {
        return { statusMessage: 'Não há mais espaço livre nesta placa para novas cópias' };
      }

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      const nextStats = computeSupportStats(allSupports, allTrunks, allBraces, s.supportSettings);

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                models: [...p.models, ...addedModels],
                supports: allSupports,
                trunks: allTrunks,
                braces: allBraces,
                supportStats: nextStats,
              }
            : p
        ),
        historyPast: [...s.historyPast.slice(-24), snap],
        historyFuture: [],
        statusMessage: `Placa preenchida: +${addedModels.length} ${
          addedModels.length === 1 ? 'cópia adicionada' : 'cópias adicionadas'
        }${srcBundle.supports.length > 0 ? ' (com suportes clonados)' : ''}!`,
      };
    }),

  addSupportBlockerZone: (modelId, localCenter, radiusMm = 5.5) =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      const model = plate?.models.find((m) => m.id === modelId);
      if (!plate || !model) return s;

      const existing = model.blockedZones ?? [];
      const nextZones = [...existing, { id: uid('blk'), localCenter, radiusMm }];
      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                models: p.models.map((m) =>
                  m.id === modelId ? { ...m, blockedZones: nextZones } : m
                ),
              }
            : p
        ),
        statusMessage: `Zona Proibida marcada em ${model.name} (${nextZones.length} ${
          nextZones.length === 1 ? 'área protegida' : 'áreas protegidas'
        }) — clique em Gerar Suportes para aplicar`,
      };
    }),

  clearSupportBlockerZones: (modelId) =>
    set((s) => ({
      plates: s.plates.map((p) =>
        p.id === s.activePlateId
          ? {
              ...p,
              models: p.models.map((m) =>
                m.id === modelId ? { ...m, blockedZones: [] } : m
              ),
            }
          : p
      ),
      statusMessage: 'Zonas Proibidas removidas da peça selecionada',
    })),

  addMeasurePoint: (pt) =>
    set((s) => {
      const next = s.measurePoints.length >= 2 ? [pt] : [...s.measurePoints, pt];
      if (next.length === 2) {
        const [a, b] = next;
        const dist = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        return {
          measurePoints: next,
          statusMessage: `Régua 3D: ${dist.toFixed(2)} mm (ΔX ${Math.abs(b[0] - a[0]).toFixed(1)} • ΔY ${Math.abs(b[2] - a[2]).toFixed(1)} • ΔZ ${Math.abs(b[1] - a[1]).toFixed(1)} mm)`,
        };
      }
      return {
        measurePoints: next,
        statusMessage: 'Régua 3D: Ponto A marcado — clique no Ponto B para medir a distância',
      };
    }),

  clearMeasurePoints: () => set({ measurePoints: [] }),
});
