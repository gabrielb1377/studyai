# StudyAI — Roadmap futuro (pós-fechamento da V1.2)

> Documento de planejamento (não aprovado para implementação). Data-base: 22/11/2026. A ordem vigente está na §7.1, atualizada em 29/11/2026. **Não substitui** `docs/ROADMAP_V1_2.md` nem o fechamento da V1.2 em andamento. Nada aqui está autorizado para implementação (AGENTS.md §3: não avançar para sprints futuras sem autorização).

## 1. Reconciliação com o roadmap vigente

| Tema | Vigente | Este plano | Conflito e decisão |
|---|---|---|---|
| Fechamento V1.2 | Cinco lotes do handoff: Lote 1 (estabilização da CI, com o PS-1a incluído) em validação; Lotes 2–5 pendentes; NO-GO para lançamento | Pré-requisito, inalterado | Nenhum. As ondas abaixo só começam após GO ou autorização explícita |
| Cinco lotes de encerramento | O `CURRENT_HANDOFF.md` (`698fad8`) agora descreve o **Lote 1** e lista os Lotes 2–5 só por tema (contrato PostgreSQL e atomicidade; quotas, tokens e BYOK; S3, SMTP, proxy e observabilidade; homologação em staging e rollback). Os achados `SA-01` a `SA-06` citados ali **não estão definidos em nenhum documento versionado** | Segui o handoff como fonte | Pendente de definição formal dos limites de cada lote em documento versionado |
| Decisões de produto do Lote 3 (e-mail verificado para IA compartilhada, 1.024 MB de arquivos, 200 MB de backups) | Citadas apenas na mensagem do usuário; o handoff descreve só "projetar reserva e orçamento" | Respeitadas; nenhuma implementada aqui | O motor e as ferramentas assumem essas regras na fronteira da quota |
| Correções de segurança de prompt | O **PS-1a** foi aprovado como parte do fechamento e está commitado localmente em `7e7a157`, sem push | PS-1a concluído; PS-1b e PS-2 abaixo continuam fora do fechamento | Conflito resolvido para o PS-1a: correção de segurança, não funcionalidade. PS-1b e PS-2 seguem para depois do GO |
| Sugestões de V1.3 da auditoria de 19/11 (SRS unificado, painel de uso de IA, acessibilidade auditada, vínculo prova↔tentativa) | Propostas, não aprovadas | Absorvidas: acessibilidade em QU; painel de uso após contabilização real; vínculo prova↔tentativa continua adiado | Nenhum |
| Numeração | Sprints 41–58 usadas | Novas a partir de 59, com prefixos de trilha | Nenhum |
| Skills do AI-RULES | `studyai-workflow` em duas cópias (biblioteca e `.agents/skills/`) | Definir a fonte única antes de ampliar | Pendente de decisão |

## 2. Ondas e dependências

```text
V1.2 fechamento (GO)  ──►  Onda 1: Segurança de prompt + Quality Upgrade
                              │
                              ▼
                         Onda 2: Intelligence Engine  (depende de tokens reais, item 3 do fechamento)
                              │
                              ▼
                         Onda 3: Tool Engine
                              │
                              ▼
                         Onda 4: Multimodal e Adaptive Learning
                              │
                              ▼
                         Integração V1.3 (Lotes A–E) → MM-2 integrada → EX-1 → EX-2 → EX-3
                              │
                              ▼
                         Onda 5: Ecossistema extensível → MON-1
```
Quality Upgrade e Segurança de prompt podem andar em paralelo (arquivos diferentes). As demais são sequenciais.

## 3. Sprints (pequenas e verificáveis)

Convenção de esforço e modelo: **BALANCED** com Sonnet para sprints de interface; **DEEP** com Opus para qualquer sprint que toque quota, auth, prompt de segurança ou ferramentas (AGENTS.md §7). Tokens: estimativa de contexto de skills por sessão (12–21 mil em DEEP, heurística do roteador), sem contar leitura de código. Os valores por sprint abaixo são estimativas de planejamento, não medições.

