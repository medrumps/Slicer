import React, { useState } from 'react';
import {
  DollarSign,
  TrendingUp,
  Zap,
  Wrench,
  Briefcase,
  Clock,
  Droplets,
  RotateCcw,
  Copy,
  Check,
  Receipt,
  ImageDown,
  FileText,
  FlaskConical,
  Plus,
  Trash2,
} from 'lucide-react';
import { downloadQuoteCardPNG, openPrintableQuotePDF } from '../../engine/quoteExporter';
import {
  loadPrintLogs,
  loadResinBottles,
  PrintLogEntry,
  ResinBottle,
  savePrintLogs,
  saveResinBottles,
} from '../../engine/resinInventory';
import {
  calculatePricing,
  DEFAULT_PRICING_CONFIG,
  DEFAULT_PRICING_RESIN_OPTIONS,
  formatBRL,
  PricingConfig,
} from '../../engine/pricingEngine';
import { formatDuration } from '../../engine/metrics';
import { PlateMetrics } from '../../types/slicer';
import { CollapsibleSection } from './CollapsibleSection';

interface CostsTabProps {
  activeMetrics: PlateMetrics | undefined;
  totals: {
    totalVolumeMl: number;
    estimatedTimeSec: number;
    modelCount: number;
  };
  platesCount: number;
  printerResinPricePerLiter: number;
  pricingConfig: PricingConfig;
  onUpdatePricing: (patch: Partial<PricingConfig>) => void;
  onResetPricing: () => void;
}

