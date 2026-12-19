import { BuiAction, BuiButton } from "@/beautiful";
import { useState } from "react";
import { Check, Copy, Download, Loader2, RefreshCw, X } from "lucide-react";

import { t } from "@/lib/i18n";
import { useCopyFeedback } from "@/lib/copy-text";
import { api, useStore, type InstanceInfo } from "@/state/store";

const UPDATE_COMMAND = "claude update";

type Phase =
  | { kind: "ask" }
  | { kind: "updating" }
  | { kind: "updated"; version: string }
  | { kind: "manual" }
  | { kind: "failed"; error: string };

export function ClaudeUpdatePrompt({
  instance,
  onRetry,
}: {
  instance: InstanceInfo;
  onRetry?: () => void;
}) {
  const { refreshInstances } = useStore();
  const [phase, setPhase] = useState<Phase>({ kind: "ask" });
  const { state: copyState, copy: copyCommand } = useCopyFeedback(UPDATE_COMMAND);
  const copyLabel = t(copyState === "failed" ? "common.copyFailed" : "chat.claudeUpdate.copy");

  const update = () => {
    if (phase.kind === "updating") return;
    setPhase({ kind: "updating" });
    api<{ version: string }>(`/api/instances/${encodeURIComponent(instance.instanceId)}/claude-update`, {
      method: "POST",
      body: JSON.stringify({}),
    })
      .then(async ({ version }) => {
        setPhase({ kind: "updated", version });
        await Promise.resolve(refreshInstances()).catch(() => {});
      })
      .catch((error: unknown) =>
        setPhase({ kind: "failed", error: error instanceof Error ? error.message : String(error) }),
      );
  };

  const retry = onRetry && (
    <BuiButton size="sm"
      onClick={onRetry}
    >
      <RefreshCw size={12} aria-hidden="true" /> {t("chat.retry")}
    </BuiButton>
  );

  return (
    <div className="mt-2 rounded-bui-control border border-bui-line bg-bui-surface/60 px-3 py-2.5 text-[13px] text-bui-ink" role="group" aria-label={t("chat.claudeUpdate.aria")}>
      {phase.kind === "ask" && (
        <>
          <p className="leading-relaxed">{t("chat.claudeUpdate.offer")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <BuiButton variant="primary" size="sm"
              onClick={update}
            >
              <Download size={12} aria-hidden="true" /> {t("chat.claudeUpdate.doIt")}
            </BuiButton>
            <BuiButton size="sm"
              onClick={() => setPhase({ kind: "manual" })}
            >
              {t("chat.claudeUpdate.myself")}
            </BuiButton>
          </div>
        </>
      )}
      {phase.kind === "updating" && (
        <p className="flex items-center gap-2 text-bui-muted" aria-live="polite">
          <Loader2 size={13} className="animate-spin" aria-hidden="true" /> {t("chat.claudeUpdate.updating")}
        </p>
      )}
      {phase.kind === "updated" && (
        <>
          <p className="flex items-center gap-1.5 text-bui-success" aria-live="polite">
            <Check size={13} aria-hidden="true" /> {t("engines.claudeUpdated", { version: phase.version })}
          </p>
          {retry && <div className="mt-2">{retry}</div>}
        </>
      )}
      {(phase.kind === "manual" || phase.kind === "failed") && (
        <>
          {phase.kind === "failed" && <p className="mb-1.5 break-words text-bui-danger">{phase.error}</p>}
          <p className="leading-relaxed text-bui-muted">{t("chat.claudeUpdate.manual")}</p>
          <div className="mt-1.5 flex items-center gap-1 rounded-bui-chip bg-bui-inset/60 px-2 py-1 font-mono text-[12px]">
            <span className="flex-1 select-all">{UPDATE_COMMAND}</span>
            <BuiAction kind="icon"
              onClick={copyCommand}
              aria-label={copyLabel}
              title={copyLabel}
            >
              {copyState === "copied" ? <Check size={13} className="text-bui-success" /> : copyState === "failed" ? <X size={13} className="text-bui-danger" /> : <Copy size={13} />}
            </BuiAction>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {retry}
            {phase.kind === "failed" && (
              <BuiButton size="sm"
                onClick={update}
              >
                {t("chat.claudeUpdate.tryAgain")}
              </BuiButton>
            )}
          </div>
        </>
      )}
    </div>
  );
}