### Onda 1
**PS-1a — Concluído e commitado localmente em `7e7a157` (parte do fechamento da V1.2, sem push):** imagem Markdown remota bloqueada no `MarkdownRenderer` e trecho selecionado do Professor dentro do delimitador, com rótulos limitados. Evidência: 34/34 (spec `ps1a-prompt-injection.spec.ts` com 10 de lógica e 1 de navegador, mais regressões de Tutor, Professor, Mentor e Lab), sem retries e sem provedor real. É um controle estrutural, não uma proteção absoluta. Detalhes e limitações em `STUDYAI_INTELLIGENCE_ENGINE.md` §2 e no handoff.

**PS-1b — Pendente: delimitador único e system prompt por provedor** (o restante do antigo PS-1)
- Objetivo: fechar as lacunas de injeção que o PS-1a não cobriu. Escopo: montador único de dados não confiáveis; cobrir Lab, Studio assist, Diagram assist, áudio e juiz (o `teaching.selection.text` já foi tratado no PS-1a); `systemInstruction` (Gemini) e mensagem `system` (compatíveis OpenAI); reavaliar a CSP `img-src` depois de confirmar que nenhum uso legítimo de imagem `https` depende dela (o sanitizador do Studio as aceita).
- AI-RULES: `security-and-hardening`, `fp-check`, `differential-review`. Reuso: `PromptBuilder`, `TeacherPromptBuilder`. Arquivos prováveis: `features/ai/PromptBuilder.ts`, `teacher/TeacherPromptBuilder.ts`, `lab/services/LabPromptBuilder.ts`, `academy/studio/StudioAssistService.ts`, `diagrams/DiagramAssistService.ts`, `ai/providers/*`.
- Aceite: nenhuma entrada do aluno/material fora do bloco delimitado (teste por builder); teste de injeção no trecho selecionado e no Lab não altera a nota. Testes: specs de `ai-core`, `teacher`, `lab` + novos casos. Riscos: mudar o comportamento de respostas; mitigar com paridade. Modelo: Opus/DEEP. Tokens: ≈15 mil. Rollback: reverter o commit; sem dados.

**PS-2 — Unificar o caminho de quota e CSRF**
- Objetivo: eliminar a rota morta de quota. Escopo: remover ou fundir `withQuotaEnforcement` (sem chamadores). **Correção de 22/11:** o "CSRF condicional em `diagrams/generate`" era falso positivo, pois `withAIQuota` já exige CSRF (`QuotaMiddleware.ts:224`); só resta, opcionalmente, remover o `if` redundante da rota. Arquivos: `server/ai/QuotaMiddleware.ts`, `app/api/diagrams/generate/route.ts`. Aceite: um único caminho; testes de quota existentes passam. Riscos: coincide com o item 3 do fechamento; **fazer junto ou depois dele**. Modelo: Opus/DEEP. Rollback: reverter.

**QU-1 a QU-5** — ver `STUDYAI_QUALITY_UPGRADE.md` (estados e erros; tipografia e escala; acessibilidade verificável; navegação mobile; telas grandes). Modelo: Sonnet/BALANCED. Tokens: ≈8–12 mil por sprint. Rollback: commits pequenos por tela.

### Onda 2 — Intelligence Engine
**IE-1 — Registro e contrato (sem comportamento novo)**: `SkillSpec`, validador de saída, migração do Teacher por paridade. Aceite: specs de Tutor e Teacher inalteradas e verdes. Rollback: flag `skills.enabled`.
**IE-2 — Skills piloto**: `technique.feynman`, `technique.socratic`, `technique.active-recall` com fixtures. Aceite: fixtures por skill na CI com provedor simulado; saída válida em 100% dos casos de teste.
**IE-3 — Contabilização e orçamento por skill**: gravar `usage` real; orçamento no `ContextCompressor`. **Depende** do item 3 do fechamento. Aceite: `tokens_count` > 0 após chamada simulada; teste de estouro de orçamento.
**IE-4 — Migrar as demais skills por paridade** (lotes de 3). Aceite: cada skill com fixtures e versão.
Recursos AI-RULES: `context-engineering`, `prompt-engineering-master`, `skill-engineering`, `domain-modeling`, `writing-plans` (nativa). Reuso: `AIRouter`, `ai-quality`. Modelo: Opus/DEEP em IE-1 e IE-3, Sonnet/BALANCED nas migrações.

