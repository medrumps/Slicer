import { formatBRL, PricingBreakdown } from './pricingEngine';
import { formatDuration } from './metrics';

export interface QuoteExportData {
  studioName: string;
  projectTitle: string;
  scopeLabel: string;
  modelCount: number;
  platesCount: number;
  printTimeSec: number;
  pricing: PricingBreakdown;
  profitMarginPct: number;
  includeInternalBreakdown?: boolean;
}

/**
 * Captures the live 3D WebGL viewport canvas as a data URL (if available).
 */
function captureViewportSnapshot(): string | null {
  try {
    const hook = (window as unknown as { __resinflowCaptureSnapshot?: () => string })
      .__resinflowCaptureSnapshot;
    if (hook) return hook();
    const canvas = document.querySelector('canvas');
    if (!canvas) return null;
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

/**
 * Generates and downloads a crisp WhatsApp-ready PNG Quote Card (900x1120)
 * featuring a live 3D snapshot, specs, and clean final price (never leaking internal margin!).
 */
export async function downloadQuoteCardPNG(data: QuoteExportData): Promise<void> {
  const W = 900;
  const H = 1120;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0c101b');
  bg.addColorStop(1, '#141b2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle top accent bar
  const bar = ctx.createLinearGradient(0, 0, W, 0);
  bar.addColorStop(0, '#38bdf8');
  bar.addColorStop(0.5, '#10b981');
  bar.addColorStop(1, '#a3e635');
  ctx.fillStyle = bar;
  ctx.fillRect(0, 0, W, 10);

  // Header
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
  ctx.fillText((data.studioName || 'RESINFLOW 3D').toUpperCase(), 56, 72);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px system-ui, -apple-system, sans-serif';
  ctx.fillText(data.projectTitle || 'Orçamento de Impressão 3D', 56, 122);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '20px system-ui, -apple-system, sans-serif';
  const today = new Date().toLocaleDateString('pt-BR');
  ctx.fillText(`${data.scopeLabel}  •  Emitido em ${today}`, 56, 158);

  // 3D Preview Box
  const imgX = 56;
  const imgY = 190;
  const imgW = W - 112;
  const imgH = 440;
  ctx.fillStyle = '#0a0d16';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(imgX, imgY, imgW, imgH, 20);
  ctx.fill();
  ctx.stroke();

  const snapUrl = captureViewportSnapshot();
  if (snapUrl) {
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(imgX + 2, imgY + 2, imgW - 4, imgH - 4, 18);
        ctx.clip();
        const scale = Math.max(imgW / img.width, imgH / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, imgX + (imgW - dw) / 2, imgY + (imgH - dh) / 2, dw, dh);
        ctx.restore();
        resolve();
      };
      img.onerror = () => resolve();
      img.src = snapUrl;
    });
  } else {
    ctx.fillStyle = '#475569';
    ctx.font = '22px system-ui, sans-serif';
    ctx.fillText('Prévia 3D do Projeto', imgX + 280, imgY + 225);
  }

  // Specs row (3 KPI cards)
  const kpiY = 660;
  const kpiW = (imgW - 32) / 3;
  const kpis = [
    { label: 'PEÇAS / PLACAS', value: `${data.modelCount} pç • ${data.platesCount} pl` },
    { label: 'VOLUME RESINA', value: `${data.pricing.volumeMl.toFixed(1)} mL` },
    { label: 'TEMPO IMPRESSÃO', value: formatDuration(data.printTimeSec) },
  ];
  kpis.forEach((k, idx) => {
    const x = imgX + idx * (kpiW + 16);
    ctx.fillStyle = '#111827';
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, kpiY, kpiW, 108, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText(k.label, x + 20, kpiY + 38);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText(k.value, x + 20, kpiY + 80);
  });

  // Final Price Highlight Box
  const priceY = 800;
  const pGrad = ctx.createLinearGradient(imgX, priceY, imgX + imgW, priceY + 190);
  pGrad.addColorStop(0, 'rgba(16, 185, 129, 0.22)');
  pGrad.addColorStop(1, 'rgba(56, 189, 248, 0.16)');
  ctx.fillStyle = pGrad;
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(imgX, priceY, imgW, 190, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#6ee7b7';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('VALOR TOTAL DO ORÇAMENTO', imgX + 36, priceY + 52);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 72px system-ui, sans-serif';
  ctx.fillText(formatBRL(data.pricing.salePrice), imgX + 36, priceY + 136);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText('Impressão 3D em resina de alta definição (SLA/MSLA)', imgX + 36, priceY + 170);

  // Footer
  ctx.fillStyle = '#64748b';
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillText('Gerado via ResinFlow Slicer  •  Orçamento válido por 7 dias', 56, H - 48);

  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `orcamento_${(data.projectTitle || 'resinflow').replace(/\s+/g, '_').toLowerCase()}.png`;
  a.click();
}

/**
 * Opens a clean, styled A4 printable Quote PDF window (1-click Save as PDF).
 */
export function openPrintableQuotePDF(data: QuoteExportData): void {
  const snapUrl = captureViewportSnapshot();
  const today = new Date().toLocaleDateString('pt-BR');
  const p = data.pricing;

  const internalRows = data.includeInternalBreakdown
    ? `
      <div class="section">
        <h3>Detalhamento Interno de Produção</h3>
        <table>
          <tr><td>Custo Material (${formatBRL(p.effectiveResinPricePerLiter)}/L × ${p.volumeMl.toFixed(1)} mL)</td><td class="num">${formatBRL(p.materialCost)}</td></tr>
          <tr><td>Custo Energia Elétrica</td><td class="num">${formatBRL(p.energyCost)}</td></tr>
          <tr><td>Taxa de Manutenção</td><td class="num">${formatBRL(p.maintenanceCost)}</td></tr>
          <tr><td>Média de Falhas</td><td class="num">${formatBRL(p.failureCost)}</td></tr>
          <tr><td>Retorno de Investimento da Máquina</td><td class="num">${formatBRL(p.roiCost)}</td></tr>
          <tr><td>Custos Administrativos (3D / Pintura / Outros)</td><td class="num">${formatBRL(p.adminCost)}</td></tr>
          <tr class="total"><td>Custo Total de Produção</td><td class="num">${formatBRL(p.productionTotal)}</td></tr>
          <tr class="profit"><td>Lucro Líquido Estimado (${data.profitMarginPct}%)</td><td class="num">${formatBRL(p.netProfit)}</td></tr>
        </table>
      </div>
    `
    : '';

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Orçamento — ${data.projectTitle || 'Impressão 3D'}</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, Segoe UI, sans-serif; }
    body { margin: 0; padding: 32px; color: #0f172a; background: #fff; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #0ea5e9; padding-bottom: 16px; margin-bottom: 24px; }
    .brand { font-size: 13px; font-weight: 800; letter-spacing: 0.08em; color: #0284c7; text-transform: uppercase; }
    h1 { margin: 4px 0 0; font-size: 26px; color: #0f172a; }
    .meta { font-size: 13px; color: #475569; text-align: right; }
    .preview { width: 100%; max-height: 300px; object-fit: contain; background: #0c0f16; border-radius: 12px; margin-bottom: 20px; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 24px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px 14px; background: #f8fafc; }
    .kpi label { font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block; }
    .kpi strong { font-size: 18px; color: #0f172a; }
    .price-box { border: 2px solid #10b981; background: #ecfdf5; border-radius: 14px; padding: 20px 24px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; }
    .price-box .lbl { font-size: 13px; font-weight: 700; color: #047857; text-transform: uppercase; }
    .price-box .val { font-size: 36px; font-weight: 900; color: #065f46; }
    .section h3 { font-size: 14px; text-transform: uppercase; color: #334155; margin: 0 0 10px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    td { padding: 7px 10px; border-bottom: 1px solid #e2e8f0; }
    td.num { text-align: right; font-family: ui-monospace, monospace; font-weight: 600; }
    tr.total td { font-weight: 800; background: #f1f5f9; }
    tr.profit td { font-weight: 800; color: #047857; background: #ecfdf5; }
    .footer { margin-top: 32px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 12px; }
    @media print { body { padding: 12px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">${data.studioName || 'ResinFlow 3D'}</div>
      <h1>${data.projectTitle || 'Orçamento de Impressão 3D em Resina'}</h1>
    </div>
    <div class="meta">
      <div><strong>Data:</strong> ${today}</div>
      <div>${data.scopeLabel}</div>
    </div>
  </div>
  ${snapUrl ? `<img class="preview" src="${snapUrl}" alt="Prévia 3D" />` : ''}
  <div class="grid">
    <div class="kpi"><label>Peças / Placas</label><strong>${data.modelCount} pç • ${data.platesCount} pl</strong></div>
    <div class="kpi"><label>Volume Estimado</label><strong>${p.volumeMl.toFixed(1)} mL</strong></div>
    <div class="kpi"><label>Tempo de Impressão</label><strong>${formatDuration(data.printTimeSec)}</strong></div>
  </div>
  <div class="price-box">
    <div>
      <div class="lbl">Valor Final do Orçamento</div>
      <div style="font-size:12px;color:#065f46;margin-top:4px;">Impressão 3D SLA/MSLA de alta resolução</div>
    </div>
    <div class="val">${formatBRL(p.salePrice)}</div>
  </div>
  ${internalRows}
  <div class="footer">Gerado pelo ResinFlow Slicer • Orçamento válido por 7 dias</div>
  <script>window.onload = () => setTimeout(() => window.print(), 250);</script>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=860,height=960');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  }
}
