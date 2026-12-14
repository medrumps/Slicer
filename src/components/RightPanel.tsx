import React, { useMemo, useState } from 'react';
import {
  Sparkles,
  CircleDashed,
  Box,
  Printer,
  PanelRightOpen,
  DollarSign,
} from 'lucide-react';
import { useSlicerStore } from '../store/useSlicerStore';
import { calculatePlateMetrics } from '../engine/metrics';
import {
  calculatePricing,
  DEFAULT_PRICING_CONFIG,
  loadPricingConfig,
  PricingConfig,
  savePricingConfig,
} from '../engine/pricingEngine';
import { ConsolidatedSummary } from './inspector/ConsolidatedSummary';
import { SupportsTab } from './inspector/SupportsTab';
import { HollowTab } from './inspector/HollowTab';
import { ModelTab } from './inspector/ModelTab';
import { PrinterTab } from './inspector/PrinterTab';
import { CostsTab } from './inspector/CostsTab';

type InspectorTab = 'supports' | 'hollow' | 'model' | 'printer' | 'costs';

const TABS: {
  id: InspectorTab;
  label: string;
  activeBorder: string;
  activeText: string;
  icon: React.ReactNode;
}[] = [
  {
    id: 'supports',
    label: 'Suportes',
    activeBorder: 'border-emerald-400 bg-emerald-500/5',
    activeText: 'text-emerald-300',
    icon: <Sparkles className="w-3.5 h-3.5" />,
  },
  {
    id: 'hollow',
    label: 'Vazar',
    activeBorder: 'border-violet-400 bg-violet-500/5',
    activeText: 'text-violet-300',
    icon: <CircleDashed className="w-3.5 h-3.5" />,
  },
  {
    id: 'model',
    label: 'Modelo',
    activeBorder: 'border-sky-400 bg-sky-500/5',
    activeText: 'text-sky-300',
    icon: <Box className="w-3.5 h-3.5" />,
  },
  {
    id: 'printer',
    label: 'Impr.',
    activeBorder: 'border-amber-400 bg-amber-500/5',
    activeText: 'text-amber-300',
    icon: <Printer className="w-3.5 h-3.5" />,
  },
  {
    id: 'costs',
    label: 'Custos',
    activeBorder: 'border-lime-400 bg-lime-500/5',
    activeText: 'text-lime-300',
    icon: <DollarSign className="w-3.5 h-3.5" />,
  },
];

export const RightPanel: React.FC = () => {
  const [tab, setTab] = useState<InspectorTab>('supports');
  const [collapsed, setCollapsed] = useState(false);
  const [pricingConfig, setPricingConfig] = useState<PricingConfig>(() => loadPricingConfig());

  const handleUpdatePricing = (patch: Partial<PricingConfig>) => {
    setPricingConfig((prev) => {
      const next = { ...prev, ...patch };
      savePricingConfig(next);
      return next;
    });
  };

  const handleResetPricing = () => {
    const fresh = { ...DEFAULT_PRICING_CONFIG };
    savePricingConfig(fresh);
    setPricingConfig(fresh);
  };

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

  const projectPricing = useMemo(
    () =>
      calculatePricing(
        totals.totalVolumeMl,
        totals.estimatedTimeSec,
        pricingConfig,
        printSettings.resinPricePerLiter
      ),
    [totals.totalVolumeMl, totals.estimatedTimeSec, pricingConfig, printSettings.resinPricePerLiter]
  );

  if (collapsed) {
    return (
      <aside className="w-12 bg-[#141824] border-l border-slate-800/90 flex flex-col items-center py-2.5 gap-2 shrink-0 z-10">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Expandir painel lateral"
          className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-sky-300 hover:text-white transition cursor-pointer"
        >
          <PanelRightOpen className="w-4 h-4" />
        </button>

        <div className="w-6 h-px bg-slate-800 my-0.5" />

        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setCollapsed(false);
            }}
            title={t.label}
            className={`w-9 py-2 rounded-lg flex flex-col items-center gap-0.5 text-[9px] font-medium transition cursor-pointer ${
              tab === t.id
                ? `bg-slate-800 ${t.activeText}`
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            {t.icon}
            <span>{t.label.slice(0, 4)}</span>
          </button>
        ))}
      </aside>
    );
  }

  return (
    <aside className="w-[332px] bg-[#141824] border-l border-slate-800/90 flex flex-col h-full shrink-0 z-10 overflow-hidden">
      <ConsolidatedSummary
        allMetrics={allMetrics}
        activePlateId={activePlateId}
        totals={{
          ...totals,
          estimatedCost: projectPricing.productionTotal,
          salePrice: projectPricing.salePrice,
        }}
        onSelectPlate={setActivePlate}
        onCollapsePanel={() => setCollapsed(true)}
        onOpenCosts={() => setTab('costs')}
      />

      {/* Inspector Tabs */}
      <div className="grid grid-cols-5 border-b border-slate-800 bg-[#121622] text-[10px] font-medium">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`py-2 flex flex-col items-center justify-center gap-0.5 border-b-2 transition cursor-pointer ${
              tab === t.id
                ? `${t.activeBorder} ${t.activeText}`
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-2.5 pb-16 space-y-2.5">
        {tab === 'supports' && (
          <SupportsTab activePlate={activePlate} selectedModel={selectedModel} />
        )}
        {tab === 'hollow' && <HollowTab selectedModel={selectedModel} />}
        {tab === 'model' && (
          <ModelTab selectedModel={selectedModel} totalModelCount={totals.modelCount} />
        )}
        {tab === 'printer' && <PrinterTab activeMetrics={activeMetrics} />}
        {tab === 'costs' && (
          <CostsTab
            activeMetrics={activeMetrics}
            totals={totals}
            platesCount={plates.length}
            printerResinPricePerLiter={printSettings.resinPricePerLiter}
            pricingConfig={pricingConfig}
            onUpdatePricing={handleUpdatePricing}
            onResetPricing={handleResetPricing}
          />
        )}
      </div>
    </aside>
  );
};
