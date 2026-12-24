import type { Page } from "@playwright/test";
import { STORAGE_DATABASE_VERSION } from "../../src/lib/storage/StorageVersion";

export async function readIndexedDBStore<T>(page: Page, storeName: string): Promise<T[]> {
  return page.evaluate(async ([name, version]) => new Promise<T[]>((resolve, reject) => {
    const scope = localStorage.getItem("studyai:storage-scope") || "guest";
    const databaseName = scope === "guest" ? "studyai-db" : `studyai-db:${scope}`;
    const request = indexedDB.open(databaseName, version as number);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(name as string)) {
        database.close();
        resolve([]);
        return;
      }
      let transaction: IDBTransaction;
      try {
        transaction = database.transaction(name as string, "readonly");
      } catch (error) {
        database.close();
        reject(error);
        return;
      }
      const values = transaction.objectStore(name as string).getAll();
      values.onsuccess = () => resolve(values.result as T[]);
      values.onerror = () => reject(values.error);
      transaction.oncomplete = () => database.close();
    };
  }), [storeName, STORAGE_DATABASE_VERSION] as [string, number]);
}

export async function putRecords(page: Page, store: string, records: unknown[]) {
  await page.evaluate(async ([name, version, values]) => new Promise<void>((resolve, reject) => {
    const scope = localStorage.getItem("studyai:storage-scope") || "guest";
    const request = indexedDB.open(scope === "guest" ? "studyai-db" : `studyai-db:${scope}`, version as number);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction(name as string, "readwrite");
      for (const value of values as unknown[]) transaction.objectStore(name as string).put(value);
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
    };
  }), [store, STORAGE_DATABASE_VERSION, records] as [string, number, unknown[]]);
}
