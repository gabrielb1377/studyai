import "server-only";

import { requireActiveSession } from "@/server/auth/http";
import { FutureError } from "./FutureError";
import { ModuleDocumentStore } from "./ModuleDocumentStore";
import { futureBody, futureError, futureGuard, futureReply } from "./futureHttp";

type ModuleParams = Promise<{ module: string }>;
type DocParams = Promise<{ module: string; id: string }>;

export async function listDocumentsEndpoint(request: Request, params: ModuleParams) {
  try {
    const { user, rejection } = await futureGuard(request, false, "doc-list", 240, "Muitas consultas aos documentos.");
    if (rejection) return rejection;
    const { module } = await params;
    const params2 = new URL(request.url).searchParams;
    const kind = params2.get("kind") ?? undefined;
    const include = params2.get("include");
    if (include !== null && include !== "content") throw new FutureError("INVALID_INPUT", 400, { field: "include" });
    const documents = include === "content" ? await ModuleDocumentStore.listWithContent(user.sub, module, kind) : await ModuleDocumentStore.list(user.sub, module, kind);
    await requireActiveSession(request, user, true);
    return futureReply({ documents });
  } catch (error) {
    return futureError(error);
  }
}

export async function createDocumentEndpoint(request: Request, params: ModuleParams) {
  try {
    const { user, rejection } = await futureGuard(request, true, "doc-write", 60, "Aguarde antes de salvar outro documento.");
    if (rejection) return rejection;
    const { module } = await params;
    const raw = await futureBody(request, 256 * 1024, ["kind", "title", "content"]);
    const document = await ModuleDocumentStore.create(user.sub, user.sessionId, module, { kind: raw.kind, title: raw.title, content: raw.content });
    await requireActiveSession(request, user, true);
    return futureReply({ document }, 201);
  } catch (error) {
    return futureError(error);
  }
}

export async function getDocumentEndpoint(request: Request, params: DocParams) {
  try {
    const { user, rejection } = await futureGuard(request, false, "doc-get", 240, "Muitas consultas ao documento.");
    if (rejection) return rejection;
    const { module, id } = await params;
    const data = await ModuleDocumentStore.get(user.sub, module, id);
    await requireActiveSession(request, user, true);
    return futureReply(data);
  } catch (error) {
    return futureError(error);
  }
}

export async function updateDocumentEndpoint(request: Request, params: DocParams) {
  try {
    const { user, rejection } = await futureGuard(request, true, "doc-write", 60, "Aguarde antes de salvar novamente.");
    if (rejection) return rejection;
    const { module, id } = await params;
    const raw = await futureBody(request, 256 * 1024, ["expectedVersion", "title", "content"]);
    if (typeof raw.expectedVersion !== "number") throw new FutureError("INVALID_INPUT", 400, { field: "expectedVersion" });
    const document = await ModuleDocumentStore.update(user.sub, user.sessionId, module, id, { expectedVersion: raw.expectedVersion, title: raw.title, content: raw.content });
    await requireActiveSession(request, user, true);
    return futureReply({ document });
  } catch (error) {
    return futureError(error);
  }
}

export async function deleteDocumentEndpoint(request: Request, params: DocParams) {
  try {
    const { user, rejection } = await futureGuard(request, true, "doc-write", 60, "Aguarde antes de excluir novamente.");
    if (rejection) return rejection;
    const { module, id } = await params;
    const result = await ModuleDocumentStore.remove(user.sub, user.sessionId, module, id);
    await requireActiveSession(request, user, true);
    return futureReply(result);
  } catch (error) {
    return futureError(error);
  }
}
