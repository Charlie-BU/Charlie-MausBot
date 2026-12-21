import { AlertTriangle, Loader2, Server, Trash2 } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { Card } from "./SettingsPrimitives";
import { KeysLink } from "./keys/KeysLink";
import {
  computerStateLabel,
  vpsComputerInventoryStateKind,
  vpsComputerShortId,
  type VpsComputerInventoryInstance,
} from "./LocalComputerSection";

/** Settings' list of OpenMaus-managed VPS computers, across every server in play. */
export function VpsComputersCard({
  instances,
  configured,
  aliases,
  loading,
  removingName,
  error,
  unavailableReason,
  onRefresh,
  onRemove,
}: {
  instances: VpsComputerInventoryInstance[];
  configured: boolean | null;
  aliases: string[];
  loading: boolean;
  removingName: string | null;
  error: string | null;
  unavailableReason: string | null;
  onRefresh: () => void;
  onRemove: (instance: VpsComputerInventoryInstance) => void;
}) {
  return (
    <Card
      title={t("vm.vps.title")}
      subtitle={t("vm.vps.subtitle")}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="text-[12px] text-bui-muted">
          {configured === true
            ? t("vm.vps.sshHost", { alias: aliases.join(", ") || t("vm.vps.configuredFallback") })
            : configured === false
              ? <>{t("vm.vps.needsAlias")} <KeysLink id="vps" /></>
              : t("vm.vps.refreshHint")}
        </div>
        <BuiButton
          variant="ghost"
          size="sm"
          onClick={onRefresh}
          disabled={loading || removingName !== null}
          aria-label={t("vm.vps.refreshAria")}
          className="shrink-0"
        >
          {t("vm.refresh")}
        </BuiButton>
      </div>

      {error && <div role="alert" className="mt-2 text-[12px] leading-4 text-bui-danger">{error}</div>}

      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {loading
          ? t("vm.vps.checking")
          : unavailableReason
            ? t("vm.vps.unavailable", { reason: unavailableReason })
            : configured === false
              ? t("vm.vps.notConfigured")
              : instances.length === 1
                ? t("vm.vps.foundOne")
                : t("vm.vps.foundMany", { count: instances.length })}
      </p>

      {!(configured === false && !loading && !unavailableReason) && <div
        aria-busy={loading || removingName !== null}
        className="mt-3 overflow-hidden rounded-bui-card border border-bui-line"
      >
        {unavailableReason && instances.length > 0 && (
          <div className="flex items-center gap-2 border-b border-bui-soft px-3 py-2 text-[12px] text-bui-muted">
            <AlertTriangle size={14} className="shrink-0 text-bui-warning" /> {unavailableReason}
          </div>
        )}
        {loading && instances.length === 0 ? (
          <div className="flex items-center gap-2 px-3 py-4 text-[13px] text-bui-muted">
            <Loader2 size={13} className="animate-spin" /> {t("vm.vps.checkingList")}
          </div>
        ) : unavailableReason && instances.length === 0 ? (
          <div className="flex items-center gap-2 px-3 py-4 text-[13px] text-bui-muted">
            <AlertTriangle size={14} className="shrink-0 text-bui-warning" /> {unavailableReason}
          </div>
        ) : configured === false ? (
          <div className="flex items-center gap-2 px-3 py-4 text-[13px] text-bui-muted">
            <Server size={14} className="shrink-0" /> {t("vm.vps.notConfigured")}
          </div>
        ) : instances.length === 0 ? (
          <div className="px-3 py-4 text-[13px] text-bui-muted">{t("vm.vps.noneFound")}</div>
        ) : instances.map((instance, index) => {
          const kind = vpsComputerInventoryStateKind(instance);
          const state = computerStateLabel(kind);
          const removing = removingName === instance.name;
          const shortId = vpsComputerShortId(instance.name);
          return (
            <div
              key={`${instance.vpsAlias ?? ""}:${instance.name}`}
              className={cn(
                "flex items-start justify-between gap-3 px-3 py-3",
                index > 0 && "border-t border-bui-soft",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-[14px] font-medium text-bui-ink">
                    {instance.orphaned ? t("vm.vps.orphan", { id: shortId }) : instance.ownerName}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px]",
                      instance.inUse || kind === "running"
                        ? "bg-bui-green-tint text-bui-success"
                        : kind === "stopped" || kind === "paused"
                          ? "bg-bui-inset text-bui-muted"
                          : "bg-bui-orange-tint text-bui-warning",
                    )}
                  >
                    {state}
                  </span>
                  {aliases.length > 1 && (
                    <span className="rounded-full bg-bui-inset px-2 py-0.5 font-mono text-[11px] text-bui-muted">
                      {instance.vpsAlias}
                    </span>
                  )}
                </div>
                <div className="mt-1 text-[12px] text-bui-muted">
                  {instance.orphaned ? t("vm.owner.gone") : t("vm.owner.owned")}
                </div>
                {instance.inUse && (
                  <div className="mt-1 text-[12px] text-bui-muted">{t("vm.vps.stopFirst")}</div>
                )}
              </div>
              <BuiButton
                size="xs"
                danger
                loading={removing}
                onClick={() => onRemove(instance)}
                disabled={loading || instance.inUse || removingName !== null}
                aria-busy={removing || undefined}
                title={t("vm.vps.removeTitle")}
                className="shrink-0"
              >
                {!removing && <Trash2 size={12} />}
                {t("vm.vps.remove")}
              </BuiButton>
            </div>
          );
        })}
      </div>}
    </Card>
  );
}
