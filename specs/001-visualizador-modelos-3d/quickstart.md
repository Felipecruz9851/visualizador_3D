# Quickstart & Validation Scenarios: Cadastro e Visualização Interativa de Modelos 3D

**Feature Branch**: `001-visualizador-modelos-3d`  
**Date**: 2026-11-26  
**References**:
- Relational Schema, Portability & Migration Runbook: [data-model.md](./data-model.md)
- REST API Contract: [contracts/openapi.yaml](./contracts/openapi.yaml)
- UI Layout, Stitch Overrides & 3D Runtime Contracts: [contracts/ui-stitch-layout.md](./contracts/ui-stitch-layout.md)

---

## 1. Prerequisites

- **Python**: `3.11+` com `pip` e `venv`
- **Node.js**: `20+` com `npm`
- **PostgreSQL (opcional / validação dupla R1)**: PostgreSQL `15+` acessível via `DATABASE_URL` / `TEST_DATABASE_URL` (`postgresql+psycopg://...`) ao executar migração ou a suíte de paridade SQLite + PostgreSQL
- **Navegador Desktop**: Chrome, Edge ou Firefox recente com WebGL 2.0 habilitado
- **Arquivos `.glb` de Teste** (geráveis via fixtures `pygltflib`/`trimesh` nos testes ou exportados de Rhinoceros 8 / Blender):
  - `mesa_v1.glb`: contém 5 malhas (`Tampo`, `Pe_Frontal_Esq`, `Pe_Frontal_Dir`, `Travessa_Sem_Material`, `Apoio_Auxiliar`), sendo 2 malhas sem material embutido no `.glb`.
  - `mesa_v2.glb`: revisão onde `Tampo` teve largura aumentada, `Pe_Frontal_Dir` foi removida, e `Gaveta_Central` + `Puxador_Metal` foram adicionadas.
  - `corrompido.glb`: arquivo texto (ou `.gltf` JSON / binário truncado inválido) para testes negativos (`400 Bad Request` / `INVALID_GLB`).
  - `draco.glb`: `.glb` declarando `KHR_draco_mesh_compression` para validar rejeição controlada v1 no backend (`400 GLB_DRACO_UNSUPPORTED`).

---

## 2. Backend Setup & Execution (`./backend/`)

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# Linux/macOS:
# source .venv/bin/activate

pip install -e ".[dev]"

# Variáveis de ambiente opcionais suportadas por ./backend/app/core/config.py:
# DATABASE_URL=sqlite:///./visualizador3d.db
# Alternativa PostgreSQL 15+ (sem alteração de código):
# DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5432/visualizador3d
# STORAGE_DIR=./storage
# MAX_GLB_SIZE_BYTES=104857600
# CORS_ORIGINS=["http://localhost:5173"]
# LOG_LEVEL=INFO
# APP_VERSION=1.0.0

# Aplicar migrações no banco configurado em DATABASE_URL (SQLite batch ou PostgreSQL DDL nativo)
alembic upgrade head

# Iniciar servidor FastAPI executando main.py diretamente na raiz de ./backend/
python main.py
# Equivalente manual: uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Verificação rápida de saúde (`GET /api/v1/health` conforme [openapi.yaml](./contracts/openapi.yaml)):

```bash
curl -s http://localhost:8000/api/v1/health
# Esperado: {"status":"ok","database":"ok","version":"1.0.0"}
```

---

## 3. Frontend Setup & Execution (`./frontend/`)

```bash
cd frontend
npm install

# Garantir assets locais offline do DRACOLoader (Princípio I — zero dependência de CDN)
# Verificar presença de draco_decoder.js, draco_decoder.wasm e draco_wasm_wrapper.js em ./public/draco/
# (copiados de node_modules/three/examples/jsm/libs/draco/gltf/ durante setup/build)

# Configurar URL base da API (arquivo .env.local opcional)
# VITE_API_BASE_URL=http://localhost:8000

npm run dev
# Disponível em http://localhost:5173
```

---

## 4. Automated Test Commands

### Backend (`./backend/`)

