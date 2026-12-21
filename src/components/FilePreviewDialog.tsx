import { BuiModal } from "@/beautiful";
import { keyboardFocusTarget } from "@/lib/keyboard-focus-target";
import { useRef, useState, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { useDismissMotion } from "./MenuMotion";

/** A native dialog gives focus back before its exit animation ends. Reopening then needs a new instance. */
export function useFilePreviewDialog() {
  const [request, setRequest] = useState<{ id: number; returnFocus: HTMLElement | null } | null>(null);
  function show() {
    const returnFocus = keyboardFocusTarget();
    setRequest(previous => ({ id: (previous?.id ?? 0) + 1, returnFocus }));
  }
  return { request, show, close: () => setRequest(null) };
}

export function FilePreviewDialog({ title, closeLabel = t("common.close"), onClose, children, returnFocus }: { title: string; closeLabel?: string; onClose: () => void; children: ReactNode; returnFocus: HTMLElement | null }) {
  const returnFocusRef = useRef(returnFocus);
  const motion = useDismissMotion(onClose);
  return (
    <BuiModal topLayer keepMounted={motion.shown} open={motion.open} onClose={motion.dismiss} returnFocusRef={returnFocusRef}
      className="bui-file-preview" closeLabel={closeLabel} maskClosable={false} animateResize
      title={<span title={title}>{title}</span>}>
      {children}
    </BuiModal>
  );
}
