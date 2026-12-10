# Visão Geral Tecnológica — Visualizador-3D

Panorama executivo e técnico das tecnologias adotadas no **Visualizador-3D**, explicando o papel de cada camada e as justificativas arquiteturais das escolhas realizadas.

---

## 1. Visão Geral (O "Pitch" da Arquitetura)

O projeto foi desenhado como um **serviço web 3D autônomo e desacoplado do ERP/Ficha Técnica**, organizado em uma estrutura limpa de 3 pilares na raiz: `./backend/`, `./frontend/` e `./docs/`.

O princípio central é **separar geometria de metadados**:
- O arquivo **`.glb`** guarda apenas a geometria 3D versionada e nunca é reescrito.
- O **banco de dados relacional** é a fonte única da verdade para peças, subconjuntos, contornos de snap, ambientes e catálogo de acabamentos (incluindo materiais PBR `.usdz` e regras de acabamentos permitidos/banidos).
- Assim, trocar acabamentos, orientação de veio/trama, escala/rotação UV ou regras de combinação acontece em tempo real no navegador **sem precisar reexportar o arquivo no CAD** (Rhinoceros / Blender).

O próprio servidor backend (`./backend/main.py`) entrega tanto a API REST quanto o frontend compilado (`./frontend/dist/`), permitindo operação local/single-node sem infraestrutura complexa.

---

## 2. Backend e API REST (Python 3.11+)

Dependências declaradas em `./backend/pyproject.toml` e ponto de entrada em `./backend/main.py`:

| Tecnologia | Papel no Projeto | Justificativa da Escolha |
| :--- | :--- | :--- |
| **Python 3.11+** | Linguagem do servidor e processamento 3D | Melhor ecossistema para engenharia e geometria 3D (`pygltflib`, `trimesh`, `usd-core`, `NumPy`/`SciPy`) aliado a produtividade no backend. |
| **FastAPI + Uvicorn** | Framework web ASGI e servidor HTTP | Alta performance, injeção de dependências limpa e geração nativa de contrato **OpenAPI 3.1.0** (`./specs/001-visualizador-modelos-3d/contracts/openapi.yaml`). |
| **Pydantic v2 + `pydantic-settings`** | Validação de payloads, serialização e configuração | Validação estrita (`extra="forbid"`), uniões discriminadas (ex.: campos específicos para cada categoria de acabamento) e envelope único padronizado de erros (`ErrorResponse`) consumido pelo frontend. |
| **Arquitetura Modular Vertical** | Organização `Router → Service → Repository` por domínio (`modelos`, `pecas`, `acabamentos`, `ambientes`, `glb_inspector`, `usdz_inspector`, `health`) | Mantém regras de negócio isoladas de HTTP e banco, facilita manutenção e permite evoluir módulos sem efeitos colaterais. |

---

## 3. Banco de Dados e Armazenamento de Arquivos

| Tecnologia | Papel no Projeto | Justificativa da Escolha |
| :--- | :--- | :--- |
| **SQLAlchemy 2.0 + Alembic** | ORM tipado e controle de migrações de schema | Permite evoluir o banco de forma rastreável (migrações `0001` a `0005` com auto-migração idempotente no startup) mantendo integridade referencial rígida (`CHECK`, `UNIQUE`, `FK CASCADE`/`RESTRICT`). |
| **SQLite 3.35+ (WAL) portável para PostgreSQL 15+ (`psycopg`)** | Persistência relacional dual-dialeto | Começa com **custo zero de infraestrutura** em arquivo local (modo WAL + `foreign_keys=ON`), mas foi modelado desde o início com tipos portáveis (`Uuid`, `UTCDateTime`, `JSON`/`JSONB`, índices parciais) e script dedicado (`./backend/scripts/migrate_sqlite_to_postgres.py`) para migrar para PostgreSQL apenas trocando `DATABASE_URL`. |
| **Storage Atômico em Disco (`glb_store.py` / `material_store.py`)** | Armazenamento versionado de `.glb` e texturas `.usdz` | Gravação via arquivo temporário + `fsync` + `os.replace` evita corrupção de arquivos; versionamento por **SHA-256** garante idempotência, retenção exclusiva da versão ativa (evita acúmulo em disco) e cache HTTP imutável (`ETag` + `?v=&h=`). |

