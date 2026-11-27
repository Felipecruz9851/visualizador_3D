# Feature Specification: Cadastro e Visualização Interativa de Modelos 3D

**Feature Branch**: `001-visualizador-modelos-3d`
**Created**: 2026-11-26
**Status**: Draft
**Input**: User description: "o back deve ser em fast api com estrutura modular, contratos e CRUD bem definidos. Frontend em vite react. banco de dados em sqlite. A ferraemtna deve ter recursos de cadastrar modelos fornecendo cod modelo e modelo3d.glb após o cadstro deve capturar as peças do modelo e criar uma tabela referente as peças e suas propriedades como acabamento veio e outras informações pertinentes, as peças que nao tiverem material definido deve ter uma cor cinza padrão. A tela principal deve exibir informações das peças ao clicar como medidas e outras informações pertinentes e opções de ocultar. etc."

## Clarifications

### Session 2026-11-26

- Q: Quando uma peça auxiliar ou não técnica é marcada com o status `ignorada`, ela também deve ser ocultada automaticamente da cena 3D e excluída do cálculo das dimensões globais visíveis, ou deve apenas sair da lista operacional padrão mantendo sua geometria visível? → A: Ocultar da lista operacional padrão, da cena 3D e do cálculo das dimensões globais visíveis por padrão, podendo ser exibida novamente apenas via filtro explícito de peças ignoradas.
- Q: Quando o usuário oculta, exibe ou isola peças diretamente na tela principal do visualizador 3D, essa alteração deve ser temporária apenas para a sessão atual de inspeção ou deve sobrescrever permanentemente a visibilidade padrão salva na tabela de peças? → A: Temporária na sessão de inspeção (carrega a visibilidade padrão ao abrir o modelo; ocultar/isolar não altera o registro salvo; alterações permanentes ocorrem apenas na tabela de peças).
- Q: Se o usuário alterar a `unidade_medida` (`mm`, `cm` ou `m`) de um modelo 3D que já possui peças capturadas, como o sistema deve tratar as dimensões numéricas já armazenadas das peças? → A: O padrão canônico de armazenamento é `mm`; quando o usuário muda a unidade (`mm`, `cm` ou `m`), altera-se apenas a exibição visual convertida na interface, sem modificar as dimensões persistidas.
- Q: No primeiro cadastro de um modelo 3D (antes de qualquer reenvio), com qual status inicial as peças capturadas do `.glb` devem ser criadas na tabela, e como uma peça `pendente_revisao` passa para `ativa`? → A: Peças recém-capturadas (tanto no 1º cadastro quanto em reenvios) iniciam sempre com status `pendente_revisao` e passam para `ativa` ao salvar edição/acabamento ou por aprovação explícita.
- Q: Qual limite máximo de tamanho por arquivo `.glb` e qual política de retenção de versões anteriores devem ser aplicados ao cadastrar ou atualizar um modelo 3D? → A: Até 100 MB por arquivo `.glb`, mantendo apenas a versão ativa armazenada (substituindo o arquivo anterior após conciliação bem-sucedida e preservando número de versão e assinatura de conteúdo).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Cadastro de Modelo 3D e Captura Automática de Peças (Priority: P1)

Um operador ou analista de engenharia precisa cadastrar um novo modelo 3D no sistema informando o código identificador único do modelo (`cod_modelo`), a unidade de exibição desejada (`mm` como padrão canônico de armazenamento, podendo exibir em `mm`, `cm` ou `m`), informações descritivas opcionais (nome de exibição, descrição e código de produto externo para referência) e anexando o arquivo `.glb` correspondente (até 100 MB). Assim que o cadastro é salvo, o sistema inspeciona automaticamente a estrutura do arquivo `.glb`, captura todas as peças geométricas presentes em status inicial `pendente_revisao`, calcula suas dimensões individuais (largura, altura e profundidade) na unidade canônica `mm` e popula a tabela de peças vinculada àquele modelo. Peças que não possuam material definido no arquivo nem acabamento associado recebem automaticamente uma aparência visual cinza padrão. O usuário também pode listar, consultar, editar os dados cadastrais e excluir modelos existentes.

