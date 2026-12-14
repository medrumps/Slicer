import React, { useEffect, useState } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Move3d,
  Sparkles,
  Layers,
  Printer,
  Cpu,
  SkipForward,
  CheckCircle2,
  BookOpen,
} from 'lucide-react';

export const TUTORIAL_STORAGE_KEY = 'resinflow_tutorial_seen_v1';

interface TutorialStep {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  locationHint: string;
  accentClass: string;
  icon: React.ReactNode;
  bullets: { label: string; detail: string }[];
  tip: string;
}

const STEPS: TutorialStep[] = [
  {
    id: 'import',
    badge: 'Passo 1 de 6',
    title: 'Bem-vindo ao ResinFlow!',
    subtitle:
      'Seu fatiador 3D para impressoras de resina direto no navegador — sem precisar instalar nada.',
    locationHint: 'Barra Superior → Importar 3D / .chitubox (ou arraste na tela)',
    accentClass: 'from-sky-500 to-cyan-400',
    icon: <FolderOpen className="w-6 h-6 text-slate-950" />,
    bullets: [
      {
        label: 'Arraste e solte direto no 3D',
        detail: 'Aceita múltiplos arquivos .STL, .OBJ e até projetos .CHITUBOX já com suportes.',
      },
      {
        label: 'Salvar e continuar depois',
        detail: 'Use os ícones de disquete/pasta no topo para salvar o projeto completo em .resinflow.',
      },
      {
        label: 'Peças de demonstração',
        detail: 'Clique em "+ Demo" no topo se quiser testar os recursos com modelos prontos.',
      },
    ],
    tip: 'Você pode importar todas as peças de uma estátua cortada de uma vez só!',
  },
  {
    id: 'navigate',
    badge: 'Passo 2 de 6',
    title: 'Câmera 3D, Escala e Posição',
    subtitle: 'Domine a movimentação da cena e ajuste o tamanho real da sua peça em milímetros.',
    locationHint: 'Barra Esquerda (Q, W, E, R) + Dock Inferior do Viewport',
    accentClass: 'from-indigo-500 to-sky-400',
    icon: <Move3d className="w-6 h-6 text-slate-950" />,
    bullets: [
      {
        label: 'Controles do Mouse & Painel Recolhível',
        detail: 'Botão esquerdo gira • Direito move • Scroll dá zoom. Recolha o painel direito (ícone no topo) para ganhar mais tela 3D!',
      },
      {
        label: 'Copiar/Colar (com suportes) e Mover entre Placas',
        detail: 'Use Ctrl+C e Ctrl+V (várias vezes!) para replicar a peça já com os suportes prontos sem sobrepor, ou "Mover p/ Placa..." no topo do 3D.',
      },
      {
        label: 'Régua 3D (L), Reparar Malha & Ver Montada',
        detail: 'Pressione L para medir distâncias exatas em mm na peça, use "Analisar & Reparar Malha" na aba Modelo para STLs quebrados e "Ver Montada" para estátuas cortadas.',
      },
    ],
    tip: 'Ao olhar a peça por baixo, a mesa some automaticamente para você enxergar cada overhang!',
  },
  {
    id: 'supports',
    badge: 'Passo 3 de 6',
    title: 'Mágica & Suportes Inteligentes',
    subtitle: 'Oriente no melhor ângulo, distribua em placas e gere suportes em árvore com 1 clique.',
    locationHint: 'Painel Direito → Aba Suportes + Barra Esquerda (+ Sup. / Micro / - Sup.)',
    accentClass: 'from-amber-400 to-emerald-400',
    icon: <Sparkles className="w-6 h-6 text-slate-950" />,
    bullets: [
      {
        label: 'Botão Mágica (no topo e na dock inferior)',
        detail: 'Calcula a rotação ideal, distribui peças em placas e cria suportes em árvore — acessível mesmo com o painel recolhido.',
      },
      {
        label: 'Ajustes Finos (Calibração Persistente)',
        detail: 'Calibre Penetração na Peça, Reforço p/ Peças Sólidas, Elevação Z e Raft — seus valores ficam salvos como padrão automático!',
      },
      {
        label: 'Suporte Manual (+ Sup. A), Micro (M) e Deletar (X)',
        detail: 'Adicione suportes individuais (A), Micro-Suportes Ø 0,20 mm peça-para-peça (M) ou remova clicando (X).',
      },
    ],
    tip: 'Pontas laranjas indicam ilhas flutuantes protegidas — os pontos mais críticos da impressão.',
  },
  {
    id: 'layers',
    badge: 'Passo 4 de 6',
    title: 'Inspeção de Camadas, Vazar e Pintar',
    subtitle: 'Verifique a peça camada por camada antes de imprimir e economize resina em peças grandes.',
    locationHint: 'Barra vertical CAMADA (direita do 3D) + Abas Vazar e Modelo',
    accentClass: 'from-violet-500 to-fuchsia-400',
    icon: <Layers className="w-6 h-6 text-slate-950" />,
    bullets: [
      {
        label: 'Barra CAMADA sempre visível',
        detail: 'Arraste para baixo para cortar a peça e os suportes juntos na mesma altura e conferir ilhas.',
      },
      {
        label: 'Vazar & Furos de Drenagem',
        detail: 'Na aba "Vazar", deixe peças grandes ocas e faça furos para escorrer resina e evitar efeito ventosa.',
      },
      {
        label: 'Cortar e Pintar Partes (Tecla P)',
        detail: 'Divida modelos grandes com pinos de encaixe ou pinte regiões para separar peças.',
      },
    ],
    tip: 'Use "Raio-X" na dock inferior para enxergar a cavidade interna após vazar a peça.',
  },
  {
    id: 'printer',
    badge: 'Passo 5 de 6',
    title: 'Impressora, Resina e Multi-Placas',
    subtitle: 'Configure os parâmetros exatos da sua impressora e resina favorita.',
    locationHint: 'Painel Direito → Aba Impr. + Abas de Placas no Topo',
    accentClass: 'from-emerald-500 to-teal-400',
    icon: <Printer className="w-6 h-6 text-slate-950" />,
    bullets: [
      {
        label: '23 Impressoras + Perfil de Aula (.json)',
        detail: 'Escolha sua impressora/resina ou use "Exportar / Importar Perfil (.json)" para compartilhar toda a calibração com alunos e colegas em 1 clique.',
      },
      {
        label: 'TSMC, Transição & Pé-de-Elefante',
        detail: 'Configure movimento em 2 estágios (TSMC), camadas de transição suaves e compensação de pé-de-elefante na aba Impr.',
      },
      {
        label: 'Custos, Card WhatsApp (PNG) & Orçamento PDF',
        detail: 'Na aba Custos, calcule produção e lucro líquido e gere um Card PNG com foto 3D para WhatsApp ou um PDF A4 pronto para o cliente!',
      },
    ],
    tip: 'O resumo consolidado no topo direito soma resina, tempo e valor de venda de todas as placas — clique em "Venda" para abrir a calculadora.',
  },
  {
    id: 'slice',
    badge: 'Passo 6 de 6',
    title: 'Fatiar (.ctb) e Enviar para a Impressora',
    subtitle: 'Confira a simulação de camadas, detecte ilhas/ventosas e exporte o arquivo final.',
    locationHint: 'Canto Superior Direito → Botão azul Fatiar (.ctb)',
    accentClass: 'from-sky-400 to-emerald-400',
    icon: <Cpu className="w-6 h-6 text-slate-950" />,
    bullets: [
      {
        label: 'Detector de Ilhas e Ventosas',
        detail: 'Antes de exportar, o fatiador GPU destaca pixels soltos (vermelho) e bolsões de sucção (roxo).',
      },
      {
        label: 'Suportar Ilhas & Furar Ventosas em 1 Clique',
        detail: 'Se aparecer alguma ilha solta ou ventosa, clique nos botões automáticos para suportar todas as ilhas ou abrir furos de alívio na hora!',
      },
      {
        label: 'Exportação .CTB v3 Nativa',
        detail: 'Gera o arquivo .ctb com prévia 3D pronto para copiar no pendrive da impressora.',
      },
    ],
    tip: 'Precisa rever este guia depois? Basta clicar no botão "?" (Tutorial) na barra superior!',
  },
];

