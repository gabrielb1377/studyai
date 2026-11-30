import type { SkillToolName } from "../skills/types";
import { parseToolIntent } from "./ToolSchemaValidator";
import type { ToolIntent } from "./types";

// Only tools whose execution and storage stay in the current browser account.
const chatTools = {
  calculator: { label: "Calculadora", parameters: "expression" },
  library: { label: "Biblioteca", parameters: "query; studyId, materialId e limit opcionais" },
  performance: { label: "Desempenho", parameters: "studyId opcional" },
  errors: { label: "Caderno de erros", parameters: "studyId, query e limit opcionais" },
  doc_reader: { label: "Leitura de página", parameters: "materialId e page (inteiro); studyId opcional" },
  flashcards: { label: "Flashcards", parameters: 'mode: "prepare", studyId, items com question e answer' },
  quiz: { label: "Quiz", parameters: 'mode: "prepare", studyId, questions com question, alternatives, correctAnswer (índice) e explanation' },
  plan: { label: "Plano de estudos", parameters: 'mode: "prepare"; title, goal, dailyMinutes, horizonDays e selectedStudyIds opcionais' },
  diagram: { label: "Diagrama", parameters: 'format: "mermaid", source' },
} satisfies Partial<Record<SkillToolName, { label: string; parameters: string }>>;

type ChatToolId = keyof typeof chatTools;
export type ChatToolIntent = ToolIntent & { readonly tool: ChatToolId };
export type ChatToolRequest = {
  readonly intent: ChatToolIntent;
  readonly skillId: string;
  readonly skillVersion: string;
};

export function chatToolLabel(id: ChatToolId) {
  return chatTools[id].label;
}

export function isChatTransformation(id: ChatToolId) {
  return id === "flashcards" || id === "quiz" || id === "plan";
}

export function getChatToolIntent(raw: unknown, allowed: readonly SkillToolName[]): ChatToolIntent | null {
  const parsed = parseToolIntent(raw);
  if (!parsed.ok) return null;
  const { tool, args } = parsed.intent;
  const id = tool as ChatToolId;
  if (!Object.hasOwn(chatTools, id) || !allowed.includes(id)) return null;
  if (Object.hasOwn(args, "proposalId") || Object.hasOwn(args, "overwriteExisting") ||
      (isChatTransformation(id) ? args.mode !== "prepare" : Object.hasOwn(args, "mode"))) return null;
  return { tool: id, args };
}

export function parseChatToolRequest(raw: unknown): ChatToolRequest | undefined {
  if (!raw || typeof raw !== "object") return;
  const { skillId, skillVersion, intent } = raw as Partial<ChatToolRequest>;
  if (typeof skillId !== "string" || skillId.length > 120 ||
      typeof skillVersion !== "string" || skillVersion.length > 40) return;
  const checked = getChatToolIntent(intent, Object.keys(chatTools) as ChatToolId[]);
  if (checked) return { skillId, skillVersion, intent: checked };
}

export function chatToolInstructions(allowed: readonly SkillToolName[]) {
  const tools = (Object.keys(chatTools) as ChatToolId[]).filter((id) => allowed.includes(id));
  if (tools.length === 0) return "";
  return [
    'Quando a pergunta realmente precisar de uma ferramenta local, responda com apenas um objeto JSON {"tool":"nome","args":{}} sem Markdown.',
    "Somente as ferramentas abaixo estão disponíveis. Use apenas identificadores fornecidos. Nunca solicite commit ou confirmação.",
    ...tools.map((tool) => `${tool}: ${chatTools[tool].parameters}.`),
    "Caso não precise de ferramenta, responda no formato normal da habilidade.",
  ].join("\n");
}
