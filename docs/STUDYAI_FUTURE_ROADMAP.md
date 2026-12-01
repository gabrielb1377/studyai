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

> **Regra de escopo**: os blocos `MM-2`, `Onda 5`, `Exam Studio (EX-1..EX-3)` e `MON-1` abaixo são **planejamento futuro registrado por decisão do owner**. Nada além do lote explicitamente autorizado está liberado para implementação. O estado vivo de execução permanece exclusivamente em `CURRENT_HANDOFF.md`.

### 7.1 Ordem obrigatória de execução

Em 29/11/2026, o proprietário aprovou antecipar o Exam Studio em relação à Onda 5. A decisão anterior, de 28/11, colocava a Onda 5 antes de EX-1 a EX-3. A revisão muda a prioridade e preserva o escopo de cada etapa.

1. **Conclusão dos Lotes A–E** da Integração V1.3 (tornar os motores entregues nas Ondas 1–4 utilizáveis com segurança, isolamento de contas e feature flags controladas).
2. **Integração e homologação definitiva da MM-2** (`MM-2A`..`MM-2F`).
3. **EX-1 — Exam Studio: criação inteligente de provas.**
4. **EX-2 — Exam Studio: aplicação, segurança, monitoramento e resultados.**
5. **EX-3 — Exam Studio: multiplayer, ranking e gamificação.**
6. **Onda 5 — Ecossistema extensível.**
7. **MON-1 — Monetização Free e Plus.**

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

### 7.5 MON-1 — Monetização futura (planejamento futuro)
- Planos **Free** e **Plus**, anúncios discretos, anúncios recompensados opcionais para liberar utilizações adicionais e assinatura sem anúncios com limites ampliados.
- Controle de benefícios, quotas e permissões no servidor; integração futura de pagamentos e assinaturas; painel administrativo de consumo e receita; prevenção de fraude em recompensas; privacidade, consentimento e LGPD.
- *Restrições obrigatórias*: não inserir anúncios durante provas, aulas narradas, respostas da IA ou competições; não bloquear acesso aos materiais já criados; não definir preços ou limites comerciais definitivos sem aprovação do owner.
