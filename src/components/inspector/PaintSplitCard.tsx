import React, { useMemo, useState } from 'react';
import { Paintbrush, Combine, Scissors } from 'lucide-react';
import { useSlicerStore } from '../../store/useSlicerStore';
import { getRegionSummaries, REGION_PALETTE } from '../../engine/paintSplitEngine';
import { ModelInstance } from '../../types/slicer';

interface PaintSplitCardProps {
  selectedModel: ModelInstance;
}

export const PaintSplitCard: React.FC<PaintSplitCardProps> = ({ selectedModel }) => {
  const [paintSplitNewPlates, setPaintSplitNewPlates] = useState(true);

  const activeTool = useSlicerStore((s) => s.activeTool);
  const paintBrushRadiusMm = useSlicerStore((s) => s.paintBrushRadiusMm);
  const paintActiveRegion = useSlicerStore((s) => s.paintActiveRegion);
  const paintAutoCount = useSlicerStore((s) => s.paintAutoCount);
  const selectedPaintRegions = useSlicerStore((s) => s.selectedPaintRegions);
  const paintVersion = useSlicerStore((s) => s.paintVersion);

  const setActiveTool = useSlicerStore((s) => s.setActiveTool);
  const setPaintParams = useSlicerStore((s) => s.setPaintParams);
  const toggleSelectPaintRegion = useSlicerStore((s) => s.toggleSelectPaintRegion);
  const autoPaintSelectedModel = useSlicerStore((s) => s.autoPaintSelectedModel);
  const mergeSelectedPaintRegions = useSlicerStore((s) => s.mergeSelectedPaintRegions);
  const splitPaintedSelectedModel = useSlicerStore((s) => s.splitPaintedSelectedModel);
  const clearPaintSelectedModel = useSlicerStore((s) => s.clearPaintSelectedModel);

  const paintedRegions = useMemo(
    () => getRegionSummaries(selectedModel.id),
    [selectedModel.id, paintVersion]
  );

  return (
    <div className="p-2.5 rounded-lg bg-slate-900/75 border border-fuchsia-500/30 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-fuchsia-200 flex items-center gap-1.5">
          <Paintbrush className="w-3.5 h-3.5 text-fuchsia-400" /> Pintar & Dividir Partes
        </span>
        <button
          onClick={() => setActiveTool(activeTool === 'paint-split' ? 'select' : 'paint-split')}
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
          <span className="text-slate-200 font-mono">{paintBrushRadiusMm.toFixed(0)} mm</span>
        </div>
        <input
          type="range"
          min={2}
          max={18}
          step={1}
          value={paintBrushRadiusMm}
          onChange={(e) => setPaintParams({ paintBrushRadiusMm: Number(e.target.value) })}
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
            <span className="text-[10px] text-slate-500">Clique p/ selecionar e unificar</span>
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
                  <span className="text-[10px] text-slate-400">{Math.round(reg.percent)}%</span>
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
  );
};
