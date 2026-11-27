# Implementation Plan: Cadastro e Visualização Interativa de Modelos 3D

**Branch**: `001-visualizador-modelos-3d` | **Date**: 2026-11-26 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-visualizador-modelos-3d/spec.md`

**Note**: This plan was consolidated by the `/speckit-plan` workflow integrating Database (`R1`), Backend (`R2`), Frontend (`R3`), and Fullstack (`R4`) verification across [research.md](./research.md), [data-model.md](./data-model.md), [contracts/openapi.yaml](./contracts/openapi.yaml), [contracts/ui-stitch-layout.md](./contracts/ui-stitch-layout.md), and [quickstart.md](./quickstart.md).

---

## Summary

Entregar um serviço web autônomo e desacoplado de ERP/Ficha Técnica para cadastro de Modelos 3D (`.glb`), extração determinística e conciliação não-destrutiva da tabela de peças, catálogo padronizado de acabamentos (`madeira`, `laca`, `pintura_eletrostatica`, `tecido`) com orientação física de veio/trama ancorada à geometria da peça e visualização web interativa 3D com sincronização bidirecional, cálculo de dimensões em tempo real (`THREE.Box3`), controle instantâneo de visibilidade sem recarregar o `.glb` e fallback em cinza padrão (`#9CA3AF`) para peças sem material nem acabamento.

A arquitetura adota `./backend/` em **Python 3.11+ / FastAPI / Pydantic v2 / SQLAlchemy 2.0 + Alembic (SQLite 3.35+ em modo WAL com `PRAGMA foreign_keys=ON` em desenvolvimento/uso local e paridade verificada para migração transparente para PostgreSQL 15+ via `psycopg`)** e pipeline binário em duas etapas (`pygltflib` + `trimesh`), combinado com `./frontend/` em **Vite / React 18 / TypeScript (`strict`) / Tailwind CSS (Lider Design System) / TanStack Query / Zustand / React Three Fiber + Drei**, mantendo toda documentação técnica e diário de bordo em `./docs/`.

---

## Technical Context

**Language/Version**: Python 3.11+ (backend); TypeScript 5.x (`strict`) + React 18+ sobre Node.js 20+ (frontend)

**Primary Dependencies**:
- **Backend**: FastAPI, Uvicorn, Pydantic v2 (`ConfigDict(extra="forbid", str_strip_whitespace=True)` + normalização uniforme `blank_to_none` em campos de texto opcionais anuláveis de multipart e JSON, serialização explícita `Decimal` → `float` JSON `number` em `dim_x/y/z` e `angulo_veio_graus`, uniões discriminadas), `pydantic-settings`, `python-multipart`, SQLAlchemy 2.0 (`Mapped` / `mapped_column`, `MetaData(naming_convention=...)`, `UTCDateTime`), Alembic (`render_as_batch` condicional para SQLite), `psycopg[binary]` (driver PostgreSQL v3), `pygltflib`, `trimesh`.
- **Frontend**: Vite, React 18, Tailwind CSS (tokens Lider Design com `borderRadius.full = "9999px"` e paleta canônica única de erro `#B91C1C`/`#FEE2E2`/`#FECACA`), `@tanstack/react-query`, `zustand`, `three`, `@react-three/fiber`, `@react-three/drei` (`useGLTF`, `OrbitControls`, `DRACOLoader` configurado localmente em `./frontend/public/draco/`).

**Storage**:
- **Relacional (SQLite ↔ PostgreSQL)**: SQLite 3.35+ em modo WAL (`PRAGMA journal_mode=WAL`, `PRAGMA foreign_keys=ON`, `PRAGMA busy_timeout=5000`, `PRAGMA synchronous=NORMAL` protegidos por `dialect.name == "sqlite"`) com portabilidade verificada para PostgreSQL 15+ (`pool_pre_ping=True`, `pool_size=10`, `max_overflow=20`, timezone UTC), usando tipos portáveis (`Uuid(as_uuid=True)`, `UTCDateTime`, `Numeric(12,4)` / `Numeric(6,2)`, `JSON().with_variant(JSONB(), "postgresql")`, `Boolean` com `sa.false()`/`sa.true()`), constraints `CHECK` nomeadas, `ON DELETE CASCADE`/`RESTRICT` e índice único parcial dual-dialeto `uq_pecas_3d_modelo_node` (`sqlite_where`/`postgresql_where`).
- **Arquivos `.glb`**: Armazenamento atômico (`.tmp` + `fsync` + `os.replace`) com **retenção exclusiva da versão ativa** por chave relativa POSIX em `./backend/storage/modelos/<modelo_id>/v<glb_versao>_<sha256[:8]>.glb` (limite máximo `100 MB` / `MAX_GLB_SIZE_BYTES = 104857600`; em `PUT /modelos/{id}/glb` com SHA-256 distinto, exclui o `.glb` anterior após commit bem-sucedido preservando `glb_versao` e `glb_sha256`).

**Testing**:
- **Backend**: `pytest` + `httpx` (`TestClient`) + fixtures sintéticas `.glb` via `pygltflib`/`trimesh` + suíte de integração/contrato parametrizada por `TEST_DATABASE_URL` contra **SQLite e PostgreSQL** (ciclo Alembic `upgrade`/`downgrade`, constraints `CHECK`/`FK`/`uq_pecas_3d_modelo_node`, round-trip `UTCDateTime` e tolerância `Numeric`).
- **Frontend**: `vitest` + `@testing-library/react` + `tsc --noEmit` + `vite build` cobrindo `safeExtras`, `meshMatcher` (nós sem nome, duplicados, colisões literais e multi-primitiva), `boundsCalculator` (`Box3`, exclusão de helpers/lógicas, estado vazio, escala `mm`/`cm`/`m`), `materialResolver` (`originalMaterialMap`, Tier 1/2/3, veio local e `.dispose()`), `useViewerStore` e fluxos das 3 telas Lider Design.

**Target Platform**: Aplicação web desktop (navegadores modernos com WebGL 2.0) servida por API HTTP REST local/containerizada (Windows/Linux).

**Project Type**: Aplicação web desacoplada (`./backend/` API REST + `./frontend/` SPA 3D) com documentação técnica estruturada (`./docs/`).

**Performance Goals**:
- Cadastro + captura automática de até 200 peças em `< 1 min` (`SC-001`)
- Seleção bidirecional cena 3D ↔ lista e atualização do painel de inspeção em `< 0,5 s` (`SC-003`)
- Alternância de visibilidade (ocultar, isolar, mostrar todas) e recálculo `THREE.Box3` em `< 0,3 s` sem novo download do `.glb` (`SC-004`)
- Aplicação visual de acabamento / sentido de veio ou trama na cena em `< 5 s` após salvar sem reexportação CAD (`SC-006`)

