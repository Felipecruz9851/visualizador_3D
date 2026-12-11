---
tipo: moc
projeto: Visualizador-3D
tags:
  - moc
  - arquitetura
---

# Index — Visualizador-3D

Mapa de conteúdo central do projeto **Visualizador-3D**.

## Arquitetura Padrão (3 Pastas na Raiz)

- `./backend/` — API modular FastAPI (`./backend/main.py`, `./backend/app/core/`, `./backend/app/db/`, `./backend/app/storage/`, `./backend/app/modules/{health,glb_inspector,usdz_inspector,modelos,acabamentos,pecas,ambientes}`), contratos Pydantic v2, SQLAlchemy 2.0 + Alembic (`./backend/alembic/versions/0001_initial_schema.py`, `./backend/alembic/versions/0002_subconjuntos_3d.py`, `./backend/alembic/versions/0003_usdz_material_uv.py`, `./backend/alembic/versions/0004_configurador_ambientes_contorno.py`, `./backend/alembic/versions/0005_regras_acabamento_modelo_subconjunto.py`) em SQLite WAL portável para PostgreSQL 15+ (`./backend/scripts/migrate_sqlite_to_postgres.py`), subconjuntos de peças (`subconjuntos_3d`) e regras de acabamentos permitidos/banidos (`regras_acabamento`) por modelo e subconjunto, aplicação/remoção de acabamentos em lote, extração de materiais PBR `.usdz` via `usd-core` + `Pillow` com escala/rotação UV por peça, contorno poligonal 2D (vista de topo) em `modelos_3d` validado via `geometry_validator.py`, persistência de ambientes e itens posicionados (`ambientes_3d` e `ambiente_itens_3d`), storage atômico ativo-único (`glb_store.py` e `material_store.py`) e inspeção/conciliação `.glb` via `pygltflib` + `trimesh`. Suíte validada em `./backend/tests/` (`unit/`, `integration/`, `contract/`).
- `./frontend/` — Interface web Vite + React 18 + TypeScript + Tailwind CSS (Lider Design, com logo `./frontend/public/lider-logo.png` e favicon `./frontend/public/favicon.ico`), shell `100dvh` com barra flutuante centralizada no topo expansível no hover (`./frontend/src/components/layout/{FloatingNavDock,BrandLogoLink}.tsx`) e rolagem independente das páginas, TanStack Query (`./frontend/src/api/`), Zustand (`./frontend/src/store/useViewerStore.ts` e `./frontend/src/store/useConfiguratorStore.ts`), renderizador 3D `@react-three/fiber` + `@react-three/drei` com `/draco/` offline (`./frontend/public/draco/`), IBL studio local e módulos Three.js (`./frontend/src/three/`, incluindo vista explodida `explodeEngine.ts` e motor do configurador `./frontend/src/three/configurator/{polygon2d,roomPresets,snapEngine,wallDrawEngine,cloneModelScene,finishFilter}.ts`) com suporte a materiais PBR `.usdz`, edição ao vivo de escala/rotação/projeção planar UV e troca temporária de acabamento em sessão por subconjunto/peças agrupadas. Navegação segmentada em **Exibição** (`ViewerPage` `/`, `ConfiguratorPage` `/configurador` com snap de planos angulados, paredes opcionais com desenho interativo por linhas na vista superior, rotação e materiais em sessão) e **Configuração & Cadastro** (`ModelsPartsPage` `/modelos`, `ModelContoursPage` `/contornos` com editor poligonal na vista de topo ortográfica + Auto-Contorno Convex Hull, `FinishesPage` `/acabamentos`), componentes/modais `BatchFinishModal`, `SubconjuntoModal` e `FinishRulesEditor`, painel flutuante `ExplodeControlPanel`, além da suíte Vitest (`./frontend/src/tests/`).
- `./docs/` — Documentação técnica, resumo executivo de tecnologias (`./docs/visão geral.md`), vault Obsidian (`./docs/vault/`), referências (`./docs/referencias/`) e diário de bordo.

## Governança e Especificações (`001-visualizador-modelos-3d`)

- Constituição do Projeto: `./.specify/memory/constitution.md` (v1.0.0)
- Especificação Funcional: `./specs/001-visualizador-modelos-3d/spec.md`
- Checklist de Qualidade da Especificação: `./specs/001-visualizador-modelos-3d/checklists/requirements.md`
- Plano de Implementação: `./specs/001-visualizador-modelos-3d/plan.md`
- Pesquisa Técnica (Phase 0): `./specs/001-visualizador-modelos-3d/research.md`
- Modelo de Dados (Phase 1): `./specs/001-visualizador-modelos-3d/data-model.md`
- Contrato OpenAPI 3.1.0: `./specs/001-visualizador-modelos-3d/contracts/openapi.yaml`
- Contrato UI Stitch + Lider Design: `./specs/001-visualizador-modelos-3d/contracts/ui-stitch-layout.md`
- Guia Rápido & Validação E2E: `./specs/001-visualizador-modelos-3d/quickstart.md`
- Lista de Tarefas Executáveis (69/69 concluídas): `./specs/001-visualizador-modelos-3d/tasks.md`

## Referência Visual (Google Stitch — Lider Design)

- Projeto Stitch: `4534708172598252225` (`Visualizador-3D — Lider Design`)
- Design System Asset: `assets/9f60585f0d2944e4a0eebeb6549463bf` (`Lider Design — Oficial`, baseado em `projects/12882425912255927917`)
- Telas DESKTOP Geradas:
  - Tela 1 (`Visualizador 3D`): `0087b6cceac9459faeb1fc2a23f21944` → `./frontend/src/pages/ViewerPage.tsx`
  - Tela 2 (`Modelos & Peças`): `e5c2dc8c2a7c491f896dcad95917849a` → `./frontend/src/pages/ModelsPartsPage.tsx`
  - Tela 3 (`Catálogo de Acabamentos`): `16fe45cc458b4af89db48aa4a1bfd280` → `./frontend/src/pages/FinishesPage.tsx`

## Estudos e Evoluções Arquiteturais

- [[Viabilidade_Arquitetura_Configurador_Parametrico]] (`./docs/vault/00-Visao-Geral/Viabilidade_Arquitetura_Configurador_Parametrico.md`) — Estudo de viabilidade técnica, pontos críticos e arquitetura alvo v1 (em `revisao_equipe`) para evolução opt-in do Visualizador-3D para configurador paramétrico (`PANEL` + `STRETCH` + `STATIC`), ingestão via RhinoPython no Rhinoceros 8, Lista de Corte JSON/CSV e Prancha Técnica 2D PDF/SVG.

## Diário de Bordo

- [[LOGBOOK_INDEX]]
- [[2026-11-26]]
- [[2026-11-27]]
- [[2026-11-30]]
- [[2026-12-08]]
- [[2026-12-09]]
- [[2026-12-10]]
- [[2026-12-11]]
