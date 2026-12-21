import { StreamingText } from "./StreamingText";
// Half-duplex: the dictation helper is Apple's SFSpeechRecognizer on raw AVAudioEngine input with no echo cancellation,
// so a mic open during playback transcribes the bot's own voice back. The buffer-backed recognizer does not finalize on
// silence; the helper ends the stream.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AudioLines, Check, ChevronDown, Loader2, Phone, PhoneOff, X } from "lucide-react";
import { BuiButton } from "@/beautiful";

import { useShowThreads } from "@/lib/thread-preferences";
import { openBot, useStore, visibleMessages, type Bot, type Message } from "@/state/store";
import { cn } from "@/lib/cn";
import { useMenuMotion } from "./MenuMotion";
import { currentCall, deferCallCleanup, endCall, startCall, useOnCall } from "@/lib/call";
import { CALL_MODES, callModeHint, effectiveCallMode, setCallMode, useCallMode, type CallMode } from "@/lib/call-mode";
import { NO, YES } from "../../shared/call-consent";
import { dismissStartPrompt, hangUpLiveCall, isLiveCallRunning, startLiveCall, useLiveMedia } from "@/lib/live-call-media";
import { t } from "@/lib/i18n";
import { speaker } from "@/lib/tts";
import { localSystemVoiceActive } from "@/lib/local-voice";
import { useSpeech } from "@/lib/tts/useSpeech";
import { pushToTalkKeys, usePushToTalk } from "@/lib/push-to-talk";
import { BotAvatar } from "./Avatar";
import { navigateThreadMenu } from "./BotProjects";
import { LiveKeyNeeded } from "./LiveKeyNeeded";
import { liveLineHeldElsewhere } from "./LiveCallBar";
import { isRoutineApproval, isSkillApproval, pendingApprovals, spokenApprovalPrompt } from "./PendingApproval";
import { titledCard } from "./ApprovalCard";
import { callStarted } from "@/lib/product-events";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { callCapabilityHelp, type CallCapabilityHelp } from "@/lib/call-capability";
import { onCallStartRequest } from "@/lib/call-start-request";
import { CALL_ENDPOINT_MS, listensHere, missingListenKey, speechBridge } from "@/lib/speech";
import { VoiceSetupDialog } from "./VoiceSetupDialog";
import { openBotSettings } from "./bot-panel/panel-link";
import { MENU_SHEET } from "./menu-recipe";

type Phase = "listening" | "sending" | "working" | "speaking";

/** `panel`: the small round button beside the bot in its panel, with no chevron. It leaves the composer's + menu to the
 * composer's own button: two buttons answering it would start two calls. */
export type CallButtonPlacement = "header" | "composer" | "panel";

/** `fill` (Simple composer): a round button in that colour with its glyph in `ink`, and no chevron; the + menu picks the
 * call mode. */
export function CallButton({ bot, placement = "header", fill, ink, inverse }: { bot: Bot; placement?: CallButtonPlacement; fill?: string; ink?: string; inverse?: boolean }) {
  const { state } = useStore();
  return (
    <CallTargetButton
      placement={placement}
      fill={fill}
      ink={ink}
      inverse={inverse}
      targetId={bot.id}
      targetName={bot.name}
      threadId={bot.threadId}
      voices={[bot.voice]}
      setupBotId={bot.id}
      requireExplicitVoices={false}
      liveCapable
      onStart={(mode) => callStarted(state.instances, bot.modelSelection?.instanceId, mode)}
    />
  );
}

