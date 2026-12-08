# Módulos futuros (§7.6) — implementação consolidada

Bloco de 08/12/2026 sobre a base `87074c2` (`v1.3-development`). Custo adicional: **R$ 0/mês** (sem IA paga, sem serviço externo, sem deploy, sem migration remota). Escopo: os módulos definidos em `docs/STUDYAI_FUTURE_ROADMAP.md` §7.6, entregues em fatias mínimas verificáveis que cumprem seus critérios de aceite. **Fora do escopo por decisão permanente**: Campus Virtual, Rede Social Acadêmica, Marketplace comercial aberto, Study Podcast e RPG infantilizado.

## 1. Fundação comum (migration `0016`, schema com 63 tabelas)

- `gamification_events` (append-only por trigger, `UNIQUE (user_id, event_key)`, XP/moedas limitados por CHECK), `game_profiles` (versionado, JSONB ≤ 16 KB) e `module_documents` (documento por conta com versão, módulo restrito a 8 ids). Rollback simétrico e `postgresHealth()` ampliado.
- Padrão de servidor compartilhado (`src/server/future`): CSRF em mutações → sessão ativa → dono da sessão → PostgreSQL disponível → limite por usuário; `Cache-Control: private, no-store`; `404` para o usuário B; revalidação de sessão dentro da transação e trava advisory por conta.
- `module_documents` + registro `MODULE_SPECS` (`moduleSchemas.ts`): cada módulo informa tipos, teto por conta e um validador estrito (campos desconhecidos recusados). Texto livre passa por `sanitizeUntrustedBoundaries` e a leitura devolve `untrustedBlock` com `UntrustedDataBoundary`. Listagem com conteúdo (`?include=content`) só existe para módulos que declaram `bulk` (apenas `knowledge`).
- Hub `/modulos` (navegação "Módulos"), com 12 abas e `aba=` na URL.

## 2. Módulos

| Módulo | Entrega | Reaproveita |
|---|---|---|
| **GAME-1** | XP e moedas com tabela fixa no servidor, teto diário (anti-farm), eventos idempotentes, missões, sequência e conquistas derivadas; `live_room_finished` só conta se verificado nas salas ao vivo | `exam_studio_live_*`, motores de revisão |
| **GAME-2** | Minijogos determinísticos e offline a partir do material real (`MinigameEngine`) | `FlashcardService`, caderno de erros |
| **GAME-3** | RPG pedagógico (habilidades, mascotes, cidade, aventuras por disciplina) com perfil versionado validado contra o resumo derivado | `GamificationEngine` |
| **SIM-1** | Laboratórios virtuais (`LabSimulations`) e Study Lens com OCR local e salvamento só após revisão manual | `OCRService`, Lab |
| **SIM-2** | Simuladores profissionais com rubrica; a nota é recalculada no servidor | `module_documents` |
| **MEDIA-1** | Cinema, Comics, Wiki e Stories; cada unidade cita fonte e tem alternativa em texto; exportação pelo exportador do Academy Studio | `StudioExportService`, TTS local |
| **IA-2** | 5 modos pedagógicos como `SkillSpec` em registro dedicado (o catálogo oficial de 33 skills não muda); flag `NEXT_PUBLIC_ENABLE_AI_MODES` desligada por padrão, lista de permissão opcional e catálogo auditável com digest | `withAIQuota`, `AIService`, `UntrustedDataBoundary` |
| **STUDIO-1** | TCC, Research, ABNT, Presentation e Project: referências só das fontes cadastradas, ABNT que aponta campos ausentes, citações `[@id:pág]`, orçamento de tempo, dependências sem ciclo, revisão por `expectedVersion` | `StudioExportService` (PDF/PPTX) |
| **STUDIO-2** | Code (Worker endurecido), SQL (`sql.js`), Math, Data (Lab), Network (CIDR), Career (STAR) e Language (voz local); o servidor só valida e guarda | `SafeExecutionService`, `SqlLabSession`, `MathLabService`, `DataLabService` |
| **KNOW-1** | Notas com `[[ligações]]` e `#tags`, backlinks, grafo (inclui conceitos do mapa semântico existente como leitura), busca instantânea, revisão espaçada, painel de inteligência e compartilhamento de snapshot com Study Room privada | `study_rooms`, `CollaborationClient`, `useKnowledgeGraphs`, `LongTermMemoryStorage` |
| **CREATOR-1** | Editor visual declarativo que gera manifestos da Onda 5 a partir de passos fixos; importação pela rota existente `/api/extensions` | `ExtensionManifestValidator`, `ExtensionSandboxRunner` |

### Decisões e limites honestos

- **IA-2**: uma única reserva de quota por execução; saída fora do contrato devolve resposta estática sem segunda chamada paga; nenhum modo lê memória de longo prazo, logo o opt-out é preservado. A prova de ponta a ponta usa um Ollama simulado local, não um provedor real.
- **STUDIO-1**: `StudioStorage` é local (IndexedDB). O controle de revisão exigido é feito pelo documento por conta (`module_documents.version` + `409` em conflito); a exportação continua local.
- **STUDIO-2**: `js_execution` continua bloqueada no chat geral (o módulo não registra nem chama a ferramenta). Tipos de linguagem além de JavaScript não existem.
- **KNOW-1**: o mapa semântico continua só no IndexedDB (nada é copiado). A Study Room recebe apenas título, texto e tags; permissões e membros são os do módulo de colaboração existente. Não há perfil público, feed nem busca entre contas.
- **CREATOR-1**: sem edição de código; o `source` é gerado de modelos fixos com parâmetros escapados e revalidado no servidor. O artefato nasce desativado e sem permissões; **não** há compartilhamento em salas nesta fatia (apenas local/exportação).
- Nenhum provedor de IA pago, deploy ou migração remota foi usado.

## 3. Segurança e isolamento

- Todas as rotas novas exigem sessão ativa, CSRF em mutações e `private, no-store` em leitura privada; o usuário B recebe `404` para documentos do usuário A (testado por módulo).
- Entradas textuais são delimitadas por `UntrustedDataBoundary` antes de qualquer uso em prompt (modos de IA e `untrustedBlock`).
- Execução de código só ocorre no aparelho (Worker com CSP `connect-src 'none'`, `worker-src 'none'`) ou no sandbox da Onda 5, após aprovação explícita; nunca no servidor das rotas de módulos.

## 4. Validação

Suíte determinística `tests/future-modules-wave6.spec.ts` (`--retries=0`, PostgreSQL 18 descartável, Chromium `390x844` e desktop), mais `tests/lote4-infrastructure-readiness.spec.ts` (63 tabelas, migrations `0001`–`0016` e rollback). Resultados numéricos estão no relatório final da entrega e em `CURRENT_HANDOFF.md`.

Variáveis do teste de IA-2: `NEXT_PUBLIC_ENABLE_AI_MODES=true`, `AI_MODES_FAKE_OLLAMA_PORT` e `OLLAMA_URL` apontando para o Ollama simulado local.
