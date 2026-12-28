# StudyAI · Caderno digital

## Direção
A abertura funciona como uma mesa de estudo. Uma ilustração de páginas em perspectiva identifica a área de retomada. O título do conteúdo orienta a leitura, a próxima ação vem logo abaixo. Os números pertencem ao histórico do estudante. Na primeira visita, explicar como começar e oferecer importação.

## Cor e contraste
No escuro, usar fundo #090D16, papel #111827, elevação #161F33 e contorno branco a 8%. No claro, fundo #F5F7FC e papel branco. AMOLED mantém preto real. Usar #6366F1 para identidade e seleção, #4F46E5 no hover. Para texto branco pequeno escurecer a base do botão até atingir 4,5:1. Links usam tinta índigo adaptada ao tema. Esmeralda #10B981 indica acertos e conclusão, âmbar #F59E0B indica pendências e vermelho #EF4444 indica erros. Acompanhar cada estado com texto. Borda de controle e foco precisam de 3:1.

## Tipografia e composição
Fonte sans instalada. Títulos de página de 26 a 34 px, seção 19 a 22, corpo 16 com entrelinha 1,65, legendas 12 a 14. Números tabulares para medidas e tempo. Ritmo de 4 px, espaços de 8, 12, 16, 24 e 32. Leitura de até 72 caracteres por linha. Raios de 10 px nos controles e 16 px em painéis. Sombras apenas em camadas flutuantes. Listas e métricas compartilham divisórias simples.

## Navegação
A partir de 768 px, trilho lateral persistente com ícones, grupos Estudar, Praticar & Avaliar, Colaborar e Sistema, recolhível. Cabeçalho com busca Ctrl K, sessão, tema e perfil. Abaixo de 768 px, barra inferior com cinco destinos e Mais. Respeitar área segura, teclado e retorno do foco ao fechar o menu.

## Superfícies
- Início reúne retomada, acesso à biblioteca, resumo numérico, revisões e provas. Relatórios aprofundados depois das ações.
- Biblioteca usa busca dominante, filtros adjacentes e alternância de visualização. Estudo prioriza leitura, ferramentas em abas e controles contextuais.
- Tutor separa histórico, conversa e composição. Balões para quem pergunta, texto de leitura para respostas, código rolável. Seleção de provedor e modelo usa as preferências compartilhadas.
- Provas e Planejamento destacam próximos prazos. Academy e Laboratório reservam área contínua para criar e executar. Salas usa listas e discussão. Conta e Configurações agrupam campos por objetivo.
- Tabelas têm cabeçalho discreto e rolagem interna. Diálogos possuem título, fechamento acessível e ação principal. Campos têm rótulo persistente. Vazio oferece o próximo passo. Carregamento preserva espaço. Erros indicam como retomar e sucesso só aparece após confirmação.

## Interação e homologação
Foco externo de 2 px, seleção por forma e contraste, toque de 44 px, feedback de cor em 120 ms. Respeitar movimento reduzido. Validar 390 × 844 e 1440 × 900, teclado, temas, estado vazio e preenchido. Preservar rotas, IDs, nomes acessíveis, contratos, preferências e dados locais.

## Ordem das telas (V1.4)
- Início: retomada compacta com barra de progresso real; três indicadores em linha (revisões de hoje, sequência, semana); últimos temas; ações rápidas discretas (Importar PDF, Abrir Tutor, Nova Prova); painéis de acompanhamento depois.
- Biblioteca: busca e filtros em pílulas, ordem padrão por último acesso, puxar para atualizar no toque.
- Estudo: barra de ferramentas fixa (Material, Resumos, Flashcards, Quiz primeiro) e recolhimento opcional da navegação em leitura longa.
- Tutor: estado vazio com atalhos que só preenchem o campo; status do provedor no seletor; chips de página nas respostas com fontes.
- Títulos nunca exibem fragmentos monetários ou de numeração; caem para o nome do arquivo.

## Padrões de animação (V1.4)
- Somente transform e opacity, de 150 a 200 ms com desaceleração na entrada.
- Rota: fade com deslocamento curto. Cartões: escalonamento de 35 ms.
- Indicador deslizante na barra lateral, na barra inferior e nas ferramentas do Estudo.
- Flashcard: giro ao revelar e retorno tátil e textual ao avaliar.
- Carregamento de sessão em esqueleto, sem dados da conta antes da confirmação.
- Tudo desligado com movimento reduzido, do sistema ou da preferência do app.

## Módulos novos (V1.4)
- Caderno de erros com modo relâmpago; diagnóstico de lacunas na Semana de Prova.
- Pomodoro 25/5 ou 50/10 sobre a sessão de estudo.
- Áudio-resumo com a voz do navegador (gancho para TTS externo).
- Menu de seleção no leitor: explicar, criar flashcard, grifar.
- Exportações: Anki (CSV), Markdown e impressão.
- Diagnóstico do sistema sob demanda em Configurações.

## V1.5 · Início, leitura e skins

Na abertura, o bloco de retomada usa um gradiente de 11% da cor da marca sobre papel e preserva o progresso do tema. Ao lado, o gráfico de sete dias usa minutos efetivos de sessões concluídas no fuso local. O traço pontilhado representa a meta diária. Em telas estreitas, empilhar os blocos e manter as três métricas na mesma linha. O estado vazio mostra uma ilustração em SVG e uma ação direta.

