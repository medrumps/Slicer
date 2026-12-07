import React from 'react';
import { CircleDashed, CircleDot, Eye, RotateCcw } from 'lucide-react';
import { useSlicerStore } from '../../store/useSlicerStore';
import { ModelInstance } from '../../types/slicer';

interface HollowTabProps {
  selectedModel: ModelInstance | null;
}

export const HollowTab: React.FC<HollowTabProps> = ({ selectedModel }) => {
  const activeTool = useSlicerStore((s) => s.activeTool);
  const xrayMode = useSlicerStore((s) => s.xrayMode);
  const clippingPercent = useSlicerStore((s) => s.clippingPercent);
  const hollowWallMm = useSlicerStore((s) => s.hollowWallMm);
  const hollowQuality = useSlicerStore((s) => s.hollowQuality);
  const drainHoleDiameterMm = useSlicerStore((s) => s.drainHoleDiameterMm);

  const setActiveTool = useSlicerStore((s) => s.setActiveTool);
  const toggleXrayMode = useSlicerStore((s) => s.toggleXrayMode);
  const setClippingPercent = useSlicerStore((s) => s.setClippingPercent);
  const setHollowParams = useSlicerStore((s) => s.setHollowParams);
  const hollowSelectedModel = useSlicerStore((s) => s.hollowSelectedModel);
  const restoreSelectedModelSolid = useSlicerStore((s) => s.restoreSelectedModelSolid);
  const clearDrainHolesSelectedModel = useSlicerStore((s) => s.clearDrainHolesSelectedModel);

  if (!selectedModel) {
    return (
      <div className="text-center py-8 text-xs text-slate-500">
        Selecione um modelo no viewport 3D para vazar e adicionar furos de drenagem.
      </div>
    );
  }

  const scaleVolFactor = Math.abs(
    selectedModel.scale[0] * selectedModel.scale[1] * selectedModel.scale[2]
  );

  return (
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

      {/* Wall Thickness & Quality */}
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
              {((selectedModel.originalVolumeMm3 * scaleVolFactor) / 1000).toFixed(2)} mL
            </span>
          </div>
          <div className="flex justify-between">
            <span>Volume vazado atual:</span>
            <span className="font-mono text-violet-200">
              {((selectedModel.baseVolumeMm3 * scaleVolFactor) / 1000).toFixed(2)} mL
            </span>
          </div>
          <div className="flex justify-between font-semibold text-emerald-300">
            <span>Resina economizada:</span>
            <span className="font-mono">
              -{((selectedModel.hollow.savedVolumeMm3 * scaleVolFactor) / 1000).toFixed(2)} mL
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
            <span className="text-slate-200 font-mono">Ø {drainHoleDiameterMm.toFixed(1)} mm</span>
          </div>
          <input
            type="range"
            min={2.0}
            max={7.0}
            step={0.5}
            value={drainHoleDiameterMm}
            onChange={(e) => setHollowParams({ drainHoleDiameterMm: Number(e.target.value) })}
            className="w-full accent-amber-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => setActiveTool(activeTool === 'add-hole' ? 'select' : 'add-hole')}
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
  );
};
