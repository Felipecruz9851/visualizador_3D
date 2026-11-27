# Technical Research: Cadastro e Visualização Interativa de Modelos 3D

**Feature Branch**: `001-visualizador-modelos-3d`  
**Date**: 2026-11-26  
**Scope**: Phase 0 architectural, database portability, backend/3D processing, reconciliation engine, material rendering, and frontend state decisions aligned with [spec.md](./spec.md) and [constitution.md](../../.specify/memory/constitution.md).

---

## 1. Backend Modular Architecture, Strict Pydantic v2 Contracts & Global Error Envelope

### Decision
Estruturar `./backend/app/` em módulos verticais de domínio (`health`, `glb_inspector`, `modelos`, `pecas`, `acabamentos`) apoiados por infraestrutura compartilhada (`core`, `db`, `storage`) com fronteira rígida `Router → Service → Repository`. Adotar **Pydantic v2** com classe base `StrictRequestSchema` (`ConfigDict(extra="forbid", str_strip_whitespace=True)`) em todos os payloads de entrada JSON e helper compartilhado para `multipart/form-data`, aplicando normalização uniforme `blank_to_none` após `strip()` em todos os campos de texto opcionais anuláveis (`nome`, `descricao`, `codigo_produto_externo`, `codigo_peca_externo`, `observacoes`, `observacao_visual`), serialização garantida de `Decimal` para `float` JSON (`number`) nos schemas de saída e handlers globais de exceção padronizando 100% das falhas (`422 RequestValidationError`, `AppError`, `HTTPException` e `500`) para `ErrorResponse`.

### Rationale
- **Conformidade 100% com OpenAPI 3.1.0 (FR-016)**: Por padrão, o FastAPI serializa `RequestValidationError` como `{"detail": [...]}` — incompatível com `ErrorResponse` definido em [contracts/openapi.yaml](./contracts/openapi.yaml). Registrar um exception handler customizado para `RequestValidationError` em `app/core/errors.py` converte erros de schema (incluindo campos extras rejeitados por `extra="forbid"`) em `422` com `error_code = "VALIDATION_ERROR"` e `details` tipados (`field`, `reason`, `error_type`).
- **Paridade Numérica `Numeric` ↔ JSON `number`**: Colunas `Numeric(12, 4)` (`dim_x`, `dim_y`, `dim_z`) e `Numeric(6, 2)` (`angulo_veio_graus`) retornam `decimal.Decimal` no SQLAlchemy. Tipar esses campos nos schemas de resposta Pydantic como `float` (`float | None`, com `from_attributes=True`) assegura que tanto SQLite quanto PostgreSQL serializem números JSON nativos conforme `openapi.yaml` (`type: number`), evitando strings como `"620.0000"`.
- **Normalização uniforme `blank_to_none` (`StrictRequestSchema` em `multipart/form-data` e JSON `POST`/`PATCH`/`PUT`)**: Campos de texto opcionais anuláveis (`nome`, `descricao`, `codigo_produto_externo`, `codigo_peca_externo`, `observacoes`, `observacao_visual`) em `ModeloCreateMultipart`, `ModeloUpdateRequest`, `PecaCreateRequest`, `PecaUpdateRequest`, `PecaAtributosUpsertRequest` e eventuais campos equivalentes em `AcabamentoUpdateRequest` passam por `strip()` (`str_strip_whitespace=True`) seguido de `blank_to_none` (convertendo `""` ou whitespace-only em `None`/`null` antes da validação/persistência). Em contrapartida, campos estruturais ou códigos discriminados com `minLength: 1` (`PecaCreateRequest.node_name_3d`, `PecaUpdateRequest.node_name_3d`, `AcabamentoUpdateRequest.codigo_lamina`/`cor_codigo`/`codigo_tecido`) rejeitam `""`/whitespace após `strip()` com `422 VALIDATION_ERROR` em vez de converter silenciosamente para `None`.
- **Segurança contra vazamento de stack traces**: Um handler global de `Exception` intercepta falhas imprevistas retornando `500 INTERNAL_SERVER_ERROR` em `ErrorResponse` com `timestamp` UTC, registrando o traceback apenas nos logs estruturados associados ao `X-Request-ID`.

### Alternatives Considered
- **Manter handler padrão de `422` do FastAPI**: Rejeitado porque quebraria o parser único de `ErrorResponse` no cliente frontend (`client.ts`) e divergiria de `contracts/openapi.yaml`.
- **Serializar `Decimal` como string**: Rejeitado porque `ui-stitch-layout.md` e `openapi.yaml` esperam números JSON diretos para cálculos e formatação `L × A × P`.
- **Layout MVC plano (`models/`, `routers/`, `services/`)**: Rejeitado porque mistura domínios distintos em pastas únicas e dificulta a evolução isolada de `glb_inspector`, `modelos`, `pecas` e `acabamentos`.

---

## 2. Database Engine, Portable Schema, Alembic & SQLite↔PostgreSQL Migration

