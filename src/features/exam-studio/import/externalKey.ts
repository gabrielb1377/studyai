import type { CandidateQuestion, SuggestedAnswerKey } from "./contracts";
import { applySuggestedAnswerKeyToDraft } from "./questionSegmenter";

export function matchKey(text: string, candidates: CandidateQuestion[]) {
  const entries = new Map<number,Set<string>>(), issues: string[] = [];
  const add = (n: number, value:string) => entries.set(n,(entries.get(n) ?? new Set()).add(value.toUpperCase()));
  const lines = text.trim().split(/\r?\n/).map(line => line.trim());
  for (let i=0;i<lines.length;i++) {
    const nums = lines[i].split(/[\s|;,]+/).filter(Boolean);
    const letters = lines[i+1]?.split(/[\s|;,]+/).filter(Boolean);
    if (nums.length > 1 && nums.every(n => /^\d+$/.test(n)) && letters?.length === nums.length && letters.every(l => /^[a-e]$/i.test(l))) {
      nums.forEach((n,j) => add(+n,letters[j])); i++; continue;
    }
    for (const match of lines[i].matchAll(/(?:^|[^\d])(\d{1,4})[\s.:\-|)–;]+([a-e])\b/gi)) add(+match[1],match[2]);
  }
  const numbers = candidates.map((c,i) => Number(c.questionNumber || i+1));
  let matched = 0;
  const next = candidates.map((c,i) => {
    const n = numbers[i], values = entries.get(n);
    if (!values) {issues.push(`Q${n} sem resposta`);return c;}
    const [value] = values;
    const prior = c.suggestedAnswerKey?.normalizedValue.toUpperCase();
    if (values.size > 1 || numbers.indexOf(n) !== numbers.lastIndexOf(n) || prior && prior !== value ||
        (c.reviewed && c.draft.kind === "single_choice" && c.draft.correction.correctId.toUpperCase() !== value)) {
      issues.push(`Q${n} divergente`); return c;
    }
    const key: SuggestedAnswerKey = {questionNumber:String(n),rawValue:value,normalizedValue:value,ambiguous:false,applied:false,approved:false,sourceReference:"Gabarito colado"};
    if (!applySuggestedAnswerKeyToDraft(c.draft,key).applied) {issues.push(`Q${n} incompatível`);return c;}
    matched++;
    return {...c,suggestedAnswerKey:key};
  });
  for (const n of entries.keys()) if (!numbers.includes(n)) issues.push(`Q${n} ausente no caderno`);
  return {next,matched,issues};
}
