import { expect, test } from "@playwright/test";
import { startWindow, attemptDisposition } from "../src/server/exam-studio/attempt-policy";

const instant = new Date("2026-12-04T12:00:00.000Z");
const application = {
  status: "open" as const,
  opensAt: new Date("2026-12-04T12:00:00.000Z"),
  closesAt: new Date("2026-12-04T13:00:00.000Z"),
  durationMinutes: 30,
  lateEntryPolicy: "allow_until_close" as const,
};
test("o prazo considera o relógio fornecido pelo servidor e o fechamento", () => {
  expect(startWindow(application, instant)).toEqual({ allowed: true, startsAt: instant, deadline: new Date("2026-12-04T12:30:00.000Z") });
  expect(startWindow(application, new Date("2026-12-04T12:45:00.000Z"))).toEqual({ allowed: true, startsAt: new Date("2026-12-04T12:45:00.000Z"), deadline: application.closesAt });
  expect(startWindow(application, application.closesAt)).toEqual({ allowed: false, reason: "CLOSED" });
});
test("pausa bloqueia operações e encerramento ou prazo decorrido expiram a tentativa", () => {
  const deadline = new Date("2026-12-04T12:30:00.000Z");
  expect(attemptDisposition("paused", deadline, instant)).toBe("paused");
  expect(attemptDisposition("closed", deadline, instant)).toBe("expired");
  expect(attemptDisposition("open", deadline, deadline)).toBe("expired");
  expect(attemptDisposition("open", deadline, instant)).toBe("active");
});
test("aplica regras de entrada tardia e duração integral", () => {
  expect(startWindow({ ...application, lateEntryPolicy: "block" }, new Date("2026-12-04T12:00:01Z")))
    .toEqual({ allowed: false, reason: "LATE" });
  expect(startWindow({ ...application, lateEntryPolicy: "allow_with_full_duration" }, new Date("2026-12-04T12:45:00Z")))
    .toEqual({ allowed: true, startsAt: new Date("2026-12-04T12:45:00Z"), deadline: new Date("2026-12-04T13:15:00Z") });
});

test("confirmação antecipada bloqueia entrada tardia e inicia no horário previsto", () => {
  expect(startWindow({...application, lateEntryPolicy: "block"}, new Date("2026-12-04T11:50:00Z")))
    .toEqual({allowed: true, startsAt: instant, deadline: new Date("2026-12-04T12:30:00Z")});
});