### Decision
Adotar **SQLAlchemy 2.0** (declarative `Mapped` / `mapped_column` ORM com fronteiras explícitas de transação em `Service`/`Repository`) e migrações **Alembic** visando **SQLite 3.35+** para implantação local/single-node e **PostgreSQL 15+** (`postgresql+psycopg://`) apenas por troca de `DATABASE_URL`, garantindo paridade estrita entre dialetos em tipos, constraints, sessão, migrações e testes (detalhado em [data-model.md](./data-model.md)):

1. **Engine & Sessão Protegidos por Dialeto (`app/db/session.py`)**:
   - **SQLite (`engine.dialect.name == "sqlite"`)**: Configurar `connect_args={"check_same_thread": False}` para o threadpool do FastAPI e registrar `@event.listens_for(engine, "connect")` executando `PRAGMA journal_mode=WAL;`, `PRAGMA foreign_keys=ON;`, `PRAGMA busy_timeout=5000;` e `PRAGMA synchronous=NORMAL;` exclusivamente quando `dialect == "sqlite"`.
   - **PostgreSQL (`engine.dialect.name == "postgresql"`)**: Omitir listeners `PRAGMA` e `check_same_thread`; configurar `pool_pre_ping=True`, `pool_size=10`, `max_overflow=20`, `pool_recycle=1800` e timezone UTC na sessão (`connect_args={"options": "-c timezone=utc"}`).
   - Utilizar `Session` síncrona (`SessionLocal`) executada no threadpool anyio do FastAPI para compartilhar uma única configuração uniforme entre transações e parsing síncrono (`pygltflib`/`trimesh`) e Alembic.
2. **Convenção Compartilhada de `MetaData` & Tipos Portáveis (`app/db/base.py`)**:
   - Configurar `MetaData(naming_convention={"ix": "ix_%(column_0_label)s", "uq": "uq_%(table_name)s_%(column_0_name)s", "ck": "ck_%(table_name)s_%(constraint_name)s", "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s", "pk": "pk_%(table_name)s"})` no `DeclarativeBase`.
   - Usar `Uuid(as_uuid=True)` (`CHAR(32)` no SQLite, `UUID` nativo no PostgreSQL, retornando `uuid.UUID` em Python e strings RFC 4122 de 36 caracteres na API).
   - Implementar `UTCDateTime(TypeDecorator)` envolvendo `DateTime(timezone=True)` (`cache_ok=True`) para normalizar leituras naive do SQLite para `timezone.utc`, combinando `server_default=func.now()` com `default`/`onupdate` UTC em Python.
   - Usar `Numeric(12, 4)` (`dim_x/y/z`) e `Numeric(6, 2)` (`angulo_veio_graus`) convertidos para JSON `number` (`float`) nos schemas Pydantic de resposta e validados dentro das tolerâncias `1e-4` / `1e-2` em testes duplos (devido à afinidade `REAL` do SQLite vs `NUMERIC` de ponto fixo no PostgreSQL).
   - Usar `JSON().with_variant(JSONB(), "postgresql")` para `acabamentos.parametros_visuais` (proibindo operadores JSON SQL específicos de dialeto), `Boolean` com `server_default=sa.false()`/`sa.true()` (nunca `0`/`1` literais), e `String(N)` + constraints `CHECK` nomeadas em vez de `ENUM` nativo do PostgreSQL.
3. **Constraints Nomeadas Portáveis & Índice Único Parcial Dual-Dialeto**:
   - Declarar todas as regras de enum, strings não vazias (`length(trim(...)) > 0`), limites numéricos e integridade por categoria como `CHECK` explicitamente nomeadas (`ck_modelos_3d_*`, `ck_acabamentos_*`, `ck_pecas_3d_*`, `ck_peca_atributos_3d_*`). Para `cor_hex`, usar `CHECK (length(cor_hex) = 7 AND cor_hex LIKE '#______')` na DDL combinado com regex estrito `^#[0-9A-Fa-f]{6}$` no Pydantic (evitando `GLOB` exclusivo do SQLite e `~` exclusivo do PostgreSQL).
   - Declarar `uq_pecas_3d_modelo_node` via `Index("uq_pecas_3d_modelo_node", "modelo_id", "node_name_3d", unique=True, sqlite_where=text("node_name_3d IS NOT NULL"), postgresql_where=text("node_name_3d IS NOT NULL"))`.
   - Criar `ix_peca_atributos_3d_acabamento_id` explicitamente porque o PostgreSQL não indexa automaticamente colunas FK.
4. **Alembic Batch Mode & Runbook de Migração SQLite ↔ PostgreSQL**:
   - Configurar `alembic/env.py` com `render_as_batch=(dialect == "sqlite")`, `compare_type=True` e `compare_server_default=True` para que alterações de colunas/constraints funcionem no SQLite sem alterar a DDL transacional nativa do PostgreSQL.
   - Adotar o fluxo de cutover/rollback documentado em [data-model.md](./data-model.md) (§7): pré-checagem (`PRAGMA integrity_check`, `glb_storage_key` relativo POSIX) → congelamento de escritas e WAL checkpoint → `alembic upgrade head` no PostgreSQL destino → cópia determinística em ordem topológica FK (`modelos_3d` → `acabamentos` → `pecas_3d` → `peca_atributos_3d`) → verificação de contagem de linhas, FKs, índice parcial e hashes → troca de `DATABASE_URL` (com rollback imediato via snapshot e exportação reversa PostgreSQL → SQLite).

