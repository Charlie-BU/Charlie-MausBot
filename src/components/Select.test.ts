import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Select } from "./Select";

describe("Select", () => {
  it("opens its list in the skin's light or dark scheme, so options stay readable in dark mode", () => {
    const html = renderToStaticMarkup(createElement(Select, { "aria-label": "Effort", defaultValue: "low" },
      createElement("option", { value: "low" }, "Low"), createElement("option", { value: "high" }, "High")));
    expect(html).toContain('data-theme="system"');
    expect(html).toContain("bui-select-trigger");
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('aria-label="Effort"');
    expect(html).toMatch(/<select[^>]*hidden=""[^>]*tabindex="-1"/i);
    expect(html).toContain('class="bui-select-value">Low');
  });
});
