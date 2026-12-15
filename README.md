# ResinFlow — Slicer Web Multi-Placas para Impressão 3D em Resina (SLA/MSLA)

> Slicer web 100% local no navegador, open-source e acelerado por GPU (WebGL), criado para eliminar paywalls de recursos essenciais na preparação de impressões 3D em resina — com workflow **multi-placas**, **suportes inteligentes calibráveis**, **importação nativa `.chitubox`**, **vazamento de peças (hollowing)**, **pintura para divisão de partes** e **exportação `.ctb` v3 validada em hardware real (Creality LD-002H)**.

**Versão Online (Gratuita):** [https://medrumps.github.io/Slicer/](https://medrumps.github.io/Slicer/)

---

## Principais Recursos

### 1. Workflow Multi-Placas, Copiar/Colar & Cálculo Realista
- **Múltiplas Placas no Mesmo Projeto:** organize peças em quantas mesas precisar, com **Visão Geral 3D** lado a lado e **Resumo Consolidado** expansível (resina em mL, tempo total e custo em R\$).
- **Copiar & Colar (`Ctrl+C` / `Ctrl+V` / `Ctrl+D`) com Clonagem de Suportes:** replique uma ou várias peças selecionadas para encher uma placa inteira automaticamente em espaços livres sem sobreposição — **já clonando suportes, troncos e travas** junto com a peça!
- **Mover entre Placas em 1 Clique:** menu rápido **`Mover p/ Placa...`** no topo do viewport 3D (com opção `+ Criar Nova Placa`) que move peças (preservando seus suportes) sem sobrepor as existentes.
- **Empacotamento Compacto MABB + MaxRects 2D & Encher Placa (1 Clique):** otimiza o ângulo horizontal (12 rotações) e encaixa peças no menor espaço possível da mesa (`Mágica` e `Organizar`), além do botão **`Encher Placa`** para replicar automaticamente uma peça já com suportes clonados por toda a mesa livre.
- **Colocar Face na Mesa (`F`), Espelhar (`Mirror X / Y / Z`), Régua 3D (`L`) & Reparo de Malha:** clique em **`Apoiar` (`F`)** e depois em qualquer face plana para apoiar a peça perfeitamente reta na mesa (`Y = 0`), espelhe peças simétricas preservando normais válidas (`X / Y / Z`), meça distâncias exatas em milímetros (`L`) e repare STLs quebrados com **`Analisar & Reparar Malha`**.
- **Desempenho 60 FPS (`InstancedMesh` + Code-Splitting) & Auto-Save no `IndexedDB`:** milhares de suportes, troncos e travas são renderizados em apenas **3 draw calls** via `THREE.InstancedMesh`, o carregamento inicial usa *code-splitting* (`~71 kB` gzip no chunk principal), e seu projeto é salvo automaticamente em segundo plano no `IndexedDB` com banner de recuperação em 1 clique caso a aba feche ou dê F5.
- **Prévia da Figura Montada (*Ver Montada*):** reconstrói estátuas fatiadas usando as coordenadas originais dos STLs (com botão `Girar 90°` para STLs Y-up do ZBrush), exibe a altura final montada em mm e permite escalar todas as peças proporcionalmente juntas.
- **Estimativa Realista de Tempo MSLA:** modelagem física trapezoidal de aceleração/desaceleração do motor de passo do eixo Z (`~3,5 mm/s²`), suporte a **TSMC (Movimento em 2 Estágios)**, latência por camada do firmware Chitu/USB/LCD e tempo de homing/park.
- **Calculadora de Custos & Exportação de Orçamento (Aba `Custos`):** alimentada ao vivo pelo volume (mL) e tempo de impressão do projeto inteiro ou da placa ativa, calculando **material**, **energia (W × kWh)**, **taxa de manutenção (%)**, **média de falhas (%)**, **retorno de investimento da máquina (R\$/hora)**, **custos administrativos (Modelagem 3D, Pintura, Outros)**, **margem de lucro (%)**, **Valor de Produção**, **Valor de Venda** e **Lucro Líquido Estimado**, com botões **Copiar**, **Card WhatsApp (PNG 900×1120 com foto 3D e preço final limpo)** e **Gerar PDF (A4)**.
- **23 Impressoras + Perfis de Resina + Perfil de Aula (`.json`):** inclui Creality (LD-002H padrão com resina **Acqua Art**, Halot-One, Halot-Mage 8K/Pro/14K), Elegoo, Anycubic, Phrozen e Uniformation, cadastro customizado salvo no `localStorage`, e botões **Exportar / Importar Perfil de Aula (`.json`)** na aba `Impr.` para compartilhar toda a calibração (impressora, resina, suportes e custos) com alunos e colegas em 1 clique.

### 2. Importação Nativa `.STL`, `.OBJ` e `.CHITUBOX` + Drag-and-Drop
- **Arraste e Solte em Qualquer Lugar da Janela:** proteção global contra navegação acidental e overlay sem flicker (`pointer-events-none`).
- **Importador Binário `.chitubox`:** lê tanto as malhas 3D quanto os suportes paramétricos já existentes no projeto `.chitubox`, convertendo-os em suportes nativos editáveis no ResinFlow.
- **Projetos `.resinflow` com compressão GZIP:** salve e reabra projetos multi-placas pesados sem travar o navegador.

### 3. Motor de Suportes Inteligentes, Calibração Fina & Micro-Suportes
- **Detecção Topológica Exata de Ilhas + Filtro de Proeminência (5 raios):** protege ilhas reais (como pontas de armas e detalhes suspensos) sem gerar ruído excessivo em micro-rugas de esculturas ZBrush.
- **Fusão em Árvore Econômica & Travas Cruzadas Limpas:** até 7 pontas por tronco com desvio de colisão na malha (nunca atravessa a peça) e travamento cruzado inteligente apenas em troncos altos.
- **Penetração na Peça + Reforço Automático para Peças Sólidas:** penetração configurável (`0,00 – 0,60 mm`) ao longo da normal para fundir 3–5 camadas sólidas na parede e reforço automático nas âncoras inferiores de peças sólidas pesadas.
- **Painel de Ajustes Finos (Calibração) com Salvamento Automático:** calibre **Penetração na Peça**, **Reforço Peças Sólidas (%)**, **Comprimento da Ponta**, **Elevação Z**, **Espessura do Raft**, **Base do Tronco** e **Espessura das Travas**. Tudo fica salvo automaticamente no navegador e passa a valer para **Mágica**, **Gerar na Posição Atual**, **Gerar em Todas**, **+ Sup.** e **Micro**.
- **Edição Manual Completa:**
  - **`+ Sup.` (`A`):** suporte individual livre de colisão.
  - **`Micro` (`M`):** micro-suporte ultra-fino (`Ø 0,20 mm`) peça-para-peça ideal para detalhes minúsculos e fendas apertadas.
  - **`- Sup.` (`X`):** remove suportes individuais com 1 clique.
  - **`Shift + Clique`** em 2+ suportes para **Fundir** ou **Conectar** manualmente.
- **Botão `+5mm` Acumulativo:** cada clique sobe a(s) peça(s) `+Xmm` adicionais (`0 → 5 → 10 → 15 mm...`) evitando que a base da peça se funda com o raft.

### 4. Interface Limpa, Painel Recolhível & Inspeção 3D
- **Painel Lateral Recolhível (Modo Gaveta):** recolha o inspetor direito em uma barra fina de ícones para ganhar +280 px de viewport 3D, mantendo o atalho **Mágica** e ações rápidas sempre acessíveis na dock inferior.
- **Menus Colapsáveis (*Accordions*) com Badges ao Vivo:** ações principais (`Mágica`, `Gerar na Posição Atual`, `Limpar`) fixas no topo sem precisar rolar, e seções avançadas recolhíveis.
- **Mesa Invisível ao Olhar por Baixo:** ao inclinar a câmera abaixo da mesa (`Y < 1 mm`), a placa e a grade somem automaticamente para inspecionar overhangs por baixo sem obstrução.
- **Barra Vertical `CAMADA` Sincronizada:** sempre visível no viewport 3D — corta a peça **e todos os suportes/travas/raft** na mesma altura em tempo real, com preenchimento sólido via GPU Stencil.
- **Tutorial Interativo no Primeiro Acesso:** guia de 6 passos que abre automaticamente apenas na primeira visita (com botão **Pular tutorial** e botão **`?` Tutorial** na barra superior para rever quando quiser).

### 5. Vazar Peça (*Hollowing*), Pintura 3D & Corte com Pino
- **Vazar Peça (Voxel SDF + *Surface Nets*) com Progresso Animado:** gera cavidade interna mantendo 100% dos detalhes externos, com perfuração incremental de **Furos de Drenagem** (CSG) sem lag.
- **Pintar & Dividir Partes (`P`):** pincel 3D, **Auto-Pintar** por regiões, unificação de regiões selecionadas e divisão em múltiplas peças fechadas (tampadas).
- **Corte com Pino de Encaixe (*Cut & Key*):** divide peças grandes horizontalmente já criando pino + encaixe (`+0,25 mm` de folga) e enviando a metade superior para nova placa.

### 6. Fatiador GPU em Web Worker & Exportação Nativa `.ctb` v3
- **Fatiamento Camada a Camada na GPU em Segundo Plano (`Web Worker` + `OffscreenCanvas`):** fatia modelos, cavidades vazadas, furos e suportes sem travar a interface (com fallback automático na thread principal), com **Anti-Aliasing GPU (`1x / 2x / 4x`)**, **Compensação de Pé-de-Elefante (erosão das camadas de base em mm)**, **Camadas de Transição** e **TSMC (Movimento em 2 Estágios)**.
- **Diagnóstico Pós-Fatiamento (estilo UVtools):** detecta **Ilhas** (vermelho) com botão **Suportar Todas as Ilhas** em 1 clique e **Ventosas** (roxo) com botão **Furar Ventosas Automaticamente** em 1 clique.
- **Exportador Binário `.ctb` v3 + `.goo` (Elegoo) + STL Pré-Suportado:** exporte `.ctb` v3 (Creality / Phrozen / Elegoo antigas), **`.goo` v3.0 nativo** (Elegoo Saturn 3/4, Mars 4/5, Jupiter SE) ou **STL Pré-Suportado** (peça + suportes + raft centralizados em um único `.stl`), além de **exportação em lote** de todas as placas.
- **PWA Instalável Offline & Pincel de Zona Proibida (`B`):** instale o ResinFlow como aplicativo desktop (Chrome/Edge) para usar **100% offline**, use **`Proibir` (`B`)** para proteger áreas delicadas (rosto/detalhes) contra suportes automáticos, gere uma **Placa de Calibração de Resina** em 1 clique no menu **`+ Demo`**, e acompanhe seu **Estoque de Resina (Garrafas mL) & Diário de Impressões** na aba `Custos`.

---

## Como Rodar Localmente

### Pré-requisitos
- [Node.js](https://nodejs.org/) 18+ (recomendado 20+)

### Instalação e Execução
```bash
git clone https://github.com/medrumps/Slicer.git
cd Slicer
npm install
npm run dev
```
Abra no navegador: **`http://127.0.0.1:5173/`**

### Build de Produção
```bash
npm run build
npm run preview
```

---

## Atalhos de Teclado

| Tecla | Ação |
| :--- | :--- |
| `Q` / `Esc` | Ferramenta Selecionar (sai da ferramenta atual) |
| `W` | Mover modelo (Gizmo 3D) |
| `E` | Rotacionar modelo (Gizmo 3D) |
| `R` | Escalar modelo (Gizmo 3D) |
| `F` | Colocar Face na Mesa (*Lay Flat* — apoia face plana em `Y = 0`) |
| `A` | Adicionar Suporte Manual |
| `M` | Adicionar Micro-Suporte Peça-para-Peça (`Ø 0,20 mm`) |
| `X` | Deletar Suporte Individual |
| `B` | Pincel Zona Proibida (*Support Blocker* — protege rosto/detalhes) |
| `P` | Pincel 3D (Pintar & Dividir Partes) |
| `L` | Régua 3D (Medir distância exata em mm entre 2 pontos) |
| `Ctrl + C` | Copiar peça(s) selecionada(s) (com suportes) |
| `Ctrl + V` | Colar na placa ativa (posiciona automaticamente sem sobrepor) |
| `Ctrl + D` | Duplicar peça selecionada |
| `Shift + Clique` | Selecionar múltiplos suportes (Fundir/Conectar) ou múltiplas peças |
| `Delete` / `Backspace` | Remover modelo(s) ou suportes selecionados |
| `Ctrl + Z` | Desfazer |
| `Ctrl + Y` / `Ctrl + Shift + Z` | Refazer |

---

## Arquitetura do Projeto

```text
src/
├── components/
│   ├── TopBar.tsx                      # Abas multi-placas, Undo/Redo, .resinflow, STL, Fatiar (.ctb) e Tutorial (?)
│   ├── LeftToolbar.tsx                 # Ferramentas 3D (Q/W/E/R), Suportes (A/M/X), Furo e Pintar (P)
│   ├── Viewport3D.tsx                  # Loop WebGL, drag-and-drop, auto-hide da placa por baixo, clipping e gizmos
│   ├── RightPanel.tsx                  # Painel lateral recolhível (gaveta + barra de ícones) e abas
│   ├── SlicePreviewModal.tsx           # Preview 2D LCD, ilhas, ventosas, AA e exportação .ctb v3 em lote
│   ├── OnboardingTutorialModal.tsx     # Tutorial interativo de 6 passos (primeiro acesso + botão pular/rever)
│   ├── inspector/                      # Módulos do painel lateral direito
│   │   ├── CollapsibleSection.tsx      # Accordion reutilizável com badges ao vivo
│   │   ├── ConsolidatedSummary.tsx     # KPIs consolidados compactos e detalhamento expansível por placa
│   │   ├── SupportsTab.tsx             # Presets, Mágica, sliders, Ajustes Finos (calibração) e edição manual
│   │   ├── HollowTab.tsx               # Vazamento, economia de resina e furos de drenagem
│   │   ├── PaintSplitCard.tsx          # Pincel 3D, Auto-Pintar, Unificar regiões e Dividir Peça
│   │   ├── ModelTab.tsx                # Dimensões exatas (mm), Single/Multi, Reparar Malha, Auto-Orientar, Pintar e Cut & Key
│   │   ├── CostsTab.tsx                # Calculadora de custos/venda, Card PNG WhatsApp e Orçamento PDF A4
│   │   └── PrinterTab.tsx              # 23 impressoras + custom, resinas, TSMC, Pé-de-Elefante e Perfil de Aula (.json)
│   └── viewport/                       # Módulos auxiliares do Viewport 3D
│       ├── buildPlateStage.ts          # Construtor Three.js (mesa FrontSide, modelos, suportes com penetração, stencil)
│       ├── buildAssemblyStage.ts       # Prévia 3D da figura montada com régua de altura
│       └── ViewportOverlays.tsx        # Copiar/Colar, Mover p/ Placa, dock inferior com Mágica e barra CAMADA
├── engine/
│   ├── geometryUtils.ts                # Loaders STL/OBJ, volume exato, penetração de ponta, raft 45° e STL export
│   ├── chituboxParser.ts               # Importador binário nativo de arquivos .chitubox (malhas + suportes)
│   ├── supportEngine.ts                # Ilhas topológicas (5 raios), reforço p/ peças sólidas, árvores e micro-suportes
│   ├── hollowEngine.ts                 # Voxel SDF (3 eixos) + Surface Nets + CSG incremental para furos
│   ├── paintSplitEngine.ts             # Segmentação K-Means rápida, pincel 3D e divisão com fechamento multi-loop
│   ├── orientEngine.ts                 # Auto-orientação 3D com detecção de base plana (Z-up e ZBrush Y-up)
│   ├── assemblyEngine.ts               # Reconstrução de coordenadas originais e escala unificada
│   ├── cutEngine.ts                    # Corte horizontal CSG com pino/encaixe (Cut & Key)
│   ├── nestingEngine.ts                # Empacotamento 2D MABB 12-ângulos + MaxRects multi-placas
│   ├── meshRepairEngine.ts             # Análise de malha + reparo automático (normais, degenerados, buracos)
│   ├── gpuSlicer.ts                    # Fatiador WebGL Stencil (Web Worker + fallback), AA 1x/2x/4x, ilhas e ventosas
│   ├── slicerWorker.ts                 # Web Worker OffscreenCanvas para fatiamento sem travar a UI
│   ├── sliceHelpers.ts                 # Erosão morfológica (Pé-de-Elefante) e interpolação de Camadas de Transição
│   ├── ctbExporter.ts                  # Codificador binário CTB v3 (112B header, SlicerInfo, LayerDefEx, TSMC, XOR, RLE7)
│   ├── pricingEngine.ts                # Motor de cálculo de custos de produção, lucro líquido e valor de venda
│   ├── quoteExporter.ts                # Gerador de Card PNG (WhatsApp) com snapshot 3D e Orçamento PDF A4
│   ├── configPresetIO.ts               # Exportação/Importação de Perfil de Aula (.json)
│   ├── metrics.ts                      # Estimador calibrado com aceleração trapezoidal Z + TSMC + resina/custo
│   └── projectIO.ts                    # Serialização GZIP / carregamento de projetos .resinflow
├── store/
│   ├── useSlicerStore.ts               # Composição Zustand dos slices + defaults persistidos
│   ├── storeHelpers.ts                 # Tipos de estado, snapshots Undo/Redo e helpers compartilhados
│   └── slices/
│       ├── plateSlice.ts               # Placas, impressoras/resinas, histórico e projetos .resinflow
│       ├── modelSlice.ts               # Modelos, Ctrl+C/Ctrl+V, Mover p/ Placa, +5mm acumulativo, escala e corte
│       ├── hollowAndPaintSlice.ts      # Vazamento animado, furos de drenagem e pintura/divisão
│       └── supportSlice.ts             # Geração com auto-lift, edição manual (A/M/X), fusão e conexão
└── types/
    ├── presets.ts                      # 23 impressoras + 7 perfis de resina (padrão Acqua Art LD-002H)
    └── slicer.ts                       # Interfaces, presets de suporte e persistência de calibração
```

## Stack Tecnológica
- **React 18 + TypeScript + Vite**
- **Three.js** (`three-mesh-bvh`, `three-bvh-csg`)
- **Zustand** (gerenciamento de estado)
- **Tailwind CSS v4** + **Lucide Icons**
