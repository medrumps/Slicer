# ResinFlow — Slicer Web Multi-Placas SLA/MSLA

Slicer web local para impressão 3D em resina (pré-configurado para **Creality LD-002H** `130 × 82 × 160 mm`, `2560 × 1620 px`, saída `.ctb`), com foco em workflow multi-placas, suportes econômicos e fatiamento acelerado por GPU.

## Recursos
- **Multi-Placas & Cálculo Consolidado:** prepare várias mesas simultaneamente com soma em tempo real de resina (mL), tempo estimado e custo (R\$).
- **Suportes Inteligentes & Econômicos:** detecção de ilhas e overhangs via BVH, fusão em árvore, conexões cruzadas (*cross-bracing*), mini-suportes (peça-para-peça), suportes internos e raft unificado chanfrado a 45°.
- **Vazar Peça (Hollowing) & Furos de Drenagem:** cavidade interna via Voxel SDF + *Surface Nets*, furos físicos via CSG, corte horizontal Z com tampa sólida via GPU Stencil e modo Raio-X.
- **Rotação Ideal & Segurança:** auto-orientação protegendo detalhes/pontas, trava de segurança `Z ≥ 0` (peça nunca afunda na placa), corte com pino de encaixe (*Cut & Key*), auto-nesting 2D compacto e `Ctrl+Z` / `Ctrl+Y`.
- **Fatiador GPU & Exportação `.ctb`:** fatiamento por camada na GPU com Anti-Aliasing (`1x / 2x / 4x`), detecção de ilhas e ventosas (*suction cups*) pós-fatiamento, bloqueio de segurança para peças fora da mesa, exportação nativa `.ctb` (individual ou em lote) e salvar/abrir projeto (`.resinflow`).

## Como rodar localmente
```bash
npm install
npm run dev
```
Acesse `http://127.0.0.1:5173/`.
