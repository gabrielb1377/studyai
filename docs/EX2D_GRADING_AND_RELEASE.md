# EX-2D — Correção Automática/Assistida e Liberação Controlada (`ex2d`)

> Checkpoint **EX-2D** da trilha **EX-2 — Aplicação, segurança, monitoramento e resultados**.

## 1. Arquitetura Reaproveitada
- **Correção determinística (`evaluateDeterministically`)**: reutilizada integralmente da EX-1D ([deterministicGrader.ts](../src/features/exam-studio/ai/deterministicGrader.ts)) via adaptador `toSyntheticAnswer` ([contracts.ts](../src/features/exam-studio/grading/contracts.ts)), sem duplicar regras dos 8 formatos objetivos.
- **Correção assistida por IA (`executeAssistedGrading` + `withAIQuota` + `UntrustedDataBoundary`)**: reutilizada integralmente da EX-1D ([ExamAIExecutor.ts](../src/server/exam-studio/ai/ExamAIExecutor.ts) e [ExamAIOperations.ts](../src/server/exam-studio/ai/ExamAIOperations.ts)) na rota `/api/exam-studio/applications/[id]/attempts/[attemptId]/grade-assist`. A resposta discursiva/código escrita pelo aluno entra estritamente dentro de `<UNTRUSTED_MATERIAL_DATA>`.

## 2. Persistência e Migration `0011`
- `migrations/0011_ex2d_grading_and_release.sql` (sincronizada em `src/server/database/schema.sql` e exigida em `postgresHealth()`):
  - Colunas em `exam_studio_application_attempts`: `grading_status` (`pending | partial | graded | released`), `total_score`, `max_total_score`, `released_at`, `released_by`, com constraint `total_score <= max_total_score`.
  - Tabela `exam_studio_attempt_grades`: notas por questão (`auto_score`, `ai_suggested_score`, `final_score`, `max_score`, `grading_source`, `feedback`, `ai_rationale`, `reviewed_by`, `reviewed_at`).
  - **Preservação**: as respostas originais submetidas pelo participante em `answers` e as trilhas append-only da EX-2C (`exam_studio_integrity_events` / `exam_studio_integrity_reviews`) não são alteradas.
- Rollback exclusivo para ambiente descartável: `migrations/0011_ex2d_grading_and_release.rollback.sql`.

## 3. Política de Liberação (`resultRelease`) e Zero Vazamento
- **Antes da liberação**: `GET /api/exam-studio/applications/[id]/attempts/[attemptId]/result` retorna `released: false`, `totalScore: null`, `items: []` — zero gabarito, resposta esperada, rubrica ou explicação.
- **`immediate`**: libera automaticamente apenas quando todas as questões da tentativa possuem `final_score` (se houver discursiva/programação/rubrica pendente, aguarda revisão do organizador).
- **`after_close`**: libera quando a janela da aplicação encerra (`closed`/`archived` ou `closesAt <= serverNow`) e a correção está completa.
- **`manual`**: libera apenas após ação explícita do organizador em `POST /api/exam-studio/applications/[id]/grading/release` (individual ou em lote).
- **`invalidated` (EX-2C)**: tentativa invalidada por revisão humana exibe banner explícito de invalidação ao participante (`invalidated: true`, `released: false`, `totalScore: null`), nunca apresentando nota como válida.
- **`answerKeyVisibility`**: `never` nunca expõe gabarito/explicação; `after_close` e `manual` só expõem após a liberação da nota e conforme sua condição própria.

## 4. Limitações Conhecidas
- Correção assistida por IA depende de provedor configurado e quota ativa; na ausência de provedor, o organizador registra notas e feedback manualmente sem bloqueio.
- Dashboard analítico do organizador e rankings gerais pertencem exclusivamente aos próximos checkpoints (**EX-2E/F**).
