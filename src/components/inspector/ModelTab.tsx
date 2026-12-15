import React, { useMemo, useState } from 'react';
import {
  Copy,
  Trash2,
  Compass,
  ShieldCheck,
  Scissors,
  Lock,
  Unlock,
  Ruler,
  Layers,
  Paintbrush,
  FlipHorizontal2,
  LayoutGrid,
  Download,
} from 'lucide-react';
import { exportSingleModelPreSupportedSTL } from '../../engine/geometryUtils';
import { useSlicerStore } from '../../store/useSlicerStore';
import { computeModelWorldBounds } from '../../engine/nestingEngine';
import { computeAssemblyStats } from '../../engine/assemblyEngine';
import { ModelInstance } from '../../types/slicer';
import { PaintSplitCard } from './PaintSplitCard';
import { CollapsibleSection } from './CollapsibleSection';

interface ModelTabProps {
  selectedModel: ModelInstance | null;
  totalModelCount: number;
}

export const ModelTab: React.FC<ModelTabProps> = ({ selectedModel, totalModelCount }) => {
  const [cutPercent, setCutPercent] = useState(50);
  const [cutAddPin, setCutAddPin] = useState(true);
  const [cutNewPlate, setCutNewPlate] = useState(true);
  const [lockProportion, setLockProportion] = useState(true);
  const [dimDraft, setDimDraft] = useState<{ axis: 'x' | 'y' | 'z'; value: string } | null>(null);
  const [assemblyHeightDraft, setAssemblyHeightDraft] = useState<string | null>(null);

  const plates = useSlicerStore((s) => s.plates);
  const activePlateId = useSlicerStore((s) => s.activePlateId);
  const selectionMode = useSlicerStore((s) => s.selectionMode);
  const selectedModelIds = useSlicerStore((s) => s.selectedModelIds);
  const assemblyPreview = useSlicerStore((s) => s.assemblyPreview);
  const assemblyRotateX90 = useSlicerStore((s) => s.assemblyRotateX90);

  const setSelectionMode = useSlicerStore((s) => s.setSelectionMode);
  const selectModel = useSlicerStore((s) => s.selectModel);
  const selectAllModelsAllPlates = useSlicerStore((s) => s.selectAllModelsAllPlates);
  const scaleSelectedModelsByFactor = useSlicerStore((s) => s.scaleSelectedModelsByFactor);
  const setSelectedModelsUniformScale = useSlicerStore((s) => s.setSelectedModelsUniformScale);
  const mirrorSelectedModel = useSlicerStore((s) => s.mirrorSelectedModel);
  const fillActivePlateWithSelected = useSlicerStore((s) => s.fillActivePlateWithSelected);
  const scaleAssemblyToHeight = useSlicerStore((s) => s.scaleAssemblyToHeight);
  const toggleAssemblyPreview = useSlicerStore((s) => s.toggleAssemblyPreview);
  const autoOrientSelectedModel = useSlicerStore((s) => s.autoOrientSelectedModel);
  const updateModelTransform = useSlicerStore((s) => s.updateModelTransform);
  const duplicateSelectedModel = useSlicerStore((s) => s.duplicateSelectedModel);
  const deleteSelectedModel = useSlicerStore((s) => s.deleteSelectedModel);
  const moveModelToPlate = useSlicerStore((s) => s.moveModelToPlate);
  const cutSelectedModel = useSlicerStore((s) => s.cutSelectedModel);
  const repairSelectedModelMesh = useSlicerStore((s) => s.repairSelectedModelMesh);

  const selectedBounds = useMemo(
    () => (selectedModel ? computeModelWorldBounds(selectedModel) : null),
    [selectedModel]
  );

  const assemblyStats = useMemo(
    () => computeAssemblyStats(plates, assemblyRotateX90),
    [plates, assemblyRotateX90]
  );

  const applyDimensionMm = (axis: 'x' | 'y' | 'z', rawValue: string) => {
    setDimDraft(null);
    if (!selectedModel || !selectedBounds) return;
    const targetMm = Number(rawValue);
    if (!Number.isFinite(targetMm) || targetMm < 1 || targetMm > 1000) return;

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
      const fy = axis === 'z' ? factor : 1;
      const fz = axis === 'y' ? factor : 1;
      scaleSelectedModelsByFactor(fx, fy, fz);
    }
  };

  return (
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
                Todas ({totalModelCount} peças)
              </button>
              <button
                onClick={() => selectModel(null)}
                className="py-1 px-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
              >
                Limpar ({selectedModelIds.length})
              </button>
            </div>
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
          <strong>{selectedModelIds.length} peças selecionadas:</strong> alterar Dimensões ou Escala
          abaixo redimensiona todas proporcionalmente!
        </div>
      )}

      {/* Assembled Multi-Part Height Card */}
      {totalModelCount >= 2 && (
        <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" /> Figura Montada ({totalModelCount} peças)
            </span>
            <button
              onClick={toggleAssemblyPreview}
              className={`px-2 py-0.5 rounded text-[10px] font-semibold transition cursor-pointer ${
                assemblyPreview
                  ? 'bg-emerald-400 text-slate-950'
                  : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/40'
              }`}
            >
              {assemblyPreview ? 'Voltar às Placas' : 'Ver Montada 3D'}
            </button>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-300">
            <span>Altura total atual:</span>
            <span className="font-mono font-bold text-emerald-200">
              {assemblyStats.heightMm.toFixed(1)} mm
            </span>
          </div>
          <div className="flex gap-1.5">
            <input
              type="number"
              step={1}
              min={5}
              max={1000}
              placeholder="Altura final (mm)"
              value={assemblyHeightDraft ?? assemblyStats.heightMm.toFixed(1)}
              onFocus={() => setAssemblyHeightDraft(assemblyStats.heightMm.toFixed(1))}
              onChange={(e) => setAssemblyHeightDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && assemblyHeightDraft) {
                  scaleAssemblyToHeight(Number(assemblyHeightDraft));
                  setAssemblyHeightDraft(null);
                  (e.target as HTMLInputElement).blur();
                }
              }}
              className="flex-1 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs font-mono text-white"
            />
            <button
              onClick={() => {
                const v = Number(assemblyHeightDraft ?? assemblyStats.heightMm);
                if (Number.isFinite(v) && v > 1) scaleAssemblyToHeight(v);
                setAssemblyHeightDraft(null);
              }}
              className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] transition cursor-pointer"
            >
              Ajustar Altura
            </button>
          </div>
          {!assemblyStats.hasOriginalCoords && (
            <p className="text-[10px] text-amber-300/80 leading-tight">
              Nota: estas peças não possuem coordenadas de montagem separadas; o ajuste escala todas
              pelo mesmo fator.
            </p>
          )}
        </div>
      )}

      {!selectedModel ? (
        <div className="text-center py-8 text-xs text-slate-500">
          Selecione um modelo no viewport 3D ou importe um arquivo .STL / .OBJ.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800">
            <div className="text-xs font-semibold text-white truncate">{selectedModel.name}</div>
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
              <Compass className="w-3.5 h-3.5" /> Auto-Orientar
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

          {/* Mirror X / Y / Z + Fill Plate */}
          <div className="p-2 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <FlipHorizontal2 className="w-3 h-3 text-sky-400" /> Espelhar
              </span>
              <div className="grid grid-cols-3 gap-1">
                {(['x', 'z', 'y'] as const).map((ax) => (
                  <button
                    key={ax}
                    type="button"
                    onClick={() => mirrorSelectedModel(ax)}
                    title={`Espelhar malha no eixo ${ax === 'x' ? 'X (Esquerda/Direita)' : ax === 'z' ? 'Y (Frente/Trás)' : 'Z (Cima/Baixo)'}`}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-sky-500/25 border border-slate-700 hover:border-sky-400/50 text-[10px] font-bold text-slate-200 cursor-pointer transition"
                  >
                    {ax === 'x' ? 'X' : ax === 'z' ? 'Y' : 'Z'}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={fillActivePlateWithSelected}
              title="Preenche automaticamente toda a placa ativa com cópias desta peça (clonando suportes!)"
              className="w-full py-1.5 px-2 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Encher Placa com esta Peça (1 Clique)
            </button>
            <button
              type="button"
              onClick={() => {
                const activePlate = plates.find((p) => p.id === activePlateId);
                if (activePlate && selectedModel) {
                  exportSingleModelPreSupportedSTL(activePlate, selectedModel.id);
                }
              }}
              title="Exporta apenas a peça selecionada + seus suportes + raft centralizados em um único .STL pronto para compartilhar"
              className="w-full py-1.5 px-2 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              <Download className="w-3.5 h-3.5" /> Exportar STL Pré-Suportado (Peça + Suportes)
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
                  onChange={(e) => setSelectedModelsUniformScale(Number(e.target.value))}
                  className="w-full accent-sky-500"
                />
              </div>
            </div>
          )}

          {/* Paint-to-Split Card (Collapsible) */}
          <CollapsibleSection
            title="Pintar & Dividir Partes (P)"
            icon={<Paintbrush className="w-3.5 h-3.5" />}
            defaultOpen={false}
            accent="fuchsia"
          >
            <PaintSplitCard selectedModel={selectedModel} />
          </CollapsibleSection>

          {/* Cut & Key (Collapsible) */}
          <CollapsibleSection
            title="Corte com Pino (Cut & Key)"
            icon={<Scissors className="w-3.5 h-3.5" />}
            badge={`${cutPercent}%`}
            defaultOpen={false}
            accent="fuchsia"
          >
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
          </CollapsibleSection>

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

          <button
            onClick={repairSelectedModelMesh}
            title="Detecta e corrige normais invertidas, triângulos degenerados e furos abertos na malha"
            className="w-full py-2 px-3 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" /> Analisar & Reparar Malha (STL)
          </button>

          <div className="grid grid-cols-2 gap-2 pt-1">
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
  );
};
