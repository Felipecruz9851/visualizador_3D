---
description: "Task list for feature 001-visualizador-modelos-3d"
---

# Tasks: Cadastro e Visualização Interativa de Modelos 3D

**Input**: Design documents from `/specs/001-visualizador-modelos-3d/`  
**Prerequisites**: [plan.md](./plan.md) (required), [spec.md](./spec.md) (required — includes `## Clarifications` / `### Session 2026-11-26` Q1–Q5), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/openapi.yaml](./contracts/openapi.yaml), [contracts/ui-stitch-layout.md](./contracts/ui-stitch-layout.md), [quickstart.md](./quickstart.md)

**Tests**: Automated tests are **INCLUDED** as required by `.specify/memory/constitution.md` (Principle VI / Quality Gates), `plan.md`, `data-model.md` §8 (dual SQLite + PostgreSQL parity), and `quickstart.md` §4.

**Organization**: Tasks are grouped by user story (`US1`–`US4`) to enable independent implementation and verification of each slice while strictly preserving the 3-folder repository root (`./backend/`, `./frontend/`, `./docs/`).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (distinct files, no dependency on incomplete tasks)
- **[Story]**: User Story label (`[US1]`, `[US2]`, `[US3]`, `[US4]`) — used **only** in User Story phases (Phases 3–6)
- Every task includes exact project-relative file paths and explicit `data-model.md` `Entity.field` citations where schema constraints apply

## Path Conventions

- **Backend**: `backend/app/`, `backend/alembic/`, `backend/storage/`, `backend/tests/`, `backend/scripts/`
- **Frontend**: `frontend/src/`, `frontend/public/`
- **Docs**: `docs/vault/`, `docs/referencias/`
- **Specs**: `specs/001-visualizador-modelos-3d/`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Initialize the 3-folder repository layout, Python/Node tooling, Lider Design Tailwind tokens, local offline Draco assets, and lint/test runners.

