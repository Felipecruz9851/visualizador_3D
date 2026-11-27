# UI Layout & Design System Contract (Stitch + Lider Design)

**Feature Branch**: `001-visualizador-modelos-3d`  
**Date**: 2026-11-26  
**Status**: Approved Design Contract  
**Aligned With**: [spec.md](../spec.md) (`FR-001`–`FR-016`, `SC-001`–`SC-007`), [constitution.md](../../../.specify/memory/constitution.md) (Principles I–VI), [openapi.yaml](./openapi.yaml), [data-model.md](../data-model.md)

---

## 1. Stitch Project & Design System Metadata

| Artifact | Resource / Identifier | Notes |
| :--- | :--- | :--- |
| **New Stitch Project Title** | `Visualizador-3D — Lider Design` | Target DESKTOP workspace |
| **New Stitch Project ID** | `4534708172598252225` | Resource: `projects/4534708172598252225` |
| **Base Source Project** | `projects/12882425912255927917` | `"Lider Design — Design System Oficial (Base)"` (`assets/8cb54ebd2d344461b04befa5935cf11c`) |
| **Attached Design System Asset ID** | `assets/9f60585f0d2944e4a0eebeb6549463bf` | `"Lider Design — Oficial"` (`version: 1`, `DESIGN.md` source screen `projects/4534708172598252225/screens/8616970540085595958`) |

### Generated DESKTOP Screens

| # | Screen ID | Resource Name | Title | Resolution | Stitch Files (`html` / `screenshot`) | Local PNG Reference |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `0087b6cceac9459faeb1fc2a23f21944` | `projects/4534708172598252225/screens/0087b6cceac9459faeb1fc2a23f21944` | `Visualizador 3D — Lider Design` | `2560×2048` | `files/cfa940f9750a4f3194f3d5ff81ccadd3` / `files/c09b8d3905b642a08199dd9aff3bc066` | `stitch-screen-1-viewer.png` *(referência externa Stitch)* |
| 2 | `e5c2dc8c2a7c491f896dcad95917849a` | `projects/4534708172598252225/screens/e5c2dc8c2a7c491f896dcad95917849a` | `Modelos & Peças — Lider Design` | `2560×2454` | `files/4bc423a173b546b48174ee704c541f4b` / `files/544fc58ca3cd4dc8a26c3d76a78663f7` | `stitch-screen-2-models-parts.png` *(referência externa Stitch)* |
| 3 | `16fe45cc458b4af89db48aa4a1bfd280` | `projects/4534708172598252225/screens/16fe45cc458b4af89db48aa4a1bfd280` | `Catálogo de Acabamentos — Lider Design` | `2560×2968` | `files/1e899a4b46314532bb134c34c9d87ca9` / `files/83d29d9dadf84bb3bdd22c8e94ede27d` | `stitch-screen-3-finishes.png` *(referência externa Stitch)* |

> **Nota de Referência**: Os arquivos PNG listados acima são capturas geradas no projeto Stitch (`files/c09b8d39...`, `files/544fc58c...`, `files/83d29d9d...`) e não são versionados no repositório Git. Em qualquer divergência entre o HTML/PNG bruto exportado do Stitch e este contrato, **prevalece integralmente este documento** (ver §2.4).

---

## 2. Lider Design Token Table for Tailwind CSS

Design identity: *"Design com alma brasileira"* — warm Brazilian architectural modernism with flat hierarchy (`shadow-none` default cards), `1px solid #E7E5E4` hairlines, generous whitespace on a strict `4px` (`0.25rem`) grid, and `1440px` (`max-w-[90rem]`) centered container with `32px` outer gutters.

### 2.1 Color Tokens

| Token Name | Hex Value | Tailwind CSS Mapping | Semantic Role & Usage Rules |
| :--- | :--- | :--- | :--- |
| `brand-off-white` | `#F4F1EA` | `bg-brand-off-white` / `bg-[#F4F1EA]` | Primary workspace/canvas background, secondary linen button fill, table row hover |
| `surface` / `background` | `#FCF9F2` | `bg-surface` / `bg-[#FCF9F2]` | Light editorial base background |
| `surface-container-low` | `#F6F3EC` | `bg-studio` / `bg-[#F6F3EC]` | 3D viewport studio backdrop & subtle callout cards |
| `surface-card` | `#FFFFFF` | `bg-white` / `bg-[#FFFFFF]` | Flat card, table, drawer, and form input surfaces |
| `surface-subtle` | `#F5F5F4` | `bg-stone-100` / `bg-[#F5F5F4]` | Table uppercase header rows, input hover surface |
| `surface-muted` / `outline-subtle` | `#E7E5E4` | `border-stone-200` / `border-[#E7E5E4]` | Default `1px` card hairlines, table dividers, disabled backgrounds |
| `outline` | `#D6D3D1` | `border-stone-300` / `border-[#D6D3D1]` | Form input & select resting borders |
| `brand-off-black` / `outline-strong` | `#44403B` | `text-ink` / `bg-[#44403B]` / `border-[#44403B]` | Primary ink, headings, active selection (`1.5px`), primary solid CTA fill, outline button border |
| `primary` | `#2E2A26` | `text-[#2E2A26]` | Deep charcoal-brown high-contrast ink |
| `brand-eucalipto` | `#9A9A81` | `bg-[#9A9A81]` | Primary button hover sweep fill (**MUST** pair with `#44403B` text, never white text) |
| `brand-linho` | `#BBB7A4` | `bg-[#BBB7A4]` | Secondary button hover sweep fill, utility strips |
| `brand-secondary-medium` | `#13354F` | `text-[#13354F]` / `bg-[#13354F]` | Tertiary architectural navy accent, range slider thumbs |
| `surface-dark` | `#141E1E` | `bg-[#141E1E]` | Reserved strictly for dark focal dialogs/overlays (never global dark theme) |
| `on-surface-muted` | `#57534E` | `text-stone-600` / `text-[#57534E]` | Table header labels & small labels (`<=12px`) on `#F4F1EA` for WCAG AA contrast |
| `on-surface-subtle` | `#78716C` | `text-stone-500` / `text-[#78716C]` | Input placeholders, disabled text, secondary metadata on `#FFFFFF` |
| `success` / `success-container` | `#166534` / `#F0FDF4` | `text-[#166534] bg-[#F0FDF4] border-[#BBF7D0]` | `ativa` badge, reconciliation completed banner, zero-dependency finish badge |
| `warning` / `warning-container` | `#92400E` / `#FFFBEB` | `text-[#92400E] bg-[#FFFBEB] border-[#FDE68A]` | `pendente_revisao` badge, deletion protection warning banner (`pecas_vinculadas_count > 0`) |
| `error` / `error-container` | `#B91C1C` / `#FEE2E2` (borda `#FECACA`) | `text-[#B91C1C] bg-[#FEE2E2] border-[#FECACA]` | **Paleta Canônica Única de Erro**: `ausente_no_3d` badge, alertas `400`/`409`/`413`/`422` e erros de campo |
| `fallback-gray-neutral` | `#9CA3AF` | `bg-[#9CA3AF]` | **FR-010 Mandatory Fallback**: Standard neutral gray swatch & 3D PBR material when `tem_material_glb == false` and no catalog finish is linked |

