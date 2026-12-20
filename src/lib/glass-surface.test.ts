import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { glassPopupTopInset } from "./glass-popup";
import { SKIN_IDS } from "./skins";

const src = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(src, "styles.css"), "utf8");

function rule(selector: string, from = 0): string {
  const start = css.indexOf(`${selector} {`, from);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
}

function skinBlocks(): string[] {
  return [...css.matchAll(/\[data-skin="[a-z]+"\] \{[\s\S]*?\n\}/g)].map((match) => match[0]);
}

describe("glass surface", () => {
  it("derives the pane from the skin's menu, ink and card tokens", () => {
    const surface = rule(".glass-surface");
    expect(surface).toContain("color-mix(in srgb, var(--color-menu) 62%, transparent)");
    expect(surface).toContain("backdrop-filter: blur(28px) saturate(170%)");
    expect(surface).toContain("-webkit-backdrop-filter: blur(28px) saturate(170%)");
    expect(surface).toContain("var(--color-ink) 10%");
    expect(surface).toMatch(/inset 0 1px 0/);
    expect(rule(".glass-card")).toContain("var(--color-card) 60%");
    const scrim = rule(".glass-scrim");
    expect(scrim).toContain("background: color-mix(in srgb, black 28%, transparent)");
    const scrimRules = [...css.matchAll(/\.glass-scrim\s*\{[^}]*\}/g)].map((match) => match[0]).join("\n");
    expect(scrimRules).not.toMatch(/(?:-webkit-)?backdrop-filter\s*:/);
    for (const selector of [".glass-surface", ".glass-card", ".glass-scrim", ".glass-rail"]) {
      expect(rule(selector), selector).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    }
  });

  it("keeps solid sheets opaque on Midnight and Daylight, with a capped simple sheet size", () => {
    const sheet = rule(':root:is([data-skin="midnight"], [data-skin="daylight"]) [data-solid-popup] .glass-surface');
    expect(sheet).toContain("background: var(--color-app)");
    expect(sheet).toContain("backdrop-filter: none");
    expect(sheet).toContain("box-shadow: none");
    expect(css.indexOf("[data-solid-popup] .glass-surface {")).toBeGreaterThan(css.indexOf(".glass-surface {"));
    const size = rule('.glass-popup-frame[data-settings-sheet][data-settings-look="simple"] > .glass-popup');
    expect(size).toContain("width: min(920px, 100%)");
    expect(size).toContain("height: min(720px, 100%)");
    expect(size).toContain("border-radius: 16px");
  });

  it("falls back to the opaque menu colour when transparency is reduced", () => {
    const at = css.indexOf("@media (prefers-reduced-transparency: reduce)");
    expect(at).toBeGreaterThan(0);
    const surface = rule(".glass-surface", at);
    expect(surface).toContain("background: var(--color-menu)");
    expect(surface).toContain("backdrop-filter: none");
  });

  it("is the opaque menu colour, without a blur, when the desktop app renders without a GPU", () => {
    const surface = rule(":root[data-software-rendering] .glass-surface");
    expect(surface).toContain("background: var(--color-menu)");
    expect(surface).toContain("-webkit-backdrop-filter: none");
    expect(surface).toContain("backdrop-filter: none");
    expect(css.indexOf(":root[data-software-rendering] .glass-surface {")).toBeGreaterThan(css.indexOf(".glass-surface {"));
  });

  it("lives outside every skin block, and every skin still defines the tokens it reads", () => {
    const blocks = skinBlocks();
    expect(blocks).toHaveLength(SKIN_IDS.length);
    for (const block of blocks) {
      expect(block).not.toContain("glass");
      for (const token of ["--color-menu", "--color-card", "--color-ink"]) expect(block).toContain(`${token}:`);
    }
  });

  it("keeps glass on the voice setup sheet and uses a solid Beautiful UI surface for Apps", () => {
    const voice = readFileSync(join(src, "components", "VoiceSetupDialog.tsx"), "utf8");
    expect(voice).toContain("glass-surface");
    expect(voice).toContain('className="glass-scrim pointer-events-none absolute inset-0"');
    for (const file of ["PluginsPanel.tsx", "MemberApps.tsx"]) {
      const source = readFileSync(join(src, "components", file), "utf8");
      expect(source, file).toMatch(/<BuiModal\b[^>]*layout="directory"[^>]*blur=\{false\}/);
      expect(source, file).toContain('className="bui-catalog"');
      expect(source, file).not.toContain("glass-surface");
    }
  });

  it("sits in a safe area clear of the window's own buttons, at every window size", () => {
    const frame = rule(".glass-popup-frame");
    expect(frame).toContain("position: fixed");
    expect(frame).toContain("padding: var(--glass-popup-top, 24px) 24px 24px");
    const pane = rule(".glass-popup");
    expect(pane).toContain("width: min(1040px, 100%)");
    expect(pane).toContain("height: min(760px, 100%)");
    expect(glassPopupTopInset("mac-inset")).toBe(56);
    expect(glassPopupTopInset("win-caption")).toBe(56);
    expect(glassPopupTopInset("native")).toBe(24);
    const surfaces = readFileSync(join(src, "beautiful", "surfaces.css"), "utf8");
    const catalog = readFileSync(join(src, "beautiful", "catalog.css"), "utf8");
    expect(surfaces).toMatch(/\.bui-backdrop\[data-dialog-layout="directory"\] \{ padding: var\(--glass-popup-top, 24px\) 24px 24px;/);
    expect(surfaces).toMatch(/\[data-dialog-layout="directory"\] > \.bui-modal \{[^}]*max-height: 100%/);
    expect(catalog).toContain("padding: var(--glass-popup-top, 24px) 8px 8px;");
    expect(catalog).toContain("width: min(860px, 100%)");
    expect(catalog).toContain("height: min(768px, 90dvh)");
  });

  it("lets the Apps contents reflow inside the pop-up rather than overflow it", () => {
    const apps = readFileSync(join(src, "components", "PluginsPanel.tsx"), "utf8");
    expect(apps).toContain('data-apps-grid className="@container flex flex-col gap-7 pt-1"');
    const section = readFileSync(join(src, "components", "AppsSection.tsx"), "utf8");
    expect(section).toContain('className="bui-catalog-grid"');
    const catalog = readFileSync(join(src, "beautiful", "catalog.css"), "utf8");
    expect(catalog).toMatch(/\.bui-catalog-grid \{[^}]*grid-template-columns: minmax\(0,1fr\)/);
    expect(catalog).toMatch(/@container \(min-width: 678px\) \{\s*\.bui-catalog-grid \{ grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/);
    const mcp = readFileSync(join(src, "components", "McpServersPanel.tsx"), "utf8");
    expect(mcp).toContain('data-mcp-row className="flex flex-wrap items-center gap-3"');
    expect(mcp).toContain('data-mcp-row-actions className="ms-auto flex flex-wrap items-center justify-end gap-1"');
  });
});
