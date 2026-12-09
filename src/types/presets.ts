import { PrinterProfile, PrintSettings } from './slicer';

export interface ResinProfile {
  id: string;
  name: string;
  brand?: string;
  description: string;
  colorHex: string;
  isCustom?: boolean;
  settings: PrintSettings;
}

export const BUILTIN_PRINTER_PRESETS: PrinterProfile[] = [
  // --- Creality ---
  {
    id: 'creality-ld002h',
    brand: 'Creality',
    name: 'Creality LD-002H',
    widthMm: 130.56,
    depthMm: 82.62,
    heightMm: 160,
    resX: 2560,
    resY: 1620,
    pixelSizeMm: 0.051,
    outputFormat: '.ctb',
    ctbPortraitLcd: true,
  },
  {
    id: 'creality-halot-one',
    brand: 'Creality',
    name: 'Creality Halot-One',
    widthMm: 127,
    depthMm: 80,
    heightMm: 160,
    resX: 2560,
    resY: 1620,
    pixelSizeMm: 0.05,
    outputFormat: '.ctb / .cxdlp',
  },
  {
    id: 'creality-halot-mage-8k',
    brand: 'Creality',
    name: 'Creality Halot-Mage 8K',
    widthMm: 228,
    depthMm: 128,
    heightMm: 230,
    resX: 7680,
    resY: 4320,
    pixelSizeMm: 0.03,
    outputFormat: '.ctb / .cxdlp',
  },
  {
    id: 'creality-halot-mage-pro',
    brand: 'Creality',
    name: 'Creality Halot-Mage Pro 8K',
    widthMm: 228,
    depthMm: 128,
    heightMm: 230,
    resX: 7680,
    resY: 4320,
    pixelSizeMm: 0.03,
    outputFormat: '.ctb / .cxdlp',
  },
  {
    id: 'creality-halot-mage-s-14k',
    brand: 'Creality',
    name: 'Creality Halot-Mage S 14K',
    widthMm: 223,
    depthMm: 126,
    heightMm: 230,
    resX: 13320,
    resY: 5120,
    pixelSizeMm: 0.017,
    outputFormat: '.ctb / .cxdlp',
  },

  // --- Elegoo ---
  {
    id: 'elegoo-mars-3-pro',
    brand: 'Elegoo',
    name: 'Elegoo Mars 3 Pro',
    widthMm: 143.43,
    depthMm: 89.6,
    heightMm: 175,
    resX: 4098,
    resY: 2560,
    pixelSizeMm: 0.035,
    outputFormat: '.ctb',
  },
  {
    id: 'elegoo-mars-4',
    brand: 'Elegoo',
    name: 'Elegoo Mars 4 (9K)',
    widthMm: 153.36,
    depthMm: 77.76,
    heightMm: 175,
    resX: 8520,
    resY: 4320,
    pixelSizeMm: 0.018,
    outputFormat: '.goo',
  },
  {
    id: 'elegoo-mars-4-ultra',
    brand: 'Elegoo',
    name: 'Elegoo Mars 4 Ultra (9K)',
    widthMm: 153.36,
    depthMm: 77.76,
    heightMm: 165,
    resX: 8520,
    resY: 4320,
    pixelSizeMm: 0.018,
    outputFormat: '.ctb / .goo',
  },
  {
    id: 'elegoo-mars-5-ultra',
    brand: 'Elegoo',
    name: 'Elegoo Mars 5 Ultra (9K)',
    widthMm: 153.36,
    depthMm: 77.76,
    heightMm: 165,
    resX: 8520,
    resY: 4320,
    pixelSizeMm: 0.018,
    outputFormat: '.ctb / .goo',
  },
  {
    id: 'elegoo-saturn-2',
    brand: 'Elegoo',
    name: 'Elegoo Saturn 2 (8K)',
    widthMm: 218.88,
    depthMm: 122.88,
    heightMm: 250,
    resX: 7680,
    resY: 4320,
    pixelSizeMm: 0.028,
    outputFormat: '.ctb',
  },
  {
    id: 'elegoo-saturn-3',
    brand: 'Elegoo',
    name: 'Elegoo Saturn 3 (12K)',
    widthMm: 218.88,
    depthMm: 122.88,
    heightMm: 250,
    resX: 11520,
    resY: 5120,
    pixelSizeMm: 0.019,
    outputFormat: '.ctb / .goo',
  },
  {
    id: 'elegoo-saturn-3-ultra',
    brand: 'Elegoo',
    name: 'Elegoo Saturn 3 Ultra (12K)',
    widthMm: 218.88,
    depthMm: 122.88,
    heightMm: 260,
    resX: 11520,
    resY: 5120,
    pixelSizeMm: 0.019,
    outputFormat: '.ctb / .goo',
  },
  {
    id: 'elegoo-saturn-4-ultra',
    brand: 'Elegoo',
    name: 'Elegoo Saturn 4 Ultra (12K)',
    widthMm: 218.88,
    depthMm: 122.88,
    heightMm: 220,
    resX: 11520,
    resY: 5120,
    pixelSizeMm: 0.019,
    outputFormat: '.ctb / .goo',
  },

  // --- Anycubic ---
  {
    id: 'anycubic-mono-2',
    brand: 'Anycubic',
    name: 'Anycubic Photon Mono 2',
    widthMm: 143,
    depthMm: 89,
    heightMm: 165,
    resX: 4096,
    resY: 2560,
    pixelSizeMm: 0.035,
    outputFormat: '.pm3n',
  },
  {
    id: 'anycubic-mono-4k',
    brand: 'Anycubic',
    name: 'Anycubic Photon Mono 4K',
    widthMm: 132,
    depthMm: 80,
    heightMm: 165,
    resX: 3840,
    resY: 2400,
    pixelSizeMm: 0.035,
    outputFormat: '.pwma',
  },
  {
    id: 'anycubic-mono-x-6ks',
    brand: 'Anycubic',
    name: 'Anycubic Photon Mono X 6Ks',
    widthMm: 195.84,
    depthMm: 122.4,
    heightMm: 200,
    resX: 5760,
    resY: 3600,
    pixelSizeMm: 0.034,
    outputFormat: '.pm3',
  },
  {
    id: 'anycubic-mono-m5s',
    brand: 'Anycubic',
    name: 'Anycubic Photon Mono M5s (12K)',
    widthMm: 218.88,
    depthMm: 123.12,
    heightMm: 200,
    resX: 11520,
    resY: 5120,
    pixelSizeMm: 0.019,
    outputFormat: '.pm5s',
  },
  {
    id: 'anycubic-mono-m7-pro',
    brand: 'Anycubic',
    name: 'Anycubic Photon Mono M7 Pro (14K)',
    widthMm: 223.7,
    depthMm: 126.4,
    heightMm: 230,
    resX: 13312,
    resY: 5120,
    pixelSizeMm: 0.017,
    outputFormat: '.pm7',
  },

  // --- Phrozen ---
  {
    id: 'phrozen-mini-8ks',
    brand: 'Phrozen',
    name: 'Phrozen Sonic Mini 8K S',
    widthMm: 165,
    depthMm: 72,
    heightMm: 180,
    resX: 7500,
    resY: 3240,
    pixelSizeMm: 0.022,
    outputFormat: '.ctb / .prz',
  },
  {
    id: 'phrozen-mighty-8k',
    brand: 'Phrozen',
    name: 'Phrozen Sonic Mighty 8K',
    widthMm: 218,
    depthMm: 123,
    heightMm: 235,
    resX: 7680,
    resY: 4320,
    pixelSizeMm: 0.028,
    outputFormat: '.ctb / .prz',
  },
  {
    id: 'phrozen-mighty-revo',
    brand: 'Phrozen',
    name: 'Phrozen Sonic Mighty Revo (14K)',
    widthMm: 223,
    depthMm: 126,
    heightMm: 235,
    resX: 13312,
    resY: 5120,
    pixelSizeMm: 0.017,
    outputFormat: '.ctb / .prz',
  },

  // --- Uniformation ---
  {
    id: 'uniformation-gktwo',
    brand: 'Uniformation',
    name: 'Uniformation GKtwo (8K)',
    widthMm: 228,
    depthMm: 128,
    heightMm: 245,
    resX: 7680,
    resY: 4320,
    pixelSizeMm: 0.03,
    outputFormat: '.ctb / .prz',
  },
  {
    id: 'uniformation-gk3-ultra',
    brand: 'Uniformation',
    name: 'Uniformation GK3 Ultra (16K)',
    widthMm: 300,
    depthMm: 160,
    heightMm: 300,
    resX: 15120,
    resY: 6230,
    pixelSizeMm: 0.02,
    outputFormat: '.ctb',
  },
];