### Onda 3 — Tool Engine
**TE-1 a TE-5** — ver `STUDYAI_TOOL_ENGINE.md`. Pré-requisitos: IE-1 e IE-3, PS-2. Modelo: Opus/DEEP.

### Onda 4 — Multimodal e Adaptive Learning
**MM-1 — Gráficos de desempenho** em SVG (sem nova dependência), com texto alternativo. Recursos: `dashboard-design`, `data-visualization`, `accessibility-and-inclusive-visualization`, `statistical-and-uncertainty-visualization`. Reuso: `analytics/AnalyticsEngine.ts`. Aceite: gráfico acessível por teclado e com tabela equivalente.
**MM-2 — Ampliada (planejamento futuro, após Integração V1.3 Lotes A–E; ver §7)** — evoluiu da proposta inicial opcional para uma sprint com seis checkpoints (`MM-2A` a `MM-2F`).
**AL-1 — Seleção de skill por perfil do aluno**: usar `learning/memory` e o mapa de dificuldades para escolher nível e método. Aceite: escolha explicável ao aluno e desativável.
**AL-2 — Painel de uso e orçamento de IA para o aluno**, após IE-3.

### Onda 5 — Ecossistema extensível
Sem sprints detalhadas. Pré-condições: modelo de permissões de ferramentas, revisão de licença e privacidade por pacote, assinatura e sandbox reais (hoje inexistente no servidor). Execução planejada **após EX-3**, conforme §7.1.

## 4. Matriz consolidada de prioridade

Registro histórico da avaliação por valor, risco e custo. A ordem vigente de execução a partir dos Lotes A–E é a da §7.1.

| Item | Valor | Risco | Custo | Prioridade |
|---|---|---|---|---|
| PS-1b (system prompt e delimitador nos demais fluxos; PS-1a já concluído) | Médio (preventivo) | Baixo | Baixo | **1** |
| QU-1, QU-3 (estados, acessibilidade verificável) | Alto | Baixo | Médio | 2 |
| IE-1/IE-2 (registro e pilotos) | Alto | Médio | Médio | 3 |
| IE-3 (tokens reais) | Alto (controle de custo) | Médio | Médio | 3, depende do fechamento |
| QU-2, QU-4 | Médio | Baixo | Médio | 4 |
| TE-1/TE-2/TE-3 | Médio-alto | Médio | Médio | 5 |
| MM-1, AL-1 | Médio | Baixo | Médio | 6 |
| MM-2, Onda 5 | Baixo agora | Alto | Alto | 7 |

## 5. Critérios de saída de cada onda
Typecheck, lint e specs relevantes verdes sem retries; CI verde nas quatro partições; handoff reescrito (AGENTS.md §6); nenhum aumento de custo por turno sem medição; revisão de segurança (`differential-review`) nas ondas 1, 2 e 3.

## 6. Riscos transversais
- **Custo de IA:** skills e ferramentas aumentam tokens por turno; sem contabilização real não há teto verificável.
- **Estabilidade dos testes:** a CI mostrou intermitência com `retries: 0` (execução do push em `ecff7fa` falhou na partição 4 enquanto o PR passou); novas specs devem ser determinísticas.
- **Dados no cliente:** ferramentas e skills operam sobre dados locais; qualquer evolução para servidor exige decisão de produto e de privacidade.
- **Escopo:** manter pequenas as sprints; proibido misturar com o fechamento da V1.2.

## 7. Decisões de roadmap aprovadas pelo owner (28–29/11/2026 — planejamento futuro)

> **Regra de escopo**: os blocos `EX-1..EX-3`, `Onda 5`, `MON-1` e os módulos futuros de expansão (§7.6) abaixo são **planejamento futuro registrado por decisão do owner**. Nada além do lote explicitamente autorizado está liberado para implementação. O estado vivo de execução permanece exclusivamente em `CURRENT_HANDOFF.md`.

### 7.1 Ordem obrigatória de execução

