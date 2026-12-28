/**
 * Onda 5 (W5-C) — Sandbox isolado de execução de ferramentas de extensão.
 *
 * Cada execução roda em um `worker_threads` descartável, com ambiente vazio (`env: {}`), limites de
 * memória e kill rígido, e dentro de um contexto `node:vm` sem protótipo, sem `process`, `require`,
 * `fetch`, `fs`, `Atomics`, `SharedArrayBuffer`, `WebAssembly`, rede ou geração de código a partir
 * de strings (`eval`/`Function`/dynamic `import` bloqueados).
 * O código da extensão recebe apenas uma string primitiva imutável e devolve uma string primitiva,
 * validada fora do contexto da VM sem invocar getters ou `JSON.stringify` do código não confiável.
 */
import { Worker } from "node:worker_threads";
import { sanitizeUntrustedBoundaries, wrapUntrustedMaterialData } from "../../features/ai/UntrustedDataBoundary";
import { SANDBOX_LIMITS, type ExtensionExecutionResult } from "../../features/extensions/contracts";

const MAX_CONCURRENT_SANDBOXES = 4;
const HARD_KILL_GRACE_MS = 400;
let running = 0;

const WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require("node:worker_threads");
const vm = require("node:vm");

function readOwnStringProp(obj, key) {
  if (!obj || (typeof obj !== "object" && typeof obj !== "function")) return null;
  try {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    return desc && "value" in desc && typeof desc.value === "string" ? desc.value : null;
  } catch {
    return null;
  }
}

try {
  const context = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } });
  Object.defineProperty(context, "__studyai_input", {
    value: String(workerData.input),
    writable: false,
    configurable: false,
    enumerable: false,
  });

  // Remove primitivas de concorrência/memória compartilhada e congela protótipos base na VM.
  new vm.Script(
    '"use strict";' +
      'for (const name of ["Atomics", "SharedArrayBuffer", "WebAssembly", "FinalizationRegistry", "WeakRef"]) {' +
      '  try { delete globalThis[name]; } catch {}' +
      '}' +
      'try { Object.freeze(Object.prototype); } catch {}' +
      'try { Object.freeze(Function.prototype); } catch {}' +
      'try { Object.freeze(Array.prototype); } catch {}' +
      'try { Object.freeze(String.prototype); } catch {}',
    { filename: "sandbox-bootstrap.js" },
  ).runInContext(context, { timeout: 200 });

  const script = new vm.Script('"use strict";\n(function run(input) {\n' + workerData.source + "\n})(__studyai_input);", {
    filename: "extension.js",
    importModuleDynamically: () => {
      throw new Error("dynamic import disallowed");
    },
  });

  const out = script.runInContext(context, { timeout: workerData.timeoutMs, breakOnSigint: true });
  if (typeof out !== "string") {
    parentPort.postMessage({ k: "error", m: "return_not_string" });
  } else if (Buffer.byteLength(out, "utf8") > workerData.maxOutputBytes) {
    parentPort.postMessage({ k: "output_too_large" });
  } else {
    parentPort.postMessage({ k: "ok", o: out });
  }
} catch (error) {
  const code = readOwnStringProp(error, "code");
  if (code === "ERR_SCRIPT_EXECUTION_TIMEOUT") {
    parentPort.postMessage({ k: "timeout" });
  } else if (code === "ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING") {
    parentPort.postMessage({ k: "error", m: "dynamic import disallowed" });
  } else {
    const rawMsg =
      typeof error === "string"
        ? error
        : (readOwnStringProp(error, "message") ?? code ?? "extension_error");
    parentPort.postMessage({ k: "error", m: rawMsg.slice(0, 300) });
  }
}
`;

const BLOCKED_PATTERN =
  /\b(process|require|module|exports|fetch|XMLHttpRequest|WebSocket|Buffer|setTimeout|setInterval|setImmediate|queueMicrotask|globalThis|__dirname|__filename|console|Atomics|SharedArrayBuffer|WebAssembly)\b[^]*(?:is not defined|is not a constructor|Cannot read properties of undefined)|Code generation from strings disallowed|dynamic import|ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING/i;

function result(
  status: ExtensionExecutionResult["status"],
  startedAt: number,
  extra: { output?: string; error?: string } = {},
): ExtensionExecutionResult {
  const output = extra.output === undefined ? null : sanitizeUntrustedBoundaries(extra.output);
  return {
    status,
    output,
    untrustedBlock: output === null ? null : wrapUntrustedMaterialData([output]),
    error: extra.error === undefined ? null : sanitizeUntrustedBoundaries(extra.error).slice(0, 300),
    durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
  };
}

export interface SandboxRequest {
  readonly source: string;
  readonly input: string;
  readonly timeoutMs?: number;
}

export async function runInSandbox(request: SandboxRequest): Promise<ExtensionExecutionResult> {
  const startedAt = performance.now();
  if (Buffer.byteLength(request.input, "utf8") > SANDBOX_LIMITS.maxInputBytes) return result("input_too_large", startedAt);
  if (Buffer.byteLength(request.source, "utf8") > SANDBOX_LIMITS.maxSourceBytes) return result("error", startedAt, { error: "source_too_large" });
  if (running >= MAX_CONCURRENT_SANDBOXES) return result("resource_limit", startedAt, { error: "sandbox_busy" });

  const hardMs = Math.min(request.timeoutMs ?? SANDBOX_LIMITS.timeoutMs, SANDBOX_LIMITS.timeoutMs);
  running += 1;
  try {
    return await new Promise<ExtensionExecutionResult>((resolve) => {
      let settled = false;
      const worker = new Worker(WORKER_SOURCE, {
        eval: true,
        env: {},
        stdout: true,
        stderr: true,
        workerData: {
          source: request.source,
          input: request.input,
          timeoutMs: Math.max(100, hardMs - HARD_KILL_GRACE_MS),
          maxOutputBytes: SANDBOX_LIMITS.maxOutputBytes,
        },
        resourceLimits: { maxOldGenerationSizeMb: 48, maxYoungGenerationSizeMb: 16, codeRangeSizeMb: 16, stackSizeMb: 2 },
      });
      worker.stdout?.destroy();
      worker.stderr?.destroy();

      const finish = (value: ExtensionExecutionResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(killer);
        void worker.terminate().catch(() => undefined).finally(() => resolve(value));
      };
      const killer = setTimeout(() => finish(result("timeout", startedAt, { error: "timeout" })), hardMs);
      worker.on("message", (message: { k?: string; o?: string; m?: string }) => {
        if (message.k === "timeout") return finish(result("timeout", startedAt, { error: "timeout" }));
        if (message.k === "output_too_large") return finish(result("output_too_large", startedAt));
        if (message.k === "ok" && typeof message.o === "string") {
          if (Buffer.byteLength(message.o, "utf8") > SANDBOX_LIMITS.maxOutputBytes) {
            return finish(result("output_too_large", startedAt));
          }
          return finish(result("ok", startedAt, { output: message.o }));
        }
        const text = typeof message.m === "string" ? message.m : "error";
        return finish(result(BLOCKED_PATTERN.test(text) ? "blocked" : "error", startedAt, { error: text }));
      });
      worker.on("error", (error: Error & { code?: string }) => {
        if (error.code === "ERR_WORKER_OUT_OF_MEMORY") return finish(result("resource_limit", startedAt, { error: "memory_limit" }));
        return finish(result("error", startedAt, { error: "worker_error" }));
      });
      worker.on("exit", () => finish(result("error", startedAt, { error: "worker_exit" })));
    });
  } finally {
    running -= 1;
  }
}
