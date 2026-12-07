import React from 'react';
import { Layers, Droplets, Clock, DollarSign, AlertTriangle } from 'lucide-react';
import { PlateMetrics } from '../../types/slicer';
import { formatDuration } from '../../engine/metrics';

interface ConsolidatedSummaryProps {
  allMetrics: PlateMetrics[];
  activePlateId: string;
  totals: {
    totalVolumeMl: number;
    estimatedCost: number;
    estimatedTimeSec: number;
    modelCount: number;
  };
  onSelectPlate: (plateId: string) => void;
}

export const ConsolidatedSummary: React.FC<ConsolidatedSummaryProps> = ({
  allMetrics,
  activePlateId,
  totals,
  onSelectPlate,
}) => {
  return (
    <div className="p-3 border-b border-slate-800 bg-[#111520]">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-sky-400" />
          Total Consolidado ({allMetrics.length} {allMetrics.length === 1 ? 'placa' : 'placas'})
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
          <div className="text-sm font-bold text-white">R$ {totals.estimatedCost.toFixed(2)}</div>
        </div>
      </div>

      {/* Per-Plate mini breakdown */}
      <div className="mt-2 space-y-1 max-h-24 overflow-y-auto pr-0.5">
        {allMetrics.map((pm) => {
          const isCurr = pm.plateId === activePlateId;
          return (
            <button
              key={pm.plateId}
              onClick={() => onSelectPlate(pm.plateId)}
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
  );
};