> **Reconciliação do Token de Erro**: O asset `Lider Design — Oficial` (`assets/9f60585f0d2944e4a0eebeb6549463bf`) traz `#B91C1C` / `#FEE2E2` / `#FECACA` em `styleGuidelines` (§ *Semantic Banners & Badges*) e aliases Material-3 (`#BA1A1A` / `#FFDAD6` / `#93000A`) em `namedColors`/`designMd`. Para manter simetria exata com `success` (`#166534` / `#F0FDF4` / `#BBF7D0`) e `warning` (`#92400E` / `#FFFBEB` / `#FDE68A`), **este contrato adota exclusivamente `#B91C1C` (`error`), `#FEE2E2` (`error-container`) e `#FECACA` (`error-border`)** no `tailwind.config.ts` e em todos os componentes; `#BA1A1A`, `#FFDAD6`, `#93000A` e `#DC2626` NÃO devem ser usados.

### 2.2 Typography Tokens

| Token | Font Family | Size / Line Height | Weight | Tracking | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `display-xl` | `Instrument Serif` | `60px / 68px` | `400` (regular/italic only) | `-0.48px` | Hero display (never bolded) |
| `display-lg` | `Instrument Serif` | `48px / 56px` | `400` | `-0.40px` | Editorial page titles (`Catálogo de *Acabamentos*`) |
| `headline-lg` | `Instrument Serif` | `40px / 48px` | `400` | `-0.32px` | Section headings, inspection part title |
| `headline-md` | `Plus Jakarta Sans` | `30px / 36px` | `500` | `0px` | Modal / drawer headings |
| `title-lg` | `Plus Jakarta Sans` | `24px / 32px` | `500` | `0px` | Panel headers (`Peças do Modelo`, `Modelos Cadastrados`) |
| `title-md` | `Plus Jakarta Sans` | `18px / 28px` | `500` | `0px` | Card subheaders, form section headers |
| `body-lg` | `Plus Jakarta Sans` | `16px / 24px` | `400` | `-0.01em` | Lead descriptions |
| `body-md` | `Plus Jakarta Sans` | `14px / 20px` | `400` | `0px` | Body copy, table cells, navigation items |
| `body-sm` | `Plus Jakarta Sans` | `12px / 16px` | `400` | `0px` | Captions, helper text |
| `label-lg` | `Plus Jakarta Sans` | `14px / 20px` | `500` | `0px` | Buttons, tab triggers |
| `label-md` | `Plus Jakarta Sans` | `12px / 16px` | `500` | `0.2px` | Form field labels |
| `label-sm` | `Plus Jakarta Sans` | `11px / 16px` | `500` | `0.3px` | Uppercase table column headers (`#F5F5F4`), micro-labels |
| `mono-md` | `JetBrains Mono` | `13px / 18px` | `400` (`tabular-nums`) | `0px` | `cod_modelo`, `node_name_3d`, `codigo_acabamento`, `L × A × P` dimensions |
| `mono-sm` | `JetBrains Mono` | `11px / 16px` | `400` (`tabular-nums`) | `0px` | SHA-256 short hashes (`sha256:8f3a...`), `cor_hex`, compact badges |

### 2.3 Shape, Spacing & Elevation Tokens

- **Spacing Scale**: `4px` base (`xs: 4px`, `sm: 8px`, `md: 16px`, `lg: 24px`, `xl: 32px`, `2xl: 48px`, `3xl: 64px`); card padding `p-6` (`24px`); container `max-w-[1440px] mx-auto px-8`.
- **Border Radius**:
  - `rounded-none` (`0px`): Full-bleed bands.
  - `rounded-[2px]` (`2px`): Outline micro-buttons, compact table actions, filter chips.
  - `rounded` (`4px`, `DEFAULT`): Standard buttons, inputs, cards, panels, modals.
  - `rounded-lg` (`8px`): Embedded media previews / dropzone frames.
  - `rounded-full` (`9999px`): Circular color/finish swatches (`16×16px`), circular icon triggers (`36×36px`), status dots, slider thumbs (`12×12px`). **Obrigatório configurar `borderRadius.full = "9999px"` no `tailwind.config.ts`** (corrigindo o bug `"full": "0.75rem"` gerado nos HTMLs do Stitch).
- **Elevation & Interactive States**:
  - Default card: `shadow-none border border-[#E7E5E4] bg-[#FFFFFF] rounded`.
  - Active/selected item or card: `border-[1.5px] border-[#44403B]`.
  - Floating viewport pills / popovers: `shadow-[0_1px_2px_rgba(0,0,0,0.05),0_4px_8px_rgba(0,0,0,0.05)]`.
  - Modal / dialog: `shadow-[0_2px_1px_rgba(0,0,0,0.04),0_16px_32px_rgba(0,0,0,0.20)]`.
  - Input focus halo: `focus:border-[1.5px] focus:border-[#44403B] focus:shadow-[0_0_0_4px_rgba(68,64,59,0.10)] focus:outline-none`.
  - Primary solid button: `h-12 px-6 rounded bg-[#44403B] text-[#F4F1EA] text-sm font-medium transition-colors duration-[400ms] ease-out hover:bg-[#9A9A81] hover:text-[#44403B]`.
  - Secondary linen button: `h-12 px-6 rounded bg-[#F4F1EA] text-[#44403B] text-sm font-medium hover:bg-[#BBB7A4]`.
  - Outline button: `h-10 px-4 rounded-[2px] border border-[#44403B] text-[#44403B] text-sm font-medium hover:bg-[#44403B] hover:text-[#F4F1EA]`.
  - Disabled button: `bg-[#E7E5E4] text-[#78716C] cursor-not-allowed`.

### 2.4 Stitch HTML Overrides & Guardrails (Mandatory Implementation Rules)

Os arquivos HTML exportados do Stitch (`files/cfa940f9...`, `files/4bc423a1...`, `files/1e899a4b...`) contêm artefatos visuais gerados automaticamente que **divergem de `spec.md`, `constitution.md` ou `openapi.yaml`**. Implementadores **NUNCA** devem copiar esses trechos literalmente; as regras abaixo são obrigatórias:

