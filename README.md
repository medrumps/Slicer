# ResinFlow — Slicer Web Multi-Placas para Impressão 3D em Resina (SLA/MSLA)

> Slicer web 100% local, open-source e acelerado por GPU (WebGL), criado para eliminar paywalls de recursos essenciais na preparação de impressões 3D em resina — com workflow **multi-placas**, **suportes inteligentes econômicos**, **vazamento de peças (hollowing)**, **furos de drenagem** e **exportação nativa `.ctb`**.

**Versão Online (Gratuita):** [https://medrumps.github.io/Slicer/](https://medrumps.github.io/Slicer/)

[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/medrumps/Slicer)

---

## Principais Recursos

### 1. Workflow Multi-Placas & Cálculo Consolidado
- Prepare e organize vários modelos simultaneamente em **múltiplas mesas de impressão** no mesmo projeto (com **Visão Geral 3D** de todas as placas lado a lado).
- **Painel Consolidado em Tempo Real:** calcula automaticamente o volume exato de cada malha + suportes, somando **consumo de resina (mL)**, **tempo estimado** e **custo (R\$)** por placa e no total do projeto.
- **Auto-Nesting 2D Compacto & Empacotamento Estrito:** encaixa as peças pelo contorno rotacionado real, alinhando o eixo maior ao lado mais largo da mesa e distribuindo excessos para novas placas sem nunca deixar peças fora da área útil.
- **Perfis de Impressora:** pré-configurado para **Creality LD-002H** (`130 × 82 × 160 mm`, `2560 × 1620 px`, `0.051 mm` XY, saída `.ctb`), além de perfis para Elegoo Mars 4, Elegoo Saturn 3 e Anycubic Photon Mono 2.

### 2. Motor de Suportes Inteligentes e Econômicos
- **Análise Geométrica via BVH:** detecção automática de **ilhas** (mínimos locais) e **overhangs críticos**, com **Mapa de Calor de Overhangs** direto sobre a peça 3D.
- **Fusão em Árvore (Economia de Resina):** agrupa pontas próximas em troncos compartilhados com desvio de colisão na malha, reduzindo significativamente o consumo de resina (exibindo a `% de economia` em tempo real).
- **Conexões Cruzadas (*Cross-Bracing*):** travamentos diagonais automáticos entre troncos próximos para alta rigidez com pilares mais finos.
- **Recursos Pro de Suporte:**
  - **Raft Unificado Chanfrado 45°:** base contínua com borda chanfrada para facilitar a remoção com espátula.
  - **Mini-Suportes (Peça-para-Peça):** apoia pequenas ilhas superiores diretamente na própria peça.
  - **Suportes Internos:** opção dedicada para sustentar o teto interno de peças vazadas.
  - **Edição Manual:** adicione/remova suportes clicando na malha, ou use `Shift + Clique` em 2+ suportes para **Fundir** ou **Conectar** manualmente.
- **Sincronização Inteligente:** mover a peça em X, Y ou Z move/estica os suportes juntos mantendo as bases na placa; alterar rotação ou escala limpa automaticamente os suportes antigos.

### 3. Vazar Peça (*Hollowing*), Furos de Drenagem & Inspeção Interna
- **Hollowing via Voxel SDF + *Surface Nets*:** gera a cavidade interna com espessura de parede configurável (`1.0 mm` – `4.5 mm`) preservando 100% dos detalhes externos da peça e recalculando a economia de resina na hora.
- **Furos de Drenagem Reais (CSG):** clique diretamente na superfície da peça no 3D para perfurar fisicamente a parede até a cavidade interna (`Ø 2.0 mm` – `7.0 mm`).
- **Inspeção Interna Confiável:** slider de **Corte Horizontal (Z)** com **preenchimento sólido via GPU Stencil** (mostrando a espessura real da parede) e **Modo Raio-X**.

### 4. Orientação, Corte & Segurança
- **Rotação Ideal Automática + Botão Mágica (estilo Lychee):** avalia dezenas de orientações 3D protegendo áreas de alto detalhe (rostos, dedos, pontas de penas) e minimizando ilhas e sucção no FEP.
- **Trava de Segurança de Placa (`Z ≥ 0`):** impede em tempo real que qualquer peça (mesmo rotacionada) afunde abaixo da mesa de impressão.
- **Corte com Pino de Encaixe (*Cut & Key*):** divide peças grandes horizontalmente já gerando pino cilíndrico + encaixe com folga de `0,25 mm`, podendo enviar a metade superior automaticamente para uma nova placa.
- **Produtividade:** `Ctrl+Z` / `Ctrl+Y` (Desfazer/Refazer) e **Salvar / Abrir Projeto (`.resinflow`)**.

### 5. Fatiador GPU & Exportação Nativa `.ctb`
- **Fatiamento Camada a Camada na GPU (WebGL Stencil):** fatia modelos, cavidades vazadas, furos de drenagem e suportes com precisão real.
- **Anti-Aliasing GPU (`1x / 2x / 4x`):** supersampling sub-pixel gravado em 7 bits de cinza no formato RLE7 do `.ctb`.
- **Diagnóstico Pós-Fatiamento (estilo UVtools):**
  - **Detecção de Ilhas** (destaque em vermelho) com correção em 1 clique (**Suportar** ou **Limpar Pixels Soltos**).
  - **Detecção de Ventosas (*Suction Cups*)** (destaque em roxo) apontando exatamente as camadas com bolsões fechados de sucção no FEP.
- **Bloqueio de Segurança Pré-Fatiamento:** destaca em vermelho peças fora da mesa e bloqueia a exportação `.ctb` até o ajuste (com botão **Auto-Centralizar na Mesa** em 1 clique).
- **Exportação Flexível:** exporta `.ctb` v2 nativo (com miniatura 3D RGB565 para a tela da impressora), **exportação em lote** de todas as placas de uma vez, ou exportação da placa suportada em `.stl`.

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
| `Q` | Ferramenta Selecionar |
| `W` | Mover modelo (Gizmo 3D) |
| `E` | Rotacionar modelo (Gizmo 3D) |
| `R` | Escalar modelo (Gizmo 3D) |
| `Shift + Clique` | Selecionar múltiplos suportes (para Fundir / Conectar) |
| `Delete` / `Backspace` | Remover modelo ou suportes selecionados |
| `Ctrl + Z` | Desfazer |
| `Ctrl + Y` / `Ctrl + Shift + Z` | Refazer |

---

## Arquitetura do Projeto

```text
src/
├── components/
│   ├── TopBar.tsx                  # Abas multi-placas, Undo/Redo, .resinflow, STL e Fatiar (.ctb)
│   ├── LeftToolbar.tsx             # Ferramentas 3D, suportes manuais, furos, Raio-X e Overhangs
│   ├── Viewport3D.tsx              # Loop WebGL, interações 3D, pincel de pintura e gizmos
│   ├── RightPanel.tsx              # Container do inspetor lateral e seletor de abas
│   ├── SlicePreviewModal.tsx       # Preview 2D LCD, ilhas, ventosas, AA e exportação .ctb em lote
│   ├── inspector/                  # Módulos do painel lateral direito
│   │   ├── ConsolidatedSummary.tsx # KPIs consolidados de resina, tempo e custo
│   │   ├── SupportsTab.tsx         # Presets, geração inteligente e fusão manual de suportes
│   │   ├── HollowTab.tsx           # Vazamento, furos de drenagem e corte de inspeção
│   │   ├── PaintSplitCard.tsx      # Pincel 3D, Auto-Pintar, Unificar regiões e Dividir Peça
│   │   ├── ModelTab.tsx            # Dimensões exatas (mm), Single/Multi, Auto-Orientar e Cut & Key
│   │   └── PrinterTab.tsx          # Perfis de impressora, camada, exposição e custo da resina
│   └── viewport/                   # Módulos auxiliares do Viewport 3D
│       ├── buildPlateStage.ts      # Construtor Three.js puro (mesa, modelos, suportes, rafts, stencil)
│       └── ViewportOverlays.tsx    # HUD superior, banners de ferramentas, legenda e dropzone
├── engine/
│   ├── geometryUtils.ts            # Loaders STL/OBJ, volume exato, raft 45° e exportador STL
│   ├── supportEngine.ts            # Análise BVH, árvores fundidas, conexões cruzadas e mini-suportes
│   ├── hollowEngine.ts             # Voxel SDF + Surface Nets + CSG para furos de drenagem
│   ├── paintSplitEngine.ts         # Segmentação automática, pincel 3D e divisão com fechamento de malha
│   ├── orientEngine.ts             # Auto-orientação 3D protegendo detalhes e pontas
│   ├── cutEngine.ts                # Corte horizontal CSG com pino/encaixe (Cut & Key)
│   ├── nestingEngine.ts            # Empacotamento 2D compacto multi-placas e checagem de limites
│   ├── gpuSlicer.ts                # Fatiador WebGL Stencil, AA 1x/2x/4x, ilhas e ventosas
│   ├── ctbExporter.ts              # Codificador binário CTB v2 (RLE7 + miniatura RGB565)
│   ├── metrics.ts                  # Cálculo de resina, camadas, tempo e custo
│   └── projectIO.ts                # Serialização / carregamento de projetos .resinflow
├── store/
│   ├── useSlicerStore.ts           # Composição Zustand dos slices
│   ├── storeHelpers.ts             # Tipos de estado, snapshots Undo/Redo e helpers compartilhados
│   └── slices/
│       ├── plateSlice.ts           # Placas, seleção Single/Multi, histórico e salvar/carregar
│       ├── modelSlice.ts           # Modelos, dimensões proporcionais, escala multi-placa, nesting e corte
│       ├── hollowAndPaintSlice.ts  # Vazamento, furos de drenagem e pintura/divisão de regiões
│       └── supportSlice.ts         # Geração, edição manual (A/X), fusão e conexão de suportes
└── types/
    └── slicer.ts                   # Interfaces e perfis de impressoras/suportes
```

## Stack Tecnológica
- **React 18 + TypeScript + Vite**
- **Three.js** (`three-mesh-bvh`, `three-bvh-csg`)
- **Zustand** (gerenciamento de estado)
- **Tailwind CSS v4** + **Lucide Icons**
