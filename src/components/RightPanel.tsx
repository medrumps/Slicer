import React, { useMemo, useState } from 'react';
import { Sparkles, CircleDashed, Box, Printer } from 'lucide-react';
import { useSlicerStore } from '../store/useSlicerStore';
import { calculatePlateMetrics } from '../engine/metrics';
import { ConsolidatedSummary } from './inspector/ConsolidatedSummary';
import { SupportsTab } from './inspector/SupportsTab';
import { HollowTab } from './inspector/HollowTab';
import { ModelTab } from './inspector/ModelTab';
import { PrinterTab } from './inspector/PrinterTab';

type InspectorTab = 'supports' | 'hollow' | 'model' | 'printer';

export const RightPanel: React.FC = () => {
  const [tab, setTab] = useState<InspectorTab>('supports');

  const printer = useSlicerStore((s) => s.printer);
  const printSettings = useSlicerStore((s) => s.printSettings);
  const plates = useSlicerStore((s) => s.plates);
  const activePlateId = useSlicerStore((s) => s.activePlateId);
  const selectedModelId = useSlicerStore((s) => s.selectedModelId);
  const setActivePlate = useSlicerStore((s) => s.setActivePlate);

  const activePlate = plates.find((p) => p.id === activePlateId) ?? plates[0];
  const selectedModel =
    activePlate?.models.find((m) => m.id === selectedModelId) ??
    plates.flatMap((p) => p.models).find((m) => m.id === selectedModelId) ??
    null;

  const allMetrics = useMemo(
    () => plates.map((p) => calculatePlateMetrics(p, printSettings, printer)),
    [plates, printSettings, printer]
  );

  const totals = useMemo(
    () =>
      allMetrics.reduce(
        (acc, m) => ({
          totalVolumeMl: acc.totalVolumeMl + m.totalVolumeMl,
          estimatedCost: acc.estimatedCost + m.estimatedCost,
          estimatedTimeSec: acc.estimatedTimeSec + m.estimatedTimeSec,
          modelCount: acc.modelCount + m.modelCount,
        }),
        { totalVolumeMl: 0, estimatedCost: 0, estimatedTimeSec: 0, modelCount: 0 }
      ),
    [allMetrics]
  );

  const activeMetrics = allMetrics.find((m) => m.plateId === activePlateId);

  return (
    <aside className="w-[340px] bg-[#141824] border-l border-slate-800/90 flex flex-col h-full shrink-0 z-10 overflow-hidden">
      <ConsolidatedSummary
        allMetrics={allMetrics}
        activePlateId={activePlateId}
        totals={totals}
        onSelectPlate={setActivePlate}
      />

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
      <div className="flex-1 overflow-y-auto p-3 pb-20 space-y-4">
        {tab === 'supports' && (
          <SupportsTab activePlate={activePlate} selectedModel={selectedModel} />
        )}
        {tab === 'hollow' && <HollowTab selectedModel={selectedModel} />}
        {tab === 'model' && (
          <ModelTab selectedModel={selectedModel} totalModelCount={totals.modelCount} />
        )}
        {tab === 'printer' && <PrinterTab activeMetrics={activeMetrics} />}
      </div>
    </aside>
  );
};
