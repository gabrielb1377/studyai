import { expect, test } from "@playwright/test";
import { getChatToolIntent, chatToolInstructions } from "../src/features/ai/tools/ChatToolIntent";

test("uma intenção de chat só concede o que a skill declarou e nunca confirma escrita", () => {
  const allowed = ["library", "flashcards", "js_execution"] as const;
  expect(chatToolInstructions(allowed)).toContain("library");
  expect(chatToolInstructions(allowed)).not.toContain("js_execution");
  expect(getChatToolIntent('{"tool":"library","args":{"query":"fotossíntese"}}', allowed)?.tool).toBe("library");
  expect(getChatToolIntent({ tool: "performance", args: {} }, allowed)).toBeNull();
  expect(getChatToolIntent({ tool: "js_execution", args: {} }, allowed)).toBeNull();
  expect(getChatToolIntent({ tool: "unknown", args: {} }, allowed)).toBeNull();
  expect(getChatToolIntent({ tool: "flashcards", args: { mode: "commit", proposalId: "p1" } }, allowed)).toBeNull();
  expect(getChatToolIntent({ tool: "flashcards", args: { mode: "prepare", confirmed: true } }, allowed)).toBeNull();
  expect(getChatToolIntent({ tool: "flashcards", args: { mode: "prepare" } }, allowed)?.tool).toBe("flashcards");
});
