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
- Typecheck, lint (44 avisos preexistentes, zero erros), build e diff check passaram. Custo adicional de R$ 0 com respostas de IA simuladas. Checkpoint da MM-2B: `b30a0146a7f36fd3ba1fad2edf3cfee2ff5f5637`.

## MM-2C — Navegação e simplificação visual

A auditoria observou as dez áreas no Chromium em tema claro a 390 px e escuro a 1440 px. As capturas com a conta offline e sem dados servem para comparação visual. A validação funcional também criou dados sintéticos locais. O redesenho reutiliza os tokens, controles, foco e estados do StudyAI.

| Prioridade | Área e evidência | Alteração |
| --- | --- | --- |
| P1 | Professor: no mobile, o botão da aula deixava a descrição com largura de poucas palavras por linha. | Texto e ação ocupam linhas próprias em telas estreitas. Preferências, comandos e controle de aula permanecem acessíveis. |
| P1 | Ctrl+K: páginas e atalhos repetiam destinos. Quiz e Flashcards iam apenas para o Estudo genérico. | Pesquisa sem acentos e por termos, resultados agrupados, links para ferramentas, foco com setas e ativação por Enter. O catálogo usa as rotas existentes e descarta resultados de outra sessão. |
| P1 | Biblioteca: busca, visualização, filtros e acesso ao estudo ocupavam filas separadas no topo. | Filtros e visualização dividem uma fila quando há espaço. Acesso à matéria completa no cabeçalho e uma única ação de importação no estado vazio. As três visualizações e os filtros seguem acessíveis. |
| P1 | Navegação: lista longa sem divisões e rótulo Biblioteca cortado no mobile. | Quatro grupos por tarefa, acesso direto às rotas existentes, rolagem na lateral e coluna maior para Biblioteca. Ajuda continua com acesso direto e também aparece no Ctrl+K. |
| P2 | Dashboard e Aprendizagem: quatro cards por resumo, inclusive quando vazios. | Seções separadas por linhas, com métricas e atalhos preservados. O Dashboard mantém a ação principal de retomada e importação em destaque. |
| P2 | Academy e Provas: estados vazios com ilustrações grandes e bastante espaço. A Academy repetia a abertura do mesmo conteúdo na ação Ouvir. | Estado vazio compartilhado e mais curto. Estudos da Academy em lista com metadados e ações. O player continua no visualizador acessível por Abrir conteúdo. |
| P2 | Tutor e Estudo: rótulos duplicavam o modo e a disciplina; o retorno contextual já tinha contrato definido. | Cabeçalho do Tutor mais curto, painel sem sombra e caminho direto para Professor. Cabeçalho do Estudo com título e breadcrumb mais compactos, mantendo os destinos de retorno. |
| P2 | Laboratório e Configurações: espaço vazio acima das ações de prática e categorias fora da primeira dobra horizontal. | Estado vazio compacto no Lab e categorias com quebra de linha no mobile, mantendo a seleção persistida e o editor existente. |

Comparação local em `test-results/mm2c/before` e `test-results/mm2c/after`. A contagem em `measurements.json` é uma aproximação reproduzível de blocos visíveis com borda e arredondamento dentro de `main`, excluindo botões, links e campos. A 390 px, Dashboard 16 → 12, Biblioteca 3 → 1, Academy 1 → 0, Tutor 4 → 4, Professor 7 → 6, Estudo 0 → 0, Provas 2 → 0, Laboratório 2 → 1, Aprendizagem 6 → 0 e Configurações 8 → 7. O número é descritivo e inclui elementos decorativos que não eram componentes `Card`.

Foram removidas duas ações com destino duplicado nas telas auditadas: a segunda entrada de importação na Biblioteca vazia e a segunda entrada que abria o visualizador na Academy. A simplificação reutiliza um estado vazio compartilhado entre as telas existentes e a Academy, o cabeçalho compartilhado, tokens de superfície, foco, borda e tipografia.

