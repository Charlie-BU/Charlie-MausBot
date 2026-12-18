import { POSTIZ_SERVER } from "./postiz.ts";

export interface HostedMcpEndpoint {
  readonly id: "whop" | "agentcard" | "agentmail" | "vapi" | "telnyx" | "agentphone" | "bubblav" | "higgsfield";
  readonly label: string;
  readonly url: string;
  readonly usesKey?: true;
}

export const HOSTED_MCP_ENDPOINTS: readonly HostedMcpEndpoint[] = [
  { id: "whop", label: "Whop", url: "https://mcp.whop.com/mcp" },
  { id: "agentcard", label: "Agentcard", url: "https://mcp.agentcard.sh/mcp" },
  { id: "agentmail", label: "AgentMail", url: "https://mcp.agentmail.to/mcp" },
  { id: "vapi", label: "Vapi", url: "https://mcp.vapi.ai/mcp", usesKey: true },
  { id: "telnyx", label: "Telnyx", url: "https://api.telnyx.com/v2/mcp", usesKey: true },
  { id: "agentphone", label: "AgentPhone", url: "https://mcp.agentphone.ai/mcp" },
  { id: "bubblav", label: "BubblaV", url: "https://www.bubblav.com/mcp" },
  { id: "higgsfield", label: "Higgsfield", url: "https://mcp.higgsfield.ai/mcp" },
];

export type HostedMcpAppId = HostedMcpEndpoint["id"];

export const HOSTED_KEY_HEADER = "Authorization";

export interface McpServerAddress {
  type?: string;
  url?: string;
}

/** Exact hosted MCP match: type "http", https, exact origin and path (with or without trailing slash), no query/hash/userinfo. */
export function matchHostedMcpEndpoint(server: McpServerAddress): HostedMcpEndpoint | undefined {
  if (server.type !== "http" || !server.url) return undefined;
  let address: URL;
  try { address = new URL(server.url); } catch { return undefined; }
  if (address.search || address.hash || address.username || address.password) return undefined;
  return HOSTED_MCP_ENDPOINTS.find((app) => {
    const own = new URL(app.url);
    return address.origin === own.origin && (address.pathname === own.pathname || address.pathname === `${own.pathname}/`);
  });
}

export function hostedMcpEndpointConnected(
  app: HostedMcpEndpoint,
  server: McpServerAddress & { enabled: boolean; auth?: "signed-in" | "needs-sign-in"; headerKeys?: readonly string[] },
): boolean {
  if (!server.enabled || matchHostedMcpEndpoint(server)?.id !== app.id) return false;
  if (app.usesKey) {
    return server.headerKeys?.some((name) => name.toLowerCase() === HOSTED_KEY_HEADER.toLowerCase()) === true;
  }
  return server.auth === "signed-in";
}

/** True for a custom MCP server configured by the user (hosted app entries and `postiz` surface as external apps instead). */
export function isOwnCustomMcpServer(server: McpServerAddress & { name: string }): boolean {
  return server.url === undefined || !(matchHostedMcpEndpoint(server) || server.name === POSTIZ_SERVER);
}

export function isCustomMcpServerConnected(server: { enabled: boolean; auth?: "signed-in" | "needs-sign-in" }): boolean {
  return server.enabled && server.auth !== "needs-sign-in";
}
