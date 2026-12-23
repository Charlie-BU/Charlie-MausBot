import { BuiButton } from "@/beautiful";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "@/state/store";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { Card, SIMPLE_CARD, SettingsEmptyRow, SettingsGroup, SettingsLook, SettingsRows } from "./SettingsPrimitives";
import { UsageSummaryCard } from "./CloudUsageMeter";
import { formatPlanSpend, type PlanSpend } from "@/lib/plan-spend";
import { useSharedClock } from "@/lib/shared-clock";

interface PlanWindow {
  meter?: string;
  available: boolean;
  remainingPercent: number | null;
  usedPercent: number | null;
  resetsAt: string | null;
}

interface PlanExtra {
  label: string;
  remainingPercent: number;
  usedPercent: number;
  resetsAt: string | null;
  spend?: PlanSpend;
}

interface PlanModelUsage {
  name: string;
  windows: PlanExtra[];
}

interface PlanProvider {
  id: string;
  name: string;
  driver: string;
  plan: string | null;
  ok: boolean;
  error: string | null;
  fiveHour: PlanWindow;
  weekly: PlanWindow;
  extra: PlanExtra[];
  models?: PlanModelUsage[];
}

interface PlanUsageReport {
  fetchedAt: string;
  providers: PlanProvider[];
}

function formatResetDistance(resetsAt: string | null, now: number): string | null {
  if (!resetsAt) return null;
  const at = Date.parse(resetsAt);
  if (!Number.isFinite(at) || at <= now) return null;
  const minutes = Math.floor((at - now) / 60_000);
  if (minutes < 1) return "less than a minute";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

function dueResetDeadlines(report: PlanUsageReport, now: number, seen: Set<string>): string[] {
  const due: string[] = [];
  for (const provider of report.providers) {
    if (!provider.ok) continue;
    const stamps = [
      provider.fiveHour.available ? provider.fiveHour.resetsAt : null,
      provider.weekly.available ? provider.weekly.resetsAt : null,
      ...provider.extra.map((extra) => extra.resetsAt),
      ...(provider.models ?? []).flatMap((model) => model.windows.map((entry) => entry.resetsAt)),
    ];
    for (const resetsAt of stamps) {
      if (!resetsAt || seen.has(resetsAt) || due.includes(resetsAt)) continue;
      const at = Date.parse(resetsAt);
      if (Number.isFinite(at) && at <= now) due.push(resetsAt);
    }
  }
  return due;
}

function usageTone(used: number): string {
  if (used >= 90) return "bg-bui-red";
  if (used >= 70) return "bg-bui-orange";
  return "bg-bui-green";
}

function windowLabel(label: string): string {
  if (label === "5-hour") return t("planUsage.fiveHour");
  if (label === "Weekly") return t("planUsage.weekly");
  if (label === "Monthly spend") return t("planUsage.monthlySpend");
  return label;
}

function providerLabel(provider: Pick<PlanProvider, "name">): string {
  const normalized = provider.name.trim().toLowerCase();
  if (normalized === "chatgpt plan") return t("planUsage.provider.chatgptPlan");
  if (normalized === "claude (api key)") return t("planUsage.provider.claudeApiKey");
  return provider.name;
}

function providerError(provider: Pick<PlanProvider, "error">): string | null {
  const message = provider.error?.trim();
  if (!message) return null;
  const signIn = /^Sign in again in (.+)$/i.exec(message);
  return signIn ? t("planUsage.signInAgain", { provider: providerLabel({ name: signIn[1]! }) }) : message;
}

function allowanceLeft(window: PlanWindow): number | null {
  if (!window.available) return null;
  const raw = window.remainingPercent ?? (window.usedPercent == null ? null : 100 - window.usedPercent);
  return raw == null ? null : Math.min(100, Math.max(0, raw));
}

function shownFiveHour(weekly: PlanWindow, fiveHour: PlanWindow): PlanWindow {
  return (weekly.meter ?? "") === (fiveHour.meter ?? "") && allowanceLeft(weekly) === 0 && allowanceLeft(fiveHour) !== null
    ? { ...fiveHour, remainingPercent: 0, usedPercent: 100, resetsAt: null }
    : fiveHour;
}

function toPlanWindow(entry: PlanExtra | undefined): PlanWindow {
  return entry
    ? { available: true, remainingPercent: entry.remainingPercent, usedPercent: entry.usedPercent, resetsAt: entry.resetsAt }
    : { available: false, remainingPercent: null, usedPercent: null, resetsAt: null };
}

function antigravityGroups(provider: PlanProvider) {
  if (provider.driver !== "antigravity" || !provider.models?.length) return null;
  const groups = provider.models.map((model) => ({
    name: model.name,
    fiveHour: toPlanWindow(model.windows.find((entry) => entry.label.trim().toLowerCase() === "5-hour")),
    weekly: toPlanWindow(model.windows.find((entry) => entry.label.trim().toLowerCase() === "weekly")),
  }));
  return groups.some((group) => group.weekly.available || group.fiveHour.available) ? groups : null;
}

function WindowRow({
  label,
  ariaLabel,
  window,
  now,
  usedHeadline = false,
  detail,
}: {
  label: string;
  ariaLabel?: string;
  window: PlanWindow;
  now: number;
  usedHeadline?: boolean;
  detail?: string;
}) {
  const when = window.available ? formatResetDistance(window.resetsAt, now) : null;
  const used = window.usedPercent ?? 0;
  const headline = usedHeadline
    ? window.usedPercent == null ? null : t("planUsage.used", { used: Math.round(window.usedPercent) })
    : window.remainingPercent == null ? null : t("planUsage.left", { remaining: Math.round(window.remainingPercent) });
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
      <div className="text-[12px] text-bui-muted">{label}</div>
      {window.available && headline ? (
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 text-[13px] text-bui-ink">
            {window.meter && <span className="min-w-0 break-words">{window.meter}</span>}
            <span className="tabular-nums">{headline}</span>
            {detail && <span data-plan-spend className="text-[12px] tabular-nums text-bui-muted">{detail}</span>}
            {when && <span className="text-[12px] text-bui-muted">{t("planUsage.resetsIn", { when })}</span>}
          </div>
          <div
            className="mt-1 h-1.5 overflow-hidden rounded-full bg-bui-inset"
            role="meter"
            aria-label={ariaLabel ?? (window.meter ? `${window.meter} ${label}` : label)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(Math.min(100, Math.max(0, used)))}
          >
            <div className={cn("h-full rounded-full", usageTone(used))} style={{ width: `${Math.min(100, Math.max(0, used))}%` }} />
          </div>
        </div>
      ) : (
        <div className="text-[12px] text-bui-muted">{t("planUsage.notReported")}</div>
      )}
    </div>
  );
}