- [X] T001 Create 3-folder root skeleton (`backend/`, `frontend/`, `docs/referencias/`) and binary storage root in `backend/storage/modelos/.gitkeep`
- [X] T002 [P] Initialize backend package metadata, FastAPI/SQLAlchemy 2.0/Alembic/`psycopg[binary]`/`pygltflib`/`trimesh`/pytest dependencies, and environment template in `backend/pyproject.toml` and `backend/.env.example`
- [X] T003 [P] Initialize Vite + React 18 + strict TypeScript + TanStack Query + Zustand + Three.js/R3F/Drei + Vitest configuration in `frontend/package.json`, `frontend/tsconfig.json`, and `frontend/vite.config.ts`
- [X] T004 [P] Configure Lider Design typography, palette (`#F4F1EA`, `#44403B`, `#9A9A81`, `#9CA3AF`), canonical error tokens (`#B91C1C`/`#FEE2E2`/`#FECACA`), and `borderRadius.full: 9999px` override in `frontend/tailwind.config.ts`, `frontend/index.html`, and `frontend/src/index.css`
- [X] T005 [P] Copy local offline `DRACOLoader` assets (`draco_decoder.js`, `draco_decoder.wasm`, `draco_wasm_wrapper.js`) per `specs/001-visualizador-modelos-3d/contracts/ui-stitch-layout.md` §5.4 into `frontend/public/draco/`
- [X] T006 [P] Configure Ruff lint/format rules and Vitest + Testing Library setup in `backend/pyproject.toml` and `frontend/src/tests/setup.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before any user story can begin: settings, canonical error envelope, SQLAlchemy 2.0 portable base/ORM/session, Alembic migrations, atomic `.glb` storage, health router, dual-DB test harness, and frontend API/navigation shell.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T007 Implement Pydantic `BaseSettings` (`DATABASE_URL`, `STORAGE_DIR`, `MAX_GLB_SIZE_BYTES=104857600` per `spec.md` Q5, `CORS_ORIGINS`, `LOG_LEVEL`, `APP_VERSION`) in `backend/app/core/config.py`
- [X] T008 [P] Implement `AppError` hierarchy, all 14 canonical `ErrorCode` values (`ErrorResponse`), and global handlers (`RequestValidationError`, `AppError`, `HTTPException`, `Exception`) per `specs/001-visualizador-modelos-3d/contracts/openapi.yaml` in `backend/app/core/errors.py`
- [X] T009 [P] Implement structured JSON logging (`X-Request-ID`, route, status, latency) and request-ID / `Content-Length` pre-check middlewares in `backend/app/core/logging.py` and `backend/app/core/middleware.py`
- [X] T010 Implement `DeclarativeBase`, deterministic `NAMING_CONVENTION` (`ix`/`uq`/`ck`/`fk`/`pk`), and `UTCDateTime` `TypeDecorator` per `specs/001-visualizador-modelos-3d/data-model.md` §2 in `backend/app/db/base.py`
- [X] T011 Implement dialect-guarded SQLAlchemy engine (`WAL`/`foreign_keys=ON`/`busy_timeout=5000`/`synchronous=NORMAL` and `check_same_thread=False` only when `dialect == "sqlite"`; pooling + UTC options when `dialect == "postgresql"`), `SessionLocal`, and `get_db()` in `backend/app/db/session.py`
- [X] T012 [P] Implement `Modelo3D` ORM model mapping all constrained fields (`modelos_3d.id`, `modelos_3d.cod_modelo`, `modelos_3d.nome`, `modelos_3d.descricao`, `modelos_3d.codigo_produto_externo`, `modelos_3d.unidade_medida`, `modelos_3d.glb_storage_key`, `modelos_3d.glb_nome_original`, `modelos_3d.glb_tamanho_bytes`, `modelos_3d.glb_sha256`, `modelos_3d.glb_versao`, `modelos_3d.created_at`, `modelos_3d.updated_at`) per `specs/001-visualizador-modelos-3d/data-model.md` §3.1 in `backend/app/modules/modelos/models.py`
- [X] T013 [P] Implement `Acabamento` ORM model mapping all constrained fields and category `CHECK`s (`acabamentos.id`, `acabamentos.codigo_acabamento`, `acabamentos.categoria`, `acabamentos.descricao`, `acabamentos.cor_hex`, `acabamentos.codigo_lamina`, `acabamentos.cor_codigo`, `acabamentos.brilho`, `acabamentos.textura`, `acabamentos.codigo_tecido`, `acabamentos.parametros_visuais`, `acabamentos.created_at`, `acabamentos.updated_at`) per `specs/001-visualizador-modelos-3d/data-model.md` §3.2 in `backend/app/modules/acabamentos/models.py`
- [X] T014 [P] Implement `Peca3D` and `PecaAtributo3D` ORM models mapping all constrained fields, `uq_pecas_3d_modelo_node` dual-dialect partial unique index, and `ON DELETE CASCADE`/`RESTRICT` FKs (`pecas_3d.id`, `pecas_3d.modelo_id`, `pecas_3d.node_name_3d`, `pecas_3d.node_path_3d`, `pecas_3d.rotulo_exibicao`, `pecas_3d.codigo_peca_externo`, `pecas_3d.dim_x`, `pecas_3d.dim_y`, `pecas_3d.dim_z`, `pecas_3d.tem_material_glb`, `pecas_3d.visivel_padrao`, `pecas_3d.status_conciliacao`, `pecas_3d.observacoes`, `pecas_3d.ordem_exibicao`, `pecas_3d.created_at`, `pecas_3d.updated_at`, `peca_atributos_3d.id`, `peca_atributos_3d.peca_id`, `peca_atributos_3d.acabamento_id`, `peca_atributos_3d.sentido_veio`, `peca_atributos_3d.angulo_veio_graus`, `peca_atributos_3d.sentido_trama`, `peca_atributos_3d.observacao_visual`, `peca_atributos_3d.created_at`, `peca_atributos_3d.updated_at`) per `specs/001-visualizador-modelos-3d/data-model.md` §3.3–§3.4 and §4 in `backend/app/modules/pecas/models.py`
- [X] T015 Configure Alembic (`render_as_batch=(dialect == "sqlite")`, dynamic `DATABASE_URL`) and generate initial portable migration covering `modelos_3d`, `acabamentos`, `pecas_3d`, and `peca_atributos_3d` in `backend/alembic.ini`, `backend/alembic/env.py`, and `backend/alembic/versions/0001_initial_schema.py`
- [X] T016 [P] Implement `GlbStorage` with atomic write (`.tmp` + `fsync` + `os.replace`), stream read, model directory cleanup, and superseded `.glb` file deletion for active-only retention per `spec.md` Q5 in `backend/app/storage/glb_store.py`
- [X] T017 [P] Implement `GET /api/v1/health` (`SELECT 1`) and FastAPI app factory with CORS, middlewares, exception handlers, and `/api/v1` router mounting in `backend/app/modules/health/router.py` and `backend/app/main.py`
- [X] T018 [P] Implement `TEST_DATABASE_URL`-parameterized SQLite/PostgreSQL fixtures, `TestClient` fixture, and synthetic `.glb` fixture builders (`pygltflib`/`trimesh`) in `backend/tests/conftest.py`
- [X] T019 [P] Implement dual-database portability integration tests (Alembic `upgrade`/`downgrade`, all named `CHECK`s, `uq_pecas_3d_modelo_node`, `ON DELETE CASCADE`/`RESTRICT`, `UTCDateTime`, `Uuid`, `Numeric`, `JSON`/`JSONB`) per `specs/001-visualizador-modelos-3d/data-model.md` §8 in `backend/tests/integration/test_db_portability.py`
- [X] T020 [P] Implement TypeScript API contracts (`api/types.ts`), fetch wrapper with `buildGlbUrl()` and `ErrorResponse` normalization (`api/client.ts`), `TopNavBar.tsx` Lider Design header, and router shell (`ViewerPage`, `ModelsPartsPage`, `FinishesPage` with `?modelo=&peca=`) in `frontend/src/api/types.ts`, `frontend/src/api/client.ts`, `frontend/src/components/layout/TopNavBar.tsx`, `frontend/src/App.tsx`, and `frontend/src/main.tsx`

**Checkpoint**: Foundation ready — dual-database migrations, modular app shell, error contracts, and frontend shell are operational; User Story phases can begin.

---

## Phase 3: User Story 1 - Cadastro de Modelo 3D e Captura Automática de Peças (Priority: P1) 🎯 MVP

**Goal**: Enable registering 3D models with unique `cod_modelo`, canonical `mm` storage (`unidade_medida`), and `.glb` upload (≤ 100 MB), automatically scanning scene geometry to populate `pecas_3d` in initial `pendente_revisao` status (`spec.md` Q4) with dimensions in `mm`, flagging parts without embedded material (`usa_cor_padrao_cinza = true`), and supporting full model CRUD.

**Independent Test**: Register `MOD-001` with a valid `.glb` containing 5 meshes (2 without embedded material), confirm `201 Created`, `5` captured `pecas_3d` rows in `pendente_revisao` with `mm` dimensions, `#9CA3AF` fallback indicator on the 2 material-less parts, duplicate/invalid/Draco/>100 MB rejections, and full list/get/patch/delete model lifecycle.

### Tests for User Story 1

> **NOTE**: Write these tests FIRST and verify they fail before implementing `glb_inspector` and `modelos` services/endpoints.