**Constraints & Scope Policies**:
- **Autonomia Offline (Princípio I, `FR-015`)**: Operação 100% autônoma sem sistema externo de Ficha Técnica/ERP; assets de decodificação `DRACOLoader` servidos localmente em `./frontend/public/draco/` (zero CDN externo).
- **Separação Geometria × Metadados (Princípios II e III)**: Banco de dados é a fonte única da verdade para metadados 3D; binários `.glb` nunca são reescritos manualmente ou pelo backend.
- **Política `.glb`, `.gltf` e Draco (v1)**: Endpoints de upload (`POST /api/v1/modelos`, `PUT /api/v1/modelos/{id}/glb`) aceitam exclusivamente glTF 2.0 Binário (`.glb`) com limite configurável `MAX_GLB_SIZE_BYTES` (padrão `104857600` bytes / 100 MB → `413 PAYLOAD_TOO_LARGE`) e retenção exclusiva da versão ativa (substituindo e removendo o arquivo anterior após commit com SHA-256 distinto, preservando `glb_versao` e `glb_sha256`); arquivos `.gltf` JSON permanecem restritos a recurso auxiliar de depuração offline fora da API de upload (`400 INVALID_GLB`, Princípio II). Arquivos `.glb` com `KHR_draco_mesh_compression` são rejeitados na inspeção server-side v1 com `400 GLB_DRACO_UNSUPPORTED` e mensagem acionável (enquanto o frontend mantém `/draco/` local para suporte opcional futuro offline).
- **Unidades e Escala (Princípio IV)**: `mm` é a unidade canônica padrão de armazenamento para modelos (`modelos_3d.unidade_medida` default `'mm'`) e dimensões capturadas (`dim_x/y/z`); alterar `unidade_medida` (`mm`, `cm`, `m`) via `PATCH /modelos/{id}` altera apenas a exibição visual convertida na interface (`mm` ×1, `cm` ÷10, `m` ÷1000 via `formatDimension`) sem mutar `dim_x/y/z` persistidos nem escalar vértices; câmera e grade 3D escalam proporcionalmente ao `THREE.Box3` (proibido coordenadas/grade fixas).
- **Tolerância a Falhas & Overrides Stitch (Princípio V, `FR-010`, `FR-015`)**: `userData`/`extras` lidos exclusivamente via `safeReadNodeExtras`; fallback obrigatório `#9CA3AF` quando `tem_material_glb == false` e sem acabamento; aderência estrita aos overrides da tabela §2.4 de [contracts/ui-stitch-layout.md](./contracts/ui-stitch-layout.md) sobre o HTML bruto do Stitch.
- **Scripts CAD Auxiliares (Princípio VI)**: Eventuais scripts futuros de acoplamento/exportação CAD (ex.: RhinoPython no Rhinoceros 8) ficam fora do caminho crítico v1 da aplicação web e, quando adicionados, devem ser versionados sob pasta dedicada de automações/ferramentas utilizando chave JSON única validada, com tolerância total do visualizador à ausência desses metadados (`FR-015`).

**Scale/Scope**: Equipe interna única de engenharia/operação (sem RBAC multi-tenant na v1); catálogo reutilizável de acabamentos em 4 categorias; modelos típicos de mobiliário/marcenaria com até ~200+ peças por `.glb`; 3 telas desktop principais no padrão Lider Design.

---

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Gate 1 — Pre-Design (Phase 0 Check)

| Princípio | Critério Verificado Antes da Pesquisa | Status |
| :--- | :--- | :---: |
| **I. Serviço Desacoplado e Operação Autônoma** | Serviço mantém banco próprio isolado de ERP/PCP/BOM; referências externas limitadas a `codigo_produto_externo` e `codigo_peca_externo` opcionais; operação plena offline de sistemas externos e sem dependência de CDN externo. | **PASS** |
| **II. Separação entre Geometria (`.glb`) e Metadados de Domínio** | `.glb` tratado como geometria binária versionada por `glb_versao` + `glb_sha256` (`.gltf` restrito a depuração auxiliar); metadados de peças, acabamentos e orientação residem no banco relacional; troca de acabamento sem reexportar CAD. | **PASS** |
| **III. Varredura Assistida do `.glb` com Conciliação Não-Destrutiva** | Varredura automática no cadastro via bibliotecas glTF válidas (`pygltflib`/`trimesh`) criando peças em `pendente_revisao` (promovidas a `ativa` ao salvar edição/acabamento ou por aprovação explícita); reenvio preserva edições manuais, marca inéditas como `pendente_revisao`, ausentes como `ausente_no_3d` e preserva `ignorada`. | **PASS** |
| **IV. Padronização de Acabamentos, Orientação Física de Veio e Unidades Explícitas** | Exatamente 4 categorias (`madeira`, `laca`, `pintura_eletrostatica`, `tecido`) com campos validados; `sentido_veio` ancorado à geometria física da peça (`comprimento`, `largura`, `nao_aplica`, ângulo opcional); `unidade_medida` (`mm`/`cm`/`m`) explícita ponta a ponta. | **PASS** |
| **V. Visualização Web Tolerante a Falhas, Leve e Bidirecional** | `userData`/`extras` opcionais com fallback seguro; seleção bidirecional 3D ↔ lista; `mesh.visible` instantâneo sem reload; `THREE.Box3` visível e selecionada; PBR leve no frontend + `#9CA3AF` fallback. | **PASS** |
| **VI. Pipeline Replicável, Arquitetura Limpa e Rastreabilidade** | Raiz em 3 pastas (`./backend/`, `./frontend/`, `./docs/`); contratos estritos, portabilidade SQLite↔PostgreSQL e testes automatizados planejados para API, varredura, conciliação e renderização tolerante. | **PASS** |

### Gate 2 — Post-Design (Phase 1 Re-Check)

| Princípio | Evidência Concreta Verificada nos Artefatos de Design Atualizados | Status |
| :--- | :--- | :---: |
| **I. Serviço Desacoplado e Operação Autônoma** | [data-model.md](./data-model.md) (§1, §3) limita o schema a `modelos_3d`, `pecas_3d`, `acabamentos` e `peca_atributos_3d` com chaves externas opcionais (`codigo_produto_externo`, `codigo_peca_externo`); [openapi.yaml](./contracts/openapi.yaml) expõe `/api/v1/health` e CRUD 100% autônomo; [ui-stitch-layout.md](./contracts/ui-stitch-layout.md) (§5.4) hospeda `/draco/` localmente em `./frontend/public/draco/` sem CDNs externos. | **PASS** |
| **II. Separação entre Geometria (`.glb`) e Metadados de Domínio** | `modelos_3d` versiona `glb_storage_key` (POSIX relativo), `glb_sha256` (64 hex chars) e `glb_versao`; `pecas_3d.node_name_3d` aceita `NULL` (peças lógicas) com índice único parcial dual-dialeto `uq_pecas_3d_modelo_node`; `PUT /api/v1/pecas/{peca_id}/atributos` altera apresentação sem tocar no `.glb`; `meshMatcher.ts` (`ui-stitch-layout.md` §5.5) casa `.glb` não modificados 1:1 com o backend; Tela 3 remove `"Sincronizar GLB"` (§2.4). | **PASS** |
| **III. Varredura Assistida do `.glb` com Conciliação Não-Destrutiva** | [research.md](./research.md) (§3–§4) especifica pipeline determinístico `pygltflib` + `trimesh` por `(node_index, mesh_idx, prim_idx)`, pré-validação binária antes de commit, armazenamento atômico com rollback compensatório e máquina de estados `status_conciliacao` (`ativa`, `pendente_revisao`, `ausente_no_3d`, `ignorada`) em [data-model.md](./data-model.md) (§5) + idempotência SHA-256 e `ConciliacaoResumo` em `PUT /api/v1/modelos/{modelo_id}/glb` ([openapi.yaml](./contracts/openapi.yaml)). | **PASS** |
| **IV. Padronização de Acabamentos, Orientação Física de Veio e Unidades Explícitas** | `acabamentos` possui `CHECK` constraints nomeadas por categoria e `ON DELETE RESTRICT` ([data-model.md](./data-model.md) §3.2, §4); [openapi.yaml](./contracts/openapi.yaml) usa uniões discriminadas (`AcabamentoCreateRequest`) e validação cruzada em `AcabamentoUpdateRequest`/`PecaAtributosUpsertRequest`; `grainOrientation.ts` ([ui-stitch-layout.md](./contracts/ui-stitch-layout.md) §5.3) calcula `comprimento`/`largura` no `Box3` **local** da malha; `boundsCalculator.ts` (§5.2) aplica conversão puramente visual (`formatDimension`: `mm` ×1, `cm` ÷10, `m` ÷1000) sobre `mm` canônico sem mutar `dim_x/y/z` e escala câmera/grade pelo `Box3`, com aviso explícito na Tela 2. | **PASS** |
| **V. Visualização Web Tolerante a Falhas, Leve e Bidirecional** | [ui-stitch-layout.md](./contracts/ui-stitch-layout.md) (§2.4, §5.1–§5.6) especifica `useViewerStore` + deep-link `?modelo=&peca=`, `safeReadNodeExtras`, snapshot `originalMaterialMap` para restauração Tier 2 na remoção de acabamento, `CanvasTexture` PBR com `.dispose()`, singleton `#9CA3AF` (`usa_cor_padrao_cinza`), recálculo `THREE.Box3` exclusivamente em malhas geométricas visíveis (tratando `visibleCount === 0`) e cache-busting `?v=&h=` sobre `glb_download_url`. | **PASS** |
| **VI. Pipeline Replicável, Arquitetura Limpa e Rastreabilidade** | Repositório restrito às 3 pastas de raiz (`./backend/`, `./frontend/`, `./docs/`) + `./specs/`; contratos tipados OpenAPI 3.1.0 + Pydantic `extra="forbid"` + envelope único `ErrorResponse` (14 `ErrorCode`s); modelagem SQLAlchemy 2.0/Alembic 100% portável SQLite↔PostgreSQL com `NAMING_CONVENTION`, `render_as_batch` condicional, estratégia de migração e validação dupla por `TEST_DATABASE_URL` ([data-model.md](./data-model.md) §2, §6–§8; [quickstart.md](./quickstart.md) §4, §6); rastreabilidade completa em `plan.md` e logbook `./docs/vault/Visualizador-3D-logbook/2026-11-26.md`. | **PASS** |

