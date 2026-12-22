import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LENT_SCREEN_TOOLS, lentScreenArguments, lentScreenCall, lentScreenToolListing } from "../electron/lent-screen-tools.mjs";
import { LENT_SCREEN_BACKGROUND, LENT_SCREEN_BROWSING, lentScreenResult } from "./lent-screen-guidance.ts";

const HIDDEN = [
  "start_session", "end_session",
  "get_agent_cursor_state", "set_agent_cursor_enabled", "set_agent_cursor_motion",
  "browser_click", "browser_type", "browser_navigate", "browser_pointer", "browser_dialog", "get_browser_state",
];

const DESKTOP = [
  "bring_to_front", "click", "double_click", "right_click", "drag", "scroll", "move_cursor",
  "hotkey", "press_key", "type_text", "set_value", "launch_app", "list_apps", "list_windows",
  "get_window_state", "get_accessibility_tree", "get_desktop_state", "get_screen_size",
  "get_cursor_position", "zoom",
];

const OBSERVE_AFTER_TOOLS = [
  "click", "double_click", "right_click", "type_text", "set_value", "press_key", "hotkey", "scroll",
];

describe("lent screen catalog budget and guidance order", () => {
  it("fits all 20 desktop tools with extras under 48 KiB, leads with guidance, and strips unavailable hints", () => {
    const fixture = JSON.parse(readFileSync(new URL("./testing/fixtures/cua-driver-0.45.4-lent-tools.json", import.meta.url), "utf8")) as {
      tools: Array<{ name: string; description?: string; inputSchema: Record<string, unknown> }>;
    };
    const listed = lentScreenToolListing(fixture.tools);
    const result = lentScreenResult({ action: "computer_tools" }, {
      content: [{ type: "text", text: JSON.stringify({ tools: listed }) }],
    }) as { content: Array<{ type: string; text: string }> };

    const texts = result.content.map((part) => part.text);
    const joined = texts.join("\n");
    expect(Buffer.byteLength(joined)).toBeLessThanOrEqual(48 * 1024);
    expect(texts[0]).toBe(LENT_SCREEN_BACKGROUND);
    expect(texts[1]).toBe(LENT_SCREEN_BROWSING);

    const parsed = JSON.parse(texts.at(-1)!) as {
      tools: Array<{ name: string; description?: string; inputSchema: { properties: Record<string, unknown>; required?: string[] } }>;
    };
    const byName = Object.fromEntries(parsed.tools.map((tool) => [tool.name, tool]));
    const names = Object.keys(byName);
    for (const name of ["get_session_state", "escalate_session"]) {
      expect(names).not.toContain(name);
      expect(LENT_SCREEN_TOOLS.has(name)).toBe(false);
      expect(lentScreenArguments(name, {})).toHaveProperty("error");
    }
    for (const name of HIDDEN) {
      expect(names).not.toContain(name);
      expect(LENT_SCREEN_TOOLS.has(name)).toBe(true);
      expect(lentScreenArguments(name, {})).toEqual({ arguments: {} });
    }
    expect(names.sort()).toEqual([...DESKTOP].sort());
    expect(texts.at(-1)!).not.toMatch(/\b(?:run_steps|run_script|get_guide)\b/);
    expect(byName.hotkey?.description).toBe(fixture.tools.find((tool) => tool.name === "hotkey")?.description);
    expect(byName.click?.description).toContain("\n");
    expect(byName.click?.description).toContain("Click a target pid");

    expect(Object.keys(byName.get_window_state!.inputSchema.properties)).toEqual(
      expect.arrayContaining(["app", "window", "since", "screenshot_format", "screenshot_quality"]),
    );
    expect(byName.get_window_state!.inputSchema.required).toEqual([]);
    expect(Object.keys(byName.list_windows!.inputSchema.properties)).toContain("app");
    for (const name of OBSERVE_AFTER_TOOLS) {
      expect(Object.keys(byName[name]!.inputSchema.properties)).toContain("observe_after");
    }
    expect(Object.keys(byName.drag!.inputSchema.properties)).not.toContain("observe_after");
  });

  it("omits extras on an older driver schema lacking list_windows.app and get_window_state.since", () => {
    const older = lentScreenToolListing([
      { name: "list_windows", description: "List windows.", inputSchema: { type: "object", properties: { pid: { type: "integer" } } } },
      { name: "get_window_state", description: "Read window.", inputSchema: { type: "object", properties: { pid: { type: "integer" }, window_id: { type: "integer" } }, required: ["pid", "window_id"] } },
      { name: "click", description: "Click.", inputSchema: { type: "object", properties: { pid: { type: "integer" }, window_id: { type: "integer" } } } },
    ]) as Array<{ name: string; inputSchema: { properties: Record<string, unknown>; required?: string[] } }>;
    const byName = Object.fromEntries(older.map((tool) => [tool.name, tool]));
    expect(Object.keys(byName.get_window_state!.inputSchema.properties)).toEqual(["pid", "window_id"]);
    expect(byName.get_window_state!.inputSchema.required).toEqual(["pid", "window_id"]);
    expect(Object.keys(byName.click!.inputSchema.properties)).not.toContain("observe_after");
  });

  it("strips run_script and hints after non-period line breaks while keeping undefined descriptions", () => {
    const synthetic = lentScreenToolListing([
      { name: "click", description: "Options:\nUse run_script for loops. Keep this line.\nAnother line.", inputSchema: { type: "object", properties: {} } },
      { name: "zoom", inputSchema: { type: "object", properties: {} } },
    ]) as Array<{ name: string; description?: string }>;
    expect(synthetic[0]?.description).toBe("Options:\nKeep this line.\nAnother line.");
    expect(synthetic[1]?.description).toBeUndefined();
  });

  it("refuses __proto__ injection in lentScreenCall", () => {
    const res = lentScreenCall("click", JSON.parse('{"x":1,"__proto__":{"debug_image_out":"/tmp/x"}}'));
    expect("error" in res && res.error).toMatch(/not allowed/);
  });
});
