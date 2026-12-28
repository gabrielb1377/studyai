import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as crypto from "node:crypto";
import ts from "typescript";
import * as protocol from "../src/features/sharing/share-content";
import { flashcardsToAnkiCsv, summaryToMarkdown } from "../src/lib/study-export";
import type { Flashcard } from "../src/types/flashcard";

test("CSV neutraliza fórmulas após separadores e Markdown não cria HTML ou links ativos", () => {
  for (const op of ["=", "+", "-", "@", "\r", "\t", "\n"]) {
    const exported = flashcardsToAnkiCsv([{ question: op + "demo", answer: " \u200b=1" } as Flashcard]);
    expect(exported).toMatch(/^"'/);
    expect(exported).toContain('","\' ');
  }
  const md = summaryToMarkdown("Título\n---\n<img>", "# A\n<script>1</script> [x](javascript:alert(1))", "x\n---");
  expect(md).not.toMatch(/<script|<img|\]\(|updated: x/);
  expect(md).toContain("# A");
});

test("quiz rejeita coerção de índice, alternativas em excesso e ignora campos privados", () => {
  const quiz = (correctAnswer: unknown, count = 3) => protocol.parseSharePayload({
    kind: "quiz", title: "Lei\u202e", items: [{ question: "P", alternatives: Array(count).fill("opção"), correctAnswer, ownerId: "privado" }],
  });
  for (const value of [null, "", false, 1.5, -1, 3]) expect(quiz(value)).toBeUndefined();
  expect(quiz(0, 9)).toBeUndefined();
  expect(quiz(1)?.title).toBe("Lei");
  expect(quiz(1)?.items[0]).not.toHaveProperty("ownerId");
});

test("códigos opacos, isolamento de cota, compatibilidade e expiração no instante exato", async () => {
  let now = Date.now();
  const state = new Map();
  const dependencies: Record<string, unknown> = {
    "server-only": {}, "node:crypto": crypto, "@/features/sharing/share-content": protocol,
    "@/server/database/Postgres": { hasPostgres: () => false },
  };
  const exports = {} as typeof import("../src/server/sharing/ShareService");
  const code = ts.transpileModule(readFileSync("src/server/sharing/ShareService.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, __studyAiShares: state, require: (id: string) => dependencies[id],
    Date: class extends Date { static now() { return now; } } });
  const service = exports.ShareService;
  const deck = { kind: "flashcards", title: "ABC", items: [{ question: "P", answer: "A" }] };
  const first = await service.create("alice", deck);
  expect(first.code).toMatch(/^[\w-]{22}$/);
  expect(await service.read(first.code)).not.toHaveProperty("ownerId");
  state.set("legacyCode12", { ...state.get(first.code), ownerId: "legacy" });
  expect(await service.read("legacyCode12")).toBeDefined();
  expect(await service.read("alice")).toBeUndefined();
  for (let i = 1; i < 50; i++) await service.create("alice", deck);
  expect(await service.create("alice", deck).catch((err: Error) => err.message)).toMatch(/Limite/);
  expect(await service.create("bob", deck)).toHaveProperty("code");
  now = Date.parse(first.expiresAt);
  expect(await service.read(first.code)).toBeUndefined();
  expect(await service.create("alice", deck)).toHaveProperty("code");
});

test("0018 só adiciona os índices reversíveis das consultas da V1.4", () => {
  const base = "migrations/0018_v15_access_indexes";
  const up = readFileSync(base + ".sql", "utf8");
  const down = readFileSync(base + ".rollback.sql", "utf8");
  expect(up).not.toMatch(/\b(DROP|DELETE|TRUNCATE)\b/i);
  for (const index of ["share_links_expiry", "room_checkins_room_day"]) {
    expect(up).toContain("CREATE INDEX IF NOT EXISTS " + index);
    expect(down).toContain("DROP INDEX IF EXISTS " + index);
  }
});
