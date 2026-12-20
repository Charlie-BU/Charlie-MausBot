import { BuiBadge, BuiButton } from "@/beautiful";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { formatTokens, hasFiniteCost } from "@/lib/usage";
import {
  formatCost, formatDuration, formatTick, groupLabel, runTitle, timeAxis, toolLabel, traceBadges, traceRows, type TraceRow,
} from "@/lib/usage-trace";
import { useStore, type InstanceInfo } from "@/state/store";
import type { TraceDetail, TraceNode, TraceRootSummary, TraceTotals } from "../../../shared/usage-trace";
import { appName, StepIcon, ToolIcon, TurnAvatar, useAppCards } from "./TraceIcon";

export function modelName(model: string, instances: readonly InstanceInfo[], driverKind?: string): string {
  const own = instances.filter((instance) => instance.driverKind === driverKind);
  for (const instance of [...own, ...instances]) {
    const label = instance.models?.options?.find((option) => option.id === model)?.label;
    if (label) return label;
  }
  return model;
}

export function LiveBadge() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-bui-control bg-bui-tint px-2 py-1 text-[13px] font-medium text-bui-link" data-testid="trace-live">
      <span className="size-1.5 animate-pulse rounded-full bg-bui-ink" />{t("trace.live")}
    </span>
  );
}

