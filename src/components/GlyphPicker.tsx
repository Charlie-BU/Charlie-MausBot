import { chooseGlyph, glyph, INKS, INK_NAMES, SHAPES } from "../../shared/glyph";
import type { Bot } from "@/state/store";
import { t } from "@/lib/i18n";
import { GlyphAvatar } from "./GlyphAvatar";
export type AvatarPatch = Pick<Bot, "mascotBody"> & Partial<Pick<Bot, "color">>;

export function GlyphPicker({ bot, onPatch }: { bot: Pick<Bot, "color" | "mascotBody" | "defaultBot">; onPatch: (patch: AvatarPatch) => void }) {
  const { shape, ink } = chooseGlyph(bot);
  return <div className="min-w-0">
    <div className="mb-1.5 text-[13px] text-ink-secondary">{t("botIdentity.avatar")}</div>
    <div className="rounded-xl border border-hairline/50 bg-card p-3">
      <div role="group" aria-label={t("botIdentity.shape")} className="flex flex-wrap justify-center gap-y-2">
        {SHAPES.map((candidate, index) =>
          <div className="flex w-[14.28%] justify-center" key={candidate}>
            <button type="button" aria-pressed={candidate === shape} aria-label={`${t("botIdentity.shape")} ${index + 1} · ${candidate}`}
              className="flex aspect-square w-full min-w-0 max-w-12 items-center justify-center rounded-xl p-1 interaction:bg-raised aria-pressed:ring-1 aria-pressed:ring-ink-secondary/60"
              onClick={() => onPatch({ mascotBody: glyph(candidate, ink) })}>
              <GlyphAvatar bot={{ color: bot.color, mascotBody: glyph(candidate, ink) }} animated={false} size={40} />
            </button>
          </div>)}
      </div>
      <div role="group" aria-label={t("botIdentity.color")} className="mt-3 flex justify-between gap-1 border-t border-hairline/40 pt-3">
        {INK_NAMES.map(candidate =>
          <button key={candidate} type="button" aria-label={`${t("botIdentity.color")} · ${candidate}`} aria-pressed={candidate === ink}
            className="aspect-square min-w-0 max-w-8 flex-1 rounded-full p-0.5 interaction:bg-raised aria-pressed:ring-1 aria-pressed:ring-ink-secondary/60"
            onClick={() => onPatch({ mascotBody: glyph(shape, candidate),
              color: candidate === "gray" || candidate === "black" ? "silver" : candidate === "brown" || candidate === "amber" ? "orange" : candidate })}>
            <span className="block size-full rounded-full ring-1 ring-inset ring-hairline/20" style={{ backgroundColor: INKS[candidate] }} />
          </button>)}
      </div>
    </div>
  </div>;
}
