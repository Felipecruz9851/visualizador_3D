---
tipo: estudo_viabilidade
projeto: Visualizador-3D
status: revisao_equipe
data: 2026-11-30
tags:
  - arquitetura
  - viabilidade
  - parametrico
  - plano-de-corte
---

# Viabilidade Técnica e Arquitetura — Configurador Paramétrico 3D e Lista de Corte

> [!IMPORTANT]
> **Veredito Executivo:** Tentar parametrizar diretamente arquivos `.glb` prontos (escalando malhas) ou processar arquivos `.step` via kernel CAD no servidor a cada interação de usuário **quebra o projeto**. A arquitetura viável e de alto retorno para o `Visualizador-3D` é o modelo de **duas velocidades**: **Ingestão Offline no Rhinoceros 8 (RhinoPython)** gerando um *Blueprint Paramétrico JSON* + malhas limpas → **Runtime Web a 60 fps** no Three.js (`PANEL` procedural + `STRETCH` por planos de deformação + `STATIC` rígido) → **Saída Fabril Determinística no Backend Python** (Lista de Corte JSON/CSV + Prancha Técnica PDF/SVG com vistas ortogonais cotadas).

---

## 1. Resumo Executivo e Decisões Alinhadas

Este documento consolida a análise de viabilidade técnica cruzada com a arquitetura real do repositório e as 10 definições operacionais fechadas em entrevista técnica (`/grill-me`):

| # | Eixo de Decisão | Definição Alinhada (Escopo v1) | O Que Fica Explicitamente Fora da v1 |
| :- | :--- | :--- | :--- |
| 1 | **Perfil do Catálogo** | Portfólio misto (~50% marcenaria retilínea/modular e ~50% móveis com curvas, pés inclinados, madeira maciça ou estofados). | Parametrização geométrica de móveis orgânicos, estofados ou de formas livres. |
| 2 | **Origem CAD** | Modelos nascem internamente no **Rhinoceros 8** (com suporte a scripts RhinoPython / Grasshopper). | Ingestão universal de múltiplos CADs externos via `.step` no servidor. |
| 3 | **Estratégia Geométrica** | **100% Motor Web Híbrido** (`PANEL` + `STRETCH` + `STATIC`) rodando a 60 fps no navegador. | Servidor `Rhino.Compute` / Grasshopper online ou OpenCASCADE em tempo real. |
| 4 | **Pipeline de Ingestão** | Script exportador direto no **Rhinoceros 8 (RhinoPython)** lendo B-Rep nativo para gerar `blueprint_draft.json` + `.glb` em `mm`. | Parser `.step` com `cadquery-ocp` / `build123d` no backend Python. |
| 5 | **Entregável Fabril (MVP)** | **Lista de Corte / BOM exata** (JSON + CSV) + **Prancha Técnica PDF/SVG** com 3 vistas ortogonais 2D cotadas (frontal, lateral, superior). | Otimizador de chapas (*nesting* 2D), integração proprietária fechada e furação CNC automática (DXF). |
| 6 | **Público-Alvo & Persistência** | **Uso interno** (engenharia, comercial/orçamento e PCP), com limites configurados e persistência de **"Configurações / Pedidos"** ligados ao `Modelo3D` base. | Portal público sem trava técnica ou duplicação de ERP/precificação/estoque. |
| 7 | **Authoring (Cadastro)** | **Híbrido enxuto**: RhinoPython gera rascunho + tela técnica na web com formulários/JSON validado ao vivo, sliders de teste, planos `STRETCH` visuais (`@react-three/drei`) e alerta de colisão. | Editor visual *drag-and-drop* completo ("mini-Promob") para criar regras do zero sem JSON/formulário. |
| 8 | **Profundidade da DSL v1** | **DSL Enxuta v1 (`schema_version: "1.0"`)**: dimensões, amarrações de posição (X/Y/Z), limites `min`/`max` (incluindo chapa útil) e desconto de fita de borda. | Peças condicionais (`if`/`visible`), ferragens discretas (`step_down`) e arrays dinâmicos (`repeat_count`) — planejados para `v1.1`. |
| 9 | **Fronteira Arquitetural** | Módulo **opt-in dentro do `Visualizador-3D`**: modelos estáticos continuam idênticos; modelos com Blueprint ativam edição de medidas, lista de corte e vistas 2D, precedido de emenda `MAJOR` na `./.specify/memory/constitution.md`. | Serviço/repositório separado ou alteração retroativa nos modelos estáticos existentes. |
| 10 | **Acabamentos em Configurações** | Na v1, cada configuração salva persiste **apenas os parâmetros de medida** e herda os acabamentos/sentidos de veio cadastrados nas peças do `Modelo3D` base. | Sobrescrita de acabamentos por pedido/configuração individual na v1. |

