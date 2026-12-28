import {MaterialBinaryStorage} from "@/services/material-binary-storage";
import {MaterialRuntimeStore} from "@/services/material-runtime-store";
import {CloudFileService} from "@/features/sync/CloudFileService";
import type {Material} from "@/types/material";
import {AuthClient} from "./AuthClient";
import { StorageManager } from "@/lib/storage/StorageManager";
import { STORAGE_SCHEMA_VERSION, STORAGE_STORES, type StorageStoreName } from "@/lib/storage/StorageVersion";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";

type PortableArchive = {
  product: "StudyAI";
  version: 1 | 2;
  schemaVersion: number;
  exportedAt: string;
  stores: Partial<Record<StorageStoreName, unknown[]>>;
  preferences?: Record<string, string>;
  originals?: {id:string;data:string}[];
  unavailable?: string[];
  account?:unknown;
};

const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
const MAX_RECORDS = 200_000;
const MAX_PREFERENCE_BYTES = 2 * 1024 * 1024;
const preferencePrefixes = [
  "studyai:workspace",
  "studyai:ai-settings",
  "studyai:platform-settings",
  "studyai:experience-settings",
  "studyai-theme",
  "studyai:sidebar",
  "studyai:language",
  "studyai:library-view",
  "studyai:teacher-preferences",
];

function portablePreference(key: string) {
  if (key.startsWith("studyai:v15:")) {
    const prefix = "studyai:v15:"+currentUserId()+":";
    return !!currentUserId() && key.startsWith(prefix) &&
      /^(?:skin|skin-image|season|track|review-pages|reading-accessible|letter-shortcuts|daily-minutes|generation|teaching-mode|teaching-depth|sql-history|sql-favorites|arcade-records|arcade-energy|error-causes|hide-sponsor|(?:bingo|reader-position|formula-sheet):.{1,250})$/.test(key.slice(prefix.length));
  }
  return preferencePrefixes.some((prefix) => key.startsWith(prefix));
}

function currentUserId(): string | null {
  if (typeof window === "undefined") return null;
  const session = SessionOperationManager.current();
  return session.userId ?? null;
}

function collectPreferences() {
  if (typeof localStorage === "undefined") return {};
  const userId = currentUserId();
  if (!userId) return {};
  const preferences: Record<string, string> = {};
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key || !portablePreference(key)) continue;
    const value = localStorage.getItem(key);
    if (value !== null && new TextEncoder().encode(value).byteLength <= MAX_PREFERENCE_BYTES) preferences[key] = value;
  }
  return preferences;
}

function isArchive(value: unknown): value is PortableArchive {
  if (!value || typeof value !== "object") return false;
  const archive = value as Partial<PortableArchive>;
  if (archive.product !== "StudyAI" || (archive.version !== 1 && archive.version !== 2) || typeof archive.stores !== "object" || !archive.stores) return false;
  if (!Number.isInteger(archive.schemaVersion) || Number(archive.schemaVersion) > STORAGE_SCHEMA_VERSION) return false;
  if (archive.originals && (!Array.isArray(archive.originals) || archive.originals.some(f => !f || typeof f.id !== "string" ||
    !/^[\w:.-]{1,200}$/.test(f.id) || typeof f.data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(f.data) || f.data.length%4 !== 0))) return false;
  let records = 0;
  for (const [store, values] of Object.entries(archive.stores)) {
    if (!STORAGE_STORES.includes(store as StorageStoreName) || !Array.isArray(values)) return false;
    records += values.length;
    if (records > MAX_RECORDS) return false;
  }
  if (archive.preferences && Object.entries(archive.preferences).some(([key, preference]) => !portablePreference(key) || typeof preference !== "string" || new TextEncoder().encode(preference).byteLength > MAX_PREFERENCE_BYTES)) return false;
  return true;
}

function portableMetadata(value:unknown) {
  const id = (value as {key?:unknown})?.key;
  return typeof id === "string" && !/^(cloud-sync:|session-local-|session-token|auth:|api-key|csrf|storage-migration)/i.test(id);
}

