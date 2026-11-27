<!--
Sync Impact Report
- Version change: template (uninitialized) → 1.0.0
- Modified principles: N/A (initial ratification from placeholder template)
- Added principles:
  - I. Serviço Desacoplado e Operação Autônoma
  - II. Separação entre Geometria (.glb) e Metadados de Domínio
  - III. Varredura Assistida do .glb com Conciliação Não-Destrutiva
  - IV. Padronização de Acabamentos, Orientação Física de Veio e Unidades Explícitas
  - V. Visualização Web Tolerante a Falhas, Leve e Bidirecional
  - VI. Pipeline Replicável, Arquitetura Limpa e Rastreabilidade
- Added sections:
  - Stack Tecnológico e Arquitetura
  - Fluxo de Desenvolvimento e Qualidade
- Removed sections: None
- Follow-up TODOs: None
- Note: Remove this Sync Impact Report HTML comment before committing the constitution file.
-->

# Visualizador-3D Constitution

## Core Principles

### I. Serviço Desacoplado e Operação Autônoma

O Visualizador-3D DEVE operar como um serviço independente e desacoplado do sistema externo de Ficha Técnica (ERP, PCP e engenharia). O serviço DEVE manter seu próprio banco de dados contendo exclusivamente informações pertinentes à representação, organização e inspeção visual 3D no navegador.

O vínculo com a ficha técnica externa DEVE restringir-se a chaves leves de referência externa (como `codigo_produto_externo` e, opcionalmente, `codigo_peca_externo`), sem replicar regras de preço, estoque, prazo ou estrutura oficial de produção. O serviço DEVE continuar plenamente operacional — entregando o `.glb`, a árvore de peças, controles de visibilidade, medidas básicas e metadados 3D próprios — mesmo se o sistema externo de ficha técnica estiver indisponível.

**Racional**: Limites claros de responsabilidade protegem a ficha técnica existente contra complexidade geométrica e garantem resiliência e evolução independente do visualizador 3D.

### II. Separação entre Geometria (.glb) e Metadados de Domínio

O formato padrão de entrega e produção para visualização web DEVE ser o **glTF 2.0 Binário (`.glb`)**, autocontido, versionado (por versão ou hash de conteúdo) e preservando a hierarquia de nós nomeados. Arquivos `.gltf` PODEM ser aceitos como recurso auxiliar de depuração e inspeção.

O banco de dados do serviço DEVE ser a fonte única da verdade para os metadados 3D das peças (acabamento, sentido de veio/trama, rótulo de exibição, visibilidade padrão e referências externas). Alterar acabamento ou atributos técnicos de apresentação de uma peça NÃO DEVE exigir reexportação do arquivo `.glb` no CAD (Rhinoceros 8 ou Blender). O vínculo entre peça cadastrada e nó geométrico (`node_name_3d`) DEVE permanecer desacoplado, permitindo variações de produto compartilhando o mesmo `.glb` base e peças registradas com vínculo geométrico opcional ou nulo.

**Racional**: Transformar o modelo 3D em visualização viva desacoplada de arquivos estáticos elimina retrabalho no CAD e permite reutilizar geometrias entre variações de produto.

### III. Varredura Assistida do .glb com Conciliação Não-Destrutiva

Ao vincular ou atualizar um arquivo `.glb` em um Modelo 3D, o backend DEVE varrer automaticamente a árvore de nós do arquivo para pré-cadastrar ou conciliar a tabela de peças do modelo. Em reenvios ou novas versões do `.glb`, a conciliação DEVE ser estritamente não-destrutiva:

- Nós já existentes DEVEM preservar todas as edições manuais de atributos 3D (acabamento, sentido de veio/trama, rótulos e preferências), atualizando apenas o vínculo geométrico e medidas derivadas quando aplicável.
- Nós novos DEVEM ser registrados em estado pendente de revisão/complementação.
- Peças cujo nó deixou de existir no novo `.glb` NÃO DEVEM ser apagadas silenciosamente; DEVEM ser sinalizadas como ausentes no 3D (`ausente_no_3d`) para decisão explícita.
- Nós auxiliares ou lixo geométrico (grupos de apoio, objetos vazios, sub-malhas não técnicas) DEVEM poder ser filtrados ou marcados como ignorados para não poluir a lista de peças.

