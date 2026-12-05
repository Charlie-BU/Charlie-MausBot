import type { ToolCallContext } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const FOLLOWUP_PATH = "/api/internal/followup";
const string = { type: "string" };

export const FOLLOWUP_TOOL = {
  name: "follow_up",
  description: "List, save or reopen private follow-up matters in this chat. Save an evolving plan, its evidence, reminders and source watches. For scheduled work or a recheck that needs an actual bot turn, use trigger with when=schedule. For save, provide key and either title and summary for a new matter or matterId and expectedVersion for an update. Reopen only at the person's explicit request, with key, matterId and expectedVersion.",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["action"], properties: {
      action: { type: "string", enum: ["list", "save", "preferences", "reopen"] },
      matterId: string, expectedVersion: { type: "integer" },
      key: { type: "string", description: "Stable short key for this particular change in this user turn, e.g. outbound-flight." },
      draft: { type: "string", description: "Current full text of a delegated working draft." },
      preferences: { type: "string", description: "Standing attention preferences expressly set by the person; replace the full text or clear with an empty string." },
      title: string, summary: string, reason: { type: "string", description: "Optional explanation of why this change was made." }, evidence: string,
      status: { type: "string", enum: ["active", "completed", "stopped"] },
      completeOnDelivery: { type: "boolean", description: "On save, true only for a single reminder whose successful delivery fully satisfies the person's request. Set it again on an edit only if that is still true." },
      wakes: { type: "array", description: "Complete replacement list of messages sent verbatim at the specified time. Omit to preserve. Times are ISO 8601 with UTC offset.", items: {
        type: "object", additionalProperties: false, required: ["key", "at", "text"], properties: { key: string, at: string, text: { type: "string", description: "The exact message to send to the person. This text is delivered verbatim and never executed." }, expiresAt: string },
      } },
      watches: { type: "array", description: "Complete replacement of relevant read-only sources. Use a Gmail/calendar query, or a GitHub repository and githubMode. For commits, ref names the branch (omit for default). For actions, ref can select a branch or commit and workflow selects a workflow.", items: {
        type: "object", additionalProperties: false, required: ["source"], properties: {
          source: { type: "string", enum: ["gmail", "github", "calendar"] }, account: string, repository: string, githubMode: { type: "string", enum: ["commits", "actions"] }, query: string, ref: string, workflow: string,
        },
      } },
    },
  },
};

export async function callFollowupTool(args: Json, context: ToolCallContext) {
  const { ok, body } = await context.client.apiResponse(FOLLOWUP_PATH, { method: "POST", body: JSON.stringify(args) });
  return ok ? { text: JSON.stringify(body) } : { text: String(body.error ?? "Follow-up unavailable."), isError: true };
}
