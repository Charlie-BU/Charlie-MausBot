import { BuiButton, BuiDisclosure, BuiHoverPopover, SegmentedControl } from "@/beautiful";
import { useEffect, useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import {
  limitForModel, limitLine, limitsCheckedAt, loadLimits, releaseLimit, reportsUsage, resetTime, usageBars, usageRows, usageTone, useEngineLimits, USAGE_BARS, windowLabel,
  type EngineLimit, type UsageTone,
} from "@/lib/limit-resets";
import type { Routine } from "@/lib/routines";
import { api, useStore, type Message } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";
import { failedTurnNotice } from "@/lib/failed-turn";
import { codexUsageLimitReached } from "../../shared/codex-usage-limit";
import { openBotSettings } from "./bot-panel/panel-link";
import { threadUpdatedLabel } from "./SidebarThreadRow";

/** The stopped turn's "Continue at 3:40 PM when your limit resets": one click sets up a one-time automation in this
 * conversation that picks up where it stopped. Undefined when there is nothing to offer. */
export function useLimitResetContinue(botId: string | undefined, threadId: string | undefined, resetsAt: number | undefined) {
  const { dispatch } = useStore();
  const [state, setState] = useState<"idle" | "working" | "set">("idle");
  if (!botId || !threadId || !resetsAt || resetsAt <= Date.now() || state === "set") return undefined;
  return {
    label: t("chat.limit.continueAt", { time: resetTime(resetsAt) }),
    onClick: () => {
      if (state === "working") return;
      setState("working");
      void api<{ routine?: Routine }>("/api/limit-resets/continue", { method: "POST", body: JSON.stringify({ botId, threadId }) })
        .then((response) => {
          if (response.routine) dispatch({ type: "routinePatched", routine: response.routine });
          setState("set");
        })
        .catch((cause) => {
          setState("idle");
          dispatch({ type: "error", message: cause instanceof Error ? cause.message : String(cause) });
        });
    },
  };
}

/** A usage-limit refusal whose reset time has passed stays in the transcript as evidence, collapsed, not as a current
 * blocker: the reset passing does not prove today's quota is available again. Null while the refusal is still current. */
export function usePastLimitNotice(tool: NonNullable<Message["tool"]>, messageAt: number | undefined) {
  const at = tool.limitResetsAt;
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (typeof at !== "number" || !Number.isFinite(at)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      const remaining = at - Date.now();
      if (remaining <= 0) {
        setClock(Date.now());
        return;
      }
      timer = setTimeout(arm, Math.min(remaining + 1_000, 2_147_483_647));
    };
    arm();
    return () => { if (timer) clearTimeout(timer); };
  }, [at]);
  if (typeof at !== "number" || !Number.isFinite(at) || typeof messageAt !== "number" || messageAt > at || clock < at) return null;
  const { cause, notice } = failedTurnNotice(tool);
  if (!codexUsageLimitReached(cause)) return null;
  return (
    <BuiDisclosure className="my-1 w-fit max-w-[min(var(--chat-bubble-max),var(--chat-bubble-pct))] rounded-bui-control border border-bui-line bg-bui-canvas px-3 py-2 text-[12px] text-bui-muted" summary={t("chat.error.pastUsageLimit")}>
      <p className="mt-2 break-words">{notice ?? cause}</p>
    </BuiDisclosure>
  );
}

function useEngineUsage(engine: string | undefined, model?: string): EngineLimit | undefined {
  const defaultModel = useStoreSelector((s) =>
    model === "default" && engine
      ? s.instances?.find((candidate) => candidate.instanceId === engine)?.models?.default
      : undefined,
  );
  const limit = useEngineLimits().find((candidate) => candidate.engine === engine);
  return reportsUsage(limit) ? limitForModel(limit, model === "default" ? defaultModel : model) : undefined;
}

const BAR_STEP = 4;
const BAR_WIDTH = 2;
const GLYPH_HEIGHT = 14;
/** The bars end this far above the box's bottom, which puts their flat base on the text baseline. */
const BASELINE_INSET = 2;
const TALLEST = GLYPH_HEIGHT - BASELINE_INSET;
const GLYPH_WIDTH = BAR_STEP * USAGE_BARS - (BAR_STEP - BAR_WIDTH);
const TONE_INK: Record<UsageTone, string> = { fine: "text-bui-muted", near: "text-bui-warning", out: "text-bui-danger" };
const TONE_TRACK: Record<UsageTone, string> = { fine: "bg-bui-muted", near: "bg-bui-orange", out: "bg-bui-red" };