- [X] T021 [P] [US1] Write unit tests for 12-byte `.glb` header validation, `400 INVALID_GLB` (`.gltf`/corrupted/out-of-range `dim_*`), `400 GLB_NO_GEOMETRY`, `400 GLB_DRACO_UNSUPPORTED`, `413 PAYLOAD_TOO_LARGE` (>100 MB), deterministic `mesh_<node_index>` / `<name>__<k>` naming + literal collision truncation, and multi-primitive world `Box3` extraction in `backend/tests/unit/test_glb_inspector.py`
- [X] T022 [P] [US1] Write contract & integration tests for `POST/GET /api/v1/modelos`, `GET/PATCH/DELETE /api/v1/modelos/{modelo_id}`, `GET /api/v1/modelos/{modelo_id}/glb` (`ETag`, `Cache-Control`), `409 DUPLICATE_COD_MODELO`, blank multipart normalization, initial `pendente_revisao` status (`spec.md` Q4), and atomic rollback cleanup in `backend/tests/contract/test_modelos_contract.py`

### Implementation for User Story 1

- [X] T023 [P] [US1] Create ORM/HTTP-agnostic extraction DTOs (`ExtractedNode`, `GlbInspectionResult`) in `backend/app/modules/glb_inspector/schemas.py`
- [X] T024 [P] [US1] Implement binary glTF 2.0 validation (≤ 100 MB per `spec.md` Q5, 12-byte header/chunk lengths, SHA-256 hash, `KHR_draco_mesh_compression` rejection with `400 GLB_DRACO_UNSUPPORTED`) in `backend/app/modules/glb_inspector/validator.py`
- [X] T025 [US1] Implement deterministic DFS scene traversal (`pygltflib`), multi-primitive world `Box3` calculation (`trimesh`), finite & `0 <= dim_* <= 99999999.9999` validation (`400 INVALID_GLB`), embedded material flag (`tem_material_glb`), and deterministic `used_names` naming in `backend/app/modules/glb_inspector/extractor.py` (depends on T023, T024)
- [X] T026 [P] [US1] Implement `ModeloCreateMultipart`, `ModeloUpdateRequest`, `ModeloResponse`, and `ModeloListResponse` Pydantic v2 schemas (`extra="forbid"`, `blank_to_none` normalization, default `'mm'` canonical unit per `spec.md` Q3, derived `total_pecas`/`pecas_pendentes_revisao`/`pecas_ausentes_no_3d`, and `glb_download_url` without query string) citing `specs/001-visualizador-modelos-3d/data-model.md` §3.1 (`modelos_3d.id`, `modelos_3d.cod_modelo`, `modelos_3d.nome`, `modelos_3d.descricao`, `modelos_3d.codigo_produto_externo`, `modelos_3d.unidade_medida`, `modelos_3d.glb_storage_key`, `modelos_3d.glb_nome_original`, `modelos_3d.glb_tamanho_bytes`, `modelos_3d.glb_sha256`, `modelos_3d.glb_versao`, `modelos_3d.created_at`, `modelos_3d.updated_at`) in `backend/app/modules/modelos/schemas.py`
- [X] T027 [P] [US1] Implement `ModeloRepository` (CRUD queries without `commit()`, search/pagination, SQL `COUNT` aggregations for `total_pecas`/`pecas_pendentes_revisao`/`pecas_ausentes_no_3d`, and bulk `pecas_3d` insert) in `backend/app/modules/modelos/repository.py`
- [X] T028 [US1] Implement `ModeloService` for model creation (pre-validate `.glb` → atomic `GlbStorage.save()` → insert `modelos_3d` + bulk `pecas_3d` with initial `pecas_3d.status_conciliacao = 'pendente_revisao'` per `spec.md` Q4 → compensatory file cleanup on DB failure), metadata update (`modelos_3d.unidade_medida` display-only reinterpretation without mutating `pecas_3d.dim_x/y/z` per `spec.md` Q3), `.glb` download streaming, and cascade deletion with storage cleanup in `backend/app/modules/modelos/service.py` (depends on T025, T026, T027)
- [X] T029 [US1] Implement `/api/v1/modelos`, `/api/v1/modelos/{modelo_id}`, and `GET /api/v1/modelos/{modelo_id}/glb` (`ETag`, `Cache-Control: private, max-age=31536000, immutable`, `Content-Disposition`) endpoints in `backend/app/modules/modelos/router.py` and register in `backend/app/main.py` (depends on T028)
- [X] T030 [P] [US1] Implement TanStack Query hooks and mutations (`useModelosList`, `useModeloDetail`, `useCreateModelo`, `useUpdateModelo`, `useDeleteModelo`) in `frontend/src/api/modelos.ts`
- [X] T031 [P] [US1] Build `ModelRegistryList.tsx` (search, `pendente_revisao`/`ausente_no_3d` counts, `v<N> · sha256:<8>` badges, `"Abrir no Visualizador 3D"`, CRUD actions) and `ModelUploadForm.tsx` (`cod_modelo`, `nome`, `descricao`, `codigo_produto_externo`, display unit `mm` default / `cm` / `m` with edit-time visual-unit notice per `spec.md` Q3, `.glb` ≤ 100 MB dropzone, `ErrorResponse` handling) per `specs/001-visualizador-modelos-3d/contracts/ui-stitch-layout.md` §3.2 in `frontend/src/components/models/ModelRegistryList.tsx` and `frontend/src/components/models/ModelUploadForm.tsx`
- [X] T032 [US1] Build `ModelsPartsPage.tsx` (Screen 2 shell integrating `ModelRegistryList`, `ModelUploadForm`, and deep-linked `?modelo=` state) in `frontend/src/pages/ModelsPartsPage.tsx` (depends on T030, T031)

**Checkpoint**: User Story 1 is independently functional and testable — models can be registered with `.glb` uploads, parts extracted with `mm` dimensions and `#9CA3AF` flag, and full model CRUD works.