---

## 2. Alavancagem do Código Existente (`Visualizador-3D`)

Diferente de um projeto construído do zero, o `Visualizador-3D` já possui cerca de 40% da fundação técnica crítica implementada e validada por testes automatizados:

| Capacidade Necessária | Implementação Já Existente no Repositório | Como Será Reaproveitada |
| :--- | :--- | :--- |
| **Projeção UV métrica (sem esticar textura)** | `./frontend/src/three/materialResolver.ts` (`createBoxProjectedGeometry` com `mode: "metric"`) | Evita que a madeira estique ao alterar o comprimento de chapas `PANEL` e `STRETCH`, aplicando mapeamento proporcional às dimensões físicas reais. |
| **Orientação física de veio independente de eixos globais** | `./frontend/src/three/grainOrientation.ts` (`computeGrainOrientation` com `sentido_veio` e `angulo_veio_graus`) | Garante alinhamento visual coerente em peças rotacionadas e fornece a trava correta de sentido de veio (`comprimento` vs. `largura`) na Lista de Corte. |
| **Manipulação segura do grafo `useGLTF`** | `./frontend/src/three/explodeEngine.ts` (`restLocalPositionMap` em `WeakMap` + ordem top-down com `parent.worldToLocal()`) | Padrão comprovado para aplicar translações hierárquicas sem corromper o cache global compartilhado do `@react-three/drei`. |
| **Armazenamento canônico em milímetros e subconjuntos** | `./backend/app/modules/pecas/models.py` (`subconjuntos_3d`, `pecas_3d` com `Numeric(12, 4)` em `mm`, `peca_atributos_3d`) | Elimina erros silenciosos de conversão (`m`/`cm`/`mm`) no banco e fornece o agrupamento natural de blocos móveis (ex.: `gaveteiro_esq`, `gaveteiro_dir`). |
| **Extração determinística e contrato de escala** | `./backend/app/modules/glb_inspector/extractor.py` (`GLTF_METERS_TO_MM = 1000.0`, travessia DFS e validação estrita) | Mantém compatibilidade completa para modelos estáticos e serve de base de validação para ativos `.glb` parciais exportados pelo Rhino. |

---

## 3. Análise de Viabilidade, Pontos Críticos e Mitigações Obrigatórias

### 3.1 Governança e Fronteira de Responsabilidade (`constitution.md`)
- **Risco:** O Princípio I de `./.specify/memory/constitution.md` restringe o `Visualizador-3D` a metadados puramente visuais, vedando replicação de regras de produção. Ao gerar **Lista de Corte** e **Prancha Técnica 2D**, um desvio de 1 mm deixa de ser defeito cosmético e gera perda de chapa na seccionadora.
- **Mitigação Obrigatória:** Antes de iniciar a implementação da feature paramétrica, aprovar uma emenda `MAJOR` via `/speckit-constitution` explicitando o módulo **opt-in** de Engenharia Paramétrica, sua fronteira com o ERP/PCP externo (sem estoque/preço/prazo) e o requisito de versionamento imutável de Blueprints por pedido.

