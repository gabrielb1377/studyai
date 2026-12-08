/**
 * GAME-3 — Progressão pedagógica (modo RPG), mascotes, árvore de habilidades por disciplina e cidade evolutiva.
 *
 * Todo progresso deriva de eventos de estudo auditáveis (GAME-1); não existe compra com dinheiro, caixa de
 * recompensa aleatória nem vantagem por moeda. Moedas desbloqueiam apenas acessórios cosméticos do mascote.
 * Tom sóbrio: sem infantilização. O perfil persistido é pequeno, versionado e validado no servidor.
 */

import { DISCIPLINE_RE, type GamificationSummary } from "./GamificationEngine";

export const PROFILE_SCHEMA = 1;

export interface MascotDefinition {
  readonly id: string;
  readonly name: string;
  readonly trait: string;
  readonly unlockLevel: number;
}

export const MASCOTS: readonly MascotDefinition[] = [
  { id: "coruja", name: "Coruja", trait: "Observadora: lembra você de revisar no momento certo.", unlockLevel: 1 },
  { id: "raposa", name: "Raposa", trait: "Estratégica: sugere o próximo passo do plano.", unlockLevel: 3 },
  { id: "lince", name: "Lince", trait: "Atenta: aponta detalhes que passaram despercebidos.", unlockLevel: 6 },
  { id: "tartaruga", name: "Tartaruga", trait: "Constante: valoriza o ritmo sustentável.", unlockLevel: 10 },
];

export const COSMETICS: readonly { id: string; name: string; cost: number }[] = [
  { id: "oculos", name: "Óculos de estudo", cost: 5 },
  { id: "capa", name: "Capa de explorador", cost: 10 },
  { id: "chapeu", name: "Chapéu de pesquisador", cost: 15 },
];

export interface SkillNode {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly cost: number;
  readonly requires: readonly string[];
}

/** Árvore igual para toda disciplina; os pontos vêm do XP real daquela disciplina. */
export const SKILL_TREE: readonly SkillNode[] = [
  { id: "foco", title: "Foco", description: "Sessões curtas e objetivas. Sugere metas de 25 minutos.", cost: 1, requires: [] },
  { id: "memoria", title: "Memória", description: "Prioriza revisão espaçada dos cartões mais frágeis.", cost: 2, requires: ["foco"] },
  { id: "pratica", title: "Prática", description: "Prioriza questões e simulados da disciplina.", cost: 2, requires: ["foco"] },
  { id: "sintese", title: "Síntese", description: "Sugere mapas e resumos comparativos.", cost: 3, requires: ["memoria", "pratica"] },
  { id: "maestria", title: "Maestria", description: "Desafios avançados e ensino a terceiros.", cost: 5, requires: ["sintese"] },
];

export const XP_PER_SKILL_POINT = 40;

export function skillPoints(disciplineXp: number): number {
  return Math.floor(Math.max(0, disciplineXp) / XP_PER_SKILL_POINT);
}

export function nodeById(id: string): SkillNode | undefined {
  return SKILL_TREE.find((node) => node.id === id);
}

export interface GameSettings {
  /** Opt-out visual: oculta XP/nível/conquistas na interface (o registro no servidor continua). */
  readonly gamificationVisible: boolean;
  /** Modo simplificado: sem transições, sem ilustrações; lista textual. */
  readonly simplifiedMode: boolean;
}

export interface GameProfileData {
  readonly schema: typeof PROFILE_SCHEMA;
  readonly settings: GameSettings;
  readonly mascot: { readonly id: string; readonly nickname: string; readonly cosmetics: readonly string[] };
  readonly skills: Readonly<Record<string, readonly string[]>>;
  readonly city: { readonly name: string };
}

export const DEFAULT_PROFILE: GameProfileData = {
  schema: PROFILE_SCHEMA,
  settings: { gamificationVisible: true, simplifiedMode: false },
  mascot: { id: "coruja", nickname: "Coruja", cosmetics: [] },
  skills: {},
  city: { name: "Meu campus" },
};

export interface CityBuilding {
  readonly id: string;
  readonly name: string;
  readonly goal: string;
  readonly unlocked: boolean;
}

export function cityBuildings(summary: GamificationSummary): CityBuilding[] {
  const unlockedAchievements = summary.achievements.filter((achievement) => achievement.unlocked).length;
  const disciplines = Object.keys(summary.disciplineXp).length;
  const rules: { id: string; name: string; goal: string; ok: boolean }[] = [
    { id: "biblioteca", name: "Biblioteca", goal: "Acumule 100 XP de estudo", ok: summary.xp >= 100 },
    { id: "laboratorio", name: "Laboratório", goal: "Estude 2 disciplinas diferentes", ok: disciplines >= 2 },
    { id: "observatorio", name: "Observatório", goal: "Mantenha 7 dias seguidos de estudo", ok: summary.streak.best >= 7 },
    { id: "auditorio", name: "Auditório", goal: "Desbloqueie 4 conquistas", ok: unlockedAchievements >= 4 },
    { id: "jardim", name: "Jardim", goal: "Acumule 1.000 XP de estudo", ok: summary.xp >= 1000 },
    { id: "torre", name: "Torre do saber", goal: "Alcance o nível 10", ok: summary.level >= 10 },
  ];
  return rules.map((rule) => ({ id: rule.id, name: rule.name, goal: rule.goal, unlocked: rule.ok }));
}