### Rationale
- **Portabilidade real sem reescrita de código**: Proteger `PRAGMA`s por dialeto, normalizar timestamps naive do SQLite via `UTCDateTime`, usar `sa.false()`/`sa.true()`, nomear todas as constraints via `NAMING_CONVENTION` e ativar `render_as_batch` condicionalmente elimina as falhas clássicas de transição SQLite → PostgreSQL.
- **Paridade de integridade referencial**: Impor `PRAGMA foreign_keys=ON` por conexão SQLite garante que `ON DELETE CASCADE` (`modelos_3d → pecas_3d → peca_atributos_3d`) e `ON DELETE RESTRICT` (`acabamentos → peca_atributos_3d`, FR-009) tenham comportamento idêntico em ambos os bancos.
- **Simplicidade síncrona com `trimesh`/`pygltflib`**: Evita pontes async/greenlet desnecessárias durante a ingestão de `.glb` e mantém o Alembic direto.

### Alternatives Considered
- **Tipos `ENUM` nativos do PostgreSQL (`sa.Enum(..., native_enum=True)`)**: Rejeitado porque evoluções via `ALTER TYPE` exigem DDL especial não transacional no PostgreSQL; `String(N)` + `CHECK` nomeado é 100% portável.
- **SQLAlchemy Async + `aiosqlite`/`asyncpg`**: Rejeitado porque o Alembic usa fluxo síncrono e misturar sessões assíncronas com `pygltflib`/`trimesh` síncronos adiciona complexidade sem ganho prático para curadoria single-node.
- **`TypeDecorator` customizado `CHAR(36)` para UUID**: Rejeitado em favor do tipo nativo `Uuid(as_uuid=True)` do SQLAlchemy 2.0 (`CHAR(32)` no SQLite / `UUID` no PostgreSQL) para evitar drift no autogenerate do Alembic mantendo strings UUID de 36 chars na API.

---

## 3. Server-Side `.glb` Parsing (`pygltflib` + `trimesh`), Deterministic Node Correlation & Atomic Storage

### Decision
Implementar o pipeline de inspeção em `./backend/app/modules/glb_inspector/` em duas etapas acopladas deterministicamente por **índice de nó e primitiva glTF** (nunca pelos nomes sintéticos internos do `trimesh`):

1. **Pré-Validação Binária, Limite em Streaming e Política Draco / `.gltf`**:
   - Ler o upload em chunks (ex.: `1 MiB`) calculando SHA-256 incrementalmente e abortando imediatamente com `413 PAYLOAD_TOO_LARGE` se os bytes acumulados (ou `Content-Length`) excederem `MAX_GLB_SIZE_BYTES` (padrão `104857600`).
   - Validar o cabeçalho glTF 2.0 de 12 bytes (`magic == b"glTF"`, `version == 2`, `length == len(raw_bytes)`). Arquivos `.gltf` JSON ou binários inválidos falham com `400 INVALID_GLB` nos endpoints de upload v1 (Princípio II: `.gltf` permanece recurso auxiliar de depuração/inspeção offline fora da API de upload).
   - Carregar o descriptor glTF via `pygltflib.GLTF2.load_from_bytes(raw_bytes)`. Se `"KHR_draco_mesh_compression"` constar em `extensionsRequired` ou em extensões de primitivas sem fallback não comprimido, rejeitar na v1 server-side com `400 GLB_DRACO_UNSUPPORTED` antes de persistir qualquer registro ou arquivo.
2. **Etapa A (`pygltflib`) — Travessia Autoritativa, Nomeação Determinística e Materiais**:
   - Determinar raízes da cena ativa (`gltf.scenes[gltf.scene or 0].nodes`; fallback para nós órfãos se `scenes` estiver vazio).
   - Executar travessia determinística **DFS em pré-ordem** mantendo:
     - Matriz acumulada de transformação global `world_matrix` ($4 \times 4$ `float64`, multiplicando `parent_world @ local_matrix` onde `local_matrix` usa `node.matrix` ou `T @ R @ S` conforme especificação glTF 2.0);
     - Caminho hierárquico `node_path_3d` (segmentos com `node.name.strip()` ou `node_<node_index>`);
     - Conjunto `used_names: set[str]` compartilhado na cena inteira.
   - Ignorar nós puramente não geométricos (`node.mesh is None`, incluindo câmeras, luzes e empties), **preservando sua `world_matrix` para todos os nós filhos**.
   - Para cada nó geométrico (`node.mesh is not None`), avaliar todas as primitivas válidas de `gltf.meshes[node.mesh]`:
     - `tem_material_glb = any(prim.material is not None for prim in mesh.primitives)`;
     - **Regra de nomeação determinística** (espelhada byte-a-byte no frontend `meshMatcher.ts` para garantir paridade em `.glb` não modificado):
       1. `base = sanitize_control_chars((node.name or "").strip())[:255]` (nomes brutos `> 255` chars são truncados para `255`; nomes únicos com comprimento `<= 255` **nunca** são truncados preventivamente);
       2. Se `base == ""` → `candidate = f"mesh_{node_index}"`; caso contrário → `candidate = base`;
       3. Se `candidate` não estiver em `used_names`, registrar e usar `candidate` integralmente; **apenas em caso de colisão** (`candidate in used_names` — nomes duplicados, colisão literal com `mesh_<idx>` ou com `<nome>__2`), incrementar `k >= 2` com `suffix = f"__{k}"` e `final_name = f"{candidate[:255 - len(suffix)]}{suffix}"` até `final_name` não estar em `used_names`, registrando `final_name` em `used_names`.
     - Atribuir `ordem_exibicao` sequencial (`0, 1, 2, ...`) na ordem da travessia DFS.