### 3.2 Canal RhinoPython vs. OpenCASCADE (`.step`) no Servidor
- **Risco:** `./backend/pyproject.toml` já utiliza `usd-core>=24.8` (OpenUSD em C++) rodando em ambiente Windows + Python 3.11+ + Uvicorn. Instalar `cadquery-ocp` ou `build123d` (OpenCASCADE, +500–700 MB) no mesmo processo introduz risco severo de conflito de DLLs nativas (`tbb.dll`, OpenMP, MSVC runtime), alto consumo de RAM e risco de *segfault* derrubar a API.
- **Mitigação Adotada:** Como os modelos nascem internamente no **Rhinoceros 8**, o extrator **RhinoPython** lê diretamente a geometria B-Rep nativa no desktop do projetista (faces planas paralelas, espessura real, OBB local, camadas/subconjuntos e nomes lógicos) e exporta `blueprint_draft.json` + `.glb` já higienizado. O servidor Python permanece leve, determinístico e livre de OpenCASCADE.

### 3.3 Risco de *Split-Brain* Matemático (Frontend TS vs. Backend Python)
- **Risco:** Implementar regras em TypeScript para o preview a 60 fps e reimplementá-las manualmente em Python para a Lista de Corte gera divergência inevitável de arredondamento (`float` IEEE-754 vs. `Decimal`), precedência ou validações.
- **Mitigação Obrigatória:**
  1. Adotar uma **DSL declarativa única em JSON** (AST restrita — **sem `eval()`** por segurança), suportando na v1 apenas expressões aritméticas (`+`, `-`, `*`, `/`, `min`, `max`, `round`, `floor`, `ceil`) e referências nominais a parâmetros e variáveis derivadas.
  2. Manter avaliadores paralelos em TypeScript e Python governados por uma **suíte compartilhada de testes *Golden Master*** (`shared/parametric_fixtures/*.json`) rodada simultaneamente em `vitest` e `pytest`, exigindo `|ts - py| <= 0.01 mm`.
  3. O **Backend Python é a autoridade oficial**: ao salvar configuração ou exportar Lista de Corte/PDF, o backend recalcula tudo a partir dos parâmetros recebidos e grava/retorna o *snapshot* oficial.

### 3.4 Armadilhas Geométricas do `STRETCH` (3D 9-Slice) e Pipeline Three.js
Mover vértices em torno de um plano de corte (`coord > cut ? +delta/2 : -delta/2`) resolve bordas chanfradas e perfis de ponta sem escalar a peça inteira, mas exige 4 travas rígidas no runtime WebGL:
1. **Proteção contra inversão de malha (*Self-Intersection*):** Todo eixo `STRETCH` deve declarar `margin_neg` e `margin_pos` (zonas rígidas intocáveis nas extremidades). O solver deve bloquear qualquer medida inferior a `margin_neg + margin_pos + 10 mm`.
2. **Proibição em geometrias diagonais/orgânicas contínuas:** Arestas inclinadas (ex.: pé palito em ângulo) ou furos centrados atravessando o plano de corte distorcem ao mover vértices. Peças assim devem ser `STATIC`, `PANEL` ou permanecer fora do catálogo paramétrico v1.
3. **Ordem determinística do pipeline de cena:** Hoje `./frontend/src/three/materialResolver.ts` clona `BufferGeometry` para UV planar e `./frontend/src/three/explodeEngine.ts` captura `restBoxByNodeName` na montagem inicial. No modo paramétrico, o pipeline por peça deve obedecer rigorosamente esta sequência:
   `Geometria Base Imutável (cache)` → **1. Estágio Paramétrico** (`PANEL` `BoxGeometry` / `STRETCH` offset em buffer + recompute `Box3`/`Sphere`) → **2. Estágio de Material** (UV métrico + acabamento PBR) → **3. Estágio de Vista Explodida** (calculado sobre as `restBoxes` atualizadas).
