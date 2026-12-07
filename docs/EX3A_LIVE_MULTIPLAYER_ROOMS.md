# EX-3A — Fundação de Salas Multiplayer e Cronômetro Sincronizado (`ex3a`)

> Checkpoint **EX-3A** da trilha **EX-3 — Multiplayer e gamificação** (`docs/STUDYAI_FUTURE_ROADMAP.md`, §7.3).

## 1. Persistência e Migration `0012` (`54` tabelas)

- **`migrations/0012_ex3a_live_rooms.sql`** (sincronizada em `src/server/database/schema.sql`, verificada em `postgresHealth()` e reversível em ambiente descartável via `migrations/0012_ex3a_live_rooms.rollback.sql`):
  - `exam_studio_live_rooms`: vinculada à versão publicada imutável (`exam_studio_exam_versions`), com código curto único (`^[2-9A-HJ-NP-Z]{6,8}$`), `status` (`lobby | question_open | question_reveal | finished`), `question_duration_seconds` (`10..120`), `current_question_index`, `question_started_at`, `question_ends_at`, `revision` e idempotência por `(host_user_id, request_key)`.
  - `exam_studio_live_participants`: vínculo único por `(room_id, user_id)` durante o estado `lobby`.
  - `exam_studio_live_answers`: respostas por rodada com constraint obrigatória **`UNIQUE (room_id, question_index, participant_id)`** impedindo duplicidade na mesma rodada, mais idempotência por `(participant_id, request_key)`.

## 2. Reuso de Motores Existentes e Restrições Síncronas

- **Compatibilidade determinística (`validateDeterministicExamCompatibility`)**: apenas provas publicadas contendo questões 100% compatíveis com `isDeterministicFormat` (`deterministicGrader.ts` — sem discursivas ou programação) podem abrir sala ao vivo síncrona.
- **Avaliação determinística (`evaluateDeterministically`)**: reutilizada em `ExamLiveRoomStore.submitAnswer` através de `toSyntheticAnswer`, sem segunda implementação de correção ou chamadas pagas de IA.
- **Controles de resposta reutilizados**: `AnswerControl` (`ExamAttemptWorkspace.tsx`) compartilhado para exibição de alternativas e validação via `validateAttemptAnswer`.

## 3. Segurança, Isolamento e Cronômetro Autoritativo

- **Host vs. Terceiros (`404`)**: `POST /api/exam-studio/live-rooms/[code]/advance` exige `host_user_id = $userId` sob bloqueio `FOR UPDATE`; participantes ou organizadores alheios recebem `404 NOT_FOUND`. Leituras em `GET /api/exam-studio/live-rooms/[code]` também retornam `404` a usuários externos à sala (`Cache-Control: private, no-store`).
- **Entrada restrita ao lobby**: `POST /api/exam-studio/live-rooms/[code]/join` aceita novos participantes apenas enquanto `status === 'lobby'` (`409 ROOM_NOT_IN_LOBBY` após o início).
- **Cronômetro autoritativo no servidor**: `question_started_at` e `question_ends_at` são calculados no PostgreSQL (`clock_timestamp() + make_interval(secs => question_duration_seconds)`). O envio em `POST /answer` rejeita com `409 QUESTION_EXPIRED` quando `clock_timestamp() > question_ends_at`, e bloqueia reenvio na mesma rodada com `409 ALREADY_ANSWERED`.
- **Zero vazamento pré-revelação**: durante `lobby` e `question_open`, `projectQuestion` remove gabarito/explicações, `reveal` é `null` e `myAnswer` omite `isCorrect`/`scoreUnits`; gabarito (`formatExpectedAnswer`), explicação e acerto individual só são expostos em `question_reveal`.

## 4. Escopo Planejado da Próxima Etapa (**EX-3B**)

- **EX-3B — Pontuação por velocidade, ranking por rodada e pódio**: cálculo de pontos com bônus determinístico pelo tempo de resposta no servidor, ranking progressivo por pergunta, pódio final e suporte opcional a equipes/batalhas sem antecipar campeonatos globais ou integrações pós-partida (`EX-3C`).
