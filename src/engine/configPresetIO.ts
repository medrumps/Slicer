import {
  PrinterProfile,
  PrintSettings,
  ResinProfile,
  SupportSettings,
  saveCustomPrinters,
  saveCustomResins,
  saveSupportSettings,
} from '../types/slicer';
import { PricingConfig, loadPricingConfig, savePricingConfig } from './pricingEngine';

export interface ClassroomConfigBundle {
  format: 'resinflow-config';
  version: 1;
  exportedAt: string;
  label?: string;
  printer: PrinterProfile;
  customPrinters: PrinterProfile[];
  activeResinId: string;
  customResins: ResinProfile[];
  printSettings: PrintSettings;
  supportSettings: SupportSettings;
  pricingConfig: PricingConfig;
}

/**
 * Exports all calibrated printer, resin, support, and pricing settings as a lightweight `.json`
 * file so teachers/studios can share their exact setup with students in 1 click!
 */
export function exportClassroomConfigJSON(payload: {
  printer: PrinterProfile;
  customPrinters: PrinterProfile[];
  activeResinId: string;
  customResins: ResinProfile[];
  printSettings: PrintSettings;
  supportSettings: SupportSettings;
}): void {
  const bundle: ClassroomConfigBundle = {
    format: 'resinflow-config',
    version: 1,
    exportedAt: new Date().toISOString(),
    label: `${payload.printer.name} — Perfil Calibrado`,
    ...payload,
    pricingConfig: loadPricingConfig(),
  };

  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `resinflow_config_${payload.printer.name.replace(/\s+/g, '_').toLowerCase()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Parses and persists a `.json` classroom/studio config bundle into localStorage,
 * returning the hydrated settings to apply to the Zustand store.
 */
export async function importClassroomConfigJSON(file: File): Promise<ClassroomConfigBundle> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<ClassroomConfigBundle>;
  if (parsed.format !== 'resinflow-config' || !parsed.printer || !parsed.printSettings) {
    throw new Error('Arquivo inválido: selecione um arquivo .json exportado pelo ResinFlow.');
  }

  if (Array.isArray(parsed.customPrinters)) saveCustomPrinters(parsed.customPrinters);
  if (Array.isArray(parsed.customResins)) saveCustomResins(parsed.customResins);
  if (parsed.supportSettings) saveSupportSettings(parsed.supportSettings);
  if (parsed.pricingConfig) savePricingConfig(parsed.pricingConfig);

  return parsed as ClassroomConfigBundle;
}