3. **Etapa B (`trimesh`) — Decodificação de Primitivas e `Box3` Global por Nó glTF**:
   - Em vez de depender de `trimesh.Scene.graph.nodes_geometry`, decodificar cada primitiva `(mesh_idx, prim_idx)` de `gltf.meshes[node.mesh].primitives` utilizando o loader de buffers/primitivas glTF do `trimesh` (validando accessor `POSITION` como array `Nx3` finito e não vazio).
   - Para cada nó geométrico da Etapa A, transformar os vértices decodificados de **todas as suas primitivas** pela `world_matrix` exata do nó (`(R_3x3 @ V.T).T + t`) e calcular a união das caixas envoltórias alinhadas aos eixos globais (**`Box3` agregado por nó glTF**, equivalente a `THREE.Box3.setFromObject`):
     - `dim_x = round(max_x - min_x, 4)`, `dim_y = round(max_y - min_y, 4)`, `dim_z = round(max_z - min_z, 4)` (todos `>= 0.0`, expressos na `unidade_medida` declarada do modelo sem escalonamento silencioso).
     - **Guarda de Finitude e Limite Superior (`Numeric(12, 4)`)**: Antes de qualquer persistência no banco, `glb_inspector/extractor.py` valida que `dim_x`, `dim_y` e `dim_z` são finitos (`math.isfinite`, sem `NaN`/`Inf`) e satisfazem `0.0 <= dim_x, dim_y, dim_z <= 99999999.9999`; coordenadas ou caixas envoltórias corrompidas que ultrapassem esse teto são rejeitadas determinísticamente com `400 INVALID_GLB` (evitando `IntegrityError` / `NumericValueOutOfRange` `500` em SQLite/PostgreSQL).
   - Nós cujo `mesh` possua zero vértices válidos são descartados; se ao final da cena não houver nenhum nó geométrico válido, abortar com `400 GLB_NO_GEOMETRY`.
4. **Armazenamento Atômico Versionado e Rollback**:
   - Gravar o binário validado em `./backend/storage/modelos/<modelo_id>/v<glb_versao>_<sha256[:8]>.glb` via arquivo temporário `.tmp`, `flush()` + `os.fsync()` e `os.replace()`.
   - Se o `commit()` falhar, remover o arquivo `.glb` recém-gravado (e diretório vazio na criação) antes de propagar a exceção.
   - `GET /api/v1/modelos/{modelo_id}/glb` responde por streaming com `ETag: "<glb_sha256>"` e `Cache-Control: private, max-age=31536000, immutable` quando `?v=&h=` estão presentes (ou `private, must-revalidate` quando ausentes). `ModeloResponse.glb_download_url` retorna sempre o caminho base canônico `/api/v1/modelos/{id}/glb` sem query string.

### Rationale
- **Correlação 100% imune a renomeações do `trimesh`**: Indexar por `(node_index, mesh_idx, prim_idx)` via `pygltflib` e transformar os vértices reais das primitivas pela `world_matrix` garante que malhas multi-primitiva, nós instanciados e nós rotacionados produzam exatamente 1 linha `pecas_3d` por nó geométrico com medidas alinhadas ao `THREE.Box3` do navegador.
- **No silent scale assumptions (Princípio IV)**: Coordenadas no `.glb` são interpretadas estritamente na `unidade_medida` declarada (`mm`, `cm`, `m`), eliminando erros silenciosos de escala `1000×` entre Rhino (`mm`) e Blender (`m`).
- **Rejeição limpa de Draco no upload v1**: Evita dependências C++ nativas não portáveis no servidor mantendo erro acionável (`400 GLB_DRACO_UNSUPPORTED`), enquanto o frontend ainda hospeda `./frontend/public/draco/` localmente para suporte opcional offline no `DRACOLoader` (Constituição, Stack).

### Alternatives Considered
- **Usar apenas `trimesh.load(..., process=False)` para extrair nomes e `scene.graph`**: Rejeitado porque o `trimesh` renomeia nós duplicados/vazios e fragmenta malhas multi-primitiva de forma incompatível com os índices glTF.
- **Transformar apenas os 8 cantos da AABB local pela `world_matrix`**: Rejeitado porque superestima `dim_x/y/z` em peças inclinadas ou rotacionadas, criando divergência entre backend e `THREE.Box3`.
- **Parsing apenas no client-side (browser enviando JSON de peças)**: Rejeitado porque viola FR-003 e permite payloads inconsistentes sem garantia server-side.

---

## 4. Non-Destructive Reconciliation, Part Lifecycle & Catalog Validation Rules

