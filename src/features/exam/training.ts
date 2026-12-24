import type { QuizQuestion } from "@/types/quiz";
import { kit,recipe } from "@/features/study/kit";

export function variant(question: QuizQuestion, source: string, index:number): QuizQuestion {
  const bank = kit(source,recipe).questions.filter(q => q.question !== question.question);
  const replacement = bank.length ? bank[index % bank.length] : undefined;
  if (replacement) return {...question,...replacement,difficulty:question.difficulty,id:crypto.randomUUID()};
  const [first,...rest] = question.alternatives;
  return {...question,alternatives:[...rest,first],correctAnswer:(question.correctAnswer+rest.length)%question.alternatives.length};
}

export function forecast(remaining:number, recent:number, target:string, now=Date.now()) {
  const days = Math.ceil((Date.parse(target + "T23:59:59")-now)/86400000);
  if (!recent || !target || !Number.isFinite(days)) return;
  return days - Math.ceil(remaining*7/recent);
}
