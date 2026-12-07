import React, { useMemo, useState } from 'react';
import {
  Sparkles,
  GitMerge,
  Link2,
  Trash2,
  Clock,
  Droplets,
  DollarSign,
  AlertTriangle,
  Copy,
  Layers,
  Sliders,
  Box,
  Printer,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  Eye,
  RotateCcw,
  Compass,
  Wand2,
  ShieldCheck,
  Scissors,
  PlusCircle,
  MinusCircle,
  Lock,
  Unlock,
  Ruler,
  Paintbrush,
  Combine,
} from 'lucide-react';
import { useSlicerStore } from '../store/useSlicerStore';
import { calculatePlateMetrics, formatDuration } from '../engine/metrics';
import { computeModelWorldBounds } from '../engine/nestingEngine';
import { getRegionSummaries, REGION_PALETTE } from '../engine/paintSplitEngine';
import { PRINTER_PRESETS, SupportStyle } from '../types/slicer';

type InspectorTab = 'supports' | 'hollow' | 'model' | 'printer';

export const RightPanel: React.FC = () => {
  const [tab, setTab] = useState<InspectorTab>('supports');
  const [cutPercent, setCutPercent] = useState(50);
  const [cutAddPin, setCutAddPin] = useState(true);
  const [cutNewPlate, setCutNewPlate] = useState(true);
  const [paintSplitNewPlates, setPaintSplitNewPlates] = useState(true);
  const [lockProportion, setLockProportion] = useState(true);
  const [dimDraft, setDimDraft] = useState<{ axis: 'x' | 'y' | 'z'; value: string } | null>(null);

  const printer = useSlicerStore((s) => s.printer);
  const printSettings = useSlicerStore((s) => s.printSettings);
  const supportSettings = useSlicerStore((s) => s.supportSettings);
  const plates = useSlicerStore((s) => s.plates);
  const activePlateId = useSlicerStore((s) => s.activePlateId);
  const selectionMode = useSlicerStore((s) => s.selectionMode);
  const selectedModelId = useSlicerStore((s) => s.selectedModelId);
  const selectedModelIds = useSlicerStore((s) => s.selectedModelIds);
  const selectedSupportIds = useSlicerStore((s) => s.selectedSupportIds);
  const activeTool = useSlicerStore((s) => s.activeTool);
  const xrayMode = useSlicerStore((s) => s.xrayMode);
  const clippingPercent = useSlicerStore((s) => s.clippingPercent);
  const hollowWallMm = useSlicerStore((s) => s.hollowWallMm);
  const hollowQuality = useSlicerStore((s) => s.hollowQuality);
  const drainHoleDiameterMm = useSlicerStore((s) => s.drainHoleDiameterMm);
  const paintBrushRadiusMm = useSlicerStore((s) => s.paintBrushRadiusMm);
  const paintActiveRegion = useSlicerStore((s) => s.paintActiveRegion);
  const paintAutoCount = useSlicerStore((s) => s.paintAutoCount);
  const selectedPaintRegions = useSlicerStore((s) => s.selectedPaintRegions);
  const paintVersion = useSlicerStore((s) => s.paintVersion);

  const setActivePlate = useSlicerStore((s) => s.setActivePlate);
  const setActiveTool = useSlicerStore((s) => s.setActiveTool);
  const setSelectionMode = useSlicerStore((s) => s.setSelectionMode);
  const selectModel = useSlicerStore((s) => s.selectModel);
  const selectAllModelsAllPlates = useSlicerStore((s) => s.selectAllModelsAllPlates);
  const scaleSelectedModelsByFactor = useSlicerStore((s) => s.scaleSelectedModelsByFactor);
  const setSelectedModelsUniformScale = useSlicerStore((s) => s.setSelectedModelsUniformScale);
  const setPrinter = useSlicerStore((s) => s.setPrinter);
  const updatePrintSettings = useSlicerStore((s) => s.updatePrintSettings);
  const updateSupportSettings = useSlicerStore((s) => s.updateSupportSettings);
  const applySupportPreset = useSlicerStore((s) => s.applySupportPreset);
  const generateSupportsActivePlate = useSlicerStore((s) => s.generateSupportsActivePlate);
  const generateSupportsAllPlates = useSlicerStore((s) => s.generateSupportsAllPlates);
  const autoOrientSelectedModel = useSlicerStore((s) => s.autoOrientSelectedModel);
  const clearSupportsActivePlate = useSlicerStore((s) => s.clearSupportsActivePlate);
  const fuseSelectedSupports = useSlicerStore((s) => s.fuseSelectedSupports);
  const connectSelectedSupports = useSlicerStore((s) => s.connectSelectedSupports);
  const toggleXrayMode = useSlicerStore((s) => s.toggleXrayMode);
  const setClippingPercent = useSlicerStore((s) => s.setClippingPercent);
  const setHollowParams = useSlicerStore((s) => s.setHollowParams);
  const hollowSelectedModel = useSlicerStore((s) => s.hollowSelectedModel);
  const restoreSelectedModelSolid = useSlicerStore((s) => s.restoreSelectedModelSolid);
  const clearDrainHolesSelectedModel = useSlicerStore((s) => s.clearDrainHolesSelectedModel);

  const updateModelTransform = useSlicerStore((s) => s.updateModelTransform);
  const duplicateSelectedModel = useSlicerStore((s) => s.duplicateSelectedModel);
  const deleteSelectedModel = useSlicerStore((s) => s.deleteSelectedModel);
  const moveModelToPlate = useSlicerStore((s) => s.moveModelToPlate);
  const cutSelectedModel = useSlicerStore((s) => s.cutSelectedModel);
  const setPaintParams = useSlicerStore((s) => s.setPaintParams);
  const toggleSelectPaintRegion = useSlicerStore((s) => s.toggleSelectPaintRegion);
  const autoPaintSelectedModel = useSlicerStore((s) => s.autoPaintSelectedModel);
  const mergeSelectedPaintRegions = useSlicerStore((s) => s.mergeSelectedPaintRegions);
  const splitPaintedSelectedModel = useSlicerStore((s) => s.splitPaintedSelectedModel);
  const clearPaintSelectedModel = useSlicerStore((s) => s.clearPaintSelectedModel);

  const activePlate = plates.find((p) => p.id === activePlateId) ?? plates[0];
  const selectedModel =
    activePlate?.models.find((m) => m.id === selectedModelId) ??
    plates.flatMap((p) => p.models).find((m) => m.id === selectedModelId) ??
    null;

  // Real-time Multi-Plate Metrics
  const allMetrics = useMemo(
    () => plates.map((p) => calculatePlateMetrics(p, printSettings, printer)),
    [plates, printSettings, printer]
  );

  const totals = useMemo(() => {
    return allMetrics.reduce(
      (acc, m) => ({
        totalVolumeMl: acc.totalVolumeMl + m.totalVolumeMl,
        supportVolumeMl: acc.supportVolumeMl + m.supportVolumeMl,
        estimatedCost: acc.estimatedCost + m.estimatedCost,
        estimatedTimeSec: acc.estimatedTimeSec + m.estimatedTimeSec,
        modelCount: acc.modelCount + m.modelCount,
      }),
      { totalVolumeMl: 0, supportVolumeMl: 0, estimatedCost: 0, estimatedTimeSec: 0, modelCount: 0 }
    );
  }, [allMetrics]);

  const activeMetrics = allMetrics.find((m) => m.plateId === activePlateId);

  const selectedBounds = useMemo(
    () => (selectedModel ? computeModelWorldBounds(selectedModel) : null),
    [selectedModel]
  );

  const paintedRegions = useMemo(
    () => (selectedModel ? getRegionSummaries(selectedModel.id) : []),
    [selectedModel, paintVersion]
  );

  const applyDimensionMm = (axis: 'x' | 'y' | 'z', rawValue: string) => {
    setDimDraft(null);
    if (!selectedModel || !selectedBounds) return;
    const targetMm = Number(rawValue);
    if (!Number.isFinite(targetMm) || targetMm < 1 || targetMm > 1000) return;

    // Printer axes: X = width, Y (profundidade) = depth (Three.js Z), Z (altura) = height (Three.js Y)
    const currentMm =
      axis === 'x'
        ? selectedBounds.width
        : axis === 'y'
        ? selectedBounds.depth
        : selectedBounds.height;
    if (currentMm <= 0.01) return;

    const factor = targetMm / currentMm;
    if (Math.abs(factor - 1) < 1e-4) return;

    if (lockProportion) {
      scaleSelectedModelsByFactor(factor, factor, factor);
    } else {
      const fx = axis === 'x' ? factor : 1;
      const fy = axis === 'z' ? factor : 1; // Three.js Y = printer Z height
      const fz = axis === 'y' ? factor : 1; // Three.js Z = printer Y depth
      scaleSelectedModelsByFactor(fx, fy, fz);
    }
  };

  return (
    <aside className="w-[340px] bg-[#141824] border-l border-slate-800/90 flex flex-col h-full shrink-0 z-10 overflow-hidden">
      {/* Multi-Plate Consolidated KPI Header */}
      <div className="p-3 border-b border-slate-800 bg-[#111520]">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            Total Consolidado ({plates.length} {plates.length === 1 ? 'placa' : 'placas'})
          </span>
          <span className="text-[11px] text-slate-500">{totals.modelCount} peças</span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
            <div className="flex items-center gap-1 text-[10px] text-slate-400 mb-0.5">
              <Droplets className="w-3 h-3 text-sky-400" /> Resina
            </div>
            <div className="text-sm font-bold text-white">{totals.totalVolumeMl.toFixed(1)} mL</div>
          </div>

          <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
            <div className="flex items-center gap-1 text-[10px] text-slate-400 mb-0.5">
              <Clock className="w-3 h-3 text-emerald-400" /> Tempo
            </div>
            <div className="text-sm font-bold text-white">
              {formatDuration(totals.estimatedTimeSec)}
            </div>
          </div>

          <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
            <div className="flex items-center gap-1 text-[10px] text-slate-400 mb-0.5">
              <DollarSign className="w-3 h-3 text-amber-400" /> Custo
            </div>
            <div className="text-sm font-bold text-white">
              R$ {totals.estimatedCost.toFixed(2)}
            </div>
          </div>
        </div>

        {/* Per-Plate mini breakdown */}
        <div className="mt-2 space-y-1 max-h-24 overflow-y-auto pr-0.5">
          {allMetrics.map((pm) => {
            const isCurr = pm.plateId === activePlateId;
            return (
              <button
                key={pm.plateId}
                onClick={() => setActivePlate(pm.plateId)}
                className={`w-full flex items-center justify-between px-2 py-1 rounded text-[11px] transition cursor-pointer ${
                  isCurr
                    ? 'bg-sky-500/15 border border-sky-500/35 text-sky-100'
                    : 'bg-slate-900/50 border border-transparent text-slate-400 hover:bg-slate-800/60'
                }`}
              >
                <span className="flex items-center gap-1.5 font-medium truncate">
                  {pm.outOfBounds && (
                    <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                  )}
                  {pm.plateName}
                </span>
                <span className="text-slate-300 tabular-nums">
                  {pm.totalVolumeMl.toFixed(1)} mL • {formatDuration(pm.estimatedTimeSec)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Inspector Tabs */}
      <div className="grid grid-cols-4 border-b border-slate-800 bg-[#121622] text-[11px] font-medium">
        <button
          onClick={() => setTab('supports')}
          className={`py-2.5 flex items-center justify-center gap-1 border-b-2 transition cursor-pointer ${
            tab === 'supports'
              ? 'border-emerald-400 text-emerald-300 bg-emerald-500/5'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" /> Suportes
        </button>
        <button
          onClick={() => setTab('hollow')}
          className={`py-2.5 flex items-center justify-center gap-1 border-b-2 transition cursor-pointer ${
            tab === 'hollow'
              ? 'border-violet-400 text-violet-300 bg-violet-500/5'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <CircleDashed className="w-3.5 h-3.5" /> Vazar
        </button>
        <button
          onClick={() => setTab('model')}
          className={`py-2.5 flex items-center justify-center gap-1 border-b-2 transition cursor-pointer ${
            tab === 'model'
              ? 'border-sky-400 text-sky-300 bg-sky-500/5'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Box className="w-3.5 h-3.5" /> Modelo
        </button>
        <button
          onClick={() => setTab('printer')}
          className={`py-2.5 flex items-center justify-center gap-1 border-b-2 transition cursor-pointer ${
            tab === 'printer'
              ? 'border-amber-400 text-amber-300 bg-amber-500/5'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Printer className="w-3.5 h-3.5" /> Impr.
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {tab === 'supports' && (
          <>
            {/* Style Presets */}
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-2">
                Estilo de Suporte
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ['eco-tree', 'Árvore Eco'],
                    ['light', 'Leve'],
                    ['medium', 'Médio'],
                    ['heavy', 'Pesado'],
                  ] as [SupportStyle, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => applySupportPreset(id)}
                    className={`py-1.5 px-1 rounded-md text-[11px] font-medium border transition cursor-pointer ${
                      supportSettings.style === id
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                        : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Smart Economy Toggles */}
            <div className="space-y-2 p-2.5 rounded-lg bg-slate-900/70 border border-slate-800">
              <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                <span>Fusão Inteligente (Árvore)</span>
                <input
                  type="checkbox"
                  checked={supportSettings.enableMerging}
                  onChange={(e) => updateSupportSettings({ enableMerging: e.target.checked })}
                  className="accent-emerald-500 w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                <span>Conexões Cruzadas (Rigidez)</span>
                <input
                  type="checkbox"
                  checked={supportSettings.enableCrossBracing}
                  onChange={(e) => updateSupportSettings({ enableCrossBracing: e.target.checked })}
                  className="accent-cyan-500 w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                <span>Proteger Ilhas (Mínimos Locais)</span>
                <input
                  type="checkbox"
                  checked={supportSettings.protectIslands}
                  onChange={(e) => updateSupportSettings({ protectIslands: e.target.checked })}
                  className="accent-orange-500 w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                <span>Raft Unificado Chanfrado 45°</span>
                <input
                  type="checkbox"
                  checked={supportSettings.enableUnifiedRaft}
                  onChange={(e) => updateSupportSettings({ enableUnifiedRaft: e.target.checked })}
                  className="accent-teal-500 w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                <span>Mini-Suportes (Peça-para-Peça)</span>
                <input
                  type="checkbox"
                  checked={supportSettings.enableMiniSupports}
                  onChange={(e) => updateSupportSettings({ enableMiniSupports: e.target.checked })}
                  className="accent-lime-500 w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                <span>Suportes Internos (Peça Vazada)</span>
                <input
                  type="checkbox"
                  checked={supportSettings.enableInternalSupports}
                  onChange={(e) =>
                    updateSupportSettings({ enableInternalSupports: e.target.checked })
                  }
                  className="accent-violet-500 w-4 h-4"
                />
              </label>
            </div>

            {/* Sliders */}
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-400">Ângulo de Overhang</span>
                  <span className="text-slate-200 font-mono">
                    {supportSettings.overhangAngleDeg}°
                  </span>
                </div>
                <input
                  type="range"
                  min={25}
                  max={65}
                  step={1}
                  value={supportSettings.overhangAngleDeg}
                  onChange={(e) =>
                    updateSupportSettings({ overhangAngleDeg: Number(e.target.value) })
                  }
                  className="w-full accent-emerald-500"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-400">Densidade de Pontas</span>
                  <span className="text-slate-200 font-mono">
                    {Math.round(supportSettings.density * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1.0}
                  step={0.05}
                  value={supportSettings.density}
                  onChange={(e) => updateSupportSettings({ density: Number(e.target.value) })}
                  className="w-full accent-emerald-500"
                />
              </div>

              {supportSettings.enableMerging && (
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-400">Raio de Fusão de Troncos</span>
                    <span className="text-slate-200 font-mono">
                      {supportSettings.mergeRadiusMm} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={20}
                    step={1}
                    value={supportSettings.mergeRadiusMm}
                    onChange={(e) =>
                      updateSupportSettings({ mergeRadiusMm: Number(e.target.value) })
                    }
                    className="w-full accent-emerald-500"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Ponta (mm)</label>
                  <input
                    type="number"
                    step={0.05}
                    min={0.15}
                    max={1.2}
                    value={supportSettings.tipDiameterMm}
                    onChange={(e) =>
                      updateSupportSettings({ tipDiameterMm: Number(e.target.value) })
                    }
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Tronco (mm)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0.5}
                    max={3.0}
                    value={supportSettings.shaftDiameterMm}
                    onChange={(e) =>
                      updateSupportSettings({ shaftDiameterMm: Number(e.target.value) })
                    }
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Primary Generation Actions */}
            <div className="space-y-2">
              <button
                onClick={() => autoOrientSelectedModel(true)}
                disabled={!selectedModel}
                className="w-full py-2.5 px-3 rounded-lg bg-gradient-to-r from-amber-400 via-emerald-400 to-teal-400 hover:brightness-110 disabled:opacity-40 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition cursor-pointer"
                title="Encontra o melhor ângulo para reduzir overhangs e força de sucção, eleva a peça e gera os suportes econômicos em 1 clique"
              >
                <Wand2 className="w-4 h-4" />
                Mágica: Rotação Ideal + Suportes
              </button>

              <button
                onClick={generateSupportsActivePlate}
                className="w-full py-2 px-3 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Gerar Suportes na Posição Atual ({activePlate?.name})
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={generateSupportsAllPlates}
                  className="py-1.5 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium transition cursor-pointer"
                >
                  Gerar em Todas ({plates.length})
                </button>
                <button
                  onClick={clearSupportsActivePlate}
                  className="py-1.5 px-2 rounded-md bg-slate-900 hover:bg-rose-500/20 hover:text-rose-300 border border-slate-800 text-slate-400 text-[11px] font-medium flex items-center justify-center gap-1 transition cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" /> Limpar Placa
                </button>
              </div>
            </div>

            {/* Economy & Analysis Stats Card */}
            {activePlate && activePlate.supportStats.totalSupports > 0 && (
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" /> Eficiência dos Suportes
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 text-xs font-bold">
                    -{activePlate.supportStats.savingsPercent.toFixed(0)}% resina
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-y-1 text-[11px] text-slate-300">
                  <span>Pontas totais:</span>
                  <span className="text-right font-mono">
                    {activePlate.supportStats.totalSupports}
                  </span>
                  <span>Ilhas protegidas:</span>
                  <span className="text-right font-mono text-orange-300">
                    {activePlate.supportStats.islandCount}
                  </span>
                  <span>Troncos fundidos:</span>
                  <span className="text-right font-mono text-emerald-300">
                    {activePlate.supportStats.trunkCount}
                  </span>
                  <span>Mini-suportes:</span>
                  <span className="text-right font-mono text-lime-300">
                    {activePlate.supportStats.miniSupportCount ?? 0}
                  </span>
                  <span>Conexões cruzadas:</span>
                  <span className="text-right font-mono text-cyan-300">
                    {activePlate.supportStats.braceCount}
                  </span>
                  <span>Resina nos suportes:</span>
                  <span className="text-right font-mono">
                    {(activePlate.supportStats.optimizedVolumeMm3 / 1000).toFixed(2)} mL
                  </span>
                </div>
              </div>
            )}

            {/* Manual Add, Delete, Fuse & Connect Controls */}
            <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-200">
                  Edição Manual de Suportes
                </span>
                <span className="text-[10px] text-slate-500">
                  {selectedSupportIds.length} selecionado(s)
                </span>
              </div>

              {/* Individual Add / Delete Support Toggle Buttons */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() =>
                    setActiveTool(activeTool === 'add-support' ? 'select' : 'add-support')
                  }
                  className={`py-2 px-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 border transition cursor-pointer ${
                    activeTool === 'add-support'
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm shadow-emerald-500/30'
                      : 'bg-slate-800 hover:bg-slate-700 text-emerald-300 border-slate-700'
                  }`}
                  title="Clique na superfície do modelo 3D para adicionar um suporte individual (Tecla A)"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  {activeTool === 'add-support' ? 'Adicionando...' : 'Adicionar (A)'}
                </button>
                <button
                  onClick={() =>
                    setActiveTool(activeTool === 'delete-support' ? 'select' : 'delete-support')
                  }
                  className={`py-2 px-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 border transition cursor-pointer ${
                    activeTool === 'delete-support'
                      ? 'bg-rose-500 text-white border-rose-400 shadow-sm shadow-rose-500/30'
                      : 'bg-slate-800 hover:bg-slate-700 text-rose-300 border-slate-700'
                  }`}
                  title="Clique em qualquer suporte individual no 3D para deletá-lo (Tecla X)"
                >
                  <MinusCircle className="w-3.5 h-3.5" />
                  {activeTool === 'delete-support' ? 'Deletando...' : 'Deletar (X)'}
                </button>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Ative <strong>Adicionar</strong> ou <strong>Deletar</strong> para editar suportes um
                a um no 3D, ou segure{' '}
                <kbd className="px-1 py-0.5 rounded bg-slate-800 text-slate-200">Shift</kbd> +
                clique em 2+ suportes para fundir/conectar.
              </p>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={fuseSelectedSupports}
                  disabled={selectedSupportIds.length < 2}
                  className="py-1.5 px-2 rounded-md bg-emerald-600/80 hover:bg-emerald-500 disabled:opacity-35 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <GitMerge className="w-3.5 h-3.5" /> Fundir
                </button>
                <button
                  onClick={connectSelectedSupports}
                  disabled={selectedSupportIds.length < 2}
                  className="py-1.5 px-2 rounded-md bg-cyan-600/80 hover:bg-cyan-500 disabled:opacity-35 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" /> Conectar
                </button>
              </div>
            </div>
          </>
        )}

        {tab === 'hollow' && (
          <>
            {!selectedModel ? (
              <div className="text-center py-8 text-xs text-slate-500">
                Selecione um modelo no viewport 3D para vazar e adicionar furos de drenagem.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-white truncate max-w-[190px]">
                      {selectedModel.name}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Estado:{' '}
                      {selectedModel.hollow.enabled ? (
                        <span className="text-violet-300 font-medium">
                          Vazado ({selectedModel.hollow.wallThicknessMm} mm)
                        </span>
                      ) : (
                        <span className="text-slate-300">Sólido</span>
                      )}
                    </div>
                  </div>
                  {selectedModel.hollow.enabled && (
                    <span className="px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-200 text-xs font-bold">
                      -{selectedModel.hollow.savingsPercent.toFixed(0)}%
                    </span>
                  )}
                </div>

                {/* Wall Thickness */}
                <div className="space-y-2.5">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-400">Espessura da Parede</span>
                      <span className="text-slate-200 font-mono">{hollowWallMm.toFixed(1)} mm</span>
                    </div>
                    <input
                      type="range"
                      min={1.0}
                      max={4.5}
                      step={0.1}
                      value={hollowWallMm}
                      onChange={(e) => setHollowParams({ hollowWallMm: Number(e.target.value) })}
                      className="w-full accent-violet-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1.5">
                      Precisão da Cavidade Interna
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          ['fast', 'Rápida'],
                          ['medium', 'Média'],
                          ['high', 'Alta'],
                        ] as const
                      ).map(([q, lbl]) => (
                        <button
                          key={q}
                          onClick={() => setHollowParams({ hollowQuality: q })}
                          className={`py-1.5 rounded-md text-[11px] font-medium border transition cursor-pointer ${
                            hollowQuality === q
                              ? 'bg-violet-500/20 border-violet-400/60 text-violet-200'
                              : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Hollow Actions */}
                <div className="space-y-2">
                  <button
                    onClick={hollowSelectedModel}
                    className="w-full py-2.5 px-3 rounded-lg bg-gradient-to-r from-violet-500 to-fuchsia-500 hover:from-violet-400 hover:to-fuchsia-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 shadow-lg shadow-violet-500/15 transition cursor-pointer"
                  >
                    <CircleDashed className="w-4 h-4" />
                    {selectedModel.hollow.enabled ? 'Re-vazar com Nova Espessura' : 'Vazar Peça'}
                  </button>

                  {selectedModel.hollow.enabled && (
                    <button
                      onClick={restoreSelectedModelSolid}
                      className="w-full py-1.5 px-2 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Restaurar Sólido Original
                    </button>
                  )}
                </div>

                {selectedModel.hollow.enabled && (
                  <div className="p-2.5 rounded-lg bg-violet-500/10 border border-violet-500/30 text-[11px] text-slate-300 space-y-1">
                    <div className="flex justify-between">
                      <span>Volume sólido original:</span>
                      <span className="font-mono">
                        {(
                          (selectedModel.originalVolumeMm3 *
                            Math.abs(
                              selectedModel.scale[0] *
                                selectedModel.scale[1] *
                                selectedModel.scale[2]
                            )) /
                          1000
                        ).toFixed(2)}{' '}
                        mL
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Volume vazado atual:</span>
                      <span className="font-mono text-violet-200">
                        {(
                          (selectedModel.baseVolumeMm3 *
                            Math.abs(
                              selectedModel.scale[0] *
                                selectedModel.scale[1] *
                                selectedModel.scale[2]
                            )) /
                          1000
                        ).toFixed(2)}{' '}
                        mL
                      </span>
                    </div>
                    <div className="flex justify-between font-semibold text-emerald-300">
                      <span>Resina economizada:</span>
                      <span className="font-mono">
                        -
                        {(
                          (selectedModel.hollow.savedVolumeMm3 *
                            Math.abs(
                              selectedModel.scale[0] *
                                selectedModel.scale[1] *
                                selectedModel.scale[2]
                            )) /
                          1000
                        ).toFixed(2)}{' '}
                        mL
                      </span>
                    </div>
                  </div>
                )}

                {/* Drain Holes */}
                <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                      <CircleDot className="w-3.5 h-3.5 text-amber-400" /> Furos de Drenagem
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {selectedModel.drainHoles.length} furo(s)
                    </span>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-400">Diâmetro do Furo</span>
                      <span className="text-slate-200 font-mono">
                        Ø {drainHoleDiameterMm.toFixed(1)} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2.0}
                      max={7.0}
                      step={0.5}
                      value={drainHoleDiameterMm}
                      onChange={(e) =>
                        setHollowParams({ drainHoleDiameterMm: Number(e.target.value) })
                      }
                      className="w-full accent-amber-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() =>
                        setActiveTool(activeTool === 'add-hole' ? 'select' : 'add-hole')
                      }
                      className={`py-1.5 px-2 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        activeTool === 'add-hole'
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                      }`}
                    >
                      <CircleDot className="w-3.5 h-3.5" />
                      {activeTool === 'add-hole' ? 'Perfurar Ativo' : 'Perfurar Peça'}
                    </button>

                    <button
                      onClick={clearDrainHolesSelectedModel}
                      disabled={selectedModel.drainHoles.length === 0}
                      className="py-1.5 px-2 rounded-md bg-slate-900 hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-35 border border-slate-800 text-slate-400 text-xs font-medium transition cursor-pointer"
                    >
                      Limpar Furos
                    </button>
                  </div>
                </div>

                {/* Internal Inspection: Cutaway Plane + X-Ray */}
                <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-sky-400" /> Inspeção Interna
                    </span>
                    <button
                      onClick={toggleXrayMode}
                      className={`px-2 py-0.5 rounded text-[10px] font-medium transition cursor-pointer ${
                        xrayMode
                          ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                          : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Raio-X: {xrayMode ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-400">Corte Horizontal (Z)</span>
                      <span className="text-slate-200 font-mono">{clippingPercent}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={2}
                      value={clippingPercent}
                      onChange={(e) => setClippingPercent(Number(e.target.value))}
                      className="w-full accent-sky-500"
                    />
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'model' && (
          <>
            {/* Single / Multi Cross-Plate Selection Controls */}
            <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Modo de Seleção
                </span>
                <div className="flex rounded-md bg-slate-950 border border-slate-800 p-0.5 text-[10px] font-semibold">
                  <button
                    onClick={() => setSelectionMode('single')}
                    className={`px-2 py-0.5 rounded transition cursor-pointer ${
                      selectionMode === 'single'
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Single
                  </button>
                  <button
                    onClick={() => setSelectionMode('multi')}
                    className={`px-2 py-0.5 rounded transition cursor-pointer ${
                      selectionMode === 'multi'
                        ? 'bg-amber-400 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Multi-Placas
                  </button>
                </div>
              </div>

              {selectionMode === 'multi' && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={selectAllModelsAllPlates}
                      className="py-1 px-2 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[11px] font-semibold cursor-pointer"
                    >
                      Todas ({totals.modelCount} peças)
                    </button>
                    <button
                      onClick={() => selectModel(null)}
                      className="py-1 px-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
                    >
                      Limpar ({selectedModelIds.length})
                    </button>
                  </div>
                  {/* Quick cross-plate checklist */}
                  <div className="max-h-24 overflow-y-auto space-y-1 pr-0.5">
                    {plates.map((pl) =>
                      pl.models.map((m) => {
                        const checked = selectedModelIds.includes(m.id);
                        return (
                          <label
                            key={m.id}
                            className={`flex items-center justify-between px-2 py-1 rounded text-[11px] cursor-pointer ${
                              checked
                                ? 'bg-amber-500/15 text-amber-100 border border-amber-400/30'
                                : 'bg-slate-950/60 text-slate-400 hover:bg-slate-800/60 border border-transparent'
                            }`}
                          >
                            <span className="flex items-center gap-1.5 truncate">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => selectModel(m.id, true)}
                                className="accent-amber-400"
                              />
                              <span className="truncate">{m.name}</span>
                            </span>
                            <span className="text-[10px] text-slate-500 shrink-0 ml-1">
                              {pl.name.split('—')[0].trim()}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {selectedModelIds.length > 1 && (
              <div className="px-2.5 py-1.5 rounded-md bg-amber-500/15 border border-amber-400/40 text-[11px] text-amber-200">
                <strong>{selectedModelIds.length} peças selecionadas:</strong> alterar Dimensões ou
                Escala abaixo redimensiona todas proporcionalmente!
              </div>
            )}

            {!selectedModel ? (
              <div className="text-center py-8 text-xs text-slate-500">
                Selecione um modelo no viewport 3D ou importe um arquivo .STL / .OBJ.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800">
                  <div className="text-xs font-semibold text-white truncate">
                    {selectedModel.name}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex justify-between">
                    <span>
                      {(selectedModel.baseSize[0] * selectedModel.scale[0]).toFixed(1)} ×{' '}
                      {(selectedModel.baseSize[2] * selectedModel.scale[2]).toFixed(1)} ×{' '}
                      {(selectedModel.baseSize[1] * selectedModel.scale[1]).toFixed(1)} mm
                    </span>
                    <span className="text-sky-300 font-mono">
                      {(
                        (selectedModel.baseVolumeMm3 *
                          selectedModel.scale[0] *
                          selectedModel.scale[1] *
                          selectedModel.scale[2]) /
                        1000
                      ).toFixed(2)}{' '}
                      mL
                    </span>
                  </div>
                </div>

                {/* Safety Floor Notice + Auto-Orient */}
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-300">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Trava ativa: a peça nunca afunda abaixo da placa (Z ≥ 0)</span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => autoOrientSelectedModel(false)}
                    className="py-2 px-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    Auto-Orientar
                  </button>
                  <button
                    onClick={() =>
                      updateModelTransform(selectedModel.id, {
                        rotation: [(-45 * Math.PI) / 180, selectedModel.rotation[1], 0],
                      })
                    }
                    className="py-2 px-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 font-semibold text-[11px] flex items-center justify-center gap-1 transition cursor-pointer"
                    title="Inclina 45° para trás para manter rosto/frente para cima e suportes nas costas"
                  >
                    Rosto p/ Cima (-45°)
                  </button>
                </div>

                {/* Position */}
                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1.5">
                    Posição (mm)
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      ['X', 0],
                      ['Y (Prof.)', 2],
                      ['Z (Alt.)', 1],
                    ].map(([lbl, idx]) => (
                      <div key={lbl as string}>
                        <span className="text-[10px] text-slate-500 block mb-0.5">{lbl}</span>
                        <input
                          type="number"
                          step={1}
                          value={Number(selectedModel.position[idx as number].toFixed(1))}
                          onChange={(e) => {
                            const next: [number, number, number] = [...selectedModel.position];
                            next[idx as number] = Number(e.target.value);
                            updateModelTransform(selectedModel.id, { position: next });
                          }}
                          className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Rotation in degrees */}
                <div>
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1.5">
                    Rotação (°)
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      ['X', 0],
                      ['Y', 2],
                      ['Z', 1],
                    ].map(([lbl, idx]) => (
                      <div key={lbl as string}>
                        <span className="text-[10px] text-slate-500 block mb-0.5">{lbl}</span>
                        <input
                          type="number"
                          step={5}
                          value={Math.round((selectedModel.rotation[idx as number] * 180) / Math.PI)}
                          onChange={(e) => {
                            const next: [number, number, number] = [...selectedModel.rotation];
                            next[idx as number] = (Number(e.target.value) * Math.PI) / 180;
                            updateModelTransform(selectedModel.id, { rotation: next });
                          }}
                          className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Exact Dimensions (mm) with Proportional Scaling */}
                {selectedBounds && (
                  <div className="p-2.5 rounded-lg bg-slate-900/75 border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                        <Ruler className="w-3.5 h-3.5 text-sky-400" /> Dimensões (mm)
                      </span>
                      <button
                        onClick={() => setLockProportion((v) => !v)}
                        className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border transition cursor-pointer ${
                          lockProportion
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                            : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                        }`}
                        title={
                          lockProportion
                            ? 'Proporção travada: alterar um eixo escala todos proporcionalmente'
                            : 'Proporção destravada: altera apenas o eixo editado'
                        }
                      >
                        {lockProportion ? (
                          <>
                            <Lock className="w-2.5 h-2.5" /> Proporcional
                          </>
                        ) : (
                          <>
                            <Unlock className="w-2.5 h-2.5" /> Livre
                          </>
                        )}
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          ['x', 'X (Larg.)', selectedBounds.width],
                          ['y', 'Y (Prof.)', selectedBounds.depth],
                          ['z', 'Z (Alt.)', selectedBounds.height],
                        ] as const
                      ).map(([axis, lbl, val]) => {
                        const isEditing = dimDraft?.axis === axis;
                        const displayVal = isEditing ? dimDraft.value : val.toFixed(1);
                        return (
                          <div key={axis}>
                            <span className="text-[10px] text-slate-400 block mb-0.5">{lbl}</span>
                            <input
                              type="number"
                              step={1}
                              min={1}
                              max={500}
                              value={displayVal}
                              onFocus={() => setDimDraft({ axis, value: val.toFixed(1) })}
                              onChange={(e) => setDimDraft({ axis, value: e.target.value })}
                              onBlur={(e) => applyDimensionMm(axis, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  applyDimensionMm(axis, (e.target as HTMLInputElement).value);
                                  (e.target as HTMLInputElement).blur();
                                } else if (e.key === 'Escape') {
                                  setDimDraft(null);
                                  (e.target as HTMLInputElement).blur();
                                }
                              }}
                              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 focus:border-sky-400 outline-none text-xs text-slate-100 font-mono"
                            />
                          </div>
                        );
                      })}
                    </div>

                    {/* Uniform Scale Slider + Reset 100% */}
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="text-slate-400">Escala</span>
                        <div className="flex items-center gap-2">
                          <span className="text-slate-200 font-mono">
                            {Math.round(selectedModel.scale[0] * 100)}%
                          </span>
                          {Math.abs(selectedModel.scale[0] - 1) > 0.01 && (
                            <button
                              onClick={() => setSelectedModelsUniformScale(1)}
                              className="text-[10px] text-sky-400 hover:text-sky-300 cursor-pointer"
                            >
                              100%
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0.15}
                        max={3.0}
                        step={0.05}
                        value={Math.min(3.0, Math.max(0.15, selectedModel.scale[0]))}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setSelectedModelsUniformScale(v);
                        }}
                        className="w-full accent-sky-500"
                      />
                    </div>
                  </div>
                )}

                {/* Paint-to-Split (Pintura Manual + Pintura Automática + Unificar Regiões) */}
                <div className="p-2.5 rounded-lg bg-slate-900/75 border border-fuchsia-500/30 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-fuchsia-200 flex items-center gap-1.5">
                      <Paintbrush className="w-3.5 h-3.5 text-fuchsia-400" /> Pintar & Dividir Partes
                    </span>
                    <button
                      onClick={() =>
                        setActiveTool(activeTool === 'paint-split' ? 'select' : 'paint-split')
                      }
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition cursor-pointer ${
                        activeTool === 'paint-split'
                          ? 'bg-fuchsia-500 text-slate-950 border-fuchsia-400'
                          : 'bg-slate-800 text-fuchsia-300 border-slate-700 hover:bg-slate-700'
                      }`}
                    >
                      {activeTool === 'paint-split' ? 'Pincel Ativo' : 'Pincel 3D (P)'}
                    </button>
                  </div>

                  {/* Auto-Paint Controls */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">Pintura Automática (Regiões)</span>
                      <span className="text-fuchsia-300 font-mono">{paintAutoCount} partes</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={2}
                        max={8}
                        step={1}
                        value={paintAutoCount}
                        onChange={(e) => setPaintParams({ paintAutoCount: Number(e.target.value) })}
                        className="flex-1 accent-fuchsia-500"
                      />
                      <button
                        onClick={autoPaintSelectedModel}
                        className="px-2.5 py-1 rounded-md bg-gradient-to-r from-fuchsia-500 to-violet-500 hover:brightness-110 text-slate-950 font-bold text-[11px] shrink-0 cursor-pointer"
                      >
                        Auto-Pintar
                      </button>
                    </div>
                  </div>

                  {/* Manual Brush Palette & Radius */}
                  <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">Raio do Pincel</span>
                      <span className="text-slate-200 font-mono">
                        {paintBrushRadiusMm.toFixed(0)} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={18}
                      step={1}
                      value={paintBrushRadiusMm}
                      onChange={(e) =>
                        setPaintParams({ paintBrushRadiusMm: Number(e.target.value) })
                      }
                      className="w-full accent-fuchsia-500"
                    />
                    <div className="grid grid-cols-8 gap-1 pt-0.5">
                      {REGION_PALETTE.map((reg) => (
                        <button
                          key={reg.id}
                          onClick={() => {
                            setPaintParams({ paintActiveRegion: reg.id });
                            if (activeTool !== 'paint-split') setActiveTool('paint-split');
                          }}
                          title={reg.name}
                          className={`h-5 rounded-md border-2 transition cursor-pointer ${
                            paintActiveRegion === reg.id
                              ? 'border-white scale-110 shadow'
                              : 'border-transparent opacity-75 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: reg.hex }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Painted Regions List + Unify Selected into 1 Color */}
                  {paintedRegions.length > 0 && (
                    <div className="space-y-2 pt-1.5 border-t border-slate-800/80">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-300 font-medium">
                          Regiões Pintadas ({paintedRegions.length})
                        </span>
                        <span className="text-[10px] text-slate-500">
                          Clique p/ selecionar e unificar
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {paintedRegions.map((reg) => {
                          const def = REGION_PALETTE[reg.id] ?? REGION_PALETTE[0];
                          const sel = selectedPaintRegions.includes(reg.id);
                          return (
                            <button
                              key={reg.id}
                              onClick={() => toggleSelectPaintRegion(reg.id)}
                              className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium border transition cursor-pointer ${
                                sel
                                  ? 'bg-white/15 border-white text-white shadow-sm'
                                  : 'bg-slate-950/80 border-slate-700 text-slate-300 hover:border-slate-500'
                              }`}
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full inline-block"
                                style={{ backgroundColor: def.hex }}
                              />
                              <span>P{reg.id + 1}</span>
                              <span className="text-[10px] text-slate-400">
                                {Math.round(reg.percent)}%
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <button
                        onClick={mergeSelectedPaintRegions}
                        disabled={selectedPaintRegions.length < 2}
                        className="w-full py-1.5 px-2 rounded-md bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-35 border border-amber-400/50 text-amber-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                      >
                        <Combine className="w-3.5 h-3.5" />
                        Unificar Selecionadas em 1 Cor ({selectedPaintRegions.length})
                      </button>

                      <label className="flex items-center justify-between text-[11px] text-slate-300 cursor-pointer">
                        <span>Enviar cada parte para nova placa</span>
                        <input
                          type="checkbox"
                          checked={paintSplitNewPlates}
                          onChange={(e) => setPaintSplitNewPlates(e.target.checked)}
                          className="accent-fuchsia-500"
                        />
                      </label>

                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          onClick={() => splitPaintedSelectedModel(paintSplitNewPlates)}
                          disabled={paintedRegions.length < 2}
                          className="col-span-2 py-1.5 px-2 rounded-md bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-35 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Scissors className="w-3.5 h-3.5" /> Separar ({paintedRegions.length})
                        </button>
                        <button
                          onClick={clearPaintSelectedModel}
                          className="py-1.5 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
                        >
                          Limpar
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Cut & Key (Dividir Peça Grande com Pino de Encaixe) */}
                <div className="p-2.5 rounded-lg bg-slate-900/75 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                      <Scissors className="w-3.5 h-3.5 text-fuchsia-400" /> Corte com Pino (Cut & Key)
                    </span>
                    <span className="text-[11px] font-mono text-fuchsia-300">{cutPercent}%</span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={80}
                    step={5}
                    value={cutPercent}
                    onChange={(e) => setCutPercent(Number(e.target.value))}
                    className="w-full accent-fuchsia-500"
                  />
                  <label className="flex items-center justify-between text-[11px] text-slate-300 cursor-pointer">
                    <span>Adicionar pino de encaixe (+0.25mm folga)</span>
                    <input
                      type="checkbox"
                      checked={cutAddPin}
                      onChange={(e) => setCutAddPin(e.target.checked)}
                      className="accent-fuchsia-500"
                    />
                  </label>
                  <label className="flex items-center justify-between text-[11px] text-slate-300 cursor-pointer">
                    <span>Enviar metade superior para nova placa</span>
                    <input
                      type="checkbox"
                      checked={cutNewPlate}
                      onChange={(e) => setCutNewPlate(e.target.checked)}
                      className="accent-fuchsia-500"
                    />
                  </label>
                  <button
                    onClick={() => cutSelectedModel(cutPercent, cutAddPin, cutNewPlate)}
                    className="w-full py-1.5 px-2.5 rounded-md bg-fuchsia-600/80 hover:bg-fuchsia-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Scissors className="w-3.5 h-3.5" /> Dividir Peça Agora
                  </button>
                </div>

                {/* Move to another plate */}
                {plates.length > 1 && (
                  <div>
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1.5">
                      Mover para outra placa
                    </label>
                    <select
                      value={activePlateId}
                      onChange={(e) => moveModelToPlate(selectedModel.id, e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-200"
                    >
                      {plates.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.models.length} peças)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button
                    onClick={duplicateSelectedModel}
                    className="py-1.5 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" /> Duplicar
                  </button>
                  <button
                    onClick={deleteSelectedModel}
                    className="py-1.5 px-2 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-xs text-rose-300 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remover
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'printer' && (
          <div className="space-y-4">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1.5">
                Perfil da Impressora
              </label>
              <select
                value={printer.id}
                onChange={(e) => setPrinter(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
              >
                {PRINTER_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.widthMm}×{p.depthMm}×{p.heightMm}mm)
                  </option>
                ))}
              </select>
              <div className="mt-2 p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 text-[11px] text-slate-400 space-y-1">
                <div className="flex justify-between">
                  <span>Resolução LCD:</span>
                  <span className="text-slate-200 font-mono">
                    {printer.resX} × {printer.resY} px
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Precisão XY:</span>
                  <span className="text-slate-200 font-mono">{printer.pixelSizeMm} mm</span>
                </div>
                <div className="flex justify-between">
                  <span>Formato nativo:</span>
                  <span className="text-sky-300 font-mono">{printer.outputFormat}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5" /> Parâmetros de Resina & Tempo
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Camada (mm)</label>
                  <input
                    type="number"
                    step={0.01}
                    min={0.01}
                    max={0.2}
                    value={printSettings.layerHeightMm}
                    onChange={(e) =>
                      updatePrintSettings({ layerHeightMm: Number(e.target.value) })
                    }
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Preço Resina (R$/L)</label>
                  <input
                    type="number"
                    step={10}
                    min={0}
                    value={printSettings.resinPricePerLiter}
                    onChange={(e) =>
                      updatePrintSettings({ resinPricePerLiter: Number(e.target.value) })
                    }
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Exp. Normal (s)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0.5}
                    value={printSettings.normalExposureSec}
                    onChange={(e) =>
                      updatePrintSettings({ normalExposureSec: Number(e.target.value) })
                    }
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Exp. Base (s)</label>
                  <input
                    type="number"
                    step={1}
                    min={5}
                    value={printSettings.bottomExposureSec}
                    onChange={(e) =>
                      updatePrintSettings({ bottomExposureSec: Number(e.target.value) })
                    }
                    className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100"
                  />
                </div>
              </div>

              <div className="pt-1">
                <label className="text-[11px] text-slate-400 block mb-1.5">
                  Anti-Aliasing GPU (Exportação .ctb)
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {([1, 2, 4] as const).map((aa) => (
                    <button
                      key={aa}
                      onClick={() => updatePrintSettings({ antiAliasingLevel: aa })}
                      className={`py-1.5 rounded-md text-xs font-semibold border transition cursor-pointer ${
                        printSettings.antiAliasingLevel === aa
                          ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                          : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {aa === 1 ? 'OFF (1x)' : `${aa}x AA`}
                    </button>
                  ))}
                </div>
              </div>

              {activeMetrics && (
                <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800 text-[11px] text-slate-400 space-y-1">
                  <div className="flex justify-between">
                    <span>Camadas ({activeMetrics.plateName}):</span>
                    <span className="text-slate-200 font-mono">{activeMetrics.layerCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Altura Máx:</span>
                    <span className="text-slate-200 font-mono">
                      {activeMetrics.maxHeightMm.toFixed(1)} mm
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
