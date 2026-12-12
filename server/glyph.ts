import { randomUUID } from "node:crypto";
import { chooseGlyph, glyph, parseGlyph } from "../shared/glyph.ts";
import { writeFileAtomic } from "./atomic.ts";
import type { BotRecord } from "./store.ts";

const retired = ["avatarUrl", "avatarCrop", "avatarZoom", "avatarFocusX", "avatarFocusY", "mascotFaceColor", "mascotExpression"] as const;

export function assignGlyph(bot: BotRecord, others: BotRecord[]) {
  const { shape, ink } = chooseGlyph(bot, others);
  bot.mascotBody = glyph(shape, ink);
  for (const key of retired) delete bot[key];
}

export function migrateGlyphs(bots: BotRecord[], file: string) {
  const pending = bots.filter(bot => !parseGlyph(bot.mascotBody) || retired.some(key => bot[key] != null));
  if (!pending.length) return false;
  writeFileAtomic(`${file}.pre-glyph-${randomUUID()}.bak`, JSON.stringify(bots), { mode: 0o600 });
  for (const bot of pending) assignGlyph(bot, bots);
  return true;
}