### Decision
Consolidar as regras de serviço de `modelos`, `pecas` e `acabamentos` para garantir paridade exata entre banco, API e UI:

1. **Conciliação Não-Destrutiva (`PUT /api/v1/modelos/{modelo_id}/glb`)**:
   - **Idempotência**: Se `new_sha256 == modelo.glb_sha256`, não incrementa `glb_versao`, não regrava arquivo em disco e retorna `200 OK` com `ConciliacaoResumo(idempotente=True, versao_anterior=v, versao_nova=v, glb_sha256=..., mantidas=<ativas + pendente_revisao geométricas>, novas_pendente_revisao=0, ausentes_no_3d=0, reaparecidas_pendente_revisao=0, ignoradas_preservadas=<ignoradas geométricas>, logicas_preservadas=<node_name_3d IS NULL>)`.
   - **Pré-validação**: Executa `GlbInspector` completo antes de qualquer escrita em disco ou DB (`400`/`413` mantêm estado anterior íntegro).
   - **Conciliação por `node_name_3d`** (ignorando peças lógicas com `node_name_3d IS NULL`, contabilizadas em `logicas_preservadas`):
     - *Correspondentes (`node_name_3d` presente no novo `.glb` e na tabela)*: preservam `rotulo_exibicao`, `codigo_peca_externo`, `visivel_padrao`, `observacoes` e todo o registro `peca_atributos_3d`; atualizam apenas `dim_x`, `dim_y`, `dim_z`, `node_path_3d`, `tem_material_glb` e `ordem_exibicao`. Status e contadores: `ativa → ativa` (`mantidas += 1`), `pendente_revisao → pendente_revisao` (`mantidas += 1`), `ignorada → ignorada` (**`ignoradas_preservadas += 1`**, nunca `mantidas`), `ausente_no_3d → pendente_revisao` (`reaparecidas_pendente_revisao += 1`).
     - *Inéditos*: inseridos com `status_conciliacao = 'pendente_revisao'`, `rotulo_exibicao = node_name_3d`, `visivel_padrao = True`, `tem_material_glb` e medidas extraídas (`novas_pendente_revisao += 1`).
     - *Ausentes no novo `.glb`*: nunca removidos automaticamente; peças com `status_conciliacao == 'ignorada'` permanecem `'ignorada'` (**`ignoradas_preservadas += 1`**), demais passam para `'ausente_no_3d'` (`ausentes_no_3d += 1`) preservando atributos para revisão. (Portanto, toda peça geométrica `ignorada` — seja correspondente ou ausente — contabiliza em `ignoradas_preservadas` e nunca em `mantidas`.)
   - **Persistência**: Grava `v<glb_versao + 1>_<sha8>.glb`, atualiza `modelos_3d`, executa `commit()` e retorna `ModeloConciliacaoResponse`.
2. **Regras Semânticas de `modelos`, `pecas` e `acabamentos`**:
   - **`PATCH /api/v1/modelos/{modelo_id}` (`unidade_medida`)**: Atualizar `unidade_medida` (`mm` | `cm` | `m`) atualiza exclusivamente a unidade declarada da cena e reinterpreta `dim_x/y/z` e `THREE.Box3` na nova unidade **sem mutar nem reescalar numericamente** `dim_x/y/z` (Princípio IV).
   - **`ModeloResponse.total_pecas`**: Contagem total de linhas em `pecas_3d` associadas ao modelo (inclui `ativa`, `pendente_revisao`, `ausente_no_3d`, `ignorada` e peças lógicas); `pecas_pendentes_revisao` e `pecas_ausentes_no_3d` são obrigatórios na resposta.
   - **`GET /api/v1/modelos/{modelo_id}/pecas` & `ModeloComPecasResponse.pecas`**: Ordenação determinística obrigatória `ordem_exibicao ASC, rotulo_exibicao ASC, id ASC`. Quando `status` é informado explicitamente (inclusive `status=ignorada`), **prevalece sobre `incluir_ignoradas`**.
   - **`POST /api/v1/modelos/{modelo_id}/pecas` (`PecaCreateRequest`)**: Uso padrão cria peça lógica (`node_name_3d = null`, `tem_material_glb = false`, `status_conciliacao = 'ativa'`, `ordem_exibicao = max + 1`). Se `node_name_3d` não nulo for informado via API, rejeita string vazia (`minLength: 1` → `422`), verifica unicidade (`409 DUPLICATE_NODE_NAME`) e existência no `.glb` ativo (`400 LOGICAL_PART_CONVERSION_INVALID` se inexistente).
   - **`PATCH /api/v1/pecas/{peca_id}` (`PecaUpdateRequest`)**:
     - `dim_x/y/z` respeitam o limite `0 <= dim_* <= 99999999.9999` (`Numeric(12, 4)`) e só podem ser alterados em peças lógicas (`node_name_3d IS NULL`, incluindo conversão simultânea `ausente_no_3d → ativa` ou `ignorada` com nó ausente no `.glb` `→ ativa` com `node_name_3d = null`); tentativa de editar `dim_*` em peça vinculada a nó 3D retorna `400 LOGICAL_PART_CONVERSION_INVALID`.
     - `node_name_3d` exige `minLength: 1` quando string (`422 VALIDATION_ERROR` para `""`/espaços) e aceita semanticamente apenas `null` (conversão de `ausente_no_3d` ou `ignorada` ausente no `.glb` em peça lógica); tentativa de definir string não nula retorna `400 LOGICAL_PART_CONVERSION_INVALID`.
     - `status_conciliacao` valida máquina de estados: `pendente_revisao → ativa | ignorada`, `ativa → ignorada`, `ausente_no_3d → ignorada`, `ausente_no_3d → ativa` somente com `node_name_3d = null`, e `ignorada → ativa` diretamente **apenas** quando `node_name_3d IS NULL` (peça lógica) ou quando `node_name_3d` ainda existe no `.glb` ativo; se `node_name_3d IS NOT NULL` e o nó estiver ausente no `.glb` ativo, `ignorada → ativa` exige `node_name_3d = null` no mesmo `PATCH` (conversão em peça lógica) ou rejeita com `400 INVALID_STATE_TRANSITION` (no-op `ativa → ativa` / `ignorada → ignorada` permitido sem erro).
   - **`PUT /api/v1/pecas/{peca_id}/atributos` (`PecaAtributosUpsertRequest`)**: `sentido_veio` e `sentido_trama` aceitam `null` explícito no payload para limpar campos inativos na troca de categoria; o serviço valida estritamente contra `acabamentos.categoria` (`422 INVALID_CATEGORY_ATTRIBUTES`).
   - **`PATCH /api/v1/acabamentos/{acabamento_id}` (`AcabamentoUpdateRequest`)**: `categoria` é imutável (`extra="forbid"`); `codigo_acabamento` é editável com checagem de unicidade (`409 DUPLICATE_CODIGO_ACABAMENTO`); `codigo_lamina`, `cor_codigo` e `codigo_tecido` exigem `minLength: 1` quando strings; o serviço valida contra a `categoria` persistida no banco (`422 INVALID_CATEGORY_ATTRIBUTES`).
   - **`GET /api/v1/acabamentos`**: Paginação explícita via `limit` (padrão `100`, máx `500`) e `offset` (padrão `0`) retornando `{ items, total, limit, offset }`, ordenados por `categoria ASC, codigo_acabamento ASC, id ASC`.

