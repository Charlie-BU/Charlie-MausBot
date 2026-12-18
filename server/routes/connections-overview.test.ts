import type { ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { createConnectionsOverviewRoutes } from "./connections-overview.ts";
import { PASS } from "./table.ts";

const ADMIN: RequestAuth = { kind: "loopback", scopes: ["admin", "client"], companionDevice: "phone-1" };
const CLIENT: RequestAuth = {
  kind: "session",
  via: "bearer",
  scopes: ["client"],
  session: { id: "s1", tokenHash: "0".repeat(64), label: "Guest", scopes: ["client"], createdAt: 1, lastSeenAt: 1, expiresAt: 999999 },
};

function callRoute(route: ReturnType<typeof createConnectionsOverviewRoutes>, method: string, path: string, auth: RequestAuth = ADMIN) {
  let status = 0;
  let body: any = null;
  const headers: Record<string, string> = {};
  const res = {
    setHeader(k: string, v: string) { headers[k.toLowerCase()] = v; },
  } as unknown as ServerResponse;
  const json = (_res: ServerResponse, code: number, payload: unknown) => {
    status = code;
    body = payload;
  };
  return route({
    req: {} as never,
    res,
    url: new URL(path, "http://localhost"),
    path,
    method,
    auth,
    json,
    readBody: async () => ({}),
  }).then((out) => ({ out, status, body, headers }));
}

describe("GET /api/connections/overview", () => {
  const baseDeps = () => ({
    canRead: (auth: RequestAuth) => auth.scopes.includes("admin"),
    connectedConnectors: async () => ({
      github: { connected: true, pending: false, status: "ACTIVE", accounts: [{ id: "acc-1", alias: "work", status: "ACTIVE" }] },
      gmail: { connected: false, pending: false, status: "EXPIRED", accounts: [{ id: "acc-2", status: "EXPIRED" }] },
      slack: { connected: false, pending: false, status: "not_connected", accounts: [] },
    }),
    emailAccounts: () => [{ address: "me@example.com", imapHost: "imap.example.com", connectedAt: "2026-10-01T00:00:00Z" }],
    xConnected: () => ({ included: false }),
    postizStatus: () => ({ state: "connected", selfHosted: true, host: "social.example.com" }),
    mcpServers: () => [
      { name: "whop", type: "http", url: "https://mcp.whop.com/mcp", enabled: true, auth: "signed-in" as const, headerKeys: ["Authorization"] },
      { name: "postiz", type: "http", url: "https://api.postiz.com/mcp", enabled: true, headerKeys: ["Authorization"] },
      { name: "warehouse", type: "http", url: "https://secret.internal.example.com/mcp?token=topsecret", enabled: true, auth: "needs-sign-in" as const, headerKeys: ["X-Secret"] },
      { name: "local-sqlite", command: "/usr/local/bin/mcp-sqlite", args: ["--db", "/Users/me/secret.db"], enabled: false, bot: "bot-1" },
    ],
    personMcp: () => ["warehouse"],
    botName: (id: string) => (id === "bot-1" ? "Analyst" : undefined),
  });

  it("classifies external apps and custom MCP servers without leaking commands, URLs or secrets", async () => {
    const route = createConnectionsOverviewRoutes(baseDeps());
    const { status, body, headers } = await callRoute(route, "GET", "/api/connections/overview");
    expect(status).toBe(200);
    expect(headers["cache-control"]).toBe("no-store");
    expect(body).toEqual({
      externalApps: [
        { id: "connector:github", name: "GitHub", kind: "connector", status: "connected", detail: "work" },
        { id: "connector:gmail", name: "Gmail", kind: "connector", status: "needs_attention" },
        { id: "builtin:email", name: "Email", kind: "builtin", status: "connected", detail: "me@example.com" },
        { id: "builtin:x", name: "X", kind: "builtin", status: "connected" },
        { id: "builtin:postiz", name: "Postiz", kind: "builtin", status: "connected", detail: "social.example.com" },
        { id: "hosted:whop", name: "Whop", kind: "hosted_mcp", status: "connected" },
      ],
      customMcp: [
        { name: "warehouse", enabled: true, status: "needs_sign_in", transport: "http", scope: "person" },
        { name: "local-sqlite", enabled: false, status: "disabled", transport: "stdio", scope: "team", botName: "Analyst" },
      ],
    });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("topsecret");
    expect(serialized).not.toContain("secret.internal.example.com");
    expect(serialized).not.toContain("mcp-sqlite");
    expect(serialized).not.toContain("secret.db");
    expect(serialized).not.toContain("X-Secret");
  });

  it("refuses non-admin sessions and non-GET methods, and ignores other paths", async () => {
    const route = createConnectionsOverviewRoutes(baseDeps());
    expect((await callRoute(route, "GET", "/api/other")).out).toBe(PASS);
    expect((await callRoute(route, "POST", "/api/connections/overview")).status).toBe(405);
    expect((await callRoute(route, "GET", "/api/connections/overview", CLIENT)).status).toBe(403);
  });
});
