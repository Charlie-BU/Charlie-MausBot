import { BuiBadge, BuiButton } from "@/beautiful";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Check, Info, KeyRound, RefreshCw } from "lucide-react";
import { MausAvatar } from "@/components/Avatar";
import { startCloudSetup } from "@/components/CloudIntent";
import { engineReady } from "@/components/EngineLibrary";
import { EngineCheckLine, useEngineLiveCheck } from "@/components/EngineLiveCheck";
import { EngineSetup } from "@/components/EngineSetup";
import { ProviderMark } from "@/components/ProviderIcons";
import { staggerIndex } from "@/components/onboarding/beats/shared";
import { productName } from "@/lib/brand";
import { reopenCloudIntent, setPendingIntent, useCloudIntent } from "@/lib/cloud-intent";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { MausMotion, MausState } from "@/lib/mascot";
import { withViewTransition } from "@/components/onboarding/view-transition";
import { useStore, type InstanceInfo } from "@/state/store";
import { openKeySettings } from "./keys/key-focus";

type Choice = "claude" | "codex" | "opencode" | "grok";
type ChoiceKind = "claudeAgent" | "codex" | "opencodeGo" | "grokAgent";

export function cloudEngine(instances: readonly InstanceInfo[], driverKind: ChoiceKind): InstanceInfo | undefined {
  return instances.find((instance) => instance.driverKind === driverKind && instance.access !== "custom" && !instance.readOnly);
}

export function useCloudEngineChoices() {
  const { state, dispatch, refreshInstances } = useStore();
  const [open, setOpen] = useState<Choice | null>(null);
  const [checking, setChecking] = useState(false);
  const recheck = async () => {
    setChecking(true);
    try {
      await refreshInstances();
    } finally {
      setChecking(false);
    }
  };
  const choices: Array<{ id: Choice; driverKind: ChoiceKind; label: string; hint: string }> = [
    { id: "claude", driverKind: "claudeAgent", label: t("cloudSignIn.claude"), hint: t("cloudSignIn.claudeHint") },
    { id: "codex", driverKind: "codex", label: t("cloudSignIn.codex"), hint: t("cloudSignIn.codexHint") },
    // The server installs OpenCode's own build here, so it is offered before it is installed.
    ...(cloudEngine(state.instances, "opencodeGo")
      ? [{ id: "opencode" as const, driverKind: "opencodeGo" as const, label: t("cloudSignIn.opencode"), hint: t("cloudSignIn.opencodeHint") }]
      : []),
    ...(cloudEngine(state.instances, "grokAgent")?.snapshot.state === "available"
      ? [{ id: "grok" as const, driverKind: "grokAgent" as const, label: t("cloudSignIn.grok"), hint: t("cloudSignIn.grokHint") }]
      : []),
  ];
  const live = useEngineLiveCheck(choices.flatMap((choice) => cloudEngine(state.instances, choice.driverKind) ?? []));
  return { instances: state.instances, dispatch, open, setOpen, checking, recheck, choices, live };
}

export type CloudEngineChoices = ReturnType<typeof useCloudEngineChoices>;