export function CallTargetButton({
  targetId,
  targetName,
  threadId,
  voices,
  setupBotId,
  requireExplicitVoices,
  liveCapable = false,
  onStart,
  placement = "header",
  fill,
  ink = "#ffffff",
  inverse,
}: {
  placement?: CallButtonPlacement;
  fill?: string;
  ink?: string;
  inverse?: boolean;
  targetId: string;
  targetName: string;
  threadId?: string;
  voices: Array<string | undefined>;
  setupBotId?: string;
  requireExplicitVoices: boolean;
  liveCapable?: boolean;
  onStart: (mode: CallMode) => void;
}) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const { capabilities, ready: capabilitiesReady } = useDesktopCapabilities();
  const media = useLiveMedia();
  const liveThreadId = liveCapable ? threadId : undefined;
  const canLive = liveThreadId !== undefined;
  // Check Live first: startCall also marks the target as on a call.
  const liveRunning = isLiveCallRunning(media.phase);
  const onLiveCall = canLive && liveRunning && media.botId === targetId;
  const liveElsewhere = liveRunning && media.botId !== targetId;
  const onCall = useOnCall() === targetId;
  const active = onCall || onLiveCall;
  const remoteClient = globalThis.window?.ogb?.remoteClient?.active === true;
  const capabilityHelp = capabilitiesReady
    ? callCapabilityHelp(capabilities, Boolean(speechBridge(state.config)?.speechStart), missingListenKey(capabilities, state.config))
    : null;
  const supported = capabilitiesReady && !capabilityHelp;
  const localVoice = localSystemVoiceActive();
  const configured = localVoice || Boolean(state.config?.tts?.configured);
  const everyTargetHasVoice = voices.length > 0 && voices.every((voice) => Boolean(voice));
  const voiceReady =
    localVoice ||
    (configured && (requireExplicitVoices ? everyTargetHasVoice : Boolean(state.config?.tts?.ready || everyTargetHasVoice)));
  const turnsHere = !capabilitiesReady || listensHere(capabilities, state.config);
  const mode = effectiveCallMode(useCallMode(), { turnsHere, canLive });
  const liveMode = canLive && mode === "live";
  const turnsReady = capabilitiesReady && supported && voiceReady;
  const unavailable = !active && !liveElsewhere && !liveMode && !turnsReady;
  const lineHeldElsewhere = liveMode && !onCall && liveLineHeldElsewhere(media, state.liveCall);
  const voiceSetupRequired = capabilitiesReady && supported && !voiceReady;
  const cloudHome = state.config?.cloudHome === true;
  const [helpOpen, setHelpOpen] = useState(false);
  const [voiceSetupOpen, setVoiceSetupOpen] = useState(false);
  const voiceSetupMotion = useMenuMotion(voiceSetupOpen);
  const [voiceSetupBotId, setVoiceSetupBotId] = useState(setupBotId);
  if (voiceSetupRequired && setupBotId !== voiceSetupBotId) setVoiceSetupBotId(setupBotId);
  const shownSetupBotId = voiceSetupRequired ? setupBotId : voiceSetupBotId;
  const setupBot = shownSetupBotId ? state.bots.find((candidate) => candidate.id === shownSetupBotId) : undefined;
  const helpMotion = useMenuMotion(Boolean(unavailable && helpOpen));
  const [menuOpen, setMenuOpen] = useState(false);
  const startPrompt = canLive && !active && media.needsKey && media.botId === targetId;
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const chevronRef = useRef<HTMLButtonElement>(null);
  const keyRef = useRef<HTMLDivElement>(null);
  const helpId = useId();
  const menuId = useId();
  const keyId = useId();
  const elsewhereName = liveElsewhere ? state.bots.find((candidate) => candidate.id === media.botId)?.name : undefined;
  const composer = placement === "composer";
  const round = Boolean(fill) || Boolean(inverse) || placement === "panel";
  const label = active
    ? t("call.hangUpOn", { name: targetName })
    : liveElsewhere
      ? elsewhereName ? t("call.live.pill", { name: elsewhereName }) : t("call.live.badge")
      : liveMode
      ? t("call.live.callWith", { name: targetName })
      : !capabilitiesReady
      ? t("call.turns.checking")
      : !supported
        ? capabilityHelp?.label ?? t("call.turns.unavailable")
        : !configured
          ? t("call.turns.setUpVoice")
          : !voiceReady
            ? t("call.turns.pickVoice")
            : t("call.turns.callName", { name: targetName });

  const reason = !capabilitiesReady
    ? t("call.turns.checkingReason")
    : capabilityHelp
      ? capabilityHelp.reason
        : !configured
          ? t("call.turns.setUpVoiceReason")
          : !voiceReady
            ? voices.length > 1
              ? t("call.turns.groupVoicesReason")
              : t("call.turns.pickVoiceReason")
            : "";

  const closePopovers = useCallback(() => {
    setHelpOpen(false);
    setMenuOpen(false);
    dismissStartPrompt(targetId);
  }, [targetId]);

  useEffect(() => () => dismissStartPrompt(targetId), [targetId]);

  const start = (next: CallMode) => {
    setHelpOpen(false);
    setMenuOpen(false);
    if (next === "live" && liveThreadId !== undefined) {
      onStart("live");
      void startLiveCall({ botId: targetId, threadId: liveThreadId, provider: state.config?.live?.provider });
      return;
    }
    if (!turnsReady) {
      setHelpOpen(true);
      return;
    }
    onStart("turns");
    startCall(targetId);
  };

  // The Simple composer's + menu: the same choice as this button's own call-mode menu, which it replaces there.
  const requestedStart = useRef<(next: CallMode) => void>(() => {});
  requestedStart.current = (next) => {
    // Hidden below while Live's line is held on another device: the + menu must not start a second call either.
    if (active || liveElsewhere || (next === "live" && !canLive) || lineHeldElsewhere) return;
    closePopovers();
    setCallMode(next);
    start(next);
  };
  const answersPlusMenu = placement !== "panel";
  useEffect(() => answersPlusMenu ? onCallStartRequest(targetId, (next) => requestedStart.current(next)) : undefined, [targetId, answersPlusMenu]);

  const popoverOpen = helpOpen || menuOpen || startPrompt;
  useEffect(() => {
    if (!popoverOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) closePopovers();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closePopovers();
      (menuOpen ? chevronRef : buttonRef).current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [popoverOpen, menuOpen, closePopovers]);

  const keyShown = useRef(startPrompt);
  useEffect(() => {
    const opened = startPrompt && !keyShown.current;
    keyShown.current = startPrompt;
    if (opened) keyRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [startPrompt]);

  if (lineHeldElsewhere) return null;
  return (
    <div ref={rootRef} className="relative flex items-center gap-0.5">
      <BuiButton
        ref={buttonRef}
        variant="text"
        disabled={liveElsewhere || (onLiveCall && media.phase === "ending")}
        onClick={() => {
          if (onLiveCall) {
            void hangUpLiveCall();
            return;
          }
          if (onCall) return endCall(targetId);
          if (startPrompt) {
            closePopovers();
            return;
          }
          if (unavailable) {
            setMenuOpen(false);
            setHelpOpen((open) => !open);
            return;
          }
          start(liveMode ? "live" : "turns");
        }}
        aria-expanded={unavailable ? helpOpen : startPrompt ? true : undefined}
        aria-controls={unavailable ? helpId : startPrompt ? keyId : undefined}
        aria-label={label}
        title={label}
        data-call-button={placement}
        style={fill && !active ? { backgroundColor: fill, color: ink } : undefined}
        className={cn(
          "relative flex shrink-0 items-center justify-center p-0 shadow-none hover:no-underline disabled:opacity-60",
          round ? "rounded-full transition-[color,background,filter]" : "rounded-s-3xl rounded-e-lg active:rounded-3xl transition-[color,background,border-radius]",
          composer && fill ? "size-7" : composer || placement === "panel" ? "size-8" : "size-9",
          active
            ? "bg-bui-red text-bui-paper hover:brightness-110"
            : inverse
              ? "bg-bui-ink text-bui-contrast max-md:size-9 enabled:active:scale-95"
            : fill
              ? "hover:brightness-110"
            : placement === "panel"
              ? unavailable ? "bg-bui-hover text-bui-faint hover:text-bui-muted" : "bg-bui-hover text-bui-ink interaction:bg-bui-pressed"
            : composer
              ? unavailable
                ? "bg-bui-inset text-bui-faint hover:text-bui-muted"
                : "bg-bui-inset text-bui-ink interaction:bg-bui-hover"
              : unavailable
                ? "text-bui-faint interaction:bg-bui-hover hover:text-bui-muted"
                : "text-bui-muted interaction:bg-bui-hover hover:text-bui-ink",
        )}
      >
        {active
          ? <PhoneOff size={composer || round ? 15 : 17} />
          : composer ? fill ? <AudioLines size={15} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" /> : <AudioLines size={16} aria-hidden="true" /> : <Phone size={round ? 15 : 17} />}
        {unavailable && (
          <span className="absolute end-1 top-1 size-1.5 rounded-full bg-bui-orange ring-2 ring-bui-page" aria-hidden="true" />
        )}
      </BuiButton>
      {canLive && !round && (
        <BuiButton
          ref={chevronRef}
          variant="text"
          disabled={active || liveElsewhere}
          onClick={() => {
            const opening = !menuOpen;
            closePopovers();
            setMenuOpen(opening);
          }}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? menuId : undefined}
          aria-label={t("call.mode.menu")}
          title={t("call.mode.menu")}
          className={cn(
              "grid place-content-center p-0 shadow-none hover:no-underline",
              "bg-bui-inset w-8 interaction:bg-bui-hover text-bui-muted hover:text-bui-ink disabled:opacity-40 transition-colors",
              "rounded-s-lg rounded-e-3xl active:rounded-3xl transition-[color,background,border-radius]",
              composer ? "h-8" : "h-9"
            )}
        >
          <ChevronDown size={13} className={cn("transition-transform", menuOpen && "rotate-180")} />
        </BuiButton>
      )}

      {menuOpen && (
        <CallModeMenu
          id={menuId}
          mode={mode}
          turnsUnavailable={turnsHere ? null : capabilityHelp}
          placement={placement}
          cloudHome={cloudHome}
          onClose={closePopovers}
          onChoose={(next) => {
            setCallMode(next);
            start(next);
          }}
        />
      )}

      {startPrompt && (
        <div
          ref={keyRef}
          id={keyId}
          className={cn("animate-pop-in absolute end-0 z-30 max-h-[calc(100dvh-80px)] w-[340px] max-w-[90vw] overflow-y-auto overscroll-contain rounded-xl shadow-bui-overlay", composer ? "bottom-full mb-1.5" : "top-full mt-1.5")}
        >
          <LiveKeyNeeded />
        </div>
      )}

      {helpMotion.shown && (
        <div
          id={helpId}
          role="group"
          aria-label={t("call.turns.unavailable")}
          className={cn("absolute end-0 z-30 w-[280px]", composer ? "bottom-full mb-1.5" : "mt-1.5", "rounded-xl border border-bui-strong bg-bui-elevated p-3 text-start shadow-bui-overlay", helpMotion.className)} {...helpMotion.exitProps}
        >
          <div className="text-[13px] font-medium text-bui-ink">{t("call.turns.unavailable")}</div>
          <div className="mt-1 text-[12px] leading-[1.45] text-bui-muted">{reason}</div>
          {canLive && (
            <BuiButton
              size="sm"
              onClick={() => {
                setCallMode("live");
                start("live");
              }}
              className="mt-2.5 me-2"
              title={callModeHint("live", { cloudHome })}
            >
              {t("call.live.startInstead")}
            </BuiButton>
          )}
          {voiceSetupRequired && setupBot && (
            <BuiButton
              variant="primary"
              size="sm"
              aria-haspopup={remoteClient ? undefined : "dialog"}
              data-voice-setup-open
              onClick={() => {
                setHelpOpen(false);
                if (remoteClient) {
                  if (setupBot.id !== targetId) openBot(dispatch, setupBot, showThreads);
                  openBotSettings(dispatch, "voice");
                  return;
                }
                setVoiceSetupOpen(true);
              }}
              className="mt-2.5"
            >
              {t("call.voiceSetup.open")}
            </BuiButton>
          )}
        </div>
      )}

      {voiceSetupMotion.shown && setupBot && (
        <VoiceSetupDialog
          open={voiceSetupOpen}
          bot={setupBot}
          callName={targetName}
          ready={supported && voiceReady}
          returnFocusRef={buttonRef}
          onClose={() => setVoiceSetupOpen(false)}
          onStartCall={() => {
            setVoiceSetupOpen(false);
            start("turns");
          }}
        />
      )}
    </div>
  );
}

export function CallModeMenu({ id, mode, onChoose, onClose, placement = "header", cloudHome = false, turnsUnavailable = null }: {
  id: string;
  mode: CallMode;
  turnsUnavailable?: CallCapabilityHelp | null;
  placement?: CallButtonPlacement;
  cloudHome?: boolean;
  onChoose: (mode: CallMode) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }, []);
  return (
    <div
      ref={ref}
      id={id}
      role="menu"
      aria-label={t("call.mode.menu")}
      onKeyDown={(event) => {
        if (event.key === "Tab") onClose();
        else navigateThreadMenu(event);
      }}
      className={cn("animate-pop-in absolute end-0 z-30 w-[280px] text-start", MENU_SHEET, placement === "composer" ? "bottom-full mb-1.5" : "top-full mt-1.5")}
    >
      {CALL_MODES.map((entry) => {
        const unavailable = entry.id === "turns" ? turnsUnavailable : null;
        return (
          <BuiButton
            key={entry.id}
            variant="text"
            role="menuitemradio"
            aria-checked={mode === entry.id}
            // aria-disabled, not disabled: arrow keys skip a disabled item, so its reason would never be read out.
            aria-disabled={unavailable ? true : undefined}
            onClick={() => {
              if (!unavailable) onChoose(entry.id);
            }}
            className={cn(
              "flex h-auto w-full items-start justify-start gap-2 whitespace-normal rounded-md px-2 py-1.5 text-start font-normal shadow-none outline-none hover:no-underline interaction:bg-bui-hover aria-disabled:cursor-default aria-disabled:hover:bg-transparent",
              mode === entry.id && "bg-bui-hover",
            )}
          >
            <span className="min-w-0 flex-1">
              <span className={cn("block text-[14px] leading-[18px]", unavailable ? "text-bui-faint" : "text-bui-ink")}>{t(entry.label)}</span>
              <span className="mt-0.5 block text-[12px] leading-[1.4] text-bui-muted">
                {unavailable ? `${unavailable.label}. ${unavailable.reason}` : callModeHint(entry.id, { cloudHome })}
              </span>
            </span>
            {mode === entry.id && <Check size={14} className="mt-0.5 shrink-0 text-bui-ink" aria-hidden="true" />}
          </BuiButton>
        );
      })}
    </div>
  );
}