| Escopo / Tela | Artefato Não-Conforme no HTML do Stitch | Regra Obrigatória deste Contrato (Override) | Requisito / Contrato |
| :--- | :--- | :--- | :--- |
| **Tokens Globais** (todas as telas) | `"borderRadius": { "full": "0.75rem" }` (`12px`); `designMd` com `#BA1A1A` / `#FFDAD6` | Configurar `borderRadius.full = "9999px"` no `tailwind.config.ts`; usar exclusivamente a paleta canônica de erro `#B91C1C` / `#FEE2E2` / `#FECACA` | §2.1, §2.3 |
| **Tela 1** (`0087b6cceac9459faeb1fc2a23f21944`) | Barra lateral extra fixa `w-64` (`"Estrutura da Cena"`, `"03 Níveis"`) criando 4 colunas | **REMOVER** a 4ª coluna; manter estritamente o layout arquitetônico de **3 colunas** (`PartsListPanel` \| `Viewport3D` \| `PartInspectorPanel`) | `FR-011`–`FR-014` |
| **Tela 1** (`0087b6cceac9459faeb1fc2a23f21944`) | CTA primário `"Exportar Cena"` no cabeçalho; ausência do badge de unidade, `"Incluir ignoradas"` e `"Isolar Peça"` | **SUBSTITUIR** `"Exportar Cena"` por `+ Novo Modelo` (aplicação não exporta `.glb`); exibir badge `mm\|cm\|m`, toggle `Incluir ignoradas` (default `false`) e botão `Isolar Peça` | `spec.md` Assumptions, `FR-005`, `FR-014` |
| **Tela 1** (`0087b6cceac9459faeb1fc2a23f21944`) | Botões `"Grade de Alinhamento"`, `"Alternar Sombra no Piso"`, overlay `"Eixo X · 840 mm"` e câmera fixa `camera.position.set(2.8, 1.9, 3.4)` + `GridHelper(3.2, 16)` | Manter grade, sombra de piso e indicador de eixo/veio apenas como **toggles visuais opcionais de viewport** (excluídos de `THREE.Box3`); **PROIBIDO** câmera/grade hardcoded — usar enquadramento e escala proporcionais ao `Box3` das malhas do modelo (com conversão puramente visual das dimensões para `mm`/`cm`/`m`) | `FR-011`–`FR-014`, Princípio IV |
| **Tela 2** (`e5c2dc8c2a7c491f896dcad95917849a`) | Omissão dos campos de busca em `"Modelos Cadastrados"` e `"Peças do Modelo"`, omissão de `descricao`, swatches `rounded-sm`, ausência de botões `"Aprovar (Ativa)"`, `"Converter em Peça Lógica"`, campos `observacoes`/`angulo_veio_graus`/`observacao_visual` e aviso de troca de `unidade_medida` | Restaurar inputs `search` em Modelos e Peças; incluir `descricao` no formulário do modelo; usar swatches `rounded-full`; incluir ações explícitas `"Aprovar (Ativa)"` (`pendente_revisao → ativa`) e `"Converter em Peça Lógica"` (`ausente_no_3d → node_name_3d=null, ativa`); expor edição de `observacoes`, `angulo_veio_graus` e `observacao_visual`; exibir diálogo/aviso explícito ao alterar `unidade_medida` informando conversão puramente visual (`mm` ×1, `cm` ÷10, `m` ÷1000) sem mutar `dim_*` persistidos em `mm` | `FR-001`, `FR-004`, `FR-006`, `FR-008`, Princípio IV |
| **Tela 3** (`16fe45cc458b4af89db48aa4a1bfd280`) | Botão `"Sincronizar GLB"` no cabeçalho; formulário de `Madeira` exibindo `Acabamento de Brilho` (`"Alto Brilho"`), `Direção / Efeito de Textura` e `Permitir rotação UV`, omitindo `codigo_lamina`, `cor_codigo` e `codigo_tecido`; `codigo_acabamento` `readonly` em edição; paginação `1 / 2` sem API | **REMOVER** `"Sincronizar GLB"` (viola Princípio II); aplicar estritamente campos discriminados `FR-007` (`madeira`→`codigo_lamina`; `laca`→`cor_codigo`+`brilho`; `pintura_eletrostatica`→`cor_codigo`+`textura`; `tecido`→`codigo_tecido`); incluir seção opcional `parametros_visuais` (`roughness`, `metalness`, `grain_contrast`); permitir edição de `codigo_acabamento` (alinhado a `AcabamentoUpdateRequest` + `409`); ligar paginação aos parâmetros `limit`/`offset` de `GET /api/v1/acabamentos` | `FR-007`, Princípio II, `openapi.yaml` |

---

## 3. Screen-by-Screen Layout & Functional Contract

### 3.1 Screen 1 — Tela Principal: Visualizador 3D e Inspeção de Peças (`0087b6cceac9459faeb1fc2a23f21944`)

- **Purpose**: Primary interactive inspection workspace (`FR-010`–`FR-015`).
- **Top Navigation Bar (`#FFFFFF`, `border-b border-[#E7E5E4]`)**:
  - Left: Lider Design wordmark + `VISUALIZADOR 3D` label.
  - Center tabs: `Visualizador 3D` (active bottom indicator `#44403B`), `Modelos & Peças`, `Catálogo de Acabamentos` (sincronizados via rotas `/`, `/modelos`, `/acabamentos` e query string `?modelo=<id>&peca=<id>`).
  - Right: Model selector dropdown displaying `cod_modelo` (`JetBrains Mono`, e.g., `MOD-204`) + explicit unit badge (`mm` | `cm` | `m`), plus primary CTA `+ Novo Modelo` (navigates to `/modelos` registration mode per `FR-001`; substitui obrigatoriamente `"Exportar Cena"` do HTML do Stitch).
- **Main 3-Column Architectural Workspace (`bg-[#F4F1EA]`, `1px solid #E7E5E4` panel dividers — sem 4ª coluna lateral)**:
  1. **Left Column — Lista Sincronizada de Peças (`#FFFFFF`)**:
     - Header: `"Peças do Modelo"` + visible/total counter pill + `cod_modelo` mono label.
     - Search input (`h-10`/`h-12`, `"Buscar peça ou nó 3D..."` matching `rotulo_exibicao`, `node_name_3d`, `codigo_peca_externo`).
     - **Carregamento de Dados (`ViewerPage`)**: A Tela 1 **DEVE** consultar `GET /api/v1/modelos/{modelo_id}?incluir_ignoradas=true` para carregar o array completo de peças (incluindo registros `ignorada`) no cliente; quando `showIgnored === false` (padrão `FR-005`), a UI filtra as peças `ignorada` da lista lateral e aplica `mesh.visible = false` às respectivas malhas 3D em memória, e ao ativar `Incluir ignoradas` (`showIgnored: true`) revela lista e malhas instantaneamente sem nova chamada de API.
     - Filter chips: `Todas`, `Ativas`, `Pendentes`, `Ocultas` + toggle `Incluir ignoradas` (off by default per `FR-005` so auxiliary `ignorada` nodes do not clutter the operational list) + quick action `"Mostrar Todas"`.
     - Part row card: `16×16px` `rounded-full` finish swatch (`acabamento.cor_hex`) OR neutral gray `#9CA3AF` badge with `"Sem material (Cinza padrão #9CA3AF)"` when `usa_cor_padrao_cinza === true`; `rotulo_exibicao`; `node_name_3d` in `JetBrains Mono` (or `"Peça lógica"` when `null`); individual eye visibility toggle button. Selected part switches border to `1.5px solid #44403B`.
  2. **Center Column — Palco 3D Interativo (`#F6F3EC` studio background)**:
     - React Three Fiber `<Canvas>` rendering the model `.glb` loaded via `useGLTF` with `meshMatcher.ts` deterministic mapping (§5.5), procedural PBR materials (§5.3), unit-adaptive camera/grid (§5.2), and `OrbitControls`.
     - **Top Floating Pill (`#FFFFFF`, `1px solid #E7E5E4`, floating shadow)**:
       - `"DIMENSÕES VISÍVEIS (L × A × P): 840 × 760 × 810 mm"` in `JetBrains Mono` (`tabular-nums`) computed in real time via `THREE.Box3` over currently visible geometric model meshes and formatted visually via `formatDimension(mmValue, displayUnit)` (`mm` ×1, `cm` ÷10, `m` ÷1000) (`FR-013`), plus `"X de Y visíveis"` counter.
       - Optional compact viewport helper toggles (`Grade de Alinhamento`, `Sombra no Piso`, `Indicador de Eixo/Veio`) que operam estritamente como auxiliares visuais (marcados `userData.isHelper = true` e excluídos de `Box3` e raycasting, sem violar `FR-011`–`FR-014`).
       - When all parts are hidden (`visibleCount === 0`), displays `"Nenhuma peça visível"` and keeps `"Mostrar Todas"` clickable in the toolbar without throwing bounding-box errors.
     - **Bottom Floating Camera & Visibility Bar**:
       - Camera actions: `Orbitar`, `Pan`, `Zoom`, `Enquadrar` (unit-adaptive `Box3` fit), `Reset`.
       - Quick visibility actions (`FR-014`): `Ocultar Peça` (when a part is selected), `Isolar Peça` (toggle isolation on selected part), and `Mostrar Todas`.
  3. **Right Column — Painel de Inspeção da Peça (`#FFFFFF`)**:
     - Header: `"INSPEÇÃO DA PEÇA"` + semantic status pill (`Ativa`, `Pendente Revisão`, `Ausente no 3D`, `Ignorada`).
     - Title (`Instrument Serif`, `headline-lg` / `title-lg`): `rotulo_exibicao`.
     - Key-value metadata card (`#F5F5F4` / `#FFFFFF` hairline): `node_name_3d` (with copy action, `JetBrains Mono`, ou `"Peça lógica (sem geometria 3D vinculada)"` quando `null`) and `codigo_peca_externo` (`JetBrains Mono`, `"—"` when absent).
     - **Medidas da Peça (`FR-012`, `FR-013`)**: 3-cell grid (`LARGURA`, `ALTURA`, `PROFUND.`) displaying canonical `mm` values (`dim_x`, `dim_y`, `dim_z`) visually converted via `formatDimension(mmValue, displayUnit)` (`mm` ×1, `cm` ÷10, `m` ÷1000) in `JetBrains Mono` with model `unidade_medida` (without mutating persisted values).
     - **Acabamento & Material (`FR-008`, `FR-010`)**:
       - When `atributos != null`: swatch `rounded-full` (`cor_hex`), category label (`Madeira`, `Laca`, `Pintura Eletrostática`, `Tecido`), `codigo_acabamento` (`JetBrains Mono`), `descricao`, orientation row:
         - `madeira`: `"Sentido do Veio: Comprimento | Largura | Não aplica"` (+ optional `angulo_veio_graus` em graus).
         - `tecido`: `"Sentido da Trama: Padrão | Rotacionado 90°"`.
         - `laca`: `"Brilho: Fosco | Acetinado | Brilho"`.
         - `pintura_eletrostatica`: `"Textura: Lisa | Microtexturizada"`.
       - And optional `observacao_visual` callout when `atributos.observacao_visual` is non-null.
       - When `atributos == null && tem_material_glb == true`: `"Material original do arquivo .glb"`.
       - When `usa_cor_padrao_cinza === true`: `#9CA3AF` swatch + `"Sem material — Cor cinza padrão (#9CA3AF)"` callout.
     - `observacoes` text block.
     - Footer CTAs: `Ocultar na Cena` / `Exibir na Cena`, `Isolar Peça`, and primary CTA `Editar na Tabela` (navigates to `/modelos?modelo=<id>&peca=<id>` focused on this part).

