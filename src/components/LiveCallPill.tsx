import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import { hangUpLiveCall, isLiveCallRunning, liveCallChord, setLiveMuted, useLiveMedia, type LiveMediaState } from "@/lib/live-call-media";
import { useStore } from "@/state/store";
import type { LiveCallState } from "../../shared/wire";

export function liveBadgeFor(botId: string, media: LiveMediaState, server: LiveCallState | null): boolean {
  if (media.botId === botId && isLiveCallRunning(media.phase)) return true;
  return Boolean(server && server.status !== "ended" && server.botId === botId);
}

function useCallElsewhere(currentBotId: string | null) {
  const { state } = useStore();
  const media = useLiveMedia();
  const active = isLiveCallRunning(media.phase);
  const bot = active ? state.bots.find((candidate) => candidate.id === media.botId) : undefined;
  const onScreen = Boolean(bot && bot.id === currentBotId && bot.threadId === media.threadId);
  return { media, bot: onScreen ? undefined : bot, threadId: media.threadId };
}

export function LiveCallPill({ onOpen, currentBotId, iconOnly = false }: {
  onOpen: (botId: string, threadId: string) => void;
  currentBotId: string | null;
  iconOnly?: boolean;
}) {
  const { media, bot, threadId } = useCallElsewhere(currentBotId);
  if (!bot || !threadId) return null;
  const title = t("call.live.pill", { name: bot.name });
  const ending = media.phase === "ending";
  const round = "flex size-7 shrink-0 items-center justify-center rounded-full p-0 shadow-none hover:no-underline";
  const isMac = isMacPlatform();
  const muteLabel = media.muted ? t("call.live.unmute") : t("call.live.mute");
  const muteChord = liveCallChord("mute", isMac);
  const hangUpChord = liveCallChord("hangUp", isMac);
  const mute = (
    <BuiButton
      variant="text"
      aria-label={muteLabel}
      aria-pressed={media.muted}
      aria-keyshortcuts={muteChord.aria}
      title={`${muteLabel} (${muteChord.text})`}
      onClick={() => setLiveMuted(!media.muted)}
      className={cn(round, media.muted ? "bg-bui-hover text-bui-ink" : "text-bui-muted hover:text-bui-ink")}
    >
      {media.muted ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
    </BuiButton>
  );
  const hangUp = (
    <BuiButton
      danger
      variant="primary"
      disabled={ending}
      aria-label={t("call.live.hangUp")}
      aria-keyshortcuts={hangUpChord.aria}
      title={`${t("call.live.hangUp")} (${hangUpChord.text})`}
      onClick={() => void hangUpLiveCall()}
      className={cn(round, "disabled:opacity-60")}
    >
      <PhoneOff className="size-3.5" />
    </BuiButton>
  );
  if (iconOnly) {
    return (
      <div className="mx-2 mb-2 flex flex-col items-center gap-1 rounded-xl border border-bui-green/40 bg-bui-surface py-1.5">
        <BuiButton
          variant="text"
          aria-label={title}
          title={t("call.live.back")}
          onClick={() => onOpen(bot.id, threadId)}
          className={cn(round, "relative text-bui-success interaction:bg-bui-hover")}
        >
          <Phone className="size-4" />
          <span className="absolute end-0.5 top-0.5 size-1.5 animate-pulse rounded-full bg-bui-green" aria-hidden />
        </BuiButton>
        {mute}
        {hangUp}
      </div>
    );
  }
  return (
    <div className="mx-2 mb-2 flex items-center gap-1 rounded-xl border border-bui-green/40 bg-bui-surface px-2 py-1.5 text-[13px] text-bui-ink">
      <BuiButton variant="text" onClick={() => onOpen(bot.id, threadId)} title={t("call.live.back")} className="flex h-auto min-w-0 flex-1 items-center justify-start gap-2 p-0 text-start text-[13px] font-normal text-bui-ink shadow-none hover:no-underline">
        <span className="size-2 shrink-0 animate-pulse rounded-full bg-bui-green" aria-hidden />
        <span className="truncate">{title}</span>
      </BuiButton>
      {mute}
      {hangUp}
    </div>
  );
}

export function LiveCallChip({ currentBotId, onOpen }: { currentBotId: string; onOpen: (botId: string, threadId: string) => void }) {
  const { bot, threadId } = useCallElsewhere(currentBotId);
  if (!bot || !threadId) return null;
  return (
    <BuiButton
      size="sm"
      onClick={() => onOpen(bot.id, threadId)}
      title={t("call.live.pill", { name: bot.name })}
      className="shrink-0 rounded-full border border-bui-green/40 md:hidden"
    >
      <span className="size-2 animate-pulse rounded-full bg-bui-green" aria-hidden />
      {t("call.live.back")}
    </BuiButton>
  );
}
