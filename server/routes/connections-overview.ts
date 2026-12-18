import {
  HOSTED_MCP_ENDPOINTS,
  hostedMcpEndpointConnected,
  isCustomMcpServerConnected,
  isOwnCustomMcpServer,
  matchHostedMcpEndpoint,
  type McpServerAddress,
} from "../../shared/hosted-mcp-apps.ts";
import type { ConnectorServiceState } from "../composio.ts";
import type { EmailAccountView } from "../../shared/email.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface ExternalAppSummary {
  id: string;
  name: string;
  kind: "connector" | "builtin" | "hosted_mcp";
  status: "connected" | "needs_attention";
  detail?: string;
}

export interface CustomMcpSummary {
  name: string;
  enabled: boolean;
  status: "connected" | "needs_sign_in" | "disabled";
  transport: "stdio" | "http";
  scope: "team" | "person";
  botName?: string;
}

export interface ConnectionsOverviewResponse {
  externalApps: ExternalAppSummary[];
  customMcp: CustomMcpSummary[];
}

type ListedServer = McpServerAddress & {
  name: string;
  enabled: boolean;
  auth?: "signed-in" | "needs-sign-in";
  headerKeys?: readonly string[];
  bot?: string;
};

export interface ConnectionsOverviewDeps {
  canRead(auth: RequestAuth): boolean;
  connectedConnectors(): Promise<Record<string, ConnectorServiceState> | null>;
  emailAccounts(): readonly EmailAccountView[];
  xConnected(): { included: boolean } | null;
  postizStatus(): { state: string; selfHosted?: boolean; host?: string };
  mcpServers(): readonly ListedServer[];
  personMcp(): readonly string[];
  botName(id: string): string | undefined;
}

const KNOWN_CONNECTOR_NAMES: Readonly<Record<string, string>> = {
  airtable: "Airtable",
  asana: "Asana",
  discord: "Discord",
  dropbox: "Dropbox",
  figma: "Figma",
  github: "GitHub",
  gitlab: "GitLab",
  gmail: "Gmail",
  googlecalendar: "Google Calendar",
  googledocs: "Google Docs",
  googledrive: "Google Drive",
  googlesheets: "Google Sheets",
  googleslides: "Google Slides",
  hubspot: "HubSpot",
  jira: "Jira",
  linear: "Linear",
  linkedin: "LinkedIn",
  notion: "Notion",
  outlook: "Outlook",
  posthog: "PostHog",
  reddit: "Reddit",
  salesforce: "Salesforce",
  sentry: "Sentry",
  slack: "Slack",
  stripe: "Stripe",
  trello: "Trello",
  twitter: "X (Twitter)",
  whatsapp: "WhatsApp",
  youtube: "YouTube",
  zapier: "Zapier",
};

function connectorLabel(slug: string): string {
  const known = KNOWN_CONNECTOR_NAMES[slug.toLowerCase()];
  if (known) return known;
  return slug
    .split(/[_-]+/u)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1).toLowerCase())
    .join(" ") || slug;
}

function connectorAccountDetail(state: ConnectorServiceState): string | undefined {
  const accounts = state.accounts ?? [];
  const aliases = accounts.map((a) => a.alias?.trim()).filter((a): a is string => Boolean(a));
  if (aliases.length > 0) return aliases.slice(0, 3).join(", ");
  if (accounts.length > 1) return `${accounts.length}`;
  return undefined;
}

export function createConnectionsOverviewRoutes(deps: ConnectionsOverviewDeps): RouteHandler {
  return async ({ res, path, method, auth, json }) => {
    if (path !== "/api/connections/overview") return PASS;
    if (method !== "GET") return json(res, 405, { error: "Use GET." });
    if (!deps.canRead(auth)) return json(res, 403, { error: "Only an owner or admin device can inspect workspace connections." });
    res.setHeader("Cache-Control", "no-store");

    const externalApps: ExternalAppSummary[] = [];

    const services = await deps.connectedConnectors().catch(() => null);
    if (services) {
      for (const [slug, state] of Object.entries(services).sort(([a], [b]) => a.localeCompare(b))) {
        const accounts = state.accounts ?? [];
        const hasAny = state.connected || accounts.length > 0;
        if (!hasAny) continue;
        const needsAttention = !state.connected || accounts.some((a) => !/^active$/iu.test(a.status));
        const detail = connectorAccountDetail(state);
        externalApps.push({
          id: `connector:${slug}`,
          name: connectorLabel(slug),
          kind: "connector",
          status: needsAttention ? "needs_attention" : "connected",
          ...(detail ? { detail } : {}),
        });
      }
    }

    const mailboxes = deps.emailAccounts();
    if (mailboxes.length > 0) {
      const hasProblem = mailboxes.some((box) => Boolean(box.problem || box.sendingProblem));
      externalApps.push({
        id: "builtin:email",
        name: "Email",
        kind: "builtin",
        status: hasProblem ? "needs_attention" : "connected",
        detail: mailboxes.slice(0, 2).map((box) => box.address).join(", "),
      });
    }

    const x = deps.xConnected();
    if (x) {
      externalApps.push({
        id: "builtin:x",
        name: "X",
        kind: "builtin",
        status: "connected",
      });
    }

    const postiz = deps.postizStatus();
    if (postiz.state === "connected" || postiz.state === "needs-sign-in" || postiz.state === "key-refused") {
      externalApps.push({
        id: "builtin:postiz",
        name: "Postiz",
        kind: "builtin",
        status: postiz.state === "connected" ? "connected" : "needs_attention",
        ...(postiz.selfHosted && postiz.host ? { detail: postiz.host } : {}),
      });
    }

    const servers = deps.mcpServers();
    for (const app of HOSTED_MCP_ENDPOINTS) {
      const matching = servers.filter((server) => matchHostedMcpEndpoint(server)?.id === app.id);
      if (matching.length === 0) continue;
      const connected = matching.some((server) => hostedMcpEndpointConnected(app, server));
      externalApps.push({
        id: `hosted:${app.id}`,
        name: app.label,
        kind: "hosted_mcp",
        status: connected ? "connected" : "needs_attention",
      });
    }

    // Security: built field by field so commands, arguments, URLs, env and headers never leave the server.
    const personal = new Set(deps.personMcp());
    const customMcp: CustomMcpSummary[] = servers
      .filter((server) => isOwnCustomMcpServer(server))
      .map((server) => {
        const botName = server.bot ? deps.botName(server.bot) : undefined;
        return {
          name: server.name,
          enabled: server.enabled,
          status: !server.enabled ? "disabled" : isCustomMcpServerConnected(server) ? "connected" : "needs_sign_in",
          transport: server.url !== undefined ? "http" : "stdio",
          scope: personal.has(server.name) ? "person" : "team",
          ...(botName ? { botName } : {}),
        };
      });

    const body: ConnectionsOverviewResponse = { externalApps, customMcp };
    return json(res, 200, body);
  };
}