### 3.2 Screen 2 — Gestão de Modelos 3D, Upload `.glb` e Tabela de Peças (`e5c2dc8c2a7c491f896dcad95917849a`)

- **Purpose**: Model CRUD, `.glb` ingestion & non-destructive reconciliation, and full part metadata curation (`FR-001`–`FR-006`, `FR-008`, `FR-016`).
- **Top Bar**: Shared navigation header + primary CTA `+ Cadastrar Modelo (.glb)`.
- **Upper Split Grid (`1440px` container, `bg-[#F4F1EA]`)**:
  - **Left — Acervo de Modelos Cadastrados**:
    - Search/filter input (`search` query param on `GET /api/v1/modelos`) + model cards showing `cod_modelo` (`JetBrains Mono`), `unidade_medida` (`mm`/`cm`/`m`), `total_pecas`, `nome` (`Instrument Serif`), version/hash (`v2 · sha256:8f3a...`), `pecas_pendentes_revisao` / `pecas_ausentes_no_3d` alert counts if `> 0`, edit/delete icon triggers, and `"Abrir no Visualizador 3D"` outline CTA (navigates to `/?modelo=<id>`). Active model card uses `1.5px solid #44403B`.
  - **Right — Cadastro / Atualização de `.glb` (`Modo Não-Destrutivo`)**:
    - Form inputs: `cod_modelo` (mono), `nome` (optional), `unidade_medida` segmented selector (`mm` pre-selected as canonical storage default, switchable to `cm` or `m` for visual display conversion), `codigo_produto_externo` (optional), `descricao` (textarea, optional — strings vazias/em branco são omitidas no `FormData` ou enviadas como `null` no `PATCH` JSON), and `.glb` drag-and-drop file zone (`accept=".glb"`, máx. `100 MB`).
    - **Unit-Change Confirmation Guard (`unidade_medida`)**: Ao alterar `unidade_medida` em modo de edição (`PATCH /api/v1/modelos/{id}`), exibir modal/callout explícito de confirmação informando ao operador que `mm` permanece como padrão canônico armazenado (`dim_x`, `dim_y`, `dim_z`) e que a mudança para `mm`, `cm` ou `m` altera **apenas a exibição visual convertida** na interface (`mm` ×1, `cm` ÷10, `m` ÷1000), sem modificar valores persistidos nem reescalar vértices do `.glb`.
    - Action buttons: `Salvar Metadados` (`PATCH /api/v1/modelos/{id}`) and `Atualizar .glb (Conciliar)` (`PUT /api/v1/modelos/{id}/glb`) or `Cadastrar Modelo` (`POST /api/v1/modelos`) in creation mode.
- **Reconciliation Summary Banner (`FR-006`)**:
  - Displayed immediately after `PUT /api/v1/modelos/{id}/glb` (`#F0FDF4` bg, `1px solid #BBF7D0`, `#166534` text):
    - Shows version transition (`v1 → v2` or `"Arquivo idêntico — nenhuma alteração aplicada"` when `conciliacao.idempotente === true`), `"<mantidas> mantidas (acabamentos preservados) · <novas_pendente_revisao> pendentes de revisão · <ausentes_no_3d> ausentes no 3D"`, plus `reaparecidas_pendente_revisao`, `ignoradas_preservadas`, `logicas_preservadas`, and short SHA-256.
- **Full-Width Parts Table (`Peças do Modelo`)**:
  - Toolbar: Status filter chips (`Todas`, `Ativas`, `Pendente Revisão`, `Ignoradas`, `Ausentes no 3D`), search input (`search` query param on `GET /api/v1/modelos/{id}/pecas`), and `+ Adicionar Peça Lógica` CTA (`POST /api/v1/modelos/{id}/pecas` sending `node_name_3d: null`).
  - **Filter Query Precedence**: Ao selecionar a aba `Ignoradas`, consultar com `status=ignorada&incluir_ignoradas=true`; na aba `Todas`, respeitar o toggle `incluir_ignoradas`; nas demais abas (`Ativas`, `Pendente Revisão`, `Ausentes no 3D`), passar `status=<valor>` explicitamente.
  - Table header on `#F5F5F4` (`11px` uppercase `#57534E`): `PEÇA / RÓTULO`, `NÓ 3D (NODE_NAME_3D)`, `CÓD. EXTERNO`, `MEDIDAS (L × A × P)`, `ACABAMENTO / COR` (swatch `rounded-full`), `VEIO / TRAMA`, `VISÍVEL`, `STATUS`, `AÇÕES`.
  - Inline / drawer row editing (`PATCH /api/v1/pecas/{id}` + `PUT/DELETE /api/v1/pecas/{id}/atributos`):
    - Campos editáveis por linha/gaveta: `rotulo_exibicao`, `codigo_peca_externo`, `visivel_padrao`, `observacoes` (texto técnico da peça), `dim_x`/`dim_y`/`dim_z` (armazenados na unidade canônica `mm`, exibidos via `formatDimension` na unidade do modelo; **editáveis apenas em peças lógicas `node_name_3d === null`** e somente leitura derivadas do `.glb` em peças geométricas), vínculo com acabamento do catálogo (ou botão `"Remover acabamento"` → `DELETE /api/v1/pecas/{id}/atributos`), e `observacao_visual` (`maxLength: 255`, opcional nos atributos visuais).
    - Selecting a `madeira` finish unlocks `sentido_veio` (`comprimento` | `largura` | `nao_aplica`) and optional `angulo_veio_graus` (`-180..180`, habilitado somente quando `sentido_veio !== "nao_aplica"`); selecting `tecido` unlocks `sentido_trama` (`padrao` | `rotacionado_90`); `laca` and `pintura_eletrostatica` send `sentido_veio: null`, `angulo_veio_graus: null`, `sentido_trama: null`.
    - Status lifecycle & explicit action on `pendente_revisao` (tanto no 1º cadastro quanto em reenvios `.glb`): peças recém-capturadas iniciam em `pendente_revisao` e transitam automaticamente para `ativa` ao salvar edição de metadados (`PATCH /api/v1/pecas/{id}`, salvo se `status_conciliacao: "ignorada"`) ou ao salvar atributos de acabamento (`PUT /api/v1/pecas/{id}/atributos`), além da ação explícita **`"Aprovar (Ativa)"`** (`PATCH /api/v1/pecas/{id}` `{ status_conciliacao: "ativa" }`) ou `"Ignorar"` (`{ status_conciliacao: "ignorada" }`).
    - Explicit recovery actions on `ausente_no_3d`: **`"Converter em Peça Lógica"`** (`PATCH /api/v1/pecas/{id}` `{ node_name_3d: null, status_conciliacao: "ativa" }`), `"Ignorar"` (`{ status_conciliacao: "ignorada" }`), or `"Excluir"` (`DELETE /api/v1/pecas/{id}`).
    - Explicit restore & conversion actions on `ignorada` (a Tela 2 **não** carrega nem inspeciona o binário `.glb`):
      - `"Restaurar (Ativa)"` dispara `PATCH /api/v1/pecas/{id}` com `{ status_conciliacao: "ativa" }`. Se a peça for lógica (`node_name_3d === null`) ou seu nó ainda existir no `.glb` ativo, o backend responde `200 OK`.
      - Se o nó ignorado estiver ausente no `.glb` ativo, o backend rejeita com `400 INVALID_STATE_TRANSITION`; a Tela 2 captura `INVALID_STATE_TRANSITION` e exibe banner/diálogo inline de confirmação oferecendo em 1 clique **`"Converter em Peça Lógica"`** (`PATCH /api/v1/pecas/{id}` com `{ node_name_3d: null, status_conciliacao: "ativa" }`).
      - Adicionalmente, **`"Converter em Peça Lógica"`** fica disponível diretamente no menu de ações da linha para qualquer peça `ignorada` com `node_name_3d !== null`.