---

## Phase 4: User Story 2 - Visualização Interativa 3D, Inspeção de Peças e Controle de Visibilidade (Priority: P1)

**Goal**: Deliver the main 3D interactive workspace (`ViewerPage`) with Lider Design 3-column layout, bidirectional scene ↔ list selection, part inspector with dimensions converted visually to selected unit (`mm`/`cm`/`m` per `spec.md` Q3), real-time `THREE.Box3` visible assembly bounds excluding `ignorada` parts (`spec.md` Q1), temporary session-only visibility/isolation (`spec.md` Q2), `#9CA3AF` fallback for material-less parts, and fault-tolerant `userData`/`extras` reading.

**Independent Test**: Load a registered model via `/?modelo=<id>`, click parts in 3D canvas and parts list to verify bidirectional highlight (`< 0.5 s`) and accurate dimension/material inspection, toggle visibility/isolation/show-all (`< 0.3 s` with zero `/glb` network refetches and temporary session state only), verify `ignorada` parts stay hidden unless explicitly filtered, verify all-hidden empty state recovery, and test switching display unit `mm → cm → m`.

### Tests for User Story 2

> **NOTE**: Write these tests FIRST and verify they fail before implementing Three.js helpers, Zustand store, and viewer components.

- [X] T033 [P] [US2] Write unit tests for `safeReadNodeExtras` (missing/null/malformed/valid `extras`, `FR-015`) and `meshMatcher` (unnamed `mesh_<idx>`, `<name>__2`, literal collision, `gltf.parser.json.nodes` restriction, multi-primitive `THREE.Group`) in `frontend/src/tests/safeExtras.test.ts` and `frontend/src/tests/meshMatcher.test.ts`
- [X] T034 [P] [US2] Write unit tests for `boundsCalculator` (`updateMatrixWorld`, exclusion of helpers/`ignorada`/logical parts, all-hidden state, visual `mm`/`cm`/`m` scaling) and `useViewerStore` (initial `visivel_padrao`, temporary session hide/isolate/showAll, `showIgnored` filter) in `frontend/src/tests/boundsCalculator.test.ts` and `frontend/src/tests/useViewerStore.test.ts`

### Implementation for User Story 2

- [X] T035 [P] [US2] Implement fault-tolerant `safeReadNodeExtras(object3d)` helper guarding against missing, non-object, or malformed `userData`/`extras` in `frontend/src/three/safeExtras.ts`
- [X] T036 [P] [US2] Implement deterministic `meshMatcher.ts` using `gltf.parser.associations`, DFS pre-order traversal, `gltf.parser.json.nodes[nodeIndex]?.name` (restricting `object.name` fallback to `!Array.isArray(gltf.parser?.json?.nodes)`), collision-only 255-char truncation, `usedNames: Set<string>`, and `meshToNodeName` `WeakMap` in `frontend/src/three/meshMatcher.ts`
- [X] T037 [P] [US2] Implement `boundsCalculator.ts` (`updateMatrixWorld(true)`, `THREE.Box3` over visible model meshes excluding scene helpers/grid/`ignorada` unless filtered, zero-visible handling, and pure visual unit conversion helper `mm` → `cm` / `m` per `spec.md` Q3) in `frontend/src/three/boundsCalculator.ts`
- [X] T038 [P] [US2] Implement `useViewerStore.ts` Zustand store (`selectedPecaId`, `hoveredPecaId`, `hiddenPecaIds` initialized from `visivel_padrao` as temporary session state per `spec.md` Q2, `isolatedPecaId`, `showIgnored` defaulting `false` per `spec.md` Q1, `displayUnit` visual selector defaulting `'mm'` per `spec.md` Q3, `cameraResetNonce`, `visibleBounds`) in `frontend/src/store/useViewerStore.ts`
- [X] T039 [P] [US2] Implement `materialResolver.ts` base snapshot cache (`originalMaterialMap` preserving Tier 2 glTF materials) and singleton neutral gray `#9CA3AF` fallback (`Tier 3`, `FR-010`) with deterministic `.dispose()` cleanup in `frontend/src/three/materialResolver.ts`
- [X] T040 [US2] Implement `ModelMeshNode.tsx` (multi-primitive raycast selection, `#44403B` highlight, direct `mesh.visible` toggling without `.glb` reload) and `Viewport3D.tsx` (`#F6F3EC` R3F `Canvas`, local `/draco/` `DRACOLoader`, `OrbitControls`, unit-adaptive grid & camera framing, floating `Dimensões Visíveis (L × A × P)` pill, `"Nenhuma peça visível"` recovery overlay, and bottom camera/visibility toolbar) per `specs/001-visualizador-modelos-3d/contracts/ui-stitch-layout.md` §3.1 and §5 in `frontend/src/three/ModelMeshNode.tsx` and `frontend/src/three/Viewport3D.tsx` (depends on T035, T036, T037, T038, T039)
- [X] T041 [P] [US2] Build `PartsListPanel.tsx` (left synchronized panel with search, status filter chips, `Incluir ignoradas` toggle per `spec.md` Q1, `Mostrar Todas`, `rounded-full` finish/`#9CA3AF` swatches, `JetBrains Mono` `node_name_3d`, eye visibility toggle, `1.5px solid #44403B` active border) in `frontend/src/components/viewer/PartsListPanel.tsx` (depends on T038)
- [X] T042 [P] [US2] Build `PartInspectorPanel.tsx` (right inspector displaying `rotulo_exibicao`, `status_conciliacao` badge, `node_name_3d`, `codigo_peca_externo`, 3-column `Medidas (L × A × P)` formatted in active visual unit `mm`/`cm`/`m` per `spec.md` Q3, material/finish card or `"Sem material — Cor cinza padrão (#9CA3AF)"`, `observacoes`, `Ocultar na Cena`, `Isolar Peça`, `"Editar na Tabela"` deep-link) in `frontend/src/components/viewer/PartInspectorPanel.tsx` (depends on T037, T038)
- [X] T043 [US2] Build `ViewerPage.tsx` (Screen 1 strict 3-column layout fetching `GET /api/v1/modelos/{id}` and `GET /api/v1/modelos/{id}/pecas?incluir_ignoradas=true` with `?v=&h=` cache-busting, display-unit switcher `mm | cm | m`, and `?modelo=&peca=` deep-link synchronization) in `frontend/src/pages/ViewerPage.tsx` (depends on T030, T040, T041, T042)

