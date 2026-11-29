# StudyAI — MM-2 e continuidade da integração

O proprietário pausou a integração V1.3 nos Lotes A–E para executar o recorte independente da MM-2A. O roadmap canônico continua em `docs/STUDYAI_FUTURE_ROADMAP.md`. A MM-2 foi separada no worktree `D:\studyai-mm2`, branch `feature/mm2-learning-experience`, a partir de `de68844b234588ca336d85854cc5945ef686def6`.

## Retomada pelo Claude Code

Voltar ao worktree `D:\studyai`, branch `v1.3-development`, no checkpoint `de68844`. Ler o `CURRENT_HANDOFF.md` desse worktree antes de editar. A CI `46298574134` encerrou em 5/6. O shard 2 expirou no logout de `tests/product-polish.spec.ts`; o ajuste de diagnóstico desse teste está local, sem commit. A busca global também falhou localmente com o pedido de `/configuracoes` pendente. Preservar o diff e os traces em `test-results/stability-logout`, `test-results/stability-logout-warm` e `test-results/stability-gate-round3`. As configurações de agentes e a branch experimental de S3 pertencem ao ambiente anterior. Lote A segue aberto, com B–E aguardando o gate e a retomada autorizada.

## Auditoria e dependências

| Checkpoint | Classificação | O que já existe e o limite |
| --- | --- | --- |
| MM-2A | Parcialmente dependente | O Studio já tem fluxogramas, mapas mentais, linhas do tempo e exportação. O Professor já oferece aula narrada. MathLab já calcula e plota dados. Visualizações locais e a prévia do subconjunto Mermaid são independentes. Geração multimodal pelos motores nos chats depende dos contextos e integrações dos Lotes B–D. |
| MM-2B | Parcialmente dependente | Academy já cria estudos e materiais, e o Studio permite edição manual, templates e publicação. Melhorias manuais podem reaproveitar esses contratos. Personalização baseada nos novos contextos e capacidades dos motores depende dos Lotes B–D. |
| MM-2C | Independente para UI | Há busca global, sidebar, navegação inferior no mobile e modos de experiência. Componentes de `src/components/ui`, títulos, feedback e tokens dos temas sustentam refinamentos sem trocar persistência. A intermitência de busca em desenvolvimento permanece com o Lote A. |
| MM-2D | Parcialmente dependente | Central de Ajuda já tem busca, FAQ, guias contextuais e onboarding. Conteúdo e navegação podem avançar com a documentação atual. Assistente contextual integrado deve aguardar o contrato dos chats e a homologação de privacidade. |
| MM-2E | Parcialmente dependente | A Central de Ajuda já envia feedback e relatos a uma rota existente. Anexos e acompanhamento administrativo exigem contrato de armazenamento, propriedade e autorização. A homologação desses caminhos deve considerar os resultados da integração. |
| MM-2F | Bloqueada para homologação integrada | Verificações locais da MM-2 podem avançar. A homologação definitiva requer o fechamento dos Lotes A–E. |

## Recorte MM-2A

Tutor e Markdown do Laboratório usam o parser limitado do Studio e um SVG React para renderizar fluxogramas. A mesma prévia preserva conexões no modo Mermaid do Laboratório. A descrição textual lista nós e conexões, e a fonte permanece consultável, inclusive quando a sintaxe é incompatível. Mapas mentais e linhas do tempo continuam disponíveis no Studio.

O Laboratório inclui uma simulação local de lançamento oblíquo. Ela compara ângulo, alcance e altura com parâmetros explícitos e usa controles de reprodução, pausa e velocidade. O controle manual de tempo mantém os dados acessíveis com movimento reduzido. O estado é transitório e as fórmulas são fixas. A implementação não usa IA, código fornecido pelo usuário, APIs ou persistência. Visualização 3D permanece fora deste recorte porque o fenômeno tem representação bidimensional suficiente.

## Validação local

O Chromium verificou teclado, reprodução e pausa, velocidade, tema claro e escuro, viewport mobile, movimento reduzido e os valores da trajetória. A regressão autenticada A → B → A e os testes de segurança do parser passaram na primeira bateria. A regressão de SQLite, Markdown, Mermaid e HTML passou na bateria final após ajustar o seletor ao texto do SVG.

A falha original tinha duas causas de layout. O painel ficava com a altura restante de um grid fixo, que chegou a 153 px a 375 px de largura. A 320 px, ícone, recuos e largura mínima do SVG também cortavam a figura. A conversa agora tem área própria de rolagem no mobile e os recuos deixam mais espaço para o gráfico. A asserção de 160 px foi preservada.

O checkpoint passou com 7 aprovações, 0 falhas e 0 skips. Foram verificadas as larguras 320, 360, 375, 390, 768 e 1280 px, com rolagem até o gráfico, leitura dos dois ramos, teclado, descrição e fonte, sem overflow horizontal na página. As capturas estão no diretório ignorado `test-results/mm2a-checkpoint-final`. O teste autenticado passou apesar de mensagens `ECONNRESET` no servidor de desenvolvimento.

Typecheck, lint, build e `git diff --check` fazem parte do checkpoint. O trabalho permanece no worktree da MM-2.
