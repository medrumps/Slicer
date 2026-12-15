export interface ResinBottle {
  id: string;
  name: string;
  capacityMl: number;
  remainingMl: number;
  pricePerLiter: number;
}

export interface PrintLogEntry {
  id: string;
  dateIso: string;
  projectTitle: string;
  bottleName: string;
  volumeMl: number;
  durationSec: number;
  salePrice: number;
  status: 'ok' | 'fail';
}

const BOTTLES_KEY = 'resinflow_resin_bottles_v1';
const LOGS_KEY = 'resinflow_print_logs_v1';

const DEFAULT_BOTTLES: ResinBottle[] = [
  {
    id: 'bottle-acqua-art',
    name: 'Acqua Art (Padrão)',
    capacityMl: 1000,
    remainingMl: 1000,
    pricePerLiter: 185,
  },
];

export function loadResinBottles(): ResinBottle[] {
  try {
    const raw = localStorage.getItem(BOTTLES_KEY);
    if (!raw) return DEFAULT_BOTTLES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_BOTTLES;
  } catch {
    return DEFAULT_BOTTLES;
  }
}

export function saveResinBottles(bottles: ResinBottle[]): void {
  try {
    localStorage.setItem(BOTTLES_KEY, JSON.stringify(bottles));
  } catch {
    // ignore storage quota errors
  }
}

export function loadPrintLogs(): PrintLogEntry[] {
  try {
    const raw = localStorage.getItem(LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePrintLogs(logs: PrintLogEntry[]): void {
  try {
    localStorage.setItem(LOGS_KEY, JSON.stringify(logs.slice(0, 60)));
  } catch {
    // ignore storage quota errors
  }
}
