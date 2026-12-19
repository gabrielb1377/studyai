import { expect, test } from "@playwright/test";
import { isObsoleteInitializationError } from "../src/lib/storage/StorageBootstrap";

test("somente cancelamento por troca de geração é tratado como inicialização obsoleta", () => {
  const staleTransaction = new Error("A conta mudou durante a transação local. Tente novamente.");
  const staleOpening = new Error("A conta mudou durante a abertura do armazenamento local. Tente novamente.");
  expect(isObsoleteInitializationError(staleTransaction, 1, 2)).toBe(true);
  expect(isObsoleteInitializationError(staleOpening, 1, 2)).toBe(true);
  expect(isObsoleteInitializationError(staleTransaction, 1, 1)).toBe(false);
  expect(isObsoleteInitializationError(new Error("O armazenamento local está cheio."), 1, 2)).toBe(false);
  expect(isObsoleteInitializationError(new Error("O IndexedDB não está disponível neste navegador."), 1, 2)).toBe(false);
});