```bash
cd backend

# 1) Execução padrão (SQLite isolado em modo WAL + PRAGMA foreign_keys=ON)
pytest -v

# Foco por camada
pytest tests/unit -v          # glb_inspector, nomeação determinística, máquina de estados, schemas Pydantic v2
pytest tests/integration -v   # conciliação não-destrutiva, ciclo Alembic, CHECK/FK/partial index, UTC/Numeric
pytest tests/contract -v      # conformidade com contracts/openapi.yaml (400/404/409/413/422) e Numeric -> JSON number

# 2) Validação Dupla contra PostgreSQL (mesma suíte via TEST_DATABASE_URL)
# Pré-requisito: banco de testes PostgreSQL limpo e acessível
# Windows PowerShell:
$env:TEST_DATABASE_URL="postgresql+psycopg://postgres:postgres@localhost:5432/visualizador3d_test"
pytest tests/integration tests/contract -v
Remove-Item Env:TEST_DATABASE_URL

# Linux/macOS:
# TEST_DATABASE_URL="postgresql+psycopg://postgres:postgres@localhost:5432/visualizador3d_test" pytest tests/integration tests/contract -v
```

Alvos de cobertura exigidos na suíte backend:
- `tests/unit`: validação de cabeçalho glTF 2.0 (12 bytes), rejeição de `.gltf` JSON (`400 INVALID_GLB`), rejeição de `.glb` sem malhas (`400 GLB_NO_GEOMETRY`), rejeição de Draco (`400 GLB_DRACO_UNSUPPORTED`), nomeação determinística (`mesh_<idx>`, `<nome>__2`, colisões literais), agregação multi-primitiva, `Box3` com transformações hierárquicas, `extra="forbid"`, coerção `Decimal` → `float` JSON, normalização de strings vazias em multipart e validação discriminada/cruzada de acabamentos.
- `tests/integration`: ciclo completo de conciliação não-destrutiva (`PUT /api/v1/modelos/{id}/glb`), idempotência SHA-256, `ON DELETE RESTRICT` (`409 ACABAMENTO_IN_USE`), `ON DELETE CASCADE` com limpeza em `./backend/storage/modelos/<id>/` e rollback atômico sem arquivos órfãos.
- `tests/contract`: paridade com [contracts/openapi.yaml](./contracts/openapi.yaml) em todos os endpoints, envelope `ErrorResponse` inclusive para `RequestValidationError` (`422`), headers `ETag` e `Cache-Control` no download `.glb`, paginação `limit`/`offset` em `/acabamentos`, precedência `status` sobre `incluir_ignoradas` e ordenação determinística.

### Frontend (`./frontend/`)

```bash
cd frontend

# Verificação estrita de tipos TypeScript (espelhando contracts/openapi.yaml)
npx tsc --noEmit

# Testes unitários e de fluxo:
# - safeExtras.test.ts: extras ausente, null, string JSON malformada ou válida (FR-015)
# - meshMatcher.test.ts: nós sem nome (mesh_<idx>), duplicados (<nome>__2), colisão literal e Group multi-primitiva
# - boundsCalculator.test.ts: Box3 com updateMatrixWorld, exclusão de helpers/peças lógicas, estado vazio, escala mm/m
# - materialResolver.test.ts: Tier 1 PBR + veio local, Tier 2 restauração via originalMaterialMap, Tier 3 #9CA3AF e .dispose()
# - useViewerStore.test.ts & partsFlow.test.tsx: seleção bidirecional, isolamento, overrides Stitch e ErrorResponse
npm test -- --run

# Build de produção para validar empacotamento Vite + R3F + assets /draco/
npm run build
```

---

## 5. E2E Verification Checklists (US1–US4)

### US1 — Cadastro de Modelo 3D e Captura Automática de Peças (P1)

**Contratos**: `POST /api/v1/modelos`, `GET /api/v1/modelos`, `PATCH /api/v1/modelos/{modelo_id}`, `DELETE /api/v1/modelos/{modelo_id}`, `GET /api/v1/modelos/{modelo_id}/glb`, `Screen 2` (`e5c2dc8c2a7c491f896dcad95917849a`).

