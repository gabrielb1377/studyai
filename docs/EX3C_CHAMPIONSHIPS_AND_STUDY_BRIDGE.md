# EX-3C — Campeonatos encadeados e ponte pós-partida com o estudo

Sprint de 07/12/2026 sobre a base `c289ca6` (EX-3B). Custo adicional: **R$ 0/mês** (sem IA paga, sem serviço externo, sem deploy, sem migration remota). Fecha formalmente a trilha **EX-3**.

## 1. Escopo entregue

### 1.1 Campeonatos encadeados
- **Migration `0014`** (`migrations/0014_ex3c_championships_and_study_bridge.sql` + rollback; `schema.sql` segue a concatenação; schema `54` → `57` tabelas; `postgresHealth()` valida as três):
  - `exam_studio_live_championships` (`host_user_id`, `title`, `status active|finished`, `request_key/request_hash` para idempotência, `created_at`, `finished_at`);
  - `exam_studio_live_championship_rooms` (`stage_order`, `weight_multiplier` 0,1–10, `UNIQUE(room_id)`, `UNIQUE(championship_id, stage_order)`);
  - `exam_studio_live_study_actions` (`UNIQUE(user_id, room_id, action)`, `payload` JSONB).
- **APIs** (CSRF, sessão, rate limit, `Cache-Control: private, no-store`):
  - `GET/POST /api/exam-studio/championships` (criação idempotente; `409 IDEMPOTENCY_CONFLICT` se a mesma chave trouxer outro corpo);
  - `POST /championships/[id]/rooms` (vincula sala própria ou cria nova etapa; só o host dono; `ROOM_ALREADY_LINKED`, `TOO_MANY_STAGES`, `CHAMPIONSHIP_FINISHED` → `409`);
  - `GET /championships/[id]` (host e participantes de ≥ 1 etapa; qualquer outro usuário ou host terceiro recebe `404`);
  - `POST /championships/[id]/finish` (`NO_STAGES`/`OPEN_STAGES` → `409`; idempotente; consolida o pódio final).
- **Classificação geral** (`championshipContracts.ts::aggregateChampionship`): pontos ponderados `pontos × peso` em centésimos inteiros (sem erro de ponto flutuante); apenas etapas **encerradas** contam (sigilo); vitórias por etapa; acertos; desempate determinístico: pontos ponderados ↓, menor soma de `response_time_ms` dos acertos, ordem de entrada, `userId`. A resposta não expõe `userId` de terceiros e o código da sala só aparece para o host ou para quem participou da etapa.

### 1.2 Ponte pós-partida com o estudo
- `POST /api/exam-studio/live-rooms/[code]/study-actions` com `action` ∈ `spaced_review | flashcards | tutor_context` (`LiveStudyBridgeService`):
  - só participante da sala (host/externo: `404`); sala fora de `finished`: `409 ROOM_NOT_FINISHED`; ação inválida: `400`;
  - usa **apenas os erros do próprio participante** (`is_correct = FALSE`); sem erros devolve `200 {status:"no_errors"}` sem gravar nada;
  - idempotente por `(user_id, room_id, action)`: repetir devolve o mesmo payload com `alreadyApplied: true`.
- **Arquitetura**: flashcards, caderno de erros, revisão por tópico e estudos vivem no armazenamento local do cliente (IndexedDB, sincronizado pelo mecanismo existente). O servidor calcula o payload determinístico e o registra de forma idempotente; `LiveStudyBridgeClient.applyLiveStudyResult` aplica nos repositórios reais com ids/`dedupeKey` determinísticos e ignora o que já existe:
  - `flashcards`: estudo `live-<roomId>` ("Partida: …") e cartões `live-fc-<roomId>-<itemId>` (frente = enunciado; verso = resposta correta + explicação), sem IA paga;
  - `spaced_review`: `ErrorNotebookStorage.recordEntries` (`dedupeKey exam_live:<roomId>:<itemId>`) + `TopicReviewStorage.record(..., "wrong", "hard")`;
  - `tutor_context`: rascunho delimitado por `wrapUntrustedMaterialData` (`UntrustedDataBoundary`), entregue via `prepareReviewedTutorDraft` e redirecionamento a `/tutor`; **nenhuma geração automática paga**.
- `LiveRoomState.myErrorCount` (só participante em sala encerrada) permite ao pódio mostrar o estado vazio sem chamada extra.

