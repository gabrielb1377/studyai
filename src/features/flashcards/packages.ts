import JSZip from "jszip";
import type { SqlJsStatic } from "sql.js";
import type { Flashcard } from "@/types/flashcard";
import type { StudySummary } from "@/types/summary";
import { markdownText, summaryToMarkdown } from "@/lib/study-export";

// Esquema SQLite v11 para o importador de pacotes legados do Anki.
const schema = `
CREATE TABLE col(id INTEGER PRIMARY KEY,crt INTEGER NOT NULL,mod INTEGER NOT NULL,scm INTEGER NOT NULL,ver INTEGER NOT NULL,dty INTEGER NOT NULL,usn INTEGER NOT NULL,ls INTEGER NOT NULL,conf TEXT NOT NULL,models TEXT NOT NULL,decks TEXT NOT NULL,dconf TEXT NOT NULL,tags TEXT NOT NULL);
CREATE TABLE notes(id INTEGER PRIMARY KEY,guid TEXT NOT NULL,mid INTEGER NOT NULL,mod INTEGER NOT NULL,usn INTEGER NOT NULL,tags TEXT NOT NULL,flds TEXT NOT NULL,sfld INTEGER NOT NULL,csum INTEGER NOT NULL,flags INTEGER NOT NULL,data TEXT NOT NULL);
CREATE TABLE cards(id INTEGER PRIMARY KEY,nid INTEGER NOT NULL,did INTEGER NOT NULL,ord INTEGER NOT NULL,mod INTEGER NOT NULL,usn INTEGER NOT NULL,type INTEGER NOT NULL,queue INTEGER NOT NULL,due INTEGER NOT NULL,ivl INTEGER NOT NULL,factor INTEGER NOT NULL,reps INTEGER NOT NULL,lapses INTEGER NOT NULL,left INTEGER NOT NULL,odue INTEGER NOT NULL,odid INTEGER NOT NULL,flags INTEGER NOT NULL,data TEXT NOT NULL);
CREATE TABLE revlog(id INTEGER PRIMARY KEY,cid INTEGER NOT NULL,usn INTEGER NOT NULL,ease INTEGER NOT NULL,ivl INTEGER NOT NULL,lastIvl INTEGER NOT NULL,factor INTEGER NOT NULL,time INTEGER NOT NULL,type INTEGER NOT NULL);
CREATE TABLE graves(usn INTEGER NOT NULL,oid INTEGER NOT NULL,type INTEGER NOT NULL);
CREATE INDEX ix_cards_nid ON cards(nid);
CREATE INDEX ix_cards_sched ON cards(did,queue,due);
CREATE INDEX ix_notes_csum ON notes(csum);`;