Em 29/11/2026, o proprietário aprovou antecipar o Exam Studio em relação à Onda 5. Em 01/12/2026, a MM-2 foi encerrada e incorporada em `v1.3-development` (`22ea0d1`, CI `46772206536` 6/6) e o roadmap foi expandido com os módulos futuros de longo prazo (§7.6) e exclusões explícitas (§7.7), mantendo EX-1, EX-2 e EX-3 como prioridades imediatas.

1. **Conclusão dos Lotes A–E** da Integração V1.3 — **concluída** (`ffbb58b`).
2. **Integração e homologação definitiva da MM-2** (`MM-2A`..`MM-2F`) — **concluída** (`22ea0d1`).
3. **EX-1 — Exam Studio: criação inteligente de provas** *(prioridade imediata; EX-1A backend/contratos com Codex, EX-1B frontend aguardando SHA dos contratos; especificação visual em [EX1B_EXAM_STUDIO_VISUAL_SPEC.md](EX1B_EXAM_STUDIO_VISUAL_SPEC.md))*.
4. **EX-2 — Exam Studio: aplicação, segurança, monitoramento e resultados.**
5. **EX-3 — Exam Studio: multiplayer, ranking e gamificação.**
6. **Onda 5 — Ecossistema extensível.**
7. **Módulos futuros aprovados (expansão de longo prazo — §7.6)**: `GAME-1`, `GAME-2`, `GAME-3`, `SIM-1`, `SIM-2`, `MEDIA-1`, `IA-2`, `STUDIO-1`, `STUDIO-2`, `KNOW-1` e `CREATOR-1` (ativados apenas mediante autorização individual por módulo).
8. **MON-1 — Monetização Free e Plus *(trilha independente — §7.5)***: depende de autorização específica do proprietário e **não bloqueia** a `Onda 5` nem qualquer um dos 11 módulos futuros aprovados.

### 7.2 MM-2 ampliada — Uma sprint com seis checkpoints (planejamento futuro)
- **MM-2A — Aprendizagem multimodal**: diagramas, mapas mentais, fluxogramas, animações educativas, simulações interativas, gráficos matemáticos, explicações visuais e visualizações 3D quando pedagogicamente justificadas.
- **MM-2B — Academy Upgrade**: melhorar a criação manual, automática e híbrida de cursos, disciplinas, temas, aulas e materiais; personalização de nível, profundidade, metodologia, quantidade de temas e fontes; evolução de qualidade pedagógica, exemplos, exercícios, edição, regeneração parcial, persistência e controle de consumo.
- **MM-2C — Anti-AI Slop e simplificação UI/UX**:
  - Reduzir significativamente a quantidade desnecessária de cards por tela.
  - Eliminar cards aninhados, informações duplicadas e elementos decorativos excessivos.
  - Priorizar listas, tabelas, abas e hierarquia visual.
  - Simplificar navegação e localização de funcionalidades.
  - Avaliar busca global e atalhos.
  - Melhorar responsividade, acessibilidade e consistência, preservando funcionalidades existentes.
  - Utilizar seletivamente as skills globais do AI-HUB, sem substituir AI Slop por glassmorphism ou animações excessivas.
- **MM-2D — Central de ajuda**: tutoriais interativos e ilustrados, primeiros passos, FAQ, busca, ajuda contextual, solução de problemas, atalhos e assistente de dúvidas fundamentado na documentação real do produto.
- **MM-2E — Feedback**: sugestões, relatos de bugs, problemas de desempenho, respostas incorretas da IA, anexos opcionais, acompanhamento de status e painel administrativo protegido.
- **MM-2F — Homologação**: testes funcionais, segurança, isolamento entre contas, acessibilidade, desempenho, Chromium real, mobile, desktop, temas claro/escuro, comparação visual antes/depois e CI.

### 7.3 Exam Studio — Após a homologação integrada da MM-2, três sprints com checkpoints internos (planejamento futuro)
- **EX-1 — Criação e inteligência**: editor manual, banco de questões, geração por IA, quantidade de questões por tema, dificuldade, pontos individuais, importação de PDF/Word/Docs/formulários compatíveis, câmera/OCR, questões discursivas, justificativas, rubricas, percentual de adequação ao gabarito e correção assistida por IA.
- **EX-2 — Aplicação e fiscalização**: salas, convites, participantes, prazos, horários, duração, tentativas, salvamento automático, tela cheia, restrições de copiar/colar, marca-d'água, ocorrências de perda de foco, penalidades configuráveis, denúncias, notas, rankings e dashboard do organizador.
  - *Limite honesto obrigatório*: não prometer bloqueio absoluto de screenshots, identificação de aplicativos externos ou detecção confiável de autoria por IA; sinais de integridade devem sempre permitir revisão humana.