/** The provider tiles, the picked one's own sign-in, an API key, and what limits apply: the engine sign-in and the Cloud's welcome both show these. */
export function cloudEngineChoices(engines: CloudEngineChoices, { handing = false, columns }: { handing?: boolean; columns?: string } = {}): ReactNode {
  const { instances, dispatch, open, setOpen, checking, recheck, choices, live } = engines;
  return <>
    {choices.length > 0 && <div role="group" aria-label={t("cloudSignIn.title")} inert={handing} className={cn("mt-8 grid gap-3 transition-opacity duration-300 ease-out", columns ?? (choices.length === 3 ? "grid-cols-3" : "grid-cols-2"), handing && "opacity-40")}>
      {choices.map((choice, i) => {
        const picked = open === choice.id;
        const instance = cloudEngine(instances, choice.driverKind);
        const connected = Boolean(instance && engineReady(instance));
        // Connected through an API key, not a plan: say so rather than "Use your Claude subscription".
        const hint = connected && instance?.snapshot.account?.method === "api-key" ? t("cloudSignIn.keyHint") : choice.hint;
        return (
          <BuiButton
            key={choice.id}
            variant="ghost"
            data-cloud-choice={choice.id}
            data-connected={connected || undefined}
            aria-expanded={picked}
            aria-controls="cloud-sign-in-panel"
            onClick={() => setOpen(picked ? null : choice.id)}
            className={cn(
              "animate-rise group relative flex h-auto min-h-0 flex-col items-stretch justify-start rounded-2xl border p-4 text-start whitespace-normal transition-[border-color,background-color,box-shadow,transform] duration-200 ease-out active:scale-[0.985]",
              picked
                ? "border-bui-ink bg-bui-inset shadow-bui-ring"
                : connected ? "border-bui-green/50 bg-bui-elevated hover:bg-bui-hover" : "border-bui-line bg-bui-elevated hover:border-bui-line-strong hover:bg-bui-hover",
            )}
            style={staggerIndex(3 + i)}
          >
            <span className="flex w-full items-start justify-between gap-2">
              <ProviderMark driverKind={choice.driverKind} size={24} />
              {connected
                ? <BuiBadge tone="green" className="gap-1">
                    <Check size={12} strokeWidth={2.5} aria-hidden="true" />{t("cloudWelcome.engine.connected")}
                  </BuiBadge>
                : <span aria-hidden="true" className={cn("flex size-[18px] items-center justify-center rounded-full border-[1.5px] transition-colors duration-200", picked ? "border-bui-ink bg-bui-ink" : "border-bui-line-strong")}>
                    <span className={cn("size-1.5 rounded-full bg-bui-contrast transition-transform duration-200 ease-out", picked ? "scale-100" : "scale-0")} />
                  </span>}
            </span>
            <span className="mt-5 block text-[15px] font-semibold leading-5 text-bui-ink">{choice.label}</span>
            <span className="mt-1 block text-[13px] leading-[18px] font-normal text-bui-muted">{hint}</span>
          </BuiButton>
        );
      })}
    </div>}

    {choices.map((choice) => {
      const instance = cloudEngine(instances, choice.driverKind);
      const check = instance && live.checks[instance.instanceId];
      return check ? <EngineCheckLine key={choice.id} name={choice.label} check={check} onRetry={() => void live.run(instance.instanceId)} /> : null;
    })}

    {open && !handing && (() => {
      const index = choices.findIndex((candidate) => candidate.id === open);
      const choice = choices[index]!;
      const instance = cloudEngine(instances, choice.driverKind);
      return (
        <div id="cloud-sign-in-panel" className="step-open mt-3">
          <div className="relative rounded-2xl border border-bui-line bg-bui-elevated px-4 pb-4 pt-4">
            <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]" style={{ transform: `translateX(${(index / choices.length) * 100}%)` }}>
              <span className="absolute top-0 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border-l border-t border-bui-line bg-bui-elevated" style={{ left: `${50 / choices.length}%` }} />
            </span>
            <div key={open} className="animate-rise">
              {instance
                ? <EngineSetup instance={instance} unframed />
                : <p role="status" className="text-[13px] text-bui-muted">{t("cloudSignIn.missing")}</p>}
            </div>
          </div>
        </div>
      );
    })()}

    <div className="animate-rise mt-7 flex items-center gap-3 text-[12px] text-bui-muted" style={staggerIndex(3 + choices.length)}>
      <span className="h-px flex-1 border-t border-dashed border-bui-line" />
      {t("cloudSignIn.or")}
      <span className="h-px flex-1 border-t border-dashed border-bui-line" />
    </div>
    <div data-cloud-choice="api-key" className="animate-rise mt-4 flex flex-col items-center text-center" style={staggerIndex(4 + choices.length)}>
      <BuiButton
        variant="ghost"
        onClick={() => dispatch(openKeySettings())}
        className="group gap-2 text-[14px] font-medium text-bui-ink"
      >
        <KeyRound size={15} aria-hidden="true" className="text-bui-muted" />
        {t("cloudSignIn.apiKey")}
        <ArrowUpRight size={14} aria-hidden="true" className="text-bui-muted transition-transform duration-150 ease-out group-hover:-translate-y-px group-hover:translate-x-px" />
      </BuiButton>
      <p className="mt-1 max-w-[380px] text-[12px] leading-5 text-bui-muted">{t("cloudSignIn.apiKeyHint")}</p>
    </div>

    <p role="note" className="animate-rise mx-auto mt-8 flex max-w-[440px] gap-2 text-[12px] leading-5 text-bui-muted" style={staggerIndex(5 + choices.length)}>
      <Info size={13} aria-hidden="true" className="mt-[3px] shrink-0" />
      <span>{t("cloudSignIn.limits")}</span>
    </p>

    <div className="animate-rise mt-5 flex items-center justify-center gap-1.5 text-[13px] text-bui-muted" style={staggerIndex(6 + choices.length)}>
      <span>{t("cloudSignIn.signedIn")}</span>
      <BuiButton
        variant="ghost"
        size="sm"
        onClick={() => void recheck()}
        disabled={checking}
        className="gap-1.5 font-medium text-bui-ink"
      >
        <RefreshCw size={12} aria-hidden="true" className={checking ? "animate-spin" : ""} />
        {checking ? t("common.checking") : t("common.checkAgain")}
      </BuiButton>
    </div>
  </>;
}