Da busca aberta, uma seleção vai ao Professor, Studio, Flashcards ou Quiz. O fluxo anterior levava da busca ao Tutor ou Estudo e exigia selecionar Professor ou abrir a ferramenta em seguida. Studio tinha um passo adicional pela página Academy. As URLs e os links contextuais permanecem válidos. A homologação conjunta segue condicionada aos Lotes A–E, inclusive o risco histórico de navegação em desenvolvimento. Custo adicional de R$ 0.

### Validação de navegação, persistência e isolamento

- Matriz inicial com `--retries=0 --workers=1`: 36 aprovações, 3 falhas e 0 skips. Passaram regressões da Academy, MM-2A, os casos manual e híbrido de MM-2B, a separação de materiais na Biblioteca, a navegação contextual da Semana de Prova e os testes de contraste computado do Dashboard e de Configurações em Claro, Escuro e AMOLED.
- O novo teste mostrou que, ao fechar o menu aberto por “Mais”, o foco voltava ao disparador do cabeçalho. O menu passou a guardar o ID do botão que o abriu. Na rodada focada, os dois novos casos, o retorno de foco do cabeçalho, a Ajuda e a navegação em 768 px passaram. Resultado da rodada: 7 aprovados e 1 falha.
- As falhas de Fundação e da MM-2B no runner visual ocorreram durante o preparo de sessão, antes do conteúdo em teste. Os traces registraram requisições de autenticação ainda pendentes ou cadastro concluído perto do limite da asserção. Fundação passou isoladamente. O teste autenticado A → B → A da MM-2B passou com o runner padrão e o warm-up do projeto, sem mudar a asserção ou habilitar retries. Os traces originais estão preservados em `test-results/mm2c/regressions` e `test-results/mm2c/recheck`.
- A varredura final reuniu 140 medições de 10 áreas, 7 larguras (320, 360, 390, 768, 1024, 1280 e 1440 px) e 2 temas. Nenhum overflow horizontal do documento ou exceção de página foi observado. O Chromium emulou movimento reduzido. Há 20 pares de capturas offline e duas capturas adicionais da busca. Dispositivos físicos e leitores de tela permanecem fora desta validação.
- Typecheck, lint (44 avisos preexistentes, zero erros), build e `git diff --check` aprovados. Navegação e busca estão em `e03edd91ebc97209b0314834df421d043d0e774c`. A simplificação de páginas e as evidências acompanham o commit que introduz esta seção.

## MM-2D — Ajuda e primeiros passos

- A Central mostra o guia da tela atual dentro do diálogo. O conteúdo vem do mesmo catálogo usado na busca do Ctrl+K. A pesquisa encontra títulos, termos e instruções, ignora acentos e permite limpar a consulta. O foco acompanha a abertura do artigo e a volta ao índice.
- Novos guias descrevem planejamento de curso no Studio, aula com o Professor e práticas no Laboratório. Flashcards, Quiz e Mentor abrem a ferramenta no estudo atual. A FAQ esclarece armazenamento local, sincronização, modo offline e o uso de texto como contexto de IA.
- O onboarding pode ser reaberto pela Ajuda ou pelas Configurações. Adiar ou fechar descarta alterações pendentes. Concluir grava as preferências da sessão ativa e oferece caminhos para importar um material ou começar pela Academy.
- Guias e FAQ são locais. Um assistente de ajuda baseado nos novos contextos segue dependente dos Lotes A–E. O formulário existente de feedback continua acessível na Central.

Chromium com `--retries=0`: 10 aprovações na bateria final de Ajuda, onboarding e regressões, mais 1 teste de perfil com sessão e API simuladas. O cenário de perfil verificou as preferências preexistentes, o escopo da conta e AMOLED aplicado apenas no dispositivo. A bateria principal verificou rolagem a 390 e 1280 px, navegação por teclado, recuperação do foco, primeira entrada offline, importação inicial e Academy. As capturas inspecionadas a 320 e 360 px estão em `test-results/mm2d/final`. Custo adicional de R$ 0.

Typecheck, lint (zero erros, 44 avisos preexistentes), build e `git diff --check` aprovados. O checkpoint da MM-2D é o commit que introduz esta seção. A MM-2E permanece pendente.

## MM-2C — pendências transferidas à MM-2F

