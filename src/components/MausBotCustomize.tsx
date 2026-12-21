import { BuiInput } from "@/beautiful";
import type { RefObject } from "react";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { BOT_PROFILE_LIMITS } from "../../shared/bot-profile";
import { GlyphPicker, type AvatarPatch } from "./GlyphPicker";

const LABEL = "text-[12px] font-medium text-bui-muted";

/** The welcome's own profile edit: name, colour, look, then a picture of the person's own or one made with AI. */
export function MausBotCustomize({ preview, name, nameRef, onName, onPatch }: {
  preview: Bot;
  name: string;
  nameRef: RefObject<HTMLInputElement | null>;
  onName(name: string): void;
  onPatch(patch: AvatarPatch): void;
}) {
  return (
    <div className="space-y-3 rounded-2xl bg-bui-inset p-3.5 text-start shadow-bui-hairline">
      <label className="block">
        <span className={LABEL}>{t("onboarding.bot.name")}</span>
        <BuiInput
          ref={nameRef}
          value={name}
          maxLength={BOT_PROFILE_LIMITS.name}
          placeholder="MausBot"
          dataAttributes={{ "data-mausbot-welcome-name": "" }}
          onChange={(value) => onName(value)}
          className="mt-1 w-full"
        />
      </label>
      <GlyphPicker bot={preview} onPatch={onPatch} />
    </div>
  );
}