**Why this priority**: É a porta de entrada indispensável da ferramenta. Sem o cadastro estruturado do modelo e a extração automática de sua tabela de peças, nenhuma inspeção visual, atribuição de acabamentos ou controle de visibilidade pode acontecer.

**Independent Test**: Pode ser testado de forma totalmente independente realizando o cadastro de um modelo com código único, unidade padrão `mm` e um arquivo `.glb` válido (até 100 MB) contendo múltiplas peças (com e sem material definido), verificando a criação do registro do modelo, a geração automática da tabela de peças com dimensões em `mm` e a aplicação da cor cinza padrão nas peças sem material, além das operações de consulta, edição e exclusão do modelo.

**Acceptance Scenarios**:

1. **Given** que o usuário acessa a área de cadastro de modelos sem nenhum registro prévio para o código `MOD-001`, **When** informa `cod_modelo = "MOD-001"`, mantém a unidade padrão `mm`, anexa um arquivo `.glb` válido contendo 5 peças geométricas e confirma o salvamento, **Then** o modelo é persistido com identificador único e sua tabela de peças é automaticamente criada com as 5 peças extraídas em status `pendente_revisao` e suas respectivas dimensões em milímetros.
2. **Given** que o arquivo `.glb` enviado contém 2 peças sem material definido e 3 peças com aparência própria, **When** o sistema conclui a captura automática das peças e exibe o modelo, **Then** as 2 peças sem material recebem automaticamente a indicação e renderização em cor cinza padrão uniforme, sem impedir o carregamento das demais.
3. **Given** que já existe um modelo cadastrado com `cod_modelo = "MOD-001"`, **When** o usuário tenta cadastrar outro modelo com o mesmo código ou envia um arquivo inválido/corrompido que não corresponde a um `.glb` válido, **Then** o sistema recusa a operação e apresenta uma mensagem de erro clara indicando o motivo, mantendo o estado anterior íntegro.
4. **Given** que existem modelos cadastrados no catálogo, **When** o usuário consulta a listagem, edita a descrição ou referência externa de um modelo ou solicita sua exclusão, **Then** todas as alterações ou remoções são persistidas de forma consistente, removendo também os vínculos dependentes ao excluir um modelo.

---

### User Story 2 - Visualização Interativa 3D, Inspeção de Peças e Controle de Visibilidade (Priority: P1)

Na tela principal, o usuário seleciona um modelo cadastrado para carregá-lo em um palco de visualização 3D interativa (com rotação orbital, zoom, deslocamento lateral e reajuste de enquadramento). Ao clicar diretamente sobre qualquer peça na cena 3D ou na lista sincronizada de peças, a peça é destacada visualmente nos dois lados (cena e lista) e um painel de inspeção exibe imediatamente suas informações técnicas: nome de exibição, dimensões (largura, altura e profundidade com a unidade do modelo), acabamento associado, sentido de veio ou trama (quando aplicável), status na conciliação, visibilidade e código externo opcional. O painel também apresenta as dimensões globais do conjunto atualmente visível. O usuário pode ocultar ou exibir peças individualmente, isolar apenas a peça selecionada e restaurar a visualização de todas as peças instantaneamente, sem recarregar o arquivo 3D.

**Why this priority**: Entrega o valor central da tela principal solicitada pelo usuário: inspecionar visualmente o produto em 3D, consultar medidas e propriedades de cada peça ao clicar e controlar o que está visível para análise detalhada de montagem ou componentes internos.

**Independent Test**: Pode ser testado carregando um modelo já cadastrado (com peças e medidas) na tela principal, clicando em peças na cena e na lista para verificar destaque bidirecional e exibição correta das medidas e propriedades, ocultando/isolando/restaurando peças e verificando a atualização das dimensões totais visíveis sem recarregamento do modelo.

**Acceptance Scenarios**:

1. **Given** que o modelo `MOD-001` está carregado na tela principal com todas as peças visíveis, **When** o usuário clica diretamente sobre uma peça na cena 3D, **Then** a peça é destacada na cena 3D e na lista lateral de peças, e o painel de inspeção exibe seu nome de exibição, dimensões (largura, altura e profundidade na unidade de exibição selecionada, padrão `mm`), acabamento (ou indicação de cinza padrão), orientação de veio/trama (se aplicável), status e código externo.
2. **Given** que o usuário deseja localizar uma peça interna obstruída por outras, **When** seleciona a peça na lista lateral, **Then** a cena 3D destaca a mesma peça correspondente e atualiza o painel de inspeção com suas propriedades.
3. **Given** que um modelo com 5 peças visíveis (carregadas conforme sua `visibilidade padrão` salva) está aberto na tela principal, **When** o usuário aciona a opção de ocultar em 2 peças ou aciona o modo de isolamento em 1 peça, **Then** as peças ocultas desaparecem instantaneamente apenas na sessão atual sem recarregar o arquivo 3D nem alterar a `visibilidade padrão` persistida na tabela de peças, e o indicador de dimensões globais do conjunto visível é recalculado para refletir apenas as peças ativas exibidas.
4. **Given** que parte ou todas as peças estão ocultas na cena, **When** o usuário aciona a opção de mostrar todas as peças, **Then** todas as peças voltam a ser exibidas na cena 3D com suas configurações de aparência preservadas e as dimensões totais retornam ao conjunto completo.

---

### User Story 3 - Gestão de Propriedades das Peças e Catálogo de Acabamentos (Priority: P2)

Um operador ou analista precisa manter um catálogo padronizado de acabamentos cobrindo as quatro categorias do domínio (`madeira`, `laca`, `pintura_eletrostatica` e `tecido`), podendo criar, listar, editar e excluir acabamentos conforme regras próprias de cada categoria. Na tabela de peças de um modelo cadastrado, o usuário pode editar os atributos de cada peça — rótulo de exibição, código de peça externo opcional, visibilidade padrão, vínculo com acabamento do catálogo, sentido físico de veio (em madeira: `comprimento`, `largura` ou `nao_aplica`, com suporte opcional a ângulo em graus referenciado à geometria física da peça) ou sentido de trama (em tecido: `padrao` ou `rotacionado_90`), além de observações técnicas — bem como marcar elementos auxiliares ou não técnicos como `ignorada`, cadastrar peças lógicas adicionais (mesmo sem vínculo geométrico direto) ou remover peças obsoletas. Todas as alterações refletem imediatamente na visualização 3D sem necessidade de reexportar ou reenviar o arquivo `.glb`.

**Why this priority**: Viabiliza a governança real dos metadados de acabamento e orientação física de veio/trama desacoplada do arquivo CAD, permitindo múltiplas variações e correções ágeis diretamente na tabela de peças.

**Independent Test**: Pode ser testado criando acabamentos válidos nas quatro categorias, vinculando-os a peças de um modelo existente com definição de sentido de veio/trama, editando rótulos e marcando elementos auxiliares como ignorados, e verificando tanto a persistência na tabela quanto o reflexo imediato na visualização e inspeção da peça sem reenvio do `.glb`.

**Acceptance Scenarios**:

1. **Given** que o usuário acessa o catálogo de acabamentos, **When** cadastra um acabamento da categoria `madeira` (com código de lâmina e descrição), um de `laca` (com código de cor e brilho `fosco`, `acetinado` ou `brilho`), um de `pintura_eletrostatica` (com código de cor e textura `lisa` ou `microtexturizada`) e um de `tecido` (com código de tecido), **Then** todos são validados conforme os parâmetros permitidos de sua categoria e disponibilizados para seleção nas peças.
2. **Given** que o usuário edita uma peça na tabela do modelo `MOD-001` e vincula um acabamento de `madeira` definindo `sentido_veio = "comprimento"` e um rótulo personalizado, **When** salva a alteração e visualiza o modelo na tela principal, **Then** a peça passa a exibir o acabamento e a orientação de veio configurados no painel de inspeção e na representação visual, sem exigir novo envio do arquivo `.glb`.
3. **Given** que a captura automática do `.glb` incluiu um nó auxiliar de apoio ou objeto sem relevância técnica, **When** o usuário marca essa peça com status `ignorada`, **Then** ela é ocultada automaticamente da lista operacional padrão e da cena 3D e excluída do cálculo de dimensões globais visíveis por padrão, permanecendo acessível apenas mediante filtro explícito de peças ignoradas.
4. **Given** que um acabamento do catálogo está vinculado a uma ou mais peças de modelos cadastrados, **When** o usuário tenta excluir esse acabamento do catálogo, **Then** o sistema bloqueia a exclusão e informa quantas peças dependem daquele acabamento.