4. **Performance a 60 fps no arraste de sliders:** Proibido instanciar `new THREE.BoxGeometry()` ou `geometry.clone()` a cada frame de arraste. Pré-alocar o atributo `position` (`Float32Array`) da geometria ativa por peça e atualizar coordenadas in-place com `needsUpdate = true`, recalculando UV métrico e `boundingBox` sem alocação de objetos por tick.

### 3.5 Conciliação Não-Destrutiva em Revisões do CAD
- **Risco:** Se fórmulas e amarrações apontarem diretamente para `node_name_3d` do `.glb`, uma simples renomeação de objeto no Rhino 8 quebra todas as regras no reupload.
- **Mitigação Obrigatória:** Todas as regras do Blueprint referenciam um identificador lógico estável (`part_key`). O vínculo com o nó do arquivo `.glb` (`node_name_3d`) permanece na tabela `pecas_3d`, preservando o fluxo atual de conciliação não-destrutiva (`ativa`, `pendente_revisao`, `ausente_no_3d`, `ignorada`) quando uma nova revisão de malha for enviada.

### 3.6 Precisão Fabril: Medida Nominal (3D) vs. Medida Bruta (Corte)
- **Risco:** Exportar diretamente as dimensões da caixa 3D para a seccionadora gera erro de montagem quando há fita de borda. Exemplo: uma porta acabada de `450,0 mm` com fita de `1,0 mm` na esquerda e na direita precisa ser cortada com **`448,0 mm` brutos** no comprimento/largura correspondente.
- **Mitigação Obrigatória:** O modelo da Lista de Corte separa explicitamente:
  - `nominal_mm` (`dim_l`, `dim_a`, `dim_p` acabadas exibidas no 3D e nos desenhos cotados);
  - `edge_banding_mm` (`front`, `back`, `left`, `right`, podendo ser `0`, `0.45`, `1.0`, `2.0`);
  - `cut_mm` (`corte_comprimento`, `corte_largura` = medida nominal descontando as fitas opostas aplicadas);
  - Validação automática de **envelope útil de chapa comercial** (padrão configurável `2720 × 1820 mm`, considerando orientação do veio).

### 3.7 Auto-Cotagem 2D (SVG/PDF) sem Poluição Visual
- **Risco:** Tentar cotar automaticamente cada chapa interna em vistas ortogonais gera dezenas de linhas cruzadas e textos ilegíveis sobrepostos.
- **Mitigação v1:** Adotar **camadas determinísticas de cotagem** nas 3 vistas ortogonais (Frontal `X×Y`, Lateral `Z×Y`, Superior `X×Z`):
  - **Camada 1 (Externa):** Largura Total, Altura Total e Profundidade Total;
  - **Camada 2 (Subconjuntos e Vãos):** Larguras e alturas dos subconjuntos principais (ex.: `gaveteiro_esq`, `vao_central`, `gaveteiro_dir`) posicionadas por *lanes* externas com espaçamento fixo em mm;
  - **Tabela Técnica Associada:** Cada peça recebe um índice numérico (`#01`, `#02`...) desenhado no centroide da projeção e referenciado na tabela da mesma prancha PDF/SVG.

---

## 4. Arquitetura Alvo & Contratos Técnicos (v1)