**Checkpoint**: User Stories 1 AND 2 both work independently — the full P1 interactive 3D viewer MVP is complete and testable end-to-end.

---

## Phase 5: User Story 3 - Gestão de Propriedades das Peças e Catálogo de Acabamentos (Priority: P2)

**Goal**: Provide full CRUD for the 4-category standardized finish catalog (`madeira`, `laca`, `pintura_eletrostatica`, `tecido`) with deletion protection (`409 ACABAMENTO_IN_USE`), full CRUD on the model's parts table (including logical parts, `ignorada` marking, auto-promotion `pendente_revisao → ativa` on edit/approval per `spec.md` Q4, and `ignorada → ativa` guards), and decoupled physical grain/weave PBR rendering in Three.js without CAD re-export.

**Independent Test**: Create finishes across all 4 categories, verify invalid category attributes return `422`, bind `madeira` (`sentido_veio = "comprimento"`, `angulo_veio_graus`) and `tecido` (`sentido_trama`) to parts, verify `pendente_revisao` promotes automatically to `ativa` on save (`spec.md` Q4), confirm immediate PBR + local-axis grain rendering (`< 5 s`) and Tier 2/3 revert on `DELETE /atributos`, mark an auxiliary node `ignorada` (hidden in `ViewerPage` by default per `spec.md` Q1), create a logical part (`node_name_3d = null`), and confirm `409 ACABAMENTO_IN_USE` blocks deleting a referenced finish.

### Tests for User Story 3

> **NOTE**: Write these tests FIRST and verify they fail before implementing `acabamentos`, `pecas`, and PBR orientation modules.

- [X] T044 [P] [US3] Write contract & integration tests for `/api/v1/acabamentos*` (discriminated `AcabamentoCreateRequest` for all 4 categories, immutable `categoria` on `PATCH`, `codigo_acabamento` uniqueness `409`, `limit`/`offset` pagination, `extra="forbid"`, `422 VALIDATION_ERROR`, and `DELETE` `409 ACABAMENTO_IN_USE` with `pecas_vinculadas_count`) in `backend/tests/contract/test_acabamentos_contract.py`
- [X] T045 [P] [US3] Write contract & integration tests for `/api/v1/modelos/{id}/pecas`, `/api/v1/pecas/{id}`, and `/api/v1/pecas/{id}/atributos` (auto-promotion `pendente_revisao → ativa` per `spec.md` Q4, `ignorada → ativa` with absent-node `400 INVALID_STATE_TRANSITION`, logical part creation & `400 LOGICAL_PART_CONVERSION_INVALID`, `status` precedence over `incluir_ignoradas`, `422 INVALID_CATEGORY_ATTRIBUTES`, and `DELETE /atributos`) in `backend/tests/contract/test_pecas_contract.py`
- [X] T046 [P] [US3] Write unit tests for `grainOrientation.ts` and `materialResolver.ts` (local `Box3` longest/second-longest axes on rotated/inclined meshes, `sentido_veio`/`angulo_veio_graus`/`sentido_trama` rotation, planar/triplanar UV fallback on UV-less meshes, Tier 1 PBR + `CanvasTexture`, Tier 2 `originalMaterialMap` restore, Tier 3 `#9CA3AF`, and `.dispose()`) in `frontend/src/tests/materialResolver.test.ts`

### Implementation for User Story 3