---

### User Story 4 - Atualização de Arquivo `.glb` com Conciliação Não-Destrutiva (Priority: P3)

Quando a equipe de modelagem revisa a geometria de um produto e gera uma nova versão do arquivo `.glb`, o usuário realiza o reenvio do arquivo atualizado para o modelo já cadastrado. O sistema compara os nós geométricos da nova versão com a tabela de peças existente de maneira estritamente não-destrutiva: peças correspondentes preservam integralmente todas as edições manuais anteriores (acabamento, sentido de veio/trama, rótulo de exibição, código externo, visibilidade padrão e observações) e têm apenas suas dimensões derivadas atualizadas; peças inéditas entram em estado `pendente_revisao`; peças antes existentes que não aparecem no novo `.glb` não são apagadas automaticamente, passando ao estado `ausente_no_3d` para decisão explícita do usuário; e peças previamente marcadas como `ignorada` mantêm esse estado caso o nó continue presente. Ao concluir, o sistema exibe um resumo claro da conciliação.

**Why this priority**: Protege o trabalho de curadoria técnica realizado sobre os metadados das peças ao longo da evolução do projeto 3D, evitando retrabalho manual a cada revisão geométrica.

**Independent Test**: Pode ser testado enviando uma segunda versão do `.glb` para um modelo já curado (onde 1 peça foi mantida com acabamento editado, 1 peça foi adicionada, 1 peça foi removida e 1 peça auxiliar havia sido marcada como ignorada) e verificando a preservação dos metadados editados, os novos status atribuídos e o resumo numérico apresentado ao usuário.

**Acceptance Scenarios**:

1. **Given** que o modelo `MOD-001` já possui 4 peças curadas manualmente (incluindo acabamentos vinculados e 1 peça marcada como `ignorada`), **When** o usuário envia um novo `.glb` em que 3 peças existentes permanecem (1 com medidas alteradas), 1 peça foi removida e 2 novas peças foram incluídas, **Then** as peças mantidas preservam seus acabamentos, sentidos de veio e rótulos com as novas dimensões atualizadas, a peça ignorada segue `ignorada`, as 2 inéditas são criadas com status `pendente_revisao` e a removida recebe status `ausente_no_3d`.
2. **Given** que uma conciliação foi executada após atualização do arquivo `.glb`, **When** o processamento termina, **Then** o usuário visualiza um resumo indicando quantas peças foram mantidas, quantas são novas (`pendente_revisao`) e quantas ficaram ausentes no 3D (`ausente_no_3d`).
3. **Given** que uma peça foi sinalizada como `ausente_no_3d` após atualização, **When** o usuário decide removê-la definitivamente ou mantê-la como peça lógica sem vínculo geométrico, **Then** o sistema executa a escolha explícita do usuário sem perda acidental de histórico.

---

### Edge Cases