function usePlanUsage() {
  const [report, setReport] = useState<PlanUsageReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const now = useSharedClock(30_000);
  const refreshedDeadlines = useRef(new Set<string>());

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError("");
    try {
      const data = await api<PlanUsageReport>(refresh ? "/api/plan-usage?refresh=1" : "/api/plan-usage");
      setReport(data);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("planUsage.fetchError"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    if (!report) return;
    const due = dueResetDeadlines(report, now, refreshedDeadlines.current);
    if (due.length === 0) return;
    for (const deadline of due) refreshedDeadlines.current.add(deadline);
    void load(true);
  }, [report, now, load]);

  return { report, loading, error, now, load };
}

/** The budget of a plan with no weekly window, to stand in for the weekly figure. */
export function monthlySpend(report: Pick<PlanUsageReport, "providers"> | null): { provider: PlanProvider; budget: PlanExtra } | null {
  for (const provider of report?.providers ?? []) {
    const budget = provider.ok && !provider.weekly.available ? provider.extra.find((extra) => extra.label === "Monthly spend") : undefined;
    if (budget) return { provider, budget };
  }
  return null;
}

export function busiestWeekly(report: Pick<PlanUsageReport, "providers"> | null): { provider: PlanProvider; used: number } | null {
  let busiest: { provider: PlanProvider; used: number } | null = null;
  for (const provider of report?.providers ?? []) {
    const used = provider.ok && provider.weekly.available ? provider.weekly.usedPercent : null;
    if (used !== null && (!busiest || used > busiest.used)) busiest = { provider, used };
  }
  return busiest;
}

export function PlanUsageSummary() {
  const { report, now } = usePlanUsage();
  if (!report) return null;
  const busiest = busiestWeekly(report);
  const spending = busiest ? null : monthlySpend(report);
  if (spending) {
    const name = providerLabel(spending.provider);
    const used = Math.round(Math.min(100, Math.max(0, spending.budget.usedPercent)));
    return <UsageSummaryCard kind="plan" title={t("settings.simple.billing.monthlySpend", { provider: name })} percent={used} label={`${name}: ${t("planUsage.used", { used })}`}
      note={spending.budget.spend ? formatPlanSpend(spending.budget.spend) : null} />;
  }
  if (!busiest) {
    return <section data-usage-summary="own-ai" className={cn(SIMPLE_CARD, "px-4 py-4 text-[14px] leading-5 text-bui-muted")}>{t("settings.simple.billing.ownAi")}</section>;
  }
  const percent = Math.round(Math.min(100, Math.max(0, busiest.used)));
  const when = formatResetDistance(busiest.provider.weekly.resetsAt, now);
  const name = providerLabel(busiest.provider);
  return (
    <UsageSummaryCard kind="plan" title={t("settings.simple.billing.weekly", { provider: name })} percent={percent} label={`${name}: ${t("planUsage.used", { used: percent })}`}
      note={when ? t("planUsage.resetsIn", { when }) : null} />
  );
}

