import * as composio from "../composio.ts";
import type { AppConfig } from "../config.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { connectedFollowupInventory } from "../host/followup-inventory.ts";
import { PASS, type RouteHandler } from "./table.ts";

interface Dependencies {
  config(): AppConfig;
  managed(): boolean;
  visible(auth: RequestAuth, botId: string): boolean;
  inventory(botId: string): ReturnType<typeof connectedFollowupInventory>;
  nativeTools(): Record<string, composio.ConnectorToolListing[]>;
  settle(status: Awaited<ReturnType<typeof composio.connectionStatus>>): void;
}

export function createConnectorReadRoutes(deps: Dependencies): RouteHandler {
  return async ({ url, path, method, auth, res, json }) => {
    const cfg = deps.config();
    if (method === "GET" && path === "/api/connectors/catalog") {
      const { cards, source, pagination } = await composio.listToolkits(cfg);
      return json(res, 200, {
        configured: composio.configured(cfg),
        mode: composio.connectionMode(cfg),
        setup: composio.connectorSetup(cfg, deps.managed()),
        source,
        cards,
        ...(pagination ? { pagination } : {}),
      });
    }
    if (method === "GET" && path === "/api/connectors/followup-sources") {
      const botId = url.searchParams.get("botId") ?? "";
      if (!auth.scopes.includes("admin") || !deps.visible(auth, botId)) return json(res, 403, { error: "Forbidden" });
      const inventory = await deps.inventory(botId);
      return json(res, 200, { inventoryComplete: inventory.complete, sources: inventory.entries.map(({ source: _source, ...row }) => row) });
    }
    if (method === "GET" && path === "/api/connectors/connected") {
      const availability = composio.connectorAvailability(cfg);
      if (availability !== "configured") {
        return json(res, 200, {
          configured: false,
          credentialStore: availability === "unreadable" ? "unavailable" : "ok",
          services: {},
        });
      }
      const inventory = await composio.connectedServicesInventory(cfg);
      return json(res, 200, {
        configured: true,
        credentialStore: "ok",
        inventoryComplete: inventory.complete,
        services: inventory.services,
      });
    }
    if (method === "GET" && path === "/api/connectors/tools") {
      const availability = composio.connectorAvailability(cfg);
      const nativeTools = deps.nativeTools();
      if (availability !== "configured") {
        return json(res, 200, { configured: Object.keys(nativeTools).length > 0, services: nativeTools });
      }
      try {
        return json(res, 200, { configured: true, services: { ...await composio.listConnectorTools(cfg), ...nativeTools } });
      } catch (e) {
        return json(res, 502, { configured: true, services: {}, error: e instanceof Error ? e.message : String(e) });
      }
    }
    if (method === "GET" && path === "/api/connectors") {
      const services = (url.searchParams.get("services") ?? "").split(",").filter(Boolean);
      const availability = composio.connectorAvailability(cfg);
      if (availability !== "configured") {
        return json(res, 200, {
          configured: false,
          credentialStore: availability === "unreadable" ? "unavailable" : "ok",
          services: {},
        });
      }
      const status = await composio.connectionStatus(cfg, services.length ? services : composio.CURATED_SLUGS); if (services.length) deps.settle(status); // Settings polls these after Connect: older open cards stop waiting.
      return json(res, 200, { configured: true, services: status });
    }
    return PASS;
  };
}