export function CloudEngineSignIn() {
  const engines = useCloudEngineChoices();
  const { state, dispatch } = useStore();
  const [motion, setMotion] = useState<{ kind: MausMotion; key: number }>({ kind: "none", key: 0 });
  // One frame late: a motion issued in the avatar's mounting commit is lost.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMotion({ kind: "arrive", key: 1 }));
    return () => cancelAnimationFrame(frame);
  }, []);
  const { pending } = useCloudIntent();
  const ready = state.instances.some(engineReady);
  const latest = useRef(state);
  latest.current = state;
  const [handing, setHanding] = useState(false);
  useEffect(() => {
    if (!pending || !ready) return;
    setHanding(true);
    setMotion({ kind: "success", key: 2 });
    const timer = setTimeout(() => {
      if (!startCloudSetup(pending, latest.current, dispatch)) setPendingIntent(null);
    }, 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, ready]);
  let face: MausState = "curious";
  if (handing) face = "proud";
  else if (engines.checking) face = "searching";
  else if (engines.open) face = "listening";
  const credit = state.instances.find((instance) => instance.trialCredit && instance.trialCredit !== "active")?.trialCredit;

  return (
    <main data-cloud-sign-in className="relative flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-bui-canvas">
      <div className="stagger relative mx-auto flex w-full max-w-[540px] flex-col px-6 pb-12 pt-[clamp(48px,10vh,112px)]">
        <div className="animate-rise flex flex-col items-center text-center" style={staggerIndex(0)}>
          <MausAvatar color="green" state={face} motion={motion.kind} motionKey={motion.key} size={64} label={productName()} />
        </div>
        {pending && (
          <figure data-cloud-intent-pending className="mt-6 rounded-2xl bg-bui-elevated px-4 pb-3 pt-2.5 shadow-bui-hairline" style={{ viewTransitionName: "cloud-intent" }}>
            <figcaption className="flex items-center justify-between gap-3 text-[12px] text-bui-muted">
              {t("cloudIntent.pending")}
              {!handing && (
                <BuiButton variant="ghost" size="xs" onClick={() => withViewTransition(() => reopenCloudIntent(true))} className="text-bui-muted hover:text-bui-ink">
                  {t("cloudIntent.edit")}
                </BuiButton>
              )}
            </figcaption>
            <p className="mt-1 text-[14px] leading-5 text-bui-ink">
              <span className="me-1.5 inline-flex h-[21px] items-center rounded-md bg-bui-tint px-1.5 align-[1px] text-[13px] font-semibold text-bui-brand">/setup</span>
              {pending}
            </p>
            {handing && (
              <p role="status" className="animate-rise mt-2 flex items-center gap-1.5 text-[13px] font-medium text-bui-green">
                <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                {t("cloudSignIn.connected")}
              </p>
            )}
          </figure>
        )}
        <h1 className={cn("animate-rise text-center text-[22px] font-semibold tracking-[-0.015em] text-bui-ink", pending ? "mt-7" : "mt-5")} style={staggerIndex(1)}>
          {t(pending ? "cloudSignIn.titleForJob" : "cloudSignIn.title")}
        </h1>
        {credit && <p role="status" data-trial-credit={credit} className="animate-rise mx-auto mt-2 max-w-[440px] text-center text-[14px] font-medium leading-5 text-bui-ink" style={staggerIndex(2)}>
          {t(credit === "used_up" ? "cloudSignIn.creditUsedUp" : "cloudSignIn.creditEnded")}
        </p>}
        <p className="animate-rise mx-auto mt-2 max-w-[440px] text-center text-[14px] leading-5 text-bui-muted" style={staggerIndex(2)}>
          {t(pending ? "cloudSignIn.introForJob" : "cloudSignIn.intro")}
        </p>

        {cloudEngineChoices(engines, { handing })}
      </div>
    </main>
  );
}
