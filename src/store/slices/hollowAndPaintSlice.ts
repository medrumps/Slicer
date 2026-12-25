import * as THREE from 'three';
import { StateCreator } from 'zustand';
import { ModelInstance, Plate, Vec3 } from '../../types/slicer';
import { getGeometry, registerGeometry } from '../../engine/geometryUtils';
import {
  drillSingleHoleIncremental,
  hollowAndDrillGeometry,
  hollowAndDrillGeometryAsync,
} from '../../engine/hollowEngine';
import {
  autoSegmentModel,
  clearPaintRegions,
  mergePaintedRegions,
  paintModelAtWorldPoint,
  splitModelByPaintedRegions,
} from '../../engine/paintSplitEngine';
import {
  clonePlatesForHistory,
  defaultHollow,
  emptyStats,
  HistorySnapshot,
  removeSupportsForModel,
  SlicerState,
  uid,
} from '../storeHelpers';

let isDrillingHole = false;
let lastHoleAt = 0;

export const createHollowAndPaintSlice: StateCreator<
  SlicerState,
  [],
  [],
  Pick<
    SlicerState,
    | 'toggleXrayMode'
    | 'setClippingPercent'
    | 'toggleClippingInverted'
    | 'setHollowParams'
    | 'hollowSelectedModel'
    | 'restoreSelectedModelSolid'
    | 'addDrainHoleAt'
    | 'clearDrainHolesSelectedModel'
    | 'setPaintParams'
    | 'toggleSelectPaintRegion'
    | 'paintAtWorldPoint'
    | 'autoPaintSelectedModel'
    | 'mergeSelectedPaintRegions'
    | 'splitPaintedSelectedModel'
    | 'clearPaintSelectedModel'
  >