- **EX-3 — Multiplayer e gamificação**: modo estilo Kahoot, participantes simultâneos, ranking por pergunta, cronômetro sincronizado, pontuação por velocidade, equipes, batalhas, campeonatos, pódio e integração com revisão, flashcards, Tutor e Professor.

#### Dependências técnicas verificadas

A auditoria do escopo atual não identificou dependência técnica do Exam Studio em relação à Onda 5. A rota de criação de tentativa protegida já combina geração pelo `AIService`, quota e persistência em PostgreSQL. A correção usa a sessão autenticada e o `ExamAttemptServer`. OCR e presença autenticada em salas já existem como serviços próprios. A associação entre avaliação e tentativa no servidor, a autorização dos participantes e o controle de tempo e pontuação no servidor para multiplayer continuam sendo trabalho da trilha Exam Studio.

Se uma etapa vier a usar extensões executáveis de terceiros, esse uso dependerá dos controles aplicáveis da Onda 5, incluindo permissões, revisão de licença e privacidade, assinatura e sandbox. O escopo registrado para EX-1 a EX-3 admite implementação com componentes próprios, e as flags de skills e ferramentas permanecem desativadas.

Referências internas: [rota de tentativa](../src/app/api/exam/attempt/route.ts), [correção de prova](../src/app/api/exam/grade/route.ts), [OCR](../src/features/extraction/OCRService.ts), [presença em salas](../src/server/collaboration/PresenceService.ts), [vínculo avaliação↔tentativa](SPRINT_45_STATUS.md).

### 7.4 Onda 5 — Ecossistema extensível (planejamento futuro)

Após EX-3, com as pré-condições de segurança da §3.

### 7.5 MON-1 — Monetização futura (trilha independente — planejamento futuro)
- **Independência de trilha**: `MON-1` é uma trilha independente, cuja implementação depende de autorização específica do proprietário; a ausência ou postergação da monetização **não bloqueia** `EX-1..EX-3`, `Onda 5` ou os 11 módulos futuros de longo prazo (§7.6).
- Planos **Free** e **Plus**, anúncios discretos, anúncios recompensados opcionais para liberar utilizações adicionais e assinatura sem anúncios com limites ampliados.
- Controle de benefícios, quotas e permissões no servidor; integração futura de pagamentos e assinaturas; painel administrativo de consumo e receita; prevenção de fraude em recompensas; privacidade, consentimento e LGPD.
- *Restrições obrigatórias*: não inserir anúncios durante provas, aulas narradas, respostas da IA ou competições; não bloquear acesso aos materiais já criados; não definir preços ou limites comerciais definitivos sem aprovação do owner.

### 7.6 Módulos futuros aprovados (expansão de longo prazo — planejamento futuro)

> Todos os módulos abaixo dependem de autorização explícita por etapa, orçamento controlado e reaproveitamento dos motores existentes (sem duplicar pipelines de IA, armazenamento, autenticação ou quotas).