### 1.3 Interface
- `LiveChampionshipPanel.tsx` em `/provas/studio/ao-vivo`: criar campeonato, vincular sala ou criar etapa (com peso), classificação geral, encerrar e pódio final.
- `LiveStudyActions.tsx` no `LiveRoomPodium.tsx` (sala encerrada): "Revisar meus erros desta partida" com "Agendar na Revisão Espaçada", "Criar Flashcards dos Erros" e "Tirar dúvida no Tutor"; mensagens de sucesso/idempotência; "Nenhum erro registrado nesta partida" com botões desabilitados e sem erro HTTP. Validado em `390×844` e desktop sem overflow horizontal.

## 2. Critérios de aceite

| Critério | Evidência |
|---|---|
| CA-01 encadeia ≥ 2 salas com agregação e desempate corretos | unitários (pesos, etapa aberta ignorada, desempate) + API/PG (A×1 + B×2 comparado aos totais gravados) + E2E |
| CA-02 `404` para externo e host terceiro | API/PG: `GET`, `finish` e vínculo de sala alheia |
| CA-03 ações só após `finished`, só erros próprios, idempotentes | API/PG: `409` nas três ações antes de `finished`, host/externo `404`, `alreadyApplied`, `no_errors` sem linha gravada, 1 linha por `(user, room, action)` |
| CA-04 flashcards no módulo real sem IA paga | E2E: leitura do store `flashcards` do IndexedDB (exatamente 1 cartão, sem duplicar) e estudo "Partida: Etapa Um" |
| CA-05 sem overflow | E2E: `scrollWidth − clientWidth ≤ 0` (390×844 e desktop) |

## 3. Validação local (`--retries=0`, PG18 descartável na porta `54723`, encerrado ao final; demo `54633` preservada)
- `tests/ex3c-championships-study-bridge.spec.ts`: **7/7** (5 unitários, API + PG, E2E multi-usuário Chromium).
- Regressões: `lote4-infrastructure-readiness` **7/7** (57 tabelas, upgrade e rollback incluindo `0014`); `ex2d` + `ex3a` + `ex3b` **18/18**.
- `npm run typecheck` OK; `npm run lint` 0 erros (41 avisos preexistentes, nenhum nos arquivos novos); `npm run build` OK; `git diff --check` OK.
- Os testes que comparam o final do `schema.sql` com uma migration usam `includes` (exceto a mais recente); nova migration exige essa relaxação (lição do run `47929051003`).

## 4. CI do commit `c289ca6` (run `47935806009`)
`quality`, `postgres` e `e2e (1..3)` aprovados — a correção `endsWith → includes` resolveu `postgres` e `e2e (2)`. `e2e (4)` falhou em `tests/workspace-v2.spec.ts:66` ("PDF Pro persiste marcações": botão "Extração concluída" não apareceu em 5 s). Área não tocada pelas sprints EX-3; o teste passou localmente em isolamento (11,2 s). Tratado como **intermitência preexistente do runner**, sem retry nem mascaramento; registrado como risco.

## 5. Encerramento formal da trilha EX-3
EX-3A (salas e cronômetro), EX-3B (pontuação, ranking, pódio e equipes) e EX-3C (campeonatos e ponte com o estudo) estão implementadas e validadas localmente. A CI da EX-3C é verificada após o push. Nada de `Onda 5`, Campus Virtual, Rede Social Acadêmica, Marketplace ou Study Podcast foi implementado.

## 6. Próxima etapa canônica — Onda 5 (somente registro)
Conforme `docs/STUDYAI_FUTURE_ROADMAP.md` (§3, §7.1 e §7.4): **Onda 5 — Ecossistema extensível**, sem sprints detalhadas, executada **após EX-3**. Pré-condições: modelo de permissões de ferramentas, revisão de licença e privacidade por pacote, assinatura e sandbox reais (hoje inexistentes no servidor). `MON-1` segue como trilha independente e os módulos de §7.6 dependem de autorização individual. Não iniciada.

## 7. Riscos conhecidos
- `e2e (4)` / `workspace-v2` intermitente em CI (item 4).
- Flashcards, caderno de erros e revisão vivem no cliente: a ação só se completa no dispositivo que a executa e sincroniza pelo mecanismo existente; o servidor garante idempotência do registro, não a entrega ao cliente (repetir a ação reaplica o payload sem duplicar).
- A cadeia completa EX-1A–EX-3C não foi reexecutada localmente; depende da CI.