- [X] T047 [P] [US3] Implement `AcabamentoCreateRequest` (discriminated union across `madeira`/`laca`/`pintura_eletrostatica`/`tecido`), `AcabamentoUpdateRequest` (excluding `categoria`), `ParametrosVisuais`, `AcabamentoSummary`, `AcabamentoResponse`, and `AcabamentoListResponse` citing `specs/001-visualizador-modelos-3d/data-model.md` §3.2 (`acabamentos.id`, `acabamentos.codigo_acabamento`, `acabamentos.categoria`, `acabamentos.descricao`, `acabamentos.cor_hex`, `acabamentos.codigo_lamina`, `acabamentos.cor_codigo`, `acabamentos.brilho`, `acabamentos.textura`, `acabamentos.codigo_tecido`, `acabamentos.parametros_visuais`, `acabamentos.created_at`, `acabamentos.updated_at`) in `backend/app/modules/acabamentos/schemas.py`
- [X] T048 [P] [US3] Implement `AcabamentoRepository` (category/search filtering, deterministic sorting, `limit`/`offset` pagination, `pecas_vinculadas_count` SQL aggregation, and `ON DELETE RESTRICT` integrity lookup) in `backend/app/modules/acabamentos/repository.py`
- [X] T049 [US3] Implement `AcabamentoService` (persisted-category cross-validation on `PATCH`, duplicate `409 DUPLICATE_CODIGO_ACABAMENTO`, `409 ACABAMENTO_IN_USE` deletion guard with `pecas_vinculadas_count`) and `/api/v1/acabamentos*` endpoints in `backend/app/modules/acabamentos/service.py` and `backend/app/modules/acabamentos/router.py` (depends on T047, T048)
- [X] T050 [P] [US3] Implement `PecaCreateRequest`, `PecaUpdateRequest`, `PecaAtributosUpsertRequest`, `PecaAtributosResponse`, `PecaResponse` (`Decimal` → `float` JSON `number`, `usa_cor_padrao_cinza`, `cor_padrao_hex = "#9CA3AF"`), and `PecaListResponse` citing `specs/001-visualizador-modelos-3d/data-model.md` §3.3–§3.4 (`pecas_3d.id`, `pecas_3d.modelo_id`, `pecas_3d.node_name_3d`, `pecas_3d.node_path_3d`, `pecas_3d.rotulo_exibicao`, `pecas_3d.codigo_peca_externo`, `pecas_3d.dim_x`, `pecas_3d.dim_y`, `pecas_3d.dim_z`, `pecas_3d.tem_material_glb`, `pecas_3d.visivel_padrao`, `pecas_3d.status_conciliacao`, `pecas_3d.observacoes`, `pecas_3d.ordem_exibicao`, `pecas_3d.created_at`, `pecas_3d.updated_at`, `peca_atributos_3d.id`, `peca_atributos_3d.peca_id`, `peca_atributos_3d.acabamento_id`, `peca_atributos_3d.sentido_veio`, `peca_atributos_3d.angulo_veio_graus`, `peca_atributos_3d.sentido_trama`, `peca_atributos_3d.observacao_visual`, `peca_atributos_3d.created_at`, `peca_atributos_3d.updated_at`) in `backend/app/modules/pecas/schemas.py`
- [X] T051 [P] [US3] Implement `PecaRepository` (`status` over `incluir_ignoradas` filter precedence, search across `rotulo_exibicao`/`node_name_3d`/`codigo_peca_externo`, deterministic `ordem_exibicao ASC, rotulo_exibicao ASC, id ASC` ordering, and attributes upsert/delete) in `backend/app/modules/pecas/repository.py`
- [X] T052 [US3] Implement `PecaService` (auto-promotion `pendente_revisao → ativa` on metadata/finish save per `spec.md` Q4, `ignorada → ativa` active-`.glb` existence check via `GlbInspector` or logical conversion, `dim_*` logical-part-only enforcement, and cross-table finish category validation `422 INVALID_CATEGORY_ATTRIBUTES`) and `/api/v1/modelos/{modelo_id}/pecas`, `/api/v1/pecas/{peca_id}`, `/api/v1/pecas/{peca_id}/atributos` endpoints in `backend/app/modules/pecas/service.py` and `backend/app/modules/pecas/router.py` (depends on T025, T048, T050, T051)
- [X] T053 [P] [US3] Implement `grainOrientation.ts` (physical longest/second-longest axes on local mesh geometry + `angulo_veio_graus`) and extend `materialResolver.ts` with Tier 1 procedural PBR (`CanvasTexture` wood grain & fabric weave, lacquer gloss, metallic/microtextured electrostatic paint, local planar/triplanar UV generation on cloned `BufferGeometry`, and `.dispose()`) in `frontend/src/three/grainOrientation.ts` and `frontend/src/three/materialResolver.ts` (depends on T039)
- [X] T054 [P] [US3] Implement TanStack Query hooks and mutations for `/acabamentos*` and `/pecas*` (with automatic cache invalidation on `modelo` & `pecas` queries) in `frontend/src/api/acabamentos.ts` and `frontend/src/api/pecas.ts`
- [X] T055 [P] [US3] Build `FinishCatalogTable.tsx` (category filter tabs, search, `limit`/`offset` pagination, `rounded-full` swatches, `VÍNCULOS` badge, disabled delete button when `pecas_vinculadas_count > 0`) and `FinishEditorPanel.tsx` (discriminated category fields, immutable `categoria` on edit, editable `codigo_acabamento` handling `409`, `parametros_visuais`, `#FFFBEB` deletion-protection notice) per `specs/001-visualizador-modelos-3d/contracts/ui-stitch-layout.md` §3.3 in `frontend/src/components/finishes/FinishCatalogTable.tsx` and `frontend/src/components/finishes/FinishEditorPanel.tsx` (depends on T054)
- [X] T056 [US3] Build `FinishesPage.tsx` (Screen 3 without any `"Sincronizar GLB"` action per §2.4 overrides) in `frontend/src/pages/FinishesPage.tsx` (depends on T055)
- [X] T057 [US3] Build `PartsDataTable.tsx` (status tabs incl. `Ignoradas`, `+ Peça Lógica`, inline/drawer editor for `rotulo_exibicao`, `codigo_peca_externo`, `visivel_padrao`, `observacoes`, `observacao_visual`, finish binding + `sentido_veio`/`angulo_veio_graus`/`sentido_trama`, `dim_*` edit only when `node_name_3d === null`, `"Aprovar (Ativa)"`, `"Ignorar"`, `"Restaurar (Ativa)"` handling `400 INVALID_STATE_TRANSITION` → `"Converter em Peça Lógica"`, `"Excluir"` finish binding) and integrate into `ModelsPartsPage.tsx` and `ViewerPage.tsx` (`materialResolver` Tier 1 integration) in `frontend/src/components/models/PartsDataTable.tsx`, `frontend/src/pages/ModelsPartsPage.tsx`, and `frontend/src/pages/ViewerPage.tsx` (depends on T032, T043, T053, T054)
- [X] T058 [US3] Write UI flow tests covering discriminated finish creation, `409 ACABAMENTO_IN_USE` deletion guard, part finish/grain assignment + removal, auto-promotion `pendente_revisao → ativa`, and `400 INVALID_STATE_TRANSITION` → `"Converter em Peça Lógica"` in `frontend/src/tests/partsFlow.test.tsx` (depends on T056, T057)