export const DataPortabilityService = {
  async exportArchive(onUnavailable?:(files:string[])=>void) {
    const owner = currentUserId();
    const generation = SessionOperationManager.current().generation;
    const operation = owner ? SessionOperationManager.start(owner) : undefined;
    try {
    const stores = Object.fromEntries(await Promise.all(STORAGE_STORES.map(async (store) => [store, await StorageManager.getAll(store)]))) as PortableArchive["stores"];
    const archive: PortableArchive = { product: "StudyAI", version: 2, schemaVersion: STORAGE_SCHEMA_VERSION, exportedAt: new Date().toISOString(), stores, preferences: collectPreferences() };
    archive.stores.metadata = archive.stores.metadata?.filter(portableMetadata);
    archive.originals = [];archive.unavailable = [];
    if (operation && navigator.onLine) {
      try {archive.account = await AuthClient.request("/api/account/portability",{operation,cache:"no-store"});}
      catch {archive.unavailable.push("Dados da conta online");}
    } else if (owner) archive.unavailable.push("Dados da conta online");
    let bytes = new Blob([JSON.stringify(archive)]).size;
    for (const doc of (stores.documents ?? []) as Material[]) {
      if (!doc.id || !doc.name || !doc.size || doc.sourceType === "ai-generated") continue;
      if (/html|javascript|svg|xml/i.test(doc.mimeType)) {archive.unavailable.push(doc.name);continue;}
      operation?.assertCurrent();
      if (bytes+Math.ceil(doc.size*4/3)>MAX_ARCHIVE_BYTES-65536 || !/^[\w:.-]{1,200}$/.test(doc.id)) {archive.unavailable.push(doc.name);continue;}
      const file = MaterialRuntimeStore.get(doc.id)?.file ?? await MaterialBinaryStorage.load(doc) ??
        (operation && navigator.onLine ? await CloudFileService.download(doc,operation).catch(()=>null) : null);
      if (!file || file.size>MAX_ARCHIVE_BYTES*0.75) {archive.unavailable.push(doc.name);continue;}
      const data = await new Promise<string>((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(Error("Não foi possível ler um arquivo."));
        reader.readAsDataURL(file);
      });
      bytes += data.length;archive.originals.push({id:doc.id,data});
    }
    if (generation !== SessionOperationManager.current().generation) throw Error("A conta foi alterada.");
    const blob = new Blob([JSON.stringify(archive)],{type:"application/json"});
    if (blob.size>MAX_ARCHIVE_BYTES) throw Error("Registros acima do limite de restauração de 50 MB.");
    onUnavailable?.(archive.unavailable);
    return blob;
    } finally {operation?.release();}
  },
  download(blob: Blob, prefix = "studyai-backup") {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  },
  async importArchive(file: File) {
    if (file.size > MAX_ARCHIVE_BYTES) throw new Error("O backup excede o limite de 50 MB para restauração local.");
    const generation = SessionOperationManager.current().generation;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      throw new Error("Este arquivo não é um backup válido do StudyAI.");
    }
    if (!isArchive(parsed)) throw new Error("Este arquivo não é um backup válido do StudyAI.");
    const check = () => {if (SessionOperationManager.current().generation !== generation) throw Error("Conta alterada durante a restauração.");};
    check();
    const originals = parsed.originals ?? [];
    const docs = (parsed.stores.documents ?? []) as Material[];
    if (new Set(originals.map(item => item.id)).size !== originals.length) throw Error("Original duplicado.");
    for (const item of originals) {
      const doc = docs.find(d => d.id === item.id);
      if (!doc || doc.size !== item.data.length/4*3-(item.data.endsWith("==") ? 2 : item.data.endsWith("=") ? 1 : 0) ||
          typeof doc.name !== "string" || typeof doc.mimeType !== "string" || /html|javascript|svg|xml/i.test(doc.mimeType)) throw Error("Original inválido no backup.");
    }
    for (const [key,raw] of Object.entries(parsed.preferences ?? {})) {
      if (!key.startsWith("studyai:v15:")) continue;
      const value = JSON.parse(raw);
      if (key.endsWith(":season") && (!value || !["events","album","goals","frozen","claims","medals","wagers"].every(k => Array.isArray(value[k])) ||
        !value.skills || !Number.isFinite(value.xp) || value.xp<0 || value.xp>10000000)) throw Error("Temporada inválida.");
      if (/:(review-pages|sql-history|sql-favorites)$/.test(key) && !Array.isArray(value)) throw Error("Preferência inválida.");
    }
    for (const item of originals) {
      check();
      const doc = docs.find(d => d.id === item.id)!;
      const file = new File([Uint8Array.from(atob(item.data),c => c.charCodeAt(0))],doc.name,{type:doc.mimeType,lastModified:doc.lastModified});
      // Novo identificador impede substituir binários existentes se a transação falhar.
      doc.binaryStorageId = crypto.randomUUID();
      if (!await MaterialBinaryStorage.save(doc.binaryStorageId,file)) throw Error("Sem espaço para restaurar os originais.");
      doc.persistentBinary = true;
    }
    check();
    await StorageManager.transaction(STORAGE_STORES, async (storage) => {
      for (const store of STORAGE_STORES) {
        check();
        for (const record of parsed.stores[store] ?? []) {
          if (store !== "metadata" || portableMetadata(record)) await storage.put(store, record);
        }
      }
    });
    if (typeof localStorage !== "undefined") {
      check();
      const userId = currentUserId();
      if (userId) {
        for (const [key, value] of Object.entries(parsed.preferences ?? {})) localStorage.setItem(key, value);
        window.dispatchEvent(new Event("studyai:local-change"));
        window.dispatchEvent(new Event("studyai:workspace-updated"));
      }
    }
    return parsed;
  },
  async clearLocalData() {
    for (const store of STORAGE_STORES) await StorageManager.replaceAll(store, []);
  },
};
