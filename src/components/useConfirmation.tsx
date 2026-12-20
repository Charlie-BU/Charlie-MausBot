import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ConfirmDialog, type ConfirmDialogProps } from "./ConfirmDialog";

type Question = Pick<ConfirmDialogProps, "title" | "body" | "confirmLabel" | "tone" | "icon" | "layer">;

export function useConfirmation() {
  const pending = useRef<((confirmed: boolean) => void) | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => () => {
    pending.current?.(false);
    pending.current = null;
  }, []);

  const ask = useCallback((next: Question) => new Promise<boolean>(resolve => {
    if (pending.current) return resolve(false);
    pending.current = resolve;
    setQuestion(next);
    setOpen(true);
  }), []);

  const answer = (confirmed: boolean) => {
    const settle = pending.current;
    if (!settle) return;
    pending.current = null;
    setOpen(false);
    settle(confirmed);
  };
  const confirmation = question && <ConfirmDialog {...question} open={open}
    onCancel={() => answer(false)} onConfirm={() => answer(true)} />;
  return { ask, confirmation };
}