**Checkpoint**: User Stories 1, 2, AND 3 all work independently — catalog finishes, part metadata, physical grain orientation, logical parts, and ignored-node filtering are complete.

---

## Phase 6: User Story 4 - Atualização de Arquivo `.glb` com Conciliação Não-Destrutiva (Priority: P3)

**Goal**: Support replacing a model's `.glb` with strictly non-destructive reconciliation (preserving manual edits, keeping `ignorada` and logical parts untouched, inserting new nodes as `pendente_revisao`, flagging missing nodes as `ausente_no_3d`, short-circuiting identical SHA-256 uploads, deleting only the superseded `.glb` file after commit per `spec.md` Q5, and rendering `ConciliacaoResumo` + recovery actions in Screen 2).

**Independent Test**: Re-upload an identical `.glb` (`idempotente == true`, `glb_versao` unchanged), then upload a revised `mesa_v2.glb` (`1` matched edited part, `1` ignored part, `1` logical part, `1` removed part, `2` new parts) and verify all manual edits preserved, dimensions updated, `2` new parts in `pendente_revisao`, `1` removed part in `ausente_no_3d`, old `.glb` file deleted from disk after commit, `ReconciliationBanner` displayed, and `?v=2&h=...` loads updated geometry cleanly.

### Tests for User Story 4

> **NOTE**: Write these tests FIRST and verify they fail before implementing reconciliation logic and UI.

- [X] T059 [P] [US4] Write integration & contract tests for `PUT /api/v1/modelos/{modelo_id}/glb` (identical SHA-256 idempotency, matched/new/missing/reappeared/`ignorada`/logical part transitions, mutually exclusive `ConciliacaoResumo` counts, manual edit preservation, active-only old `.glb` cleanup on disk after commit per `spec.md` Q5, and rollback preserving old `.glb` on failure) in `backend/tests/integration/test_reconciliacao.py`

### Implementation for User Story 4

- [X] T060 [P] [US4] Implement `ConciliacaoResumo` and `ModeloConciliacaoResponse` schemas in `backend/app/modules/modelos/schemas.py`
- [X] T061 [US4] Implement `ModeloService.replace_glb_and_reconcile()` (SHA-256 idempotency short-circuit, atomic save + non-destructive reconciliation per `data-model.md` §5, delete superseded `.glb` file only after successful DB commit per `spec.md` Q5) and `PUT /api/v1/modelos/{modelo_id}/glb` endpoint in `backend/app/modules/modelos/service.py` and `backend/app/modules/modelos/router.py` (depends on T028, T029, T060)
- [X] T062 [P] [US4] Build `ReconciliationBanner.tsx` (semantic `#F0FDF4`/`#FFFBEB` summary banner displaying `versao_anterior → versao_nova`, `idempotente`, `mantidas`, `novas_pendentes`, `ausentes_no_3d`, `ignoradas_preservadas`, `logicas_preservadas`) in `frontend/src/components/models/ReconciliationBanner.tsx`
- [X] T063 [US4] Wire `useReplaceModeloGlb` mutation (`frontend/src/api/modelos.ts`), `"Atualizar .glb (Conciliar)"` flow (`ModelUploadForm.tsx`), `ausente_no_3d` / `pendente_revisao` inline recovery actions (`PartsDataTable.tsx`), and `?v=&h=` cache-busted refresh (`ModelsPartsPage.tsx`) in `frontend/src/api/modelos.ts`, `frontend/src/components/models/ModelUploadForm.tsx`, `frontend/src/components/models/PartsDataTable.tsx`, and `frontend/src/pages/ModelsPartsPage.tsx` (depends on T031, T057, T061, T062)

**Checkpoint**: All 4 user stories (US1–US4) are independently functional, reconciled across DB, API, and 3D UI.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Synchronize existing plan/contract docs with Session 2026-11-26 clarifications (Q3–Q5), add operational SQLite → PostgreSQL cutover tooling and live OpenAPI parity check, run full dual-DB/frontend verification gates, and update vault/logbook.

- [X] T064 [P] Synchronize `specs/001-visualizador-modelos-3d/plan.md`, `specs/001-visualizador-modelos-3d/data-model.md`, `specs/001-visualizador-modelos-3d/contracts/openapi.yaml`, `specs/001-visualizador-modelos-3d/contracts/ui-stitch-layout.md`, and `specs/001-visualizador-modelos-3d/quickstart.md` with Session 2026-11-26 Clarifications Q3 (canonical `mm` storage + UI-only unit display conversion), Q4 (initial `pendente_revisao` + auto-promotion to `ativa` on edit/approval), and Q5 (active-only `.glb` file retention)
- [X] T065 [P] Implement SQLite ↔ PostgreSQL topological FK data-copy & post-migration parity verification CLI (`modelos_3d` → `acabamentos` → `pecas_3d` → `peca_atributos_3d`) per `specs/001-visualizador-modelos-3d/data-model.md` §7 in `backend/scripts/migrate_sqlite_to_postgres.py`
- [X] T066 [P] Implement live FastAPI OpenAPI schema parity test asserting generated schema matches `specs/001-visualizador-modelos-3d/contracts/openapi.yaml` paths, schemas, and `ErrorCode`s in `backend/tests/contract/test_openapi_parity.py`
- [X] T067 Run full backend lint and test verification (`ruff check backend/`, `pytest -v` on SQLite, plus `TEST_DATABASE_URL` PostgreSQL parity suite when configured) against `backend/`
- [X] T068 Run full frontend typecheck, unit/flow tests, production build (`npx tsc --noEmit`, `npm test -- --run`, `npm run build`), and execute `specs/001-visualizador-modelos-3d/quickstart.md` E2E scenarios in `frontend/`
- [X] T069 [P] Update `docs/vault/00-Visao-Geral/Index_Visualizador-3D.md` and `docs/vault/Visualizador-3D-logbook/` with implementation completion status and relative POSIX paths (`./...`)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately.
- **Foundational (Phase 2)**: Depends on Setup completion — **BLOCKS** all user stories (`US1`–`US4`).
- **User Story 1 (Phase 3 — P1 MVP)**: Depends on Foundational (Phase 2).
- **User Story 2 (Phase 4 — P1)**: Depends on Foundational (Phase 2) and consumes `GET /modelos/{id}`, `/glb`, `/pecas` delivered by US1 (`T029`, `T030`) for live integration (Three.js pure modules `T035`–`T039` and unit tests `T033`–`T034` can start in parallel right after Phase 2).
- **User Story 3 (Phase 5 — P2)**: Depends on Foundational (Phase 2); `T047`–`T049` (finishes backend) and `T054`–`T056` (finishes frontend) are fully independent, while `T052` (parts service) uses `GlbInspector` (`T025`) and `T057` integrates with `ModelsPartsPage` (`T032`) and `ViewerPage` (`T043`).
- **User Story 4 (Phase 6 — P3)**: Depends on US1 (`T028`, `T029`, `T031`) and US3 (`T057`) for full non-destructive preservation and recovery UI.
- **Polish (Phase 7)**: `T064` can run immediately alongside Phase 3; `T065`–`T066` after Phase 2/6; `T067`–`T069` after all desired user stories complete.