export interface AdventureChapter {
  readonly index: number;
  readonly title: string;
  readonly requiredXp: number;
  readonly unlocked: boolean;
}

const CHAPTERS: readonly { title: string; requiredXp: number }[] = [
  { title: "Chegada à trilha", requiredXp: 0 },
  { title: "Primeiras descobertas", requiredXp: 100 },
  { title: "Travessia dos conceitos", requiredXp: 300 },
  { title: "Prova de campo", requiredXp: 600 },
];

/** Aventura temática por trilha (disciplina): capítulos liberados pelo XP real estudado na trilha. */
export function adventureFor(summary: GamificationSummary, discipline: string): AdventureChapter[] {
  const xp = summary.disciplineXp[discipline] ?? 0;
  return CHAPTERS.map((chapter, index) => ({ index: index + 1, title: chapter.title, requiredXp: chapter.requiredXp, unlocked: xp >= chapter.requiredXp && (index === 0 ? xp > 0 : true) }));
}

export type ProfileIssue = { field: string; message: string };

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Valida o perfil recebido contra o resumo derivado dos eventos (fonte da verdade no servidor).
 * Devolve uma cópia normalizada com apenas os campos conhecidos.
 */
export function validateProfile(raw: unknown, summary: GamificationSummary): { ok: true; data: GameProfileData } | { ok: false; issue: ProfileIssue } {
  const fail = (field: string, message: string) => ({ ok: false as const, issue: { field, message } });
  if (!plainObject(raw)) return fail("data", "Perfil inválido.");
  if (raw.schema !== PROFILE_SCHEMA) return fail("schema", "Versão de esquema não suportada.");

  const settings = raw.settings;
  if (!plainObject(settings) || typeof settings.gamificationVisible !== "boolean" || typeof settings.simplifiedMode !== "boolean") {
    return fail("settings", "Preferências inválidas.");
  }

  const mascot = raw.mascot;
  if (!plainObject(mascot) || typeof mascot.id !== "string" || typeof mascot.nickname !== "string" || !Array.isArray(mascot.cosmetics)) {
    return fail("mascot", "Mascote inválido.");
  }
  const definition = MASCOTS.find((entry) => entry.id === mascot.id);
  if (!definition) return fail("mascot.id", "Mascote desconhecido.");
  if (summary.level < definition.unlockLevel) return fail("mascot.id", "Mascote ainda não desbloqueado.");
  const nickname = mascot.nickname.trim();
  if (nickname.length < 1 || nickname.length > 24 || /[\u0000-\u001f<>]/.test(nickname)) return fail("mascot.nickname", "Apelido inválido.");
  const cosmetics = mascot.cosmetics;
  if (cosmetics.length > COSMETICS.length || cosmetics.some((id) => typeof id !== "string") || new Set(cosmetics).size !== cosmetics.length) {
    return fail("mascot.cosmetics", "Acessórios inválidos.");
  }
  let spent = 0;
  for (const id of cosmetics as string[]) {
    const item = COSMETICS.find((entry) => entry.id === id);
    if (!item) return fail("mascot.cosmetics", "Acessório desconhecido.");
    spent += item.cost;
  }
  if (spent > summary.coins) return fail("mascot.cosmetics", "Moedas insuficientes.");

  const skills = raw.skills;
  if (!plainObject(skills) || Object.keys(skills).length > 40) return fail("skills", "Árvore de habilidades inválida.");
  const normalizedSkills: Record<string, string[]> = {};
  for (const [discipline, nodes] of Object.entries(skills)) {
    if (!DISCIPLINE_RE.test(discipline) || !Array.isArray(nodes) || nodes.some((id) => typeof id !== "string") || new Set(nodes).size !== nodes.length) {
      return fail(`skills.${discipline}`, "Disciplina ou nós inválidos.");
    }
    const earned = skillPoints(summary.disciplineXp[discipline] ?? 0);
    let used = 0;
    const owned = new Set<string>(nodes as string[]);
    for (const id of owned) {
      const node = nodeById(id);
      if (!node) return fail(`skills.${discipline}`, "Habilidade desconhecida.");
      if (node.requires.some((required) => !owned.has(required))) return fail(`skills.${discipline}`, "Pré-requisito ausente.");
      used += node.cost;
    }
    if (used > earned) return fail(`skills.${discipline}`, "Pontos de habilidade insuficientes.");
    if (owned.size > 0) normalizedSkills[discipline] = SKILL_TREE.filter((node) => owned.has(node.id)).map((node) => node.id);
  }

  const city = raw.city;
  if (!plainObject(city) || typeof city.name !== "string") return fail("city", "Cidade inválida.");
  const cityName = city.name.trim();
  if (cityName.length < 1 || cityName.length > 40 || /[\u0000-\u001f<>]/.test(cityName)) return fail("city.name", "Nome inválido.");

  return {
    ok: true,
    data: {
      schema: PROFILE_SCHEMA,
      settings: { gamificationVisible: settings.gamificationVisible, simplifiedMode: settings.simplifiedMode },
      mascot: { id: definition.id, nickname, cosmetics: [...(cosmetics as string[])] },
      skills: normalizedSkills,
      city: { name: cityName },
    },
  };
}
