import { describe, expect, it } from "vitest";

import { phoneAccess, phoneAppsFor, phoneCapabilityAccess, phoneSystemPrompt, phoneWithheldPrompt, type PhoneBot } from "./access.ts";

const chief = { id: "c", name: "Chief of Staff", chiefOfStaff: true };
const scout: PhoneBot = { id: "s", name: "Scout" };
const none: PhoneBot = { id: "n", name: "Nobody", phoneApps: {} };
const reader: PhoneBot = { id: "r", name: "Reader", phoneApps: { calendar: "read", alarms: "read" } };
const onPhone = { calendar: "full", alarms: "full", location: "when_in_use" };
const iphone = [{ name: "Omkar's iPhone", platform: "ios" as const, capabilities: onPhone }];

describe("phoneAccess", () => {
  it("every bot gets every app the phone allows by default; an explicit grant wins", () => {
    expect(phoneAccess(chief, onPhone, "PHONE_CREATE_EVENT").ok).toBe(true);
    expect(phoneAccess(scout, onPhone, "PHONE_CREATE_ALARM").ok).toBe(true);
    expect(phoneAppsFor(scout)).toEqual(phoneAppsFor(chief));
    expect(phoneAccess(none, onPhone, "PHONE_LIST_EVENTS")).toMatchObject({ ok: false, rows: [{ rule: "scope:phone:calendar:app", decision: "auto-denied" }] });
    expect(phoneAccess({ ...chief, phoneApps: {} }, onPhone, "PHONE_LIST_EVENTS").ok).toBe(false);
    expect(phoneCapabilityAccess(chief, onPhone, "location", "get_user_location", "Read location", false).ok).toBe(true);
    expect(phoneCapabilityAccess(none, onPhone, "location", "get_user_location", "Read location", false).ok).toBe(false);
  });
  it("the phone's grant decides existence", () => {
    expect(phoneAccess(chief, onPhone, "PHONE_SEND_MESSAGE")).toMatchObject({ ok: false, rows: [{ rule: "phone:messages:not-allowed-on-phone" }] });
    expect(phoneAccess(chief, onPhone, "PHONE_NOPE")).toMatchObject({ ok: false, rows: [{ rule: "phone:unknown" }] });
  });
  it("read grant refuses writes with the scope text", () => {
    const verdict = phoneAccess(reader, onPhone, "PHONE_CREATE_ALARM");
    expect(verdict).toMatchObject({ ok: false, rows: [{ rule: "scope:phone:alarms:write" }] });
    expect(phoneAccess(reader, onPhone, "PHONE_LIST_ALARMS").ok).toBe(true);
  });
  it("the prompt names the phone and its apps, including location via get_user_location", () => {
    expect(phoneSystemPrompt(chief, iphone)).toContain("Omkar's iPhone is an iPhone; this bot may use: Calendar, Alarms, Location (via get_user_location).");
    expect(phoneSystemPrompt(scout, iphone)).toBe(phoneSystemPrompt(chief, iphone));
    expect(phoneSystemPrompt(none, iphone)).toBe("");
  });

  it("a phone named after its kind is not described as itself", () => {
    const text = phoneSystemPrompt(chief, [{ name: "iPhone", platform: "ios", capabilities: onPhone }]);
    expect(text).not.toContain("iPhone is an iPhone");
    expect(text).toContain("The iPhone");
  });

  it("says the USB phone tools are a different phone", () => {
    expect(phoneSystemPrompt(chief, iphone)).toMatch(/USB/);
  });

  it("when this conversation may not use the phone, the bot hears that it exists and how to reach it, not nothing", () => {
    const text = phoneWithheldPrompt(chief, [{ name: "Omkar's iPhone", platform: "ios" }]);
    expect(text).toContain("Omkar's iPhone");
    expect(text).toMatch(/new conversation/);
    expect(text).toMatch(/USB/);
    expect(phoneWithheldPrompt(none, [{ name: "Omkar's iPhone", platform: "ios" }])).toBe("");
    expect(phoneWithheldPrompt(chief, [])).toBe("");
  });
});
