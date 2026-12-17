import { describe, expect, it } from "vitest";
import { toolDetail } from "./detail.ts";

describe("toolDetail", () => {
  it("pairs action with tool_name so delegated computer and MCP calls show which tool ran", () => {
    expect(toolDetail("shared_computer", { action: "computer_call", tool_name: "click" })).toBe("computer call: click");
    expect(toolDetail("mcp__agents__shared_computer", { action: "mcp_call", tool_name: "search-docs" })).toBe("mcp call: search-docs");
    expect(toolDetail("shared_computer", { action: "computer_tools" })).toBe("computer tools");
    expect(toolDetail("shared_computer", { action: "computer_call", tool_name: "   " })).toBe("computer call");
  });
});