### 3.3 Screen 3 — Catálogo Padronizado de Acabamentos (`16fe45cc458b4af89db48aa4a1bfd280`)

- **Purpose**: Standardized finish catalog CRUD & deletion protection (`FR-007`, `FR-009`, `FR-016`).
- **Editorial Header**: `Instrument Serif` headline (`Catálogo de *Acabamentos*`), `Plus Jakarta Sans` subtitle, summary badge (`<total> materiais ativos · 4 categorias padronizadas`), and `+ Novo Acabamento` primary CTA (**sem botão `"Sincronizar GLB"`**).
- **Filter Strip**: Category filter tabs (`Todos`, `Madeira`, `Laca`, `Pintura Eletrostática`, `Tecido`) with item counts and search box (`search` query param matching `codigo_acabamento`, `descricao`, or category code), mais controles de paginação alinhados a `GET /api/v1/acabamentos?limit=100&offset=0` (`limit` 1..500, default 100; `AcabamentoListResponse`: `items`, `total`, `limit`, `offset`).
- **Asymmetric Split Layout**:
  - **Left — Catalog Table**: Swatch (`16×16px` `rounded-full`) + `codigo_acabamento` (`JetBrains Mono`), `descricao`, category badge, category-specific attribute summary (`codigo_lamina`, `cor_codigo + brilho`, `cor_codigo + textura`, `codigo_tecido`), and **`VÍNCULOS` counter badge** (`pecas_vinculadas_count`: green when `0`, neutral/amber border when `> 0`).
  - **Right — Editor de Superfície (Create / Edit Form Panel)**:
    - Category selector (`Madeira` | `Laca` | `Pintura Eletrostática` | `Tecido`, **locked/read-only on edit** so category integrity constraints stay consistent).
    - Common fields: `codigo_acabamento` (`JetBrains Mono` — **editável na criação e na edição** conforme `AcabamentoUpdateRequest`, com validação de unicidade e tratamento inline para `409 Conflict` `DUPLICATE_CODIGO_ACABAMENTO`), `descricao`, `cor_hex` (swatch `rounded-full` + `#RRGGBB` hex input).
    - **Discriminated Category Fields (`FR-007`, `openapi.yaml`)**:
      - `madeira`: `codigo_lamina` (required, `minLength: 1`, `maxLength: 64`).
      - `laca`: `cor_codigo` (required, `minLength: 1`, `maxLength: 64`) + `brilho` segmented/select (`fosco` | `acetinado` | `brilho`).
      - `pintura_eletrostatica`: `cor_codigo` (required, `minLength: 1`, `maxLength: 64`) + `textura` segmented/select (`lisa` | `microtexturizada`).
      - `tecido`: `codigo_tecido` (required, `minLength: 1`, `maxLength: 64`).
    - **Parâmetros Visuais PBR (Seção Opcional / Avançada)**: `parametros_visuais` (`roughness` `0..1`, `metalness` `0..1`, `grain_contrast` `0..1`), permitindo ajuste fino de resposta PBR sem violar `extra="forbid"`.
    - **Deletion Protection Banner (`FR-009`)**: When `pecas_vinculadas_count > 0`, displays `#FFFBEB` warning banner (`"Material vinculado a <N> peças em modelos ativos. Exclusão bloqueada."`) and disables the `Excluir` button (with server-side `409 Conflict` `ACABAMENTO_IN_USE` fallback alert if triggered concurrently).

---

## 4. Screen-to-FR & Principle Traceability Matrix