1. **Cadastro válido e extração automática (`FR-001`, `FR-002`, `FR-003`, `SC-001`, `SC-002`)**:
   - Na tela **Modelos & Peças**, preencher `cod_modelo = "MOD-001"`, `unidade_medida = "mm"`, `nome = "Mesa Lateral Studio"`, `descricao = "Mesa de centro linha studio"`, `codigo_produto_externo = "ERP-MESA-01"` e anexar `mesa_v1.glb` (5 peças, 2 sem material).
   - Clicar em **Cadastrar Modelo** (`POST /api/v1/modelos` -> `201 Created`).
   - **Verificar**:
     - `modelo.glb_versao == 1`, `modelo.glb_sha256` (64 hex chars), `modelo.glb_download_url == "/api/v1/modelos/<uuid>/glb"` (sem query string), `modelo.total_pecas == 5`, `modelo.pecas_pendentes_revisao == 5`.
     - As 5 linhas aparecem imediatamente na tabela de peças com `status_conciliacao = "pendente_revisao"` e dimensões `dim_x`, `dim_y`, `dim_z` como números JSON na unidade canônica `mm`.
     - As 2 peças sem material no `.glb` retornam `tem_material_glb == false` e `usa_cor_padrao_cinza == true` (`cor_padrao_hex == "#9CA3AF"`).
2. **Rejeição de duplicidade, `.glb` inválido, Draco e limite de upload (`FR-016`, Edge Cases)**:
   - Tentar cadastrar novamente `cod_modelo = "MOD-001"` -> esperar `409 Conflict` (`DUPLICATE_COD_MODELO`) no envelope `ErrorResponse` e banner `#FEE2E2`/`#B91C1C` na UI.
   - Tentar cadastrar `cod_modelo = "MOD-ERR"` com `corrompido.glb` (ou `.gltf` JSON) -> esperar `400 Bad Request` (`INVALID_GLB`); com `draco.glb` -> esperar `400 Bad Request` (`GLB_DRACO_UNSUPPORTED`); acima de `MAX_GLB_SIZE_BYTES` (`100 MB` / `104857600` bytes) -> esperar `413 Payload Too Large` (`PAYLOAD_TOO_LARGE`). Em todos os casos, zero registros parciais e zero arquivos órfãos em `./backend/storage/modelos/`.
3. **Consulta, edição, troca de unidade e exclusão (`FR-001`, `data-model.md` §3–§4)**:
   - Testar campo de busca em `Acervo de Modelos Cadastrados` e editar `descricao` via `PATCH /api/v1/modelos/{id}` (`200 OK`), confirmando persistência ao recarregar.
   - Alterar `unidade_medida` para `cm` ou `m` no formulário de edição (`Screen 2`): confirmar exibição do aviso de conversão puramente visual, verificar que `dim_x/y/z` permanecem numericamente preservados em `mm` no banco/API e passam a ser exibidos convertidos visualmente na interface (`mm` ×1, `cm` ÷10, `m` ÷1000) sem escalar vértices.
   - Em um modelo descartável de teste, acionar exclusão (`DELETE /api/v1/modelos/{id}` -> `204 No Content`) e confirmar remoção em cascata de `pecas_3d` e do diretório em `./backend/storage/modelos/<id>/`.

---

### US2 — Visualização Interativa 3D, Inspeção de Peças e Controle de Visibilidade (P1)

**Contratos**: `GET /api/v1/modelos/{modelo_id}`, `GET /api/v1/modelos/{modelo_id}/glb?v=&h=`, `Screen 1` (`0087b6cceac9459faeb1fc2a23f21944`), [ui-stitch-layout.md](./contracts/ui-stitch-layout.md) (§2.4, §5.1–§5.5).

1. **Conformidade de layout Stitch, cache-busting e fallback `#9CA3AF` (`FR-010`, `FR-011`, `FR-015`)**:
   - Abrir `MOD-001` na tela **Visualizador 3D** via deep-link `/?modelo=<id>`.
   - **Verificar**:
     - Layout estrito em **3 colunas** (sem 4ª barra lateral esquerda), CTA `+ Novo Modelo` no cabeçalho (sem `"Exportar Cena"`), badge explícito da unidade (`mm`), toggle `Incluir ignoradas` e botão `Isolar Peça`.
     - Requisição `GET /api/v1/modelos/<uuid>/glb?v=1&h=<sha8>` retorna `200`, `Content-Type: model/gltf-binary`, `ETag` igual ao `glb_sha256` e `Cache-Control: private, max-age=31536000, immutable`.
     - Palco `#F6F3EC` renderiza o modelo com `OrbitControls` e enquadramento/grade adaptativos ao `Box3` do modelo (e exibição visual convertida corretamente ao alternar entre `mm`, `cm` e `m`); as 2 peças sem material exibem `#9CA3AF`; nenhum erro é lançado em `.glb` sem `extras` ou com JSON malformado.