A implementação da MM-2C está concluída, com homologação parcial. Permanecem preservados os commits `e03edd9` e `9d5a8ea` e as evidências em `test-results/mm2c`.

- Reexecutar integralmente a bateria de 39 testes, sem retries.
- Validar as intermitências de preparação de sessão após integração com os Lotes A–E.
- Testar com leitor de tela.
- Validar em aparelho físico, quando disponível.
- Revisar visualmente as telas modificadas no ambiente integrado.

## MM-2E — Central de Feedback

A auditoria encontrou o formulário Beta ligado a SMTP, a Central de Ajuda e as ações compartilhadas de resposta do Tutor e Professor. O canal Beta não grava histórico. Os papéis de administração encontrados são de salas e não dão acesso global. A nova central reutiliza cookies, sessão ativa, CSRF, confirmação de dono e rate limiting do projeto. Usa a conexão PostgreSQL existente, sem chamar IA ou SMTP. Os relatos do canal Beta seguem separados e não aparecem em Meus relatos. Nesse canal, a inclusão da tela passa a ser opcional e vem desmarcada.

O fluxo autenticado aceita sete categorias, campos opcionais de reprodução e rota reconhecida com consentimento. A ação “Avaliar resposta” usa o mesmo formulário para Tutor e Professor, com avaliação positiva ou negativa, motivo e comentário. A ação leva somente o rótulo do assistente. Conversas, respostas, IDs de mensagens, arquivos, URL completa, dispositivo e navegador ficam fora do payload estruturado. O usuário pode consultar, filtrar e retirar relatos ainda recebidos.

A migração `migrations/0004_mm2e_feedback_reports.sql` cria as tabelas de relatos e eventos. Deve ser aplicada explicitamente depois do schema base. `FEEDBACK_ADMIN_USER_IDS` aceita IDs de contas separados por vírgula e deve ser configurada somente no backend. Com a lista vazia, nenhuma conta administra relatos. A consulta administrativa tem busca, filtros, indicadores, prioridade, status, nota privada, resposta e vínculo manual de duplicidade. Controle de revisão e transação preservam o histórico. O proprietário recebe somente status e respostas públicas. Retirar exclui o relato recebido; exclusão da conta remove seus relatos e eventos por cascata. Não há expiração automática nem integração com backups do Workspace.

Anexos permanecem pendentes. A rota de arquivos atual exige o proprietário autenticado e não autoriza a equipe a acessar um arquivo vinculado a um relato. Antes de oferecer anexos, é necessário homologar acesso privado por vínculo, validação dos formatos e remoção do objeto com a retirada e exclusão. O novo backend precisa da migração explícita, PostgreSQL e configuração administrativa no ambiente alvo. A homologação integrada depende dos Lotes A–E. Nenhuma alteração remota foi realizada.

Três testes focados passaram sem retries, com Chromium e PostgreSQL 18 descartável. Verificaram criação idempotente, CSRF, contas distintas, autorização administrativa, limites de corpo e frequência, campos de diagnóstico, renderização de texto, resposta pública e nota privada, retirada, falha e reenvio, logout durante resposta pendente e A → B → A. Uma transação sintética confirmou que excluir a conta remove o relato e os eventos. As capturas de 375 px claro e 1366 px escuro estão em `test-results/mm2e/recheck`. O aviso preexistente de armazenamento foi dispensado pelo botão da interface nos testes, sem alterar o componente compartilhado.

As regressões selecionadas do Tutor, Lab, Academy e Ajuda tiveram 14 aprovações e uma falha causada por HTTP 429 de cadastro no banco descartável compartilhado pelas baterias. Após limpar apenas a janela de cadastro da fixture, o cenário autenticado da Academy passou isoladamente, sem relaxar a asserção ou repetir a bateria integral da MM-2C. Logs em `test-results/mm2e`. PostgreSQL e servidor Next.js da tarefa foram encerrados. Custo adicional de R$ 0.

Typecheck, lint (zero erros, 44 avisos preexistentes), build e `git diff --check` passaram. Backend e migração em `15d66488b0598739c057c0ca9b40ec2bacf18fbe`. Interface e testes acompanham o commit que introduz esta seção. A MM-2F continua pendente.
