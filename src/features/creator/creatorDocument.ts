import { validateExtensionManifest } from "@/server/extensions/ExtensionManifestValidator";
import type { ValidatedDocument } from "@/features/future-modules/moduleSchemas";
import { fail } from "@/features/future-modules/validation";
import { compileManifest, creatorDraftToDocument } from "./CreatorStudio";

/** Rascunho salvo só existe se o manifesto compilado passar pelo validador oficial da Onda 5. */
export function validateCreatorDocument(kind: string, title: unknown, content: unknown): ValidatedDocument {
  const { draft, title: cleanTitle, promptText } = creatorDraftToDocument(kind, title, content);
  const manifest = validateExtensionManifest(compileManifest(draft));
  if (!manifest.ok) {
    const issue = manifest.errors[0];
    return fail("content.manifest", `Manifesto recusado pelo validador (${issue.code} em ${issue.path || "raiz"}).`);
  }
  return { title: cleanTitle, content: draft as unknown as Record<string, unknown>, promptText };
}