/** Four rising bars on whole pixels, filled for the usage left; at the limit every bar is empty and struck through. */
export function UsageGlyph({ limit, className }: { limit: EngineLimit; className?: string }) {
  const filled = usageBars(limit);
  const tone = usageTone(limit);
  const step = Math.round(TALLEST / 2 / (USAGE_BARS - 1));
  return (
    <svg aria-hidden="true" data-usage-glyph={filled} width={GLYPH_WIDTH} height={GLYPH_HEIGHT} viewBox={`0 0 ${GLYPH_WIDTH} ${GLYPH_HEIGHT}`}
      className={cn("shrink-0", TONE_INK[tone], className)}>
      {Array.from({ length: USAGE_BARS }, (_, index) => {
        const height = TALLEST - (USAGE_BARS - 1 - index) * step;
        return <rect key={index} x={index * BAR_STEP} y={TALLEST - height} width={BAR_WIDTH} height={height} fill="currentColor" opacity={index < filled ? 1 : 0.3} />;
      })}
      {tone === "out" && <path d={`M0.75 ${TALLEST - 0.75}L${GLYPH_WIDTH - 0.75} 0.75`} stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />}
    </svg>
  );
}

const RING = 14;
const RING_STROKE = 2;
const RING_RADIUS = (RING - RING_STROKE) / 2;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const RING_INK: Record<UsageTone, string> = { fine: "text-bui-success", near: "text-bui-warning", out: "text-bui-danger" };