---

## 4. Pipeline 3D e Materiais no Servidor

| Tecnologia | Papel no Projeto | Justificativa da Escolha |
| :--- | :--- | :--- |
| **glTF 2.0 Binário (`.glb`)** | Formato padrão de entrega 3D | Padrão aberto da web para 3D: binário compacto, autocontido e com suporte nativo de alta performance em WebGL. |
| **`pygltflib` + `trimesh` + `NumPy`/`SciPy`** | Inspeção determinística de nós e medidas no upload | Combina o melhor dos dois mundos: `pygltflib` lê a árvore oficial de nós do glTF sem renomeações sintéticas; `trimesh` decodifica as malhas e calcula o `Box3` real convertido de metros (padrão glTF 2.0) para `mm` canônico. Viabiliza a **conciliação não-destrutiva** em novos uploads (preservando acabamentos e marcando peças inéditas ou ausentes). |
| **OpenUSD (`usd-core`) + `Pillow`** | Extração de materiais PBR `.usdz` no backend | Em vez de sobrecarregar o navegador com `USDZLoader` (que possui limitações com `.usdc` binário e `MaterialX`), o servidor extrai os shaders (`UsdPreviewSurface`, `MaterialX`, `UsdTransform2d`), protege contra *zip-bomb* e *path traversal*, normaliza os mapas de textura para PNG (até `2048px`) e gera miniatura `preview.png` cacheável. |
| **Validador Geométrico 2D** (`geometry_validator.py`) | Validação de polígonos de contorno (vista de topo) | Garante polígonos simples (sem auto-interseção, com área e comprimento mínimos e winding normalizado) compartilhando a mesma convenção geométrica entre Python e TypeScript para o snap do configurador. |

---

## 5. Frontend Web e Motor 3D

Dependências declaradas em `./frontend/package.json`:

| Tecnologia | Papel no Projeto | Justificativa da Escolha |
| :--- | :--- | :--- |
| **React 18 + TypeScript (`strict`) + Vite** | Base da SPA, tipagem estática e bundler | TypeScript estrito espelha os contratos da API prevenindo falhas de integração; Vite entrega compilação e recarga quase instantâneas. |
| **Three.js + `@react-three/fiber` (R3F) + `@react-three/drei`** | Renderização WebGL 2.0 declarativa no navegador | Ecossistema WebGL mais maduro da web, com controle fino de câmera (perspectiva e ortográfica real), iluminação IBL de estúdio local e **decoder Draco hospedado localmente** (`./frontend/public/draco/`) para operar **100% offline** (sem depender de CDN externo). |
| **TanStack Query (React Query)** | Gerenciamento de estado de servidor (API) | Cuida de cache, revalidação automática após mutações e estados de carregamento/erro sem código repetitivo. |
| **Zustand** | Estado local de alta frequência da cena 3D | Separar estado de UI 3D (seleção, hover, ocultar/isolar peças em `< 0,3 s`, vista explodida, drag e histórico Undo/Redo do configurador) do estado de servidor evita re-renders pesados e mantém a cena fluida em **60 fps**. |
| **Tailwind CSS + Lucide Icons** | Estilização e Design System (*Lider Design*) | Tokens visuais centralizados (cores, tipografia, bordas e estados de erro) garantindo fidelidade ao design system e protótipos validados sem CSS inchado. |
| **React Router v6** | Navegação segmentada com deep-linking (`?modelo=&peca=`) | Separa claramente o fluxo de **Exibição** (Visualizador 3D `/` e Configurador 3D `/configurador`) do fluxo de **Configuração & Cadastro** (`/modelos`, `/contornos`, `/acabamentos`). |

