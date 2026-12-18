import { Clapperboard, CreditCard, Mail, PhoneCall, RadioTower, Smartphone, type LucideIcon } from "lucide-react";

import bubblavLogo from "@/assets/bubblav/logo.png";
import whopLogo from "@/assets/whop/logo.png";
import type { LocaleKey } from "@/locales";
import {
  HOSTED_KEY_HEADER,
  HOSTED_MCP_ENDPOINTS,
  hostedMcpEndpointConnected,
  isCustomMcpServerConnected,
  isOwnCustomMcpServer,
  matchHostedMcpEndpoint,
  type McpServerAddress,
} from "../../shared/hosted-mcp-apps";

export { HOSTED_KEY_HEADER };

export interface HostedMcpApp {
  /** The card's id (`data-app-tile`) and the name the server is added under (then `-2`, `-3`…): a valid server name. */
  readonly id: string;
  /** The service's own name, never translated. */
  readonly label: string;
  /** Its official hosted MCP endpoint. A server is this app only at exactly this address, over streamable HTTP. */
  readonly url: string;
  /** A service with no browser sign-in takes a key the person pastes, sent as `Authorization: Bearer`; `url` is where
   * they make one. Without it the card signs in with browser OAuth. */
  readonly key?: { readonly url: string };
  /** Its licensed logo, or a neutral lucide glyph when the service publishes none we may ship. */
  readonly icon: { readonly image: string } | { readonly glyph: LucideIcon };
  readonly description: LocaleKey;
  /** What signing in grants, and who owns the service's own approvals. Shown on the card and on the server's row. */
  readonly notice: LocaleKey;
  /** Search words besides the label and the description. */
  readonly keywords: string;
}

/** The hosted MCP apps with a one-click card in Plugins. Adding one is adding a row: its card, Connect, Disconnect and
 * Bot access, its row in the MCP list, search, the Connected filter and the count all derive from this table. */
export const HOSTED_MCP_APPS = [
  {
    id: "whop",
    label: "Whop",
    url: "https://mcp.whop.com/mcp",
    icon: { image: whopLogo },
    description: "whop.description",
    notice: "whop.notice",
    keywords: "whop checkout memberships",
  },
  {
    id: "agentcard",
    label: "Agentcard",
    url: "https://mcp.agentcard.sh/mcp",
    // Agentcard's packages are "SEE LICENSE IN LICENSE" and it publishes no logo licence, so a neutral glyph stands in.
    icon: { glyph: CreditCard },
    description: "agentcard.description",
    notice: "agentcard.notice",
    keywords: "agentcard agent card opencommerce shopping payments buy virtual debit card",
  },
  // None of these four publishes a logo licence we have checked, so neutral glyphs stand in.
  {
    id: "agentmail",
    label: "AgentMail",
    url: "https://mcp.agentmail.to/mcp",
    icon: { glyph: Mail },
    description: "agentmail.description",
    notice: "agentmail.notice",
    keywords: "agentmail email inbox mail address send reply",
  },
  {
    id: "vapi",
    label: "Vapi",
    url: "https://mcp.vapi.ai/mcp",
    key: { url: "https://dashboard.vapi.ai" },
    icon: { glyph: PhoneCall },
    description: "vapi.description",
    notice: "vapi.notice",
    keywords: "vapi phone call calls voice dial assistant",
  },
  {
    id: "telnyx",
    label: "Telnyx",
    url: "https://api.telnyx.com/v2/mcp",
    key: { url: "https://portal.telnyx.com/#/api-keys" },
    icon: { glyph: RadioTower },
    description: "telnyx.description",
    notice: "telnyx.notice",
    keywords: "telnyx phone number numbers sms text call calls international",
  },
  {
    id: "agentphone",
    label: "AgentPhone",
    url: "https://mcp.agentphone.ai/mcp",
    icon: { glyph: Smartphone },
    description: "agentphone.description",
    notice: "agentphone.notice",
    keywords: "agentphone phone number sms text call calls",
  },
  {
    id: "bubblav",
    label: "BubblaV",
    url: "https://www.bubblav.com/mcp",
    icon: { image: bubblavLogo },
    description: "bubblav.description",
    notice: "bubblav.notice",
    keywords: "bubblav chatbot chat widget website customer support service knowledge base conversations leads analytics",
  },
  {
    id: "higgsfield",
    label: "Higgsfield",
    url: "https://mcp.higgsfield.ai/mcp",
    // Higgsfield publishes no logo licence we have checked, so a neutral glyph stands in.
    icon: { glyph: Clapperboard },
    description: "higgsfield.description",
    notice: "higgsfield.notice",
    keywords: "higgsfield ai image video generate generation picture clip film soul kling seedance",
  },
] as const satisfies readonly HostedMcpApp[];

/** A row of the table, with its own literal id. */
export type HostedApp = (typeof HOSTED_MCP_APPS)[number];
export type HostedMcpAppId = HostedApp["id"];

export type HostedConnections = Readonly<Record<HostedMcpAppId, boolean>>;

export function hostedMcpApp(server: McpServerAddress): HostedApp | undefined {
  const match = matchHostedMcpEndpoint(server);
  return match ? HOSTED_MCP_APPS.find((app) => app.id === match.id) : undefined;
}

/** `whop`, then `whop-2`, `whop-3`…: never an existing server's name. */
export function hostedServerName(app: HostedMcpApp, servers: ReadonlyArray<{ name: string }>): string {
  const names = new Set(servers.map((server) => server.name));
  let name: string = app.id;
  for (let suffix = 2; names.has(name); suffix++) name = `${app.id}-${suffix}`;
  return name;
}

/** The one rule for "connected", shared by the cards, the Connected filter and the count: the server is on and signed
 * in, or for a key app, on and holding its key. */
export function hostedConnections(
  servers: ReadonlyArray<McpServerAddress & { enabled: boolean; auth?: "signed-in" | "needs-sign-in"; headerKeys?: readonly string[] }>,
): HostedConnections {
  return Object.fromEntries(HOSTED_MCP_ENDPOINTS.map((endpoint) => [
    endpoint.id,
    servers.some((server) => hostedMcpEndpointConnected(endpoint, server)),
  ])) as HostedConnections;
}

/** A server of the person's own: a hosted app's, and Postiz's, show as their own cards instead. */
export function ownMcpServer(server: McpServerAddress & { name: string }): boolean {
  return isOwnCustomMcpServer(server);
}

/** The one rule for "connected" for such a server: on, and signed in if it takes a sign-in. */
export function mcpServerConnected(server: { enabled: boolean; auth?: "signed-in" | "needs-sign-in" }): boolean {
  return isCustomMcpServerConnected(server);
}