/** A ring drawn clockwise from the top for the usage left; at the limit it is empty and struck through. */
export function UsageRing({ limit, className }: { limit: EngineLimit; className?: string }) {
  const tone = usageTone(limit);
  const left = tone === "out" ? 0 : Math.max(0, 100 - (limit.usedPercent ?? 0));
  const middle = RING / 2;
  return (
    <svg aria-hidden="true" data-usage-ring={tone} width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`} className={cn("shrink-0", RING_INK[tone], className)}>
      <circle cx={middle} cy={middle} r={RING_RADIUS} fill="none" stroke="currentColor" strokeWidth={RING_STROKE} opacity={0.3} />
      {left > 0 && <circle cx={middle} cy={middle} r={RING_RADIUS} fill="none" stroke="currentColor" strokeWidth={RING_STROKE} strokeLinecap="round"
        strokeDasharray={`${(RING_LENGTH * left) / 100} ${RING_LENGTH}`} transform={`rotate(-90 ${middle} ${middle})`} />}
      {tone === "out" && <path d={`M3 ${RING - 3}L${RING - 3} 3`} stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />}
    </svg>
  );
}

/** When the usage was last read, each window's share left with its reset and a track filled by what is left; at the limit,
 * how it clears and a fresh check. */
export function UsageRows({ limit }: { limit: EngineLimit }) {
  const [checking, setChecking] = useState(false);
  const { dispatch } = useStore();
  const now = Date.now();
  const checkedAt = limitsCheckedAt();
  return (
    <div data-usage-rows className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-[13px] font-semibold leading-[18px] text-bui-ink">{t("limits.cardTitle", { engine: limit.name })}</span>
        {checkedAt > 0 && <span data-usage-checked className="shrink-0 text-[12px] leading-4 text-bui-muted">{t("limits.checked", { when: threadUpdatedLabel(checkedAt, now) })}</span>}
      </div>
      {usageRows(limit).map((row, index) => (
        <div key={`${row.meter ?? ""}:${row.window}:${index}`} data-usage-row={row.window} className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px] leading-4">
            <span className="shrink-0 text-bui-muted">{windowLabel(row.window, row.meter ?? limit.meter)}</span>
            <span className={cn("ms-auto min-w-0 text-end tabular-nums", row.tone === "fine" ? "text-bui-ink" : TONE_INK[row.tone])}>
              <span className="font-medium">{row.tone === "out" ? t("limits.windowAtLimit") : t("planUsage.left", { remaining: row.left })}</span>
              {row.resetsAt !== null && row.resetsAt > now && ` · ${t("limits.resets", { time: resetTime(row.resetsAt, now) })}`}
            </span>
          </div>
          <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-bui-pressed">
            <div data-usage-track className={cn("h-full rounded-full", TONE_TRACK[row.tone])} style={{ width: `${row.left}%` }} />
          </div>
        </div>
      ))}
      {limit.blocked && (
        <div className="flex items-start justify-between gap-3 border-t border-bui-line pt-2.5 text-[12px] leading-4">
          <p className="min-w-0 text-bui-muted">{t("limits.clearsOnReply", { engine: limit.name })}</p>
          <span className="flex shrink-0 flex-col items-end gap-1.5">
            <BuiButton variant="text" data-usage-check disabled={checking} aria-busy={checking}
              onClick={() => { setChecking(true); void loadLimits(true).finally(() => setChecking(false)); }}>
              {t("common.checkAgain")}
            </BuiButton>
            {limit.held && <BuiButton variant="text" data-usage-release disabled={checking} aria-busy={checking}
              onClick={() => {
                setChecking(true);
                void releaseLimit(limit.engine)
                  .catch((cause) => dispatch({ type: "error", message: cause instanceof Error ? cause.message : String(cause) }))
                  .finally(() => setChecking(false));
              }}>
              {t("limits.tryAgainNow")}
            </BuiButton>}
          </span>
        </div>
      )}
    </div>
  );
}

/** One AI's rows, the bot's own to begin with. When another connected AI reports usage too, a ring for each sits above
 * the rows, and pressing a ring shows that AI's rows. */
function UsageOverview({ engine }: { engine: string | undefined }) {
  const limits = useEngineLimits().filter(reportsUsage);
  const [picked, setPicked] = useState<string>();
  const shown = limits.find((limit) => limit.engine === picked) ?? limits.find((limit) => limit.engine === engine);
  const now = Date.now();
  return (
    <div className="flex flex-col gap-2.5">
      {limits.some((limit) => limit.engine !== engine) && (
        <SegmentedControl roleMode="buttons" data-usage-rings="" label={t("limits.title")}
          className="bui-engine-limits bui-scroll" value={shown?.engine} onChange={setPicked}
          options={limits.map(limit => ({
            value: limit.engine,
            label: <><UsageRing limit={limit} /><span className="max-w-28 truncate">{limit.name}</span></>,
            dataAttributes: { "data-usage-engine": limit.engine, "aria-label": limitLine(limit, now, ", "), "data-bui-hint": limitLine(limit, now) },
          }))} />
      )}
      {shown && <UsageRows limit={shown} />}
    </div>
  );
}

/** The usage left as bars inside the model button, with every window in a card on hover. `compact` hides the bars in
 * the narrow chat header while there is plenty left. The words are in the button's name for screen readers, and the
 * same rows open at the top of the model menu for keyboard and touch. */
export function UsageBars({ engine, model, compact = false, hover = true, className }: { engine: string | undefined; model?: string; compact?: boolean; hover?: boolean; className?: string }) {
  const limit = useEngineUsage(engine, model);
  if (!limit) return null;
  const tone = usageTone(limit);
  return (
    <BuiHoverPopover
      title=""
      data-usage-bars={tone}
      data-usage-warn={tone === "fine" ? undefined : ""}
      className={cn("flex shrink-0 items-center", className)}
      disabled={!hover}
      label={limit.name}
      content={<div data-usage-card><UsageOverview engine={limit.engine} /></div>}
    >
      <UsageGlyph limit={limit} className={compact && tone === "fine" ? "@max-4xl/chathead:hidden" : undefined} />
      <span className="sr-only">{limitLine(limit, Date.now(), ", ")}</span>
    </BuiHoverPopover>
  );
}

/** Widens the narrow header's square model button to fit the bars while they warn. */
export const USAGE_WARN_WIDENS = "@max-4xl/chathead:has-[[data-usage-warn]]:w-auto @max-4xl/chathead:has-[[data-usage-warn]]:gap-1.5 @max-4xl/chathead:has-[[data-usage-warn]]:px-2";

/** The rows at the top of the open model menu, with a ring for every connected AI that reports usage. */
export function UsageMenuRows({ engine }: { engine: string | undefined }) {
  if (!useEngineLimits().some(reportsUsage)) return null;
  return <div data-usage-menu className="bui-scroll max-h-[min(40dvh,260px)] shrink-0 overflow-y-auto overscroll-contain border-b border-dashed border-bui-line px-4 py-3"><UsageOverview engine={engine} /></div>;
}

/** A phone's header has no model button: near or at the limit, the bars stand alone and open the bot's model. */
export function UsageAlert({ engine, model }: { engine: string | undefined; model?: string }) {
  const { dispatch } = useStore();
  const limit = useEngineUsage(engine, model);
  if (!limit || usageTone(limit) === "fine") return null;
  const line = limitLine(limit, Date.now(), ", ");
  return (
    <BuiButton variant="ghost" size="sm" data-usage-alert aria-label={line} data-bui-hint={line} onClick={() => openBotSettings(dispatch, "model")}
      className="shrink-0" icon={<UsageGlyph limit={limit} />} />
  );
}
