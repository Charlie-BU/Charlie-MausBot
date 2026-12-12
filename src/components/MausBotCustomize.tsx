import type { RefObject } from "react";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { BOT_PROFILE_LIMITS } from "../../shared/bot-profile";
import { GlyphPicker, type AvatarPatch } from "./GlyphPicker";

const LABEL = "text-[12px] font-medium uppercase tracking-wide text-ink-secondary";

/** The welcome's own profile edit: name, colour, look, then a picture of the person's own or one made with AI. */
export function MausBotCustomize({ preview, name, nameRef, onName, onPatch }: {
  preview: Bot;
  name: string;
  nameRef: RefObject<HTMLInputElement | null>;
  onName(name: string): void;
  onPatch(patch: AvatarPatch): void;
}) {
  return (
    <div className="space-y-3 rounded-2xl bg-ink/[0.03] p-3.5 text-left">
      <label className="block">
        <span className={LABEL}>{t("onboarding.bot.name")}</span>
        <input
          ref={nameRef}
          value={name}
          maxLength={BOT_PROFILE_LIMITS.name}
          placeholder="MausBot"
          data-mausbot-welcome-name=""
          onChange={(event) => onName(event.target.value)}
          className="mt-1 w-full rounded-lg border border-hairline/40 bg-inset px-3 py-2 text-[14px] text-ink focus:outline-none"
        />
      </label>
      <GlyphPicker bot={preview} onPatch={onPatch} />
    </div>
  );
}
