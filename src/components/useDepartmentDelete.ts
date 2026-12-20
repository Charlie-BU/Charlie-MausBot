import { useRef, useState, type Dispatch } from "react";
import { t } from "@/lib/i18n";
import { api, type Action } from "@/state/store";

export function useDepartmentDelete(dispatch: Dispatch<Action>, onDeleted?: () => void) {
  const [section, setSection] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const running = useRef(false);

  const request = (name: string) => {
    if (running.current) return;
    setError(null);
    setSection(name);
  };
  const confirm = async () => {
    if (!section || running.current) return;
    running.current = true;
    setPending(true);
    setError(null);
    try {
      const { sections } = await api(`/api/sidebar-sections?section=${encodeURIComponent(section)}`, { method: "DELETE" });
      onDeleted?.();
      dispatch({ type: "sectionDeleted", section, sections });
      setSection(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      running.current = false;
      setPending(false);
    }
  };
  return {
    request,
    dialog: {
      open: section !== null,
      title: t("team.deleteTitle", { name: section ?? "" }),
      confirmLabel: t("team.delete"),
      pending,
      error,
      onCancel: () => { if (!running.current) setSection(null); },
      onConfirm: confirm,
    },
  };
}
