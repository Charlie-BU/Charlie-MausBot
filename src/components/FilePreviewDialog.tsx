import { BuiModal } from "@/beautiful";
import { useRef, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { useDismissMotion } from "./MenuMotion";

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
