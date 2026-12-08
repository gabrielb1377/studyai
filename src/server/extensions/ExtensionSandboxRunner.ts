/**
 * Onda 5 (W5-C) — Sandbox isolado de execução de ferramentas de extensão.
 *
 * Cada execução roda em um `worker_threads` descartável, com ambiente vazio (`env: {}`), limites de
 * memória e kill rígido, e dentro de um contexto `node:vm` sem protótipo, sem `process`, `require`,
 * `fetch`, `fs`, rede ou geração de código a partir de strings (`eval`/`Function` bloqueados).
 * O código da extensão recebe apenas uma string primitiva e devolve uma string primitiva.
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
try {
  const context = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } });
  const program = [
    '"use strict";',
    "var __input = " + JSON.stringify(workerData.input) + ";",
    "var __run = function run(input) {",
    workerData.source,
    "\n};",
    "(function () {",
    "  try {",
    "    var out = __run(__input);",
    '    if (typeof out !== "string") return JSON.stringify({ k: "error", m: "return_not_string" });',
    '    return JSON.stringify({ k: "ok", o: out });',
    "  } catch (e) {",
    '    var msg = ""; try { msg = String(e && e.message !== undefined ? e.message : e); } catch (_) { msg = "unprintable_error"; }',
    '    return JSON.stringify({ k: "error", m: msg.slice(0, 300) });',
    "  }",
    "})()",
  ].join("\n");
  const raw = new vm.Script(program, { filename: "extension.js" }).runInContext(context, { timeout: workerData.timeoutMs });
  parentPort.postMessage({ k: "raw", raw: typeof raw === "string" ? raw : "" });
} catch (error) {
  const code = error && error.code;
  parentPort.postMessage({ k: code === "ERR_SCRIPT_EXECUTION_TIMEOUT" ? "timeout" : "error", m: String((error && error.message) || "error").slice(0, 300) });
}
`;

const BLOCKED_PATTERN =
  /\b(process|require|module|exports|fetch|XMLHttpRequest|WebSocket|Buffer|setTimeout|setInterval|setImmediate|queueMicrotask|globalThis|__dirname|__filename|console)\b[^]*is not defined|Code generation from strings disallowed|dynamic import/i;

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
        workerData: { source: request.source, input: request.input, timeoutMs: Math.max(100, hardMs - HARD_KILL_GRACE_MS) },
        resourceLimits: { maxOldGenerationSizeMb: 48, maxYoungGenerationSizeMb: 16, codeRangeSizeMb: 16, stackSizeMb: 2 },
      });
      const finish = (value: ExtensionExecutionResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(killer);
        void worker.terminate();
        resolve(value);
      };
      const killer = setTimeout(() => finish(result("timeout", startedAt, { error: "timeout" })), hardMs);
      worker.on("message", (message: { k?: string; raw?: string; m?: string }) => {
        if (message.k === "timeout") return finish(result("timeout", startedAt, { error: "timeout" }));
        if (message.k === "error") {
          const text = message.m ?? "error";
          return finish(result(BLOCKED_PATTERN.test(text) ? "blocked" : "error", startedAt, { error: text }));
        }
        let parsed: { k?: string; o?: string; m?: string } = {};
        try {
          parsed = JSON.parse(message.raw ?? "") as typeof parsed;
        } catch {
          return finish(result("error", startedAt, { error: "invalid_result" }));
        }
        if (parsed.k === "ok" && typeof parsed.o === "string") {
          if (Buffer.byteLength(parsed.o, "utf8") > SANDBOX_LIMITS.maxOutputBytes) return finish(result("output_too_large", startedAt));
          return finish(result("ok", startedAt, { output: parsed.o }));
        }
        const text = typeof parsed.m === "string" ? parsed.m : "error";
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
