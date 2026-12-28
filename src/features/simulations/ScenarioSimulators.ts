/**
 * SIM-2 — Simuladores profissionais orientados a cenários.
 *
 * Catálogo declarativo e versionado, com rubricas explícitas e justificativa rastreável por alternativa.
 * A correção é determinística e roda igual no cliente e no servidor; o servidor recalcula toda tentativa
 * antes de gravar, então a nota nunca é aceita do cliente. Não usa IA: se um modo assistido for criado no
 * futuro, ele precisa passar por withAIQuota/QuotaService. São simulações de estudo, não orientação profissional.
 */

import type { ValidatedDocument } from "@/features/future-modules/moduleSchemas";
import { exactKeys, fail, integer, isRecord, slugId, text } from "@/features/future-modules/validation";

export interface ScenarioOption {
  readonly id: string;
  readonly text: string;
  /** Pontos (0–2) por critério da rubrica. */
  readonly points: Readonly<Record<string, number>>;
  readonly feedback: string;
  /** Princípio ou norma de estudo que sustenta a nota (rastreável). */
  readonly justification: string;
}

export interface ScenarioStep {
  readonly id: string;
  readonly prompt: string;
  readonly options: readonly ScenarioOption[];
}

export interface Scenario {
  readonly id: string;
  readonly version: number;
  readonly field: "Saúde" | "Direito" | "Engenharia" | "Negócios" | "Tecnologia";
  readonly title: string;
  readonly intro: string;
  readonly criteria: readonly { id: string; label: string }[];
  readonly steps: readonly ScenarioStep[];
}

export const SCENARIO_DISCLAIMER =
  "Simulação educacional com casos fictícios. Não substitui orientação profissional, diagnóstico, parecer jurídico ou projeto de engenharia.";

const o = (id: string, text: string, points: Record<string, number>, feedback: string, justification: string): ScenarioOption => ({ id, text, points, feedback, justification });

