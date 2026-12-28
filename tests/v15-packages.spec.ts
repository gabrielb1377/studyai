import { test,expect } from "@playwright/test";
import JSZip from "jszip";
import init from "sql.js";
import { ankiPackage,obsidianPack } from "../src/features/flashcards/packages";
import { synthesize } from "../src/features/voice/tts";

const card = {id:"c1",studyId:"s1",question:"<script>alert()</script>",answer:"ação",difficulty:"easy" as const,correctAnswers:0,wrongAnswers:0,createdAt:"",updatedAt:""};
test("Anki contém banco SQLite v11 íntegro, campos escapados e notas vinculadas",async () => {
  const sql = await init();
  const zip = await JSZip.loadAsync(await ankiPackage("Prática",[card,{...card,id:"c2"}],sql));
  const db = new sql.Database(await zip.file("collection.anki2")!.async("uint8array"));
  expect(db.exec("PRAGMA integrity_check")[0].values).toEqual([["ok"]]);
  expect(db.exec("SELECT ver FROM col")[0].values).toEqual([[11]]);
  expect(db.exec("SELECT count(*) FROM notes JOIN cards ON cards.nid=notes.id")[0].values).toEqual([[2]]);
  expect(db.exec("SELECT flds FROM notes")[0].values[0][0]).toBe("&lt;script&gt;alert()&lt;/script&gt;\x1fação");
  db.close();
  expect(await zip.file("media")!.async("string")).toBe("{}");
});
test("Obsidian usa nomes fixos, YAML e links internos",async () => {
  const zip = await JSZip.loadAsync(await obsidianPack("x",[card],[{id:"r",conversationId:"c",title:"../x",content:"[[falso]]",createdAt:"",updatedAt:"2026-12-23"}]));
  expect(await zip.file("Índice.md")!.async("string")).toContain("[[Resumos/Resumo-1]]");
  expect(await zip.file("Resumos/Resumo-1.md")!.async("string")).toContain("updated: 2026-12-23");
  expect(await zip.file("Cartões.md")!.async("string")).not.toContain("<script>");
});
test("TTS usa resposta simulada e falha fechada sem áudio",async () => {
  const signal = new AbortController().signal;
  const audio = await synthesize("Teste","fake",signal,async (_,init) => {
    expect(init?.body).not.toContain("fake");
    return Response.json({steps:[{type:"model_output",content:[{type:"audio",data:"UklGRg=="}]}]});
  });
  expect(audio.data).toBe("UklGRg==");
  await expect(synthesize("Teste","fake",signal,async () => Response.json({}))).rejects.toThrow();
});