| Requirement / Principle | Primary Screen(s) | UI Component / Contract Fulfillment |
| :--- | :--- | :--- |
| **FR-001** (Model CRUD, unique `cod_modelo`, `mm` canonical + `mm/cm/m` display) | Screen 1, Screen 2 | Header model selector & `+ Novo Modelo`; Screen 2 model cards + search + registration form (`cod_modelo`, `unidade_medida` default `mm` com aviso de conversão visual ao alterar, `nome`, `descricao`, `codigo_produto_externo`) |
| **FR-002** (`.glb` upload <= 100 MB, active-only retention, version/hash) | Screen 2 | `.glb` dropzone, `v<N> · sha256:<8>` badges, inline `400`/`413` error banner (`#FEE2E2`/`#B91C1C`) on invalid/empty/oversized `.glb` |
| **FR-003** (Automatic node scan, `pendente_revisao` & `mm` dimensions) | Screen 2, Screen 1 | Automatic parts table population right after `POST /modelos` (`pendente_revisao`, canonical `mm`); immediate display in Screen 1 list & viewport via `meshMatcher.ts` |
| **FR-004** (Parts table CRUD, logical parts, auto-promote `pendente_revisao → ativa`) | Screen 2, Screen 1 | Screen 2 full parts table + search + `+ Adicionar Peça Lógica` (`ativa`) + row editor (saving edit/finish auto-promotes `pendente_revisao → ativa`, plus `"Aprovar (Ativa)"`); Screen 1 `"Editar na Tabela"` link |
| **FR-005** (`ignorada` filter & preservation) | Screen 1, Screen 2 | Screen 1 hides `ignorada` by default (`showIgnored: false`); Screen 2 `Ignoradas` tab (`status=ignorada&incluir_ignoradas=true`) & `Ignorar`/`Restaurar` actions |
| **FR-006** (Non-destructive `.glb` reconciliation + summary) | Screen 2 | `Atualizar .glb (Conciliar)` CTA, semantic summary banner, status badges (`ativa`, `pendente_revisao`, `ausente_no_3d`, `ignorada`), explicit `"Aprovar (Ativa)"` & `"Converter em Peça Lógica"` actions |
| **FR-007** (4-category finish catalog CRUD) | Screen 3 | Category tabs (`Todos`, `Madeira`, `Laca`, `Pintura Eletrostática`, `Tecido`), `limit`/`offset` pagination, discriminated right-side form fields + optional `parametros_visuais` & editable `codigo_acabamento` |
| **FR-008** (Assign finish + physical `sentido_veio` / `sentido_trama`) | Screen 2, Screen 1 | Screen 2 part attribute editor (`sentido_veio`, `angulo_veio_graus`, `sentido_trama`, `observacao_visual`, `DELETE /atributos`); immediate live update in Screen 1 viewport & inspector |
| **FR-009** (Block deleting in-use finish + count) | Screen 3 | `VÍNCULOS` count badge, `#FFFBEB` warning banner, disabled delete button + `409 ACABAMENTO_IN_USE` error handling |
| **FR-010** (Neutral gray `#9CA3AF` fallback & Tier 2 restoration) | Screen 1, Screen 2 | `#9CA3AF` swatch + `"Sem material — Cor cinza padrão"` label + Three.js `#9CA3AF` singleton + `originalMaterialMap` preserving Tier 2 glTF material |
| **FR-011** (Model selector + interactive 3D viewport + light PBR) | Screen 1 | Header model dropdown, `#F6F3EC` R3F `<Canvas>`, `OrbitControls`, unit-adaptive `Enquadrar`/`Reset` & grid/shadow helpers, procedural PBR grain/weave |
| **FR-012** (Bidirectional 3D <-> list sync & inspector) | Screen 1 | Shared `selectedPecaId` / `hoveredPecaId` Zustand state + `meshMatcher.ts` syncing raycast click, list highlight (`1.5px #44403B`), deep-link `?modelo=&peca=`, and right inspector |
| **FR-013** (Selected part + global visible `Box3` dimensions with visual unit conversion) | Screen 1 | Floating viewport pill (`Dimensões Visíveis L × A × P`) computed strictly on visible geometric model meshes (`boundsCalculator.ts`) + inspector 3-column `Medidas da Peça` formatted via `formatDimension(mmValue, displayUnit)` (`mm` ×1, `cm` ÷10, `m` ÷1000) |
| **FR-014** (Instant hide/show/isolate/restore without `.glb` reload) | Screen 1 | Eye toggles, `Ocultar Peça`, `Isolar Peça`, `Mostrar Todas` mutating `mesh.visible` in memory across all primitives |
| **FR-015** (Tolerant `userData`/`extras` & autonomous operation) | Screen 1, All | `safeReadNodeExtras` wrapper; local `public/draco/` decoder assets (zero CDN dependency); zero runtime dependency on ERP/external systems |
| **FR-016** (Strict contract validation & actionable errors) | All | Client + Pydantic v2 validation, structured `ErrorResponse` inline banners & field errors (`#FEE2E2` / `#FECACA` / `#B91C1C`) |
| **Principles I–VI** | All | Standalone service UI (I), DB-driven metadata over static `.glb` (II), non-destructive reconciliation UI (III), physical grain & explicit units (IV), fault-tolerant bidirectional Three.js (V), modular `./frontend/src/` structure (VI) |

---

## 5. UI State, 3D Runtime & API Contracts

### 5.1 Bidirectional Selection & Synchronization (`useViewerStore` — Zustand)

```ts
export interface ViewerState {
  activeModeloId: string | null;
  selectedPecaId: string | null;
  hoveredPecaId: string | null;
  hiddenPecaIds: string[];          // Parts explicitly hidden in the current session
  isolatedPecaId: string | null;    // Non-null when "Isolar Peça" mode is active
  showIgnored: boolean;             // Default false (FR-005)
  showGrid: boolean;                // Optional viewport helper (Grade de Alinhamento)
  showFloorShadow: boolean;         // Optional viewport helper (Sombra no Piso)
  showAxisIndicator: boolean;       // Optional viewport helper (Eixo / Indicador de Veio)
  cameraResetNonce: number;         // Incremented by Enquadrar / Reset
  visibleBounds: {
    width: number;
    height: number;
    depth: number;
    visibleCount: number;
  } | null;                         // null when visibleCount === 0
}
```

- **Scene → List (`onClick` on R3F `<mesh>`)**:
  1. Resolve `node_name_3d` via `meshMatcher.ts` (`meshToNodeName.get(mesh)`, §5.5) and localize o `PecaResponse` correspondente.
  2. Call `selectPeca(peca.id)` and `e.stopPropagation()` so occluded background meshes do not steal selection.
  3. Left list row scrolls smoothly into view (`scrollIntoView({ block: "nearest" })`), activates `1.5px solid #44403B` border, and updates the right inspection panel (`< 50 ms`, well under `SC-003` 0.5 s target).
- **List → Scene (click on part row in Left Column)**:
  1. Call `selectPeca(peca.id)`.
  2. Three.js scene applies subtle highlight (emissive tint / architectural `#13354F` or `#44403B` selection outline) to **all primitive meshes** mapped to `peca.node_name_3d` (`nodeNameToMeshes`); if the part was hidden, show an unobtrusive inline hint `"Peça oculta na cena"` with a one-click `"Exibir"` trigger.
  3. Clicking a logical part (`node_name_3d === null`) still populates the right inspection panel and displays `"Peça lógica (sem geometria 3D vinculada)"` without throwing.

### 5.2 Instant Visibility, Isolation, `THREE.Box3` Recalculation & Unit-Adaptive Camera (`boundsCalculator.ts`)

- **Mandatory `incluir_ignoradas=true` Fetch & Effective Visibility Rule** for any geometric part `p`:
  - `ViewerPage` **MUST** fetch `GET /api/v1/modelos/{modelo_id}?incluir_ignoradas=true` so `useViewerStore` receives `ignorada` part records (`node_name_3d`) and hides their meshes (`mesh.visible = false`) when `showIgnored: false`.
  - If `p.status_conciliacao === "ignorada" && !showIgnored`: `mesh.visible = false`.
  - Else if `isolatedPecaId !== null`: `mesh.visible = (p.id === isolatedPecaId)`.
  - Else: `mesh.visible = !hiddenPecaIds.includes(p.id)` (initialized on model load from `!p.visivel_padrao`).
  - Em nós multi-primitiva (`THREE.Group` → múltiplos `THREE.Mesh`), a visibilidade é aplicada atomicamente a todas as sub-malhas mapeadas para o mesmo `node_name_3d`.
  - Alternar `showIgnored` (`Incluir ignoradas`) revela/oculta imediatamente as malhas e linhas `ignorada` em memória sem refetch da API ou do `.glb`.
- **Zero-Refetch & Strict Mesh Filtering (`SC-004`)**:
  - Visibility toggles mutate `mesh.visible` directly on the mounted `useGLTF` scene graph without modifying the `.glb` URL or triggering API requests.
  - `boundsCalculator.ts` executa `sceneRoot.updateMatrixWorld(true)` e calcula `THREE.Box3` **iterando exclusivamente sobre `THREE.Mesh` pertencentes ao modelo ativo** (`mesh.isMesh === true && meshToNodeName.has(mesh)`) cuja visibilidade efetiva seja `true`:
    - **Exclusões obrigatórias**: helpers de cena (`userData.isHelper === true`), `GridHelper`, plano de sombra no piso, setas indicadoras de veio/eixo, contornos de seleção (`Edges`/`LineSegments`), luzes, câmeras e peças lógicas (`node_name_3d === null`).
    - Validação de finitude: descartar malhas sem geometria ou com `Box3` vazio (`box.isEmpty()`) e garantir que `width`, `height`, `depth` sejam números finitos `>= 0` (sem `NaN` ou `Infinity`).