interface OnboardingTutorialModalProps {
  open: boolean;
  onClose: () => void;
}

export const OnboardingTutorialModal: React.FC<OnboardingTutorialModalProps> = ({
  open,
  onClose,
}) => {
  const [stepIdx, setStepIdx] = useState(0);

  // Reset to step 0 whenever reopened
  useEffect(() => {
    if (open) setStepIdx(0);
  }, [open]);

  const finishAndClose = () => {
    try {
      localStorage.setItem(TUTORIAL_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors in private browsing
    }
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        finishAndClose();
      } else if (e.key === 'ArrowRight') {
        setStepIdx((prev) => (prev < STEPS.length - 1 ? prev + 1 : prev));
      } else if (e.key === 'ArrowLeft') {
        setStepIdx((prev) => (prev > 0 ? prev - 1 : prev));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const step = STEPS[stepIdx];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Tutorial do ResinFlow"
    >
      <div className="w-full max-w-xl rounded-2xl bg-[#131724] border border-slate-700/80 shadow-2xl overflow-hidden flex flex-col">
        {/* Top Accent Progress Bar */}
        <div className="h-1.5 w-full bg-slate-800">
          <div
            className={`h-full bg-gradient-to-r ${step.accentClass} transition-all duration-300`}
            style={{ width: `${((stepIdx + 1) / STEPS.length) * 100}%` }}
          />
        </div>

        {/* Header */}
        <div className="px-6 pt-5 pb-4 flex items-start justify-between gap-4 border-b border-slate-800/80">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-xl bg-gradient-to-br ${step.accentClass} flex items-center justify-center shrink-0 shadow-lg`}
            >
              {step.icon}
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-[10px] font-bold uppercase tracking-wider text-sky-300">
                  <BookOpen className="w-3 h-3" /> {step.badge}
                </span>
              </div>
              <h2 className="text-lg font-bold text-white leading-snug">{step.title}</h2>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">{step.subtitle}</p>
            </div>
          </div>

          <button
            onClick={finishAndClose}
            title="Fechar e pular tutorial (Esc)"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          {/* Where to find it */}
          <div className="px-3 py-2 rounded-lg bg-slate-900/90 border border-slate-800 text-[11px] text-sky-300 font-medium flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
            <span>Onde encontrar: {step.locationHint}</span>
          </div>

          {/* Key bullets */}
          <div className="space-y-2.5">
            {step.bullets.map((b, i) => (
              <div
                key={i}
                className="p-3 rounded-xl bg-slate-900/60 border border-slate-800/90 flex items-start gap-3"
              >
                <span className="w-5 h-5 rounded-full bg-slate-800 border border-slate-700 text-[11px] font-mono font-bold text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
                  {i + 1}
                </span>
                <div className="text-xs leading-relaxed">
                  <div className="font-semibold text-slate-100">{b.label}</div>
                  <div className="text-slate-400 mt-0.5">{b.detail}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Pro tip */}
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200/95 leading-relaxed">
            <strong className="text-emerald-300">Dica:</strong> {step.tip}
          </div>
        </div>

        {/* Footer Controls */}
        <div className="px-6 py-4 bg-[#0f131f] border-t border-slate-800/90 flex items-center justify-between gap-3">
          {/* Skip entire tutorial button */}
          <button
            onClick={finishAndClose}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
            <span>Pular tutorial</span>
          </button>

          {/* Step Dots */}
          <div className="hidden sm:flex items-center gap-1.5">
            {STEPS.map((s, idx) => (
              <button
                key={s.id}
                onClick={() => setStepIdx(idx)}
                title={s.title}
                aria-label={`Ir para ${s.badge}`}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  idx === stepIdx
                    ? 'w-6 bg-sky-400'
                    : idx < stepIdx
                    ? 'w-2 bg-emerald-400/70 hover:bg-emerald-400'
                    : 'w-2 bg-slate-700 hover:bg-slate-500'
                }`}
              />
            ))}
          </div>

          {/* Prev / Next / Finish */}
          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Anterior</span>
              </button>
            )}

            {isLast ? (
              <button
                onClick={finishAndClose}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-emerald-500 hover:brightness-110 text-xs font-bold text-slate-950 shadow-md shadow-sky-500/20 transition cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Começar a usar</span>
              </button>
            ) : (
              <button
                onClick={() => setStepIdx((i) => Math.min(STEPS.length - 1, i + 1))}
                className="flex items-center gap-1 px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-bold text-slate-950 transition cursor-pointer"
              >
                <span>Próximo</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