| Módulo | Funcionalidades previstas | Dependências | Critérios de aceite |
|---|---|---|---|
| **GAME-1** — Gamificação base | XP determinístico por atividade concluída, níveis, moedas virtuais não-monetárias, missões diárias/semanais, sequência de estudo e conquistas verificáveis. | `EX-3` (eventos de desempenho/pontuação), `LearningService` e persistência por conta (PostgreSQL + isolamento A→B). | Regras de pontuação determinísticas e auditáveis no servidor; anti-farm básico (idempotência por evento); isolamento total entre contas; opt-out visual respeitando acessibilidade/reduced-motion; zero pay-to-win. |
| **GAME-2** — Minijogos educacionais | Minijogos curtos de revisão ativa (associação de conceitos, memória, velocidade de cálculo/fórmulas, montagem de etapas e caça-conceitos) alimentados pelo conteúdo real do estudante. | `GAME-1` (recompensas/progresso), `EX-1` (banco de questões), `Flashcards` e `ErrorNotebook`. | Rodadas executam offline/local sem custo extra de IA; pontuação integrada a `GAME-1` e revisão espaçada; operável por teclado em `320..1440 px`; sem animações intermitentes/vestibulares. |
| **GAME-3** — RPG, mascotes e cidade evolutiva | Progressão em modo RPG pedagógico, mascotes acompanhantes, árvore de habilidades por disciplina, aventuras temáticas baseadas em trilhas de estudo e cidade/base evolutiva desbloqueada por metas reais. | `GAME-1`, `GAME-2`, `KnowledgeGraph` e `StudyProgressPanel`. | Progresso 100% vinculado a estudo concluído (sem monetização predatória/loot boxes); persistência versionada por conta; desempenho fluido em dispositivos modestos com modo simplificado/reduced-motion. |
| **SIM-1** — Laboratórios virtuais, simulações e Study Lens | Simulações interativas multidisciplinares (física, química, biologia, matemática e circuitos) e **Study Lens** (inspeção visual guiada de imagens, diagramas, equações e páginas via câmera/upload + OCR). | `MM-2A` (simulações/fluxogramas), `LabWorkspace`, `OCRService` e `ExtractionPipeline`. | Simulações determinísticas no cliente sem serviços pagos; controles acessíveis por teclado e legendas; Study Lens preserva privacidade local/sessão e oferece revisão manual antes de salvar. |
| **SIM-2** — Simuladores profissionais | Simuladores práticos orientados a cenários reais de profissões e disciplinas técnicas (casos clínicos/jurídicos/engenharia/negócios, troubleshooting guiado e tomada de decisão com feedback estruturado). | `SIM-1`, `EX-1` (rubricas e correção assistida) e `Intelligence Engine`. | Cenários com rubricas claras, justificativas rastreáveis e controle estrito de quotas/BYOK quando houver IA; persistência isolada por conta; validação integral de saídas estruturadas. |
| **MEDIA-1** — Estúdio multimodal de mídia educativa | **Cinema** (roteiros e apresentações narradas sincronizadas), **Comics** (quadrinhos educativos), **Wiki** (enciclopédia pessoal estruturada), **Stories** (revisão em cartões curtos), aulas visuais, apresentações e infográficos. | `MM-2A`, `MM-2B` (`Academy Studio`), `export/pdf` e `export/pptx`, `TeacherNarrationService` (áudio existente). | Reutiliza `Academy Studio` e exportadores existentes sem criar segundo motor; fontes citadas do material do aluno; acessibilidade com texto alternativo/transcrição; zero geração de podcast social. |
| **IA-2** — Novos modos de inteligência artificial | Novos modos pedagógicos especializados (ex.: debatente crítico, entrevistador técnico, revisor de redação/argumentação, tutor de revisão intensiva e síntese comparativa multi-fonte) sobre o mesmo `Intelligence Engine`. | `Lotes C–E` (`SkillRegistry`, `SkillBudgetExecutor`, `ToolGateway`, `AL-1`, `AL-2`) e `EX-1` (rubricas). | Opera exclusivamente via `withAIQuota` + `QuotaService` (sem dupla reserva); respeito integral a BYOK, opt-out de memória e consentimento de fallback; flags controladas e catálogo auditável. |
| **STUDIO-1** — Estúdio acadêmico e autoral | Suítes especializadas para **TCC**, **Research** (revisão bibliográfica e fichamento), **ABNT** (formatação e citações), **Presentation** (defesas e seminários) e **Project** (planejamento e entregas). | `Academy Studio` (`MM-2B`), `export/pdf`/`pptx`, `ExtractionPipeline` e `RetrievalService`. | Reutiliza persistência com controle de revisão (`StudioStorage`) e exportadores existentes; citações rastreáveis às fontes importadas; sem fabricar referências bibliográficas inexistentes. |
| **STUDIO-2** — Estúdios técnicos e de domínio | Ambientes práticos integrados de **Code**, **Career** (portfólio/entrevistas), **Language** (prática escrita/oral com áudio existente), **Math**, **Data**, **Network** e **SQL**. | `LabWorkspace` (`sql.js`, sandbox Worker), `STUDIO-1`, `SIM-1` e `ToolGateway`. | Execução local/sandbox isolada (mantendo `js_execution` bloqueada no chat geral); reutiliza `Lab` e `KaTeX` existentes; testes determinísticos de segurança/CSP e isolamento A→B. |
| **KNOW-1** — Segundo cérebro, grafo, Study Room e inteligência acadêmica | Segundo cérebro unificado (notas ligadas, backlinks, revisão), grafo de conhecimento interativo, evolução da **Study Room** privada colaborativa e painéis de inteligência acadêmica longitudinal. | `KnowledgeGraph`, `study_rooms` (colaboração privada existente), `LongTermMemoryStorage`, `AnalyticsEngine` e `AL-1`. | Sem transformar em rede social pública; isolamento estrito por conta e permissões de sala (`room_members`); opt-out de memória respeitado; busca rápida e responsiva sem duplicar IndexedDB. |
| **CREATOR-1** — Editor visual de ferramentas e experiências educacionais | Editor visual no-code/low-code para professores e estudantes criarem trilhas, templates de exercícios, simuladores declarativos e fluxos educacionais reutilizáveis localmente ou em salas privadas. | `Onda 5` (governança de extensões, permissões e sandbox), `EX-1`, `STUDIO-1` e `SIM-1`. | Artefatos estritamente declarativos ou executados sob sandbox/permissões da Onda 5; zero execução arbitrária fora de sandbox; exportação/importação validada por schema; sem loja/marketplace. |

