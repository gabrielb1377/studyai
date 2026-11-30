// Empacota o harness B3 em um único arquivo para uso exclusivo do Playwright.
// Usa o esbuild já presente em node_modules (dependência transitiva; não é adicionado a package.json).
// Saída em test-results/ (ignorado pelo Git). Nunca escreve em .next/, dist/ ou public/.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const esbuild = require("esbuild");

export function buildHarness({ outDir = path.join(root, "test-results", "harness-b3") } = {}) {
  mkdirSync(outDir, { recursive: true });
  const outfile = path.join(outDir, "harness.js");
  esbuild.buildSync({
    entryPoints: [path.join(here, "entry.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    sourcemap: false,
    minify: false,
    outfile,
    tsconfig: path.join(root, "tsconfig.json"),
    alias: { "server-only": path.join(here, "server-only-stub.js") },
    define: { "process.env.NODE_ENV": '"test"', "process.env.NEXT_PUBLIC_ENABLE_AI_TOOLS": "undefined" },
    logLevel: "silent",
  });
  return outfile;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(buildHarness());
}