---

## Requirements & Constitution Traceability Matrix

| Item (`spec.md` / `constitution.md`) | Database (`data-model.md`) | Backend (`openapi.yaml` & `./backend/`) | Frontend (`ui-stitch-layout.md` & `./frontend/`) | Verification (`quickstart.md`) |
| :--- | :--- | :--- | :--- | :--- |
| **US1** (Cadastro `.glb`, captura auto, CRUD modelos) | `modelos_3d` (§3.1), `pecas_3d` (§3.3), `ON DELETE CASCADE` (§4) | `POST/GET /modelos`, `GET/PATCH/DELETE /modelos/{id}`, `glb_inspector`, `modelos/service.py` | Screen 2 (`ModelRegistryList`, `ModelUploadForm`), Screen 1 selector | §5 US1 (1–3), `tests/unit`, `tests/integration` |
| **US2** (Visualizador 3D, inspeção, visibilidade) | `pecas_3d` (`dim_x/y/z`, `tem_material_glb`, `visivel_padrao`, `ordem_exibicao`) | `GET /modelos/{id}`, `GET /modelos/{id}/glb?v=&h=`, `GET /modelos/{id}/pecas` | Screen 1 (`Viewport3D`, `PartsListPanel`, `PartInspectorPanel`, `useViewerStore`, `boundsCalculator`) | §5 US2 (1–3), `boundsCalculator.test.ts`, `useViewerStore.test.ts` |
| **US3** (Propriedades peças & Catálogo acabamentos) | `acabamentos` (§3.2), `peca_atributos_3d` (§3.4), `ON DELETE RESTRICT` (§4) | `/acabamentos*`, `POST /modelos/{id}/pecas`, `PATCH/DELETE /pecas/{id}`, `PUT/DELETE /pecas/{id}/atributos` | Screen 3 (`FinishCatalogTable`, `FinishEditorPanel`), Screen 2 (`PartsDataTable`), `materialResolver.ts` | §5 US3 (1–3), `materialResolver.test.ts`, `partsFlow.test.tsx` |
| **US4** (Reenvio `.glb` & conciliação não-destrutiva) | `pecas_3d.status_conciliacao` state machine (§5), `glb_versao`, `glb_sha256` | `PUT /modelos/{id}/glb` (`ConciliacaoResumo`, idempotência SHA-256), `PATCH/DELETE /pecas/{id}` | Screen 2 (`ReconciliationBanner`, `"Aprovar (Ativa)"`, `"Converter em Peça Lógica"`), cache-bust `?v=&h=` | §5 US4 (1–3), `tests/integration` |
| **FR-001** (CRUD Modelos, `cod_modelo` único, `mm` canônico + exibição `mm/cm/m`) | `modelos_3d` (`uq_modelos_3d_cod_modelo`, `ck_modelos_3d_unidade_medida`, default `'mm'`) | `POST/GET /modelos`, `GET/PATCH/DELETE /modelos/{id}`, `409 DUPLICATE_COD_MODELO`, blank-to-`None` | Screen 2 form (`descricao`, `unidade_medida` visual-only notice) & search, Screen 1 dropdown + unit badge | §5 US1.1, US1.2, US1.3 |
| **FR-002** (Upload `.glb` ≤ 100 MB, integridade, retenção ativa, versão/hash) | `glb_storage_key`, `glb_nome_original`, `glb_tamanho_bytes > 0`, `glb_sha256`, `glb_versao >= 1` | `validator.py` (`100 MB` / `MAX_GLB_SIZE_BYTES = 104857600`, 12-byte header, SHA-256, `413`, `400`), `glb_store.py` (active-only cleanup after commit) | Screen 2 `.glb` dropzone, `v<N> · sha256:<8>` badges, `ErrorResponse` banners | §5 US1.1, US1.2, US4.2 |
| **FR-003** (Varredura auto nós geométricos em `pendente_revisao` & `dim_*` em `mm`) | `pecas_3d` (`node_name_3d`, `node_path_3d`, `dim_x/y/z` in `mm`, `status_conciliacao` default `'pendente_revisao'`, `tem_material_glb`, `ordem_exibicao`) | `extractor.py` (`pygltflib` DFS + `trimesh` world `Box3`), `400 GLB_NO_GEOMETRY`, initial capture as `pendente_revisao` | Screen 2 populated parts table (`pendente_revisao`), Screen 1 `meshMatcher.ts` deterministic match | §5 US1.1, US2.2, `meshMatcher.test.ts` |
| **FR-004** (CRUD/filtro tabela peças, peças lógicas & promoção `pendente_revisao → ativa`) | `pecas_3d` (`uq_pecas_3d_modelo_node` partial index allowing `NULL` logical parts starting `'ativa'`) | `GET/POST /modelos/{id}/pecas`, `GET/PATCH/DELETE /pecas/{id}`, auto-promote `pendente_revisao → ativa` on edit/finish save, `dim_*` logical-only guard | Screen 2 `PartsDataTable` (+ Peça Lógica, search, `observacoes`, `observacao_visual`, `dim_*` em lógicas, auto-promote on save + `"Aprovar (Ativa)"`) | §5 US3.2, `partsFlow.test.tsx` |
| **FR-005** (Filtro/marcação `ignorada` & preservação) | `status_conciliacao = 'ignorada'` preserved on missing/matched nodes (§5) | `incluir_ignoradas` + `status` precedence, preservation in `modelos/service.py` (`ignoradas_preservadas`) | Screen 1 fetches `incluir_ignoradas=true` & hides `ignorada` via `mesh.visible = false` (`showIgnored: false`); Screen 2 `Ignoradas` tab & `"Ignorar"`/`"Restaurar"` | §5 US3.2, US4.2 |
| **FR-006** (Conciliação não-destrutiva + resumo) | `pecas_3d` & `peca_atributos_3d` preserved across versions (§5) | `PUT /modelos/{id}/glb` returning `ModeloConciliacaoResponse` (`ConciliacaoResumo`) | Screen 2 `Atualizar .glb (Conciliar)` + `ReconciliationBanner` + recovery buttons | §5 US4.1–US4.3, `tests/integration` |
| **FR-007** (Catálogo 4 categorias + validação) | `acabamentos` + `ck_acabamentos_madeira`/`laca`/`pintura`/`tecido` (§3.2) | `/acabamentos*`, discriminated `AcabamentoCreateRequest`, `AcabamentoUpdateRequest` cross-check | Screen 3 `FinishCatalogTable` (`limit`/`offset`) + `FinishEditorPanel` (discriminated fields + `parametros_visuais`) | §5 US3.1, `tests/contract` |
| **FR-008** (Vínculo acabamento + veio/trama sem CAD) | `peca_atributos_3d` (`sentido_veio`, `angulo_veio_graus`, `sentido_trama`, `observacao_visual`) | `PUT/DELETE /pecas/{id}/atributos`, cross-table `422 INVALID_CATEGORY_ATTRIBUTES` | Screen 2 attribute editor, `grainOrientation.ts` local `Box3`, `materialResolver.ts` Tier 1 & Tier 2 revert | §5 US3.2, `materialResolver.test.ts` |
| **FR-009** (Bloquear exclusão de acabamento em uso + contagem) | `FK acabamento_id ... ON DELETE RESTRICT`, `ix_peca_atributos_3d_acabamento_id` | `DELETE /acabamentos/{id}` → `409 ACABAMENTO_IN_USE` with `pecas_vinculadas_count` | Screen 3 `VÍNCULOS` badge, `#FFFBEB` warning banner, disabled delete button | §5 US3.3, §6.2 |
| **FR-010** (Cor cinza padrão `#9CA3AF` quando sem material/acabamento) | `tem_material_glb`, derived `usa_cor_padrao_cinza` (§3.3) | `PecaResponse.usa_cor_padrao_cinza` + `cor_padrao_hex = "#9CA3AF"` | `materialResolver.ts` Tier 3 `#9CA3AF` singleton + `originalMaterialMap` + swatch/label | §5 US1.1, US2.1, US3.2 |
| **FR-011** (Seletor modelos + visualizador 3D + PBR leve) | `modelos_3d.unidade_medida`, `acabamentos.parametros_visuais` | `GET /modelos`, `GET /modelos/{id}/glb?v=&h=` (`ETag`, `Cache-Control`) | Screen 1 selector, `Viewport3D.tsx` (`OrbitControls`, unit-adaptive fit), `materialResolver.ts` | §5 US2.1, US3.2 |
| **FR-012** (Sincronização bidirecional 3D ↔ lista + inspetor) | `pecas_3d` + `peca_atributos_3d` + `acabamentos` | `GET /modelos/{id}`, `GET /pecas/{id}` (`AcabamentoSummary`) | `useViewerStore` (`selectedPecaId`), `meshMatcher.ts`, `ModelMeshNode.tsx`, `PartsListPanel`, `PartInspectorPanel` | §5 US2.2, `useViewerStore.test.ts` |
| **FR-013** (Dimensões peça selecionada + conjunto visível na unidade exibida) | `modelos_3d.unidade_medida` (default `'mm'`), `pecas_3d.dim_x/y/z` (canonical `mm`) | `PecaResponse.dim_x/y/z` serialized as JSON `float` (`number`) in `mm` | `boundsCalculator.ts` (`THREE.Box3` over visible model meshes only + `formatDimension` visual conversion `mm`/`cm`/`m`), top floating pill & inspector grid | §5 US2.2, US2.3, `boundsCalculator.test.ts` |
| **FR-014** (Visibilidade instantânea: ocultar, isolar, restaurar sem reload) | `pecas_3d.visivel_padrao` | `PATCH /pecas/{id}` (`visivel_padrao` default) | `useViewerStore` (`hiddenPecaIds`, `isolatedPecaId`), direct `mesh.visible` mutation across primitives | §5 US2.3, `useViewerStore.test.ts` |
| **FR-015** (`extras`/`userData` tolerante + operação autônoma) | Independent 4-table DB; optional external codes only | Zero ERP runtime calls; local `.glb` storage; strict parser | `safeReadNodeExtras` (`safeExtras.ts`), local `/draco/` assets, zero external API/CDN calls | §5 US2.1, `safeExtras.test.ts` |
| **FR-016** (Validação estrita + mensagens de erro acionáveis) | Named `CHECK` constraints, `UNIQUE`, `FK` across SQLite & PG | Pydantic `extra="forbid"`, global `RequestValidationError`/`AppError` → `ErrorResponse` (14 codes) | `client.ts` structured `ErrorResponse` parser, inline field errors, `#FEE2E2`/`#B91C1C` banners | §5 US1.2, US3.1, `tests/contract` |
| **SC-001** (Cadastro + tabela ≤ 200 peças `< 1 min`) | Indexed queries (`ix_pecas_3d_modelo_ordem`) | Streaming upload + single-transaction bulk insert | Immediate table render after `201 Created` | §5 US1.1, `tests/integration` |
| **SC-002** (100% peças nomeadas capturadas + `#9CA3AF` inicial) | `tem_material_glb`, `usa_cor_padrao_cinza` | Deterministic DFS capture of all geometric nodes | `meshMatcher.ts` + Tier 3 `#9CA3AF` on initial load | §5 US1.1, US2.1 |
| **SC-003** (Seleção bidirecional + inspetor `< 0,5 s`) | N/A (runtime UI) | `GET /modelos/{id}` preloads full `pecas` + `atributos` | `Zustand` selector + `WeakMap` `meshToNodeName` (`< 50 ms`) | §5 US2.2, `useViewerStore.test.ts` |
| **SC-004** (Visibilidade + `Box3` `< 0,3 s` sem reload `.glb`) | N/A (runtime 3D) | `Cache-Control: immutable` on `?v=&h=` | In-memory `mesh.visible` + `boundsCalculator.ts` (`0` network calls) | §5 US2.3, `boundsCalculator.test.ts` |
| **SC-005** (100% preservação manual & `ausente_no_3d` na atualização) | State machine §5, `ON DELETE CASCADE` only on model delete | `modelos/service.py` non-destructive reconciliation | Screen 2 `ReconciliationBanner` + recovery UI | §5 US4.1–US4.3, `tests/integration` |
| **SC-006** (Acabamento/veio reflete em `< 5 s` sem reexportar CAD) | `peca_atributos_3d` decoupled from `.glb` | `PUT/DELETE /pecas/{id}/atributos` (< 100 ms) | Query invalidation + cached `CanvasTexture` + `originalMaterialMap` | §5 US3.2, `materialResolver.test.ts` |
| **SC-007** (95% sucesso 1ª tentativa localizar/medir/ocultar) | Clear labels & status | Deterministic sort + search filters | Lider Design 3-column layout (`0087b6cceac9459faeb1fc2a23f21944`), clear icons/CTAs | §5 US2.1–US2.3 |
| **Principles I–VI** | SQLite↔PG parity (§2, §6–§8) | Modular `Router→Service→Repository` + `glb_inspector` + OpenAPI | 3-screen Lider Design + overrides (§2.4) + local `/draco/` + modular `src/` | §4, §5, §6 (Dual-DB + Frontend) |