export const BUILTIN_RESIN_PRESETS: ResinProfile[] = [
  {
    id: 'resin-acqua-art-ld002h',
    name: 'Acqua Art (Padrão LD-002H)',
    description: 'Parâmetros calibrados Acqua Art para Creality LD-002H (0,05mm • 2,0s • 15s base • 6 cam.)',
    colorHex: '#2dd4bf',
    settings: {
      layerHeightMm: 0.05,
      bottomLayers: 6,
      bottomExposureSec: 15,
      normalExposureSec: 2.0,
      liftDistanceMm: 6,
      liftSpeedMmMin: 65,
      retractSpeedMmMin: 150,
      lightOffDelaySec: 1.0,
      resinPricePerLiter: 180,
      antiAliasingLevel: 2,
    },
  },
  {
    id: 'resin-standard-gray',
    name: 'Standard Cinza 405nm',
    description: 'Uso geral, excelente equilíbrio entre detalhe e velocidade',
    colorHex: '#94a3b8',
    settings: {
      layerHeightMm: 0.05,
      bottomLayers: 5,
      bottomExposureSec: 28,
      normalExposureSec: 2.5,
      liftDistanceMm: 6,
      liftSpeedMmMin: 65,
      retractSpeedMmMin: 150,
      lightOffDelaySec: 1.0,
      resinPricePerLiter: 180,
      antiAliasingLevel: 2,
    },
  },
  {
    id: 'resin-abs-like',
    name: 'ABS-Like / Tough',
    description: 'Maior resistência a impactos para estátuas e peças articuladas',
    colorHex: '#60a5fa',
    settings: {
      layerHeightMm: 0.05,
      bottomLayers: 6,
      bottomExposureSec: 32,
      normalExposureSec: 2.8,
      liftDistanceMm: 7,
      liftSpeedMmMin: 60,
      retractSpeedMmMin: 140,
      lightOffDelaySec: 1.2,
      resinPricePerLiter: 210,
      antiAliasingLevel: 2,
    },
  },
  {
    id: 'resin-8k-miniatures',
    name: '8K / 12K Miniaturas (0.03mm)',
    description: 'Máxima nitidez para rostos, cabelos e esculturas finas',
    colorHex: '#a78bfa',
    settings: {
      layerHeightMm: 0.03,
      bottomLayers: 5,
      bottomExposureSec: 26,
      normalExposureSec: 2.0,
      liftDistanceMm: 6,
      liftSpeedMmMin: 60,
      retractSpeedMmMin: 140,
      lightOffDelaySec: 1.5,
      resinPricePerLiter: 240,
      antiAliasingLevel: 4,
    },
  },
  {
    id: 'resin-water-washable',
    name: 'Lavável em Água (Water-Washable)',
    description: 'Dispensa álcool isopropílico; cura ligeiramente mais suave',
    colorHex: '#38bdf8',
    settings: {
      layerHeightMm: 0.05,
      bottomLayers: 6,
      bottomExposureSec: 30,
      normalExposureSec: 2.6,
      liftDistanceMm: 7,
      liftSpeedMmMin: 55,
      retractSpeedMmMin: 130,
      lightOffDelaySec: 1.2,
      resinPricePerLiter: 200,
      antiAliasingLevel: 2,
    },
  },
  {
    id: 'resin-clear',
    name: 'Translúcida / Clear (Cristal)',
    description: 'Exposição levemente maior e descanso extra contra bolhas',
    colorHex: '#e2e8f0',
    settings: {
      layerHeightMm: 0.05,
      bottomLayers: 5,
      bottomExposureSec: 35,
      normalExposureSec: 3.2,
      liftDistanceMm: 7,
      liftSpeedMmMin: 60,
      retractSpeedMmMin: 140,
      lightOffDelaySec: 1.5,
      resinPricePerLiter: 220,
      antiAliasingLevel: 2,
    },
  },
  {
    id: 'resin-flexible',
    name: 'Flexível / Tenacious',
    description: 'Alta viscosidade — subida lenta e descanso longo para evitar falhas',
    colorHex: '#fbbf24',
    settings: {
      layerHeightMm: 0.05,
      bottomLayers: 6,
      bottomExposureSec: 40,
      normalExposureSec: 4.0,
      liftDistanceMm: 8,
      liftSpeedMmMin: 45,
      retractSpeedMmMin: 110,
      lightOffDelaySec: 2.0,
      resinPricePerLiter: 320,
      antiAliasingLevel: 2,
    },
  },
  {
    id: 'resin-high-speed',
    name: 'Rápida / High-Speed',
    description: 'Cura rápida e movimentação acelerada para protótipos',
    colorHex: '#34d399',
    settings: {
      layerHeightMm: 0.05,
      bottomLayers: 4,
      bottomExposureSec: 20,
      normalExposureSec: 1.5,
      liftDistanceMm: 5,
      liftSpeedMmMin: 120,
      retractSpeedMmMin: 240,
      lightOffDelaySec: 0.5,
      resinPricePerLiter: 230,
      antiAliasingLevel: 2,
    },
  },
];

const CUSTOM_PRINTERS_KEY = 'resinflow_custom_printers_v1';
const CUSTOM_RESINS_KEY = 'resinflow_custom_resins_v1';

export function loadCustomPrinters(): PrinterProfile[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PRINTERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomPrinters(list: PrinterProfile[]): void {
  try {
    localStorage.setItem(CUSTOM_PRINTERS_KEY, JSON.stringify(list));
  } catch {
    // Ignore quota errors
  }
}

export function loadCustomResins(): ResinProfile[] {
  try {
    const raw = localStorage.getItem(CUSTOM_RESINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomResins(list: ResinProfile[]): void {
  try {
    localStorage.setItem(CUSTOM_RESINS_KEY, JSON.stringify(list));
  } catch {
    // Ignore quota errors
  }
}