```mermaid
flowchart LR
    subgraph "1. Ingestão Offline (Rhinoceros 8)"
        RHINO["Modelo B-Rep Rhino 8"] --> SCRIPT["Script RhinoPython"]
        SCRIPT --> DRAFT["blueprint_draft.json"]
        SCRIPT --> GLB_OUT["Ativos .glb (STRETCH e STATIC)"]
    end

    subgraph "2. Backend Python (FastAPI + DB)"
        DRAFT --> API["API Paramétrica + Validador DSL v1"]
        GLB_OUT --> STORE["Storage Atômico (storage/)"]
        API --> DB["SQLite / PostgreSQL (modelos, blueprints, configuracoes)"]
        API --> SOLVER_PY["Solver DSL Python (Autoridade Oficial)"]
        SOLVER_PY --> BOM["Exportador Lista de Corte (JSON / CSV)"]
        SOLVER_PY --> DRAW["Gerador Prancha 2D (SVG / PDF Cotado)"]
    end

    subgraph "3. Frontend Vite + React + R3F (60 fps)"
        API --> SOLVER_TS["Solver DSL TS (Paridade Golden-Master)"]
        STORE --> PIPELINE["Pipeline 3D: Base -> PANEL/STRETCH/STATIC -> UV Métrico -> Explode"]
        SOLVER_TS --> PIPELINE
        UI["Configurador + Authoring Enxuto + Alerta de Colisão"] --> SOLVER_TS
    end
```

### 4.1 Contrato da DSL Enxuta v1 (`schema_version: "1.0"`)

Abaixo está o contrato representativo para o caso piloto da escrivaninha com gaveteiros laterais, aderente à decisão de manter a **v1 enxuta** (sem `if`, `step_down` ou `repeat_count`, reservados para `v1.1`):

```json
{
  "schema_version": "1.0",
  "unit": "mm",
  "sheet_limits_mm": { "max_length": 2720, "max_width": 1820 },
  "parameters": [
    { "key": "largura", "label": "Largura Total", "min": 1200, "max": 2200, "step": 10, "default": 1600 },
    { "key": "profundidade", "label": "Profundidade", "min": 500, "max": 800, "step": 10, "default": 600 },
    { "key": "altura", "label": "Altura Total", "min": 720, "max": 780, "step": 5, "default": 750 },
    { "key": "largura_gaveteiro", "label": "Largura dos Gaveteiros", "min": 350, "max": 500, "step": 10, "default": 450 }
  ],
  "derived": {
    "esp_tampo": "25",
    "esp_caixa": "18",
    "prof_gaveteiro": "profundidade - 20",
    "vao_central": "largura - (2 * largura_gaveteiro)"
  },
  "constraints": [
    { "expr": "vao_central >= 500", "message": "O vão central mínimo para cadeira é de 500 mm." },
    { "expr": "largura <= 2720", "message": "A largura do tampo excede o comprimento útil da chapa (2720 mm)." }
  ],
  "parts": [
    {
      "part_key": "tampo",
      "subconjunto": "tampo",
      "behavior": "STRETCH",
      "stretch_planes": {
        "x": { "cut": 0, "margin_neg": 60, "margin_pos": 60 },
        "z": { "cut": 0, "margin_neg": 60, "margin_pos": 60 }
      },
      "size": { "x": "largura", "y": "esp_tampo", "z": "profundidade" },
      "position": { "x": "0", "y": "altura - esp_tampo", "z": "0" },
      "cut_list": {
        "include": true,
        "thickness_mm": 25,
        "edge_banding_mm": { "front": 1.0, "back": 0.45, "left": 1.0, "right": 1.0 }
      }
    },
    {
      "part_key": "gaveteiro_esq_lateral_ext",
      "subconjunto": "gaveteiro_esq",
      "behavior": "PANEL",
      "size": { "x": "esp_caixa", "y": "altura - esp_tampo", "z": "prof_gaveteiro" },
      "position": { "x": "0", "y": "0", "z": "10" },
      "cut_list": {
        "include": true,
        "thickness_mm": 18,
        "edge_banding_mm": { "front": 1.0, "back": 0, "left": 0, "right": 0 }
      }
    },
    {
      "part_key": "gaveteiro_dir_lateral_ext",
      "subconjunto": "gaveteiro_dir",
      "behavior": "PANEL",
      "size": { "x": "esp_caixa", "y": "altura - esp_tampo", "z": "prof_gaveteiro" },
      "position": { "x": "largura - esp_caixa", "y": "0", "z": "10" },
      "cut_list": {
        "include": true,
        "thickness_mm": 18,
        "edge_banding_mm": { "front": 1.0, "back": 0, "left": 0, "right": 0 }
      }
    },
    {
      "part_key": "puxador_dir_01",
      "subconjunto": "gaveteiro_dir",
      "behavior": "STATIC",
      "position": { "x": "largura - (largura_gaveteiro / 2)", "y": "580", "z": "prof_gaveteiro + 10" },
      "cut_list": { "include": false, "hardware_sku": "PUX-128-PRETO", "qty": 1 }
    }
  ]
}
```