export function PlanUsage() {
  const { report, loading, error, now, load } = usePlanUsage();
  const settings = useContext(SettingsLook);

  const refreshButton = (
    <BuiButton icon={<RefreshCw size={14} aria-hidden="true" />} loading={Boolean(loading)} variant="text"
      onClick={() => void load(true)}
      disabled={loading}
      aria-label={!settings ? t("planUsage.refresh") : undefined}
      data-bui-hint={!settings ? t("planUsage.refresh") : undefined}
      className="flex items-center gap-1.5 p-1.5"
    >
      {settings ? t("planUsage.refresh") : null}
    </BuiButton>
  );

  // Settings: an empty state is one quiet row, and Refresh is the section's action.
  if (settings && (!report || report.providers.length === 0)) {
    return (
      <SettingsGroup label={t("settings.spending.aiLimits")} block="plan-usage"
        actions={refreshButton}
        footnote={error ? <span role="alert" className="text-bui-danger">{error}</span> : undefined}>
        <SettingsRows><SettingsEmptyRow>{loading && !report ? t("planUsage.loading") : t("planUsage.emptyShort")}</SettingsEmptyRow></SettingsRows>
      </SettingsGroup>
    );
  }

  const body = (
    <>
      {!settings && <div className="mb-3 flex justify-end">{refreshButton}</div>}
      {loading && !report && <p role="status" className="text-[13px] text-bui-muted">{t("planUsage.loading")}</p>}
      {error && <p role="alert" className="mb-3 text-[13px] text-bui-danger">{error}</p>}
      {report && report.providers.length === 0 && (
        <p className="text-[13px] text-bui-muted">{t("planUsage.empty")}</p>
      )}
      {report && report.providers.length > 0 && (
        <div className="flex flex-col gap-4">
          {report.providers.map((provider) => {
            const groups = provider.ok ? antigravityGroups(provider) : null;
            return (
              <div key={provider.id} className="border-t border-bui-line pt-3 first:border-t-0 first:pt-0">
                <div className="mb-2 flex min-w-0 items-baseline gap-2">
                  <span className="truncate text-[14px] font-medium text-bui-ink">{providerLabel(provider)}</span>
                  {provider.plan && <span className="truncate text-[12px] text-bui-muted">{provider.plan}</span>}
                </div>
                {provider.ok ? (
                  <div className="flex flex-col gap-2">
                    {groups ? (
                      <div className="flex flex-col gap-3">
                        {groups.map((group, index) => (
                          <div key={`${group.name}-${index}`} data-plan-group={group.name} className="flex flex-col gap-1.5">
                            <div className="truncate text-[13px] font-medium text-bui-ink">{group.name}</div>
                            <WindowRow
                              label={t("planUsage.fiveHour")}
                              ariaLabel={`${group.name} ${t("planUsage.fiveHour")}`}
                              window={shownFiveHour(group.weekly, group.fiveHour)}
                              now={now}
                            />
                            <WindowRow
                              label={t("planUsage.weekly")}
                              ariaLabel={`${group.name} ${t("planUsage.weekly")}`}
                              window={group.weekly}
                              now={now}
                            />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <>
                        <WindowRow label={t("planUsage.fiveHour")} window={shownFiveHour(provider.weekly, provider.fiveHour)} now={now} />
                        <WindowRow label={t("planUsage.weekly")} window={provider.weekly} now={now} />
                      </>
                    )}
                    {provider.extra.map((extra, index) => (
                      <WindowRow
                        key={`${extra.label}-${index}`}
                        label={windowLabel(extra.label)}
                        now={now}
                        usedHeadline={Boolean(extra.spend)}
                        detail={extra.spend ? formatPlanSpend(extra.spend) : undefined}
                        window={{
                          available: true,
                          remainingPercent: extra.remainingPercent,
                          usedPercent: extra.usedPercent,
                          resetsAt: extra.resetsAt,
                        }}
                      />
                    ))}
                    {!groups && (provider.models ?? []).length > 0 && (
                      <div className="mt-1 flex flex-col gap-2">
                        <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-bui-muted">{t("planUsage.byModel")}</div>
                        {(provider.models ?? []).map((model) => (
                          <div key={model.name} className="flex flex-col gap-1">
                            <div className="truncate text-[13px] font-medium text-bui-ink">{model.name}</div>
                            {model.windows.map((entry, index) => (
                              <WindowRow
                                key={`${model.name}-${entry.label}-${index}`}
                                label={windowLabel(entry.label)}
                                now={now}
                                usedHeadline
                                window={{
                                  available: true,
                                  remainingPercent: entry.remainingPercent,
                                  usedPercent: entry.usedPercent,
                                  resetsAt: entry.resetsAt,
                                }}
                              />
                            ))}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-[13px] text-bui-danger">{providerError(provider)}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );

  if (settings) {
    return (
      <SettingsGroup
        label={t("planUsage.title")}
        description={t("planUsage.subtitle")}
        block="plan-usage"
        actions={refreshButton}
      >
        <Card>{body}</Card>
      </SettingsGroup>
    );
  }

  return (
    <Card title={t("planUsage.title")} subtitle={t("planUsage.subtitle")}>
      {body}
    </Card>
  );
}
