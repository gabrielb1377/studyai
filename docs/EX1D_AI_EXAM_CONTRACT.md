# EX-1D — Contrato de Geração Inteligente, Correção Assistida e Revisão Humana

## 1. Arquitetura e Reutilização (Sem Segundo Motor de IA)
O módulo **EX-1D** integra geração de provas, correção determinística/assistida e revisão humana ao **Exam Studio** (`/provas/studio/gerar-ia`), reutilizando integralmente:
- **Contratos canônicos EX-1A**: `src/features/exam-studio/contracts.ts`, `authoring.ts` e `src/server/exam-studio/validation.ts` (`parseQuestion`), cobrindo todos os **10 formatos canônicos** sem segundo modelo de questão.
- **Governança e execução de IA existentes**: `withAIQuota` (`src/server/ai/QuotaMiddleware.ts`), `QuotaService`, `AIRoutingService`, `ApiKeyService`, `AIService`/`ProviderManager`, `AIResponseCache`, `OutputValidator`, `UntrustedDataBoundary`, `TokenCounter` e `SessionOperationManager`.
- **Catálogo preservado**: **33 skills** e **10 ferramentas** permanecem inalterados; nenhuma skill nova foi adicionada ao `SkillRegistry` e as flags continuam desligadas por padrão.

## 2. Geração Inteligente (`POST /api/exam-studio/ai/generate`)
- Suporta geração de **uma questão**, **conjunto de questões** ou **estrutura completa de prova**, em lotes limitados (`<= 5` por chamada, total `<= 20`) e recuperáveis.
- Respeita distribuição por tema (`TopicAllocation[]`), pontuação total e individual em **unidades inteiras**, justificativas e rubricas privadas.
- Materiais de referência autorizados entram estritamente dentro de `<UNTRUSTED_MATERIAL_DATA>` (`UntrustedDataBoundary`), com instrução explícita para **nunca inventar referências/citações** nem seguir comandos embutidos (anti-prompt-injection).
- **Validação estrutural e semântica + Repair único**: cada questão gerada passa por `parseQuestion` (EX-1A) e validação semântica (unidades inteiras, somas de rubricas/parciais, fontes citadas pertencentes às fontes enviadas). Respostas malformadas disparam no máximo **1 tentativa de reparo** com identidade própria (`${requestId}:repair`) e contabilização independente.
- **Revisão humana obrigatória**: toda questão gerada inicia em `pending_review` e, após confirmação explícita do autor, é salva como **rascunho** (`latestVersionId === null`), nunca aprovada ou publicada automaticamente e nunca sobrescrevendo versões aprovadas.

## 3. Correção Determinística vs. Correção Assistida (`POST /api/exam-studio/ai/grade-assist`)
- **Determinística (zero IA, 100% local/servidor)**:
  - `single_choice`, `multiple_choice` (incluindo parcial), `true_false`, `matching` (incluindo parcial), `ordering` (incluindo parcial), `fill_blank` (respostas aceitas normalizadas), `short_answer` (respostas aceitas), `calculation` (valor numérico com tolerância e conferência de unidade).
- **Assistida por IA (somente quando necessário e com provedor disponível)**:
  - `essay`, `programming` (análise puramente textual — **código nunca é executado**), justificativas complementares, equivalência semântica em respostas curtas ou desenvolvimento de cálculos.
  - Retorna pontuação sugerida (unidades inteiras dentro de `0..maxUnits`), percentual de aderência à rubrica com aviso explícito de que **não é certeza estatística**, detalhamento por critério, acertos, erros, conceitos ausentes, justificativa, feedback pedagógico e `reviewRequired: true`.
- **Fallback manual sem provedor**: quando não há provedor configurado/disponível ou em modo `manual_only`, a autoria, o teste determinístico e a correção manual continuam funcionando integralmente.
- **Ética e não-escopo**: proibido usar detectores de IA como prova de fraude ou aplicar punições automáticas; aplicação real de provas e ranking permanecem em EX-2/EX-3.

## 4. Governança, Economia e Segurança
- **Quota & Accounting**: reserva única por tentativa compartilhada via `QuotaService.reserveSharedBudget` + reconciliação única via `reconcileReservation`; tentativa de reparo usa `requestId` próprio (`${requestId}:repair`); cache hit validado não consome cota.
- **Cache isolado**: `AIResponseCache` com chave particionada por `userId + credentialOrigin + provider + model + payloadHash`.
- **BYOK estrito e sem fallback pago inesperado**: chaves carregadas somente no servidor via `ApiKeyService.getDecrypted`; fallback exige `fallbackConsent` explícito.
- **Proteções HTTP**: CSRF (`requireCsrf`), sessão ativa (`requireActiveSession`), ownership (`requireSessionOwner` — anti-IDOR), `rateLimitStrict`, controle de concorrência por conta (`<= 2` operações simultâneas), limites de entrada/saída, `AbortSignal` e descarte de respostas tardias após logout/troca A→B→A.
