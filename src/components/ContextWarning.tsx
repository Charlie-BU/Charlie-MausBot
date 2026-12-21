import { useState } from "react";
import { Gauge } from "lucide-react";

import { BuiButton } from "@/beautiful";
import { cn } from "@/lib/cn";
import { CONTEXT_WARNING_PERCENT, roomContextWarnings, threadContextWarning } from "@/lib/context-warning";
import { t } from "@/lib/i18n";
import { formatTokens } from "@/lib/usage";
import { api, useStore, type Bot, type Group, type Message } from "@/state/store";

const pill = "flex items-center gap-1.5 rounded-full border border-bui-orange/40 bg-bui-orange-tint px-2.5 py-1 text-[13px] text-bui-ink";
const calmPill = "flex items-center gap-1.5 rounded-full border border-bui-line bg-bui-elevated px-2.5 py-1 text-[13px] text-bui-muted";
const action = "h-auto rounded-full px-1.5 py-0 font-medium text-bui-link hover:underline";

export function useContextAction() {
  const { dispatch } = useStore();
  const [pending, setPending] = useState(false);
  const run = (path: string, body: unknown) => {
    if (pending) return;
    setPending(true);
    void api(path, { method: "POST", body: JSON.stringify(body) })
      .catch((cause) => dispatch({ type: "error", message: cause instanceof Error ? cause.message : String(cause) }))
      .finally(() => setPending(false));
  };
  return { pending, run };
}

export function ThreadContextWarningView({ name, tokens, window, percent, busy, pending, onCompact }: {
  name: string; tokens: number; window?: number; percent?: number; busy: boolean; pending: boolean; onCompact: () => void;
}) {
  const danger = percent !== undefined && percent >= CONTEXT_WARNING_PERCENT;
  const reading = window !== undefined && percent !== undefined
    ? t("chat.usage.contextOfWindow", { tokens: formatTokens(tokens), percent: String(percent), window: formatTokens(window) })
    : t("chat.usage.context", { tokens: formatTokens(tokens) });
  return (
    <span role="status" data-testid="context-warning" className={danger ? pill : calmPill}
      title={percent === undefined ? undefined : t("contextWarning.threadHint", { name, percent })}>
      <Gauge size={13} className={cn("shrink-0", danger ? "text-bui-warning" : "text-bui-faint")} aria-hidden="true" />
      <span className="tabular-nums">{reading}</span>
      <BuiButton variant="link" size="xs" className={action} disabled={busy || pending} onClick={onCompact}
        title={busy ? t("contextWarning.busy") : undefined}>
        {pending ? t("contextWarning.compacting") : t("contextWarning.compactNow")}
      </BuiButton>
    </span>
  );
}

export function ThreadContextWarning({ bot, messages }: { bot: Bot; messages: readonly Message[] }) {
  const usage = bot.tasks?.find((task) => task.threadId === bot.threadId)?.usage;
  const reading = threadContextWarning(usage, messages);
  const { pending, run } = useContextAction();
  if (!reading) return null;
  return (
    <ThreadContextWarningView name={bot.name} tokens={reading.tokens} window={reading.window} percent={reading.percent}
      busy={Boolean(bot.busy)} pending={pending}
      onCompact={() => run(`/api/bots/${bot.id}/compact`, { threadId: bot.threadId })} />
  );
}

export function RoomContextBadge({ tokens }: { tokens: string }) {
  return (
    <span className="absolute -bottom-0.5 -end-0.5 size-2.5 rounded-full border border-bui-page bg-bui-orange"
      role="img" aria-label={t("contextWarning.short", { tokens })} />
  );
}

export function RoomContextWarningsView({ warnings, pendingBotId, onCompact }: {
  warnings: ReturnType<typeof roomContextWarnings>;
  pendingBotId: string | null;
  onCompact: (botId: string) => void;
}) {
  if (!warnings.length) return null;
  return (
    <div className="flex flex-col gap-1" data-testid="room-context-warnings">
      {warnings.map(({ bot, tokens, requested }) => (
        <p key={bot.id} role="status" className={cn(pill, "w-fit")}>
          <Gauge size={13} className="shrink-0 text-bui-warning" aria-hidden="true" />
          <span>{t("contextWarning.room", { name: bot.name, tokens: formatTokens(tokens) })}</span>
          {requested
            ? <span className="text-bui-muted">{t("contextWarning.roomRequested")}</span>
            : <BuiButton variant="link" size="xs" className={action} disabled={pendingBotId === bot.id} onClick={() => onCompact(bot.id)}
              title={t("contextWarning.roomHint")}>
              {pendingBotId === bot.id ? t("contextWarning.compacting") : t("contextWarning.compactNow")}
            </BuiButton>}
        </p>
      ))}
    </div>
  );
}

export function RoomContextWarnings({ group, members }: { group: Group; members: readonly Bot[] }) {
  const warnings = roomContextWarnings(group, members);
  const { pending, run } = useContextAction();
  const [target, setTarget] = useState<string | null>(null);
  if (!warnings.length) return null;
  return (
    <div className="w-full px-5 pb-1">
      <RoomContextWarningsView warnings={warnings} pendingBotId={pending ? target : null} onCompact={(botId) => {
        setTarget(botId);
        run(`/api/groups/${group.id}/members/${botId}/compact`, {});
      }} />
    </div>
  );
}
