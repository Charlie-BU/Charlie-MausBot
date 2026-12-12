import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BotAvatar, InitialsAvatar } from "./Avatar";
import { GLYPHS, parseGlyph } from "../../shared/glyph";

describe("BotAvatar", () => {
  it("draws every palette and shape combination without external images", () => {
    expect(new Set(GLYPHS).size).toBe(156);
    for (const mascotBody of GLYPHS) {
      const { shape, ink } = parseGlyph(mascotBody)!;
      const html = renderToStaticMarkup(createElement(BotAvatar, { bot: { color: "green", mascotBody } }));
      expect(html).toContain(`data-shape="${shape}" data-ink="${ink}"`);
      expect(html).toContain('data-avatar-kind="bot"');
      expect(html).not.toContain("<img");
    }
  });

  it("gives the main bot the same renderer and respects its chosen shape", () => {
    const bot = { defaultBot: {}, color: "chrome" as const, mascotBody: "glyph-star-pink" as const };
    expect(renderToStaticMarkup(createElement(BotAvatar, { bot }))).toContain('data-shape="star" data-ink="pink"');
  });

  it("marks the person's picture and their initials", () => {
    expect(renderToStaticMarkup(createElement(InitialsAvatar, { initials: "AL", avatarUrl: "/api/attachments/me.png" }))).toMatch(/<img data-avatar="picture" data-avatar-kind="person"/);
    expect(renderToStaticMarkup(createElement(InitialsAvatar, { initials: "AL" }))).toMatch(/<div data-avatar="initials" data-avatar-kind="person"/);
  });
});
