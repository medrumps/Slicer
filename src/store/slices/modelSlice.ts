import { StateCreator } from 'zustand';
import { ModelInstance, Plate, Vec3 } from '../../types/slicer';
import {
  clampPositionAbovePlate,
  computeCenterYForBottom,
  createDemoGeometry,
  parseModelFile,
  registerGeometry,
} from '../../engine/geometryUtils';
import { findOptimalOrientation } from '../../engine/orientEngine';
import { cutModelWithKey } from '../../engine/cutEngine';
import { computeCompactNesting, packModelsAcrossPlates } from '../../engine/nestingEngine';
import { computeAssemblyStats } from '../../engine/assemblyEngine';
import { generateSmartSupportsForPlate, computeSupportStats } from '../../engine/supportEngine';
import { parseChituboxFile } from '../../engine/chituboxParser';
import {
  clonePlatesForHistory,
  defaultHollow,
  emptyStats,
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
    | 'deleteSelectedModel'
    | 'moveModelToPlate'
    | 'autoArrangeActivePlate'
    | 'cutSelectedModel'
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
      const lift = kind === 'calibration-cube' ? 0 : s.supportSettings.zLiftMm;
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

        const packedGroups: ModelInstance[][] =
          orientedModels.length > 1
            ? packModelsAcrossPlates(orientedModels, s.printer, 5.0)
            : [orientedModels];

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
      const copy: ModelInstance = {
        ...src,
        id: uid('mdl'),
        name: `${src.name} (2)`,
        position: [
          src.position[0] + src.baseSize[0] * src.scale[0] + 6,
          src.position[1],
          src.position[2],
        ],
      };
      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId ? { ...p, models: [...p.models, copy] } : p
        ),
        selectedModelId: copy.id,
        selectedModelIds: [copy.id],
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
              ...removeSupportsForModel(p, modelId, s.supportSettings),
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
});
