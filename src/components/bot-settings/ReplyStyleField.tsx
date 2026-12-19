import { BuiRadio } from "@/beautiful";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { REPLY_STYLES, type ReplyStyle } from "../../../shared/reply-style";
import type { BotPatch } from "./useBotSettingsDerived";

export const REPLY_STYLE_LABELS = {
  default: ["botSettings.replyStyle.default", "botSettings.replyStyle.defaultHint"],
  conversational: ["botSettings.replyStyle.conversational", "botSettings.replyStyle.conversationalHint"],
} as const satisfies Record<ReplyStyle, readonly [string, string]>;

export function ReplyStyleField({ bot, patch }: { bot: Bot; patch: (patch: BotPatch) => void }) {
  const current: ReplyStyle = bot.replyStyle ?? "default";
  return (
    <div className="flex flex-col gap-3 bui-card min-w-0 p-4" data-reply-style>
      <div>
        <div className="text-[14px] font-semibold text-bui-ink">{t("botSettings.replyStyle.title")}</div>
        <div className="mt-0.5 text-[13px] text-bui-muted">{t("botSettings.replyStyle.subtitle")}</div>
      </div>
      <div role="radiogroup" aria-label={t("botSettings.replyStyle.title")} className="flex flex-col gap-2">
        {REPLY_STYLES.map((style) => (
          <label key={style} className="flex cursor-pointer items-start gap-2 text-[13px] text-bui-ink">
            <BuiRadio
              className="mt-1"
              name={`reply-style-${bot.id}`}
              value={style}
              checked={current === style}
              onChange={() => patch({ replyStyle: style })}
            />
            <span>
              {t(REPLY_STYLE_LABELS[style][0])}
              <span className="block text-[12px] text-bui-muted">{t(REPLY_STYLE_LABELS[style][1])}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
