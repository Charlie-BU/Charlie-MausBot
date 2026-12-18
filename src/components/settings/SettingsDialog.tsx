import { useContext, type ReactNode } from "react";
import { X } from "lucide-react";
import { BuiModal, IconClose } from "@/beautiful";
import { t } from "@/lib/i18n";
import { Layer } from "../Layer";
import { useOverlayPhase } from "../ModalPresence";
import { SettingsLook } from "../SettingsPrimitives";

export function DialogTitle({ title, onClose }: { title: string; onClose: () => void }) {
  if (useContext(SettingsLook)) {
    return (
      <div className="bui-dialog-header" data-dialog-title="">
        <div className="bui-dialog-title">{title}</div>
        <button type="button" onClick={onClose} aria-label={t("common.close")} className="bui-dialog-close">
          <IconClose size={16} />
        </button>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-3" data-dialog-title="">
      <div className="min-w-0 flex-1 text-[16px] font-semibold text-ink">{title}</div>
      <button
        type="button"
        onClick={onClose}
        aria-label={t("common.close")}
        className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-ink-secondary interaction:bg-raised/50 hover:text-ink"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export function SettingsDialog({
  open = true,
  title,
  onClose,
  children,
  footer,
  label,
  width = "min(460px, 92vw)",
}: {
  open?: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  label?: string;
  width?: string | number;
}) {
  const phase = useOverlayPhase();
  const effectiveOpen = open && phase !== "out";
  return (
    <Layer modal={effectiveOpen}>
      <BuiModal
        open={effectiveOpen}
        title={title}
        ariaLabel={label}
        closeLabel={t("common.close")}
        onClose={onClose}
        footer={footer}
        width={width}
      >
        <div className="flex flex-col gap-3">{children}</div>
      </BuiModal>
    </Layer>
  );
}
