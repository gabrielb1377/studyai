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

Typecheck, lint, build e `git diff --check` passaram. MM-2A foi consolidada em `28c3b48d0f70345b128fa36e3f4404bfa588eb4f`.

## MM-2B — Academy Creation Studio

A Academy persiste estudos e conteúdos no IndexedDB com escopo por conta. O fluxo de geração já cria estrutura, aulas e prática e grava o resultado ao final. O Studio persiste documentos versionados, com edição, reordenação, duplicação, templates, exportação e publicação na Biblioteca. O Study Engine continua sendo a origem do progresso de aprendizagem. Tutor e Professor já consomem conteúdos da Academy e materiais da Biblioteca pelos fluxos existentes.

O plano de curso usa o documento do Studio e seus blocos versionados. A disciplina e o tema central vêm do estudo, assim como nível, profundidade, idioma e duração, configuráveis na criação do estudo. O plano oferece prévia de temas e aulas, objetivo, pré-requisitos, evidências indicadas pelo autor, metodologia, exemplos, exercícios, dificuldade e avaliação. As três modalidades compartilham o editor. Na manual, a criação e a edição são locais. Nas modalidades assistida e híbrida, o autor escolhe a aula, solicita uma proposta e decide se vai aplicá-la. Na híbrida, pode partir de conteúdo escrito à mão. O contador do curso informa quantas aulas já têm conteúdo, sem alterar o progresso de aprendizagem.

A assistência usa a rota existente, autenticação, CSRF, sessão ativa e quota. Cada solicitação trata uma aula e usa limite de 2.048 tokens de saída. Cancelar descarta a proposta do cliente e pede o cancelamento da requisição. Uma operação já iniciada pelo provedor pode consumir quota. O rascunho aceito fica no documento, que pode ser reaberto após refresh, enquanto a proposta ainda pendente deve ser solicitada novamente. Propostas atrasadas são descartadas na troca de sessão, e uma edição da seção pendente na fila é verificada antes de aplicar a sugestão.

A prévia das aulas reutiliza o renderizador Markdown seguro e o subconjunto Mermaid da MM-2A. Exercícios e avaliações propostos são conteúdo editável do Studio. Fonte indicada pelo autor é anotação de contexto e não é extraída, indexada ou verificada na geração. Simulações locais continuam no Laboratório. A homologação com os novos contextos, as ferramentas dos chats e provedores reais permanece dependente dos Lotes A–E.

### Evidência do checkpoint MM-2B

- Chromium com `--retries=0 --workers=1`: 22 aprovados, 0 falhas, 0 skips. Inclui `mm2b-course-studio`, `academy-studio`, `mm2a-learning-experience`, `sprint51a-manual-studio`, `sprint51c2-conflict` e `sprint51c2-session`.
- Foram verificados teclado e movimento reduzido, tema claro em 390 px e escuro em 1366 px, persistência após reload, cancelamento, limite simulado de quota e confirmação de uma aula. A inspeção do IndexedDB confirmou isolamento A → B → A com os mesmos IDs de estudo e documento e ausência de gravação após logout.
- Capturas inspecionadas em `test-results/mm2b-checkpoint`: `curso-manual-mobile.png` e `proposta-curso-desktop-escuro.png`. A primeira execução teve 2 aprovações e uma falha de carregamento do chunk do Studio durante Fast Refresh. A bateria final rodou sem editar o código durante os testes.
- Typecheck, lint (44 avisos preexistentes, zero erros), build e diff check passaram. Custo adicional de R$ 0 com respostas de IA simuladas. O checkpoint da MM-2B é o commit que introduz esta seção na branch `feature/mm2-learning-experience`. MM-2C ainda não iniciada.
