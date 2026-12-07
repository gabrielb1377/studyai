# EX-3B — Pontuação por velocidade, ranking por rodada, pódio e equipes

Base: EX-3A (`c15fe69`, migration `0012`). Custo adicional: R$ 0/mês (sem IA paga, sem serviço externo).

## Pontuação (servidor)

- Errada: `0` pontos. Correta: `base + bônus`.
- `base = scoreUnits × LIVE_POINTS_PER_UNIT` (`1`; uma questão de `100` unidades = `100` pontos ao vivo).
- `bônus = floor(base × 0,5 × (durationMs − elapsedMs) / durationMs)`: até +50% da base em `0 ms`, linear até `0` no limite.
- `elapsedMs = clamp(clock_timestamp() − question_started_at, 0, durationMs)`, medido pelo **PostgreSQL** na transação de envio e gravado em `response_time_ms`. O cliente não envia tempo; o corpo de `/answer` rejeita campos extras (`400`).
- `points_awarded` e `participants.total_points` são gravados na mesma transação (`total_points = SUM(points_awarded)`, verificado em teste).
- Implementação pura e testável: `computeLivePoints` em `live/contracts.ts`.

## Ranking, pódio e equipes

- Individual: `points DESC`, menor soma de `response_time_ms` dos acertos, `joined_at ASC`, `participant_id ASC` (`rankLiveParticipants`).
- Modo `teams` (2 a 4 equipes fixas: Azul, Verde, Laranja, Roxa; `match_mode`, `team_count` na sala; `team_key`/`team_label` no participante):
  - Entrada recebe a equipe com menos integrantes; o participante pode trocar com `POST /api/exam-studio/live-rooms/[code]/team` (`{ teamKey }`, CSRF) **somente em `lobby`** (`409 TEAM_LOCKED` depois; `409 NOT_TEAM_MODE` em sala individual; `404` para host e quem está fora; `400` para chave inválida). A troca não incrementa `revision`, para não gerar `REVISION_CONFLICT` falso no host.
  - Placar por equipe: total e média por integrante. **Vence a maior média** (justo com equipes de tamanhos diferentes); desempate: maior total, menor soma de tempos nos acertos, chave da equipe (`rankLiveTeams`).

## Sigilo e isolamento

- `GET /live-rooms/[code]` em `question_open`: `leaderboard`/`teamStandings` mostram apenas rodadas anteriores (`total_points` menos pontos das respostas com `question_index ≥ rodada atual`); na rodada `0` ficam `null`. Nenhum `pointsAwarded`, `speedBonus`, `basePoints`, `roundPoints` ou `responseTimeMs` é emitido; `myAnswer` não traz `isCorrect`.
- `question_reveal`: ranking parcial com pontos da rodada (base + velocidade). `finished`: ranking completo, pódio (1º a 3º), classificação e equipe campeã.
- Fora da sala (inclusive o host no endpoint `/team`): `404`.

## Persistência

`migrations/0013_ex3b_scoring_teams_podium.sql` (idempotente; colunas novas + `CHECK`s; sem novas tabelas, schema segue com `54`), rollback `0013_…rollback.sql` (remove as colunas), anexada ao fim de `src/server/database/schema.sql`. `postgresHealth()` agora também exige as 7 colunas novas.

## Interface (`/provas/studio/ao-vivo`)

`LiveRoomWorkspace.tsx` (modo Individual/Batalha de equipes + nº de equipes na criação), `LiveRoomTeamPicker.tsx` (lobby), `LiveRoomLeaderboard.tsx` (ranking e placar de equipes), `LiveRoomPodium.tsx` (pódio final). Listas em grade com quebra de linha; sem overflow horizontal em `390×844`.

## Testes (`--retries=0`)

`tests/ex3b-scoring-podium.spec.ts` (`EX3B_PG_FIXTURE=1`, incluído em `playwright.ex1a.config.ts` e no job `postgres` da CI): 5 unitários, 2 API+PG (bônus, sigilo, equipes, `409`/`404`, desempate no banco, consistência de totais) e 1 E2E Chromium (host desktop + 2 participantes 390×844). `lote4-infrastructure-readiness.spec.ts` cobre `0013` (aplicação dupla, rollback, 54 tabelas).

## Correção da CI de `c15fe69`

Falharam `postgres` e `e2e (2)` pelo mesmo motivo: `tests/ex2d-grading-release.spec.ts:141` exigia `schema.sql.endsWith(m0011)`, falso desde que a `0012` foi anexada. Trocado por `includes`; mesma mudança em `ex3a-live-rooms.spec.ts` (`0012`), pois a `0013` passa a ser o final do arquivo.

## Fora de escopo (EX-3C)

Campeonatos encadeados e conversão de erros da partida em flashcards/revisão espaçada/Tutor/Professor.