2. **Sincronização bidirecional, matching determinístico e inspeção (`FR-012`, `FR-013`, `SC-003`)**:
   - Testar também um `.glb` com nó sem nome, dois nós com nomes duplicados e um nó multi-primitiva: confirmar seleção bidirecional 3D <-> lista e visibilidade atômica via `meshMatcher.ts`.
   - Clicar sobre uma peça na cena 3D -> verificar destaque imediato (`< 0,5 s`) na cena e na lista lateral (`1.5px solid #44403B`), e exibição no painel direito de `rotulo_exibicao`, `node_name_3d`, `dim_x × dim_y × dim_z mm`, material (`Sem material — Cor cinza padrão (#9CA3AF)` ou material original) e `status_conciliacao`.
   - Clicar `"Editar na Tabela"` -> confirmar navegação deep-linked `/modelos?modelo=<id>&peca=<peca_id>` e retorno via `"Abrir no Visualizador 3D"`.
3. **Visibilidade instantânea, isolamento e `THREE.Box3` (`FR-013`, `FR-014`, `SC-004`, Edge Case all-hidden)**:
   - Ocultar 2 peças usando olho ou **Ocultar Peça** -> verificar desaparecimento instantâneo (`< 0,3 s`), **sem** nova requisição HTTP para `/glb` na aba Network, e recálculo da pílula **Dimensões Visíveis (L × A × P)** refletindo apenas as 3 peças visíveis (excluindo helpers/grade/setas).
   - Acionar **Isolar Peça** em 1 peça -> apenas ela permanece visível e a pílula global iguala suas dimensões.
   - Ocultar todas as peças -> verificar cena estável, `"Nenhuma peça visível"` e **Mostrar Todas** acessível.
   - Clicar em **Mostrar Todas** -> todas as peças reaparecem com aparências preservadas e dimensões restauradas.

---

### US3 — Gestão de Propriedades das Peças e Catálogo de Acabamentos (P2)

**Contratos**: `/api/v1/acabamentos*`, `PATCH /api/v1/pecas/{peca_id}`, `PUT/DELETE /api/v1/pecas/{peca_id}/atributos`, `POST /api/v1/modelos/{modelo_id}/pecas`, `Screen 3` (`16fe45cc458b4af89db48aa4a1bfd280`) & `Screen 2`.

1. **Catálogo nas 4 categorias, edição e validação estrita (`FR-007`, `FR-016`)**:
   - Na tela **Catálogo de Acabamentos**, confirmar ausência do botão `"Sincronizar GLB"`, paginação ligada a `limit`/`offset`, swatches `rounded-full` e campos discriminados por categoria. Cadastrar 1 acabamento de cada categoria via `POST /api/v1/acabamentos`:
     - `madeira`: `codigo_acabamento = "MAD-FREIJO"`, `codigo_lamina = "LAM-014"`, `cor_hex = "#B68D5E"`
     - `laca`: `codigo_acabamento = "LAC-OFFWHITE"`, `cor_codigo = "RAL-9001"`, `brilho = "acetinado"`, `cor_hex = "#EDE8DF"`
     - `pintura_eletrostatica`: `codigo_acabamento = "PIN-PRETO-MT"`, `cor_codigo = "RAL-9005"`, `textura = "microtexturizada"`, `cor_hex = "#232323"`
     - `tecido`: `codigo_acabamento = "TEC-LINHO-CRU"`, `codigo_tecido = "LIN-008"`, `cor_hex = "#D8CFC2"`
   - Testar edição de `codigo_acabamento` e seção opcional `parametros_visuais` (`roughness`, `metalness`, `grain_contrast`).
   - Enviar campo desconhecido (`{"foo": "bar"}`) ou `brilho` em acabamento `madeira` -> verificar rejeição `422` no envelope `ErrorResponse` (`VALIDATION_ERROR`); enviar `codigo_lamina: ""` ou `textura` em `PATCH /api/v1/acabamentos/{id}` de `madeira` -> verificar `422`.
