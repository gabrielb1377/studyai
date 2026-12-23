/** Leva um trecho do leitor para o Tutor do mesmo Workspace, mesmo que o painel ainda não esteja montado. */
export const READER_DRAFT_EVENT = "studyai:reader-draft";

let pending: { studyId: string; text: string } | undefined;

export function sendReaderDraft(studyId: string, text: string) {
  pending = { studyId, text };
  window.dispatchEvent(new CustomEvent("studyai:workspace-open", { detail: { type: "tutor" } }));
  window.dispatchEvent(new Event(READER_DRAFT_EVENT));
}

export function takeReaderDraft(studyId: string) {
  if (pending?.studyId !== studyId) return undefined;
  const { text } = pending;
  pending = undefined;
  return text;
}
