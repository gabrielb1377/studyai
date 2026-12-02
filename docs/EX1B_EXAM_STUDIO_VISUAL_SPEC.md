# Especificação Visual e de Interação — EX-1B (Exam Studio Frontend)

> **Status**: Preparação visual (Checkpoint 2). **Nenhuma implementação de código iniciada.**
> **Coordenação**: aguarda o SHA dos contratos compartilhados da frente **EX-1A** (Codex). A futura worktree de implementação será `D:\studyai-ex1-frontend`, criada sobre a base homologada contendo os contratos de EX-1A.
> **Restrições**: R$ 0 adicional; sem alterações em backend/contratos; sem novos motores de exportação, IA, OCR ou armazenamento; flags `skills.enabled` e `tools.enabled` permanecem desligadas por padrão.

---

## 1. Diretriz Visual, Tokens e Acessibilidade

A interface do Exam Studio segue estritamente a diretriz **Clean & Functional** (anti-AI Slop consolidada na MM-2C) e as skills globais consultadas em modo somente leitura (`ui-visual-qa`, `ui-microinteractions`, `motion-accessibility`):

- **Hierarquia limpa**: substituir grids de cards por **listas lineares, tabelas compactas, barras de ação enxutas e painéis divididos** (`border`, sem cards aninhados, sem gradientes decorativos, sem sombras flutuantes no corpo principal).
- **Densidade de badges**: no máximo **1 a 2 badges neutros por linha** (ex.: tipo de questão e status `Rascunho` / `Publicada`). Evitar chips coloridos excessivos.
- **Tokens obrigatórios** ([src/styles/globals.css](../src/styles/globals.css)):
  - Superfícies: `--background`, `--card`, `--muted`, `--secondary`, `--accent`, `--sidebar`.
  - Tipografia e bordas: `--foreground`, `--card-foreground`, `--muted-foreground`, `--primary`, `--primary-foreground`, `--destructive`, `--border`, `--input`, `--ring`.
  - Estados semânticos: `--info-*`, `--success-*`, `--warning-*`, `--error-*`.
  - Suporte integral aos três temas: `light`, `.dark` e `.amoled` (contraste mínimo `>= 4,5:1` em texto normal e `>= 3:1` em controles/bordas).
- **Microinterações e movimento (`ui-microinteractions` + `motion-accessibility`)**:
  - Animar apenas propriedades de compositor (`opacity`, `transform`), utilizando `--motion-fast` (`140ms`), `--motion-normal` (`220ms`) e `--ease-out`.
  - Sob `@media (prefers-reduced-motion: reduce)`: transições instantâneas ou crossfade `<= 150ms`, preservando indicadores claros de estado (`Salvando…`, `Salvo`, conflito de revisão).
  - Foco visível (`:focus-visible` com `--ring`) em todos os controles; anúncios assíncronos via `role="status"` / `aria-live="polite"` e erros via `role="alert"`.
- **Responsividade obrigatória**: `320, 360, 390, 768, 1024, 1280 e 1440 px`, com **0 overflow horizontal** (`scrollWidth <= clientWidth`). Em `< 1024 px`, o layout dividido colapsa para abas (`Questões` | `Editor` | `Prévia`), reutilizando o padrão de `StudioEditor.tsx`.

---

## 2. Arquitetura de Telas e Fluxos (11 Módulos de EX-1B)

### 2.1 Lista de Provas
- **Layout**: `PageHeading` com ação primária única (`Nova prova`) + ação secundária (`Importar prova`), seguida por barra de filtros inline (busca por título, disciplina, status `Todas / Rascunho / Publicada / Arquivada` e ordenação) e **lista tabular limpa** (sem grid de cards).
- **Colunas/linhas**: título, disciplina/tema, contagem de questões e pontuação total (ex.: `12 questões · 10,0 pts`), status discreto, última atualização e menu contextual (`Editar`, `Duplicar`, `Prévia`, `Exportar`, `Arquivar`).
- **Mobile (`320–768 px`)**: linhas empilhadas com separador `border-b`, título + metadados em 2 linhas e menu de ações acessível por teclado.
- **Estados**: `Skeleton` tabular no carregamento, `EmptyState` com 2 caminhos diretos (`Criar manualmente` ou `Importar / Gerar com IA`), banner `role="alert"` em erro com ação `Tentar novamente`.