export const CostsTab: React.FC<CostsTabProps> = ({
  activeMetrics,
  totals,
  platesCount,
  printerResinPricePerLiter,
  pricingConfig,
  onUpdatePricing,
  onResetPricing,
}) => {
  const [scope, setScope] = useState<'project' | 'plate'>('project');
  const [copiedQuote, setCopiedQuote] = useState(false);
  const [studioName, setStudioName] = useState<string>(() => {
    try {
      return localStorage.getItem('resinflow_studio_name') || 'ResinFlow 3D Studio';
    } catch {
      return 'ResinFlow 3D Studio';
    }
  });
  const [projectTitle, setProjectTitle] = useState<string>('Peça 3D em Resina');
  const [includeInternalPdf, setIncludeInternalPdf] = useState<boolean>(false);

  // Resin Inventory (Bottles) & Print Log
  const [bottles, setBottles] = useState<ResinBottle[]>(() => loadResinBottles());
  const [activeBottleId, setActiveBottleId] = useState<string>(() => loadResinBottles()[0]?.id ?? '');
  const [newBottleName, setNewBottleName] = useState<string>('');
  const [newBottleCap, setNewBottleCap] = useState<number>(1000);
  const [printLogs, setPrintLogs] = useState<PrintLogEntry[]>(() => loadPrintLogs());

  const activeBottle = bottles.find((b) => b.id === activeBottleId) ?? bottles[0];

  const handleAddBottle = () => {
    const trimmed = newBottleName.trim();
    if (!trimmed) return;
    const cap = Math.max(50, Number(newBottleCap) || 1000);
    const created: ResinBottle = {
      id: `bottle-${Date.now()}`,
      name: trimmed,
      capacityMl: cap,
      remainingMl: cap,
      pricePerLiter: result.effectiveResinPricePerLiter,
    };
    const next = [...bottles, created];
    setBottles(next);
    setActiveBottleId(created.id);
    setNewBottleName('');
    saveResinBottles(next);
  };

  const handleRegisterPrint = () => {
    if (!activeBottle) return;
    const usedMl = Math.max(0.1, Number(volumeMl.toFixed(1)));
    const nextBottles = bottles.map((b) =>
      b.id === activeBottle.id
        ? { ...b, remainingMl: Math.max(0, Number((b.remainingMl - usedMl).toFixed(1))) }
        : b
    );
    const entry: PrintLogEntry = {
      id: `log-${Date.now()}`,
      dateIso: new Date().toISOString(),
      projectTitle: projectTitle.trim() || getScopeLabel(),
      bottleName: activeBottle.name,
      volumeMl: usedMl,
      durationSec: printTimeSec,
      salePrice: result.salePrice,
      status: 'ok',
    };
    const nextLogs = [entry, ...printLogs].slice(0, 60);
    setBottles(nextBottles);
    setPrintLogs(nextLogs);
    saveResinBottles(nextBottles);
    savePrintLogs(nextLogs);
  };

  const handleToggleLogStatus = (logId: string) => {
    const nextLogs = printLogs.map((l) =>
      l.id === logId ? { ...l, status: l.status === 'ok' ? ('fail' as const) : ('ok' as const) } : l
    );
    setPrintLogs(nextLogs);
    savePrintLogs(nextLogs);
  };

  const handleDeleteLog = (logId: string) => {
    const nextLogs = printLogs.filter((l) => l.id !== logId);
    setPrintLogs(nextLogs);
    savePrintLogs(nextLogs);
  };

  const handleStudioNameChange = (val: string) => {
    setStudioName(val);
    try {
      localStorage.setItem('resinflow_studio_name', val);
    } catch {
      // ignore storage errors
    }
  };

  const getScopeLabel = () =>
    scope === 'plate' && activeMetrics
      ? activeMetrics.plateName
      : `Projeto Completo (${platesCount} ${platesCount === 1 ? 'placa' : 'placas'})`;

  const handleExportPNG = async () => {
    await downloadQuoteCardPNG({
      studioName,
      projectTitle,
      scopeLabel: getScopeLabel(),
      modelCount: scope === 'plate' && activeMetrics ? activeMetrics.modelCount : totals.modelCount,
      platesCount,
      printTimeSec,
      pricing: result,
      profitMarginPct: pricingConfig.profitMarginPct,
    });
  };

  const handleExportPDF = () => {
    openPrintableQuotePDF({
      studioName,
      projectTitle,
      scopeLabel: getScopeLabel(),
      modelCount: scope === 'plate' && activeMetrics ? activeMetrics.modelCount : totals.modelCount,
      platesCount,
      printTimeSec,
      pricing: result,
      profitMarginPct: pricingConfig.profitMarginPct,
      includeInternalBreakdown: includeInternalPdf,
    });
  };

  const volumeMl =
    scope === 'plate' && activeMetrics ? activeMetrics.totalVolumeMl : totals.totalVolumeMl;
  const printTimeSec =
    scope === 'plate' && activeMetrics ? activeMetrics.estimatedTimeSec : totals.estimatedTimeSec;

  const result = calculatePricing(
    volumeMl,
    printTimeSec,
    pricingConfig,
    printerResinPricePerLiter
  );

  const handleCopyQuote = async () => {
    const scopeLabel =
      scope === 'plate' && activeMetrics
        ? activeMetrics.plateName
        : `Projeto Completo (${platesCount} ${platesCount === 1 ? 'placa' : 'placas'})`;
    const text = [
      `📊 Orçamento ResinFlow — ${scopeLabel}`,
      `• Volume: ${result.volumeMl.toFixed(1)} mL | Tempo: ${formatDuration(printTimeSec)}`,
      `• Custo de Produção: ${formatBRL(result.productionTotal)}`,
      `• Valor de Venda (${pricingConfig.profitMarginPct}% margem): ${formatBRL(result.salePrice)}`,
      `• Lucro Líquido Estimado: ${formatBRL(result.netProfit)}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedQuote(true);
      setTimeout(() => setCopiedQuote(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Scope Switcher: Whole Project vs Active Plate */}
      <div className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-slate-900/80 border border-slate-800">
        <div className="grid grid-cols-2 gap-1 flex-1 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setScope('project')}
            className={`py-1 px-2 rounded transition cursor-pointer ${
              scope === 'project'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Projeto ({platesCount})
          </button>
          <button
            type="button"
            onClick={() => setScope('plate')}
            className={`py-1 px-2 rounded transition cursor-pointer truncate ${
              scope === 'plate'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {activeMetrics?.plateName ?? 'Placa Ativa'}
          </button>
        </div>
      </div>

      {/* Live Auto-Fed Print Inputs Strip */}
      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
        <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/70 border border-slate-800 flex items-center justify-between">
          <span className="text-slate-400 flex items-center gap-1">
            <Droplets className="w-3 h-3 text-sky-400" /> Volume
          </span>
          <span className="font-mono font-bold text-white">{volumeMl.toFixed(1)} mL</span>
        </div>
        <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/70 border border-slate-800 flex items-center justify-between">
          <span className="text-slate-400 flex items-center gap-1">
            <Clock className="w-3 h-3 text-emerald-400" /> Tempo
          </span>
          <span className="font-mono font-bold text-white">{formatDuration(printTimeSec)}</span>
        </div>
      </div>

      {/* RESULTADO Highlight Card */}
      <div className="p-3 rounded-xl bg-gradient-to-br from-emerald-500/15 via-slate-900/90 to-sky-500/10 border border-emerald-500/40 space-y-2.5 shadow-lg">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1">
            <DollarSign className="w-3.5 h-3.5" /> Resultado Financeiro
          </span>
          <button
            type="button"
            onClick={handleCopyQuote}
            title="Copiar resumo do orçamento para a área de transferência"
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-[10px] font-medium text-slate-200 cursor-pointer transition"
          >
            {copiedQuote ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" /> Copiado!
              </>
            ) : (
              <>
                <Copy className="w-3 h-3 text-sky-400" /> Copiar
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="p-2 rounded-lg bg-slate-950/70 border border-slate-800">
            <div className="text-[10px] text-slate-400">Valor de Produção</div>
            <div className="text-sm font-bold text-slate-100 font-mono">
              {formatBRL(result.productionTotal)}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-emerald-500/15 border border-emerald-400/40">
            <div className="text-[10px] text-emerald-300 font-semibold">Valor de Venda</div>
            <div className="text-base font-extrabold text-emerald-200 font-mono">
              {formatBRL(result.salePrice)}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-400/30 text-xs">
          <span className="text-amber-200 flex items-center gap-1.5 font-medium">
            <TrendingUp className="w-3.5 h-3.5 text-amber-400" /> Lucro Líquido Estimado
          </span>
          <span className="font-mono font-bold text-amber-200">
            {formatBRL(result.netProfit)}
          </span>
        </div>

        {/* Profit Margin Quick Slider */}
        <div className="pt-1">
          <div className="flex items-center justify-between text-[11px] mb-1">
            <span className="text-slate-300 font-medium">Porcentagem de Lucro</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={0}
                max={1000}
                step={5}
                value={pricingConfig.profitMarginPct}
                onChange={(e) =>
                  onUpdatePricing({ profitMarginPct: Math.max(0, Number(e.target.value)) })
                }
                className="w-16 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-right text-xs font-mono font-bold text-emerald-300"
              />
              <span className="text-slate-400 text-[11px]">%</span>
            </div>
          </div>
          <input
            type="range"
            min={0}
            max={400}
            step={5}
            value={Math.min(400, pricingConfig.profitMarginPct)}
            onChange={(e) => onUpdatePricing({ profitMarginPct: Number(e.target.value) })}
            className="w-full accent-emerald-400"
          />
        </div>

        {/* Export Quote Actions (WhatsApp PNG Card & Printable PDF) */}
        <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              value={studioName}
              onChange={(e) => handleStudioNameChange(e.target.value)}
              placeholder="Nome do Estúdio"
              title="Seu nome ou estúdio (salvo automaticamente)"
              className="px-2 py-1 rounded bg-slate-950/90 border border-slate-700 text-[10px] text-slate-200 placeholder-slate-500"
            />
            <input
              type="text"
              value={projectTitle}
              onChange={(e) => setProjectTitle(e.target.value)}
              placeholder="Nome do Projeto"
              title="Título do projeto exibido no orçamento"
              className="px-2 py-1 rounded bg-slate-950/90 border border-slate-700 text-[10px] text-slate-200 placeholder-slate-500"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={handleExportPNG}
              title="Baixar Card PNG (900x1120) com foto 3D da peça e preço final pronto para WhatsApp"
              className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-[11px] font-semibold text-emerald-200 cursor-pointer transition"
            >
              <ImageDown className="w-3.5 h-3.5" /> Card WhatsApp
            </button>
            <button
              type="button"
              onClick={handleExportPDF}
              title="Abrir orçamento A4 formatado para salvar em PDF ou imprimir"
              className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-[11px] font-semibold text-sky-200 cursor-pointer transition"
            >
              <FileText className="w-3.5 h-3.5" /> Gerar PDF
            </button>
          </div>
          <label className="flex items-center gap-1.5 text-[10px] text-slate-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeInternalPdf}
              onChange={(e) => setIncludeInternalPdf(e.target.checked)}
              className="accent-sky-400"
            />
            Incluir detalhamento interno de custos e margem no PDF
          </label>
        </div>
      </div>

      {/* 1. Breakdown (Detalhamento dos Custos) */}
      <CollapsibleSection
        title="Detalhamento dos Custos"
        icon={<Receipt className="w-3.5 h-3.5" />}
        badge={formatBRL(result.productionTotal)}
        defaultOpen={true}
        accent="sky"
      >
        <div className="space-y-1 text-[11px] text-slate-300">
          <div className="flex justify-between">
            <span className="text-slate-400">
              Custo material ({formatBRL(result.effectiveResinPricePerLiter)}/L):
            </span>
            <span className="font-mono">{formatBRL(result.materialCost)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">
              Custo energia ({pricingConfig.machineWatts}W • {formatBRL(pricingConfig.kwhPrice)}/kWh):
            </span>
            <span className="font-mono">{formatBRL(result.energyCost)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">
              Manutenção ({pricingConfig.maintenanceRatePct}%):
            </span>
            <span className="font-mono">{formatBRL(result.maintenanceCost)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">
              Média de falhas ({pricingConfig.failureRatePct}%):
            </span>
            <span className="font-mono">{formatBRL(result.failureCost)}</span>
          </div>
          <div className="flex justify-between pt-1 border-t border-slate-800/80 font-semibold text-slate-200">
            <span>Subtotal Custo Material:</span>
            <span className="font-mono text-sky-300">{formatBRL(result.baseMaterialTotal)}</span>
          </div>
          <div className="flex justify-between pt-1">
            <span className="text-slate-400">
              Retorno da máquina ({formatBRL(result.roiPerHour)}/h):
            </span>
            <span className="font-mono">{formatBRL(result.roiCost)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Administrativos (3D / Pintura / Outros):</span>
            <span className="font-mono">{formatBRL(result.adminCost)}</span>
          </div>
        </div>
      </CollapsibleSection>

      {/* 2. Despesas de Produção */}
      <CollapsibleSection
        title="Despesas de Produção"
        icon={<Zap className="w-3.5 h-3.5" />}
        badge={`R$${result.effectiveResinPricePerLiter}/L • ${pricingConfig.failureRatePct}%`}
        defaultOpen={false}
        accent="emerald"
      >
        <div>
          <label className="text-[10px] text-slate-400 block mb-1">
            Tipo / Valor do Litro da Resina (R$/L)
          </label>
          <div className="grid grid-cols-3 gap-1 mb-1.5">
            {DEFAULT_PRICING_RESIN_OPTIONS.map((opt) => {
              const active =
                !pricingConfig.usePrinterResinPrice &&
                pricingConfig.resinPricePerLiter === opt.pricePerLiter;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onUpdatePricing({
                      usePrinterResinPrice: false,
                      resinPricePerLiter: opt.pricePerLiter,
                    })
                  }
                  className={`py-1 px-1 rounded text-[10px] font-medium border transition cursor-pointer ${
                    active
                      ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label.replace('Resina ', '')} ({opt.pricePerLiter})
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={10}
              max={2000}
              step={5}
              disabled={pricingConfig.usePrinterResinPrice}
              value={result.effectiveResinPricePerLiter}
              onChange={(e) =>
                onUpdatePricing({
                  usePrinterResinPrice: false,
                  resinPricePerLiter: Math.max(0, Number(e.target.value)),
                })
              }
              className="flex-1 px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100 disabled:opacity-50"
            />
            <label className="flex items-center gap-1 text-[10px] text-slate-400 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={pricingConfig.usePrinterResinPrice}
                onChange={(e) => onUpdatePricing({ usePrinterResinPrice: e.target.checked })}
                className="accent-sky-400"
              />
              Usar aba Impr.
            </label>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Preço por kWh (R$)</label>
            <input
              type="number"
              min={0}
              max={10}
              step={0.05}
              value={pricingConfig.kwhPrice}
              onChange={(e) => onUpdatePricing({ kwhPrice: Math.max(0, Number(e.target.value)) })}
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Consumo Máquina (W)</label>
            <input
              type="number"
              min={0}
              max={1000}
              step={5}
              value={pricingConfig.machineWatts}
              onChange={(e) =>
                onUpdatePricing({ machineWatts: Math.max(0, Number(e.target.value)) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Média de Falhas (%)</label>
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={pricingConfig.failureRatePct}
              onChange={(e) =>
                onUpdatePricing({ failureRatePct: Math.max(0, Number(e.target.value)) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Taxa Manutenção (%)</label>
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={pricingConfig.maintenanceRatePct}
              onChange={(e) =>
                onUpdatePricing({ maintenanceRatePct: Math.max(0, Number(e.target.value)) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
        </div>
      </CollapsibleSection>

      {/* 3. Custos Administrativos */}
      <CollapsibleSection
        title="Custos Administrativos"
        icon={<Briefcase className="w-3.5 h-3.5" />}
        badge={formatBRL(result.adminCost)}
        defaultOpen={false}
        accent="violet"
      >
        <div className="grid grid-cols-3 gap-1.5">
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Modelagem 3D</label>
            <input
              type="number"
              min={0}
              step={5}
              value={pricingConfig.modeling3dCost}
              onChange={(e) =>
                onUpdatePricing({ modeling3dCost: Math.max(0, Number(e.target.value)) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Pintura (R$)</label>
            <input
              type="number"
              min={0}
              step={5}
              value={pricingConfig.paintingCost}
              onChange={(e) =>
                onUpdatePricing({ paintingCost: Math.max(0, Number(e.target.value)) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Outros (R$)</label>
            <input
              type="number"
              min={0}
              step={5}
              value={pricingConfig.otherAdminCost}
              onChange={(e) =>
                onUpdatePricing({ otherAdminCost: Math.max(0, Number(e.target.value)) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
        </div>
      </CollapsibleSection>

      {/* 4. Retorno de Investimento (Máquina) */}
      <CollapsibleSection
        title="Retorno de Investimento (ROI)"
        icon={<Wrench className="w-3.5 h-3.5" />}
        badge={`${formatBRL(result.roiPerHour)}/h`}
        defaultOpen={false}
        accent="amber"
      >
        <p className="text-[10px] text-slate-400 leading-relaxed">
          Em quanto tempo você quer pagar a impressora? O valor/hora é somado automaticamente ao
          custo de produção.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Valor da Máquina (R$)</label>
            <input
              type="number"
              min={0}
              step={100}
              value={pricingConfig.machineValue}
              onChange={(e) =>
                onUpdatePricing({ machineValue: Math.max(0, Number(e.target.value)) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Prazo (meses)</label>
            <input
              type="number"
              min={1}
              max={120}
              step={1}
              value={pricingConfig.paybackMonths}
              onChange={(e) =>
                onUpdatePricing({ paybackMonths: Math.max(1, Number(e.target.value)) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Horas / dia</label>
            <input
              type="number"
              min={1}
              max={24}
              step={1}
              value={pricingConfig.hoursPerDay}
              onChange={(e) =>
                onUpdatePricing({ hoursPerDay: Math.max(1, Number(e.target.value)) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-0.5">Dias / mês</label>
            <input
              type="number"
              min={1}
              max={31}
              step={1}
              value={pricingConfig.daysPerMonth}
              onChange={(e) =>
                onUpdatePricing({ daysPerMonth: Math.max(1, Number(e.target.value)) })
              }
              className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
            />
          </div>
        </div>
        <div className="flex justify-between text-[11px] pt-1 border-t border-slate-800/80 text-amber-200">
          <span>Valor adicionado por hora:</span>
          <span className="font-mono font-bold">{formatBRL(result.roiPerHour)}/h</span>
        </div>
      </CollapsibleSection>

      {/* 6. Estoque de Resina (Garrafas mL) & Diário de Impressões */}
      <CollapsibleSection
        title="Estoque de Resina & Diário"
        icon={<FlaskConical className="w-3.5 h-3.5" />}
        badge={activeBottle ? `${Math.round(activeBottle.remainingMl)} mL` : '0 mL'}
        defaultOpen={false}
        accent="emerald"
      >
        <div className="space-y-2.5 text-[11px]">
          {/* Active bottle selector & remaining level bar */}
          {activeBottle && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <select
                  value={activeBottle.id}
                  onChange={(e) => setActiveBottleId(e.target.value)}
                  className="flex-1 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-100"
                >
                  {bottles.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.remainingMl.toFixed(0)}/{b.capacityMl} mL)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const next = bottles.map((b) =>
                      b.id === activeBottle.id ? { ...b, remainingMl: b.capacityMl } : b
                    );
                    setBottles(next);
                    saveResinBottles(next);
                  }}
                  title="Repor garrafa para 100%"
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 cursor-pointer"
                >
                  Repor
                </button>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden border border-slate-800">
                <div
                  className={`h-full transition-all ${
                    activeBottle.remainingMl < 150 ? 'bg-rose-500' : 'bg-emerald-400'
                  }`}
                  style={{
                    width: `${Math.max(
                      0,
                      Math.min(100, (activeBottle.remainingMl / Math.max(1, activeBottle.capacityMl)) * 100)
                    )}%`,
                  }}
                />
              </div>
              <div className="flex justify-between text-[10px] text-slate-400">
                <span>
                  Restante:{' '}
                  <strong
                    className={
                      activeBottle.remainingMl < 150 ? 'text-rose-400' : 'text-emerald-300'
                    }
                  >
                    {activeBottle.remainingMl.toFixed(1)} mL
                  </strong>{' '}
                  / {activeBottle.capacityMl} mL
                </span>
                {activeBottle.remainingMl < volumeMl && (
                  <span className="text-rose-400 font-semibold">⚠ Insuficiente p/ peça!</span>
                )}
              </div>
              <button
                type="button"
                onClick={handleRegisterPrint}
                className="w-full py-1.5 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 font-semibold text-[11px] cursor-pointer transition"
              >
                Registrar Impressão (-{volumeMl.toFixed(1)} mL da Garrafa)
              </button>
            </div>
          )}

          {/* Add new bottle */}
          <div className="pt-2 border-t border-slate-800/80 flex gap-1">
            <input
              type="text"
              value={newBottleName}
              onChange={(e) => setNewBottleName(e.target.value)}
              placeholder="Nova garrafa (ex: Elegoo Cinza)"
              className="flex-1 min-w-0 px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-200"
            />
            <input
              type="number"
              min={50}
              step={100}
              value={newBottleCap}
              onChange={(e) => setNewBottleCap(Number(e.target.value))}
              className="w-14 px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-[10px] font-mono text-slate-200 text-right"
              title="Capacidade da garrafa (mL)"
            />
            <button
              type="button"
              onClick={handleAddBottle}
              title="Adicionar garrafa ao estoque"
              className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Print Log History */}
          {printLogs.length > 0 && (
            <div className="pt-2 border-t border-slate-800/80 space-y-1 max-h-36 overflow-y-auto pr-0.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Diário de Impressões ({printLogs.length})
              </div>
              {printLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between gap-1.5 px-2 py-1 rounded bg-slate-950/70 border border-slate-800 text-[10px]"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-200 truncate">{log.projectTitle}</div>
                    <div className="text-slate-500">
                      {new Date(log.dateIso).toLocaleDateString('pt-BR')} • {log.volumeMl} mL •{' '}
                      {formatBRL(log.salePrice)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleLogStatus(log.id)}
                      title="Alternar Sucesso / Falha"
                      className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${
                        log.status === 'ok'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {log.status === 'ok' ? 'OK' : 'Falha'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteLog(log.id)}
                      title="Remover registro"
                      className="p-0.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </CollapsibleSection>

      {/* Footer Reset */}
      <div className="flex items-center justify-between pt-1 text-[10px] text-slate-500">
        <span>✓ Parâmetros salvos automaticamente</span>
        <button
          type="button"
          onClick={() => {
            onResetPricing();
          }}
          title={`Restaurar padrões da planilha (R$${DEFAULT_PRICING_CONFIG.resinPricePerLiter}/L, 25% falhas, 15% manut., 100% lucro)`}
          className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" /> Restaurar Padrão
        </button>
      </div>
    </div>
  );
};
