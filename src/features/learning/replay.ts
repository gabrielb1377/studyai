import type {LearningActivity} from "./types";

export function calendarDay(date:Date) {
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
}
export function replay(events:readonly LearningActivity[],now=new Date(),month=calendarDay(now).slice(0,7)) {
  const days = new Map<string,{minutes:number;reviews:number}>();
  const slots = Array.from({length:6},(_,i) => ({start:i*4,total:0,correct:0}));
  const subjects = new Map<string,number>();
  let minutes = 0, reviews = 0, correct = 0;
  const journal:LearningActivity[] = [];
  for (const event of events) {
    const date = new Date(event.occurredAt);
    if (!Number.isFinite(date.getTime())) continue;
    const day = calendarDay(date);
    const n = event.correctAnswers+event.wrongAnswers;
    const item = days.get(day) ?? {minutes:0,reviews:0};
    item.minutes += event.durationMinutes;
    item.reviews += n;
    days.set(day,item);
    if (day === calendarDay(now)) journal.push(event);
    if (!day.startsWith(month+"-")) continue;
    minutes += event.durationMinutes;reviews += n;correct += event.correctAnswers;
    subjects.set(event.subject,(subjects.get(event.subject) ?? 0)+1);
    const slot = slots[Math.floor(date.getHours()/4)];
    slot.total += n;slot.correct += event.correctAnswers;
  }
  const best = slots.filter(s => s.total>0).sort((a,b) => b.correct/b.total - a.correct/a.total || b.total-a.total)[0];
  const heat = Array.from({length:112},(_,i) => {
    const date = new Date(now);
    date.setDate(date.getDate()-111+i);
    const day = calendarDay(date);
    return {day,...(days.get(day) ?? {minutes:0,reviews:0})};
  });
  const slides = [
    [String(Math.round(minutes))+" min","de dedicação"],
    [String(reviews),"respostas registradas"],
    [reviews ? Math.round(correct*100/reviews)+"%" : "—","de acerto"],
    [[...subjects].sort((a,b) => b[1]-a[1])[0]?.[0] ?? "—","matéria mais frequente"],
  ];
  return {heat,best,slots,journal:journal.sort((a,b) => a.occurredAt.localeCompare(b.occurredAt)),slides};
}