### Módulos 3D e Geométricos Customizados (Diferenciais de Engenharia)

Grande parte do valor técnico do projeto está nos motores puros em TypeScript sob `./frontend/src/three/`:
- **Correspondência Determinística (`meshMatcher.ts`)**: replica exatamente a regra de nomeação do backend para casar nós `.glb` 1:1 no navegador (inclusive nós sem nome, duplicados ou multi-primitiva) sem alterar o arquivo original.
- **Resolução de Materiais em 3 Níveis (`materialResolver.ts` + `grainOrientation.ts`)**: prioriza *Acabamento do Catálogo (PBR procedural ou `.usdz`)* → *Material original do `.glb`* → *Fallback cinza neutro (`#9CA3AF`)*, com orientação de veio calculada nos **eixos físicos locais** da peça (funcionando inclusive em peças inclinadas), edição ao vivo de escala/rotação/projeção planar UV e `.dispose()` explícito de recursos de GPU.
- **Vista Explodida (`explodeEngine.ts`)**: separação animada (radial, por subconjunto ou por eixo) sem alterar o banco e mantendo as dimensões `Box3` imunes à explosão.
- **Motor do Configurador 3D (`polygon2d.ts`, `snapEngine.ts`, `dragPlane.ts`, `cloneModelScene.ts`, `finishFilter.ts`)**: cálculo de *Convex Hull* + simplificação *Douglas-Peucker*, detecção de colisão (SAT 2D), **snap automático em paredes e planos angulados (ex.: 45°)** com ajuste de rotação, arrasto contínuo projetado no piso (`y = 0`) sem paralaxe, clonagem segura de múltiplas instâncias do mesmo `.glb` e filtragem de acabamentos permitidos/banidos por modelo e subconjunto.

---

## 6. Qualidade, Testes e Governança

| Tecnologia / Prática | Papel | Justificativa |
| :--- | :--- | :--- |
| **`pytest` + `httpx` + `Ruff`** | Testes (unitários, integração e contrato) e lint no backend | Valida paridade estrita com `./specs/001-visualizador-modelos-3d/contracts/openapi.yaml`, portabilidade SQLite/PostgreSQL, conciliação `.glb` e extração `.usdz` (77 testes automatizados registrados no logbook). |
| **`Vitest` + Testing Library + `tsc`** | Testes unitários/UI e checagem de tipos no frontend | Valida motores matemáticos/3D (`snapEngine`, `polygon2d`, `dragPlane`, `explodeEngine`, `materialResolver`, `meshMatcher`, `finishFilter`) e fluxos de tela (75 testes em 16 arquivos registrados no logbook). |
| **Spec Kit + Vault/Logbook (`./docs/`)** | Governança técnica e rastreabilidade | Princípios formalizados em `./.specify/memory/constitution.md` e documentação contínua em `./docs/vault/00-Visao-Geral/Index_Visualizador-3D.md`, reduzindo perda de contexto arquitetural. |

---

## 7. Resumo de 30 Segundos (Para Conversas Rápidas)

Para resumir verbalmente os motivos das escolhas em poucas frases:
1. **"Zero dependência de retrabalho no CAD"**: `.glb` guarda só geometria; acabamentos, veio/trama, `.usdz` e regras ficam no banco e mudam ao vivo no navegador.
2. **"Pronto para rodar hoje, pronto para escalar amanhã"**: começa leve com FastAPI + SQLite WAL em máquina única, mas já nasce portável para PostgreSQL 15+ sem reescrever código.
3. **"Operação 100% autônoma e offline"**: não depende do ERP no ar nem de CDNs externos (Draco e iluminação IBL são locais).
4. **"Processamento pesado no servidor, interação em 60 fps no browser"**: Python (`pygltflib`, `trimesh`, `usd-core`) faz a inspeção binária e otimização de texturas; React Three Fiber + Zustand cuidam da visualização, vista explodida e configurador com snap instantâneo.
