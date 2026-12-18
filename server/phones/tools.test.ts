import { describe, expect, it } from "vitest";

import { PHONE_TOOL_NAMES } from "../../shared/phone-apps.ts";
import { PHONE_TOOLS, phoneOkResult, phoneToolCallProblem } from "./tools.ts";

describe("phone tools", () => {
  it("lists one schema per tool name and validates calendar, alarm and message arguments", () => {
    expect(PHONE_TOOLS.map((t) => t.name)).toEqual([...PHONE_TOOL_NAMES]);
    expect(phoneToolCallProblem("PHONE_LIST_CALENDARS", {})).toBeNull();
    expect(phoneToolCallProblem("PHONE_CREATE_EVENT", {
      title: "Lunch",
      start: "2026-10-24T12:00:00+05:30",
      end: "2026-10-24T13:00:00+05:30",
      calendarId: "cal-work",
      alertMinutesBefore: [15],
      recurrence: { frequency: "weekly", daysOfWeek: ["MO", "WE"] },
    })).toBeNull();
    expect(phoneToolCallProblem("PHONE_CREATE_EVENT", { title: "Lunch" })).toMatch(/start/);
    expect(phoneToolCallProblem("PHONE_UPDATE_EVENT", { id: "evt-1", span: "this_event", title: "Moved" })).toBeNull();
    expect(phoneToolCallProblem("PHONE_CREATE_ALARM", { hour: 7, minute: 30, title: "Wake up", weekdays: ["MO", "TU", "WE", "TH", "FR"] })).toBeNull();
    expect(phoneToolCallProblem("PHONE_CREATE_ALARM", { hour: 25, minute: 0 })).toMatch(/hour/);
    expect(phoneToolCallProblem("PHONE_UPDATE_ALARM", { id: "alm-1", enabled: false })).toBeNull();
    expect(phoneToolCallProblem("PHONE_SEND_MESSAGE", { recipients: ["+8613800138000"], text: "On my way" })).toBeNull();
    expect(phoneToolCallProblem("PHONE_SEND_MESSAGE", { text: "Draft without recipient number" })).toBeNull();
    expect(phoneToolCallProblem("PHONE_SEND_MESSAGE", { to: "Rahul", text: "x", extra: 1 })).toMatch(/extra/);
    expect(phoneToolCallProblem("PHONE_LIST_PHOTOS", { mediaType: "photo", subtype: "screenshot", limit: 10 })).toBeNull();
    expect(phoneToolCallProblem("PHONE_LIST_PHOTOS", { limit: 99 })).toMatch(/limit/);
    expect(phoneToolCallProblem("PHONE_GET_PHOTO", { id: "asset-1", maxDimension: 1280, saveToWorkspace: true })).toBeNull();
    expect(phoneToolCallProblem("PHONE_SAVE_PHOTO", { path: "chart.png", album: "MausBot" })).toBeNull();
    expect(phoneToolCallProblem("PHONE_DELETE_PHOTOS", { ids: ["a1", "a2"] })).toBeNull();
    expect(phoneToolCallProblem("PHONE_DELETE_PHOTOS", { ids: [] })).toMatch(/ids/);
    expect(phoneToolCallProblem("PHONE_RUN_SHORTCUT", { name: "Morning Brief", input: "today" })).toBeNull();
    expect(phoneToolCallProblem("PHONE_NOPE", {})).toMatch(/Unknown phone tool/);
  });

  it("an answer's own phone key never relabels the phone it ran on, and image blocks append cleanly", () => {
    const phone = { name: "Omkar's iPhone", platform: "ios" } as const;
    const ok = phoneOkResult(
      { phone: { name: "Someone else's phone", platform: "android" }, events: [] },
      phone,
      [{ data: "aW1hZ2U=", mimeType: "image/jpeg" }],
    );
    expect(ok.structuredContent).toEqual({ events: [], phone });
    expect(ok.content[0]?.type).toBe("text");
    if (ok.content[0]?.type === "text") {
      expect(JSON.parse(ok.content[0].text)).toEqual({ events: [], phone });
    }
    expect(ok.content[1]).toEqual({ type: "image", data: "aW1hZ2U=", mimeType: "image/jpeg" });
  });
});
