import { BuiButton } from "@/beautiful";
import { chooseGlyph, glyph, INKS, INK_NAMES, SHAPES } from "../../shared/glyph";
import type { Bot } from "@/state/store";
import { t } from "@/lib/i18n";
import { GlyphAvatar } from "./GlyphAvatar";
export type AvatarPatch = Pick<Bot, "mascotBody"> & Partial<Pick<Bot, "color">>;

export function GlyphPicker({ bot, onPatch }: { bot: Pick<Bot, "color" | "mascotBody" | "defaultBot">; onPatch: (patch: AvatarPatch) => void }) {
  const { shape, ink } = chooseGlyph(bot);
  return <div className="min-w-0">
    <div className="mb-1.5 text-[13px] text-bui-muted">{t("botIdentity.avatar")}</div>
    <div className="rounded-bui-card bg-bui-inset p-2.5 shadow-bui-hairline">
      <div role="group" aria-label={t("botIdentity.shape")} className="grid grid-cols-7 justify-items-center gap-1">
        {SHAPES.map((candidate, index) =>
          <BuiButton variant="ghost" key={candidate} aria-pressed={candidate === shape} aria-label={`${t("botIdentity.shape")} ${index + 1} · ${candidate}`}
              className="h-auto flex aspect-square w-full min-w-0 max-w-12 items-center justify-center rounded-bui-control p-0.5 hover:bg-bui-hover aria-pressed:bg-bui-elevated aria-pressed:shadow-bui-card aria-pressed:ring-1 aria-pressed:ring-bui-ink [&>svg]:size-full"
              onClick={() => onPatch({ mascotBody: glyph(candidate, ink) })}>
              <GlyphAvatar bot={{ color: bot.color, mascotBody: glyph(candidate, ink) }} animated={false} size={40} />
          </BuiButton>)}
      </div>
      <div role="group" aria-label={t("botIdentity.color")} className="mt-3 flex justify-between gap-1 border-t border-bui-soft pt-3">
        {INK_NAMES.map(candidate =>
          <BuiButton variant="ghost" key={candidate} aria-label={`${t("botIdentity.color")} · ${candidate}`} aria-pressed={candidate === ink}
            className="h-auto aspect-square min-w-0 max-w-8 flex-1 rounded-full p-0.5 interaction:bg-bui-hover aria-pressed:ring-1 aria-pressed:ring-bui-ink"
            onClick={() => onPatch({ mascotBody: glyph(shape, candidate),
              color: candidate === "gray" || candidate === "black" ? "silver" : candidate === "brown" || candidate === "amber" ? "orange" : candidate })}>
            <span className="block size-full rounded-full inset-ring inset-ring-bui-line/20" style={{ backgroundColor: INKS[candidate] }} />
          </BuiButton>)}
      </div>
    </div>
  </div>;
}
