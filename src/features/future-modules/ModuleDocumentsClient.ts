import { futureCall } from "./futureApi";

export interface ModuleDocumentSummary {
  id: string;
  module: string;
  kind: string;
  title: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ModuleDocument extends ModuleDocumentSummary {
  content: Record<string, unknown>;
}

const base = (module: string) => `/api/modules/${encodeURIComponent(module)}/documents`;

export const ModuleDocuments = {
  list: (ownerId: string, module: string, kind?: string) =>
    futureCall<{ documents: ModuleDocumentSummary[] }>(ownerId, "GET", `${base(module)}${kind ? `?kind=${encodeURIComponent(kind)}` : ""}`),
  get: (ownerId: string, module: string, id: string) =>
    futureCall<{ document: ModuleDocument; untrustedBlock: string }>(ownerId, "GET", `${base(module)}/${encodeURIComponent(id)}`),
  create: (ownerId: string, module: string, input: { kind: string; title: string; content: unknown }) =>
    futureCall<{ document: ModuleDocument }>(ownerId, "POST", base(module), input),
  update: (ownerId: string, module: string, id: string, input: { expectedVersion: number; title: string; content: unknown }) =>
    futureCall<{ document: ModuleDocument }>(ownerId, "PUT", `${base(module)}/${encodeURIComponent(id)}`, input),
  remove: (ownerId: string, module: string, id: string) => futureCall<{ deleted: boolean }>(ownerId, "DELETE", `${base(module)}/${encodeURIComponent(id)}`),
};