- **All-Hidden Edge Case**:
  - When `visibleCount === 0`, set `visibleBounds = null`, keep camera/OrbitControls stable (do not call `Box3` fit-to-bounds on an empty box), display `"Nenhuma peça visível"` in the floating viewport pill, and keep `"Mostrar Todas"` enabled in both the left column and viewport toolbar.
- **Visual Unit Conversion (`formatDimension` — `FR-001`, `FR-013`)**:
  - `boundsCalculator.ts` exporta `formatDimension(mmValue: number, displayUnit: "mm" | "cm" | "m")` (e fator de conversão `1` para `mm`, `0.1` para `cm`, `0.001` para `m`) para converter exclusivamente a exibição visual na interface (`PartInspectorPanel`, pílula `Dimensões Visíveis` e `PartsDataTable`), sem mutar os valores canônicos `dim_x`, `dim_y`, `dim_z` persistidos em `mm` nem reescalar vértices da cena 3D.
- **Unit-Adaptive Camera Framing & Grid Scaling (`Box3`)**:
  - **Proibido** usar posição de câmera (`2.8, 1.9, 3.4`) ou grade (`3.2`) fixas. Ao carregar um modelo ou acionar `Enquadrar`/`Reset`:
    1. Calcular o `Box3` total das malhas geométricas do modelo (`allModelMeshes`) → `center`, `size`, `maxDim = Math.max(size.x, size.y, size.z, 1e-3)`.
    2. Ajustar câmera perspectiva proporcionalmente a `maxDim`: `distance = maxDim * 1.85`, `near = Math.max(0.01, maxDim * 0.005)`, `far = maxDim * 100`, `OrbitControls.target = center`, `minDistance = maxDim * 0.15`, `maxDistance = maxDim * 12`.
    3. Quando `showGrid` ou `showFloorShadow` estiverem ativos, escalar `GridHelper` e plano de sombra dinamicamente para `gridSize = 10 ** Math.ceil(Math.log10(maxDim * 2))` posicionados na base `box.min.y` (com `userData.isHelper = true`).

### 5.3 Material Resolution, `originalMaterialMap` Cache, PBR & GPU Disposal (`materialResolver.ts` + `grainOrientation.ts`)

Each mesh resolves its Three.js material deterministically (`materialResolver.ts`, mapper PBR em 3 níveis) in the following priority order:

- **Snapshot Inicial (`originalMaterialMap`)**: Imediatamente após o carregamento do `.glb` (antes de qualquer override de Tier 1 ou Tier 3), `materialResolver.ts` armazena o `mesh.material` inicial (simples ou `Material[]`) em um `WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>` (`originalMaterialMap`). Isso garante que a remoção do acabamento via `DELETE /api/v1/pecas/{id}/atributos` restaure o material original do `.glb` instantaneamente, sem recarregar o arquivo.

1. **Tier 1 — Linked Catalog Finish (`peca.atributos !== null`)**:
   - Procedural `CanvasTexture` PBR material cached by `(acabamento_id, cor_hex, categoria, orientacao_key, parametros_hash)`:
     - `madeira`: gera textura procedural leve de veio (`256×256` `CanvasTexture` com `cor_hex` e `parametros_visuais?.grain_contrast`). Em `grainOrientation.ts`, calcula o `Box3` **local da geometria** (`geometry.computeBoundingBox()`, **nunca** os eixos globais X/Y/Z da cena) para identificar o maior eixo local (`comprimento`) e o segundo maior eixo local (`largura`), projetando/rotacionando o veio paralelamente ao eixo selecionado + `degToRad(angulo_veio_graus ?? 0)` (`nao_aplica` usa granulação fosca não direcional).
     - `laca`: `THREE.MeshPhysicalMaterial` com `cor_hex` e `brilho` (`fosco` → roughness `0.85`, `acetinado` → `0.42`, `brilho` → `0.12` + `clearcoat: 0.7`), respeitando overrides de `parametros_visuais?.roughness` / `metalness`.
     - `pintura_eletrostatica`: `THREE.MeshStandardMaterial` com `cor_hex`, `metalness: 0.35`, e `lisa` (`roughness: 0.38`) vs. `microtexturizada` (`roughness: 0.62` + mapa `bumpMap` procedural de micro-ruído).
     - `tecido`: `CanvasTexture` procedural de trama cruzada (`roughness: 0.90`, `metalness: 0.0`) rotacionada `0°` (`padrao`) ou `90°` (`rotacionado_90`).
     - **Fallback Determinístico de UV Ausente (Malhas CAD sem `geometry.attributes.uv`)**: Antes de aplicar textura procedural (`madeira` ou `tecido`), verificar `mesh.geometry.attributes.uv`. Se ausente ou vazio (`count === 0`), gerar projeção UV planar/triplanar determinística em caixa sobre o `Box3` local da geometria (`geometry.computeBoundingBox()`, projetando coordenadas locais normalizadas por `Math.max(extent, 1e-6)` ao longo da normal dominante de face/vértice) em um clone da `BufferGeometry` (preservando a geometria original para Tier 2 e liberando o clone via `.dispose()` na troca/desmontagem), garantindo que `CanvasTexture` renderize veio/trama reais em vez de amostrar o pixel `(0, 0)`.
2. **Tier 2 — Embedded `.glb` Material (`peca.atributos === null && peca.tem_material_glb === true`)**:
   - Restaura/preserva o material capturado em `originalMaterialMap.get(mesh)` sem alterações.
3. **Tier 3 — Standard Neutral Gray Fallback (`peca.atributos === null && peca.tem_material_glb === false`, i.e., `peca.usa_cor_padrao_cinza === true`)**:
   - Apply shared singleton `THREE.MeshStandardMaterial({ color: "#9CA3AF", roughness: 0.72, metalness: 0.05 })`.
   - Left parts list & right inspection panel render `#9CA3AF` circular swatch + `"Sem material — Cor cinza padrão (#9CA3AF)"`.

- **Ciclo de Vida e Limpeza de GPU (`.dispose()`)**: Ao trocar `activeModeloId`, atualizar versão do `.glb` ou desmontar `<Viewport3D>`, todas as `CanvasTexture`s e instâncias derivadas de `THREE.Material` em cache de Tier 1 devem ser explicitamente liberadas com `.dispose()` para evitar vazamento de memória WebGL (preservando os materiais nativos em `originalMaterialMap` enquanto a cena estiver montada).

### 5.4 Fault-Tolerant `.glb` Loading, Cache-Busting & Offline `DRACOLoader` (`FR-015`, Princípio I)

- **Cache-Busted `.glb` URL**: A API retorna `modelo.glb_download_url` como caminho base canônico sem query string (`/api/v1/modelos/{id}/glb`). O frontend constrói a URL de carregamento via helper único:
  `const glbUrl = `${API_BASE_URL}${modelo.glb_download_url}?v=${modelo.glb_versao}&h=${modelo.glb_sha256.slice(0, 8)}`;`
  (protegendo com `?` vs `&` caso exista query prévia) para que versões estáticas aproveitem o cache do `useGLTF` e substituições `.glb` carreguem imediatamente a nova geometria.
