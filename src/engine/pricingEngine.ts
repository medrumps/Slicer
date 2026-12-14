export interface PricingResinOption {
  id: string;
  label: string;
  pricePerLiter: number;
}

export const DEFAULT_PRICING_RESIN_OPTIONS: PricingResinOption[] = [
  { id: 'comum', label: 'Resina Comum', pricePerLiter: 220 },
  { id: 'cristalina', label: 'Resina Cristalina', pricePerLiter: 250 },
  { id: 'detal', label: 'Resina Detal', pricePerLiter: 420 },
];

export interface PricingConfig {
  /** Use printSettings.resinPricePerLiter or custom resinPricePerLiter */
  usePrinterResinPrice: boolean;
  resinPricePerLiter: number;
  kwhPrice: number;           // R$/kWh (sheet C16 = 1.00)
  machineWatts: number;       // W (sheet C17 = 75)
  failureRatePct: number;     // % (sheet C18 = 25)
  maintenanceRatePct: number; // % (sheet C19 = 15)
  modeling3dCost: number;     // R$ (sheet C21 = 0)
  paintingCost: number;       // R$ (sheet C22 = 0)
  otherAdminCost: number;     // R$ (sheet C23..C24 = 0)
  machineValue: number;       // R$ (sheet C28 = 0)
  paybackMonths: number;      // meses (sheet B28 = 24)
  hoursPerDay: number;        // h/dia (sheet B30 = 8)
  daysPerMonth: number;       // dias/mês (sheet C30 = 20)
  profitMarginPct: number;    // % (sheet C43 = 100)
}

export const DEFAULT_PRICING_CONFIG: PricingConfig = {
  usePrinterResinPrice: false,
  resinPricePerLiter: 250,
  kwhPrice: 1.0,
  machineWatts: 75,
  failureRatePct: 25,
  maintenanceRatePct: 15,
  modeling3dCost: 0,
  paintingCost: 0,
  otherAdminCost: 0,
  machineValue: 0,
  paybackMonths: 24,
  hoursPerDay: 8,
  daysPerMonth: 20,
  profitMarginPct: 100,
};

export interface PricingBreakdown {
  volumeMl: number;
  printHours: number;
  effectiveResinPricePerLiter: number;
  roiPerHour: number;
  materialCost: number;      // C34 = (price/1000) * volumeMl
  energyCost: number;        // C35 = (watts/1000) * hours * kwhPrice
  maintenanceCost: number;   // C36 = C34 * maintenanceRate
  failureCost: number;       // C37 = C34 * failureRate
  baseMaterialTotal: number; // B8  = SUM(C34:C37)
  roiCost: number;           // C40 = C31 * hours
  adminCost: number;         // C41 = SUM(C21:C24)
  productionTotal: number;   // B9  = B8 + C40 + C41
  salePrice: number;         // B10 = B9 + (B9 * profitMargin)
  netProfit: number;         // B11 = B10 - B9
}

const PRICING_STORAGE_KEY = 'resinflow_pricing_config_v1';

export function loadPricingConfig(): PricingConfig {
  try {
    const raw = localStorage.getItem(PRICING_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRICING_CONFIG };
    const parsed = JSON.parse(raw) as Partial<PricingConfig>;
    return { ...DEFAULT_PRICING_CONFIG, ...parsed };
  } catch {
    return { ...DEFAULT_PRICING_CONFIG };
  }
}

export function savePricingConfig(config: PricingConfig): void {
  try {
    localStorage.setItem(PRICING_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

/**
 * Exact 1:1 implementation of the user's Google Sheets "Custos" calculator formulas.
 */
export function calculatePricing(
  volumeMl: number,
  printTimeSec: number,
  config: PricingConfig,
  printerResinPricePerLiter?: number
): PricingBreakdown {
  const safeVol = Math.max(0, volumeMl);
  const printHours = Math.max(0, printTimeSec) / 3600;
  const effectiveResinPricePerLiter =
    config.usePrinterResinPrice && printerResinPricePerLiter != null
      ? Math.max(0, printerResinPricePerLiter)
      : Math.max(0, config.resinPricePerLiter);

  // C31: IFERROR(C28 / (B30 * C30 * B28), 0)
  const roiDenom = config.hoursPerDay * config.daysPerMonth * config.paybackMonths;
  const roiPerHour = roiDenom > 0 && config.machineValue > 0 ? config.machineValue / roiDenom : 0;

  // Production costs (C34..C37)
  const materialCost = (effectiveResinPricePerLiter / 1000) * safeVol;
  const energyCost = (config.machineWatts / 1000) * printHours * config.kwhPrice;
  const maintenanceCost = materialCost * (config.maintenanceRatePct / 100);
  const failureCost = materialCost * (config.failureRatePct / 100);

  // B8: SUM(C34:C37)
  const baseMaterialTotal = materialCost + energyCost + maintenanceCost + failureCost;

  // C40 & C41
  const roiCost = roiPerHour * printHours;
  const adminCost =
    Math.max(0, config.modeling3dCost) +
    Math.max(0, config.paintingCost) +
    Math.max(0, config.otherAdminCost);

  // B9: B8 + SUM(C40:C41)
  const productionTotal = baseMaterialTotal + roiCost + adminCost;

  // B10 & B11
  const salePrice = productionTotal * (1 + config.profitMarginPct / 100);
  const netProfit = salePrice - productionTotal;

  return {
    volumeMl: safeVol,
    printHours,
    effectiveResinPricePerLiter,
    roiPerHour,
    materialCost,
    energyCost,
    maintenanceCost,
    failureCost,
    baseMaterialTotal,
    roiCost,
    adminCost,
    productionTotal,
    salePrice,
    netProfit,
  };
}

export function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
