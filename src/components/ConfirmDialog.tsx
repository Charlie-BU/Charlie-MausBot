import { useId, type ReactNode, type RefObject } from "react";
import { AlertTriangle } from "lucide-react";
import { BuiButton, BuiModal } from "@/beautiful";
import { t } from "@/lib/i18n";
import { Layer } from "./Layer";
import { useOverlayPhase } from "./ModalPresence";

export type ConfirmTone = "danger" | "neutral";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  /** The way out, "Cancel" unless given. */
  cancelLabel?: string;
  tone?: ConfirmTone;
  icon?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
  /** A gentler way to the same end, offered beside the confirm button ("Archive instead"). */
  alternative?: { label: string; onClick: () => void };
  pending?: boolean;
  error?: string | null;
  /** The confirm button waits for a choice the body asks for. */
  confirmDisabled?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
  /** Where it sits among open dialogs, when another one above the usual layer asked it. */
  layer?: string;
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  const phase = useOverlayPhase();
  const open = props.open && phase !== "out";
  return <Layer modal={open}><ConfirmDialogCard {...props} open={open} /></Layer>;
}

export function ConfirmDialogCard({
  open, title, body, cancelLabel = t("common.cancel"), confirmLabel, tone = "danger",
  icon, pending = false, error, confirmDisabled, alternative, onCancel, onConfirm, returnFocusRef, layer,
}: ConfirmDialogProps) {
  const bodyId = useId();
  const danger = tone === "danger";
  return (
    <BuiModal
      open={open}
      backdropLayer={layer}
      role="alertdialog"
      layout="confirm"
      title={<>{icon ?? (danger && <AlertTriangle aria-hidden className="bui-confirm-alert" size={17} />)}{title}</>}
      describedBy={bodyId}
      busy={pending}
      closable={false}
      maskClosable={!pending}
      escToExit={!pending}
      returnFocusRef={returnFocusRef}
      onClose={onCancel}
      footer={<>
        <BuiButton data-autofocus="" disabled={pending} onClick={onCancel}>{cancelLabel}</BuiButton>
        {alternative && <BuiButton data-confirm-alternative="" disabled={pending} onClick={alternative.onClick}>{alternative.label}</BuiButton>}
        <BuiButton variant="primary" danger={danger} loading={pending} disabled={confirmDisabled} onClick={onConfirm}>{confirmLabel}</BuiButton>
      </>}
    >
      <div id={bodyId} className="bui-confirm-copy">{body}</div>
      {error && <p role="alert" className="mt-2 text-[13px] text-bui-danger wrap-anywhere">{error}</p>}
    </BuiModal>
  );
}