### Rationale
- Atende integralmente ao **Princípio III**, **FR-005**, **FR-006**, **SC-005** e aos edge cases de reenvio idêntico e re-upload com alterações parciais.
- Elimina ambiguidades entre banco, API e UI (nulabilidade de orientação, bounds de strings, paginação, precedência de filtros, ordenação determinística, URL base de download e reinterpretação de unidade).

### Alternatives Considered
- **Delete-and-reinsert no reenvio `.glb`**: Rejeitado porque destrói curadoria manual de acabamentos, sentidos de veio e decisões `ignorada`.
- **Matching heurístico por centroide/bounding box no reenvio**: Rejeitado porque renomeações intencionais poderiam reatribuir acabamentos errados silenciosamente; `node_name_3d` determinístico + revisão explícita (`ausente_no_3d` / `pendente_revisao`) é previsível e auditável.
- **Permitir edição livre de `dim_x/y/z` em peças geométricas ou converter numericamente `dim_*` ao mudar `unidade_medida`**: Rejeitado porque o `.glb` é a fonte geométrica das medidas (sobrescritas na próxima conciliação) e troca de `unidade_medida` corrige declarações erradas de escala sem distorcer os valores extraídos.

---

## 5. Physical Grain Orientation, 3-Tier Material Lifecycle & Gray Fallback

### Decision
Implementar a renderização de acabamentos em `./frontend/src/three/` (`materialResolver.ts` + `grainOrientation.ts`) utilizando **materiais PBR procedurais em `CanvasTexture`** cacheados por `(acabamento_id, cor_hex, categoria, orientacao_key, parametros_hash)`, ancorados às **dimensões físicas locais** de cada malha e pareados com snapshot `originalMaterialMap` e ciclo explícito de `.dispose()` em GPU ao longo de três níveis determinísticos:

- **Snapshot Inicial do `.glb` (`originalMaterialMap`)**: Imediatamente ao carregar a cena `.glb` (antes de aplicar qualquer material Tier 1 ou Tier 3), armazenar o `mesh.material` inicial (`Material` ou `Material[]`) em um `WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>`. Ao remover um acabamento via `DELETE /api/v1/pecas/{id}/atributos`, `materialResolver.ts` restaura o Tier 2 (material nativo em cache) quando `tem_material_glb === true`, ou aplica o Tier 3 (`#9CA3AF`) sem recarregar o `.glb`.
1. **Tier 1 — Acabamento do Catálogo (`peca.atributos` presente)**:
   - **`madeira`**: Gerar textura procedural leve de veio (`256×256` `CanvasTexture` com `cor_hex` e `parametros_visuais?.grain_contrast`). Calcular a caixa envoltória **local** da geometria (`geometry.computeBoundingBox()` → extensões locais `lx, ly, lz`, **nunca** os eixos globais X/Y/Z da cena) para identificar o maior eixo local (`comprimento`) e o segundo maior eixo local (`largura`), orientando a projeção/rotação da textura paralelamente ao eixo escolhido + `degToRad(angulo_veio_graus ?? 0)` (`nao_aplica` usa granulação fosca não direcional).
   - **`laca`**: `THREE.MeshPhysicalMaterial` com `cor_hex` e `brilho` (`fosco` → roughness `0.85`, `acetinado` → `0.42`, `brilho` → `0.12` + `clearcoat: 0.7`), respeitando overrides de `parametros_visuais?.roughness` e `metalness`.
   - **`pintura_eletrostatica`**: `THREE.MeshStandardMaterial` com `cor_hex`, `metalness: 0.35`, `lisa` (`roughness: 0.38`) vs. `microtexturizada` (`roughness: 0.62` + `bumpMap` procedural de micro-ruído).
   - **`tecido`**: `CanvasTexture` procedural de trama cruzada (`roughness: 0.90`, `metalness: 0.0`) rotacionada `0°` (`padrao`) ou `90°` (`rotacionado_90`).
   - **Fallback Determinístico para Malhas sem Coordenadas UV**: Quando uma malha `.glb` exportada de CAD não possuir `geometry.attributes.uv` (ou tiver `count === 0`) e receber acabamento texturizado (`madeira` ou `tecido`), gerar UVs determinísticos por projeção planar/triplanar em caixa sobre o `Box3` local da geometria em uma `BufferGeometry` clonada (preservando a geometria original e liberando o clone via `.dispose()` na troca/limpeza), evitando que `CanvasTexture` amostre apenas o pixel `(0, 0)`.
2. **Tier 2 — Material Original do `.glb` (`atributos` ausente, `tem_material_glb == True`)**:
   - Restaurar/preservar o material inicial glTF registrado em `originalMaterialMap`.
3. **Tier 3 — Fallback Cinza Neutro Padrão (`atributos` ausente, `tem_material_glb == False`)**:
   - Aplicar singleton compartilhado `THREE.MeshStandardMaterial({ color: "#9CA3AF", roughness: 0.72, metalness: 0.05 })` e exibir `"Sem material — Cor cinza padrão (#9CA3AF)"` na UI.
- **Limpeza de Recursos GPU**: Ao trocar `activeModeloId`, atualizar versão do `.glb` ou desmontar `<Viewport3D>`, invocar `.dispose()` em todas as `CanvasTexture`s e instâncias derivadas de `THREE.Material` em cache de Tier 1 para evitar vazamento de memória WebGL.

### Rationale
- **Camadas de material reversíveis sem refetch**: O cache `originalMaterialMap` garante que `DELETE /pecas/{id}/atributos` reverta instantaneamente de Tier 1 para Tier 2 em memória (`SC-006`).
- **Veio ancorado à geometria física (Princípio IV)**: Calcular `comprimento` e `largura` a partir dos eixos locais da malha preserva a orientação realista do veio em pés inclinados, braços angulados e peças rotacionadas.
- **Desempenho leve e prevenção de leaks (Princípio V)**: `CanvasTexture`s compactas (~256 px) mantêm trocas de acabamento instantâneas (`< 50 ms`, bem abaixo de 5 s em `SC-006`) sem depender de pacotes externos de textura, enquanto `.dispose()` evita crescimento de heap GPU.

### Alternatives Considered
- **Recarregar o `.glb` ao remover acabamento da peça**: Rejeitado por introduzir latência de rede e quebrar fluidez de inspeção.
- **Shader triplanar em espaço global ou pacotes de texturas PNG 4K externos**: Rejeitados porque `comprimento`/`largura` pertencem à geometria física da peça e texturas externas pesadas prejudicam autonomia offline e velocidade inicial.

---

## 6. Frontend Architecture, Deterministic Node Matching, `Box3` & Offline Resilience

### Decision
Construir `./frontend/` com **Vite + React 18 + TypeScript (`strict`)** e **Tailwind CSS** configurado com tokens **Lider Design** (`#F4F1EA` canvas, `#FFFFFF` cards planos, `#E7E5E4` bordas 1px, `#44403B` seleção ativa, `#F6F3EC` palco 3D, paleta canônica única de erro `#B91C1C`/`#FEE2E2`/`#FECACA`, `borderRadius.full: "9999px"`, `Instrument Serif` / `Plus Jakarta Sans` / `JetBrains Mono`) e guardrails normativos sobrepondo artefatos não conformes dos HTMLs brutos do Stitch ([contracts/ui-stitch-layout.md](./contracts/ui-stitch-layout.md) §2.4):