### 7.7 Exclusões obrigatórias e funcionalidades preservadas

- **Exclusões explícitas (fora do roadmap — NÃO implementar)**:
  - **Campus Virtual** (ambientes institucionais/LMS abertos ou mundos virtuais sociais).
  - **Rede Social Acadêmica** (feeds públicos, perfis públicos, seguidores, curtidas ou mensagens abertas).
  - **Marketplace** (loja de compra/venda de conteúdos, plugins ou templates entre usuários).
  - **Study Podcast** (plataforma/feed de podcasts ou publicação de episódios).
- **Funcionalidades existentes obrigatoriamente preservadas**:
  - **Áudio existente**: aulas narradas do Professor (`TeacherNarrationService`, `useTeacher`, `/api/teacher/audio-lesson`), síntese/reconhecimento de voz (`useVoice`) e transcrição de mídia (`MediaTranscriptionService`).
  - **Colaboração privada**: salas de estudo privadas (`study_rooms`, `room_members`, convites e presença autenticada).
  - **Multiplayer**: modo competitivo e gamificado de avaliações planejado em **EX-3**.

### 7.8 Aproveitamento seletivo das capacidades AI-HUB 28.1–28.3 (recursos de desenvolvimento)

> **Regra de governança e ordem**: esta seção é **complementar** e **não cria nova onda** nem reabre a `MM-2` (encerrada em `22ea0d1`). Permanece integralmente preservada a ordem obrigatória **`EX-1E → EX-2 → EX-3 → Onda 5 → módulos futuros aprovados`** (§7.1), com **`MON-1` independente**. Nenhuma referência, skill externa, plugin ou MCP catalogado no AI-HUB torna-se dependência obrigatória do StudyAI.
> **Separação produto × ambiente de desenvolvimento**: o runtime do produto StudyAI preserva exatamente suas **33 skills pedagógicas** e **10 ferramentas internas** (flags desligadas por padrão). As **114 skills canônicas instaladas** em `D:\AI-HUB\Skills` (subconjunto verificado de **555 entradas catalogadas** em `G:\AI-DATA\Skills\CATALOG.json`) são exclusivamente recursos de engenharia/desenvolvimento para apoiar especificação, implementação e QA, nunca funcionalidades embutidas no produto.

