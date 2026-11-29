import { CONNECTOR_TOOL_NAME_PATTERN } from "../shared/wire.ts";

export interface ConnectorToolListing {
  required?: string[];
  name: string;
  description?: string;
}

const TOOL_DESCRIPTION_MAX = 240;

export function connectorToolListing(tool: unknown): ConnectorToolListing | null {
  if (!tool || typeof tool !== "object" || Array.isArray(tool)) return null;
  const name = (tool as { name?: unknown }).name;
  if (typeof name !== "string" || !CONNECTOR_TOOL_NAME_PATTERN.test(name)) return null;
  if (name.startsWith("COMPOSIO_")) return null;
  if (name.endsWith("_MANAGE_CONNECTIONS") || name.endsWith("_WAIT_FOR_CONNECTIONS")) return null;
  const description = (tool as { description?: unknown }).description;
  const trimmed = typeof description === "string"
    ? description.replace(/\s+/g, " ").trim().slice(0, TOOL_DESCRIPTION_MAX)
    : "";
  const schema = (tool as { inputSchema?: { type?: string; required?: unknown } }).inputSchema;
  const required = schema?.type === "object" && (schema.required === undefined || Array.isArray(schema.required) && schema.required.every(k => typeof k === "string"))
    ? (schema.required ?? []) as string[] : undefined;
  return { name, ...(trimmed ? { description: trimmed } : {}), ...(required ? { required } : {}) };
}
