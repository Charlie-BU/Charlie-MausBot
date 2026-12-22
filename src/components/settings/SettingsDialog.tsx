import type { ReactNode } from "react";
import { BuiModal, type BuiModalProps } from "@/beautiful";
import { t } from "@/lib/i18n";
import { Layer } from "../Layer";
import { useOverlayPhase } from "../ModalPresence";

export function SettingsDialog({
  open = true,
  title,
  onClose,
  children,
  footer,
  label,
  width = "min(460px, 92vw)",
  dataAttributes,
  backdropProps,
}: {
  open?: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  label?: string;
  width?: string | number;
  dataAttributes?: BuiModalProps["dataAttributes"];
  backdropProps?: BuiModalProps["backdropProps"];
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
        dataAttributes={dataAttributes}
        backdropProps={backdropProps}
      >
        <div className="flex flex-col gap-3">{children}</div>
      </BuiModal>
    </Layer>
  );
}