---

## Fullstack End-to-End Compatibility Matrix & Verification Checklist

Verificação explícita ponta a ponta entre **Banco de Dados** ([data-model.md](./data-model.md)), **Backend REST** ([contracts/openapi.yaml](./contracts/openapi.yaml)) e **Frontend UI/3D** ([contracts/ui-stitch-layout.md](./contracts/ui-stitch-layout.md)):

| Área / Contrato | DB (`data-model.md`) | Backend (`openapi.yaml` & Pydantic) | Frontend (`ui-stitch-layout.md` & TS) | Status de Paridade |
| :--- | :--- | :--- | :--- | :---: |
| **Identificadores UUID** | `Uuid(as_uuid=True)` (`CHAR(32)` SQLite / `UUID` PG) → `uuid.UUID` | `type: string, format: uuid` (36 chars RFC 4122) | `string` (UUID) em `api/types.ts` e query `?modelo=&peca=` | **100% Alinhado** |
| **Timestamps UTC** | `UTCDateTime` (`TIMESTAMPTZ` PG / naive normalizado para `timezone.utc` no SQLite) | `type: string, format: date-time` ISO-8601 UTC (`created_at`, `updated_at`) | `string` ISO-8601 (`PecaAtributosResponse.updated_at` intencionalmente sem `created_at`) | **100% Alinhado** |
| **Numéricos (`Numeric` ↔ JSON)** | `dim_x/y/z`: `Numeric(12,4)` com `0 <= dim_* <= 99999999.9999` (`ck_pecas_3d_dim_*_range`); `angulo_veio_graus`: `Numeric(6,2)` `[-180, 180]` | Pydantic serializa `Decimal` → `float` (`type: number`); `dim_x/y/z` com `minimum: 0` e `maximum: 99999999.9999` em `PecaCreateRequest`, `PecaUpdateRequest` e `PecaResponse`; `glb_inspector/extractor.py` valida finitude e `0 <= dim_* <= 99999999.9999` antes da persistência (`400 INVALID_GLB`); `angulo_veio_graus` `[-180, 180]` | `number` (`L × A × P` limitado a `0..99999999.9999` em peças lógicas, slider/input `-180..180`); `dim_*` editáveis só se `node_name_3d === null` | **100% Alinhado** |
| **Booleans** | `tem_material_glb` (`sa.false()`), `visivel_padrao` (`sa.true()`) | `boolean` (`visivel_padrao` default `true`; `usa_cor_padrao_cinza` derivado) | `boolean` (`usa_cor_padrao_cinza` → `#9CA3AF`; `visivel_padrao` inicializa `hiddenPecaIds`) | **100% Alinhado** |
| **`modelos_3d` Campos & Limites** | `cod_modelo` `String(64) UNIQUE nonempty`; `nome` `String(200) NULL`; `descricao` `Text NULL`; `codigo_produto_externo` `String(100) NULL`; `unidade_medida` `('mm','cm','m')` default `'mm'`; `glb_tamanho_bytes > 0`; `glb_sha256` `len=64`; `glb_versao >= 1` | `cod_modelo` (`1..64`, `^[A-Za-z0-9._-]+$`); `nome` (`max 200`); `descricao` (`max 2000`); `codigo_produto_externo` (`max 100`); `UnidadeMedida` (`default: mm`); `arquivo_glb <= 100 MB` + active-only file retention; `glb_sha256` (`^[0-9a-f]{64}$`); `glb_versao >= 1`; `blank_to_none` em `multipart` e `JSON` (`StrictRequestSchema`); `GET /modelos` declara `"422"` | Formulário Screen 2 com `cod_modelo`, `nome`, `descricao`, `codigo_produto_externo`, `unidade_medida` (default `mm`, aviso de conversão visual na edição), omissão/null de strings vazias | **100% Alinhado** |
| **Contadores & URL de `.glb`** | `total_pecas`, `pecas_pendentes_revisao`, `pecas_ausentes_no_3d` via `COUNT` SQL; `glb_storage_key` interno | Todos 3 contadores `required` em `ModeloResponse`; `glb_download_url` base `/api/v1/modelos/{id}/glb` (sem query); `GET /glb` aceita `?v=&h=` com `ETag`/`Cache-Control` | `buildGlbUrl` compõe `${API_BASE_URL}${glb_download_url}?v=${glb_versao}&h=${glb_sha256.slice(0,8)}` sem duplicar `?`; exibe contadores na Screen 2 | **100% Alinhado** |
| **`pecas_3d` Campos, Índice Parcial & Ordem** | `node_name_3d` `String(255) NULL` (`nonempty`), `uq_pecas_3d_modelo_node` (`sqlite_where`/`postgresql_where`), `node_path_3d` `String(512) NULL`, `rotulo_exibicao` `String(200) nonempty`, `codigo_peca_externo` `String(100) NULL`, `status_conciliacao` `('ativa','pendente_revisao','ausente_no_3d','ignorada')` (default `'pendente_revisao'` em capturas `.glb`; `'ativa'` em lógicas; guarda `ignorada → ativa` em nó ausente exigindo `node_name_3d = None`), `observacoes` `Text NULL`, `ordem_exibicao >= 0` | `node_name_3d` (`minLength: 1` no Create e Update; só `null` aceito semanticamente no Update), `rotulo_exibicao` (`1..200`), `blank_to_none` em `codigo_peca_externo`/`observacoes`, `ordem_exibicao` (`minimum: 0`), auto-promoção `pendente_revisao → ativa` ao salvar `PATCH /pecas/{id}` (exceto `"ignorada"`) ou `PUT /pecas/{id}/atributos`, `cor_padrao_hex: "#9CA3AF"`, ordenação `ordem_exibicao ASC, rotulo_exibicao ASC, id ASC`, `status` prevalece sobre `incluir_ignoradas`, `ConciliacaoResumo` soma todas `ignorada` apenas em `ignoradas_preservadas` | `PartsDataTable` & `PartsListPanel` usam a mesma ordenação/precedência; Screen 1 consulta `?incluir_ignoradas=true` (filtrando `ignorada` no cliente com `mesh.visible = false`); aba `Ignoradas` envia `status=ignorada&incluir_ignoradas=true`; Screen 2 (sem parsing `.glb`) aciona `"Aprovar (Ativa)"` / `"Restaurar (Ativa)"` (`PATCH { status_conciliacao: "ativa" }`), captura `400 INVALID_STATE_TRANSITION` quando o nó está ausente no `.glb` oferecendo banner/diálogo inline com `"Converter em Peça Lógica"` em 1 clique, e expõe `"Converter em Peça Lógica"` no menu da linha para `ignorada` com `node_name_3d !== null` | **100% Alinhado** |
| **`acabamentos` & União Discriminada** | `codigo_acabamento` `String(64) UNIQUE nonempty`; `categoria` imutável `('madeira','laca','pintura_eletrostatica','tecido')`; `descricao` `String(255) nonempty`; `cor_hex` (`len=7, '#______'`); `codigo_lamina`/`cor_codigo`/`codigo_tecido` `String(64)`; `brilho` `('fosco','acetinado','brilho')`; `textura` `('lisa','microtexturizada')`; `parametros_visuais` (`JSON`/`JSONB`); `pecas_vinculadas_count` via `COUNT` | `AcabamentoCreateRequest` (`oneOf` + `unevaluatedProperties: false`); `AcabamentoUpdateRequest` (`categoria` excluída via `extra="forbid"`, `codigo_acabamento` editável, `minLength: 1` em `codigo_lamina`/`cor_codigo`/`codigo_tecido`, `StrictRequestSchema`, cross-check por categoria persistida); `ParametrosVisuais` (`additionalProperties: false`, `0..1`); `GET /acabamentos` com `limit`/`offset`; `AcabamentoSummaryFields` compartilhado por `AcabamentoSummary` e `AcabamentoResponse` (`allOf` + `unevaluatedProperties: false`, JSON Schema 2020-12) | Screen 3 bloqueia troca de `categoria` na edição, permite editar `codigo_acabamento` (tratando `409`), expõe campos discriminados exatos + `parametros_visuais`, paginação `limit`/`offset`, distingue `AcabamentoSummary` vs `AcabamentoResponse` em `api/types.ts` e bloqueia exclusão com `VÍNCULOS > 0` | **100% Alinhado** |
| **`peca_atributos_3d` & Orientação** | `peca_id UNIQUE (ON DELETE CASCADE)`, `acabamento_id (ON DELETE RESTRICT)`, `sentido_veio` `NULL \| ('comprimento','largura','nao_aplica')`, `angulo_veio_graus` `NULL \| [-180,180]`, `sentido_trama` `NULL \| ('padrao','rotacionado_90')`, `observacao_visual` `String(255) NULL` | `PecaAtributosUpsertRequest` & `Response`: `oneOf` nullable em `sentido_veio` e `sentido_trama`, `angulo_veio_graus` (`-180..180`), `observacao_visual` (`maxLength: 255`, `blank_to_none`); validação cruzada por `categoria` (`422 INVALID_CATEGORY_ATTRIBUTES`); `DELETE /atributos` retorna `PecaResponse` | Screen 2 limpa campos inativos para `null`, habilita `angulo_veio_graus` só se `sentido_veio !== "nao_aplica"`, expõe `observacao_visual`, `materialResolver.ts` gera fallback UV planar/triplanar local quando `geometry.attributes.uv` estiver ausente em `madeira`/`tecido`, e `DELETE /atributos` restaura Tier 2 via `originalMaterialMap` ou Tier 3 `#9CA3AF` | **100% Alinhado** |
| **Envelope de Erros & Códigos HTTP** | `IntegrityError` (`UNIQUE`, `FK RESTRICT`, `CHECK`) capturado e traduzido nos serviços | `ErrorResponse` (`error_code`, `message`, `details[]`, `timestamp`) com os **14 `ErrorCode`s** canônicos (`400`, `404`, `409`, `413`, `422`, `500`), inclusive handler customizado para `RequestValidationError` | `api/client.ts` trata todos os **14 `ErrorCode`s** mapeando `details[].field` e `pecas_vinculadas_count` para paleta canônica `#FEE2E2`/`#FECACA`/`#B91C1C` | **100% Alinhado** |
| **Nomeação Determinística `.glb` & Draco** | `node_name_3d` único não nulo por `modelo_id`; sem mutação do binário `.glb` | `glb_inspector/extractor.py` (DFS pré-ordem em `pygltflib`, `mesh_<node_index>` / `<sanitized>__<k>` via `used_names`, truncamento `255 - len(suffix)` apenas na colisão, `Box3` multi-primitiva via `trimesh`, validação `dim_* <= 99999999.9999` → `400 INVALID_GLB`; upload Draco → `400 GLB_DRACO_UNSUPPORTED`) | `meshMatcher.ts` (DFS pré-ordem via `gltf.parser.associations`, nome bruto via `gltf.parser.json.nodes[nodeIndex]?.name` sem fallback para `object.name` quando `Array.isArray(gltf.parser?.json?.nodes)` — fallback restrito a fixtures sintéticas sem `parser.json.nodes`, mesma regra de truncamento apenas na colisão e `usedNames: Set<string>`, propagação para `THREE.Group`); `/draco/` local offline em `public/draco/` | **100% Alinhado** |
| **Portabilidade SQLite ↔ PostgreSQL** | `NAMING_CONVENTION`, `render_as_batch=(dialect=="sqlite")`, `PRAGMA`s com guarda de dialeto, runbook §7 e testes duplos `TEST_DATABASE_URL` §8 | Engine `session.py` com guarda de dialeto; `float` coerente em Pydantic; zero operadores JSON específicos de dialeto | Agnóstico ao motor de banco atrás da API REST | **100% Alinhado** |