export function CallOverlay({ bot, transcript }: { bot: Bot; transcript?: Message[] }) {
  const active = useOnCall() === bot.id;
  const media = useLiveMedia();
  const onLiveCall = media.botId === bot.id && isLiveCallRunning(media.phase);
  if (!active || onLiveCall) return null;
  return (
    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-5 overflow-y-auto bg-bui-page/95 px-4 py-6 backdrop-blur-sm">
      <Call key="turns" bot={bot} transcript={transcript} />
    </div>
  );
}

function Call({ bot, transcript }: { bot: Bot; transcript?: Message[] }) {
  const { state, dispatch } = useStore();
  // One bridge for the whole call: a voice change mid-call must not stop or hear through another.
  const [bridge] = useState(() => speechBridge(state.config));
  const speech = useSpeech();
  const initialPhase: Phase = bot.busy ? "working" : "listening";
  const [phase, setPhase] = useState<Phase>(initialPhase);
  const [heard, setHeard] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const pushToTalk = usePushToTalk(bot.id, bridge, phase === "listening", () => {
    setNote(t("call.turns.pushToTalkFailed"));
  });

  const messages = transcript ?? visibleMessages(bot);
  const approval = pendingApprovals(messages)[0];
  const question = messages.find(
    (message) =>
      message.kind === "options" &&
      message.card?.requestId &&
      !message.card.tool &&
      !message.card.answered &&
      !message.card.dismissed,
  );

  const spokenIds = useRef<Set<string>>(new Set());
  const started = useRef(false);
  if (!started.current) {
    started.current = true;
    for (const m of messages) spokenIds.current.add(m.id);
  }

  const askedApproval = useRef<{
    requestId: string;
    routine: boolean;
    skill: boolean;
    submitted: boolean;
  } | null>(null);
  const askedQuestion = useRef<{ requestId: string; messageId: string } | null>(null);
  const phaseRef = useRef<Phase>(initialPhase);
  const alive = useRef(true);
  const sayGeneration = useRef(0);

  /** React state alone is too late: the helper can exit in the same tick as a final transcript or a mute. */
  const move = useCallback((next: Phase) => {
    phaseRef.current = next;
    if (alive.current) setPhase(next);
  }, []);

  const hush = useCallback(() => {
    void bridge?.speechStop();
  }, [bridge]);

  const listen = useCallback(() => {
    if (!alive.current || currentCall() !== bot.id) return;
    move("listening");
    setHeard("");
    setNote(null);
    void bridge?.speechStart({ endpointMs: CALL_ENDPOINT_MS }).catch(() => {
      if (alive.current && currentCall() === bot.id) {
        setNote(t("call.turns.micFailed"));
      }
    });
  }, [bridge, bot.id, move]);

  const say = useCallback(
    async (text: string) => {
      if (!alive.current || currentCall() !== bot.id) return false;
      const mine = ++sayGeneration.current;
      // Move first: stopSpeech() closes asynchronously and must never observe an old "listening" phase and reopen the
      // mic.
      move("speaking");
      hush();
      await speaker.speak(text, { botId: bot.id, voiceId: bot.voice });
      return alive.current && currentCall() === bot.id && sayGeneration.current === mine;
    },
    [bot.id, bot.voice, hush, move],
  );

  const sayThenListen = useCallback(
    async (text: string) => {
      const stillMine = await say(text);
      if (stillMine && phaseRef.current === "speaking") listen();
    },
    [listen, say],
  );

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      sayGeneration.current += 1;
      // StrictMode remounts effects once in development; a microtask tells that probe from real navigation.
      deferCallCleanup(bot.id, () => alive.current);
    };
  }, [bot.id]);

  useEffect(() => {
    if (!bridge) return;
    const offTranscript = bridge.onSpeechTranscript((line) => {
      if (!alive.current || currentCall() !== bot.id || phaseRef.current !== "listening") return;
      if (line.error) {
        setNote(t("call.turns.dictationStopped"));
        return;
      }
      if (typeof line.text !== "string") return;
      setHeard(line.text);
      if (line.partial !== false) return;
      const said = line.text.trim();
      if (!said) return listen();

      const open = askedApproval.current;
      if (open) {
        if (open.submitted) {
          move("working");
          hush();
          return;
        }
        if (YES.test(said) || NO.test(said)) {
          const allow = YES.test(said);
          if (allow && open.skill) {
            setHeard("");
            void sayThenListen("Open this chat to review the complete skill before approving it. You can say no now to deny it.");
            return;
          }
          // Stay claimed until the server's card patch arrives, or a render in that gap submits the same approval
          // again.
          open.submitted = true;
          move("working");
          hush();
          setHeard("");
          dispatch({
            type: "decideRequest",
            threadId: bot.threadId,
            requestId: open.requestId,
            behavior: allow ? "allow" : "deny",
            message: allow ? undefined : "Denied by the user, on a call.",
            onError: (error: string) => {
              const pending = askedApproval.current;
              if (
                !alive.current ||
                currentCall() !== bot.id ||
                pending?.requestId !== open.requestId ||
                !pending.submitted
              ) return;
              pending.submitted = false;
              const detail = error.trim().slice(0, 240);
              const decision = open.routine ? "routine decision" : "approval";
              void sayThenListen(
                `I couldn't save that ${decision}${detail ? `: ${detail}` : "."} Please try again.`,
              );
            },
          });
          return;
        }
        void sayThenListen("Sorry — is that a yes or a no?");
        return;
      }

      const openQuestion = askedQuestion.current;
      if (openQuestion) {
        askedQuestion.current = null;
        dispatch({ type: "answerCard", botId: bot.id, threadId: bot.threadId, messageId: openQuestion.messageId, answer: said });
        move("working");
        return;
      }

      move("sending");
      dispatch({ type: "send", botId: bot.id, text: said, threadId: bot.threadId });
    });
    const offEnd = bridge.onSpeechEnd(({ code, reason, message }) => {
      if (!alive.current || currentCall() !== bot.id) return;
      if (code === 2) {
        setNote(t("call.turns.needsDictation"));
        return;
      }
      if (code === 1) {
        setNote(
          message ?? t(reason === "helper-build-failed"
            ? "call.turns.helperBuildFailed"
            : reason === "dictation-disabled"
              ? "composer.dictation.disabled"
              : reason === "speech-not-authorized"
                ? "call.turns.speechNotAuthorized"
                : "composer.dictation.failed"),
        );
        return;
      }
      if (phaseRef.current === "listening") listen();
    });
    if (bot.busy && !approval && !question) move("working");
    else listen();
    return () => {
      offTranscript();
      offEnd();
      void bridge.speechStop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot.id, bot.threadId, bridge, dispatch, hush, listen, move, sayThenListen]);

  useEffect(() => {
    // The card may be resolved elsewhere (the approval UI, another client) while this call is open.
    let resumeAfterRoutine = false;
    if (askedApproval.current && approval?.requestId !== askedApproval.current.requestId) {
      resumeAfterRoutine = askedApproval.current.routine && askedApproval.current.submitted;
      askedApproval.current = null;
    }
    if (askedQuestion.current && question?.card?.requestId !== askedQuestion.current.requestId) {
      askedQuestion.current = null;
    }
    if (!approval && !question && bot.busy && phaseRef.current === "listening") {
      move("working");
      hush();
    }
    if (resumeAfterRoutine && !approval && !question && !bot.busy) {
      listen();
      return;
    }
    // Nothing may reopen capture or narrate new work while the server is
    // durably settling this exact decision.
    if (askedApproval.current?.submitted) return;
    if (approval && askedApproval.current?.requestId !== approval.requestId && phase !== "speaking") {
      askedApproval.current = {
        requestId: approval.requestId,
        routine: isRoutineApproval(approval),
        skill: isSkillApproval(approval),
        submitted: false,
      };
      spokenIds.current.add(approval.message.id);
      const skillPrompt = approval.message.card?.skillRequest?.action === "update"
        ? `${bot.name} wants to update a learned skill. Open this chat to review the complete skill before replacing the current version. You can say no to deny it.`
        : `${bot.name} wants to enable a new learned skill. Open this chat to review the complete skill before enabling it. You can say no to deny it.`;
      void sayThenListen(isSkillApproval(approval) && !titledCard(approval.message.card) ? skillPrompt : spokenApprovalPrompt(approval, bot.name));
      return;
    }
    if (
      question?.card?.requestId &&
      askedQuestion.current?.requestId !== question.card.requestId &&
      phase !== "speaking"
    ) {
      askedQuestion.current = { requestId: question.card.requestId, messageId: question.id };
      spokenIds.current.add(question.id);
      const detail = question.card.subtitle.trim();
      const choices = question.card.options.length
        ? ` The options are ${question.card.options.join(", ")}.`
        : "";
      void sayThenListen(`${bot.name} asks: ${detail}${/[.!?]$/.test(detail) ? "" : "."}${choices}`);
      return;
    }
    const fresh = messages.filter((m) => !spokenIds.current.has(m.id));
    if (!fresh.length) return;
    const reply = [...fresh].reverse().find((m) => m.role === "bot" && m.kind === "text" && m.text?.trim());
    const chip = [...fresh].reverse().find((m) => m.kind === "activity" && m.tool?.spoken);
    for (const m of fresh) spokenIds.current.add(m.id);

    if (reply?.text) {
      void sayThenListen(reply.text);
    } else if (chip?.tool?.spoken && phase === "working") {
      void say(chip.tool.spoken).then((stillMine) => {
        if (stillMine && phaseRef.current === "speaking") move("working");
      });
    }
  }, [messages, approval, question, phase, bot.busy, bot.name, hush, listen, move, say, sayThenListen]);

  useEffect(() => {
    if (bot.busy) {
      // An open approval keeps the mic live for yes/no; every other busy phase is half-duplex and must close capture.
      if (phaseRef.current !== "speaking" && !askedApproval.current && !askedQuestion.current) {
        move("working");
        hush();
      }
    } else if (
      phaseRef.current === "working" &&
      !askedApproval.current &&
      !askedQuestion.current &&
      !speaker.isSpeaking()
    ) {
      listen();
    }
  }, [bot.busy, hush, listen, move]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        endCall(bot.id);
      } else if (e.code === "Space" && speaker.isSpeaking()) {
        e.preventDefault();
        sayGeneration.current += 1;
        speaker.stop();
        listen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bot.id, listen]);

  const mascotState =
    phase === "listening" ? "listening" : phase === "speaking" ? "sending" : phase === "sending" ? "thinking" : "working";
  const status =
    phase === "listening"
      ? pushToTalk
        ? t("call.turns.pushToTalk")
        : t("call.turns.listening")
      : phase === "sending"
        ? t("call.turns.oneMoment")
        : phase === "speaking"
          ? bot.name
          : t("chat.activity.working");

  return (
    <>
      <BuiButton
        variant="ghost"
        onClick={() => endCall(bot.id)}
        aria-label={t("call.live.hangUp")}
        className="touch-hit absolute end-5 top-5 size-9 rounded-md p-0 text-bui-muted interaction:bg-bui-hover hover:text-bui-ink"
      >
        <X size={18} />
      </BuiButton>

      <div className="flex max-h-[26dvh] items-center justify-center [&>*]:max-h-[26dvh] [&>*]:w-auto">
        <BotAvatar bot={bot} state={mascotState} size={220} animated trackPointer />
      </div>

      <div className="flex flex-col items-center gap-1.5 text-center">
        <div className="text-[20px] font-medium text-bui-ink">{bot.name}</div>
        <div className="flex items-center gap-2 text-[14px] text-bui-muted">
          {(phase === "working" || phase === "sending") && <Loader2 size={13} className="animate-spin" />}
          {status}
        </div>
      </div>

      <div className="min-h-[3.5rem] max-w-[560px] px-6 text-center text-[15px] leading-relaxed text-bui-ink">
        {phase === "listening" ? (
          heard ? <StreamingText text={heard} /> : (
            <span className="text-bui-muted">
              {pushToTalk ? t("call.turns.releaseToSend", { keys: pushToTalkKeys() }) : t("call.turns.saySomething")}
            </span>
          )
        ) : (
          <StreamingText text={speech.caption ?? ""} />
        )}
      </div>

      {note && (
        <div className="flex max-w-[460px] flex-col items-center gap-2 text-center text-[13px] text-bui-warning">
          <span>{note}</span>
          <BuiButton
            size="sm"
            onClick={listen}
            className="rounded-full border border-bui-orange/40 bg-transparent text-bui-warning shadow-none interaction:bg-bui-orange-tint"
          >
            {t("call.turns.tryMicrophone")}
          </BuiButton>
        </div>
      )}
      {speech.error && <div className="max-w-[420px] text-center text-[13px] text-bui-danger">{speech.error}</div>}

      <div className="flex items-center gap-3">
        {speaker.isSpeaking() && (
          <BuiButton
            onClick={() => {
              sayGeneration.current += 1;
              speaker.stop();
              listen();
            }}
            className="rounded-full px-4 py-2 text-[14px]"
          >
            {t("call.turns.interrupt")}
          </BuiButton>
        )}
        <BuiButton
          danger
          variant="primary"
          onClick={() => endCall(bot.id)}
          className="rounded-full px-5 py-2.5 text-[14px]"
        >
          <PhoneOff size={16} /> {t("call.live.hangUp")}
        </BuiButton>
      </div>

      <div className="touch:hidden text-center text-[12px] text-bui-faint">
        {t("call.turns.keysHint", { keys: pushToTalkKeys() })}
      </div>
    </>
  );
}