export const SCENARIOS: readonly Scenario[] = [
  {
    id: "triagem-dor-toracica",
    version: 1,
    field: "Saúde",
    title: "Triagem de dor no peito (caso fictício)",
    intro: "Um paciente adulto chega à triagem com dor no peito há 20 minutos. Você é estudante acompanhando a equipe.",
    criteria: [
      { id: "seguranca", label: "Segurança do paciente" },
      { id: "evidencia", label: "Uso de evidências" },
      { id: "comunicacao", label: "Comunicação" },
    ],
    steps: [
      {
        id: "passo1",
        prompt: "Qual a primeira conduta da equipe?",
        options: [
          o("a", "Avaliar sinais vitais e priorizar a classificação de risco imediatamente.", { seguranca: 2, evidencia: 1 }, "Correto: tempo é crítico em dor torácica.", "Protocolos de classificação de risco priorizam dor torácica."),
          o("b", "Aguardar a fila normal e reavaliar depois.", { seguranca: 0 }, "Atrasar a avaliação aumenta o risco.", "Classificação de risco existe para evitar espera em casos graves."),
          o("c", "Orientar o paciente a descansar em casa.", { seguranca: 0, comunicacao: 1 }, "Dispensar sem avaliação é inseguro.", "Sintomas agudos exigem avaliação presencial."),
        ],
      },
      {
        id: "passo2",
        prompt: "Que informação você coleta em seguida?",
        options: [
          o("a", "Início, caráter e irradiação da dor, fatores de risco e medicamentos em uso.", { evidencia: 2, comunicacao: 1 }, "Anamnese dirigida orienta a hipótese.", "Anamnese estruturada é a base do raciocínio clínico."),
          o("b", "Apenas o nome e o convênio do paciente.", { evidencia: 0 }, "Dados administrativos não orientam a conduta clínica.", "A coleta precisa responder às perguntas clínicas relevantes."),
          o("c", "Pergunta somente se ele fuma.", { evidencia: 1 }, "Um fator isolado é insuficiente.", "Fatores de risco são avaliados em conjunto."),
        ],
      },
      {
        id: "passo3",
        prompt: "Como você comunica a situação ao paciente?",
        options: [
          o("a", "Explica com clareza o que será feito, confirma entendimento e tranquiliza sem prometer resultados.", { comunicacao: 2, seguranca: 1 }, "Comunicação clara reduz ansiedade e erros.", "Comunicação centrada no paciente melhora a adesão e a segurança."),
          o("b", "Usa termos técnicos sem explicar.", { comunicacao: 0 }, "Jargão dificulta a compreensão.", "A informação precisa ser compreensível."),
          o("c", "Garante que não é nada grave.", { comunicacao: 0, seguranca: 0 }, "Garantias sem avaliação são inadequadas.", "Não se deve antecipar diagnóstico sem exames."),
        ],
      },
    ],
  },
  {
    id: "clausula-abusiva",
    version: 1,
    field: "Direito",
    title: "Cláusula contratual desproporcional (caso fictício)",
    intro: "Um consumidor leva um contrato de academia com multa de 80% por cancelamento. Você analisa o caso como estagiário.",
    criteria: [
      { id: "fundamentacao", label: "Fundamentação" },
      { id: "diligencia", label: "Diligência" },
      { id: "comunicacao", label: "Comunicação" },
    ],
    steps: [
      {
        id: "passo1",
        prompt: "Qual o primeiro passo da análise?",
        options: [
          o("a", "Ler o contrato inteiro e identificar a cláusula, as partes e as datas.", { diligencia: 2 }, "Leitura integral evita conclusões precipitadas.", "A análise parte do texto completo do documento."),
          o("b", "Concluir que a multa é nula sem ler o restante.", { diligencia: 0, fundamentacao: 0 }, "Conclusão sem leitura é frágil.", "Fundamentação exige conhecer o documento."),
          o("c", "Pedir ao cliente que desista do caso.", { diligencia: 0, comunicacao: 0 }, "Desistir sem análise não atende ao cliente.", "O dever é analisar antes de aconselhar."),
        ],
      },
      {
        id: "passo2",
        prompt: "Que base você usa para avaliar a cláusula?",
        options: [
          o("a", "Normas de defesa do consumidor sobre equilíbrio contratual e jurisprudência pertinente, citadas com a fonte.", { fundamentacao: 2 }, "Boa fundamentação cita normas e precedentes verificáveis.", "Argumentos jurídicos devem ser rastreáveis à fonte."),
          o("b", "Apenas a sua opinião pessoal sobre justiça.", { fundamentacao: 0 }, "Opinião sem fonte não sustenta o parecer.", "Parecer exige base normativa."),
          o("c", "Um artigo de blog sem autoria.", { fundamentacao: 1, diligencia: 0 }, "Fonte sem autoridade deve ser confirmada.", "Fontes precisam ser confiáveis."),
        ],
      },
      {
        id: "passo3",
        prompt: "Como apresenta a conclusão ao cliente?",
        options: [
          o("a", "Explica riscos, alternativas (negociação, reclamação formal) e deixa claro que o resultado não é garantido.", { comunicacao: 2, fundamentacao: 1 }, "Honestidade sobre incertezas fortalece a confiança.", "O dever de informação inclui riscos e alternativas."),
          o("b", "Promete vitória certa no processo.", { comunicacao: 0 }, "Prometer resultado é inadequado.", "Não se garante resultado em demanda judicial."),
          o("c", "Envia apenas o número do artigo, sem explicação.", { comunicacao: 0, fundamentacao: 1 }, "O cliente precisa entender o raciocínio.", "A comunicação deve ser compreensível ao leigo."),
        ],
      },
    ],
  },
  {
    id: "falha-estrutural-leve",
    version: 1,
    field: "Engenharia",
    title: "Fissuras em laje de pequeno edifício (caso fictício)",
    intro: "Moradores relatam fissuras novas em uma laje. Você apoia a vistoria técnica como estagiário.",
    criteria: [
      { id: "seguranca", label: "Segurança" },
      { id: "metodo", label: "Método técnico" },
      { id: "registro", label: "Registro e comunicação" },
    ],
    steps: [
      {
        id: "passo1",
        prompt: "O que fazer antes de qualquer reparo?",
        options: [
          o("a", "Avaliar o risco imediato e, se necessário, restringir o uso da área até a inspeção.", { seguranca: 2 }, "Segurança vem antes do reparo.", "Normas de segurança priorizam a proteção de pessoas."),
          o("b", "Cobrir as fissuras com massa para tranquilizar os moradores.", { seguranca: 0, metodo: 0 }, "Mascarar sintomas impede o diagnóstico.", "O diagnóstico precede qualquer intervenção."),
          o("c", "Ignorar até as fissuras aumentarem.", { seguranca: 0 }, "Esperar a piora é arriscado.", "Monitoramento deve ser ativo e documentado."),
        ],
      },
      {
        id: "passo2",
        prompt: "Qual abordagem técnica é adequada?",
        options: [
          o("a", "Mapear fissuras, medir abertura ao longo do tempo (fissurômetro) e comparar com o projeto.", { metodo: 2, registro: 1 }, "Dados medidos sustentam o diagnóstico.", "Método técnico depende de medições repetíveis."),
          o("b", "Estimar a causa a olho nu e decidir na hora.", { metodo: 0 }, "Estimativas sem medição são frágeis.", "Medição e registro reduzem a subjetividade."),
          o("c", "Reforçar a laje sem calcular a carga.", { metodo: 0, seguranca: 0 }, "Reforço sem cálculo pode agravar o problema.", "Intervenções exigem cálculo por profissional habilitado."),
        ],
      },
      {
        id: "passo3",
        prompt: "Como registra e comunica o resultado?",
        options: [
          o("a", "Elabora relatório com fotos, medidas, hipóteses e recomendações, encaminhando ao responsável técnico.", { registro: 2, seguranca: 1 }, "Relatório rastreável apoia decisões.", "A documentação técnica é parte do processo."),
          o("b", "Avisa apenas por conversa informal.", { registro: 0 }, "Sem registro não há rastreabilidade.", "Decisões técnicas precisam ser documentadas."),
          o("c", "Define sozinho a solução definitiva.", { registro: 1, seguranca: 0 }, "A decisão cabe ao responsável técnico habilitado.", "Estagiários não assumem responsabilidade técnica."),
        ],
      },
    ],
  },
  {
    id: "caixa-apertado",
    version: 1,
    field: "Negócios",
    title: "Caixa apertado em uma pequena padaria (caso fictício)",
    intro: "A padaria vende bem, mas o caixa fecha o mês no vermelho. Você apoia o dono na decisão.",
    criteria: [
      { id: "dados", label: "Uso de dados" },
      { id: "risco", label: "Gestão de risco" },
      { id: "comunicacao", label: "Comunicação" },
    ],
    steps: [
      {
        id: "passo1",
        prompt: "Qual o ponto de partida?",
        options: [
          o("a", "Levantar entradas, saídas, prazos de pagamento e estoque do último trimestre.", { dados: 2 }, "Decisões começam por números confiáveis.", "Diagnóstico financeiro parte do fluxo de caixa real."),
          o("b", "Cortar preços para vender mais, sem calcular a margem.", { dados: 0, risco: 0 }, "Preço abaixo do custo agrava o caixa.", "Margem precisa ser calculada antes de promover."),
          o("c", "Pedir empréstimo imediatamente.", { risco: 0, dados: 0 }, "Dívida sem diagnóstico pode piorar a situação.", "Financiamento é uma decisão de risco."),
        ],
      },
      {
        id: "passo2",
        prompt: "Os dados mostram desperdício alto e prazo longo de recebimento. O que priorizar?",
        options: [
          o("a", "Reduzir perdas com produção sob medida e negociar prazos, medindo o efeito semana a semana.", { dados: 1, risco: 2 }, "Ações pequenas e mensuráveis reduzem o risco.", "Experimentos de baixo custo permitem aprender rápido."),
          o("b", "Aumentar o estoque para ganhar desconto de volume.", { risco: 0 }, "Mais estoque eleva desperdício e imobiliza caixa.", "Giro de estoque é crítico para perecíveis."),
          o("c", "Não mudar nada e esperar o mês seguinte.", { risco: 0, dados: 0 }, "Esperar sem agir mantém o problema.", "Indicadores existem para orientar ação."),
        ],
      },
      {
        id: "passo3",
        prompt: "Como apresenta o plano ao dono?",
        options: [
          o("a", "Resume o diagnóstico em uma página, com metas, responsáveis, prazos e riscos.", { comunicacao: 2, dados: 1 }, "Plano claro facilita a execução.", "Planos precisam de metas e responsáveis."),
          o("b", "Entrega uma planilha enorme sem explicação.", { comunicacao: 0 }, "Excesso de dados sem síntese confunde.", "Comunicar é traduzir dados em decisões."),
          o("c", "Decide sozinho sem consultar o dono.", { comunicacao: 0, risco: 0 }, "A decisão é do dono do negócio.", "Consultoria apoia, não substitui a decisão."),
        ],
      },
    ],
  },
  {
    id: "rede-sem-internet",
    version: 1,
    field: "Tecnologia",
    title: "Troubleshooting: sala sem acesso à internet",
    intro: "Computadores de uma sala perderam o acesso à internet, mas o Wi-Fi aparece conectado.",
    criteria: [
      { id: "metodo", label: "Método de diagnóstico" },
      { id: "seguranca", label: "Segurança" },
      { id: "registro", label: "Registro" },
    ],
    steps: [
      {
        id: "passo1",
        prompt: "Qual a primeira verificação?",
        options: [
          o("a", "Confirmar escopo: um aparelho, a sala toda ou a rede inteira, e o que mudou recentemente.", { metodo: 2 }, "Delimitar o problema orienta os testes.", "Diagnóstico começa por escopo e mudanças recentes."),
          o("b", "Reinstalar o sistema operacional de todos os computadores.", { metodo: 0 }, "Medida drástica sem evidência.", "Comece pelo teste mais simples e menos invasivo."),
          o("c", "Desativar o firewall da rede.", { seguranca: 0, metodo: 0 }, "Reduzir a segurança sem causa comprovada é perigoso.", "Controles de segurança não são desativados para testar."),
        ],
      },
      {
        id: "passo2",
        prompt: "Todos têm IP, mas nenhum resolve nomes. O que testar?",
        options: [
          o("a", "Testar ping por IP e por nome para separar problema de rota e de DNS, depois verificar o servidor DNS configurado.", { metodo: 2 }, "Separar camadas isola a causa.", "O modelo em camadas guia o diagnóstico."),
          o("b", "Trocar todos os cabos da escola.", { metodo: 0 }, "Cabos não explicam a falha de resolução de nomes.", "Sintomas indicam a camada provável."),
          o("c", "Compartilhar a senha do administrador para acelerar.", { seguranca: 0 }, "Nunca compartilhe credenciais.", "Credenciais são pessoais e confidenciais."),
        ],
      },
      {
        id: "passo3",
        prompt: "Corrigido o DNS, o que você faz ao final?",
        options: [
          o("a", "Registra causa, correção e verificação, e propõe monitorar o serviço.", { registro: 2, metodo: 1 }, "Registro evita repetição do problema.", "Gestão de incidentes exige documentação."),
          o("b", "Encerra sem anotar nada.", { registro: 0 }, "Sem registro, o conhecimento se perde.", "Incidentes devem ser documentados."),
          o("c", "Avisa só que 'voltou sozinho'.", { registro: 0, metodo: 0 }, "Explicação vaga impede aprendizado.", "Comunicação precisa descrever causa e correção."),
        ],
      },
    ],
  },
];