Qualquer geração ou injeção programática de `extras` em arquivos `.glb` DEVE utilizar bibliotecas glTF válidas (como `pygltflib` ou `trimesh`) que recalculem corretamente cabeçalhos e chunks binários; edição manual ou textual direta de arquivos `.glb` é PROIBIDA.

**Racional**: Acelera o cadastro inicial mantendo alinhamento com a geometria real sem jamais destruir curadoria manual de engenharia ou corromper arquivos binários.

### IV. Padronização de Acabamentos, Orientação Física de Veio e Unidades Explícitas

O catálogo de acabamentos DEVE obedecer a um contrato estruturado e validado cobrindo, no mínimo, as quatro categorias padronizadas do domínio:

- `madeira`: código do material/lâmina e `sentido_veio` referenciado à geometria física da peça (`comprimento` | `largura` | `nao_aplica`, com suporte opcional a `angulo_veio_graus`) — NUNCA dependente exclusivamente de eixos globais X/Y/Z da cena.
- `laca`: `cor_codigo` e `brilho` (`fosco` | `acetinado` | `brilho`).
- `pintura_eletrostatica`: `cor_codigo` e `textura` (`lisa` | `microtexturizada`).
- `tecido`: `codigo_tecido` e `sentido_trama` (`padrao` | `rotacionado_90`).

Todo Modelo 3D DEVE declarar explicitamente sua unidade de medida de cena (`mm`, `cm` ou `m`), preservada de ponta a ponta entre exportação CAD, armazenamento no backend, cálculo de dimensões (`Box3`: Largura X, Altura Y, Profundidade Z) e exibição na interface web.

**Racional**: Referenciar o veio pela maior e segunda maior dimensão física da peça evita perda de orientação em componentes inclinados ou rotacionados; explicitar unidades previne erros silenciosos de escala.

### V. Visualização Web Tolerante a Falhas, Leve e Bidirecional

O visualizador web DEVE tratar `userData`/`extras` de qualquer nó da cena 3D como opcional e tipado com fallback seguro; ausência, excesso ou variação de metadados embutidos no `.glb` NUNCA DEVE quebrar o carregamento ou a renderização do modelo.

A interface DEVE prover sincronização bidirecional entre a cena 3D e a lista de peças (seleção, destaque, isolamento e alternância de visibilidade por `mesh.visible` sem recarregar o modelo), além do cálculo e exibição de medidas automáticas (`Box3`) do conjunto visível e da peça selecionada. A representação visual de acabamentos no navegador DEVE priorizar materiais PBR leves mapeados no frontend a partir da categoria e dos parâmetros do catálogo (incluindo rotação de textura ou indicador visual de sentido de veio/trama), evitando dependência de texturas pesadas embarcadas no CAD.

**Racional**: Garante carregamento ágil no navegador, inspeção técnica confiável e resiliência frente a arquivos CAD heterogêneos.

### VI. Pipeline Replicável, Arquitetura Limpa e Rastreabilidade

O repositório DEVE adotar a arquitetura limpa de 3 pastas na raiz: `./backend/` (API, regras de domínio, banco de dados e processamento/varredura 3D), `./frontend/` (interface web e renderizador 3D) e `./docs/` (documentação técnica, vault de conhecimento, diário de bordo/logbook e referências).

Scripts auxiliares de acoplamento ou exportação no CAD (como RhinoPython no Rhinoceros 8) DEVEM ser versionados, orientados a catálogo externo e gravar metadados em chave JSON única serializada com validação prévia (evitando chaves avulsas propensas a erro manual). Contratos de API, varredura de `.glb`, conciliação não-destrutiva e leitura tolerante no frontend DEVEM possuir testes automatizados verificáveis.

**Racional**: Assegura manutenibilidade, replicabilidade entre máquinas/usuários e previsibilidade na evolução do serviço.

## Stack Tecnológico e Arquitetura

