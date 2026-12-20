import { BuiButton, BuiDisclosure } from "@/beautiful";
import { useContext, useState, type ReactNode } from "react";
import { SettingsLook } from "./SettingsPrimitives";
import { useUpdatedOnce } from "@/hooks/use-updated-once";
import { ArrowUpRight, Check, RefreshCw } from "lucide-react";
import { useStore, type InstanceInfo } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { InstanceProviderMark } from "./ProviderIcons";

export function engineReady(instance: InstanceInfo): boolean {
  if (instance.driverKind === "clineAgent") {
    return instance.snapshot.state === "available" && instance.snapshot.authenticated === true;
  }
  return instance.snapshot.state === "available" &&
    (instance.access === "custom" || instance.snapshot.authenticated !== false);
}

const providers: Record<string, string> = {
  claudeAgent: "Anthropic", codex: "OpenAI", grok: "xAI", grokAgent: "xAI",
  kimiAgent: "Moonshot AI", droidAgent: "Factory", cursorAgent: "Cursor",
  antigravityAgent: "Google", opencodeGo: "OpenCode", qwenAgent: "Qwen",
  hermesAgent: "Nous Research", clineAgent: "Cline", copilotAgent: "GitHub", commandCodeAgent: "Command Code", kiroAgent: "Amazon Web Services", devinAgent: "Cognition", piAgent: "pi.dev", mistral: "Mistral AI", mistralVibeAgent: "Mistral AI", cerebras: "Cerebras", groq: "Groq", greenference: "Greenference", modelgo: "ModelGo", meta: "Meta", museCode: "Meta", deepseekAgent: "DeepSeek",
};

export function providerName(instance: InstanceInfo): string {
  return providers[instance.driverKind] ?? instance.driverKind;
}

/** What a card that stands for several accounts says about all of them. */
export interface EngineCardSummary { title: string; subtitle: string; ready: boolean; status: string; action: string }

/** Children stay mounted so closing a card does not abandon an in-progress sign-in or a CLI path draft. */
export function EngineCard({ instance, children, summary, bare = false }: { instance: InstanceInfo; children: ReactNode; summary?: EngineCardSummary; bare?: boolean }) {
  if (bare) return <div data-engine-card={instance.instanceId} className="min-w-0">{children}</div>;
  const ready = summary?.ready ?? engineReady(instance);
  const email = instance.snapshot.authenticated === true ? instance.snapshot.account?.email : undefined;
  const title = summary?.title ?? instance.displayName;
  const subtitle = summary?.subtitle ?? email ?? (instance.access === "custom"
    ? t("engines.library.custom")
    : providerName(instance));
  // Some CLIs return their executable name rather than a version.
  const version = instance.snapshot.version?.match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/)?.[0];
  const updatedTo = useUpdatedOnce(instance);
  return (
    <BuiDisclosure data-engine-card={instance.instanceId} className="min-w-0 rounded-bui-card bg-bui-surface shadow-bui-card transition-shadow data-[disclosure=open]:col-span-full data-[disclosure=open]:shadow-bui-raised hover:shadow-bui-raised" triggerClassName="bui-engine-header" summary={<>
        <span className="flex min-w-0 items-center gap-3">
          <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-bui-card bg-bui-inset shadow-bui-hairline">
            <InstanceProviderMark instance={instance} size={28} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold text-bui-ink" data-bui-hint={title}>{title}</span>
            <span className="mt-1 block truncate text-[12px] text-bui-muted" data-bui-hint={subtitle}>{subtitle}</span>
          </span>
        </span>
        <span className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[12px] font-medium", ready ? "bg-bui-green-tint text-bui-success" : "bg-bui-canvas text-bui-muted")}>
            {ready ? <Check size={12} aria-hidden="true" /> : <span className="size-1.5 rounded-full bg-bui-orange" aria-hidden="true" />}
            {summary?.status ?? (ready ? t("onboarding.engines.ready") : instance.snapshot.state === "available" && instance.snapshot.authenticated === false
              ? t("model.signInRequired") : t("onboarding.engines.needsSetup"))}
          </span>
          {summary ? (
            <span className={cn("text-[12px] font-medium", ready ? "text-bui-muted" : "text-bui-link")}>{summary.action}</span>
          ) : ready ? (
            <span className="text-[12px] tabular-nums text-bui-muted">{updatedTo ? t("engines.updatedTo", { version: updatedTo }) : version ? `v${version}` : t("engines.library.manage")}</span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-bui-link">
              {t("engines.library.setup")}<ArrowUpRight size={13} aria-hidden="true" />
            </span>
          )}
        </span>
      </>}>
      <div className="min-w-0 border-t border-dashed border-bui-line p-4">{children}</div>
    </BuiDisclosure>
  );
}

export function EngineSections({ instances, renderEngine, isReady = engineReady }: {
  instances: InstanceInfo[];
  renderEngine: (instance: InstanceInfo) => ReactNode;
  isReady?: (instance: InstanceInfo) => boolean;
}) {
  // Flat, instance-keyed siblings: separate section parents would remount a card that moves between groups and drop
  // unsaved input.
  return <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] items-start gap-3">
    {[true, false].flatMap((ready) => {
      const rows = instances.filter((instance) => isReady(instance) === ready);
      if (!rows.length) return [];
      const label = t(ready ? "onboarding.engines.ready" : "onboarding.engines.needsSetup");
      return [
        <div key={`heading-${ready}`} className={cn("col-span-full flex items-center justify-between gap-3 px-4", !ready && instances.some(isReady) && "mt-4")}>
          <h2 className="text-[12px] font-semibold text-bui-muted">{label}</h2>
          <span className="text-[12px] tabular-nums text-bui-muted">{t(rows.length === 1 ? "engines.library.countOne" : "engines.library.count", { count: rows.length })}</span>
        </div>,
        ...rows.map((instance) => <div key={instance.instanceId} className="contents">{renderEngine(instance)}</div>),
      ];
    })}
    {instances.length === 0 && <p className="col-span-full py-4 text-[13px] text-bui-muted">{t("engines.none")}</p>}
  </div>;
}

export function RefreshEngines() {
  const { refreshInstances } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const settings = useContext(SettingsLook);
  const check = async () => {
    setBusy(true);
    setError(null);
    setChecked(false);
    try { await refreshInstances({ reportErrors: true }); setChecked(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  // In Settings it is a section header's quiet button, a direct child of the header's action slot, so its text ends on
  // the card's control edge like every other quiet button; a failure is the button's tooltip and its status.
  if (settings) {
    return <BuiButton variant="ghost" size="sm" disabled={busy} onClick={() => void check()}
      data-bui-hint={error ? t("engineSetup.checkFailed", { reason: error }) : undefined} aria-live="polite">
      {busy ? t("common.checking") : error ? t("common.tryAgain") : t("engines.library.refresh")}
    </BuiButton>;
  }
  return <div>
    <BuiButton variant="ghost" size="sm" disabled={busy} onClick={() => void check()} className="shrink-0">
      <RefreshCw size={13} aria-hidden="true" className={cn(busy && "animate-spin")} />
      {busy ? t("common.checking") : t("engines.library.refresh")}
    </BuiButton>
    {error && <p role="alert" className="mt-1 text-[12px] text-bui-danger">{t("engineSetup.checkFailed", { reason: error })}</p>}
    {checked && <p role="status" className="mt-1 text-[12px] text-bui-muted">{t("engineSetup.checked")}</p>}
  </div>;
}
