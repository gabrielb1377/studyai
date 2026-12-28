export const styles = ["Direto ao ponto", "Didático", "Acadêmico"];
export const focuses = ["Conceitos", "Pegadinhas", "Exemplos práticos"];
export type Recipe = { style: string; focus: string; length: "Curto" | "Completo"; persona: string };
export const recipe: Recipe = { style: styles[0], focus: focuses[0], length: "Curto", persona: "" };
const excluded = new Set("para sobre esse essa como pelo pela entre quando mais isso mesmo mesmo onde antes depois pode está deste esta deve cada deles destas entre serem assim também para porque".split(" "));
export function words(text: string) {
  return (text.toLocaleLowerCase("pt-BR").match(/[\p{L}][\p{L}\d_-]{3,}/gu) ?? []).filter(w => !excluded.has(w));
}

export function terms(text: string) {
  const counts = new Map<string, number>();
  for (const word of words(text.slice(0, 250_000))) counts.set(word, (counts.get(word) ?? 0) + 1);
  return [...counts.keys()].sort((a,b) => counts.get(b)! - counts.get(a)!);
}

const normalize = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\d]+/gu, " ").trim();
export function similar(a: string, b: string) {
  const first = normalize(a), second = normalize(b);
  if (first === second) return true;
  if (a.includes("_____") && b.includes("_____")) return false;
  const x = new Set(first.split(" ")), y = new Set(second.split(" "));
  if (Math.min(x.size,y.size) < 5) return false;
  const shared = [...x].filter(t => y.has(t)).length;
  return shared / (x.size + y.size - shared) >= .82;
}

export function uniqueCards<T extends { question: string }>(items: T[], existing: readonly { question: string }[]) {
  const accepted: T[] = [];
  for (const item of items) {
    if (![...existing, ...accepted].some(saved => similar(saved.question, item.question))) accepted.push(item);
  }
  return accepted;
}
export const statements = (text: string) => [...new Set(text.slice(0, 250_000).split(/(?<=[.!?;])\s+|\n+/)
  .map(value => value.replace(/^[-#*\s]+/, "").trim()).filter(value => value.length > 8))];

export function kit(text: string, settings: Recipe) {
  const lines = statements(text);
  const vocabulary = terms(text).slice(0, 120);
  const boost = settings.focus === focuses[1] ? /exceto|sempre|nunca|salvo|apenas|incorret|não/i :
    settings.focus === focuses[2] ? /exemplo|caso|como|aplic|resultado|=>|=/i : /significa|consiste|define|são|é |chama/i;
  const ranked = lines.map((line, i) => ({ line, i, score: (boost.test(line) ? 10 : 0) +
    words(line).filter(term => vocabulary.slice(0, 15).includes(term)).length / Math.max(1, line.length) }))
    .sort((a,b) => b.score - a.score || a.i - b.i).slice(0, 80);
  const chosen = ranked.slice(0, settings.length === "Curto" ? 5 : 12);
  const summary = chosen.map(({ line, i }, n) => {
    const label = settings.style === styles[2] ? `${n+1}. ` : settings.style === styles[1] ? "• Lembre-se de que " : "• ";
    return label + line.slice(0, 400) + (settings.style === styles[1] && lines[i + 1] ? " " + lines[i+1].slice(0,180) : "");
  });
  const cards = [];
  for (const {line} of ranked) {
    const seen = new Set<string>();
    const tokens = words(line);
    for (const term of tokens) {
      if (seen.has(term)) continue;
      seen.add(term);
      const start = line.toLocaleLowerCase("pt-BR").indexOf(term);
      const excerpt = line.slice(Math.max(0, start - 88), start + term.length + 105);
      const masked = excerpt.replace(new RegExp(`(?<![\\p{L}\\d_-])${term}(?![\\p{L}\\d_-])`, "giu"), "_____");
      if (!masked.includes("_____")) continue;
      const question = (settings.style === styles[2] ? "Identifique o termo omitido. " : "Complete. ") + masked;
      cards.push({ question, answer: term + " — " + excerpt, term, difficulty: "medium" as const });
      if (cards.length >= 60 || seen.size >= 10) break;
    }
    if (cards.length >= 60) break;
  }
  const deck = [...cards].sort((a,b) => (vocabulary.includes(a.term) ? vocabulary.indexOf(a.term) : 120) - (vocabulary.includes(b.term) ? vocabulary.indexOf(b.term) : 120))
    .filter((item,i,list) => list.findIndex(v => v.term === item.term) === i).slice(0, 10);
  const questions = deck.slice(0, 5).map((card, n) => {
    const alternatives = vocabulary.filter(v => v !== card.term && !card.question.toLowerCase().includes(v)).slice(0, 4);
    for (const word of vocabulary) {
      if (alternatives.length === 4) break;
      if (word !== card.term && !alternatives.includes(word)) alternatives.push(word);
    }
    const correctAnswer = (n * 3 + 1) % (alternatives.length + 1);
    alternatives.splice(correctAnswer, 0, card.term);
    const explanation = alternatives.map((option, i) => i === correctAnswer ? `${option} recompõe o trecho original. ${card.answer}` :
      `${option} não é o termo empregado nessa passagem.`).join("\n");
    return { question: card.question, alternatives, correctAnswer, explanation, difficulty: card.difficulty };
  }).filter(q => q.alternatives.length >= 2);
  const sheet = ["Termos-chave", vocabulary.slice(0,12).join(" · "), "", "Pontos essenciais",
    ...chosen.slice(0,8).map(v => "• " + v.line.slice(0,175)), "", "Fórmulas e exceções",
    ...lines.filter(l => /[=±÷∑]|exceto|salvo/i.test(l)).slice(0,4).map(v => v.slice(0,115))].join("\n");
  return { summary: summary.join("\n"), cards: deck, questions, sheet };
}

export function tutorInstruction(text: string, mode: string, level: number, config?: Recipe) {
  const context = [
    mode === "feynman" && "Avalie minha explicação pela técnica de Feynman. Mostre lacunas, imprecisões e uma versão lapidada.",
    mode === "socratic" && "Não me dê a resposta. Faça uma pergunta-guia de cada vez e espere minha tentativa.",
    level === 0 && "Explique como para uma criança de 10 anos.", level === 2 && "Use precisão técnica de pós-graduação.",
    config && `Estilo ${config.style}. Foco em ${config.focus}. Tamanho ${config.length}. ${config.persona.slice(0,280)}`,
  ].filter(Boolean).join(" ");
  return context ? context + "\n\n" + text : text;
}