- **Estado de servidor e roteamento**: `@tanstack/react-query` gerencia `/modelos`, `/pecas` e `/acabamentos` paginado (`limit`/`offset`) com parser único de `ErrorResponse` e distinção explícita entre `AcabamentoSummary` e `AcabamentoResponse`. Rotas principais (`/`, `/modelos`, `/acabamentos`) sincronizam deep-link via query string `?modelo=<id>&peca=<id>`.
- **Correspondência determinística de `.glb` não modificado (`meshMatcher.ts`)**: Como o backend nunca reescreve binários `.glb` (Princípios II e III), `GLTFLoader` (`useGLTF`) aplica `PropertyBinding.sanitizeNodeName` em `object.name` (alterando pontos e espaços) e atribui `meshDef.name` a `object.name` quando `nodeDef.name` é omitido, além de encapsular nós multi-primitiva em `THREE.Group` com filhos `THREE.Mesh`. `meshMatcher.ts` percorre a cena glTF em DFS pré-ordem determinística, consulta `gltf.parser.associations` para obter `nodeIndex`, lê o nome original não sanitizado diretamente em `gltf.parser.json.nodes[nodeIndex]?.name` sempre que `Array.isArray(gltf.parser?.json?.nodes)` for verdadeiro — **nunca** fazendo fallback para `object.name` em `.glb` reais quando `node.name` for omitido (usando `object.name` estritamente quando `!Array.isArray(gltf.parser?.json?.nodes)` em fixtures sintéticas de teste) —, aplica exatamente as mesmas regras de sanitização e truncamento em `255` chars (com truncamento `base.slice(0, 255 - suffix.length) + suffix` aplicado **somente na colisão** ao anexar `__${k}`) e desambiguação por `usedNames: Set<string>` de `glb_inspector/extractor.py` (`mesh_<node_index>` ou `<sanitized_name>__<k>`), propagando `node_name_3d` para todos os `THREE.Mesh` descendentes de primitivas (`nodeNameToMeshes` + `meshToNodeName`).
- **Estado 3D interativo (`useViewerStore`) & `THREE.Box3` instantâneo (`boundsCalculator.ts`)**: Zustand mantém `selectedPecaId`, `hoveredPecaId`, `hiddenPecaIds`, `isolatedPecaId`, `showIgnored` (default `false`), toggles opcionais de viewport (`showGrid`, `showFloorShadow`, `showAxisIndicator`) e `visibleBounds`. Após `scene.updateMatrixWorld(true)`, `boundsCalculator.ts` calcula `THREE.Box3` exclusivamente sobre malhas geométricas visíveis do modelo (`mesh.isMesh && meshToNodeName.has(mesh) && effectiveVisible`), excluindo helpers (`userData.isHelper`), grades, sombras, setas de veio, contornos de seleção, luzes, câmeras e peças lógicas (`node_name_3d === null`). Quando `visibleCount === 0`, `visibleBounds = null` exibe `"Nenhuma peça visível"` mantendo câmera e `OrbitControls` estáveis.
- **Câmera e grade adaptativas à unidade (`mm` | `cm` | `m`)**: Ao carregar modelo ou acionar `Enquadrar`/`Reset`, calcular `maxDim` do `Box3` completo do modelo na sua `unidade_medida` declarada e derivar proporcionalmente distância de câmera (`maxDim * 1.85`), planos `near`/`far`, limites do `OrbitControls` e tamanho do `GridHelper` opcional — nunca hardcoding coordenadas fixas (`2.8, 1.9, 3.4`).
- **Cache-busting, `extras` tolerante a falhas & `DRACOLoader` offline**: Carregar `.glb` via `${API_BASE_URL}${modelo.glb_download_url}?v=${modelo.glb_versao}&h=${modelo.glb_sha256.slice(0, 8)}` (sobre o caminho base canônico sem query string); ler qualquer `userData`/`extras` via `safeReadNodeExtras(object3d)` (`try/catch` + tolerância a JSON string + guarda de objeto plano `{}`); e configurar `useGLTF.setDecoderPath("/draco/")` apontando exclusivamente para assets estáticos locais em `./frontend/public/draco/` (zero dependência de CDN externo).

### Rationale
- **Paridade garantida backend ↔ frontend em `.glb` reais de CAD**: Combinar `gltf.parser.associations` + travessia DFS pré-ordem + `usedNames` em `meshMatcher.ts` elimina falhas silenciosas de seleção, visibilidade e material em nós sem nome, duplicados ou multi-primitiva sem alterar o arquivo `.glb`.
- **Agnosticismo real de unidade (`mm` vs `cm` vs `m`)**: Enquadramento e grade proporcionais ao `Box3` evitam clipping em móveis exportados em `mm` (~`800–2400`) e micro-escalas em `m` (~`0.8–2.4`).
- **Autonomia offline e fluidez instantânea**: Assets locais `/draco/` atendem ao Princípio I, enquanto Zustand + `mesh.visible` em memória garantem `< 0,3 s` sem refetch de rede (`SC-004`).

### Alternatives Considered
- **Lookup direto por `mesh.name === peca.node_name_3d`**: Rejeitado porque o `GLTFLoader` mantém nós vazios como `""`, não aplica sufixos `__<k>` em duplicados e coloca o nome de nós multi-primitiva no `THREE.Group` pai.
- **Decoder Draco via CDN (`gstatic.com`) ou React Context para estado 3D**: Rejeitados porque CDN externo viola operação offline autônoma (Princípio I) e React Context para hover/seleção/visibilidade re-renderizaria toda a árvore de UI degradando os 60fps da cena.
- **Posição fixa de câmera e `GridHelper(3.2, 16)` (herdados do HTML do Stitch)**: Rejeitados porque quebram modelos em `mm` e violam o Princípio IV.