### 2.2 Banco de Questões
- **Layout**: acessível como aba principal do Exam Studio (`Provas` | `Banco de questões`) e também como gaveta/diálogo de seleção dentro do editor de prova.
- **Filtros**: busca textual, tema/disciplina, tipo de questão, dificuldade (`Fácil`, `Média`, `Difícil`), origem (`Manual`, `Material/OCR`, `IA`) e status de revisão.
- **Apresentação**: lista compacta com checkbox para seleção em lote (`Adicionar à prova`, `Etiquetar`, `Excluir` com confirmação explícita), prévia de 2 linhas do enunciado, tipo, dificuldade e pontuação padrão.
- **Reuso**: integra resultados extraídos por `ExamQuestionCatalog.ts` e `detectExercises` como fonte importável para o banco persistido pelos contratos EX-1A.

### 2.3 Editor Visual
- **Estrutura desktop (`>= 1024 px`)**: shell de 2 colunas + painel auxiliar sob demanda (seguindo `StudioEditor.tsx`, mas ainda mais limpo):
  - **Barra superior fixa do editor**: botão voltar (`Provas`), título editável inline, indicador de soma de pontos (`10,0 pts`), status de salvamento (`Salvo` / `Salvando…` / `Conflito de revisão`), alternador `Editar | Prévia` e menu `Mais` (`Histórico`, `Exportar`, `Publicar`).
  - **Coluna esquerda (`16–18 rem`)**: lista numerada de questões da prova + ações rápidas (`+ Questão`, `Do banco`, `Importar/OCR`, `Gerar com IA`).
  - **Área central (`minmax(0, 1fr)`)**: editor focado na questão selecionada, sem distrações ou painéis empilhados.
- **Estrutura mobile (`< 1024 px`)**: abas horizontais `Lista` | `Editor` | `Prévia` no topo da área útil, preservando rascunho em edição sem perda de foco.
- **Proteções**: `useUpdateGuard` ativo durante edição não salva; proteção contra troca de sessão (`SessionOperationManager`) e conflito de revisão otimista (`revision`, seguindo `StudioStorage` / `FeedbackStore`).

### 2.4 Organização e Reordenação de Questões
- **Reordenação acessível (mouse + teclado)**:
  - Drag-and-drop opcional com alça discreta (`GripVertical`), acompanhado **obrigatoriamente** de controles de teclado (`Subir`, `Descer`, atalhos `Alt+ArrowUp` / `Alt+ArrowDown`) e anúncio `aria-live="polite"` (`"Questão 3 movida para posição 2"`).
  - Ações por item em menu compacto: `Duplicar`, `Mover para posição…`, `Salvar no banco`, `Remover da prova`.
- **Agrupamento opcional por seção/tema**: cabeçalhos leves de seção (sem cards aninhados) exibindo subtotal de questões e pontos por tema.

### 2.5 Edição por Tipo de Questão
Formulário estruturado e adaptativo ao tipo selecionado no contrato EX-1A (sempre usando `MarkdownRenderer` para prévia de fórmulas KaTeX e fluxogramas seguros, além de suporte opcional a anexos de mídia `image`/`audio`/`video` da conta com texto alternativo e verificação de hash):
- **Escolha única (`single_choice`)**: enunciado (Markdown/KaTeX), lista de alternativas com rádio semântico para marcar a correta, botão `+ Alternativa` / remover e campo de feedback/justificativa do gabarito.
- **Múltiplas alternativas corretas (`multiple_choice`)**: lista de alternativas com checkboxes semânticos permitindo marcar duas ou mais corretas e distribuição de peso/pontuação parcial entre as alternativas.
- **Verdadeiro ou Falso (`true_false`)**: enunciado + seleção binária clara (`Verdadeiro` / `Falso`).
- **Associação / Correspondência (`matching`)**: duas colunas pareadas (`esquerda` ↔ `direita`) editáveis inline com associação explícita por item e pontuação por par.
- **Ordenação (`ordering`)**: lista ordenada de itens com controles de subida/descida por teclado (`Alt+ArrowUp`/`Alt+ArrowDown`) para definir a sequência correta e pontuação por posição.
- **Preenchimento de lacunas (`fill_blank`)**: enunciado com marcadores de lacuna e lista correspondente de lacunas (`blanks`) com respostas aceitas e pontuação por lacuna.
- **Resposta curta (`short_answer`)**: enunciado, dica opcional (`hint`) e respostas de referência aceitas.
- **Discursiva / Redação (`essay`)**: enunciado, dica opcional (`hint`), resposta esperada de referência e seção direta de **rubrica de correção obrigatória** (§2.6).
- **Cálculo (`calculation`)**: enunciado com suporte KaTeX, unidade esperada (`unit`), valor numérico de referência e **tolerância absoluta** finita e não negativa.
- **Programação (`programming`)**: enunciado, linguagem-alvo (`language`), critérios/casos de referência e **rubrica obrigatória** (§2.6).
- **Justificativa complementar (`justificationPrompt`)**: bloco opcional em qualquer tipo de questão com enunciado próprio visível ao participante e critérios privados de correção na rubrica (cuja soma é descontada do total `maxUnits` da questão antes da parcela principal).
- **Metadados da questão (linha compacta)**: título, disciplina, tópicos/tags, estilo (`ENEM`, `Vestibular/Faculdade`, `Concurso`, `Personalizado`), dificuldade (`Fácil / Média / Difícil`) e pontuação (`maxUnits`).