export function scenarioById(id: string): Scenario | undefined {
  return SCENARIOS.find((scenario) => scenario.id === id);
}

export interface StepOutcome {
  readonly stepId: string;
  readonly optionId: string;
  readonly points: number;
  readonly maxPoints: number;
  readonly bestOptionId: string;
  readonly feedback: string;
  readonly justification: string;
}

export interface ScenarioScore {
  readonly total: number;
  readonly max: number;
  readonly percent: number;
  readonly level: "insuficiente" | "em desenvolvimento" | "proficiente";
  readonly byCriterion: readonly { id: string; label: string; points: number; max: number }[];
  readonly steps: readonly StepOutcome[];
}

const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0);
const optionPoints = (option: ScenarioOption) => sum(Object.values(option.points));

/** Correção determinística: rubrica por critério, melhor alternativa por etapa e justificativa de cada escolha. */
export function scoreScenario(scenario: Scenario, choices: Readonly<Record<string, string>>): ScenarioScore {
  const steps: StepOutcome[] = scenario.steps.map((step) => {
    const chosen = step.options.find((option) => option.id === choices[step.id]);
    if (!chosen) throw new Error(`Etapa sem resposta válida: ${step.id}`);
    const best = [...step.options].sort((a, b) => optionPoints(b) - optionPoints(a) || a.id.localeCompare(b.id))[0];
    return { stepId: step.id, optionId: chosen.id, points: optionPoints(chosen), maxPoints: optionPoints(best), bestOptionId: best.id, feedback: chosen.feedback, justification: chosen.justification };
  });
  const byCriterion = scenario.criteria.map((criterion) => ({
    id: criterion.id,
    label: criterion.label,
    points: sum(scenario.steps.map((step) => step.options.find((option) => option.id === choices[step.id])?.points[criterion.id] ?? 0)),
    max: sum(scenario.steps.map((step) => Math.max(...step.options.map((option) => option.points[criterion.id] ?? 0)))),
  }));
  const total = sum(steps.map((step) => step.points));
  const max = sum(steps.map((step) => step.maxPoints));
  const percent = max === 0 ? 0 : Math.round((total / max) * 100);
  return { total, max, percent, level: percent >= 80 ? "proficiente" : percent >= 50 ? "em desenvolvimento" : "insuficiente", byCriterion, steps };
}