### Within Each User Story

- Tests (`[P]`) MUST be written and confirmed failing before implementing corresponding services/modules.
- Schemas & Repositories before Services; Services before Routers.
- Pure Three.js utilities & Zustand store (`[P]`) before R3F/UI pages.
- Backend API + Frontend hooks before page integration.

---

## Parallel Examples

### User Story 1 (Phase 3)
```text
# Parallel tests first:
T021 (backend/tests/unit/test_glb_inspector.py) || T022 (backend/tests/contract/test_modelos_contract.py)

# Parallel pure backend/frontend building blocks:
T023 (glb_inspector/schemas.py) || T024 (glb_inspector/validator.py) || T026 (modelos/schemas.py) || T027 (modelos/repository.py) || T030 (api/modelos.ts) || T031 (ModelRegistryList + ModelUploadForm)
```

### User Story 2 (Phase 4)
```text
# Parallel Three.js & Zustand tests + core utilities:
T033 (safeExtras.test.ts + meshMatcher.test.ts) || T034 (boundsCalculator.test.ts + useViewerStore.test.ts)
T035 (safeExtras.ts) || T036 (meshMatcher.ts) || T037 (boundsCalculator.ts) || T038 (useViewerStore.ts) || T039 (materialResolver.ts)
# Then UI panels in parallel:
T041 (PartsListPanel.tsx) || T042 (PartInspectorPanel.tsx)
```

### User Story 3 (Phase 5)
```text
# Parallel contract/unit tests:
T044 (test_acabamentos_contract.py) || T045 (test_pecas_contract.py) || T046 (materialResolver.test.ts)
# Parallel backend schemas/repos & frontend PBR/hooks:
T047 (acabamentos/schemas.py) || T048 (acabamentos/repository.py) || T050 (pecas/schemas.py) || T051 (pecas/repository.py) || T053 (grainOrientation + materialResolver Tier 1) || T054 (api/acabamentos.ts + api/pecas.ts)
```

### User Story 4 (Phase 6)
```text
T059 (test_reconciliacao.py) || T060 (ConciliacaoResumo schemas) || T062 (ReconciliationBanner.tsx)
```

---

## Implementation Strategy

### MVP First (User Story 1 + User Story 2 — Full P1 Core)
1. Complete **Phase 1: Setup** (`T001`–`T006`) and **Phase 2: Foundational** (`T007`–`T020`).
2. Complete **Phase 3: User Story 1** (`T021`–`T032`) → **Validate independently** (upload `.glb`, inspect captured `pecas_3d` in `mm` + `#9CA3AF` flags).
3. Complete **Phase 4: User Story 2** (`T033`–`T043`) → **Validate independently** (interactive 3D viewer, click-to-inspect, `Box3`, instant visibility/isolation without `.glb` reload).
4. **STOP and VALIDATE**: Demo functional P1 MVP (upload `.glb` → inspect parts & dimensions → hide/isolate in 3D).

### Incremental Delivery & Parallel Team Strategy
1. After Phase 2:
   - **Backend Track**: `T021`–`T029` (US1) → `T044`–`T052` (US3) → `T059`–`T061` (US4) → `T065`–`T067`.
   - **Frontend Track**: `T030`–`T032` (US1 UI) → `T033`–`T043` (US2 3D Viewer) → `T053`–`T058` (US3 Catalog/Table/PBR) → `T062`–`T063` (US4 Reconciliation UI) → `T068`.
   - **Docs / Sync Track**: `T064` (align Q3/Q4/Q5 across plan/contracts) → `T069` (vault/logbook).

---

## Notes

- Tasks marked `[P]` touch distinct files with zero dependency on incomplete tasks.
- Every constrained column in `data-model.md` is explicitly cited by `Entity.field` in `T012`, `T013`, `T014`, `T026`, `T047`, and `T050` — consult `data-model.md` for canonical `CHECK` expressions, lengths, and nullability rather than duplicating rules.
- `T064` should be executed right before or alongside implementation so `plan.md`, `data-model.md`, `openapi.yaml`, and `ui-stitch-layout.md` reflect the Session 2026-11-26 clarifications (Q3 `mm` canonical unit + UI-only display conversion, Q4 initial `pendente_revisao` + auto-promotion to `ativa`, and Q5 active-only `.glb` file retention).
- Never run `git commit` without explicit user permission per project governance rules.