> **Resultado da Auditoria R4 (Pós-Remediação Iteração 3)**: **0 divergências não resolvidas** entre `data-model.md`, `contracts/openapi.yaml`, `contracts/ui-stitch-layout.md` e `research.md` (incluindo `AcabamentoSummaryFields` + `unevaluatedProperties: false` compatível com OpenAPI 3.1.0 / JSON Schema 2020-12, `meshMatcher.ts` com fallback `object.name` restrito a `!Array.isArray(gltf.parser?.json?.nodes)`, UX da Tela 2 para `ignorada → ativa` com captura de `400 INVALID_STATE_TRANSITION` e oferta inline de `"Converter em Peça Lógica"` sem parsing `.glb`, guarda `0 <= dim_* <= 99999999.9999` / finitude em `glb_inspector/extractor.py` retornando `400 INVALID_GLB`, `"422"` em `GET /api/v1/modelos`, `minLength: 1` simétrico + `blank_to_none` uniforme em `StrictRequestSchema`, `ViewerPage` com `incluir_ignoradas=true`, fallback determinístico de UVs ausentes, contadores exatos em `ConciliacaoResumo` e truncamento em 255 chars apenas na colisão).

---

## Backend Modular Boundaries & Canonical Error Catalog

### Boundaries (`Router → Service → Repository` + `glb_inspector`)
1. **Routers (`*/router.py`)**: Restritos a binding HTTP (`Query`, `Path`, `Body`, `Form`, `UploadFile`), injeção via `Depends(...)` e serialização no `response_model`. Proibido executar queries SQLAlchemy ou manipulação direta de disco em routers.
2. **Services (`*/service.py`)**: Controlam transações (`db.commit()` / `db.rollback()`), orquestram `GlbInspector` e `GlbStorage` e garantem consistência banco ↔ disco (pré-validação `.glb` antes de qualquer `INSERT`/`UPDATE`; remoção compensatória do novo arquivo se `commit()` falhar; remoção do `.glb` anterior substituído após `commit()` bem-sucedido em `PUT /modelos/{id}/glb` com SHA-256 distinto).
3. **Repositories (`*/repository.py`)**: Encapsulam `select(...)`, `add(...)`, `delete(...)`, agregações SQL (`total_pecas`, `pecas_pendentes_revisao`, `pecas_ausentes_no_3d`, `pecas_vinculadas_count`) e `flush()` sem chamar `commit()`.
4. **Pure Inspection (`modules/glb_inspector/`)**: Zero acoplamento com FastAPI ou SQLAlchemy; opera sobre `bytes`/`BinaryIO` retornando `GlbInspectionResult` ou exceções de domínio.

