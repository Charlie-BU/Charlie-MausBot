import { StreamingText } from "./StreamingText";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, Mic, MicOff, PhoneOff, RotateCcw, Settings, X } from "lucide-react";
import { BuiButton } from "@/beautiful";

import { t } from "@/lib/i18n";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import {
  dismissLiveNotice, hangUpLiveCall, isLiveCallRunning, liveCallChord, setLiveMuted, takeLiveCallAction, useLiveMedia,
  type LiveCallAction, type LiveMediaState,
} from "@/lib/live-call-media";
import { api, liveCallFromFrame, nextLiveCallLookup, useStore, type Action, type Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import type { LiveCallState, LiveClient } from "../../shared/wire";
import { LiveCallSettings } from "./LiveCallSettings";
import { OpenSystemSettings } from "./OpenSystemSettings";

export type LiveCallBarView =
  | { kind: "local"; title: string; caption: string; heard: string; muted: boolean; ending: boolean; hint: string | null }
  | { kind: "remote"; title: string; callId: string }
  | { kind: "notice"; text: string; action: LiveCallAction | null; micSettings?: boolean };

const DEVICE_KEY = {
  ios: "call.live.device.ios",
  android: "call.live.device.android",
  desktop: "call.live.device.desktop",
  web: "call.live.device.web",
} as const satisfies Record<LiveClient, string>;

function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function liveCallBarView({ bot, media, server, now }: {
  bot: { id: string; threadId: string; name: string };
  media: LiveMediaState;
  server: LiveCallState | null;
  now: number;
}): LiveCallBarView | null {
  const here = media.botId === bot.id && media.threadId === bot.threadId;
  if (here && (media.phase === "failed" || media.phase === "ended") && media.notice) {
    return { kind: "notice", text: media.notice, action: media.phase === "failed" ? media.action : null, ...(media.micSettings ? { micSettings: true } : {}) };
  }
  if (here && isLiveCallRunning(media.phase)) {
    const when = media.startedAt !== null ? clock(now - media.startedAt) : t("call.live.connecting");
    return {
      kind: "local",
      title: media.hangingUp ? t("call.live.hangingUp") : `${t("call.live.with", { name: bot.name })} · ${when}`,
      caption: media.caption,
      heard: media.heard,
      muted: media.muted,
      ending: media.phase === "ending",
      hint: media.notice,
    };
  }
  if (
    server && server.status !== "ending" && server.status !== "ended"
    && server.botId === bot.id && server.threadId === bot.threadId && server.callId !== media.callId
  ) {
    return { kind: "remote", title: t("call.live.onPhone", { name: bot.name, device: t(DEVICE_KEY[server.client]) }), callId: server.callId };
  }
  return null;
}

export function liveLineHeldElsewhere(media: LiveMediaState, server: LiveCallState | null): boolean {
  return Boolean(server && server.status !== "ended") && !isLiveCallRunning(media.phase);
}

export async function hangUpRemoteCall(
  callId: string,
  since: number,
  dispatch: (action: Action) => void,
  request: typeof api = api,
): Promise<void> {
  try {
    await request("/api/live/call/end", { method: "POST", body: JSON.stringify({ callId }) });
  } catch {
    try {
      const seq = nextLiveCallLookup();
      const answer = liveCallFromFrame(await request<unknown>("/api/live/call"));
      if (answer) dispatch({ type: "liveCallLookup", call: answer.call, since, seq });
    } catch {
    }
  }
}

export function LiveCallBar({ bot }: { bot: Bot }) {
  const { state, dispatch } = useStore();
  const media = useLiveMedia();
  const initialNow = useRef(Date.now()).current;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const gearRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLSpanElement>(null);
  const view = liveCallBarView({ bot, media, server: state.liveCall, now: initialNow });
  const kind = view?.kind;

  useEffect(() => {
    if (kind !== "local" || media.startedAt === null || media.hangingUp) return;
    const labelPrefix = `${t("call.live.with", { name: bot.name })} · `;
    const updateClock = () => {
      if (titleRef.current && media.startedAt !== null) {
        titleRef.current.textContent = `${labelPrefix}${clock(Date.now() - media.startedAt)}`;
      }
    };
    updateClock();
    const timer = setInterval(updateClock, 1_000);
    return () => clearInterval(timer);
  }, [kind, media.startedAt, media.hangingUp, bot.name]);

  useEffect(() => {
    if (kind !== "local") setSettingsOpen(false);
  }, [kind]);

  useEffect(() => {
    if (!settingsOpen) return;
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setSettingsOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [settingsOpen]);

  if (!view) return null;
  const button = "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium shadow-none transition-colors hover:no-underline";
  const frame = "pointer-events-auto mx-5 mb-2 flex items-center rounded-xl border bg-bui-surface px-3 py-2 text-[13px] text-bui-ink shadow-bui-card";

  if (view.kind === "notice") {
    const action = view.action === "open-in-browser"
      ? { label: t("call.live.openInBrowser"), Icon: ExternalLink }
      : view.action === "retry" ? { label: t("call.live.tryAgain"), Icon: RotateCcw } : null;
    return (
      <div role="status" className={cn(frame, "gap-2 border-bui-line")}>
        <span className="min-w-0 flex-1 truncate" title={view.text}>{view.text}</span>
        {view.micSettings && <OpenSystemSettings pane="mic" />}
        {action && (
          <BuiButton variant="text" aria-label={action.label} className={cn(button, "bg-bui-inset interaction:bg-bui-hover")} onClick={takeLiveCallAction}>
            <action.Icon className="size-3.5" /> <span className="hidden sm:inline">{action.label}</span>
          </BuiButton>
        )}
        <BuiButton variant="text" aria-label={t("call.live.close")} className={cn(button, "text-bui-muted hover:text-bui-ink")} onClick={dismissLiveNotice}>
          <X className="size-3.5" />
        </BuiButton>
      </div>
    );
  }

  if (view.kind === "remote") {
    const callId = view.callId;
    return (
      <div role="status" className={cn(frame, "gap-2 border-bui-green/40")}>
        <span className="size-2 shrink-0 rounded-full bg-bui-green" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{view.title}</span>
        <BuiButton
          danger
          variant="primary"
          aria-label={t("call.live.hangUp")}
          className={button}
          onClick={() => void hangUpRemoteCall(callId, state.liveCallVersion, dispatch)}
        >
          <PhoneOff className="size-3.5" /> <span className="hidden sm:inline">{t("call.live.hangUp")}</span>
        </BuiButton>
      </div>
    );
  }

  const spoken = view.heard || view.caption;
  const isMac = isMacPlatform();
  const muteLabel = view.muted ? t("call.live.unmute") : t("call.live.mute");
  const muteChord = liveCallChord("mute", isMac);
  const hangUpChord = liveCallChord("hangUp", isMac);
  return (
    <div
      ref={rootRef}
      role="region"
      aria-label={t("call.live.with", { name: bot.name })}
      className={cn(frame, "relative flex-wrap gap-x-2 gap-y-1 border-bui-green/40")}
    >
      <span className="size-2 shrink-0 animate-pulse rounded-full bg-bui-green" aria-hidden />
      <span ref={titleRef} className="shrink-0 font-medium tabular-nums">{view.title}</span>
      {/* direction: rtl clips the oldest words (and puts the ellipsis) on the left; the text itself stays left-to-right. */}
      <span
        className={cn(
          "order-last w-full min-w-0 truncate text-left [direction:rtl] sm:order-none sm:w-auto sm:flex-1",
          view.heard ? "text-bui-faint" : "text-bui-muted",
        )}
        title={spoken || undefined}
      >
        <bdi dir="ltr"><StreamingText text={spoken} /></bdi>
      </span>
      {view.hint && <span role="status" className="order-last w-full min-w-0 truncate text-[12px] text-bui-warning" title={view.hint}>{view.hint}</span>}
      <span className="ms-auto flex shrink-0 items-center gap-1">
        <BuiButton
          ref={gearRef}
          variant="text"
          aria-label={t("call.live.settings")}
          aria-expanded={settingsOpen}
          aria-haspopup="dialog"
          className={cn(button, settingsOpen ? "text-bui-ink" : "text-bui-muted hover:text-bui-ink")}
          onClick={() => setSettingsOpen((open) => !open)}
        >
          <Settings className="size-3.5" />
        </BuiButton>
        <BuiButton
          variant="text"
          aria-pressed={view.muted}
          aria-label={muteLabel}
          aria-keyshortcuts={muteChord.aria}
          title={`${muteLabel} (${muteChord.text})`}
          className={cn(button, view.muted ? "bg-bui-hover text-bui-ink" : "text-bui-muted hover:text-bui-ink")}
          onClick={() => setLiveMuted(!view.muted)}
        >
          {view.muted ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
          <span className="hidden sm:inline">{muteLabel}</span>
        </BuiButton>
        <BuiButton
          danger
          variant="primary"
          disabled={view.ending}
          aria-label={t("call.live.hangUp")}
          aria-keyshortcuts={hangUpChord.aria}
          title={`${t("call.live.hangUp")} (${hangUpChord.text})`}
          className={cn(button, "disabled:opacity-60")}
          onClick={() => void hangUpLiveCall()}
        >
          <PhoneOff className="size-3.5" /> <span className="hidden sm:inline">{t("call.live.hangUp")}</span>
        </BuiButton>
      </span>
      {settingsOpen && (
        <div className="absolute bottom-full end-0 z-40 mb-2">
          <LiveCallSettings
            bot={bot}
            onClose={() => {
              setSettingsOpen(false);
              gearRef.current?.focus();
            }}
          />
        </div>
      )}
    </div>
  );
}
