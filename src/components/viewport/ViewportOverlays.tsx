import React, { useEffect, useMemo, useState } from 'react';
import {
  Compass,
  ArrowDownToLine,
  ArrowUpFromLine,
  LayoutGrid,
  Eye,
  Flame,
  Box,
  Layers,
  Ruler,
  ArrowLeft,
  Check,
  Wand2,
  Copy,
  ClipboardPaste,
  ArrowRightLeft,
} from 'lucide-react';
import { ActiveTool, ModelInstance, ViewMode } from '../../types/slicer';
import { useSlicerStore } from '../../store/useSlicerStore';
import { computeAssemblyStats } from '../../engine/assemblyEngine';

interface ViewportOverlaysProps {
  selectionMode: 'single' | 'multi';
  selectedModel: ModelInstance | null;
  selectedModelIds: string[];
  activeTool: ActiveTool;
  viewMode: ViewMode;
  platesCount: number;
  isDraggingFile: boolean;
}

export const ViewportOverlays: React.FC<ViewportOverlaysProps> = ({
  selectionMode,
  selectedModel,
  selectedModelIds,
  activeTool,
  viewMode,
  platesCount,
  isDraggingFile,
}) => {
  const plates = useSlicerStore((s) => s.plates);
  const activePlateId = useSlicerStore((s) => s.activePlateId);
  const selectedSupportIds = useSlicerStore((s) => s.selectedSupportIds);
  const activeSupportSection = useSlicerStore((s) => s.activeSupportSection);
  const setActiveSupportSection = useSlicerStore((s) => s.setActiveSupportSection);
  const setActiveTool = useSlicerStore((s) => s.setActiveTool);
  const clearSupportSelection = useSlicerStore((s) => s.clearSupportSelection);
  const assemblyPreview = useSlicerStore((s) => s.assemblyPreview);
  const assemblyRotateX90 = useSlicerStore((s) => s.assemblyRotateX90);
  const showOverhangHeatmap = useSlicerStore((s) => s.showOverhangHeatmap);
  const showBuildVolume = useSlicerStore((s) => s.showBuildVolume);
  const supportVisibility = useSlicerStore((s) => s.supportVisibility);
  const xrayMode = useSlicerStore((s) => s.xrayMode);
  const clippingPercent = useSlicerStore((s) => s.clippingPercent);
  const clippingInverted = useSlicerStore((s) => s.clippingInverted);
  const toggleClippingInverted = useSlicerStore((s) => s.toggleClippingInverted);
  const clipboardCount = useSlicerStore((s) => s.clipboardModels.length);
  const measurePoints = useSlicerStore((s) => s.measurePoints);
  const layerHeightMm = useSlicerStore((s) => s.printSettings.layerHeightMm);
  const zLiftMm = useSlicerStore((s) => s.supportSettings.zLiftMm);

  const autoOrientSelectedModel = useSlicerStore((s) => s.autoOrientSelectedModel);
  const dropSelectedModelToBed = useSlicerStore((s) => s.dropSelectedModelToBed);
  const autoArrangeActivePlate = useSlicerStore((s) => s.autoArrangeActivePlate);
  const copySelectedModels = useSlicerStore((s) => s.copySelectedModels);
  const pasteClipboardModels = useSlicerStore((s) => s.pasteClipboardModels);
  const fillActivePlateWithSelected = useSlicerStore((s) => s.fillActivePlateWithSelected);
  const moveSelectedModelsToPlate = useSlicerStore((s) => s.moveSelectedModelsToPlate);
  const clearMeasurePoints = useSlicerStore((s) => s.clearMeasurePoints);
  const toggleAssemblyPreview = useSlicerStore((s) => s.toggleAssemblyPreview);
  const toggleAssemblyRotateX90 = useSlicerStore((s) => s.toggleAssemblyRotateX90);
  const toggleXrayMode = useSlicerStore((s) => s.toggleXrayMode);
  const toggleOverhangHeatmap = useSlicerStore((s) => s.toggleOverhangHeatmap);
  const toggleBuildVolume = useSlicerStore((s) => s.toggleBuildVolume);
  const cycleSupportVisibility = useSlicerStore((s) => s.cycleSupportVisibility);
  const setClippingPercent = useSlicerStore((s) => s.setClippingPercent);
  const scaleAssemblyToHeight = useSlicerStore((s) => s.scaleAssemblyToHeight);

  const maxPlateY = useMemo(() => {
    const activePlate = plates.find((p) => p.id === activePlateId) ?? plates[0];
    let maxY = 40;
    for (const m of activePlate?.models ?? []) {
      const topY = m.position[1] + (m.baseSize[1] * Math.abs(m.scale[1])) / 2;
      if (topY > maxY) maxY = topY;
    }
    return maxY + 2;
  }, [plates, activePlateId]);

  const currentCutMm = (clippingPercent / 100) * maxPlateY;
  const currentCutLayer = Math.max(1, Math.round(currentCutMm / Math.max(0.01, layerHeightMm)));

  const assemblyStats = useMemo(
    () => computeAssemblyStats(plates, assemblyRotateX90),
    [plates, assemblyRotateX90]
  );
  const [targetHeightStr, setTargetHeightStr] = useState('');

  useEffect(() => {
    setTargetHeightStr(assemblyStats.heightMm > 0 ? assemblyStats.heightMm.toFixed(1) : '');
  }, [assemblyStats.heightMm]);

  const applyTargetHeight = () => {
    const val = parseFloat(targetHeightStr.replace(',', '.'));
    if (Number.isFinite(val) && val > 1) {
      scaleAssemblyToHeight(val);
    }
  };

  return (
    <>
      {/* Top-Left: Assembly HUD (in Assembly Preview) OR Single/Multi + Selection Status */}
      {assemblyPreview ? (
        <div className="absolute top-3 left-3 z-20 w-[300px] p-3.5 rounded-xl bg-[#121622]/95 border border-emerald-500/50 shadow-2xl backdrop-blur space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
              <Ruler className="w-4 h-4" /> Prévia da Figura Montada
            </span>
            <button
              onClick={toggleAssemblyPreview}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" /> Placas
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div className="p-1.5 rounded-lg bg-slate-900/90 border border-slate-800">
              <div className="text-[10px] text-slate-400">Larg. (X)</div>
              <div className="text-xs font-mono font-bold text-slate-100">
                {assemblyStats.widthMm.toFixed(1)} mm
              </div>
            </div>
            <div className="p-1.5 rounded-lg bg-slate-900/90 border border-slate-800">
              <div className="text-[10px] text-slate-400">Prof. (Y)</div>
              <div className="text-xs font-mono font-bold text-slate-100">
                {assemblyStats.depthMm.toFixed(1)} mm
              </div>
            </div>
            <div className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/50">
              <div className="text-[10px] text-emerald-300 font-semibold">Altura (Z)</div>
              <div className="text-xs font-mono font-bold text-emerald-200">
                {assemblyStats.heightMm.toFixed(1)} mm
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px] leading-snug text-slate-400">
            <span>
              {assemblyStats.hasOriginalCoords ? (
                <span className="text-emerald-300/90">
                  ✓ Coordenadas originais ({assemblyStats.modelCount} peças).
                </span>
              ) : (
                <span className="text-amber-300/90">
                  ⚠ Peças zeradas em (0,0,0).
                </span>
              )}
            </span>
            <button
              onClick={toggleAssemblyRotateX90}
              title="Alterna entre STLs Z-up padrão e STLs exportados do ZBrush em Y-up"
              className={`shrink-0 px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer transition ${
                assemblyRotateX90
                  ? 'bg-sky-500/25 border-sky-400/60 text-sky-200'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              {assemblyRotateX90 ? 'Y-up (ZBrush)' : 'Girar 90°'}
            </button>
          </div>

          <div className="pt-1 border-t border-slate-800 space-y-1.5">
            <label className="text-[11px] font-medium text-slate-300 block">
              Definir Altura Final Montada (mm):
            </label>
            <div className="flex gap-1.5">
              <input
                type="number"
                step={1}
                min={5}
                max={1000}
                value={targetHeightStr}
                onChange={(e) => setTargetHeightStr(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyTargetHeight();
                }}
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white focus:border-emerald-400 focus:outline-none"
              />
              <button
                onClick={applyTargetHeight}
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1 transition cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" /> Aplicar
              </button>
            </div>
            <p className="text-[10px] text-slate-500">
              Escala todas as {assemblyStats.modelCount} peças proporcionalmente em todas as placas.
            </p>
          </div>
        </div>
      ) : (
        <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
          <div className="flex rounded-lg bg-[#121622]/90 border border-slate-700/80 p-0.5 text-[11px] font-semibold backdrop-blur">
            <button
              onClick={() => useSlicerStore.getState().setSelectionMode('single')}
              className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                selectionMode === 'single'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Single
            </button>
            <button
              onClick={() => useSlicerStore.getState().setSelectionMode('multi')}
              className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                selectionMode === 'multi'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Multi-seleção através de várias placas (muda escala de todas as peças juntas)"
            >
              Multi
            </button>
          </div>

          {selectedModelIds.length > 1 ? (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-100 text-xs font-medium backdrop-blur shadow-sm shadow-amber-500/20">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              <span>
                <strong className="text-white">{selectedModelIds.length} peças</strong> selecionadas
                (Multi-Placas)
              </span>
              <button
                onClick={() => useSlicerStore.getState().selectModel(null)}
                title="Limpar seleção"
                className="ml-1 px-1.5 py-0.5 rounded bg-amber-950/60 hover:bg-amber-900 text-[10px] text-amber-200 cursor-pointer"
              >
                ×
              </button>
            </div>
          ) : selectedModel ? (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-sky-500/20 border border-sky-400/60 text-sky-100 text-xs font-medium backdrop-blur shadow-sm shadow-sky-500/20">
              <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" />
              <span>
                Selecionado: <strong className="text-white">{selectedModel.name}</strong>
              </span>
              <button
                onClick={() => useSlicerStore.getState().selectModel(null)}
                title="Desselecionar modelo"
                className="ml-1 px-1.5 py-0.5 rounded bg-sky-950/60 hover:bg-sky-900 text-[10px] text-sky-300 cursor-pointer"
              >
                ×
              </button>
            </div>
          ) : (
            <div className="pointer-events-none flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#121622]/85 border border-slate-700/80 text-slate-400 text-xs backdrop-blur">
              <span className="w-2 h-2 rounded-full bg-slate-600" />
              <span>Nenhum modelo selecionado</span>
            </div>
          )}

          {/* Quick Copy / Paste & Move-to-Plate strip right on the 3D viewport */}
          {(selectedModel || selectedModelIds.length > 0 || clipboardCount > 0) && (
            <div className="flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#121622]/90 border border-slate-700/80 backdrop-blur">
              {(selectedModel || selectedModelIds.length > 0) && (
                <button
                  onClick={copySelectedModels}
                  title="Copiar peça(s) selecionada(s) (Ctrl+C)"
                  className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
                >
                  <Copy className="w-3 h-3 text-sky-400" />
                  <span className="hidden md:inline">Copiar</span>
                </button>
              )}

              {clipboardCount > 0 && (
                <button
                  onClick={pasteClipboardModels}
                  title="Colar na placa atual (Ctrl+V — repita para encher a placa)"
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-[11px] font-semibold text-emerald-200 transition cursor-pointer"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  <span>Colar ({clipboardCount})</span>
                </button>
              )}

              {selectedModel && (
                <button
                  onClick={fillActivePlateWithSelected}
                  title="Preencher toda a placa atual com cópias desta peça (já clonando suportes!)"
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-[11px] font-semibold text-sky-200 transition cursor-pointer"
                >
                  <LayoutGrid className="w-3 h-3" />
                  <span className="hidden lg:inline">Encher Placa</span>
                </button>
              )}

              {(selectedModel || selectedModelIds.length > 0) && (
                <div className="flex items-center gap-1 pl-1 border-l border-slate-700/70">
                  <ArrowRightLeft className="w-3 h-3 text-amber-400 shrink-0" />
                  <select
                    aria-label="Mover peça(s) para outra placa"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) {
                        moveSelectedModelsToPlate(e.target.value);
                      }
                    }}
                    className="bg-transparent text-[11px] font-medium text-amber-200 focus:outline-none cursor-pointer pr-1"
                  >
                    <option value="" className="bg-slate-900 text-slate-400">
                      Mover p/ Placa...
                    </option>
                    {plates
                      .filter((p) => p.id !== activePlateId)
                      .map((p) => (
                        <option key={p.id} value={p.id} className="bg-slate-900 text-slate-100">
                          → {p.name} ({p.models.length})
                        </option>
                      ))}
                    <option value="__new__" className="bg-slate-900 text-emerald-300">
                      + Criar Nova Placa
                    </option>
                  </select>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Top-Right Compact Legend */}
      {!assemblyPreview && (
        <div className="pointer-events-none hidden xl:flex absolute top-3 right-3 items-center gap-2.5 px-2.5 py-1.5 rounded-lg bg-[#121622]/85 border border-slate-800 text-[10px] text-slate-400 backdrop-blur">
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-orange-500 inline-block" /> Ilha
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" /> Tronco
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-cyan-400 inline-block" /> Cruzada
          </span>
        </div>
      )}

      {/* Center Mode Banner */}
      {!assemblyPreview && selectedSupportIds.length > 0 && (() => {
        const activePlate = plates.find((p) => p.id === activePlateId);
        const firstSup = activePlate?.supports.find((s) => s.id === selectedSupportIds[0]);
        const firstTrunk = firstSup
          ? activePlate?.trunks.find((t) => t.id === firstSup.trunkId)
          : undefined;
        const sections: {
          key: 'tip' | 'branch' | 'trunk' | 'base';
          num: string;
          label: string;
          diamMm: number | null;
        }[] = [
          { key: 'tip', num: '1', label: 'Ponta', diamMm: firstSup ? firstSup.tipRadius * 2 : null },
          { key: 'branch', num: '2', label: 'Ramo', diamMm: firstSup ? firstSup.branchRadius * 2 : null },
          { key: 'trunk', num: '3', label: 'Tronco', diamMm: firstTrunk ? firstTrunk.radius * 2 : null },
          { key: 'base', num: '4', label: 'Base', diamMm: firstTrunk ? firstTrunk.baseRadius * 2 : null },
        ];
        return (
          <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-[#121622]/95 border border-sky-400/50 shadow-2xl backdrop-blur-md">
            <span className="text-[10px] font-bold text-sky-300 px-1 whitespace-nowrap">
              Suporte ({selectedSupportIds.length}):
            </span>
            {sections.map((sec) => {
              const active = activeSupportSection === sec.key;
              return (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => setActiveSupportSection(sec.key)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold transition cursor-pointer flex items-center gap-1 whitespace-nowrap border ${
                    active
                      ? 'bg-sky-400 text-slate-950 border-sky-300 shadow-sm'
                      : 'bg-slate-800/80 text-slate-200 border-slate-700 hover:bg-slate-700'
                  }`}
                >
                  <span className="opacity-70">{sec.num}.</span>
                  <span>{sec.label}</span>
                  {sec.diamMm !== null && (
                    <span className="font-mono text-[9px] opacity-90">
                      {sec.diamMm.toFixed(2)}mm
                    </span>
                  )}
                </button>
              );
            })}
            <span className="hidden xl:inline text-[10px] text-amber-300/90 pl-1 whitespace-nowrap">
              🖱️ Bolinha
            </span>
            <button
              type="button"
              onClick={() => setActiveTool(activeTool === 'move' ? 'select' : 'move')}
              title="Mover este nó (Ponta / Ramo / Tronco / Base) com as setas 3D (Atalho W)"
              className={`px-2 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer whitespace-nowrap border ${
                activeTool === 'move'
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-800 hover:bg-slate-700 text-amber-200 border-amber-400/40'
              }`}
            >
              Mover (W)
            </button>
            <button
              type="button"
              onClick={() => setActiveTool(activeTool === 'add-branch' ? 'select' : 'add-branch')}
              title="Clique na peça para puxar uma nova ponta/ramo direto deste tronco (Atalho G)"
              className={`px-2 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer whitespace-nowrap border ${
                activeTool === 'add-branch'
                  ? 'bg-emerald-400 text-slate-950 border-emerald-300'
                  : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border-emerald-400/50'
              }`}
            >
              + Ramo (G)
            </button>
            <button
              type="button"
              onClick={() => {
                clearSupportSelection();
                if (activeTool === 'add-branch') setActiveTool('select');
              }}
              title="Desmarcar suporte (Esc) — devolve a bolinha para Zoom"
              className="ml-0.5 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-bold cursor-pointer"
            >
              ×
            </button>
          </div>
        );
      })()}
      {!assemblyPreview && activeTool === 'block-support' && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-rose-500/25 border border-rose-400/60 text-rose-100 text-xs font-medium backdrop-blur">
          Clique para marcar Zona Proibida (sem suportes) • Shift+Clique na peça para limpar zonas
        </div>
      )}
      {!assemblyPreview && activeTool === 'lay-flat' && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-amber-500/25 border border-amber-400/60 text-amber-100 text-xs font-medium backdrop-blur">
          Clique na face plana da peça que você deseja apoiar reta na mesa (Y = 0)
        </div>
      )}
      {!assemblyPreview && activeTool === 'paint-split' && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-fuchsia-500/25 border border-fuchsia-400/60 text-fuchsia-100 text-xs font-medium backdrop-blur">
          Arraste sobre a peça para pintar • Shift+Clique em regiões para selecionar e unificar
        </div>
      )}
      {!assemblyPreview && activeTool === 'add-hole' && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-violet-500/20 border border-violet-400/50 text-violet-200 text-xs font-medium backdrop-blur">
          Clique na superfície da peça para perfurar um furo de drenagem
        </div>
      )}
      {!assemblyPreview && activeTool === 'add-support' && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-xs font-medium backdrop-blur">
          Clique na superfície do modelo para adicionar suporte manual
        </div>
      )}
      {!assemblyPreview && activeTool === 'add-micro-support' && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-lime-500/20 border border-lime-400/50 text-lime-200 text-xs font-medium backdrop-blur">
          Clique no mini-overhang para adicionar Micro-Suporte ultra-fino (Ø 0.20mm peça-para-peça)
        </div>
      )}
      {!assemblyPreview && activeTool === 'delete-support' && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-rose-500/20 border border-rose-400/50 text-rose-200 text-xs font-medium backdrop-blur">
          Clique em um suporte para removê-lo
        </div>
      )}
      {!assemblyPreview && (activeTool === 'measure' || measurePoints.length > 0) && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-[#121622]/95 border border-sky-400/60 text-sky-100 text-xs font-medium backdrop-blur shadow-lg">
          <Ruler className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          {measurePoints.length === 2 ? (
            <span className="font-mono">
              <strong className="text-amber-300">
                {Math.hypot(
                  measurePoints[1][0] - measurePoints[0][0],
                  measurePoints[1][1] - measurePoints[0][1],
                  measurePoints[1][2] - measurePoints[0][2]
                ).toFixed(2)}{' '}
                mm
              </strong>{' '}
              <span className="text-slate-400 text-[11px]">
                (ΔX {Math.abs(measurePoints[1][0] - measurePoints[0][0]).toFixed(1)} • ΔY{' '}
                {Math.abs(measurePoints[1][2] - measurePoints[0][2]).toFixed(1)} • ΔZ{' '}
                {Math.abs(measurePoints[1][1] - measurePoints[0][1]).toFixed(1)})
              </span>
            </span>
          ) : measurePoints.length === 1 ? (
            <span>Ponto A marcado • Clique no Ponto B da peça</span>
          ) : (
            <span>Régua 3D: Clique em 2 pontos da peça para medir (mm)</span>
          )}
          {measurePoints.length > 0 && (
            <button
              onClick={clearMeasurePoints}
              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 cursor-pointer"
            >
              Limpar
            </button>
          )}
        </div>
      )}
      {!assemblyPreview && viewMode === 'overview' && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-sky-200 text-xs font-medium backdrop-blur">
          Visão Geral Multi-Placas ({platesCount} mesas) • Clique em qualquer placa para editar
        </div>
      )}

      {/* Bottom Floating Viewport Dock (Quick Plate Actions + Visualization & Assembly) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-24px)] flex flex-wrap items-center justify-center gap-1 px-2 py-1.5 rounded-2xl bg-[#121622]/92 border border-slate-700/80 shadow-xl backdrop-blur-md">
        {!assemblyPreview && (
          <>
            <button
              onClick={() => autoOrientSelectedModel(true, false)}
              title="Mágica: Rotação Ideal + Suportes em 1 clique (funciona mesmo com o painel recolhido)"
              className="whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-gradient-to-r from-amber-400/20 to-emerald-400/20 border border-emerald-400/40 text-emerald-200 hover:brightness-125 transition cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>Mágica</span>
            </button>
            <button
              onClick={() => autoOrientSelectedModel(false)}
              title="Rotação Ideal Automática na peça selecionada"
              className="whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium text-amber-200 hover:bg-amber-500/15 transition cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Orientar</span>
            </button>
            <button
              onClick={() => dropSelectedModelToBed(0)}
              title="Apoiar peça selecionada na mesa (Z = 0)"
              className="whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
            >
              <ArrowDownToLine className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>Na Mesa</span>
            </button>
            <button
              onClick={() => dropSelectedModelToBed(zLiftMm)}
              title={`Subir peça +${zLiftMm}mm a cada clique (acumulativo — evita fundir com o raft)`}
              className="whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
            >
              <ArrowUpFromLine className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>+{zLiftMm}mm</span>
            </button>
            <button
              onClick={autoArrangeActivePlate}
              title="Organizar peças na placa atual sem sobreposição"
              className="whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium text-slate-200 hover:bg-slate-800 transition cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>Organizar</span>
            </button>

            <div className="hidden sm:block w-px h-5 bg-slate-700/80 mx-1" />
          </>
        )}

        <button
          onClick={toggleAssemblyPreview}
          title="Ver todas as peças montadas nas coordenadas originais com régua de altura (mm)"
          className={`whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold transition cursor-pointer border ${
            assemblyPreview
              ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200'
              : 'border-transparent text-emerald-300 hover:bg-emerald-500/15'
          }`}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span>{assemblyPreview ? 'Voltar às Placas' : 'Ver Montada'}</span>
        </button>

        {!assemblyPreview && (
          <>
            <button
              onClick={toggleXrayMode}
              title="Modo Raio-X (Ver cavidade interna)"
              className={`whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium transition cursor-pointer border ${
                xrayMode
                  ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                  : 'border-transparent text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span>Raio-X</span>
            </button>
            <button
              onClick={cycleSupportVisibility}
              title="Alternar visibilidade dos suportes (Atalho H): Todos → Só Pontas (ideal p/ caçar ilhas!) → Ocultar"
              className={`whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium transition cursor-pointer border ${
                supportVisibility === 'tips-only'
                  ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200'
                  : supportVisibility === 'hidden'
                  ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                  : 'border-transparent text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span>
                {supportVisibility === 'tips-only'
                  ? 'Só Pontas'
                  : supportVisibility === 'hidden'
                  ? 'Sem Sup.'
                  : 'Suportes'}
              </span>
            </button>
            <button
              onClick={toggleOverhangHeatmap}
              title="Mapa de Calor de Overhangs"
              className={`whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium transition cursor-pointer border ${
                showOverhangHeatmap
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                  : 'border-transparent text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Flame className="w-3.5 h-3.5 shrink-0" />
              <span>Overhangs</span>
            </button>
            <button
              onClick={toggleBuildVolume}
              title="Mostrar/Ocultar Volume da Impressora"
              className={`whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium transition cursor-pointer border ${
                showBuildVolume
                  ? 'bg-slate-800 border-slate-600 text-slate-100'
                  : 'border-transparent text-slate-400 hover:bg-slate-800'
              }`}
            >
              <Box className="w-3.5 h-3.5 shrink-0" />
              <span>Volume</span>
            </button>
          </>
        )}
      </div>

      {/* Always-Available Vertical Layer / Z-Cut Inspection Slider (Right Edge of Viewport) */}
      {!assemblyPreview && (() => {
        const isCutActive = clippingInverted ? clippingPercent > 0 : clippingPercent < 100;
        const resetVal = clippingInverted ? 0 : 100;
        const oneLayerPct = (Math.max(0.01, layerHeightMm) / Math.max(1, maxPlateY)) * 100;
        const stepLayers = (deltaLayers: number) => {
          const next = Math.max(0, Math.min(100, clippingPercent + deltaLayers * oneLayerPct));
          setClippingPercent(next);
        };
        return (
          <div
            className="absolute right-3 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-1.5 py-2.5 px-2 rounded-2xl bg-[#121622]/90 border border-slate-700/80 shadow-xl backdrop-blur-md select-none"
            title={
              clippingInverted
                ? 'Modo Topo → Base: oculta camadas de baixo para você enxergar ilhas olhando por baixo!'
                : 'Modo Base → Topo: corte clássico de baixo para cima'
            }
          >
            <span className="text-[9px] font-bold uppercase tracking-wider text-violet-300">
              Camada
            </span>

            <button
              type="button"
              onClick={toggleClippingInverted}
              title="Inverter direção do corte (Topo→Base p/ ver ilhas por baixo vs Base→Topo)"
              className={`px-1.5 py-0.5 rounded-md border text-[9px] font-bold cursor-pointer transition ${
                clippingInverted
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 hover:bg-amber-500/30'
                  : 'bg-sky-500/20 border-sky-400/50 text-sky-200 hover:bg-sky-500/30'
              }`}
            >
              {clippingInverted ? '↓ Topo' : '↑ Base'}
            </button>

            <div className="text-center leading-tight">
              <div className="text-[11px] font-mono font-bold text-white">
                {isCutActive ? `${currentCutMm.toFixed(2)}` : '100%'}
              </div>
              <div className="text-[9px] font-mono text-slate-400">
                {isCutActive ? `mm • C.${currentCutLayer}` : 'Inteiro'}
              </div>
            </div>

            <button
              type="button"
              onClick={(e) => stepLayers(e.shiftKey ? 10 : 1)}
              title="Subir +1 camada (+0,05mm) • Shift+Clique: +10 camadas • Atalho: Seta ↑"
              className="w-6 h-5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600/80 text-xs font-bold text-slate-100 flex items-center justify-center leading-none cursor-pointer transition"
            >
              +
            </button>

            <input
              type="range"
              min={0}
              max={100}
              step={0.1}
              value={clippingPercent}
              onChange={(e) => setClippingPercent(Number(e.target.value))}
              aria-label="Corte horizontal de camadas (Z)"
              style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
              className={`h-40 w-4 cursor-pointer ${
                clippingInverted ? 'accent-amber-400' : 'accent-violet-400'
              }`}
            />

            <button
              type="button"
              onClick={(e) => stepLayers(e.shiftKey ? -10 : -1)}
              title="Descer -1 camada (-0,05mm) • Shift+Clique: -10 camadas • Atalho: Seta ↓"
              className="w-6 h-5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600/80 text-xs font-bold text-slate-100 flex items-center justify-center leading-none cursor-pointer transition"
            >
              −
            </button>

            {isCutActive ? (
              <button
                type="button"
                onClick={() => setClippingPercent(resetVal)}
                title="Restaurar visualização completa (Inteiro)"
                className="px-1.5 py-0.5 rounded-md bg-violet-500/25 hover:bg-violet-500/40 border border-violet-400/50 text-[9px] font-bold text-violet-200 cursor-pointer transition"
              >
                Inteiro
              </button>
            ) : (
              <span className="text-[9px] text-slate-500 font-mono">Z</span>
            )}
          </div>
        );
      })()}

      {/* Drag & drop overlay (pointer-events-none so it never triggers dragLeave flicker!) */}
      {isDraggingFile && (
        <div className="pointer-events-none absolute inset-0 bg-sky-500/15 border-2 border-dashed border-sky-400 flex items-center justify-center z-30 backdrop-blur-[2px]">
          <div className="px-6 py-4 rounded-xl bg-[#121622] border border-sky-500/40 text-sky-200 font-medium shadow-2xl">
            Solte arquivos .STL, .OBJ ou .CHITUBOX aqui para importar na placa atual
          </div>
        </div>
      )}
    </>
  );
};