const safe = (s:string) => markdownText(s.replace(/[\x00\x1f]/g,"")).replace(/\r?\n/g,"<br>");
const digest = async (s:string) => new Uint8Array(await crypto.subtle.digest("SHA-1",new TextEncoder().encode(s)));
export async function ankiPackage(title:string,cards:readonly Flashcard[],runtime?:SqlJsStatic) {
  const sql = runtime ?? await (await import("sql.js")).default({locateFile:()=>"/vendor/sql-wasm.wasm"});
  const db = new sql.Database(), zip = new JSZip(), media: Record<string,string> = {};
  const now = Date.now(), stamp = Math.floor(now/1000);
  const did = now, mid = 1700051515001;
  const model = {id:mid,name:"StudyAI · Básico",type:0,mod:stamp,usn:-1,sortf:0,did,
    tmpls:[{name:"Cartão",ord:0,qfmt:"{{Frente}}",afmt:"{{FrontSide}}<hr id=answer>{{Verso}}",did:null,bqfmt:"",bafmt:""}],
    flds:["Frente","Verso"].map((name,ord) => ({name,ord,sticky:false,rtl:false,font:"Arial",size:20,media:[]})),
    css:".card{font:20px Arial;text-align:left;line-height:1.5}img{max-width:100%}",latexPre:"",latexPost:"",latexsvg:false,req:[[0,"any",[0]]],tags:[],vers:[]};
  const deck = {id:did,name:plainTitle(title),mod:stamp,usn:-1,desc:"StudyAI",dyn:0,collapsed:false,browserCollapsed:false,conf:1,extendNew:0,extendRev:0,newToday:[0,0],revToday:[0,0],lrnToday:[0,0],timeToday:[0,0]};
  const config = {id:1,name:"Padrão",mod:stamp,usn:-1,maxTaken:60,timer:0,autoplay:true,replayq:true,dyn:false,
    new:{delays:[1,10],ints:[1,4,7],initialFactor:2500,order:1,perDay:20,bury:false},
    rev:{perDay:200,ease4:1.3,fuzz:.05,ivlFct:1,maxIvl:36500,hardFactor:1.2,bury:false},lapse:{delays:[10],mult:0,minInt:1,leechFails:8,leechAction:0}};
  try {
    db.run(schema);
    db.run("INSERT INTO col VALUES(1,?,?,?,11,0,0,0,?,?,?,?,?)",[stamp,now,now,JSON.stringify({curDeck:did,activeDecks:[did],nextPos:cards.length+1}),
      JSON.stringify({[mid]:model}),JSON.stringify({[did]:deck,1:{...deck,id:1,name:"Default"}}),JSON.stringify({1:config}),"{}"]);
    db.run("BEGIN");
    for (const [i,card] of cards.entries()) {
      const id = now+i, front = safe(card.question);
      const guid = Array.from((await digest(card.studyId + "/" + card.id)).slice(0,10),v => v.toString(16).padStart(2,"0")).join("");
      const checksum = new DataView((await digest(card.question)).buffer).getUint32(0);
      const image = card.image?.match(/^data:image\/(png|webp|jpeg);base64,([a-zA-Z0-9+/=]+)$/);
      let tag = "";
      if (image) {
        media[i] = `studyai-${guid}.${image[1]}`;
        zip.file(String(i),image[2],{base64:true});
        tag = `<br><img src="${media[i]}">`;
      }
      db.run("INSERT INTO notes VALUES(?,?,?,?,-1,' StudyAI ',?,?,?,0,'')",[id,guid,mid,stamp,front+tag+"\x1f"+safe(card.answer),card.question,checksum]);
      db.run("INSERT INTO cards VALUES(?,?,?,0,?,-1,0,0,?,0,0,0,0,0,0,0,0,'')",[id,id,did,stamp,i+1]);
    }
    db.run("COMMIT");
    zip.file("collection.anki2",db.export()); zip.file("media",JSON.stringify(media));
    return await zip.generateAsync({type:"uint8array",compression:"DEFLATE"});
  } finally {db.close();}
}

function plainTitle(title:string) {
  return title.replace(/[<>"\x00-\x1f:]/g," ").trim().slice(0,90) || "StudyAI";
}

export async function obsidianPack(title:string,cards:readonly Flashcard[],summaries:readonly StudySummary[]) {
  const zip = new JSZip(), now = new Date().toISOString();
  const index = ["[[Cartões]]"];
  for (const [i,s] of summaries.entries()) {
    const file = "Resumo-"+(i+1);
    index.push(`[[Resumos/${file}]] — ${markdownText(s.title)}`);
    zip.file("Resumos/"+file+".md",summaryToMarkdown(s.title,s.content,s.updatedAt)+"\n[[Índice]]\n");
  }
  zip.file("Índice.md",summaryToMarkdown(title,"",now)+index.map(v => "- "+v).join("\n"));
  zip.file("Cartões.md",summaryToMarkdown("Cartões",cards.map(c => "## "+c.question+"\n\n"+c.answer).join("\n\n"),now)+"\n[[Índice]]\n");
  return zip.generateAsync({type:"uint8array",compression:"DEFLATE"});
}