- **Arquivo inválido, corrompido, vazio ou acima do limite**: Ao tentar cadastrar ou atualizar um modelo com arquivo que não é `.glb` válido, excede o limite de 100 MB, está corrompido ou não possui nenhuma geometria mensurável, o sistema rejeita o envio com mensagem clara e não cria registros parciais nem sobrescreve a versão anterior válida.
- **Código de modelo duplicado**: O cadastro de um novo modelo com `cod_modelo` já existente deve ser bloqueado com orientação clara ao usuário.
- **Nós sem nome ou nomes duplicados no `.glb`**: Quando o arquivo `.glb` contém malhas sem nome explícito ou com nomes repetidos na árvore de cena, o sistema atribui identificadores determinísticos de vínculo sem falhar na captura nem colidir registros na tabela de peças.
- **Hierarquia aninhada e objetos não geométricos**: Quando o `.glb` contém grupos aninhados, câmeras, luzes ou objetos vazios, a captura ignora elementos puramente não geométricos ou permite filtrá-los como `ignorada`, calculando as dimensões das peças geométricas considerando suas transformações reais no modelo.
- **Arquivo sem materiais ou sem metadados embutidos**: Se o `.glb` não possuir materiais definidos nem metadados extras embutidos — ou contiver metadados malformados ou inesperados — o modelo ainda deve ser carregado e renderizado normalmente, aplicando a cor cinza padrão às peças sem definição visual.
- **Ocultação total das peças**: Se o usuário ocultar todas as peças na tela principal, a cena permanece estável sem erro de enquadramento, informa que nenhuma peça está visível e mantém acessível o comando para restaurar todas as peças.
- **Reenvio de arquivo `.glb` idêntico**: Se o usuário enviar exatamente o mesmo arquivo já ativo para o modelo, o sistema não deve duplicar peças nem sobrescrever edições manuais existentes.
- **Indisponibilidade de sistemas externos**: Caso um sistema externo de ficha técnica ou ERP esteja fora do ar ou não configurado, o cadastro, a tabela de peças, o catálogo de acabamentos e a visualização 3D continuam 100% operacionais de forma autônoma.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema DEVE permitir criar, listar, consultar, atualizar e excluir registros de Modelos 3D, exigindo um código de modelo único (`cod_modelo`) e adotando `mm` como unidade canônica padrão de armazenamento das dimensões (com seleção explícita de unidade de exibição `mm`, `cm` ou `m` cujo ajuste altera exclusivamente a formatação visual na interface sem modificar os valores armazenados), além de aceitar nome, descrição e código de produto externo opcional.
- **FR-002**: O sistema DEVE aceitar o envio de arquivo no formato `.glb` de até 100 MB no cadastro ou atualização de um Modelo 3D, validando sua integridade e tamanho antes de persistir o arquivo, mantendo armazenada apenas a versão ativa (substituindo o arquivo anterior após conciliação bem-sucedida) e preservando o controle de versão e a impressão digital de conteúdo.
- **FR-003**: Ao concluir o cadastro ou a vinculação inicial de um `.glb`, o sistema DEVE varrer automaticamente os nós geométricos do arquivo para popular a tabela de peças do modelo com status inicial `pendente_revisao`, vínculo do nó 3D, rótulo inicial e dimensões calculadas (largura, altura e profundidade) na unidade canônica `mm`.
- **FR-004**: O sistema DEVE permitir criar, listar, filtrar, consultar, editar e excluir registros na tabela de peças de um modelo, contemplando rótulo de exibição, vínculo opcional com nó geométrico 3D, código de peça externo opcional, status na conciliação (promovendo automaticamente `pendente_revisao` para `ativa` ao salvar edição/acabamento ou por aprovação explícita), visibilidade padrão, acabamento associado, orientação de veio/trama, dimensões e observações técnicas.
- **FR-005**: O sistema DEVE permitir marcar elementos auxiliares ou não técnicos com status `ignorada`, ocultando-os por padrão da lista operacional e da cena 3D e excluindo-os das dimensões globais visíveis — permitindo exibi-los novamente apenas via filtro explícito de peças ignoradas — e preservando essa decisão em atualizações futuras do arquivo `.glb`.
- **FR-006**: Ao substituir o arquivo `.glb` de um modelo existente, o sistema DEVE executar conciliação não-destrutiva da tabela de peças: preservando edições manuais de peças correspondentes (atualizando apenas medidas e vínculo geométrico), inserindo nós inéditos como `pendente_revisao`, preservando nós marcados como `ignorada` e sinalizando peças ausentes como `ausente_no_3d`, exibindo ao final um resumo da conciliação.
- **FR-007**: O sistema DEVE oferecer gestão completa (criação, listagem, consulta, edição e exclusão) de um catálogo padronizado de acabamentos contemplando exatamente as quatro categorias de domínio e seus atributos específicos:
  - `madeira`: código do material/lâmina, descrição e parâmetros visuais de cor/aparência;
  - `laca`: código de cor, descrição e acabamento de brilho (`fosco`, `acetinado` ou `brilho`);
  - `pintura_eletrostatica`: código de cor, descrição e textura (`lisa` ou `microtexturizada`);
  - `tecido`: código de tecido, descrição e parâmetros visuais de cor/aparência.
