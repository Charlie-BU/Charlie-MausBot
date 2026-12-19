import { ConfirmDialog } from "./ConfirmDialog";
import { AlertTriangle } from "lucide-react";
import { t } from "@/lib/i18n";

export function LocalComputerAutoWarning({
  open,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return <ConfirmDialog open={open} tone="neutral" title={t("permissions.localAuto.title")}
    icon={<AlertTriangle size={17} aria-hidden className="text-bui-warning" />}
    body={t("permissions.localAuto.body")} confirmLabel={t("common.ok")} onCancel={onCancel} onConfirm={onConfirm} />;
}