- **Tolerant `userData` / `extras`**: Any inspection of `object3d.userData` MUST go through `safeReadNodeExtras(object3d)` (`try/catch`, suporte defensivo a string JSON serializada em `extras` + guardas de objeto plano `{}`); malformed, missing, `null`, arrays ou tipos primitivos em `extras` retornam `{}` e nunca bloqueiam carregamento ou renderização (`FR-015`).
- **Política Offline para `DRACOLoader` (Princípio I)**: Configurar `useGLTF.setDecoderPath("/draco/")` apontando exclusivamente para assets estáticos locais em `./frontend/public/draco/` (`draco_decoder.js`, `draco_decoder.wasm`, `draco_wasm_wrapper.js` copiados de `three/examples/jsm/libs/draco/gltf/`). **Proibido** depender de CDNs externos (`gstatic.com`, `unpkg.com`) em tempo de execução, garantindo operação autônoma offline/intranet.

### 5.5 Deterministic Unmodified-`.glb` Scene-Graph Matching (`meshMatcher.ts`, Princípio II & III)

Como o backend **nunca altera arquivos `.glb` binários** (Princípio II/III) e desambigua nós sem nome ou duplicados no banco como `mesh_<node_index>` ou `<sanitized_name>__<occurrence_index>`, o `GLTFLoader` (`useGLTF`) no navegador continua recebendo `object.name` vazio/duplicado e ainda encapsula nós glTF multi-primitiva em um `THREE.Group` com filhos `THREE.Mesh` (`_0`, `_1`).

`meshMatcher.ts` implementa exatamente a mesma travessia determinística do `glb_inspector/extractor.py`:
1. **Resolução do índice de nó glTF e do nome bruto não sanitizado**: Utilizar `gltf.parser.associations` (`WeakMap<THREE.Object3D, { nodes?: number; meshes?: number; primitives?: number }>`) — populado nativamente pelo `GLTFLoader` para todo `Object3D` oriundo de um `node` glTF — para obter `nodeIndex = gltf.parser.associations.get(object)?.nodes` em travessia determinística em profundidade pré-ordem da cena ativa (`scene.nodes` → `node.children`). Ler o nome original diretamente de **`gltf.parser.json.nodes[nodeIndex]?.name`**, **NUNCA** dependendo de `object.name` quando `Array.isArray(gltf.parser?.json?.nodes)` for verdadeiro (pois o `GLTFLoader` muta `object.name` via `PropertyBinding.sanitizeNodeName` e, quando `nodes[nodeIndex].name` é omitido no glTF, atribui `meshDef.name` a `object.name`, o que divergiria de `mesh_<node_index>` no backend). O fallback para `object.name` é estritamente restrito a `!Array.isArray(gltf.parser?.json?.nodes)` (fixtures sintéticas de teste sem `parser.json.nodes`).
2. **Normalização e desambiguação idênticas ao backend (`glb_inspector/extractor.py`)**:
   - Para cada nó glTF que possua geometria (`mesh !== undefined`, ignorando câmeras, luzes e nós transform-only sem malha, mantendo a matriz acumulada para os filhos):
   - Verificar `const hasGltfNodes = Array.isArray(gltf.parser?.json?.nodes);`:
     - Quando `hasGltfNodes === true` (qualquer `.glb` real carregado via `GLTFLoader`): `raw = sanitizeControlChars((typeof nodeIndex === "number" ? (gltf.parser.json.nodes[nodeIndex]?.name ?? "") : "").trim()).slice(0, 255)` — **nunca** fazer fallback para `object.name` (garantindo que um nó sem nome com malha nomeada gere `raw === ""` → `candidate = "mesh_" + nodeIndex`, 1:1 com o `pygltflib` do backend);
     - Somente quando `!hasGltfNodes` (fixtures sintéticas de teste sem `parser.json.nodes`): `raw = sanitizeControlChars((object.name ?? "").trim()).slice(0, 255)`.
   - Em ambos os casos, nomes únicos com `<= 255` caracteres **nunca** são truncados preventivamente (apenas nomes brutos `> 255` chars são cortados em `255`); se `raw === ""`, `candidate = "mesh_" + nodeIndex`; caso contrário, `candidate = raw`.
   - Controlar nomes já atribuídos na cena via conjunto `usedNames: Set<string>`: se `!usedNames.has(candidate)`, usar `candidate` integralmente e registrá-lo em `usedNames`; **somente em caso de colisão** (`usedNames.has(candidate)` — nomes duplicados, colisão literal com `mesh_<idx>` ou com `<nome>__2`), incrementar `k >= 2` com `suffix = "__" + k` e `finalName = candidate.slice(0, 255 - suffix.length) + suffix` até que `!usedNames.has(finalName)`, registrando `finalName` em `usedNames`.
3. **Propagação para nós multi-primitiva (`THREE.Group` → `THREE.Mesh[]`)**:
   - Se o `Object3D` mapeado a `nodeIndex` for um `THREE.Group` (ou contiver sub-malhas de primitivas filhas que não pertençam a outro `nodeIndex` distinto em `parser.associations`), propagar o mesmo `node_name_3d` para **todos os `THREE.Mesh` descendentes** pertencentes às suas primitivas.
4. **Índices resultantes**:
   - `nodeNameToMeshes: Map<string, THREE.Mesh[]>` — garante que destacar, ocultar (`mesh.visible`), aplicar PBR e calcular `Box3` atuem atomicamente sobre todas as primitivas da peça.
   - `meshToNodeName: WeakMap<THREE.Mesh, string>` — garante que clique/raycast em qualquer primitiva selecione imediatamente a `PecaResponse` correspondente.

### 5.6 Routing, Deep-Linking, API Types & Structured Error Handling (`App.tsx`, `api/`)

- **Rotas & Deep-Linking**:
  - `/` (`ViewerPage` — Tela 1), `/modelos` (`ModelsPartsPage` — Tela 2), `/acabamentos` (`FinishesPage` — Tela 3).
  - Estado de URL sincronizado via query string `?modelo=<modelo_id>&peca=<peca_id>` para preservar modelo ativo e peça selecionada entre navegações (`"Abrir no Visualizador 3D"` ↔ `"Editar na Tabela"`) e recarregamentos de página.
- **Tipagem Estrita (`api/types.ts`)**:
  - Espelhar `contracts/openapi.yaml`: distinguir explicitamente `AcabamentoSummary` (aninhado em `PecaAtributosResponse.acabamento`, sem `pecas_vinculadas_count`/`created_at`/`updated_at`) de `AcabamentoResponse` (retornado por `/api/v1/acabamentos*`) e `AcabamentoListResponse` (`{ items, total, limit, offset }`).
  - Modelar `sentido_veio: SentidoVeio | null` e `sentido_trama: SentidoTrama | null` em `PecaAtributosUpsertRequest`, além de `parametros_visuais?: ParametrosVisuais | null` e `observacao_visual?: string | null`.
- **Tratamento Estruturado de `ErrorResponse` (`api/client.ts`)**:
  - Parsear o envelope único `{ error_code, message, details, timestamp }` (`details[]`: `{ field?, reason?, error_type?, pecas_vinculadas_count? }`) cobrindo o catálogo completo de `ErrorCode` do `openapi.yaml`: `400` (`INVALID_GLB`, `GLB_NO_GEOMETRY`, `GLB_DRACO_UNSUPPORTED`, `INVALID_STATE_TRANSITION`, `LOGICAL_PART_CONVERSION_INVALID`), `404` (`NOT_FOUND`), `409` (`DUPLICATE_COD_MODELO`, `DUPLICATE_CODIGO_ACABAMENTO`, `DUPLICATE_NODE_NAME`, `ACABAMENTO_IN_USE`), `413` (`PAYLOAD_TOO_LARGE`), `422` (`VALIDATION_ERROR`, `INVALID_CATEGORY_ATTRIBUTES`) e `500` (`INTERNAL_SERVER_ERROR`), mapeando `details[].field` para erros inline de formulário e exibindo banner acionável na paleta `#FEE2E2` / `#FECACA` / `#B91C1C`.
