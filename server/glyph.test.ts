import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { migrateGlyphs } from "./glyph.ts";
import type { BotRecord } from "./store.ts";
import { parseGlyph } from "../shared/glyph.ts";

it("backs up the entire registry before converting every bot once, including archived bots", () => {
  const directory = mkdtempSync(join(tmpdir(), "glyphs-"));
  try {
    const file = join(directory, "bots.json");
    const bots = Array.from({ length: 13 }, (_, i) => ({
      id: String(i), name: "Test " + i, color: "blue", mascotBody: "cursor",
      ...(i === 0 ? { defaultBot: {}, color: "chrome" } : {}),
      chiefOfStaff: i === 1, hidden: i === 2, avatarUrl: "/api/attachments/test.png",
      avatarCrop: "circle", mascotExpression: "angry", mascotFaceColor: "black",
      soul: "test", modelSelection: { instanceId: "test", model: "local" }, tasks: [{ threadId: String(i) }],
    })) as unknown as BotRecord[];
    const before = structuredClone(bots);
    expect(() => migrateGlyphs(bots, join(directory, "missing", "bots.json"))).toThrow();
    expect(bots).toEqual(before);
    expect(migrateGlyphs(bots, file)).toBe(true);
    const backup = join(directory, readdirSync(directory)[0]!);
    expect(JSON.parse(readFileSync(backup, "utf8"))).toEqual(before);
    if (process.platform !== "win32") expect(statSync(backup).mode & 0o777).toBe(0o600);
    expect(new Set(bots.map(bot => parseGlyph(bot.mascotBody)?.shape)).size).toBe(13);
    expect(bots[0]?.mascotBody).toBe("glyph-wedge-orange");
    for (const [i, bot] of bots.entries()) {
      const { mascotBody: _mascotBody, avatarUrl: _avatarUrl, avatarCrop: _avatarCrop, mascotExpression: _mascotExpression, mascotFaceColor: _mascotFaceColor, ...rest } = before[i]!;
      expect(bot).toEqual({ ...rest, mascotBody: expect.stringMatching(i ? /-blue$/ : /-orange$/) });
    }
    expect(migrateGlyphs(bots, file)).toBe(false);
    expect(readdirSync(directory)).toHaveLength(1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