O dock de leitura fica sob o cabeçalho. Os seis ícones mantêm nomes acessíveis quando o rótulo visual fica oculto. Ao selecionar texto, as ações reutilizam o menu do leitor. Ao rolar uma leitura longa, recolher temporariamente a navegação lateral. Usar vidro discreto na paleta, barra inferior e dock, com base opaca quando o navegador não oferece desfoque. Movimento só por opacidade e transformação entre 150 e 200 ms. O sistema e a preferência local podem desligá-lo.

Em Configurações → Interface → Aparência, o tema base permanece reversível. As skins Sépia Papel, Cyber Índigo, Nordic Frost, Emerald Focus e Retro Terminal usam os mesmos tokens de fundo, superfícies, texto, destaque e foco. A marcação de desbloqueio é opcional. Validar o contraste do texto e dos destaques em todas as superfícies antes de aplicar. O mínimo é 4,5:1. CSS avançado só admite as variáveis documentadas e valores enumerados ou cores hexadecimais. Fotos de até 200 KB são reprocessadas localmente e ficam fora do JSON. Preferências são separadas por conta neste dispositivo.

## V1.5 · Verificação de entrega

### Regras de uso

A Ajuda fica no cabeçalho em todas as larguras. Abaixo de 375 px, a busca conserva o ícone e o nome acessível. Abaixo de 390 px, Cantos e Densidade ocupam linhas inteiras para que o valor e a seta permaneçam visíveis. O grupo de ações do material pode quebrar em duas ou mais linhas. O gesto horizontal de avaliação preserva a rolagem vertical e o zoom por pinça.

O leitor usa uma camada de texto estável para grifos e citações. O trecho citado aparece com fundo amarelo e texto escuro quando houver correspondência. Em páginas sem texto pesquisável, abrir a página indicada. Jogos e recompensas ficam concentrados no Arcade e nos painéis recolhíveis. A leitura, o foco e o simulado permanecem livres de anúncios.

### Validação visual

O cenário de `tests/v15-visual.spec.ts` usa um material local, movimento reduzido, Edge e os temas Claro, Escuro e AMOLED. Os tamanhos são 1440×900, 390×844 e 320×800. As sete telas são Início, Arcade, Estudo, Provas, Lab, Skins e Conta. Guardar os PNG em `test-results/v15-shots/<largura>x<altura>`, fora do Git. O teste mede a largura da página, verifica a posição dos controles visíveis e reserva espaço para a seta dos seletores de skin. A inspeção cobre esses estados iniciais. Diálogos e conteúdo rolado exigem verificação no fluxo correspondente.

### Dependências de produto

O fluxo local foi exercitado no Edge. A interface deve informar quando a narração cair na voz nativa, quando faltar transcrição e quando o usuário abrir uma oferta simulada. Pagamentos externos, rede de anúncios, métricas históricas de receita e voz paga ainda exigem homologação. A integração de pagamentos e a de anúncios exigem implementação. A chave Gemini pertence ao usuário. Consultar a [documentação de voz do Gemini](https://aistudio.google.com/docs/speech-generation) e o [formato de coleção Anki v11](https://github.com/ankitects/anki/blob/main/rslib/src/storage/schema11.sql) ao testar a interoperabilidade.

### Histórico da branch

- `0bcf879` · Segurança de links e exportações, contagem BYOK, índices 0018 e smoke.
- `31e7980` · Carregamento sob demanda e fila de revisão offline.
- `8c450f8` · Dashboard, dock de leitura, temas e editor de skins.
- `f2b6365` · Metadados, leitor de PDF, marcadores, busca, mapa de calor e recortes.
- `f3a61fc` · Pack do capítulo, tutoria Feynman e socrática, mapa e folha A4.
- `9105e4d` · Revisão de prova em lote, simulado e laboratório SQL.
- `27b81f6` · Voz, ditado, Anki, Obsidian, glossário e revisão de páginas.
- `85b6b32` · Temporada, metas, economia, habilidades e colecionáveis.
- `a5a7373` · Arcade com 12 modos, desafios e recordes.
- `b406fda` · Salas, planos, flags, perfil inicial, administração e migration 0019.
- `81857ee` · Indicadores de estudo, atalhos, acessibilidade, áudio e portabilidade.
- `HEAD` do fechamento · `test(v1.5): build, focused e2e, visual shots and final handoff`. Inclui os ajustes de boot local, destaque de citação, gestos e layout observados no QA. Consultar `git log -n 12 --oneline` para resolver o hash do próprio fechamento.

### Revisão no GitHub

1. Conferir `git status -sb`, `git log --oneline 5b045b5..HEAD` e `git diff --check 5b045b5 HEAD` no clone seguro. Antes de publicar, atualizar as referências remotas e reconfirmar a base com `git branch -r --contains 5b045b5`.
2. Após autorização, executar `git push -u origin feat/v1.5-mega-upgrade`. No GitHub, escolher **Pull requests → New pull request**. Usar como base `feat/v1.4-full-upgrade` enquanto for a única branch que contém `5b045b5`. Selecionar `feat/v1.5-mega-upgrade` em *compare*. Se a V1.4 já tiver sido integrada, escolher a branch de integração que a contém.
3. Conferir o diff, descrever as migrations 0018 e 0019, anexar evidências sem dados pessoais, listar as simulações e solicitar revisão. Aguardar CI, em especial PostgreSQL, e aprovação para merge. Deploy requer uma decisão separada.
