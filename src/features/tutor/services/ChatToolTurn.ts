"use client";

import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import { SkillRegistry, isSkillsEnabled } from "@/features/ai/skills";
import { ToolRegistry, defaultToolGateway, isToolsEnabled } from "@/features/ai/tools";
import { getChatToolIntent, isChatTransformation, type ChatToolRequest } from "@/features/ai/tools/ChatToolIntent";
import type { ToolProposalRecord } from "@/features/ai/tools/ToolConfirmationService";
import type { ToolTrustedContext } from "@/features/ai/tools/types";

export type ChatToolTurnIdentity = {
  readonly userId: string;
  readonly sessionId: string;
  readonly generation: number;
  readonly turnId: string;
};

export function startChatToolTurn(request: ChatToolRequest, identity: ChatToolTurnIdentity) {
  if (!isToolsEnabled() || !isSkillsEnabled()) throw new Error("Ferramentas indisponíveis.");
  const skill = SkillRegistry.get(request.skillId, request.skillVersion);
  const intent = skill ? getChatToolIntent(request.intent, skill.allowedTools) : null;
  const tool = intent && ToolRegistry.get(intent.tool)?.spec;
  if (!skill || !intent || !tool?.available || tool.scope.crossAccountAllowed ||
      (tool.class !== "read" && tool.class !== "transform")) throw new Error("Ferramenta indisponível.");
  const operation = SessionOperationManager.start(identity.userId);
  if (operation.generation !== identity.generation || !identity.sessionId) {
    operation.release();
    throw new Error("A sessão mudou.");
  }
  const context: ToolTrustedContext = {
    userId: operation.userId,
    sessionId: identity.sessionId,
    turnId: identity.turnId,
    skillId: skill.id,
    skillVersion: skill.version,
    grantedScopes: tool.scope.requiredScopes,
    grantedPermissions: [tool.class],
  };
  const confirmations = defaultToolGateway.getConfirmationService();
  let proposal: ToolProposalRecord | null = null;
  let closed = false;
  let started = false;
  let committed = false;

  const cancelProposal = (proposalId: string) => confirmations.cancelProposal({ ...context, proposalId });
  const assertCurrent = () => {
    operation.assertCurrent();
    if (closed || !isToolsEnabled() || !isSkillsEnabled()) throw new Error("Ferramenta cancelada.");
  };

  return {
    async run() {
      assertCurrent();
      if (started) throw new Error("Ferramenta já solicitada.");
      started = true;
      const result = await defaultToolGateway.execute(intent, context);
      const proposalId = result.output?.proposalId;
      if (typeof proposalId === "string" && isChatTransformation(intent.tool)) {
        if (closed || operation.signal.aborted) cancelProposal(proposalId);
        else proposal = confirmations.getPreview(proposalId, context);
      }
      assertCurrent();
      return { result, preview: proposal && {
        expiresAt: proposal.expiresAt,
        destination: proposal.destination,
        data: proposal.preview,
      } };
    },
    async confirm() {
      assertCurrent();
      if (!proposal || committed) throw new Error("Prévia indisponível.");
      committed = true;
      const { proposalId, previewHash } = proposal;
      // Called exclusively by the explicit confirmation button after displaying the stored preview.
      if (!confirmations.markPreviewShown(proposalId, context)) throw new Error("Prévia expirada ou indisponível.");
      const approved = confirmations.confirmProposal({ ...context, proposalId, previewHash });
      if (!approved.ok) throw new Error("Confirmação indisponível.");
      const result = await defaultToolGateway.execute({ tool: intent.tool, args: { mode: "commit", proposalId } }, {
        ...context,
        grantedPermissions: [tool.class, "write"],
        confirmation: approved.confirmation,
      });
      assertCurrent();
      return result;
    },
    close() {
      closed = true;
      if (proposal && !committed) cancelProposal(proposal.proposalId);
      operation.release();
    },
  };
}