export function StatStrip({ items }: { items: Array<{ label: string; value: string; tone?: "danger"; hint?: string }> }) {
  return (
    <dl className="bui-trace-stats">
      {items.map((item) => (
        <div key={item.label} title={item.hint}>
          <dt className="text-[12px] leading-4 text-bui-muted">{item.label}</dt>
          <dd className={cn("mt-1 text-[16px] font-medium leading-6 tabular-nums", item.tone === "danger" ? "text-bui-danger" : "text-bui-ink")}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function totalsStats(totals: TraceTotals & { usageStatus?: TraceRootSummary["usageStatus"] }, timeLabel: string) {
  const partial = totals.usageStatus === "partial" || totals.usageStatus === "unavailable";
  return [
    { label: timeLabel, value: formatDuration(totals.durationMs) || "—" },
    { label: t("trace.stat.cost"), value: formatCost(totals.costUsd) },
    {
      label: t("trace.stat.tokens"), value: totals.tokens ? `${formatTokens(totals.tokens)}${partial ? "*" : ""}` : partial ? t("trace.partial") : "0",
      hint: t("trace.tokensHover", { input: formatTokens(totals.input), cached: formatTokens(totals.cachedInput), output: formatTokens(totals.output) }) +
        (partial ? `\n${t("trace.partialHint")}` : ""),
    },
    { label: t("trace.stat.steps"), value: String(totals.steps) },
    { label: t("trace.stat.tools"), value: String(totals.tools) },
    { label: t("trace.stat.errors"), value: String(totals.errors), ...(totals.errors ? { tone: "danger" as const } : {}) },
  ];
}

function rowFailed(node: TraceNode): boolean {
  if (node.kind === "tool" || node.kind === "turn") return node.status === "error";
  return node.kind === "group" && node.errors > 0;
}

function tokenLine(node: TraceNode): string | null {
  const tokens = node.kind === "turn" || node.kind === "step" ? node.tokens : undefined;
  if (!tokens) return node.kind === "step" ? t("trace.partialHint") : null;
  const lines = [t("trace.tokensHover", { input: formatTokens(tokens.input), cached: formatTokens(tokens.cachedInput), output: formatTokens(tokens.output) })];
  if (tokens.cacheWrite) lines.push(t("trace.cacheWrite", { tokens: formatTokens(tokens.cacheWrite) }));
  if (tokens.reasoning) lines.push(t("trace.reasoning", { tokens: formatTokens(tokens.reasoning) }));
  const context = node.kind === "turn" || node.kind === "step" ? node : null;
  if (context?.contextTokens && context.contextWindow) {
    lines.push(t("trace.context", { tokens: formatTokens(context.contextTokens), window: formatTokens(context.contextWindow) }));
  }
  if (node.kind === "turn" && node.usageStatus !== "complete") lines.push(t("trace.partialHint"));
  return lines.join("\n");
}

function RowName({ row, models }: { row: TraceRow; models: readonly InstanceInfo[] }) {
  const { state } = useStore();
  const catalog = useAppCards();
  const node = row.node;
  const failed = rowFailed(node);
  let icon: ReactNode;
  let name: string;
  let detail: string | undefined;
  switch (node.kind) {
    case "turn": {
      const bot = state.bots.find((entry) => entry.id === node.botId);
      icon = <TurnAvatar bot={bot} name={node.botName} />;
      name = (bot?.name ?? node.botName) || t("trace.unknownBot");
      detail = modelName(node.model, models, node.driverKind);
      break;
    }
    case "step":
      icon = <StepIcon />;
      name = t("trace.step");
      detail = node.tokens ? t("trace.stepTokens", { tokens: formatTokens(node.tokens.output) }) : undefined;
      break;
    case "group":
      icon = <ToolIcon icon={node.icon} app={node.app} catalog={catalog} error={failed} />;
      name = groupLabel(node, appName(node.app, catalog));
      detail = node.errors ? t("trace.groupErrors", { count: String(node.errors) }) : undefined;
      break;
    default:
      icon = <ToolIcon icon={node.icon} app={node.app} catalog={catalog} error={failed} />;
      name = node.icon === "app" && node.app ? `${appName(node.app, catalog)} · ${toolLabel(node)}` : toolLabel(node);
      detail = failed && node.error ? node.error : node.status === "ended" ? t("trace.endedWithTurn") : node.detail;
  }
  return (
    <>
      {icon}
      <span data-hint-truncated="" data-bui-hint={name} className={cn("truncate text-[13px] text-bui-ink", node.kind === "turn" && "font-semibold", failed && "text-bui-danger")}>{name}</span>
      {detail && <span data-bui-hint={detail} className={cn("min-w-0 max-w-[52%] shrink truncate text-[12px]", failed ? "text-bui-danger" : "text-bui-muted")}>{detail}</span>}
      {node.kind === "turn" && !node.timed && <span className="shrink-0 rounded bg-bui-canvas px-1.5 text-[11px] text-bui-muted">{t("trace.notTimed")}</span>}
    </>
  );
}

function barClass(row: TraceRow): string {
  const node = row.node;
  if (rowFailed(node) && node.kind !== "turn" && node.kind !== "group") return "trace-bar trace-bar-error";
  if (node.kind === "turn") return cn("trace-bar trace-bar-span", node.running && "trace-bar-running", node.status === "error" && "trace-bar-span-error");
  if (node.kind === "group") return cn("trace-bar trace-bar-tool trace-bar-group", node.errors > 0 && "trace-bar-span-error");
  if (node.kind === "step") return cn("trace-bar trace-bar-step", node.running && "trace-bar-running");
  return cn("trace-bar trace-bar-tool", node.running && "trace-bar-running");
}

function Badge({ kind }: { kind: "slowest" | "costliest" }) {
  return (
    <BuiBadge tone={kind === "slowest" ? "orange" : "brand"}>
      {t(kind === "slowest" ? "trace.slowest" : "trace.costliest")}
    </BuiBadge>
  );
}

/** Where a bar's label fits: after the bar, before it, or over its end. */
export function labelPlace(startPct: number, endPct: number, labelPx: number, trackPx: number): "after" | "before" | "inside" {
  const room = (pct: number) => (pct / 100) * trackPx;
  if (trackPx - room(endPct) >= labelPx + 12) return "after";
  if (room(startPct) >= labelPx + 12) return "before";
  return "inside";
}

const BADGE_PX = 112;
const CHAR_PX = 7.2;

function RowBar({ row, origin, axisMax, badges, now, trackPx }: {
  row: TraceRow; origin: number; axisMax: number; badges: { slowest?: string; costliest?: string }; now: number; trackPx: number;
}) {
  const node = row.node;
  const point = (node.kind === "turn" && !node.timed) || (node.kind === "tool" && node.endedAt === undefined && !node.running);
  const startPct = Math.max(0, Math.min(100, ((row.start - origin) / axisMax) * 100));
  const endPct = Math.max(startPct, Math.min(100, (((node.running ? now : row.end) - origin) / axisMax) * 100));
  const width = endPct - startPct;
  const label = [
    point ? null : formatDuration(row.durationMs),
    hasFiniteCost(row.costUsd) ? formatCost(row.costUsd) : null,
  ].filter(Boolean).join(" · ");
  const badgeCount = (badges.slowest === node.id ? 1 : 0) + (badges.costliest === node.id ? 1 : 0);
  const labelPx = label.length * CHAR_PX + badgeCount * BADGE_PX;
  const place = labelPlace(startPct, endPct, labelPx, trackPx);
  const separate = place === "inside" && labelPx + 18 > endPct * trackPx / 100;
  const labelStyle: CSSProperties = place === "after" ? { left: `calc(${endPct}% + 8px)` }
    : place === "before" ? { right: `calc(${100 - startPct}% + 8px)` } : { right: `calc(${100 - endPct}% + 8px)` };
  return (
    <>
      {point
        ? <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] bg-bui-muted" style={{ left: `${startPct}%` }} />
        : <span className={cn("absolute top-1/2 h-[18px] -translate-y-1/2 rounded-bui-chip", barClass(row))} style={{ left: `${startPct}%`, width: `max(${width}%, 3px)` }} />}
      <span className={cn("bui-trace-reading", separate && "bui-trace-stacked", place === "inside" ? "text-bui-ink" : "text-bui-muted")} style={separate ? undefined : labelStyle}>
        {label}
        {badges.slowest === node.id && <Badge kind="slowest" />}
        {badges.costliest === node.id && <Badge kind="costliest" />}
      </span>
    </>
  );
}

/** The trace waterfall: a stat strip, then a collapsible span tree beside a time axis. */
export function TraceWaterfall({ detail, now, actions }: { detail: TraceDetail; now: number; actions?: ReactNode }) {
  const { state } = useStore();
  const [toggled, setToggled] = useState<ReadonlySet<string>>(() => new Set());
  const [focusedId, setFocusedId] = useState<string>();
  const root = detail.root;
  const live = root.running;
  const rows = useMemo(() => traceRows(detail.turns, toggled, now), [detail, toggled, now]);
  const badges = useMemo(() => traceBadges(detail.turns, now), [detail, now]);
  const origin = root.startedAt;
  const span = Math.max((live ? now : root.endedAt) - origin, 1);
  const axis = timeAxis(span);
  const track = useRef<HTMLDivElement>(null);
  const [trackPx, setTrackPx] = useState(600);
  useEffect(() => {
    const node = track.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => { if (entry) setTrackPx(entry.contentRect.width); });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const nowPct = live ? ((now - origin) / axis.max) * 100 : null;
  const lastTick = axis.ticks.length - 1;
  const crowded = trackPx / lastTick < 70;
  const grid: CSSProperties = {
    backgroundImage: "linear-gradient(to right, color-mix(in srgb, var(--b-line) 55%, transparent) 1px, transparent 1px)",
    backgroundSize: `${100 / (axis.ticks.length - 1)}% 100%`,
  };
  const toggle = (id: string) => setToggled((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const title = runTitle(root, state.bots);
  const active = rows.some(row => row.node.id === focusedId) ? focusedId : rows[0]?.node.id;
  function navigate(event: KeyboardEvent<HTMLDivElement>, index: number) {
    const row = rows[index];
    let next = index;
    switch (event.key) {
      case "ArrowUp": next--; break;
      case "ArrowDown": next++; break;
      case "Home": next = 0; break;
      case "End": next = rows.length - 1; break;
      case "ArrowRight":
        if (row.expandable && !row.open) toggle(row.node.id);
        else if (rows[index + 1]?.depth > row.depth) next++;
        break;
      case "ArrowLeft":
        if (row.expandable && row.open) toggle(row.node.id);
        else if (row.depth) while (next > 0 && rows[next].depth >= row.depth) next--;
        break;
      case "Enter": case " ":
        if (event.target !== event.currentTarget) return;
        if (row.expandable) toggle(row.node.id);
        break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (next !== index) event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="treeitem"]')[next]?.focus();
  }

  return (
    <section className="trace-waterfall min-w-0 rounded-bui-card bg-bui-surface shadow-bui-card" data-testid="trace-waterfall" aria-label={t("trace.title")}>
      <header className="flex items-center gap-2 px-4 py-3">
        <Sparkles size={16} className="shrink-0 text-bui-muted" aria-hidden />
        <span className="shrink-0 text-[14px] font-semibold text-bui-ink">{t("trace.title")}</span>
        <span className="min-w-0 flex-1 truncate text-[13px] text-bui-muted" data-hint-truncated="" data-bui-hint={title}>{title}</span>
        {live && <LiveBadge />}
        {actions}
      </header>
      <StatStrip items={totalsStats(root, t("trace.stat.duration"))} />
      <div role="tree" aria-label={t("trace.spans")} className="bui-trace-tree">
        <div className="bui-trace-grid bui-trace-axis" aria-hidden="true">
          <div className="bui-trace-column px-4 py-2 text-[12px] font-medium text-bui-muted">{t("trace.span")}</div>
          <div ref={track} className="bui-trace-track h-9">
            {axis.ticks.map((tick, index) => (
              crowded && index !== lastTick && (index % 2 === 1 || index === lastTick - 1) ? null :
              <span
                key={tick}
                className={cn("absolute top-1/2 -translate-y-1/2 text-[12px] tabular-nums text-bui-muted", index === lastTick ? "-translate-x-full" : index > 0 && "-translate-x-1/2", index === 0 && "pl-2")}
                style={{ left: `${(tick / axis.max) * 100}%` }}
              >{formatTick(tick)}</span>
            ))}
            {nowPct !== null && <span className="absolute bottom-0 size-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-bui-ink" style={{ left: `${nowPct}%` }} />}
          </div>
        </div>
        <div className="py-1.5">
          {rows.map((row, index) => {
            const tokens = tokenLine(row.node);
            return (
              <div
                key={row.node.id}
                role="treeitem"
                tabIndex={active === row.node.id ? 0 : -1}
                onFocus={() => setFocusedId(row.node.id)}
                onKeyDown={event => navigate(event, index)}
                aria-level={row.depth + 1}
                aria-expanded={row.expandable ? row.open : undefined}
                className="bui-trace-grid rounded-bui-control interaction:bg-bui-hover"
                title={tokens ?? undefined}
                data-kind={row.node.kind}
              >
                <div className="flex min-h-10 min-w-0 items-center gap-1.5 pr-3" style={{ paddingLeft: 6 + Math.min(5, row.depth) * 14 }}>
                  {row.expandable ? (
                    <BuiButton variant="ghost" size="xs"
                      tabIndex={-1}
                      onClick={() => toggle(row.node.id)}
                      className="size-6 shrink-0"
                      aria-label={t(row.open ? "trace.collapse" : "trace.expand")} icon={row.open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} />
                  ) : <span className="w-6 shrink-0" />}
                  <RowName row={row} models={state.instances} />
                  {rowFailed(row.node) && row.node.kind === "turn" && <X size={13} className="shrink-0 text-bui-danger" aria-label={t("trace.failed")} />}
                </div>
                <div className="bui-trace-track min-h-9" style={grid}>
                  <RowBar row={row} origin={origin} axisMax={axis.max} badges={badges} now={now} trackPx={trackPx} />
                  {nowPct !== null && <span className="absolute inset-y-0 w-px bg-bui-ink/60" style={{ left: `${nowPct}%` }} />}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
