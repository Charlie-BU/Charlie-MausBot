import { describe, expect, it } from "vitest";
import { isOutboundTool, isReadOnlyTool } from "./outbound.ts";
import { ALL_PHONE_APPS, PHONE_CAPABILITIES, PHONE_TOOL_NAMES, isPhoneInteractiveTool, isPhoneWrite, normalizePhoneApps, phoneToolCapability, phoneToolSends, pickKnownPhoneApps } from "./phone-apps.ts";

describe("phone tool vocabulary", () => {
  it("maps every tool to one capability", () => {
    for (const name of PHONE_TOOL_NAMES) expect(PHONE_CAPABILITIES).toContain(phoneToolCapability(name));
    expect(phoneToolCapability("PHONE_LIST_CALENDARS")).toBe("calendar");
    expect(phoneToolCapability("PHONE_CREATE_ALARM")).toBe("alarms");
    expect(phoneToolCapability("PHONE_SEND_MESSAGE")).toBe("messages");
    expect(phoneToolCapability("PHONE_GET_PHOTO")).toBe("photos");
    expect(phoneToolCapability("PHONE_RUN_SHORTCUT")).toBe("shortcuts");
  });
  it("splits reads from writes by verb", () => {
    expect(PHONE_TOOL_NAMES.filter((n) => !isPhoneWrite(n))).toEqual([
      "PHONE_LIST_CALENDARS", "PHONE_LIST_EVENTS", "PHONE_GET_EVENT", "PHONE_FIND_FREE_TIME",
      "PHONE_LIST_ALARMS", "PHONE_GET_ALARM",
      "PHONE_LIST_ALBUMS", "PHONE_LIST_PHOTOS", "PHONE_GET_PHOTO",
      "PHONE_LIST_SHORTCUTS",
    ]);
  });
  it("is classed by the existing outbound and interactive rules", () => {
    expect(isOutboundTool("PHONE_SEND_MESSAGE")).toBe(true);
    expect(isOutboundTool("mcp__device__PHONE_SEND_MESSAGE")).toBe(true);
    expect(isOutboundTool("PHONE_CREATE_EVENT")).toBe(false);
    expect(isOutboundTool("PHONE_CREATE_ALARM")).toBe(false);
    expect(isOutboundTool("PHONE_SAVE_PHOTO")).toBe(false);
    expect(isReadOnlyTool("PHONE_LIST_EVENTS")).toBe(true);
    expect(isReadOnlyTool("PHONE_LIST_ALARMS")).toBe(true);
    expect(isReadOnlyTool("PHONE_GET_PHOTO")).toBe(true);
    expect(isReadOnlyTool("PHONE_LIST_SHORTCUTS")).toBe(true);
    expect(phoneToolSends("PHONE_SEND_MESSAGE")).toBe(true);
    expect(phoneToolSends("PHONE_CREATE_ALARM")).toBe(false);
    expect(isPhoneInteractiveTool("PHONE_SEND_MESSAGE")).toBe(true);
    expect(isPhoneInteractiveTool("PHONE_DELETE_PHOTOS")).toBe(true);
    expect(isPhoneInteractiveTool("PHONE_RUN_SHORTCUT")).toBe(true);
    expect(isPhoneInteractiveTool("PHONE_SAVE_PHOTO")).toBe(false);
  });
  it("normalizes grants and drops retired keys from stored records", () => {
    expect(normalizePhoneApps({ calendar: "read", alarms: "write", messages: "write", photos: "read", shortcuts: "write" }))
      .toEqual({ calendar: "read", alarms: "write", messages: "write", photos: "read", shortcuts: "write" });
    expect(normalizePhoneApps({})).toEqual({});
    expect(normalizePhoneApps({ calendar: "full" })).toBeNull();
    expect(normalizePhoneApps({ reminders: "read" })).toBeNull();
    expect(normalizePhoneApps({ health: "read" })).toBeNull();
    expect(normalizePhoneApps("read")).toBeNull();
    expect(pickKnownPhoneApps({ calendar: "read", reminders: "write", photos: "write" } as unknown as Record<string, "read" | "write">))
      .toEqual({ calendar: "read", photos: "write" });
    expect(Object.keys(ALL_PHONE_APPS)).toEqual([...PHONE_CAPABILITIES]);
  });
});
