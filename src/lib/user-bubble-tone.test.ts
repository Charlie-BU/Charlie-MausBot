import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrastRatio, mixSrgb, relativeLuminance, toOklch } from "./color-contrast";
import { chooseGlyph, INKS, INK_NAMES } from "../../shared/glyph";
import { MAUS_COLORS, MAUS_COLOR_NAMES } from "./mascot";
import { SKIN_IDS } from "./skins";
import {
  BUBBLE_TEXT_MIN,
  bubbleShade,
  mentionChipBackground,
  quoteSurface,
  selectionBackground,
  userBubbleStyle,
  userBubbleTone,
} from "./user-bubble-tone";

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../styles.css"), "utf8");

function declarations(body: string): Record<string, string> {
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

const theme = declarations(css.match(/@theme\s*\{([^}]*)\}/)?.[1] ?? "");
const skin = (id: string) => ({
  ...theme,
  ...declarations(css.match(new RegExp(`\\[data-skin="${id}"\\]\\s*\\{([^}]*)\\}`))?.[1] ?? ""),
});

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

describe("user bubble tone", () => {
  it("follows the selected glyph even when the legacy color has not changed", () => {
    const bot = { color: "orange" } as const;
    const backgrounds = ["amber", "orange", "brown"].map((ink) => {
      const glyph = chooseGlyph({ ...bot, mascotBody: `glyph-wedge-${ink}` });
      return userBubbleStyle(glyph).backgroundColor;
    });
    expect(new Set(backgrounds).size).toBe(3);
  });

  it.each(INK_NAMES)("keeps white text readable on the %s glyph gradient", (ink) => {
    const style = userBubbleStyle({ ink });
    expect(style).toMatchObject({ "--color-bubble-user-ink": "#ffffff", "--color-ink": "#ffffff" });
    const stops = style.backgroundImage?.match(/#[0-9a-f]{6}/gi) ?? [];
    expect(stops).toHaveLength(2);
    for (const fill of stops) expect(contrastRatio("#ffffff", fill)).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
    if (ink !== "black" && ink !== "gray") {
      expect(hueDistance(toOklch(style.backgroundColor!).h, toOklch(INKS[ink]).h)).toBeLessThanOrEqual(8);
    }
  });

  it.each(MAUS_COLOR_NAMES)("fills %s with a gradient that stays on the bot's hue", (color) => {
    const tone = userBubbleTone(color);
    expect(tone.ink).toBe(color === "yellow" ? "#101410" : "#ffffff");
    expect(tone.gradient).toBe(`linear-gradient(to bottom left, ${tone.background}, ${tone.deep})`);
    expect(tone.deep).not.toBe(tone.background);
    expect(relativeLuminance(tone.deep)).toBeLessThan(relativeLuminance(tone.background));
    expect(hueDistance(toOklch(tone.background).h, toOklch(MAUS_COLORS[color]).h)).toBeLessThanOrEqual(8);
    expect(hueDistance(toOklch(tone.deep).h, toOklch(MAUS_COLORS[color]).h)).toBeLessThanOrEqual(20);
    if (tone.ink === "#ffffff" && contrastRatio("#ffffff", MAUS_COLORS[color]) >= BUBBLE_TEXT_MIN) {
      expect(tone.background).toBe(MAUS_COLORS[color]);
    }
  });

  it.each(MAUS_COLOR_NAMES)("gives %s a flat fill whose ink reads at 4.5:1", (color) => {
    const tone = userBubbleTone(color);
    expect(contrastRatio(tone.ink, tone.background)).toBeGreaterThanOrEqual(4.5);
    expect((userBubbleStyle(color) as Record<string, unknown>).backgroundImage).toBe(tone.gradient);
  });

  it("keeps yellow bright with dark text instead of darkening it to olive", () => {
    const tone = userBubbleTone("yellow");
    expect(toOklch(tone.background).l).toBeGreaterThan(toOklch(MAUS_COLORS.yellow).l);
    expect(contrastRatio(tone.ink, tone.deep)).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
  });

  it("exposes iOS OutgoingSurface glass variables and channel-spread shade", () => {
    const teal = userBubbleStyle({ ink: "teal" }) as Record<string, string>;
    expect(teal["--bubble-light"]).toMatch(/^#[0-9a-f]{6}$/i);
    expect(teal["--bubble-deep"]).toMatch(/^#[0-9a-f]{6}$/i);
    expect(teal["--bubble-shade"]).toBe("0.03");
    expect(teal["--b-ink"]).toBe(teal["--color-ink"]);
    expect(teal["--b-ink-hover"]).toBe(teal["--color-ink-secondary"]);
    expect(teal["--b-ink-2"]).toBe(teal["--color-ink-secondary"]);
    expect(teal["--b-brand-ink"]).toBe(teal["--color-accent-text"]);
    expect(teal["--b-brand"]).toBe(teal["--color-accent"]);
    expect(teal["--b-inset"]).toBe(teal["--color-inset"]);
    expect(teal["--b-canvas"]).toBe(teal["--color-inset"]);
    expect(teal["--b-hover"]).toContain(teal["--color-inset"]);
    const gray = userBubbleStyle({ ink: "gray" }) as Record<string, string>;
    expect(gray["--bubble-shade"]).toBe("0.13");
    expect(bubbleShade("#000000")).toBe(0.13);
    expect(bubbleShade("#00846f")).toBe(0.03);
  });

  it("keeps scrolling user bubbles and chat overlays free of backdrop-filter and content-visibility: auto", () => {
    const start = css.indexOf(":is(.user-bubble-colored, .bui [data-look=\"user-bubble\"].bg-bubble-user)");
    const end = css.indexOf(".user-bubble-colored .mention-highlight");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const bubbleBlock = css.slice(start, end);
    expect(bubbleBlock).not.toMatch(/backdrop-filter|mask-composite/);
    const v2Css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../components/chat-v2/chat-v2.css"), "utf8");
    expect(v2Css).not.toContain("content-visibility: auto");
    expect(v2Css).not.toContain("backdrop-filter");
  });

  it("clears WCAG AA for GroupView slate user-bubble tokens in chat.css", () => {
    const chatCss = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../beautiful/chat.css"), "utf8");
    const block = chatCss.match(/\.bui \[data-look="user-bubble"\]\.bg-bubble-user\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(block.length).toBeGreaterThan(0);
    const tokens = declarations(block);
    const lightEnd = mixSrgb(tokens["--bubble-light"]!, tokens["--bubble-deep"]!, 0.76);
    const shadedLight = mixSrgb("#000000", lightEnd, Number(tokens["--bubble-shade"]));
    const resolveOn = (value: string, bg: string) => {
      const alpha = value.match(/^rgb\((\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\)$/);
      if (!alpha) return value;
      const hex = `#${[alpha[1], alpha[2], alpha[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
      return mixSrgb(hex, bg, Number(alpha[4]));
    };
    for (const name of ["--b-ink", "--b-ink-2", "--b-ink-3", "--b-brand-ink", "--b-green", "--b-red"]) {
      expect(contrastRatio(resolveOn(tokens[name]!, shadedLight), shadedLight), name).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
    }
    for (const name of ["--b-line", "--b-line-strong"]) {
      expect(contrastRatio(resolveOn(tokens[name]!, shadedLight), shadedLight), name).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(SKIN_IDS.flatMap((id) => MAUS_COLOR_NAMES.map((color) => [id, color] as const)))(
    "clears AA for %s × %s, including the pieces inside the bubble",
    (id, color) => {
      const tone = userBubbleTone(color);
      const page = skin(id)["--color-app"];
      expect(page, id).toMatch(/^#[0-9a-f]{6}$/i);
      for (const [end, fill] of [["light end", tone.background], ["deep end", tone.deep]] as const) {
        expect(contrastRatio(tone.ink, fill), `body, ${end}`).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
        expect(contrastRatio(tone.secondary, fill), `secondary, ${end}`).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
        expect(contrastRatio(tone.tertiary, fill), `tertiary, ${end}`).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
        expect(contrastRatio(tone.accent, fill), `link, ${end}`).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
        expect(contrastRatio(tone.danger, fill), `danger, ${end}`).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
        expect(contrastRatio(tone.success, fill), `success, ${end}`).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
        expect(contrastRatio(tone.hairline, fill), `hairline, ${end}`).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(tone.focus, fill), `focus, ${end}`).toBeGreaterThanOrEqual(3);
        const quote = quoteSurface(tone.inset, fill);
        expect(contrastRatio(tone.accent, quote), `quote name, ${end}`).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
        expect(contrastRatio(tone.secondary, quote), `quote snippet, ${end}`).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
      }
      expect(contrastRatio(tone.tertiary, tone.background)).toBeLessThanOrEqual(contrastRatio(tone.secondary, tone.background));
      expect(contrastRatio(tone.ink, tone.inset), "code").toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
      expect(contrastRatio(tone.secondary, tone.inset), "code secondary").toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
      expect(contrastRatio(tone.ink, tone.raised), "hover").toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
      expect(contrastRatio(tone.ink, tone.raisedHover), "hover stronger").toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
      expect(contrastRatio(tone.accent, tone.raised), "link on hover").toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
      expect(contrastRatio(tone.accentInk, tone.accent), "send").toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
      expect(contrastRatio(tone.dangerInk, tone.danger), "danger fill").toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
      expect(contrastRatio(tone.successInk, tone.success), "success fill").toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
      expect(contrastRatio(tone.selectionInk, tone.selection), "selection").toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
      if (tone.ink === "#ffffff") expect(tone.selection).toBe(selectionBackground(tone.background));
      for (const mention of MAUS_COLOR_NAMES) {
        const chip = mentionChipBackground(MAUS_COLORS[mention], tone.inset);
        expect(contrastRatio(tone.ink, chip), `mention ${mention}`).toBeGreaterThanOrEqual(BUBBLE_TEXT_MIN);
      }
    },
  );
});