- **Backend (`./backend/`)**: Python 3.11+, FastAPI e Pydantic para contratos tipados; SQLite em desenvolvimento/serviço local com modelagem relacional compatível para migração transparente a PostgreSQL; bibliotecas determinísticas de leitura/inspeção glTF/GLB (`pygltflib` e/ou `trimesh`); armazenamento e cache de `.glb` por versão/hash.
- **Frontend (`./frontend/`)**: React, Vite, Tailwind CSS e Three.js via `@react-three/fiber` e `@react-three/drei` (`useGLTF`, `OrbitControls`, enquadramento `Bounds`/`Center`, cálculo de dimensões com `THREE.Box3` e suporte opcional a `DRACOLoader`).
- **Documentação (`./docs/`)**: Vault técnico estruturado (`./docs/vault/`), diário de bordo (`./docs/vault/Visualizador-3D-logbook/`) e referências (`./docs/referencias/`).
- **Entidades Essenciais do Domínio 3D**:
  - `modelos_3d`: item visual associado à referência externa (`codigo_produto_externo`), metadados do arquivo `.glb` ativo (caminho, versão, hash) e `unidade_medida` explícita.
  - `pecas_3d`: nós/peças vinculados ao modelo (`node_name_3d`), rótulo de exibição, visibilidade padrão, status de conciliação (`ativa`, `pendente_revisao`, `ausente_no_3d`, `ignorada`), dimensões (`dim_x`, `dim_y`, `dim_z`) e referência externa opcional (`codigo_peca_externo`).
  - `acabamentos`: catálogo padronizado (`categoria`, `codigo_acabamento`, `descricao` e parâmetros específicos da categoria).
  - `peca_atributos_3d`: associação entre peça 3D e acabamento, incluindo `sentido_veio` / `sentido_trama` e parâmetros de apresentação visual.

## Fluxo de Desenvolvimento e Qualidade

- **Fluxo Orientado a Especificação**: Novas funcionalidades DEVEM seguir o ciclo Spec Kit (`specify → plan → tasks → implement`), verificando aderência aos Princípios Fundamentais antes de qualquer implementação.
- **Portões de Qualidade (Quality Gates)**:
  - Esquemas de API e contratos de metadados (modelos, peças, catálogo de acabamentos e status de conciliação) DEVEM ser validados estritamente no backend e refletidos na tipagem do frontend.
  - Fluxos críticos — varredura de árvore `.glb`, conciliação não-destrutiva em reenvio, cálculo/conversão de dimensões `Box3` e fallback seguro para nós sem `userData` — DEVEM ter testes automatizados passando antes de integração.
  - Alterações incompatíveis em schema de banco ou contrato de API DEVEM incluir estratégia explícita de migração.
- **Rastreabilidade**: Decisões arquiteturais, mudanças estruturais e registros de sessão DEVEM manter coerência entre especificações (`.specify/`), código (`./backend/`, `./frontend/`) e documentação/logbook (`./docs/`).

## Governance

Esta Constituição prevalece sobre práticas ad-hoc e convenções informais de desenvolvimento. Qualquer exceção técnica temporária DEVE ser justificada explicitamente no plano técnico (`plan.md`) antes da implementação.

- **Procedimento de Emenda**: Toda alteração nesta Constituição DEVE ser realizada via `/speckit-constitution`, documentando a justificativa da emenda, o impacto sobre especificações/planos/tarefas ativos e, quando aplicável, o plano de migração.
- **Política de Versionamento Semântico**:
  - `MAJOR`: Remoção ou redefinição incompatível de princípios fundamentais ou fronteiras de domínio (ex.: acoplar o serviço diretamente ao banco da ficha técnica externa).
  - `MINOR`: Adição de novos princípios, novas categorias obrigatórias de acabamento ou expansão material das diretrizes arquiteturais.
  - `PATCH`: Esclarecimentos textuais, correções redacionais ou refinamentos sem alteração semântica das regras.
- **Revisão de Conformidade**: Todo plano técnico (`plan.md`), especificação e revisão de código DEVE incluir verificação explícita contra os seis Princípios Fundamentais e as restrições de arquitetura deste documento.

**Version**: 1.0.0 | **Ratified**: 2026-11-26 | **Last Amended**: 2026-11-26
