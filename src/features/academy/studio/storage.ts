import { StorageManager } from "@/lib/storage/StorageManager";
import { SessionChangedError, SessionOperationManager } from "@/features/account/SessionOperationManager";
import type { StudioDocument } from "./types";

export const STUDIO_UPDATED_EVENT = "studyai:studio-updated";
const STUDIO_STORE = "studio-documents";

function emitUpdate() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(STUDIO_UPDATED_EVENT));
}

function isStudioDocument(value: unknown): value is StudioDocument {
  if (!value || typeof value !== "object") return false;
  const doc = value as Partial<StudioDocument>;
  return (
    typeof doc.id === "string" &&
    typeof doc.studyId === "string" &&
    typeof doc.title === "string" &&
    typeof doc.type === "string" &&
    typeof doc.template === "string" &&
    typeof doc.customization === "object" &&
    typeof doc.version === "number" &&
    typeof doc.status === "string" &&
    typeof doc.createdAt === "string" &&
    typeof doc.updatedAt === "string"
  );
}

export const StudioStorage = {
  async list(studyId?: string) {
    const documents = await StorageManager.getAll<unknown>(STUDIO_STORE);
    const filtered = documents.filter(isStudioDocument);
    if (studyId) {
      return filtered.filter((doc) => doc.studyId === studyId).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    }
    return filtered.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  },

  async get(id: string) {
    const document = await StorageManager.get<unknown>(STUDIO_STORE, id);
    return isStudioDocument(document) ? document : null;
  },

  async put(document: StudioDocument) {
    const generation = SessionOperationManager.current().generation;
    const assertCurrent = () => {
      if (!document.coursePlan) return;
      const session = SessionOperationManager.current();
      if (session.suspended || session.generation !== generation) throw new SessionChangedError();
    };
    const now = new Date().toISOString();
    const updatedDocument = {
      ...document,
      version: document.version + 1,
      updatedAt: now,
    };
    await StorageManager.transaction([STUDIO_STORE], async (storage) => {
      assertCurrent();
      const current = await storage.get<unknown>(STUDIO_STORE, document.id);
      assertCurrent();
      if (!isStudioDocument(current)) throw new Error("Documento não encontrado para salvar.");
      if (current.version !== document.version) {
        throw new Error("O documento foi alterado em outra operação. Reabra antes de salvar novamente.");
      }
      await storage.put(STUDIO_STORE, updatedDocument);
      assertCurrent();
    });
    assertCurrent();
    emitUpdate();
    return updatedDocument;
  },

  async create(document: Omit<StudioDocument, "id" | "version" | "createdAt" | "updatedAt">, assertCurrent?: () => void) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const record: StudioDocument = {
      ...document,
      id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    if (assertCurrent) {
      await StorageManager.transaction(["academy", STUDIO_STORE], async (storage) => {
        assertCurrent();
        if (!await storage.get("academy", record.studyId)) throw new Error("Estudo não encontrado nesta conta.");
        assertCurrent();
        await storage.put(STUDIO_STORE, record);
        assertCurrent();
      });
      assertCurrent();
    } else {
      await StorageManager.put(STUDIO_STORE, record);
    }
    emitUpdate();
    return record;
  },

  async remove(id: string) {
    await StorageManager.delete(STUDIO_STORE, id);
    emitUpdate();
  },

  async duplicate(id: string) {
    const original = await this.get(id);
    if (!original) throw new Error("Documento não encontrado");
    const duplicated = await this.create({
      ...original,
      title: `${original.title} (cópia)`,
      status: "draft",
    });
    return duplicated;
  },

  async getByStudyId(studyId: string) {
    const all = await this.list(studyId);
    return all;
  },
};
