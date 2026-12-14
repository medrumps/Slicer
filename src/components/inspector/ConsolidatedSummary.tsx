import React, { useState } from 'react';
import {
  Layers,
  Droplets,
  Clock,
  DollarSign,
  AlertTriangle,
  ChevronDown,
  PanelRightClose,
} from 'lucide-react';
import { PlateMetrics } from '../../types/slicer';
import { formatDuration } from '../../engine/metrics';

interface ConsolidatedSummaryProps {
  allMetrics: PlateMetrics[];
  activePlateId: string;
  totals: {
    totalVolumeMl: number;
    estimatedCost: number;
    salePrice?: number;
    estimatedTimeSec: number;
    modelCount: number;
  };
  onSelectPlate: (plateId: string) => void;
  onCollapsePanel: () => void;
  onOpenCosts?: () => void;
}

export const ConsolidatedSummary: React.FC<ConsolidatedSummaryProps> = ({
  allMetrics,
  activePlateId,
  totals,
  onSelectPlate,
  onCollapsePanel,
  onOpenCosts,
}) => {
  const [expanded, setExpanded] = useState(false);
  const anyOob = allMetrics.some((m) => m.outOfBounds);

  return (
    <div className="px-2.5 py-2 border-b border-slate-800 bg-[#111520]">
      <div className="flex items-center justify-between gap-1.5 mb-1.5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          title="Expandir/recolher detalhamento por placa"
          className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 hover:text-slate-200 transition cursor-pointer"
        >
          <Layers className="w-3 h-3 text-sky-400" />
          <span>
            {allMetrics.length} {allMetrics.length === 1 ? 'placa' : 'placas'} • {totals.modelCount}{' '}
            {totals.modelCount === 1 ? 'peça' : 'peças'}
          </span>
          {anyOob && <AlertTriangle className="w-3 h-3 text-rose-400" />}
          <ChevronDown
            className={`w-3 h-3 text-slate-500 transition-transform ${
              expanded ? 'rotate-180' : ''
            }`}
          />
        </button>

        <button
          type="button"
          onClick={onCollapsePanel}
          title="Recolher painel lateral (mais espaço para o 3D)"
          className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
        >
          <PanelRightClose className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <div className="px-2 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800">
          <div className="flex items-center gap-1 text-[9px] text-slate-400">
            <Droplets className="w-2.5 h-2.5 text-sky-400" /> Resina
          </div>
          <div className="text-xs font-bold text-white tabular-nums">
            {totals.totalVolumeMl.toFixed(1)} mL
          </div>
        </div>

        <div className="px-2 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800">
          <div className="flex items-center gap-1 text-[9px] text-slate-400">
            <Clock className="w-2.5 h-2.5 text-emerald-400" /> Tempo
          </div>
          <div className="text-xs font-bold text-white tabular-nums">
            {formatDuration(totals.estimatedTimeSec)}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenCosts}
          title={
            totals.salePrice != null
              ? `Produção: R$ ${totals.estimatedCost.toFixed(2)} • Venda: R$ ${totals.salePrice.toFixed(2)} (clique para abrir Calculadora de Custos)`
              : 'Abrir Calculadora de Custos e Venda'
          }
          className="px-2 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800/90 border border-slate-800 hover:border-lime-500/40 text-left transition cursor-pointer"
        >
          <div className="flex items-center gap-1 text-[9px] text-lime-300">
            <DollarSign className="w-2.5 h-2.5 text-lime-400" /> Venda
          </div>
          <div className="text-xs font-bold text-lime-200 tabular-nums">
            R$ {(totals.salePrice ?? totals.estimatedCost).toFixed(2)}
          </div>
        </button>
      </div>

      {/* Expandable Per-Plate breakdown */}
      {expanded && (
        <div className="mt-2 space-y-1 max-h-28 overflow-y-auto pr-0.5">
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
      )}
    </div>
  );
};
