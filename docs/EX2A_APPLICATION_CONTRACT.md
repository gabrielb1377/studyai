# EX-2A — Contrato de Fundação de Aplicações de Provas (`ex2a.v1`)

> Checkpoint **EX-2A** da trilha **EX-2 — Aplicação, segurança, monitoramento e resultados**.
> Escopo restrito a contratos, salas/aplicações, convites, participantes, persistência PostgreSQL e interface do organizador. Execução de tentativa, autosave, fiscalização, correção e analytics pertencem aos checkpoints **EX-2B–F**.

## 1. Auditoria de Reaproveitamento (EX-2A.1)

| Módulo existente | Papel preservado | Decisão em EX-2A |
|---|---|---|
| `ExamPublishStore` + `exam_studio_exam_versions` + `exam_studio_question_versions` + `exam_studio_published_assets` | Snapshot imutável publicado da prova, versões imutáveis de questões e retenção de mídia (EX-1E). | **Reutilizado diretamente** por FK (`exam_id`, `exam_version_id`) com trigger de validação de ownership/vínculo no PostgreSQL. Nenhum segundo banco de questões. |
| `ExamAttemptServer` (`exam_attempts`) | Tentativas legadas de quiz gerado por IA (Sprint 41G.2A, 4–5 alternativas simples). | **Preservado intocado**. Não duplicamos tentativas EX-2 nele nem antecipamos execução de tentativa em EX-2A; o contrato canônico `ExamApplicationAttempt` em `applications/contracts.ts` prepara o modelo único de EX-2B/2D. |
| `ExamService` (`localStorage`) | Planejador local de Semana de Prova e simulados de estudo pessoal. | **Preservado intocado**. Aplicações oficiais de prova vivem exclusivamente no PostgreSQL com autenticação e autorização no servidor. |
| `CollaborationService` / `PresenceService` | Salas de estudo colaborativas com fallback em memória e tokens em texto claro. | **Não reutilizado como armazenamento de convites de prova** por possuir fallback volátil e token sem hash. EX-2A adota persistência estrita em PostgreSQL (`503` se ausente) e códigos de convite com 128 bits de entropia armazenados somente como SHA-256 (`code_hash`). |
| Auth, Sessões, CSRF, Rate Limit, `SessionOperationManager` | `requireActiveSession`, `requireSessionOwner`, `requireCsrf`, `rateLimitStrict`, `Cache-Control: private, no-store`, isolamento A→B→A. | **Reutilizados integralmente** em todas as rotas e clientes de EX-2A. |
| `deterministicGrader` + `ExamAIExecutor` + `QuotaService` | Correção determinística dos 8 formatos objetivos e assistência governada de IA (EX-1D). | **Mantidos sem alteração**; serão consumidos diretamente pelo checkpoint **EX-2D**. |

## 2. Identidade de Participantes e Convidados sem Conta

- **Regra EX-2A**: toda participação exige **conta autenticada ativa** (`requireActiveSession` + `requireSessionOwner`).
- **Convidados sem conta**: deliberadamente **adiados** para checkpoint futuro. Aceitar códigos anônimos sem identidade verificada nem mecanismo seguro de recuperação comprometeria controle de tentativas, revogação efetiva, prevenção de duplicidade e auditoria de integridade.
- **Convites privados (`private_invite`)**: vinculados a `target_email` normalizado e `max_uses = 1`; somente a conta autenticada com o mesmo e-mail verificado pode aceitar ou recusar.
- **Códigos de acesso (`access_code`)**: privados por aplicação, com expiração obrigatória (máximo 90 dias), teto de usos (`1..500`), entropia criptográfica (`16 bytes` / 128+ bits em Crockford Base32 `EX2-XXXX-...`), hash SHA-256 no banco e exibição do texto claro **uma única vez** na criação.

## 3. Ciclo de Vida e Imutabilidade da Aplicação

- **Estados**: `draft`, `scheduled`, `open`, `paused`, `closed`, `archived`.
- **Transições válidas**:
  - `draft` → `scheduled | open | archived`
  - `scheduled` → `draft | open | closed | archived`
  - `open` → `paused | closed`
  - `paused` → `open | closed`
  - `closed` → `archived`
  - `archived` → terminal.
- **Proteção de configuração**:
  - `examId` e `examVersionId` são imutáveis após a criação.
  - Em `draft`/`scheduled`: todas as políticas e horários são editáveis com revisão otimista (`expectedRevision` → `409 REVISION_CONFLICT`).
  - Em `open`/`paused`: proibido reduzir `maxAttempts`, alterar `durationMinutes` ou reabrir `opensAt`; permitido pausar/retomar/encerrar, estender `closesAt` ou ajustar `instructions`/`resultRelease`.
  - Em `closed`/`archived`: configuração congelada (`409 CONFIGURATION_LOCKED`); em `closed`, apenas transição para `archived`.

## 4. Persistência PostgreSQL (Migration `0008`)

- `exam_studio_applications` (aplicações vinculadas à versão imutável publicada + trigger `exam_studio_validate_application_version`).
- `exam_studio_application_invites` (convites privados e códigos de acesso com `code_hash` único, expiração e `revoked_at`).
- `exam_studio_application_participants` (vínculo único `(application_id, user_id)` impedindo duplicidade sob concorrência).
- Rollback exclusivo para ambiente descartável: `migrations/0008_ex2a_exam_applications.rollback.sql`.
- Exclusão de conta (LGPD): `ON DELETE CASCADE` a partir de `users` remove aplicações, convites e participações sem bloquear exclusão de conta.

## 5. Rotas HTTP (`Cache-Control: private, no-store`)

- `GET /api/exam-studio/applications?scope=organizer|participant&status=&page=&limit=`
- `POST /api/exam-studio/applications` (CSRF + `idempotencyKey`)
- `GET /api/exam-studio/applications/[id]` (visão de organizador OU projeção estrita `ParticipantApplicationView` para participante aceito; `404` caso contrário)
- `PATCH /api/exam-studio/applications/[id]` (CSRF + `expectedRevision`, apenas organizador)
- `GET /api/exam-studio/applications/[id]/invites` (apenas organizador; nunca expõe código em texto claro)
- `POST /api/exam-studio/applications/[id]/invites` (CSRF + `idempotencyKey`, apenas organizador; retorna `code` somente na criação `201`)
- `POST /api/exam-studio/applications/[id]/invites/[inviteId]/revoke` (CSRF, apenas organizador, lock `FOR UPDATE`)
- `GET /api/exam-studio/applications/[id]/participants` (apenas organizador)
- `POST /api/exam-studio/applications/[id]/participants/[participantId]/revoke` (CSRF, apenas organizador, lock `FOR UPDATE`)
- `POST /api/exam-studio/applications/invites/respond` (CSRF + `idempotencyKey` + rate limit restrito anti-adivinhação + lock `FOR UPDATE` em convite e aplicação)

## 6. Preparação para EX-2B–F (Não Implementado em EX-2A)

- **EX-2B**: abertura/retomada de tentativa real (`ExamApplicationAttempt`), cronômetro no servidor e autosave idempotente.
- **EX-2C**: sinais de integridade, tela cheia, marca-d'água, perda de foco e trilha de revisão humana.
- **EX-2D**: correção automática/assistida (`deterministicGrader` + `ExamAIExecutor`) e publicação controlada de notas/gabarito.
- **EX-2E/F**: dashboard do organizador, rankings e homologação integrada da EX-2.
