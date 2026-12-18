import { describe, expect, it } from "vitest";

import { HOSTED_MCP_ENDPOINTS } from "../../shared/hosted-mcp-apps";
import { HOSTED_MCP_APPS } from "./hosted-mcp-apps";
import { effectivePhoneApps, nextPhoneApps, phoneAppChips, phoneAppRows, phoneNames, phonePlatformLabel, phoneRemovePath, type PublicPhone } from "./phones";

function phone(name: string, capabilities: PublicPhone["registration"]["capabilities"]): PublicPhone {
  return {
    key: name,
    registration: { installId: name, name, platform: "ios", appVersion: "1", timeZone: "UTC", capabilities },
    registeredAt: 0,
    seen: 0,
    lastUsedAt: null,
    online: true,
    busy: false,
  };
}

describe("phone apps card decisions", () => {
  it("lists six rows and marks none on the phone when no phone is registered", () => {
    const rows = phoneAppRows({}, []);
    expect(rows.map((r) => r.cap)).toEqual(["calendar", "alarms", "location", "messages", "photos", "shortcuts"]);
    expect(rows.every((r) => !r.onPhone && r.grant === "write")).toBe(true);
    expect(phoneAppRows({ phoneApps: {} }, []).every((r) => r.grant === null)).toBe(true);
  });

  it("defaults every bot to every grant, the Chief or not; an explicit list wins", () => {
    const chief = { chiefOfStaff: true, phoneApps: undefined };
    expect(Object.keys(effectivePhoneApps({}))).toHaveLength(6);
    expect(effectivePhoneApps({}).alarms).toBe("write");
    expect(effectivePhoneApps(chief)).toEqual(effectivePhoneApps({}));
    expect(effectivePhoneApps({ phoneApps: {} })).toEqual({});
    expect(effectivePhoneApps({ phoneApps: { calendar: "read" } })).toEqual({ calendar: "read" });
  });

  it("flags rows the phone allows", () => {
    const rows = phoneAppRows({ phoneApps: { calendar: "read" } }, [phone("A", { calendar: "granted" })]);
    expect(rows[0]).toEqual({ cap: "calendar", grant: "read", onPhone: true });
    expect(rows[1]!.onPhone).toBe(false);
  });

  it("raises calendar to write keeping the other defaults, and Off deletes the key", () => {
    const raised = nextPhoneApps({ phoneApps: { alarms: "read" } }, "calendar", "write");
    expect(raised).toEqual({ alarms: "read", calendar: "write" });
    const fromDefault = nextPhoneApps({}, "location", null);
    expect(fromDefault.location).toBeUndefined();
    expect(fromDefault.calendar).toBe("write");
    expect("location" in fromDefault).toBe(false);
  });

  it("joins phone names", () => {
    expect(phoneNames([phone("Pixel", {}), phone("iPhone", {})])).toBe("Pixel, iPhone");
  });
});

describe("phone list helpers", () => {
  it("lists allowed apps in capability order", () => {
    expect(phoneAppChips(phone("P", { shortcuts: "1", messages: "x", calendar: "y", photos: "full", alarms: "z" }))).toEqual([
      "calendar", "alarms", "messages", "photos", "shortcuts",
    ]);
    expect(phoneAppChips(phone("P", {}))).toEqual([]);
  });

  it("labels platforms", () => {
    expect(phonePlatformLabel("ios")).toBe("iPhone");
    expect(phonePlatformLabel("android")).toBe("Android");
  });

  it("encodes the key in the remove path", () => {
    expect(phoneRemovePath("session:abc")).toBe("/api/phones/session%3Aabc");
    expect(phoneRemovePath("companion:d1")).toBe("/api/phones/companion%3Ad1");
  });

  it("keeps shared hosted MCP endpoints synchronized with the Plugins catalog", () => {
    expect(
      HOSTED_MCP_APPS.map((app) => ({
        id: app.id,
        label: app.label,
        url: app.url,
        usesKey: "key" in app,
      })),
    ).toEqual(
      HOSTED_MCP_ENDPOINTS.map((endpoint) => ({
        id: endpoint.id,
        label: endpoint.label,
        url: endpoint.url,
        usesKey: Boolean(endpoint.usesKey),
      })),
    );
  });
});