2. **Vínculo de acabamento, orientação física, limpeza e peças lógicas/ignoradas (`FR-004`, `FR-005`, `FR-008`, `SC-006`)**:
   - Na tabela de peças de `MOD-001`:
     - Vincular `MAD-FREIJO` à peça `Tampo` com `sentido_veio = "comprimento"`, `angulo_veio_graus = 15`, `observacao_visual = "Veio acompanhando comprimento maior"`, `rotulo_exibicao = "Tampo Principal"` e `observacoes = "Peça principal"` (`PUT /api/v1/pecas/{id}/atributos` + `PATCH /api/v1/pecas/{id}`) e confirmar que o `status_conciliacao` transita automaticamente de `pendente_revisao` para `ativa`.
     - Vincular `TEC-LINHO-CRU` a uma peça com `sentido_trama = "rotacionado_90"`.
     - Marcar `Apoio_Auxiliar` como `status_conciliacao = "ignorada"`.
     - Criar 1 peça lógica sem nó 3D (`POST /api/v1/modelos/{id}/pecas` com `node_name_3d = null`, `rotulo_exibicao = "Kit Ferragem Fixação"`, `dim_x = 120`, `dim_y = 40`, `dim_z = 30`).
     - Tentar enviar `dim_x` via `PATCH /api/v1/pecas/{id}` em peça vinculada a nó 3D (`node_name_3d != null`) -> verificar `400 LOGICAL_PART_CONVERSION_INVALID`.
   - Retornar ao **Visualizador 3D** -> verificar atualização visual PBR com veio orientado ao eixo de comprimento da peça em `< 5 s` sem reenvio do `.glb`, exibição de `observacao_visual` no inspetor, omissão padrão de `Apoio_Auxiliar` (`showIgnored = false`) e exibição da peça lógica na inspeção sem erros.
   - Remover o vínculo de acabamento (`DELETE /api/v1/pecas/{id}/atributos`) de uma peça com `tem_material_glb == true` e confirmar reversão imediata na cena 3D ao material original do `.glb` (`originalMaterialMap`) sem recarregar o arquivo (e ao `#9CA3AF` quando `tem_material_glb == false`); testar também troca de `madeira` para `laca` enviando `sentido_veio: null, angulo_veio_graus: null, sentido_trama: null` (`200 OK`).
3. **Bloqueio de exclusão de acabamento em uso (`FR-009`, `data-model.md` §4)**:
   - No **Catálogo de Acabamentos**, selecionar `MAD-FREIJO`: confirmar badge `VÍNCULOS: 1`, banner `#FFFBEB`, botão `Excluir` desabilitado na UI e chamada direta `DELETE /api/v1/acabamentos/{id}` retornando `409 Conflict` (`ACABAMENTO_IN_USE`) com `pecas_vinculadas_count = 1`.

---

### US4 — Atualização de Arquivo `.glb` com Conciliação Não-Destrutiva (P3)

**Contratos**: `PUT /api/v1/modelos/{modelo_id}/glb`, `PATCH /api/v1/pecas/{peca_id}`, `DELETE /api/v1/pecas/{peca_id}`, [data-model.md](./data-model.md) (§5), `Screen 2`.

1. **Reenvio idêntico (`Edge Case`)**:
   - Reenviar o mesmo `mesa_v1.glb` via **Atualizar .glb (Conciliar)** (`PUT /api/v1/modelos/{id}/glb`).
   - **Verificar**: `conciliacao.idempotente == true`, `versao_nova == 1`, zero peças duplicadas e todas as edições manuais intactas.
2. **Conciliação não-destrutiva com `mesa_v2.glb` (`FR-005`, `FR-006`, `SC-005`)**:
   - Enviar `mesa_v2.glb` via **Atualizar .glb (Conciliar)**.
   - **Verificar resposta `ConciliacaoResumo`, retenção exclusiva da versão ativa e banner na Screen 2**:
     - `versao_anterior = 1`, `versao_nova = 2` (com `glb_sha256` atualizado); no diretório `./backend/storage/modelos/<id>/`, apenas o arquivo `.glb` ativo `v2_<sha8>.glb` permanece armazenado (o binário anterior `v1` foi excluído após commit bem-sucedido).
     - `Tampo` (mantida): preserva `status_conciliacao = "ativa"`, `rotulo_exibicao = "Tampo Principal"`, acabamento `MAD-FREIJO` e `sentido_veio = "comprimento"`, com `dim_x/dim_y/dim_z` atualizadas em `mm` conforme `mesa_v2.glb`.
     - `Apoio_Auxiliar` (ignorada): mantém `status_conciliacao = "ignorada"` (`ignoradas_preservadas >= 1`).
     - `Gaveta_Central` e `Puxador_Metal` (novas): inseridas com `status_conciliacao = "pendente_revisao"`.
     - `Pe_Frontal_Dir` (removida no 3D): preservada na tabela com `status_conciliacao = "ausente_no_3d"`.
     - `Kit Ferragem Fixação` (lógica, `node_name_3d = null`): preservada como `ativa` (`logicas_preservadas >= 1`).
