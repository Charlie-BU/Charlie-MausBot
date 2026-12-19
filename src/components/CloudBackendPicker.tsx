import type { CloudBackend } from "../../shared/wire";
import { BuiAction } from "@/beautiful";
import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";

export function CloudBackendPicker({
  value,
  compact = false,
  onChange,
}: {
  value: CloudBackend;
  compact?: boolean;
  onChange: (backend: CloudBackend) => void;
}) {
  const { state } = useStore();
  if (state.config?.cloudHome) return null;
  return (
    <div className="mt-3 rounded-bui-control bg-bui-inset p-3">
      <div className="text-[12px] font-medium text-bui-ink">{compact ? t("botAccess.cloud.provider") : t("botAccess.cloud.backend")}</div>
      <div className="mt-0.5 text-[12px] text-bui-muted">
        {compact
          ? value === "vps" ? t("botAccess.cloud.vpsDescription") : t("botAccess.cloud.hostedDescription")
          : value === "vps"
          ? t("botAccess.cloud.vpsAutoDescription")
          : t("botAccess.cloud.hostedBackendDescription")}
      </div>
      <div className="mt-2 flex gap-0.5 rounded-bui-control bg-bui-canvas p-1">
        {(["box", "vps"] as const).map((backend) => (
          <BuiAction kind="tab" aria-pressed={backend === value}
            key={backend}
            onClick={() => onChange(backend)}
            className="min-w-0 flex-1 px-1 text-center [overflow-wrap:anywhere]"
          >
            {backend === "vps" ? t("botAccess.cloud.selfHostedVps") : t("botAccess.cloud.boat")}
          </BuiAction>
        ))}
      </div>
    </div>
  );
}