> [!NOTE]
> **Evolução prevista para `DSL v1.1` (retrocompatível):** inclusão das funções `if(cond, a, b)`, `step_down(valor, [degraus])` (para corrediças discretas `300..500 mm`), campo `visible` por peça (ex.: travessa estrutural para vãos > 1200 mm) e `repeat_count` (prateleiras/gavetas dinâmicas).

### 4.2 Contrato do Script Exportador no Rhinoceros 8 (RhinoPython)
1. **Entrada no Rhino:** Projeto organizado por camadas/blocos representando subconjuntos (ex.: `Tampo`, `Gaveteiro_Esq`, `Gaveteiro_Dir`, `Ferragens`) com `UnitSystem = Millimeters`.
2. **Inspeção B-Rep nativa:** Para cada objeto sólido/polissuperfície:
   - Extrai OBB local, espessura exata (menor distância entre faces planas opostas) e coordenadas em `mm`;
   - Classifica automaticamente como candidato `PANEL` (6 faces planas ortogonais sem chanfros/raios), `STRETCH` (peça prismática com bordas perfiladas) ou `STATIC` (ferragens, puxadores, pés);
   - Lê metadados opcionais via `UserText` (`part_key`, `edge_banding`, `behavior`) quando já anotados pelo projetista.
3. **Saída:** Gera simultaneamente o arquivo `.glb` (convertendo metros glTF corretamente) e o `blueprint_draft.json` com `part_key` estáveis mapeados para os `node_name_3d` exportados.

### 4.3 Extensão Relacional Proposta (Portável SQLite WAL ↔ PostgreSQL 15+)
Sem alterar o comportamento dos modelos estáticos atuais:
- **`parametric_blueprints`** (`1:N` com `modelos_3d`, ativo por versão):
  - `id` (`UUID`), `modelo_id` (`FK modelos_3d.id ON DELETE CASCADE`), `versao` (`Integer >= 1`), `schema_version` (`String(16)`), `blueprint_json` (`JSON/JSONB`), `ativo` (`Boolean`), `created_at` / `updated_at`.
- **`configuracoes_parametricas`** ("Configurações / Pedidos" salvos pelo time interno):
  - `id` (`UUID`), `modelo_id` (`FK`), `blueprint_id` (`FK`), `blueprint_versao` (`Integer`), `codigo_referencia` (`String(100)`), `nome` (`String(200)`), `parametros_json` (`JSON/JSONB` — apenas medidas escolhidas), `snapshot_calculado_json` (`JSON/JSONB` — resultado oficial validado pelo Python para auditoria fabril), `observacoes` (`Text`), `created_at` / `updated_at`.
- **`pecas_3d`** (extensão aditiva opcional):
  - `part_key` (`String(120)`, único parcial por `modelo_id` quando não nulo) para blindar as fórmulas contra renomeações de nós CAD.

### 4.4 Contrato das Saídas Fabris v1
1. **Lista de Corte JSON & CSV Estruturado (`UTF-8 BOM`, separador `;` para Excel PT-BR):**
   - Colunas mínimas: `configuracao_codigo`, `item_num`, `part_key`, `subconjunto`, `descricao_peca`, `comportamento`, `qtd`, `material_acabamento`, `codigo_acabamento`, `espessura_mm`, `nominal_comp_mm`, `nominal_larg_mm`, `fita_frente_mm`, `fita_fundo_mm`, `fita_esq_mm`, `fita_dir_mm`, `corte_comp_mm`, `corte_larg_mm`, `sentido_veio`, `observacoes`.