3. **Ações explícitas sobre `pendente_revisao` e `ausente_no_3d` (`data-model.md` §5, `Screen 2`)**:
   - Em `Gaveta_Central` (`pendente_revisao`), acionar `"Aprovar (Ativa)"` (`PATCH /api/v1/pecas/{id}` `{ status_conciliacao: "ativa" }`).
   - Em `Pe_Frontal_Dir` (`ausente_no_3d`), testar `"Converter em Peça Lógica"` (`PATCH /api/v1/pecas/{id}` `{ node_name_3d: null, status_conciliacao: "ativa" }`) ou exclusão definitiva via `DELETE /api/v1/pecas/{id}` (`204 No Content`), verificando integridade da tabela e atualização da cena 3D com cache-busting `?v=2&h=...`.

---

## 6. Dual-Database Parity & SQLite ↔ PostgreSQL Migration Checklist

**Referência completa**: [data-model.md](./data-model.md) (§2, §6, §7 e §8).

1. **Paridade de Ciclo Alembic (`SQLite` & `PostgreSQL`)**:
   - Executar `alembic upgrade head`, `alembic downgrade base` e novamente `alembic upgrade head` com `DATABASE_URL` apontando para SQLite (`render_as_batch=True`) e para PostgreSQL (`render_as_batch=False`).
   - **Verificar**: Todas as tabelas (`modelos_3d`, `acabamentos`, `pecas_3d`, `peca_atributos_3d`), constraints nomeadas (`NAMING_CONVENTION`) e o índice parcial `uq_pecas_3d_modelo_node` são criados e removidos sem erros em ambos os bancos.
2. **Paridade de Constraints, Índice Parcial e `ON DELETE` (`SQLite` & `PostgreSQL`)**:
   - Executar `pytest tests/integration -v` primeiro com SQLite padrão e depois com `TEST_DATABASE_URL=postgresql+psycopg://...`.
   - **Verificar**:
     - Múltiplas peças lógicas com `node_name_3d = null` no mesmo `modelo_id` são aceitas, enquanto `node_name_3d` duplicado no mesmo modelo falha com conflito (`uq_pecas_3d_modelo_node`).
     - Constraints `CHECK` rejeitam enums inválidos, códigos em branco (`length(trim(...)) = 0`), dimensões negativas e combinações inválidas de categoria em `acabamentos`.
     - `DELETE` em `acabamentos` vinculados falha em nível de banco (`ON DELETE RESTRICT`) e retorna `409 Conflict` (`ACABAMENTO_IN_USE`), enquanto `DELETE` em `modelos_3d` remove `pecas_3d` e `peca_atributos_3d` em cascata (`ON DELETE CASCADE`).
3. **Paridade de Tipos na API (`UTCDateTime`, `Uuid`, `Numeric`, `JSON`)**:
   - **Verificar** nas respostas JSON em ambos os motores: `id` como UUID RFC 4122 (36 chars), `created_at`/`updated_at` em UTC ISO-8601 (`tzinfo == UTC`), `dim_x/y/z` e `angulo_veio_graus` serializados como `number` (`float`) dentro das tolerâncias `1e-4` / `1e-2`, e `parametros_visuais` preservado entre SQLite `TEXT` e PostgreSQL `JSONB`.
4. **Simulação Operacional SQLite → PostgreSQL (e Rollback)** (conforme [data-model.md](./data-model.md) §7):
   - Executar pré-checagem no SQLite (`PRAGMA integrity_check;`, `PRAGMA foreign_key_check;`, `glb_storage_key` relativo POSIX) e congelar escritas.
   - Inicializar o schema no PostgreSQL destino via `alembic upgrade head`.
   - Transferir dados na ordem topológica `modelos_3d` → `acabamentos` → `pecas_3d` → `peca_atributos_3d`.
   - Validar contagem exata de linhas nas 4 tabelas, integridade referencial, `uq_pecas_3d_modelo_node`, hashes `glb_sha256` e resposta `{"status":"ok","database":"ok","version":"1.0.0"}` em `GET /api/v1/health` após apontar `DATABASE_URL` para PostgreSQL (mantendo snapshot SQLite para rollback imediato ou exportação reversa).
