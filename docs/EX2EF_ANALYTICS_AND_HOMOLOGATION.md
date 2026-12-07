# EX-2E / EX-2F — Dashboard Analítico do Organizador, Ranking e Homologação Integrada EX-2

> Checkpoints finais da trilha **EX-2 — Aplicação, segurança, monitoramento e resultados**.

## 1. Camada Analítica e Ranking (`ExamAnalyticsStore` + `analytics/contracts.ts`)

- **Endpoint autenticado**: `GET /api/exam-studio/applications/[id]/analytics` (`Cache-Control: private, no-store`), com verificação de sessão ativa (`requireActiveSession`), propriedade da sessão (`requireSessionOwner`), rate limiting (`rateLimitStrict`) e isolamento estrito de organizador (`404` para contas ou participantes alheios).
- **Schema preservado**: reutiliza diretamente as **51 tabelas** homologadas até a migration `0011` (`exam_studio_applications`, `exam_studio_application_invites`, `exam_studio_application_participants`, `exam_studio_application_attempts`, `exam_studio_integrity_reviews`, `exam_studio_attempt_grades`, `exam_studio_exam_versions` e `exam_studio_question_versions`), sem alteração de banco nem chamadas pagas externas (custo adicional R$ 0/mês).
- **Funil da aplicação**: convites totais/ativos, participantes autorizados/recusados/revogados, tentativas iniciadas, em andamento, enviadas, expiradas, pendentes de correção, corrigidas válidas, liberadas e invalidadas (EX-2C).
- **Métricas de desempenho (`computePerformanceStats`)**: calculadas exclusivamente sobre tentativas válidas corrigidas (`status` fora de `in_progress`/`invalidated`, `gradingStatus` em `graded`/`released`), entregando média, mediana, menor/maior nota, percentuais equivalentes e distribuição por faixas (`<50%`, `50%–69%`, `70%–89%`, `90%–100%`), protegidas contra divisão por zero ou `NaN` quando não há tentativas válidas.
- **Desempenho por questão (`computeQuestionAnalytics`)**: taxa média de aproveitamento (`accuracyRate`), taxa de erro (`missRate`), média de pontos e contagem de notas máximas por questão em ordem da prova ou ordenação pelas mais erradas.
- **Ranking determinístico (`rankValidAttempts`)**:
  1. `totalScore DESC`
  2. Menor duração entre `startedAt` e `submittedAt ?? finalizedAt` (`ASC`)
  3. Conclusão/envio mais cedo (`ASC`)
  4. `attemptNumber ASC` e `attemptId` (desempate total determinístico)
  - Tentativas `invalidated` (EX-2C), `in_progress`, `pending` ou `partial` permanecem fora do ranking válido; tentativas invalidadas são listadas separadamente com a justificativa mais recente de revisão humana.

## 2. Interface e Privacidade na Visão do Participante

- **Painel do organizador (`OrganizerAnalytics.tsx`)**: integrado em `ExamApplicationDetailWorkspace.tsx` com funil, KPIs de desempenho, distribuição por faixas, tabela/cartões por questão (com alternância entre *Ordem da prova* e *Mais erradas*), ranking válido (tabela desktop + lista empilhada mobile em `390x844` sem overflow horizontal) e bloco separado de tentativas invalidadas.
- **Posição agregada do participante (`ParticipantResultPanel.tsx` + `ExamGradingStore.ts`)**: após a liberação válida do resultado (`released === true && !invalidated`), o participante recebe apenas `rankPosition` e `rankTotal` (`Posição: Xº de Y`), sem nomes, e-mails ou dados de terceiros; antes da liberação ou quando invalidado, ambos os campos permanecem `null`.

## 3. Estabilização CI e Homologação Integrada EX-2

- **Higiene / CI prévia (`b411160`)**: corrigido o timeout de bootstrap lazy do worker PDF em `tests/polish.spec.ts:124` (`15_000 ms`, alinhado com a linha `190` do mesmo arquivo) e o timeout de carregamento inicial pós-navegação em `tests/ex2c-integrity-review.spec.ts:389`.
- **Suíte EX-2E/F (`tests/ex2ef-analytics-homologation.spec.ts`)**: integrada a `playwright.ex1a.config.ts` (`EX2E_PG_FIXTURE`) e `.github/workflows/ci.yml`, cobrindo contratos puros (divisão por zero, mediana, faixas, desempates, exclusão de invalidadas), API + PG18 descartável (`studyai_mm2e_app`), isolamento `404`, consistência SQL e fluxo ponta a ponta `EX-2A → EX-2F` no Chromium (desktop + `390x844`) sem retries.

## 4. Encerramento da EX-2 e Próxima Etapa Oficial

- **Status da trilha EX-2**: checkpoints `EX-2A` até `EX-2F` implementados e homologados em ambiente local com PostgreSQL 18 descartável e Chromium.
- **Limitações conhecidas preservadas**: sem homologação de banco gerenciado em produção e sinais de integridade permanecem indícios sujeitos à revisão humana (sem prometer bloqueio absoluto de ambiente externo).
- **Próxima etapa canônica do roadmap (`docs/STUDYAI_FUTURE_ROADMAP.md`, §7.3)**: **EX-3 — Multiplayer e gamificação** (modo estilo Kahoot, participantes simultâneos, ranking por pergunta, cronômetro sincronizado, pontuação por velocidade, equipes, batalhas, campeonatos, pódio e integração com revisão, flashcards, Tutor e Professor).