2. **Prancha Técnica SVG / PDF (A4/A3 Paisagem):**
   - Cabeçalho com código do modelo, código da configuração/pedido, versão do blueprint, data/hora e medidas globais (`L × A × P` em `mm`);
   - 3 vistas ortogonais escaladas (Frontal, Lateral Direita, Superior) geradas no backend Python a partir das caixas calculadas pelo Solver, com camadas de cotas externas e índices `#01..#NN`;
   - Tabela resumo de peças e ferragens acoplada na prancha.

---

## 5. Roadmap em Fases com Critérios Go/No-Go

| Fase | Escopo | Esforço Estimado | Critério Objetivo de Aprovação (Go/No-Go) |
| :--- | :--- | :--- | :--- |
| **Fase 0 — PoC do Motor e Lista de Corte** | DSL Enxuta v1 + Solver TS/Python com suíte *Golden Master* + pipeline Three.js (`PANEL` + `STRETCH` + `STATIC`) integrado a `materialResolver` e `explodeEngine` + **1 móvel piloto real** (escrivaninha) + exportação Lista de Corte JSON/CSV. | **3 a 4 semanas** | Sliders rodam a 60 fps sem distorcer bordas nem textura de madeira; paridade `TS == Python` <= `0.01 mm`; lista de corte conferida 100% pela marcenaria. |
| **Fase 1 — Extrator RhinoPython & Ingestão** | Script RhinoPython para Rhinoceros 8 gerando `blueprint_draft.json` + `.glb` + endpoint/UI de importação de Blueprint com preservação de `part_key` na conciliação. | **2 a 3 semanas** | 5 móveis reais do catálogo retilíneo exportados do Rhino 8 e importados com menos de 15% de ajuste manual. |
| **Fase 2 — Authoring Enxuto, Configurações Salvas e Prancha 2D** | Tela técnica na aba `/modelos` (formulários + editor JSON validado ao vivo + helpers visuais de planos `STRETCH` e alerta de colisão AABB) + CRUD de `configuracoes_parametricas` + gerador SVG/PDF de vistas ortogonais cotadas. | **4 a 6 semanas** | Projetista cadastra novo móvel modular em até 2 horas; comercial/engenharia salva configurações e imprime prancha 2D + CSV aprovados pelo PCP. |
| **Fase 3 — Evolução `DSL v1.1` & Integração Fabril** | Suporte a `if`/`visible`, `step_down` (corrediças) e `repeat_count` (prateleiras/gavetas), adaptadores de exportação para otimizador de chapas da fábrica (se necessário) e avaliação de DXF/CNC. | **Sob demanda** | Validado somente após adoção estável das Fases 0–2 em produção. |

---

## 6. Pré-Requisitos de Governança e Próximos Passos

1. **Revisão Interna (Este Documento):** Validar com engenharia/marcenaria e comercial as premissas de fita de borda, tolerância de chapa e o recorte dos ~50% retilíneos na v1.
2. **Emenda Constitucional (`/speckit-constitution`):** Atualizar `./.specify/memory/constitution.md` (`v1.0.0 → v2.0.0`) incorporando o domínio opt-in de Parametrização e Saída Técnica de Corte/Desenho 2D.
3. **Ciclo Spec Kit (`002-configurador-parametrico`):** Executar `/speckit-specify` → `/speckit-plan` → `/speckit-tasks` cobrindo inicialmente a **Fase 0** como marco validado em fábrica.

---

## Conexões do Grafo

- [[Index_Visualizador-3D]]
- [[LOGBOOK_INDEX]]
- [[2026-11-30]]