- **FR-008**: O sistema DEVE permitir associar um acabamento do catálogo a qualquer peça da tabela, registrando para `madeira` o `sentido_veio` referenciado à geometria física da peça (`comprimento`, `largura` ou `nao_aplica`, com suporte opcional a ângulo em graus) e para `tecido` o `sentido_trama` (`padrao` ou `rotacionado_90`), refletindo tais escolhas na visualização sem exigir reexportação ou reenvio do arquivo `.glb`.
- **FR-009**: O sistema DEVE impedir a exclusão de um acabamento do catálogo enquanto houver peças vinculadas a ele, informando claramente a quantidade de vínculos ativos.
- **FR-010**: Qualquer peça que não possua acabamento do catálogo associado nem material definido no arquivo `.glb` DEVE ser exibida e renderizada na cena 3D com uma cor cinza padrão consistente.
- **FR-011**: A tela principal DEVE disponibilizar seleção de modelos cadastrados e um visualizador 3D interativo com controles de rotação orbital, zoom, deslocamento lateral (pan), reajuste automático de enquadramento e representação visual leve dos acabamentos e da orientação de veio/trama aplicados às peças.
- **FR-012**: A tela principal DEVE sincronizar bidirecionalmente a cena 3D e a lista/tabela de peças: clicar em uma peça na cena 3D ou na lista destaca a peça correspondente em ambos os painéis e exibe suas informações detalhadas (nome de exibição, medidas de largura/altura/profundidade com unidade, acabamento, sentido de veio/trama quando aplicável, status, visibilidade e código externo opcional).
- **FR-013**: A tela principal DEVE exibir continuamente as dimensões calculadas da peça selecionada e as dimensões globais do conjunto de peças atualmente visíveis na cena (excluindo peças ocultas e peças com status `ignorada` não filtradas), exibindo os valores na unidade selecionada pelo usuário (`mm` por padrão, com conversão puramente visual para `cm` ou `m` na interface sem alterar os valores persistidos).
- **FR-014**: A tela principal DEVE inicializar a visibilidade de cada peça conforme a sua `visibilidade padrão` cadastrada e oferecer ações instantâneas e temporárias de sessão na cena 3D — ocultar ou exibir peças individualmente, isolar uma peça selecionada e restaurar todas as peças — sem recarregar o arquivo `.glb` e sem sobrescrever a `visibilidade padrão` persistida na tabela de peças (cuja alteração permanente ocorre apenas na edição da peça).
- **FR-015**: O sistema DEVE tratar quaisquer metadados embutidos no `.glb` como opcionais e tolerantes a falhas (ausência ou inconsistência não podem quebrar carregamento ou renderização) e operar de forma totalmente autônoma mesmo quando sistemas externos de ficha técnica ou ERP estiverem indisponíveis.
- **FR-016**: Todas as operações de criação, atualização e remoção de modelos, peças e acabamentos DEVEM validar estritamente seus contratos de dados e retornar mensagens de erro claras e acionáveis quando houver violação de regra ou entrada inválida.

### Key Entities *(include if feature involves data)*

