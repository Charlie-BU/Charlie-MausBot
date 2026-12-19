import { BuiDialogBody, BuiDialogHeader, useBuiScope } from "@/beautiful";
import { useDialogResize } from "@/hooks/use-dialog-resize";
import { useLayoutEffect, useId, useRef, type ReactNode } from "react";
import { overlayPortal as createPortal } from "@/components/ModalPresence";
import { useDismissMotion } from "./MenuMotion";
import { t } from "@/lib/i18n";

/** The native modal supplies focus containment, Escape, an inert background and focus restoration. */
export function FilePreviewDialog({ title, closeLabel = t("common.close"), onClose, children, returnFocus }: { title: string; closeLabel?: string; onClose: () => void; children: ReactNode; returnFocus: HTMLElement | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const scope = useBuiScope("fading-dialog bui-file-preview");
  const motion = useDismissMotion(onClose);
  useLayoutEffect(() => {
    if (!motion.open) return;
    const dialog = ref.current!;
    const active = document.activeElement;
    if (!returnFocus && active instanceof HTMLElement && !dialog.contains(active)) active.blur();
    dialog.showModal();
    return () => { dialog.close(); if (returnFocus?.isConnected) returnFocus.focus(); };
  }, [motion.open, returnFocus]);
  useDialogResize(ref, motion.open);
  if (!motion.shown) return null;
  return createPortal(
    <dialog ref={ref} inert={!motion.open} aria-labelledby={id} onCancel={(event) => { event.preventDefault(); motion.dismiss(); }}
      onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}
      {...scope}>
      <BuiDialogHeader id={id} title={<span title={title}>{title}</span>} closeLabel={closeLabel} onClose={motion.dismiss} />
      <BuiDialogBody>{children}</BuiDialogBody>
    </dialog>, document.body,
  );
}
