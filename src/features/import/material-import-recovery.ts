import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import { currentDatabaseName } from "@/lib/storage/Database";
import { StorageManager } from "@/lib/storage/StorageManager";
import { MaterialService } from "@/services/material-service";
import type { Material } from "@/types/material";

export const interruptedImportMessage = "Importação interrompida.";
const localLocks = new Set<string>();

export function isProcessingImportedMaterial(material: Material) {
  return material.status === "processing" && (!material.sourceType || material.sourceType === "imported");
}

export async function withMaterialImportLock(run: () => Promise<void>): Promise<boolean> {
  const key = `studyai:material-import:${currentDatabaseName()}`;
  if (navigator.locks) {
    return navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
      if (!lock) return false;
      await run();
      return true;
    });
  }
  if (localLocks.has(key)) return false;
  localLocks.add(key);
  try {
    await run();
    return true;
  } finally {
    localLocks.delete(key);
  }
}

export async function recoverInterruptedImports() {
  const { generation, suspended } = SessionOperationManager.current();
  if (suspended) return;
  await withMaterialImportLock(async () => {
    const pending = (await MaterialService.load()).filter(isProcessingImportedMaterial);
    if (!pending.length || SessionOperationManager.current().generation !== generation) return;
    await StorageManager.transaction(["documents"], async (storage) => {
      for (const { id } of pending) {
        if (SessionOperationManager.current().generation !== generation) return;
        const material = await storage.get<Material>("documents", id);
        if (material && isProcessingImportedMaterial(material)) {
          await storage.put("documents", {
            ...material,
            status: "error",
            error: interruptedImportMessage,
            updatedAt: new Date().toISOString(),
          });
        }
      }
    });
  });
}