> = (set, get) => ({
  toggleXrayMode: () => set((s) => ({ xrayMode: !s.xrayMode })),

  setClippingPercent: (pct) => set({ clippingPercent: Math.max(0, Math.min(100, pct)) }),

  toggleClippingInverted: () =>
    set((s) => {
      const nextInverted = !s.clippingInverted;
      return {
        clippingInverted: nextInverted,
        clippingPercent: nextInverted ? 0 : 100,
      };
    }),

  setHollowParams: (patch) => set((s) => ({ ...s, ...patch })),

  hollowSelectedModel: () => {
    const s0 = get();
    if (isDrillingHole || s0.loadingBanner) return;
    const plate0 = s0.plates.find((p) => p.id === s0.activePlateId);
    const model0 = plate0?.models.find((m) => m.id === s0.selectedModelId);
    if (!plate0 || !model0) {
      set({ statusMessage: 'Selecione um modelo para vazar' });
      return;
    }
    const origGeo = getGeometry(model0.originalGeometryId);
    if (!origGeo) return;

    const avgScale =
      (Math.abs(model0.scale[0]) + Math.abs(model0.scale[1]) + Math.abs(model0.scale[2])) / 3;
    const localWall = s0.hollowWallMm / Math.max(0.1, avgScale);
    const targetPlateId = s0.activePlateId;
    const targetModelId = model0.id;
    const targetWallMm = s0.hollowWallMm;
    const targetQuality = s0.hollowQuality;

    isDrillingHole = true;
    set({
      loadingTitle: `Vazando "${model0.name}" (parede ${targetWallMm} mm)`,
      loadingBanner: 'Preparando geometria original...',
      loadingProgress: 5,
    });

    void (async () => {
      try {
        const res = await hollowAndDrillGeometryAsync(
          origGeo,
          localWall,
          targetQuality,
          model0.drainHoles,
          (pct, stage) => {
            set({ loadingProgress: pct, loadingBanner: stage });
          }
        );

        if (!res.hollowed) {
          set({
            loadingBanner: null,
            loadingTitle: null,
            loadingProgress: null,
            statusMessage: `Modelo muito fino para parede de ${targetWallMm} mm — tente reduzir a espessura.`,
          });
          return;
        }

        const newGeoId = uid('geo_hollow');
        registerGeometry(newGeoId, res.geometry);

        const savedMm3 = Math.max(0, model0.originalVolumeMm3 - res.volumeMm3);
        const savingsPct =
          model0.originalVolumeMm3 > 0 ? (savedMm3 / model0.originalVolumeMm3) * 100 : 0;

        set((s) => {
          const snap: HistorySnapshot = {
            plates: clonePlatesForHistory(s.plates),
            activePlateId: s.activePlateId,
          };
          return {
            plates: s.plates.map((p) =>
              p.id === targetPlateId
                ? {
                    ...p,
                    models: p.models.map((m) =>
                      m.id === targetModelId
                        ? {
                            ...m,
                            geometryId: newGeoId,
                            baseVolumeMm3: res.volumeMm3,
                            hollow: {
                              enabled: true,
                              wallThicknessMm: targetWallMm,
                              quality: targetQuality,
                              savedVolumeMm3: savedMm3,
                              savingsPercent: savingsPct,
                            },
                          }
                        : m
                    ),
                  }
                : p
            ),
            historyPast: [...s.historyPast, snap].slice(-30),
            historyFuture: [],
            loadingBanner: null,
            loadingTitle: null,
            loadingProgress: null,
            statusMessage: `Peça vazada (parede ${targetWallMm} mm) • Economia de ${(
              (savedMm3 * Math.abs(model0.scale[0] * model0.scale[1] * model0.scale[2])) /
              1000
            ).toFixed(2)} mL (-${savingsPct.toFixed(0)}%)`,
          };
        });
      } finally {
        isDrillingHole = false;
      }
    })();
  },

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

  addDrainHoleAt: (modelId, worldPoint, worldNormal) => {
    const now = Date.now();
    if (isDrillingHole || now - lastHoleAt < 450) {
      return;
    }

    const s0 = get();
    const plate0 = s0.plates.find((p) => p.id === s0.activePlateId);
    const model0 = plate0?.models.find((m) => m.id === modelId);
    if (!plate0 || !model0) return;

    const origGeo = getGeometry(model0.originalGeometryId);
    const currentGeo = getGeometry(model0.geometryId);
    if (!origGeo || !currentGeo) return;

    const worldMat = new THREE.Matrix4().compose(
      new THREE.Vector3(...model0.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...model0.rotation)),
      new THREE.Vector3(...model0.scale)
    );
    const invMat = worldMat.clone().invert();
    const localPt = new THREE.Vector3(...worldPoint).applyMatrix4(invMat);
    const localNorm = new THREE.Vector3(...worldNormal)
      .transformDirection(invMat)
      .normalize();

    // Prevent accidental duplicate holes on the exact same spot
    const avgScale =
      (Math.abs(model0.scale[0]) + Math.abs(model0.scale[1]) + Math.abs(model0.scale[2])) / 3;
    const minLocalSep = 1.5 / Math.max(0.1, avgScale);
    for (const h of model0.drainHoles) {
      const d = Math.hypot(
        h.localPoint[0] - localPt.x,
        h.localPoint[1] - localPt.y,
        h.localPoint[2] - localPt.z
      );
      if (d < minLocalSep) {
        set({ statusMessage: 'Já existe um furo nessa posição — clique em outro local' });
        return;
      }
    }

    isDrillingHole = true;
    set({
      loadingTitle: `Perfurando Furo Ø${s0.drainHoleDiameterMm} mm`,
      loadingBanner: 'Aplicando operação booleana CSG na parede...',
      loadingProgress: null,
      statusMessage: `Perfurando furo Ø${s0.drainHoleDiameterMm} mm...`,
    });

    // Defer CSG by 1 frame so the UI updates status immediately and blocks queued duplicate clicks
    window.setTimeout(() => {
      try {
        const s = get();
        const plate = s.plates.find((p) => p.id === s.activePlateId);
        const model = plate?.models.find((m) => m.id === modelId);
        if (!plate || !model) return;

        const snap: HistorySnapshot = {
          plates: clonePlatesForHistory(s.plates),
          activePlateId: s.activePlateId,
        };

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

        let finalGeo: THREE.BufferGeometry;
        let finalVol: number;
        let isHollowed = model.hollow.enabled;

        if (model.hollow.enabled) {
          // FAST INCREMENTAL PATH: only subtract the 1 new hole from currentGeo (no Voxel SDF, no re-drilling!)
          const inc = drillSingleHoleIncremental(currentGeo, newHole, model.baseVolumeMm3);
          finalGeo = inc.geometry;
          finalVol = inc.volumeMm3;
        } else {
          // Model wasn't hollowed yet: hollow (cached) + punch this hole in 1 pass
          const res = hollowAndDrillGeometry(origGeo, localWall, s.hollowQuality, nextHoles);
          finalGeo = res.geometry;
          finalVol = res.volumeMm3;
          isHollowed = res.hollowed;
        }

        const newGeoId = uid('geo_hollow');
        registerGeometry(newGeoId, finalGeo);

        const savedMm3 = Math.max(0, model.originalVolumeMm3 - finalVol);
        const savingsPct =
          model.originalVolumeMm3 > 0 ? (savedMm3 / model.originalVolumeMm3) * 100 : 0;

        set((cur) => ({
          plates: cur.plates.map((p) =>
            p.id === cur.activePlateId
              ? {
                  ...p,
                  models: p.models.map((m) =>
                    m.id === model.id
                      ? {
                          ...m,
                          geometryId: newGeoId,
                          baseVolumeMm3: finalVol,
                          hollow: {
                            enabled: isHollowed,
                            wallThicknessMm: wallMm,
                            quality: cur.hollowQuality,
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
          historyPast: [...cur.historyPast, snap].slice(-30),
          historyFuture: [],
          statusMessage: `Furo de drenagem Ø${cur.drainHoleDiameterMm} mm perfurado (${nextHoles.length} furo(s))`,
        }));
      } finally {
        isDrillingHole = false;
        lastHoleAt = Date.now();
        set({ loadingBanner: null, loadingTitle: null, loadingProgress: null });
      }
    }, 16);
  },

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
        const avgScale =
          (Math.abs(model.scale[0]) + Math.abs(model.scale[1]) + Math.abs(model.scale[2])) / 3;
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
            savingsPercent:
              model.originalVolumeMm3 > 0 ? (savedMm3 / model.originalVolumeMm3) * 100 : 0,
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
});
