import { isReadOnlyAction } from "./connector-scopes.ts";

export const PHONE_CAPABILITIES = ["calendar", "alarms", "location", "messages", "photos", "shortcuts"] as const;
export type PhoneCapability = (typeof PHONE_CAPABILITIES)[number];
/** Capabilities exposed as PHONE_* tools on the `device` MCP server (`location` routes through built-in `get_user_location`). */
export const PHONE_MCP_CAPABILITIES = ["calendar", "alarms", "messages", "photos", "shortcuts"] as const;
export const PHONE_INTERNAL_LOCATION_TOOL = "PHONE_READ_LOCATION" as const;
export type PhoneGrant = "read" | "write";
/** Per-bot grant; an absent key is off. */
export type PhoneApps = Partial<Record<PhoneCapability, PhoneGrant>>;

export const PHONE_SLUG = "phone";
export const PHONE_MCP_SERVER = "device";
export const PHONE_PLATFORMS = ["ios", "android"] as const;
export type PhonePlatform = (typeof PHONE_PLATFORMS)[number];

export const PHONE_TOOL_NAMES = [
  "PHONE_LIST_CALENDARS", "PHONE_LIST_EVENTS", "PHONE_GET_EVENT", "PHONE_FIND_FREE_TIME",
  "PHONE_CREATE_EVENT", "PHONE_UPDATE_EVENT", "PHONE_DELETE_EVENT",
  "PHONE_LIST_ALARMS", "PHONE_GET_ALARM", "PHONE_CREATE_ALARM", "PHONE_UPDATE_ALARM", "PHONE_DELETE_ALARM",
  "PHONE_SEND_MESSAGE",
  "PHONE_LIST_ALBUMS", "PHONE_LIST_PHOTOS", "PHONE_GET_PHOTO",
  "PHONE_SAVE_PHOTO", "PHONE_UPDATE_PHOTO", "PHONE_DELETE_PHOTOS",
  "PHONE_LIST_SHORTCUTS", "PHONE_RUN_SHORTCUT",
] as const;
export type PhoneToolName = (typeof PHONE_TOOL_NAMES)[number];

const TOOL_CAPABILITY: Record<PhoneToolName, PhoneCapability> = {
  PHONE_LIST_CALENDARS: "calendar", PHONE_LIST_EVENTS: "calendar", PHONE_GET_EVENT: "calendar",
  PHONE_FIND_FREE_TIME: "calendar", PHONE_CREATE_EVENT: "calendar", PHONE_UPDATE_EVENT: "calendar",
  PHONE_DELETE_EVENT: "calendar",
  PHONE_LIST_ALARMS: "alarms", PHONE_GET_ALARM: "alarms", PHONE_CREATE_ALARM: "alarms",
  PHONE_UPDATE_ALARM: "alarms", PHONE_DELETE_ALARM: "alarms",
  PHONE_SEND_MESSAGE: "messages",
  PHONE_LIST_ALBUMS: "photos", PHONE_LIST_PHOTOS: "photos", PHONE_GET_PHOTO: "photos",
  PHONE_SAVE_PHOTO: "photos", PHONE_UPDATE_PHOTO: "photos", PHONE_DELETE_PHOTOS: "photos",
  PHONE_LIST_SHORTCUTS: "shortcuts", PHONE_RUN_SHORTCUT: "shortcuts",
};

const INTERACTIVE_TOOLS: ReadonlySet<PhoneToolName> = new Set([
  "PHONE_SEND_MESSAGE",
  "PHONE_DELETE_PHOTOS",
  "PHONE_RUN_SHORTCUT",
]);

export function isPhoneInteractiveTool(name: PhoneToolName): boolean {
  return INTERACTIVE_TOOLS.has(name);
}

export function isPhoneToolName(name: unknown): name is PhoneToolName {
  return typeof name === "string" && Object.hasOwn(TOOL_CAPABILITY, name);
}

export function phoneToolCapability(name: PhoneToolName): PhoneCapability {
  return TOOL_CAPABILITY[name];
}

/** GET/LIST/SEARCH/FIND read; everything else writes (isReadOnlyAction(name, "phone")). */
export function isPhoneWrite(name: string): boolean {
  return !isReadOnlyAction(name, PHONE_SLUG);
}

export function phoneToolSends(name: string): boolean {
  return name.startsWith("PHONE_SEND_");
}

/** Unknown key or value → null; `{}` is valid (everything off). */
export function normalizePhoneApps(value: unknown): PhoneApps | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const out: PhoneApps = {};
  for (const [key, grant] of Object.entries(value)) {
    if (!(PHONE_CAPABILITIES as readonly string[]).includes(key)) return null;
    if (grant !== "read" && grant !== "write") return null;
    out[key as PhoneCapability] = grant;
  }
  return out;
}

/** Keeps only known capability grants. */
export function pickKnownPhoneApps(value: PhoneApps | undefined): PhoneApps | undefined {
  if (!value) return undefined;
  const out: PhoneApps = {};
  for (const cap of PHONE_CAPABILITIES) {
    const grant = value[cap];
    if (grant === "read" || grant === "write") out[cap] = grant;
  }
  return out;
}

export const ALL_PHONE_APPS: PhoneApps = Object.fromEntries(PHONE_CAPABILITIES.map((c) => [c, "write"])) as PhoneApps;