export function validateScenarioAttempt(kind: string, title: unknown, content: unknown): ValidatedDocument {
  if (kind !== "attempt") fail("kind", "Tipo não suportado.");
  if (!isRecord(content)) return fail("content", "Conteúdo inválido.");
  exactKeys(content, ["scenarioId", "scenarioVersion", "choices", "total", "max", "percent", "level", "byCriterion"], "content");
  const scenario = scenarioById(slugId(content.scenarioId, "content.scenarioId"));
  if (!scenario) return fail("content.scenarioId", "Cenário desconhecido.");
  if (integer(content.scenarioVersion, "content.scenarioVersion", 1, 999) !== scenario.version) fail("content.scenarioVersion", "Versão do cenário desatualizada.");
  if (!isRecord(content.choices)) return fail("content.choices", "Escolhas inválidas.");
  const stepIds = scenario.steps.map((step) => step.id);
  exactKeys(content.choices, stepIds, "content.choices");
  const choices: Record<string, string> = {};
  for (const step of scenario.steps) {
    const choice = content.choices[step.id];
    if (typeof choice !== "string" || !step.options.some((option) => option.id === choice)) fail(`content.choices.${step.id}`, "Alternativa inválida.");
    choices[step.id] = choice as string;
  }
  const score = scoreScenario(scenario, choices);
  if (content.total !== undefined && content.total !== score.total) fail("content.total", "A nota enviada não confere com a correção do servidor.");
  if (content.max !== undefined && content.max !== score.max) fail("content.max", "O máximo enviado não confere com a correção do servidor.");
  if (content.percent !== undefined && content.percent !== score.percent) fail("content.percent", "O percentual enviado não confere com a correção do servidor.");
  if (content.level !== undefined && content.level !== score.level) fail("content.level", "O nível enviado não confere com a correção do servidor.");
  if (content.byCriterion !== undefined) {
    const matches =
      Array.isArray(content.byCriterion) &&
      content.byCriterion.length === score.byCriterion.length &&
      content.byCriterion.every((entry, idx) => {
        const expected = score.byCriterion[idx];
        return (
          isRecord(entry) &&
          Object.keys(entry).length === 4 &&
          entry.id === expected.id &&
          entry.label === expected.label &&
          entry.points === expected.points &&
          entry.max === expected.max
        );
      });
    if (!matches) fail("content.byCriterion", "A rubrica enviada não confere com a correção do servidor.");
  }
  const attemptTitle = text(title, "title", 1, 120);
  return {
    title: attemptTitle,
    content: { scenarioId: scenario.id, scenarioVersion: scenario.version, choices, total: score.total, max: score.max, percent: score.percent, level: score.level, byCriterion: score.byCriterion },
    promptText: scenario.steps.map((step) => `${step.prompt} → ${step.options.find((option) => option.id === choices[step.id])?.text ?? ""}`).join("\n"),
  };
}
