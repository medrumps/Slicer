import { StateCreator } from 'zustand';
import { Vec3 } from '../../types/slicer';
import { clampPositionAbovePlate } from '../../engine/geometryUtils';
import {
  computeSupportStats,
  connectSupportsManually,
  createManualMicroSupport,
  createManualSupport,
  fuseSupportsIntoOneTrunk,
  generateSmartSupportsForPlate,
} from '../../engine/supportEngine';
import {
  clonePlatesForHistory,
  emptyStats,
  HistorySnapshot,
  SlicerState,
} from '../storeHelpers';

export const createSupportSlice: StateCreator<
  SlicerState,
  [],
  [],
  Pick<
    SlicerState,
    | 'toggleSelectSupport'
    | 'clearSupportSelection'
    | 'generateSupportsActivePlate'
    | 'generateSupportsAllPlates'
    | 'clearSupportsActivePlate'
    | 'addManualSupportAt'
    | 'addManualMicroSupportAt'
    | 'addSupportsAtWorldPoints'
    | 'deleteSupportById'
    | 'fuseSelectedSupports'
    | 'connectSelectedSupports'
  >
> = (set) => ({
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

  generateSupportsActivePlate: () =>
    set((s) => {
      const plate = s.plates.find((p) => p.id === s.activePlateId);
      if (!plate) return s;
      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      // Ensure every model has at least zLiftMm clearance above the plate (just like Magic!)
      const liftedModels = plate.models.map((m) => ({
        ...m,
        position: clampPositionAbovePlate(
          m.geometryId,
          m.position,
          m.rotation,
          m.scale,
          s.supportSettings.zLiftMm
        ),
      }));
      const res = generateSmartSupportsForPlate(liftedModels, s.supportSettings);
      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                models: liftedModels,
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
        const liftedModels = p.models.map((m) => ({
          ...m,
          position: clampPositionAbovePlate(
            m.geometryId,
            m.position,
            m.rotation,
            m.scale,
            s.supportSettings.zLiftMm
          ),
        }));
        const res = generateSmartSupportsForPlate(liftedModels, s.supportSettings);
        totalSups += res.stats.totalSupports;
        return {
          ...p,
          models: liftedModels,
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
      const activePlate = s.plates.find((p) => p.id === s.activePlateId);
      if (!activePlate) return s;

      const created = createManualSupport(
        modelId,
        point,
        normal,
        s.supportSettings,
        activePlate.models
      );
      if (!created) {
        return {
          statusMessage:
            'Sem rota livre de colisão nesse ponto — suporte bloqueado para não atravessar a peça',
        };
      }

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      const { support, trunk } = created;
      return {
        plates: s.plates.map((p) => {
          if (p.id !== s.activePlateId) return p;
          const supports = [...p.supports, support];
          const trunks = trunk ? [...p.trunks, trunk] : p.trunks;
          return {
            ...p,
            supports,
            trunks,
            supportStats: computeSupportStats(supports, trunks, p.braces, s.supportSettings),
          };
        }),
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage: support.isMiniSupport
          ? 'Mini-suporte manual (peça-para-peça) adicionado sem colisão (Ctrl+Z para desfazer)'
          : 'Suporte manual adicionado sem colisão (Ctrl+Z para desfazer)',
      };
    }),

  addManualMicroSupportAt: (modelId, point, normal) =>
    set((s) => {
      const activePlate = s.plates.find((p) => p.id === s.activePlateId);
      if (!activePlate) return s;

      const created = createManualMicroSupport(
        modelId,
        point,
        normal,
        s.supportSettings,
        activePlate.models
      );
      if (!created) {
        return {
          statusMessage: 'Sem apoio livre abaixo desse ponto para o micro-suporte',
        };
      }

      const snap: HistorySnapshot = {
        plates: clonePlatesForHistory(s.plates),
        activePlateId: s.activePlateId,
      };
      const { support, trunk } = created;
      return {
        plates: s.plates.map((p) => {
          if (p.id !== s.activePlateId) return p;
          const supports = [...p.supports, support];
          const trunks = trunk ? [...p.trunks, trunk] : p.trunks;
          return {
            ...p,
            supports,
            trunks,
            supportStats: computeSupportStats(supports, trunks, p.braces, s.supportSettings),
          };
        }),
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage: support.isMiniSupport
          ? 'Micro-suporte ultra-fino (peça-para-peça) adicionado (Ctrl+Z para desfazer)'
          : 'Micro-suporte fino adicionado até a placa (Ctrl+Z para desfazer)',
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
      const added: Vec3[] = [];
      for (const pt of points) {
        if (added.some((a) => Math.hypot(a[0] - pt[0], a[1] - pt[1], a[2] - pt[2]) < 1.8)) {
          continue;
        }
        added.push(pt);
        const created = createManualSupport(
          defaultModelId,
          pt,
          [0, -1, 0],
          s.supportSettings,
          plate.models
        );
        if (!created) continue;
        created.support.isIsland = true;
        newSupports.push(created.support);
        if (created.trunk) newTrunks.push(created.trunk);
      }

      return {
        plates: s.plates.map((p) =>
          p.id === s.activePlateId
            ? {
                ...p,
                supports: newSupports,
                trunks: newTrunks,
                supportStats: computeSupportStats(
                  newSupports,
                  newTrunks,
                  p.braces,
                  s.supportSettings
                ),
              }
            : p
        ),
        historyPast: [...s.historyPast, snap].slice(-30),
        historyFuture: [],
        statusMessage: `${added.length} suporte(s) adicionados diretamente nas ilhas detectadas!`,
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
});