### Canonical `ErrorCode` Catalog (`ErrorResponse`)
Todos os erros `4xx`/`5xx` (incluindo `RequestValidationError` do FastAPI) retornam `{ error_code, message, details, timestamp }`:
- `422`: `VALIDATION_ERROR` (Pydantic `extra="forbid"`, UUID/regex/limites/discriminador), `INVALID_CATEGORY_ATTRIBUTES` (atributos incompatíveis com `acabamentos.categoria`).
- `404`: `NOT_FOUND` (recurso ou binário `.glb` ausente).
- `409`: `DUPLICATE_COD_MODELO`, `DUPLICATE_CODIGO_ACABAMENTO`, `DUPLICATE_NODE_NAME`, `ACABAMENTO_IN_USE` (`details[0].pecas_vinculadas_count`).
- `400`: `INVALID_GLB`, `GLB_NO_GEOMETRY`, `GLB_DRACO_UNSUPPORTED`, `INVALID_STATE_TRANSITION`, `LOGICAL_PART_CONVERSION_INVALID`.
- `413`: `PAYLOAD_TOO_LARGE` (verificado por `Content-Length` e contagem incremental em streaming).
- `500`: `INTERNAL_SERVER_ERROR` (stack trace registrado apenas em logs estruturados com `X-Request-ID`).

---

## Database Portability & Migration Strategy Summary