- **Modelo 3D**: Representa o produto ou conjunto cadastrado para visualização. Possui código único de modelo (`cod_modelo`), nome, descrição, código de produto externo opcional, unidade de exibição configurável (`mm`, `cm`, `m`, sendo `mm` a unidade canônica padrão de armazenamento), referência ao arquivo `.glb` ativo (máx. 100 MB, retenção exclusiva da versão ativa), versão/identificador de conteúdo e datas de criação e atualização. Relaciona-se com zero ou mais **Peças 3D**.
- **Peça 3D**: Representa cada componente capturado do modelo ou registrado logicamente na tabela do modelo. Possui vínculo com o **Modelo 3D**, identificador do nó geométrico correspondente (`node_name_3d`, opcional para peças lógicas), rótulo de exibição, código de peça externo opcional, dimensões calculadas (largura, altura e profundidade), indicação de presença de material próprio no arquivo original, visibilidade padrão, status de conciliação (`ativa`, `pendente_revisao`, `ausente_no_3d`, `ignorada`) e observações técnicas. Pode associar-se a um **Acabamento** por meio dos **Atributos de Acabamento da Peça**.
- **Acabamento (Catálogo)**: Representa uma especificação padronizada reutilizável entre peças e modelos. Possui código único de acabamento, nome/descrição, categoria (`madeira`, `laca`, `pintura_eletrostatica` ou `tecido`), cor/aparência representativa e atributos específicos da categoria (como brilho para laca ou textura para pintura eletrostática).
- **Atributos de Acabamento da Peça**: Representa o vínculo de apresentação visual aplicado a uma **Peça 3D** específica com um **Acabamento** do catálogo, armazenando parâmetros dependentes da geometria da peça, como `sentido_veio` (`comprimento`, `largura`, `nao_aplica`) e ângulo opcional em graus para madeira, ou `sentido_trama` (`padrao`, `rotacionado_90`) para tecido.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Um usuário consegue cadastrar um novo modelo 3D com código único e arquivo `.glb` e visualizar a tabela completa de peças extraídas com suas medidas em menos de 1 minuto para arquivos típicos de até 200 peças.
- **SC-002**: 100% das peças geométricas nomeadas presentes em um `.glb` válido são capturadas na tabela do modelo no momento do cadastro, e 100% das peças sem material definido nem acabamento vinculado são exibidas com a cor cinza padrão na primeira renderização.
- **SC-003**: Ao selecionar qualquer peça na cena 3D ou na lista lateral da tela principal, o destaque bidirecional e a exibição completa de medidas e propriedades ocorrem em menos de 0,5 segundo, sem perda de fluidez na navegação 3D.
- **SC-004**: Alternar a visibilidade de peças (ocultar, exibir, isolar ou restaurar todas) atualiza a cena 3D e recalcula as dimensões globais do conjunto visível instantaneamente em menos de 0,3 segundo, sem novo download ou recarregamento do arquivo 3D.
- **SC-005**: Em 100% das atualizações de arquivo `.glb` para modelos existentes, nenhuma edição manual prévia de acabamento, sentido de veio/trama, rótulo ou status `ignorada` de peças mantidas é sobrescrita ou perdida, e todas as peças removidas são preservadas para revisão com status `ausente_no_3d`.
- **SC-006**: Alterar o acabamento ou o sentido de veio/trama de uma peça na tabela atualiza a visualização do modelo em menos de 5 segundos após salvar, sem exigir nenhuma reexportação no programa de modelagem CAD nem reenvio do `.glb`.
- **SC-007**: 95% dos usuários conseguem localizar uma peça específica, consultar suas dimensões exatas e ocultá-la ou isolá-la na tela principal na primeira tentativa sem consultar documentação externa.

## Assumptions

- **Escopo de acesso na versão inicial**: A ferramenta destina-se ao uso operacional interno por uma equipe única; controle granular de permissões por usuário (autenticação e papéis avançados) fica fora do escopo inicial, salvo decisão posterior.
- **Fronteira com sistemas externos**: Regras comerciais, preços, estoque, lista oficial de produção (BOM) e integração ativa com ERP permanecem fora desta ferramenta, limitando-se o vínculo a códigos externos leves opcionais para futura correlação.
- **Edição geométrica fora da ferramenta**: A criação e alteração geométrica das malhas continuam ocorrendo em ferramentas de modelagem CAD externas; esta ferramenta não edita geometria nem exporta novos arquivos `.glb`.
- **Unidade padrão canônica**: `mm` é a unidade canônica padrão de armazenamento para modelos e dimensões capturadas; quando o usuário alterna a unidade (`mm`, `cm` ou `m`), apenas a apresentação visual convertida na interface é alterada, sem modificar as medidas persistidas.
- **Ambiente de visualização**: Os usuários operarão a tela principal a partir de navegadores desktop modernos com suporte padrão a gráficos 3D interativos.
- **Diretrizes técnicas**: As decisões de pilha tecnológica já indicadas pelo solicitante e consolidadas na constituição do projeto serão detalhadas na etapa de planejamento técnico.
