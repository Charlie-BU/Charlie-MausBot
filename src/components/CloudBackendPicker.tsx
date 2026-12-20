import type { CloudBackend } from "../../shared/wire";
import { SegmentedControl } from "@/beautiful";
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
      <SegmentedControl<CloudBackend> roleMode="buttons" label={compact ? t("botAccess.cloud.provider") : t("botAccess.cloud.backend")}
        className="bui-segments-fill mt-2" value={value} onChange={onChange}
        options={[
          { value: "box", label: t("botAccess.cloud.boat") },
          { value: "vps", label: t("botAccess.cloud.selfHostedVps") },
        ]} />
    </div>
  );
}