- **Engine & Alembic (`db/base.py`, `db/session.py`, `alembic/env.py`)**: `MetaData` com `NAMING_CONVENTION` determinística (`ix`/`uq`/`ck`/`fk`/`pk`), listener de `PRAGMA` (`WAL`, `foreign_keys=ON`, `busy_timeout=5000`, `synchronous=NORMAL`) e `check_same_thread=False` aplicados **somente** quando `dialect == "sqlite"`, pool configurável para PostgreSQL, e `render_as_batch=(dialect == "sqlite")` no Alembic.
- **Cutover SQLite ↔ PostgreSQL & Validação Dupla**: Documentados passo a passo em [data-model.md](./data-model.md) (§7–§8) e [quickstart.md](./quickstart.md) (§4, §6): pré-checagem SQLite → congelamento de escritas → `alembic upgrade head` no PostgreSQL → carga em ordem topológica FK (`modelos_3d` → `acabamentos` → `pecas_3d` → `peca_atributos_3d`) → validação de contagens/FKs/hashes/tipos → cutover por `DATABASE_URL` (com rollback via snapshot ou exportação reversa), além de suíte `pytest` parametrizada por `TEST_DATABASE_URL` contra ambos os motores.

---

## Project Structure

### Documentation (this feature)

```text
specs/001-visualizador-modelos-3d/
├── spec.md                            # Feature specification (US1..US4, FR-001..FR-016, SC-001..SC-007)
├── checklists/
│   └── requirements.md                # Spec quality checklist
├── plan.md                            # Consolidated implementation plan (/speckit-plan)
├── research.md                        # Phase 0 architectural, DB portability & 3D decisions
├── data-model.md                      # Phase 1 SQLite/PostgreSQL-portable schema, state machine & migration runbook
├── quickstart.md                      # Phase 1 declarative setup, dual-DB test & E2E verification scenarios
├── contracts/
│   ├── openapi.yaml                   # Phase 1 OpenAPI 3.1.0 REST contract (14 canonical ErrorCodes)
│   └── ui-stitch-layout.md            # Phase 1 Stitch + Lider Design UI contract & HTML overrides
└── tasks.md                           # Phase 2 implementation tasks (/speckit-tasks — next step)
```

### Source Code (repository root)

```text
./
├── backend/
│   ├── alembic.ini
│   ├── pyproject.toml
│   ├── alembic/
│   │   ├── env.py                               # Dialect-aware target_metadata + render_as_batch=(dialect == "sqlite")
│   │   └── versions/                            # Portable migrations (modelos_3d, acabamentos, pecas_3d, peca_atributos_3d)
│   ├── storage/
│   │   └── modelos/                             # Atomic versioned .glb storage (<modelo_id>/v<ver>_<sha8>.glb)
│   ├── app/
│   │   ├── main.py                              # FastAPI app factory, CORS, middlewares, exception handlers, /api/v1 routers
│   │   ├── core/
│   │   │   ├── config.py                        # BaseSettings: DATABASE_URL, STORAGE_DIR, MAX_GLB_SIZE_BYTES, CORS_ORIGINS, LOG_LEVEL, APP_VERSION
│   │   │   ├── errors.py                        # AppError hierarchy + global handlers (RequestValidationError, AppError, HTTPException, Exception)
│   │   │   ├── logging.py                       # Structured logger (request_id, method, route, status, latency)
│   │   │   └── middleware.py                    # RequestIdMiddleware (X-Request-ID + timing) & Content-Length guard
│   │   ├── db/
│   │   │   ├── base.py                          # DeclarativeBase, NAMING_CONVENTION (ix/uq/ck/fk/pk) & UTCDateTime TypeDecorator
│   │   │   └── session.py                       # Dialect-guarded engine (SQLite PRAGMAs vs PG pool), SessionLocal & get_db()
│   │   ├── storage/
│   │   │   └── glb_store.py                     # GlbStorage: atomic write (.tmp + fsync + os.replace), active-only file cleanup, stream read & model dir cleanup
│   │   └── modules/
│   │       ├── health/
│   │       │   └── router.py                    # GET /api/v1/health (SELECT 1)
│   │       ├── glb_inspector/
│   │       │   ├── validator.py                 # Size limit, 12-byte glTF 2.0 header, SHA-256 & Draco detection
│   │       │   ├── extractor.py                 # pygltflib DFS traversal + trimesh primitive Box3 + deterministic used_names naming
│   │       │   └── schemas.py                   # ExtractedNode & GlbInspectionResult (ORM/HTTP-agnostic)
│   │       ├── modelos/
│   │       │   ├── models.py                    # Modelo3D ORM
│   │       │   ├── schemas.py                   # ModeloCreateMultipart (blank-normalized), ModeloUpdateRequest, ModeloResponse, ConciliacaoResumo
│   │       │   ├── repository.py                # SQLAlchemy 2.0 queries (no commit) & derived part-count aggregations
│   │       │   ├── service.py                   # Transactional orchestration: create, .glb ingestion, non-destructive reconciliation, cascade delete
│   │       │   └── router.py                    # /api/v1/modelos* & /api/v1/modelos/{modelo_id}/glb
│   │       ├── pecas/
│   │       │   ├── models.py                    # Peca3D & PecaAtributo3D ORM (dual-dialect partial unique index)
│   │       │   ├── schemas.py                   # PecaCreateRequest, PecaUpdateRequest, PecaAtributosUpsertRequest, PecaResponse (Decimal -> float)
│   │       │   ├── repository.py                # Parts & attributes persistence
│   │       │   ├── service.py                   # State machine guards, logical part conversion, dim_* rules & category/orientation cross-validation
│   │       │   └── router.py                    # /api/v1/modelos/{modelo_id}/pecas & /api/v1/pecas*
│   │       └── acabamentos/
│   │           ├── models.py                    # Acabamento ORM with category CHECK constraints
│   │           ├── schemas.py                   # Discriminated union Create, UpdateRequest, Summary, Response, ListResponse
│   │           ├── repository.py                # Paginated/filtered catalog queries & pecas_vinculadas_count aggregation
│   │           ├── service.py                   # Persisted-category PATCH validation & 409 ACABAMENTO_IN_USE guard
│   │           └── router.py                    # /api/v1/acabamentos*
│   └── tests/
│       ├── conftest.py                          # Parameterized TEST_DATABASE_URL (SQLite temp / PostgreSQL) & synthetic .glb fixtures
│       ├── unit/                                # glb_inspector, deterministic naming, state machine, Pydantic schemas
│       ├── integration/                         # Dual-DB (SQLite + PG): Alembic lifecycle, reconciliation, CHECK/FK/partial index, UTC/Numeric parity
│       └── contract/                            # Strict OpenAPI 3.1.0 parity (400/404/409/413/422, headers, pagination, sorting)
│
├── frontend/
│   ├── package.json
│   ├── index.html                               # Google Fonts (Instrument Serif, Plus Jakarta Sans, JetBrains Mono)
│   ├── tailwind.config.ts                       # Lider Design tokens (#F4F1EA, #44403B, #9A9A81, #9CA3AF, error #B91C1C/#FEE2E2/#FECACA, full: 9999px)
│   ├── tsconfig.json                            # Strict TypeScript config
│   ├── vite.config.ts
│   ├── public/
│   │   └── draco/                               # Local offline DRACOLoader assets (draco_decoder.js/.wasm, draco_wasm_wrapper.js)
│   └── src/
│       ├── main.tsx
│       ├── App.tsx                              # QueryClientProvider + Lider top bar + routes (/, /modelos, /acabamentos) + deep-link ?modelo=&peca=
│       ├── api/
│       │   ├── client.ts                        # Fetch wrapper, buildGlbUrl(), ErrorResponse normalization (14 ErrorCodes)
│       │   ├── types.ts                         # TS contracts mirroring openapi.yaml (AcabamentoSummary vs AcabamentoResponse, nullables, pagination)
│       │   ├── modelos.ts                       # React Query hooks & mutations for /modelos & /glb
│       │   ├── pecas.ts                         # React Query hooks & mutations for /pecas & /atributos
│       │   └── acabamentos.ts                   # React Query hooks & mutations for /acabamentos (categoria, search, limit, offset)
│       ├── store/
│       │   └── useViewerStore.ts                # Zustand state (selected, hovered, hidden, isolated, showIgnored, helpers, cameraResetNonce, visibleBounds)
│       ├── three/
│       │   ├── safeExtras.ts                    # Fault-tolerant safeReadNodeExtras(object3d) helper (FR-015)
│       │   ├── meshMatcher.ts                   # Deterministic DFS traversal & unmodified/multi-primitive node matching (gltf.parser.associations)
│       │   ├── grainOrientation.ts              # Local mesh bounding-axis longest/second-longest calculation + angulo_veio_graus
│       │   ├── materialResolver.ts              # 3-tier PBR mapper + originalMaterialMap cache (Tier 2) + CanvasTexture + #9CA3AF singleton + .dispose()
│       │   ├── boundsCalculator.ts              # updateMatrixWorld(true) + THREE.Box3 on visible model meshes + unit-adaptive camera/grid + formatDimension(mm, unit) visual conversion
│       │   ├── ModelMeshNode.tsx                # R3F per-part wrapper (multi-primitive raycast, highlight, mesh.visible)
│       │   └── Viewport3D.tsx                   # R3F Canvas (#F6F3EC), DRACOLoader(/draco/), OrbitControls, optional helpers, floating pills
│       ├── components/
│       │   ├── layout/
│       │   │   └── TopNavBar.tsx                # Lider Design header, model selector, unit badge (mm|cm|m), + Novo Modelo CTA
│       │   ├── viewer/
│       │   │   ├── PartsListPanel.tsx           # Left synchronized parts list (search, filters, Incluir ignoradas toggle, rounded-full swatches, eye)
│       │   │   └── PartInspectorPanel.tsx       # Right inspector (dimensions, finish, observacao_visual, #9CA3AF fallback, Isolar Peça, Editar na Tabela)
│       │   ├── models/
│       │   │   ├── ModelRegistryList.tsx        # Registered models list with search, pending/absent counts, version/hash badges, Abrir no Visualizador 3D
│       │   │   ├── ModelUploadForm.tsx          # Create/Update .glb dropzone (descricao, unit-change confirmation guard, blank normalization)
│       │   │   ├── ReconciliationBanner.tsx     # Semantic ConciliacaoResumo banner
│       │   │   └── PartsDataTable.tsx           # Full parts table, search/filters, + Peça Lógica, Aprovar (Ativa), Converter em Peça Lógica, observacao_visual
│       │   └── finishes/
│       │       ├── FinishCatalogTable.tsx       # Category tabs, search, pagination (limit/offset), rounded-full swatches, VÍNCULOS badge
│       │       └── FinishEditorPanel.tsx        # Discriminated FR-007 form + editable codigo_acabamento (409) + parametros_visuais + deletion block
│       ├── pages/
│       │   ├── ViewerPage.tsx                   # Screen 1 — Visualizador 3D e Inspeção de Peças (strict 3-column workspace)
│       │   ├── ModelsPartsPage.tsx              # Screen 2 — Gestão de Modelos 3D, Upload .glb e Tabela de Peças
│       │   └── FinishesPage.tsx                 # Screen 3 — Catálogo Padronizado de Acabamentos
│       └── tests/
│           ├── safeExtras.test.ts
│           ├── meshMatcher.test.ts
│           ├── boundsCalculator.test.ts
│           ├── materialResolver.test.ts
│           ├── useViewerStore.test.ts
│           └── partsFlow.test.tsx
│
├── docs/
│   ├── referencias/                             # Reference guides and domain manuals (planned)
│   └── vault/
│       ├── 00-Visao-Geral/
│       │   └── Index_Visualizador-3D.md
│       └── Visualizador-3D-logbook/
│           ├── LOGBOOK_INDEX.md
│           └── 2026-11-26.md
│
└── specs/
    └── 001-visualizador-modelos-3d/             # Spec Kit specification, planning and contract artifacts
```