### 2.6 Configuração de Pontos e Rubricas
- **Pontos individuais (`maxUnits`) e pontuação parcial**: input numérico acessível por questão (exibição legível em pontos/unidades inteiras) com ação utilitária na barra da lista: `Distribuir igualmente`, além de alocações parciais por alternativa, par, posição ou lacuna somando exatamente a parcela principal.
- **Soma em tempo real**: exibida na barra superior do editor (`Total: 10,0 pts`) com alerta discreto (`--warning-*`) caso exista questão sem pontuação, com alocação inconsistente ou sem gabarito/rubrica definida antes da aprovação/publicação.
- **Editor de rubricas (discursivas, programação e justificativa complementar)**:
  - Tabela enxuta de critérios: `Critério`, `Descrição esperada`, `Peso / Unidades` (soma validada contra o teto da parcela correspondente; obrigatória em `essay` e `programming`, e descontada do total quando houver justificativa complementar).
  - Configuração do **percentual de adequação ao gabarito** (faixas de referência, ex.: parcial/integral) e opção de **correção assistida por IA** com aviso explícito de que o resultado sugerido exige revisão/confirmação humana.

### 2.7 Importação e Revisão OCR
- **Modal/fluxo guiado em 3 passos lineares**:
  1. **Origem**: upload de PDF, Word (`.docx`), Docs/formulários compatíveis ou imagem/câmera (reutilizando `OCRService.ts` e `ExtractionPipeline.ts` com barra `Progress` e botão `Cancelar`).
  2. **Revisão e mapeamento**: lista editável das questões detectadas com destaque discreto (`--warning-surface`) apenas para itens com baixa confiança de OCR, alternativas incompletas ou gabarito ausente. Permite corrigir texto, trocar tipo, mesclar/dividir questões ou descartar antes de importar.
  3. **Destino**: adicionar à prova atual e/ou salvar no Banco de Questões, com resumo numérico (`X questões prontas · Y com revisão pendente`).

### 2.8 Geração Assistida por IA
- **Painel lateral ou diálogo limpo** (reutilizando o padrão de `StudioAIPanel.tsx` + `CoursePlanDialog.tsx`):
  - **Parâmetros**: seleção de materiais/estudos (chunks reais da conta) ou tema livre, quantidade de questões por tema, tipos desejados, dificuldade e pontuação padrão.
  - **Transparência de custo/cota**: exibe provedor/credencial (BYOK, local ou cota compartilhada) sem forçar compra/upgrade e respeitando `withAIQuota` + `QuotaService`.
  - **Prévia obrigatória antes de aplicar**: questões geradas aparecem em área de revisão com checkboxes individuais (`Aplicar selecionadas`, `Regenerar item`, `Descartar`), mantendo cancelamento (`AbortController`) e descarte seguro em troca de sessão (`SessionOperationManager`).

### 2.9 Prévia do Participante
- **Objetivo**: renderizar exatamente o que o estudante verá na futura aplicação (`EX-2`), **omitindo completamente** gabarito, justificativas, rubricas e controles de autoria.
- **Interface**:
  - Faixa informativa discreta no topo (`Modo prévia do participante — respostas não são salvas`), seletor de viewport (`Desktop` / `Mobile`) e indicador de questão (`Questão 2 de 10 · 1,5 pt`).
  - Navegação linear (`Anterior` / `Próxima`) + índice compacto clicável + alternador opcional `Mostrar gabarito de conferência` (desligado por padrão e rotulado como visão do autor).

