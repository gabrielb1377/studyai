import { BookOpen, Bot, Brain, Cloud, Cpu, FileQuestion, FolderOpen, Library, MessageCircleQuestion, Search, Sparkles } from "lucide-react";

export const helpTopics = [
  {
    id: "studio",
    title: "Planejar um curso no Academy Studio",
    description: "Monte temas e aulas e revise uma proposta antes de aplicá-la.",
    keywords: ["studio", "curso", "plano", "aula", "manual", "híbrida"],
    icon: BookOpen,
    href: "/academy/studio",
    steps: ["Crie um estudo livre na Academy ou escolha um estudo existente no Studio.", "Selecione Planejar curso, preencha o objetivo e revise a estrutura antes de salvar.", "Edite as aulas no Studio. Nos cursos assistidos ou híbridos, selecione uma aula e abra Assistência por IA.", "Leia a proposta antes de aplicar. Você pode cancelar a solicitação ou descartar o texto sugerido."],
  },
  {
    id: "professor",
    title: "Iniciar uma aula com o Professor",
    description: "Abra um tema e escolha o nível e o método da explicação.",
    keywords: ["professor", "aula guiada", "modo", "explicação", "ensine"],
    icon: Bot,
    href: "/tutor?modo=professor",
    steps: ["Abra um estudo organizado para fornecer contexto ao Professor.", "No Tutor, selecione Professor e escolha o nível e o método de ensino.", "Use Ensine-me este tema para iniciar uma aula guiada."],
  },
  {
    id: "laboratorio",
    title: "Praticar no Laboratório",
    description: "Crie exercícios ou explore a simulação de lançamento oblíquo.",
    keywords: ["lab", "laboratório", "sql", "mermaid", "diagrama", "simulação", "lançamento"],
    icon: Cpu,
    href: "/lab",
    steps: ["Abra Novo exercício e escolha a ferramenta da prática.", "Para explorar Física, abra Simulação: lançamento oblíquo.", "Ajuste os parâmetros e compare a trajetória, a altura e o alcance. Use o controle de tempo para percorrer a simulação manualmente."],
  },
  {
    id: "academy",
    title: "Gerar conteúdo na Academy",
    description: "Crie material, trilha ou projeto prático para um tema.",
    keywords: ["academy", "material", "trilha", "projeto", "geração"],
    icon: BookOpen,
    href: "/academy",
    steps: ["Abra a Academy e crie um estudo informando o tema e os objetivos.", "Escolha Gerar e selecione material de estudo, trilha ou projeto prático.", "Aguarde as etapas de geração e abra o conteúdo salvo para revisão.", "Se a geração falhar, confira a configuração de IA e tente novamente; seu conteúdo anterior permanece disponível."],
  },
  {
    id: "conta",
    title: "Criar conta e entrar",
    description: "Acesse sua conta para sincronizar seus estudos.",
    keywords: ["cadastro", "login", "senha", "recuperação"],
    icon: Cloud,
    href: "/conta",
    steps: ["Abra Conta e escolha criar uma conta ou entrar.", "Informe seu nome, email e uma senha com pelo menos 10 caracteres, uma letra e um número.", "Se esqueceu a senha, solicite a recuperação pelo email cadastrado.", "Para sincronizar, entre na mesma conta em cada dispositivo."],
  },
  {
    id: "ia-cloud",
    title: "Configurar Gemini, Groq ou OpenRouter",
    description: "Cadastre sua chave e selecione o provedor e o modelo.",
    keywords: ["ia", "gemini", "groq", "openrouter", "chave", "modelo"],
    icon: Cpu,
    href: "/configuracoes",
    steps: ["Abra Configurações e entre em IA.", "Cadastre a chave do provedor escolhido na seção de chaves pessoais.", "Atualize o status, selecione o provedor e escolha um modelo disponível.", "Se a conexão ou o modelo falhar, confira a chave e tente outro modelo."],
  },
  {
    id: "semana-de-prova",
    title: "Preparar a Semana de Prova",
    description: "Organize a preparação e acompanhe seus estudos.",
    keywords: ["semana", "prova", "plano", "simulado"],
    icon: FileQuestion,
    href: "/provas",
    steps: ["Abra Semana de Prova e crie uma prova com data, matéria e assuntos.", "Confira o plano sugerido e marque os assuntos concluídos.", "Use Continuar Estudando para abrir o Workspace."],
  },
  {
    id: "problemas",
    title: "Resolver problemas comuns",
    description: "Confira conexão, sincronização e configuração de IA.",
    keywords: ["erro", "problema", "offline", "indisponível", "sincronização"],
    icon: MessageCircleQuestion,
    href: "/configuracoes",
    steps: ["Confira se há conexão com a internet e se você entrou na conta correta.", "Em Configurações de IA, teste o provedor e confira a chave e o modelo.", "Se a sincronização estiver pendente, aguarde a reconexão e confira a página Conta.", "Se o problema continuar, use Reportar problema na Central de Ajuda."],
  },
  {
    id: "importar",
    title: "Como importar materiais",
    description: "Adicione um arquivo ou uma pasta e acompanhe o processamento.",
    keywords: ["pdf", "docx", "pptx", "arquivo", "pasta"],
    icon: FolderOpen,
    href: "/importar",
    steps: ["Abra Importar.", "Arraste arquivos ou escolha uma pasta.", "Revise a lista e selecione Importar.", "Abra o material na Biblioteca quando o processamento terminar."],
  },
  {
    id: "biblioteca",
    title: "Organizar e encontrar materiais",
    description: "Use filtros, pesquisa, tags e ações em lote na Biblioteca.",
    keywords: ["biblioteca", "organizar", "tags", "mover"],
    icon: Library,
    href: "/biblioteca",
    steps: ["Pesquise pelo nome, matéria ou tema.", "Use os filtros para reduzir a lista.", "Selecione vários itens para mover, favoritar ou excluir.", "Escolha Estudar para abrir o Workspace."],
  },
  {
    id: "workspace",
    title: "Estudar no Workspace",
    description: "Combine material, Tutor, notas, revisão e mapa em painéis.",
    keywords: ["workspace", "painel", "layout", "estudo"],
    icon: BookOpen,
    href: "/estudo",
    steps: ["Escolha um tema na navegação lateral.", "Selecione um layout para leitura, revisão ou exercícios.", "Redimensione ou minimize painéis conforme necessário.", "Seu layout e posição de leitura são salvos automaticamente."],
  },
  {
    id: "tutor",
    title: "Conversar com o Tutor",
    description: "Faça perguntas e confira os materiais que embasam a resposta.",
    keywords: ["tutor", "ia", "pergunta", "contexto"],
    icon: Bot,
    href: "/tutor",
    steps: ["Abra um tema para definir o contexto.", "Digite uma pergunta ou use uma ação rápida.", "Confira as fontes quando aparecerem na resposta. Se for sugerido outro provedor, revise a alternativa antes de autorizar.", "Continue na mesma conversa para preservar o histórico."],
  },
  {
    id: "mentor",
    title: "Usar o Mentor",
    description: "Inicie uma sessão guiada com perguntas e recomendações adaptativas.",
    keywords: ["mentor", "sessão", "socrático", "objetivo"],
    icon: Sparkles,
    href: "/estudo?aba=mentor",
    steps: ["Abra o painel Mentor no Workspace.", "Escolha matéria e tema.", "Responda às perguntas com suas palavras.", "Use a correção e o plano sugerido para continuar."],
  },
  {
    id: "flashcards",
    title: "Criar e revisar Flashcards",
    description: "Gere cartões do conteúdo extraído e registre acertos e erros.",
    keywords: ["flashcards", "cartões", "revisão"],
    icon: Brain,
    href: "/estudo?aba=flashcards",
    steps: ["Abra um tema com conteúdo extraído.", "Abra Flashcards e selecione Gerar.", "Mostre a resposta somente depois de tentar.", "Marque Acertei ou Errei para agendar a próxima revisão."],
  },
  {
    id: "quiz",
    title: "Fazer um Quiz",
    description: "Gere questões do tema e acompanhe o resultado real.",
    keywords: ["quiz", "questões", "exercícios", "prova"],
    icon: FileQuestion,
    href: "/estudo?aba=quiz",
    steps: ["Abra o painel Quiz em um tema processado.", "Gere as questões.", "Responda uma alternativa por vez.", "Revise a explicação e o relatório final."],
  },
  {
    id: "pesquisa",
    title: "Pesquisa e comandos rápidos",
    description: "Use Ctrl + K para encontrar conteúdo ou executar ações.",
    keywords: ["pesquisa", "buscar", "atalho", "comando"],
    icon: Search,
    href: "/",
    steps: ["Pressione Ctrl + K (Cmd + K no Mac) ou selecione a lupa no cabeçalho.", "Digite um material, conceito, página, ferramenta ou assunto de ajuda.", "Use as setas para navegar, Enter para abrir e Esc para fechar."],
  },
  {
    id: "sincronizacao",
    title: "Sincronização entre dispositivos",
    description: "Entenda o modo offline, a fila e a retomada automática.",
    keywords: ["cloud", "sincronização", "offline", "dispositivo"],
    icon: Cloud,
    href: "/conta",
    steps: ["Entre na mesma conta em cada dispositivo.", "Continue estudando mesmo sem conexão.", "Ao voltar à internet, aguarde o status Sincronizado.", "Resolva conflitos na página Conta quando solicitado."],
  },
  {
    id: "ia-local",
    title: "Configurar IA local",
    description: "Use Ollama no seu computador sem enviar o contexto a um provider cloud.",
    keywords: ["ollama", "ia local", "modelo", "provider", "offline"],
    icon: Cpu,
    href: "/configuracoes",
    steps: ["Instale e inicie o Ollama no computador.", "Baixe ao menos um modelo compatível.", "Abra Configurações, IA e selecione Ollama.", "Teste a conexão e escolha um dos modelos encontrados automaticamente."],
  },
  {
    id: "faq",
    title: "Perguntas frequentes",
    description: "Respostas rápidas sobre dados, autosave, offline e privacidade.",
    keywords: ["faq", "dúvidas", "salvar", "offline", "privacidade", "dados"],
    icon: MessageCircleQuestion,
    href: "/configuracoes",
    steps: ["Onde ficam meus estudos? Os recursos locais usam o armazenamento do navegador. Confira se a sincronização concluiu antes de trocar de dispositivo ou limpar os dados do navegador.", "O que funciona offline? Materiais disponíveis neste dispositivo e ferramentas locais. Provedores externos e sincronização precisam de conexão.", "A IA recebe meus dados? Recursos de IA podem enviar texto recuperado como contexto ao provedor escolhido. Confira as fontes e as configurações antes de compartilhar conteúdo sensível.", "Como rever os primeiros passos? Abra a Central de Ajuda e selecione Rever primeiros passos."],
  },
] as const;

export type HelpTopic = (typeof helpTopics)[number];

export function findHelpTopic(id?: string) {
  return helpTopics.find((topic) => topic.id === id);
}

function normalize(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export function searchHelpTopics(query: string) {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  return helpTopics.filter((topic) => {
    const text = normalize([topic.title, topic.description, ...topic.keywords, ...topic.steps].join(" "));
    return tokens.every((token) => text.includes(token));
  }).sort((left, right) =>
    Number(tokens.every((token) => normalize(right.title).includes(token))) -
    Number(tokens.every((token) => normalize(left.title).includes(token))),
  );
}