**Structure Decision**: Adotada a arquitetura web modular de 2 aplicações independentes (`./backend/` + `./frontend/`) e documentação centralizada (`./docs/`) conforme o **Princípio VI** da Constituição e as Diretrizes Operacionais do projeto. Nenhuma pasta avulsa fora de `./backend/`, `./frontend/`, `./docs/` e `./specs/` é criada na raiz.

---

## Stitch UI Reference

A interface web em `./frontend/` segue o contrato visual e funcional documentado em [contracts/ui-stitch-layout.md](./contracts/ui-stitch-layout.md), gerado no Google Stitch com o **Lider Design System Oficial**:

| Recurso Stitch | Identificador | Detalhes |
| :--- | :--- | :--- |
| **Projeto Stitch** | `4534708172598252225` (`projects/4534708172598252225`) | Título: `Visualizador-3D — Lider Design` |
| **Projeto Base (Fonte do Design System)** | `12882425912255927917` (`projects/12882425912255927917`) | Asset base: `assets/8cb54ebd2d344461b04befa5935cf11c` |
| **Design System Asset Anexado** | `assets/9f60585f0d2944e4a0eebeb6549463bf` | `Lider Design — Oficial` (`version: 1`) |
| **Tela 1 — Visualizador 3D** | `0087b6cceac9459faeb1fc2a23f21944` | `Visualizador 3D — Lider Design` (DESKTOP `2560×2048`) — Layout arquitetônico de 3 colunas, palco `#F6F3EC`, pílula flutuante `Dimensões Visíveis L × A × P`, seleção bidirecional e painel de inspeção |
| **Tela 2 — Modelos & Peças** | `e5c2dc8c2a7c491f896dcad95917849a` | `Modelos & Peças — Lider Design` (DESKTOP `2560×2454`) — Acervo de modelos, upload/atualização `.glb`, banner de conciliação não-destrutiva e tabela completa de peças |
| **Tela 3 — Catálogo de Acabamentos** | `16fe45cc458b4af89db48aa4a1bfd280` | `Catálogo de Acabamentos — Lider Design` (DESKTOP `2560×2968`) — Tabs por categoria, tabela com contador de vínculos e formulário discriminado com proteção contra exclusão em uso |

- **Guardrails de Implementação (Overrides de HTML do Stitch)**: Todas as divergências detectadas nos HTMLs gerados pelo Stitch (4ª coluna lateral e `"Exportar Cena"` na Tela 1; ausência de busca/`descricao`/ações de conciliação na Tela 2; `"Sincronizar GLB"` e campos incorretos de `Madeira` na Tela 3; `"full": "0.75rem"` e conflito `#BA1A1A` vs `#B91C1C`) estão explicitamente normatizadas na tabela de overrides em [contracts/ui-stitch-layout.md](./contracts/ui-stitch-layout.md) (§2.4), que prevalece integralmente sobre os artefatos HTML brutos do Stitch.

---

## Complexity Tracking

> **Nenhuma violação à Constituição detectada** nas verificações Pre-Design (Phase 0) e Post-Design (Phase 1). Nenhuma exceção ou desvio arquitetural precisa ser justificado.

| Violation | Why Needed | Simpler Alternative Rejected Because |
| :--- | :--- | :--- |
| *None* | *All 6 Core Principles satisfied* | *N/A* |