| Classificação (AI-HUB 28.1–28.3) | Capacidade e disponibilidade real | Etapa aplicável | Dependências | Riscos e limites conhecidos | Critérios de aceite |
|---|---|---|---|---|---|
| **Skills de design, movimento e QA visual** (`design-system`, `x-design-review`, `continuous-ui-transitions`, `ui-motion-patterns`, `motion-accessibility`, `ui-visual-qa`) | **Instaladas e disponíveis** em `D:\AI-HUB\Skills` (parte das 114 canônicas; invocação funcional validada em 28.3). | `EX-1E`, `EX-2`, `EX-3`, `MEDIA-1`, `STUDIO-1`, `GAME-1..3` | Tokens semânticos e componentes já presentes no StudyAI; Playwright/Chromium local. | Risco de importar estética externa, adicionar bibliotecas desnecessárias ou quebrar `prefers-reduced-motion` / temas light, dark e AMOLED. | Reaproveitar componentes existentes sem novas dependências estéticas; validar teclado, `reduced-motion`, 360/768/1280 px sem overflow e inspeção visual em Chromium. |
| **Navegação de código e análise de impacto** (`ripgrep`, `Serena`, `CodeGraph --no-telemetry`) | `rg` e `Serena` instalados no PATH; `CodeGraph` v1.6.7 validado em `D:\AI-HUB\Tools\CodeGraph-Pilot` (MCP somente leitura, telemetria desligada). | `EX-1E`, `EX-2`, `EX-3`, `Onda 5` | Política `TOOL_SELECTION_POLICY.md`; autorização explícita antes de indexar projetos protegidos. | Redundância entre ferramentas equivalentes; indexação não autorizada do repositório protegido; nunca assumir economia de tokens sem medição real no provedor. | Selecionar uma ferramenta primária por tarefa (`rg` para buscas exatas; `Serena`/`CodeGraph` apenas quando houver benefício estrutural comprovado); telemetria desativada. |
| **Documentação e controle de ruído de contexto** (`Context7`, `RTK`, `Headroom`) | `RTK` instalado no PATH; `Headroom` disponível via MCP; `Context7` sob demanda para APIs externas. | `EX-1E` (exportação), `EX-2`, `EX-3`, `STUDIO-2`, `SIM-1` | Uso seletivo apenas em logs extensos ou documentação de libs já adotadas. | Compressão local de bytes/caracteres **não** comprova redução de faturamento; filtragem excessiva pode ocultar stack traces sutis. | Usar somente quando houver log/contexto extenso real; preservar saída bruta em depuração; proibido reportar economia de tokens sem medição oficial do provedor. |
| **Descobertas Hermes e orquestração multiagente** (`Hermes Pulse` no perfil `radar`, `GenUI`/`Accent Picker`, delegação `ai-hub-orchestrator`, `OpenBot`) | `Hermes Pulse` restrito ao perfil `radar` (0 crons); `GenUI`/`Accent Picker` pendentes de validação GUI manual; **`OpenBot` bloqueado** pelo gate de isolamento (`defaultAutoApprove=true`). | Pesquisa de mercado/stack (`Onda 5`, `IA-2`, `SIM-1`, `CREATOR-1`) — **opcional** | Homologação prévia do cliente e revisão de isolamento/quota antes de qualquer delegação. | Limites de cota HTTP 429 em clientes externos; `OpenBot` não homologado; proibição de habilitar serviços pagos ou crons autônomos sem aprovação. | Delegação estritamente opcional e proporcional (Planner–Executor–Verifier); `OpenBot` mantido fora de produção/repo até aprovação do gate de isolamento; custo adicional R$ 0. |
| **Referências visuais, componentes e catálogo de pesquisa** (`Twitter-AI-Research`, `CATALOG.json` com 555 entradas) | **Catalogadas sob demanda** (não instaladas no StudyAI; 11 MCPs pagos/créditos mantidos desabilitados; 6 skills bloqueadas por política). | `EX-2`, `EX-3`, `MEDIA-1`, `SIM-1`, `KNOW-1` | Auditoria prévia de licença, segurança, manutenção e compatibilidade antes de qualquer adoção. | Tratar referências sociais como prova técnica; arrastar dependências pesadas/pagas ou padrões incompatíveis com Clean & Functional. | Nenhuma referência vira dependência obrigatória; adoção exige justificativa de valor, licença compatível, custo R$ 0 e evidência em testes reais sem retries. |