### 2.10 Histórico de Versões
- **Apresentação**: gaveta lateral ou aba dedicada (`Histórico`) com lista cronológica limpa: número da revisão (`v4`, `v3`…), data/hora (`Intl.DateTimeFormat("pt-BR")`), resumo automático da mudança (ex.: `+2 questões · total 10,0 pts`) e status (`Rascunho` / `Publicada`).
- **Comparação e restauração**: ao selecionar uma versão anterior, exibe resumo comparativo (questões adicionadas/removidas/alteradas e variação de pontos) e botão `Restaurar como nova revisão` com `Dialog` de confirmação explícita — nunca sobrescreve silenciosamente revisões mais recentes.

### 2.11 Exportação e Publicação
- **Exportação** (reutilizando `src/features/academy/studio/export/pdf.ts` — sem criar segundo motor):
  - Opções claras via checkboxes: `Caderno de prova (sem gabarito)`, `Gabarito e justificativas (separado)` e `Rubricas discursivas`.
  - Configurações básicas: incluir cabeçalho (instituição/disciplina/data/nome do aluno), numeração de páginas e opção de salvar cópia na Biblioteca.
- **Publicação**:
  - Checklist automático pré-publicação (título preenchido, `>= 1` questão, todas as objetivas com alternativa correta, discursivas com rubrica ou gabarito de referência, soma de pontos > 0).
  - Transição explícita `Rascunho` → `Publicada` com confirmação, deixando o artefato pronto para consumo pela etapa futura `EX-2` (aplicação/fiscalização) e `EX-3` (multiplayer).

---

## 3. Componentes e Serviços Reutilizáveis (Inventário Real)

| Categoria | Arquivos existentes em `D:/studyai` a reutilizar |
|---|---|
| **Primitivos UI** | `src/components/ui/{button,input,textarea,select,tabs,dialog,dropdown-menu,badge,progress,scroll-area,skeleton,tooltip,feedback}.tsx` |
| **Shell e estados** | `src/components/{page-heading,empty-state,route-states}.tsx`, `AppShell` (`useUpdateGuard` em `src/features/platform/UpdateSafety.ts`) |
| **Padrões de layout** | `src/features/academy/studio/StudioEditor.tsx` (barra fixa + split desktop + tabs mobile), `src/features/feedback/FeedbackWorkspace.tsx` (navegação plana + lista/detalhe + guarda de sessão) |
| **Renderização rica** | `src/features/tutor/MarkdownRenderer.tsx` (KaTeX + GFM + bloqueio de imagem externa), `src/features/diagrams/components/FlowchartPreview.tsx` |
| **Provas, OCR e extração** | `src/features/exam/{ExamQuestionCatalog,ExamService}.ts`, `src/features/ocr/exercise-review.ts`, `src/features/extraction/{OCRService,ExtractionPipeline,ContentStorage}.ts`, `src/features/retrieval/ChunkStorage.ts` |
| **Exportação e revisão** | `src/features/academy/studio/export/pdf.ts`, `src/features/academy/studio/storage.ts` (padrão de controle otimista de revisão) |
| **Sessão e segurança** | `SessionOperationManager`, `AuthClient`, `useAuth`, `StorageManager` |

---

## 4. Coordenação com EX-1A (Codex), Riscos e Dependências

- **Ponto de sincronização obrigatório**: **EX-1B não deve iniciar implementação** antes de receber do Codex o **SHA homologado dos contratos compartilhados de EX-1A** (tipos de prova, tipos de questão, rubrica, revisão/versão, payloads de importação/IA/correção assistida e endpoints HTTP).
- **Futura worktree de implementação**: `D:\studyai-ex1-frontend`, criada a partir da base que já contenha os contratos homologados de EX-1A.
- **Riscos mapeados para mitigação em EX-1B**:
  1. **Vazamento de gabarito na Prévia**: separar rigorosamente os DTOs de autoria e visualização do participante conforme contratos EX-1A; nunca depender apenas de CSS para ocultar gabarito quando houver dados remotos.
  2. **Conflito de edição em múltiplas abas**: respeitar `revision` do contrato EX-1A e bloquear gravação silenciosa em estado obsoleto, com recuperação clara na UI.
  3. **Troca de sessão A→B durante geração IA ou OCR**: vincular todas as requisições e jobs locais ao `SessionOperationManager` e abortar/descartar respostas tardias.
  4. **Sobrecarga visual em telas pequenas (`320–390 px`)**: validar todas as 11 visões em Chromium real nos 7 viewports e 3 temas (`ui-visual-qa`), com `retries=0`.
