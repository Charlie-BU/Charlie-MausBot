import type { Bot } from "@/state/store";
import type { MausMotion, MausState } from "@/lib/mascot";
import { GlyphPicker, type AvatarPatch } from "./GlyphPicker";

export function BotProfileAvatarCard({ bot, onPatch }: {
  bot: Bot;
  activeState: MausState;
  mascotMotion: { kind: Exclude<MausMotion, "none">; nonce: number } | null;
  onPatch: (patch: AvatarPatch) => void;
}) {
  return <GlyphPicker bot={bot} onPatch={onPatch} />;
}
