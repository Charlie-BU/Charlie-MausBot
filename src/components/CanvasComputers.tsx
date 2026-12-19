import { BuiAction, BuiButton, BuiTextField } from "@/beautiful";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { overlayPortal as createPortal } from "@/components/ModalPresence";
import { ArrowUpRight, Box, ExternalLink, Loader2, Monitor, Plus, RefreshCw, X } from "lucide-react";
import { api, useStore } from "@/state/store";
import type { TeamComputer } from "../../shared/team-computer";
import { ConfirmDialog } from "./ConfirmDialog";
import { Select } from "./Select";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { randomUuid } from "@/lib/random-uuid";

type Inventory = { computers: TeamComputer[]; configured: boolean; problem?: string };

function computerStateLabel(state: string, updating: boolean): string {
  if (updating) return t("canvasComputers.updating");
  const key = ({ idle: "idle", ready: "ready", running: "running", init: "starting", provisioning: "provisioning", provisioned: "starting", cloning: "starting", starting: "starting", sleeping: "sleeping" } as Record<string, string>)[state];
  return key ? t(`canvasComputers.state.${key}` as LocaleKey) : state;
}

/**
 * Owner control: the list is read-only, and every paid lifecycle action is a deliberate button press, never a render
 * effect.
 */
export function CanvasComputers({ open, createRequest, drop, sections, onClose, onDropHandled, onChange }: {
  open: boolean;
  createRequest: number;
  drop: { id: string; section: string } | null;
  sections: Array<{ key: string; name: string }>;
  onClose: () => void;
  onDropHandled: () => void;
  onChange: (computers: TeamComputer[]) => void;
}) {
  const { dispatch } = useStore();
  const [inventory, setInventory] = useState<Inventory | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const requestId = useRef(randomUuid());
  const submittedName = useRef<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const mounted = useRef(true);
  const read = useRef<AbortController | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [assignment, setAssignment] = useState<{ computer: TeamComputer; section: string | null } | null>(null);
  const [viewer, setViewer] = useState<{ id: string; url: string } | null>(null);
  const [heldHere, setHeldHere] = useState<string | null>(null);
  const controlLeaseId = useRef(randomUuid());
  const heldHereRef = useRef<string | null>(null);
  const shelf = useRef<HTMLElement>(null);
  const pointer = useRef<{ id: number; x: number; y: number; moved: boolean; computer: TeamComputer; handle: HTMLElement } | null>(null);
  const highlighted = useRef<HTMLElement | null>(null);
  const [dragging, setDragging] = useState<{ name: string; x: number; y: number; hint: string } | null>(null);
  const clearDrag = useCallback(() => {
    const active = pointer.current;
    pointer.current = null;
    highlighted.current?.removeAttribute("data-computer-dropping");
    highlighted.current = null;
    if (active?.handle.hasPointerCapture(active.id)) active.handle.releasePointerCapture(active.id);
    setDragging(null);
  }, []);
  useEffect(() => {
    if (!open) clearDrag();
    return () => { highlighted.current?.removeAttribute("data-computer-dropping"); };
  }, [open, clearDrag]);
  useEffect(() => { heldHereRef.current = heldHere; }, [heldHere]);
  // A control lease this client took must not outlive the shelf.
  useEffect(() => () => {
    const held = heldHereRef.current;
    if (!held) return;
    void fetch(`/api/team-computers/${encodeURIComponent(held)}/control`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "release", controlLeaseId: controlLeaseId.current }),
      keepalive: true,
    }).catch(() => {});
  }, []);
  const requestAssignment = useCallback((computer: TeamComputer, section: string | null) => {
    if (pending.current || computer.section === section) return;
    if (computer.section !== null && section !== null) {
       setError(t("canvasComputers.unassignBeforeMove", { computer: computer.name, team: computer.section || t("settings.section.general") }));
      return;
    }
    setError("");
    setAssignment({ computer, section });
  }, []);
  const targetAt = (x: number, y: number) => {
    const canvas = shelf.current?.parentElement?.querySelector("[data-team-canvas]");
    const team = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-team-key]");
    return team && canvas?.contains(team) && sections.some((section) => section.key === team.dataset.teamKey) ? team : null;
  };
  const dragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = pointer.current;
    if (!active || event.pointerId !== active.id) return;
    if (event.buttons === 0) { clearDrag(); return; }
    if (!active.moved && Math.hypot(event.clientX - active.x, event.clientY - active.y) < 5) return;
    active.moved = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    const target = targetAt(event.clientX, event.clientY);
    if (highlighted.current !== target) {
      highlighted.current?.removeAttribute("data-computer-dropping");
      target?.setAttribute("data-computer-dropping", "true");
      highlighted.current = target;
    }
    const team = target ? sections.find((section) => section.key === target.dataset.teamKey) : null;
    setDragging({ name: active.computer.name, x: event.clientX, y: event.clientY,
      hint: team ? active.computer.section !== null && active.computer.section !== team.key
        ? t("canvasComputers.unassignBeforeMoving") : t("canvasComputers.assignTo", { team: team.name }) : t("canvasComputers.dropOntoTeam") });
  };
  const dragEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = pointer.current;
    if (!active || active.id !== event.pointerId) return;
    const section = active.moved ? targetAt(event.clientX, event.clientY)?.dataset.teamKey : undefined;
    clearDrag();
    if (section !== undefined) requestAssignment(active.computer, section);
  };

  // `background`: the 20-second poll, which never wakes a Cloud home that went to sleep.
  const refresh = useCallback(async (background = false) => {
    read.current?.abort();
    const controller = new AbortController();
    read.current = controller;
    setLoading(true);
    try {
      const value: Inventory = await api("/api/team-computers", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]), background });
      if (controller.signal.aborted || !mounted.current) return;
      setInventory(value);
      setReadError("");
      onChangeRef.current(value.computers);
    } catch (cause) {
      if (!controller.signal.aborted && mounted.current) setReadError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (!controller.signal.aborted && mounted.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => { mounted.current = false; read.current?.abort(); };
  }, [refresh]);
  useEffect(() => {
    if (!open) return;
    void refresh();
    const timer = window.setInterval(() => { if (!pending.current && document.visibilityState === "visible") void refresh(true); }, 20_000);
    return () => window.clearInterval(timer);
  }, [open, refresh]);
  useEffect(() => { if (createRequest > 0) setCreating(true); }, [createRequest]);
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, [open]);
  useEffect(() => { if (open && creating) nameInput.current?.focus(); }, [open, creating]);
  useEffect(() => {
    if (!drop) return;
    const computer = inventory?.computers.find((item) => item.id === drop.id);
    if (computer) requestAssignment(computer, drop.section);
    onDropHandled();
  }, [drop, inventory, onDropHandled, requestAssignment]);

  const mutate = async (key: string, action: () => Promise<unknown>, success?: (value: any) => void, failure?: () => void) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(key);
    setError("");
    read.current?.abort();
    try {
      const value = await action();
      if (mounted.current) success?.(value);
    } catch (cause) {
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : String(cause));
        failure?.();
      }
    } finally {
      pending.current = false;
      if (mounted.current) { setBusy(null); await refresh(); }
    }
  };
  const cancelAssignment = useCallback(() => setAssignment(null), []);
  const post = (id: string, action: string, body = {}) => api(`/api/team-computers/${encodeURIComponent(id)}/${action}`, { method: "POST", body: JSON.stringify(body) });
  const settings = () => { onClose(); dispatch({ type: "toggleAppSettings", open: true, section: "computer" }); };

  return <>
    {open && <aside ref={shelf} aria-label={t("canvasComputers.title")} onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing && !event.defaultPrevented && !assignment) { event.stopPropagation(); if (pointer.current) clearDrag(); else onClose(); } }} className="flex w-[320px] max-w-[90vw] shrink-0 flex-col border-s border-dashed border-bui-line bg-bui-surface max-sm:absolute max-sm:inset-y-0 max-sm:right-0 max-sm:z-30 max-sm:shadow-bui-overlay">
      <header className="flex items-center gap-2 border-b border-bui-soft px-4 py-3">
        <Monitor size={16} className="text-bui-muted" /><h2 className="flex-1 text-[15px] font-semibold">{t("canvasComputers.title")}</h2>
        <BuiAction kind="icon" aria-label={t("canvasComputers.refresh")} disabled={loading || busy !== null} onClick={() => { setError(""); void refresh(); }}><RefreshCw size={14} className={loading ? "animate-spin" : ""} /></BuiAction>
        <BuiAction kind="icon" ref={closeButton} aria-label={t("canvasComputers.close")} onClick={onClose}><X size={15} /></BuiAction>
      </header>
      <div className="bui-scroll min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <p className="text-[13px] leading-relaxed text-bui-muted">{t("canvasComputers.hint")}</p>
        {(error || readError || inventory?.problem) && <p role="alert" className="rounded-bui-control bg-bui-red-tint p-3 text-[12px] text-bui-danger">{error || readError || inventory?.problem}</p>}
        {inventory && !inventory.configured && <div className="rounded-bui-card border border-bui-line p-3 text-[12px]">
          <p className="mb-3 text-[13px] text-bui-muted">{t("canvasComputers.connectBoatHint")}</p>
          <BuiButton size="sm" onClick={settings}>{t("canvasComputers.connectBoat")}</BuiButton>
        </div>}
        {creating ? <form className="space-y-3 rounded-bui-card border border-bui-line bg-bui-surface p-3" onSubmit={(event) => {
          event.preventDefault();
          const value = submittedName.current ?? name.trim();
          if (!value || !inventory?.configured) return;
          submittedName.current = value;
          void mutate("create", () => api("/api/team-computers", { method: "POST", body: JSON.stringify({ name: value, requestId: requestId.current, acknowledgeCost: true }) }), () => {
            setName(""); setCreating(false); requestId.current = randomUuid(); submittedName.current = null;
          }, () => {
            submittedName.current = null;
          });
        }}>
          <label className="block text-[12px] font-medium" htmlFor="canvas-computer-name">{t("canvasComputers.newCloud")}</label>
          <BuiTextField ref={nameInput} id="canvas-computer-name" className="w-full" value={name} maxLength={60} placeholder={t("canvasComputers.namePlaceholder")} disabled={busy !== null || submittedName.current !== null} onChange={(event) => setName(event.target.value)} />
          <p className="text-[11px] leading-relaxed text-bui-muted">{t("canvasComputers.createHint")}</p>
          <div className="flex justify-end gap-1">
            <BuiAction kind="link" className="px-2" disabled={busy !== null} onClick={() => setCreating(false)}>{t("common.cancel")}</BuiAction>
            <BuiButton variant="primary" size="sm" htmlType="submit" disabled={!inventory?.configured || !name.trim() || busy !== null}>
              {busy === "create" && <Loader2 size={13} className="animate-spin" />}{t("canvasComputers.create")}
            </BuiButton>
          </div>
        </form> : <BuiAction kind="custom" className="flex w-full items-center justify-center gap-2 rounded-bui-card border border-dashed border-bui-line px-3 py-3 text-[12px] text-bui-muted interaction:bg-bui-hover hover:text-bui-ink" disabled={busy !== null} onClick={() => setCreating(true)}><Plus size={14} /> {t("canvasComputers.newCloud")}</BuiAction>}
        {inventory?.computers.map((computer) => {
          const ready = ["idle", "ready", "running"].includes(computer.state);
          const starting = ["init", "provisioning", "provisioned", "cloning", "starting"].includes(computer.state);
          const heldHereNow = heldHere === computer.id;
          const held = computer.held || heldHereNow;
          return <article key={computer.id} data-computer-id={computer.id} className="rounded-bui-card border border-bui-line bg-bui-surface p-3">
          <div data-computer-drag-id={computer.id} role="group" tabIndex={-1} aria-label={t("canvasComputers.dragToTeam", { name: computer.name })}
            onPointerDown={(event) => {
              if (pending.current || pointer.current || event.button !== 0 || !event.isPrimary) return;
              event.currentTarget.focus({ preventScroll: true });
              pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, computer, handle: event.currentTarget };
              event.currentTarget.setPointerCapture(event.pointerId);
            }} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={clearDrag}
            onLostPointerCapture={() => { if (pointer.current) clearDrag(); }}
            className="flex touch-none select-none cursor-grab items-center gap-2.5 rounded-bui-control py-1 outline-none active:cursor-grabbing">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-bui-control bg-bui-canvas text-bui-muted"><Box size={18} /></span>
            <span className="min-w-0"><span className="block truncate text-[13px] font-medium">{computer.name}</span><span className="block text-[11px] text-bui-muted">{t("canvasComputers.cloudComputer")} · {computerStateLabel(computer.state, busy === computer.id)}</span></span>
          </div>
          {computer.problem && <p className="mt-2 text-[11px] text-bui-danger">{computer.problem}</p>}
          <label className="sr-only" htmlFor={`computer-team-${computer.id}`}>{t("canvasComputers.teamFor", { name: computer.name })}</label>
          <Select id={`computer-team-${computer.id}`} className="mt-3 w-full" disabled={busy !== null} value={computer.section === null ? "unassigned" : `team:${computer.section}`}
            onChange={(event) => requestAssignment(computer, event.target.value === "unassigned" ? null : event.target.value.slice(5))}>
            <option value="unassigned">{t("canvasComputers.unassigned")}</option>
            {sections.filter((section) => computer.section === null || section.key === computer.section).map((section) => <option key={section.key} value={`team:${section.key}`}>{section.name}</option>)}
          </Select>
          {computer.section !== null && <p className="mt-1.5 text-[10px] text-bui-muted">{t("canvasComputers.unassignHint")}</p>}
          <div className="mt-2 flex flex-wrap gap-1">
            {!ready && !starting && <BuiButton size="sm" title={t("canvasComputers.startTitle")} disabled={busy !== null || held} onClick={() => void mutate(computer.id, () => post(computer.id, "provision", { acknowledgeCost: true }))}>{t("canvasComputers.startRetry")}</BuiButton>}
            {ready && !held && <BuiButton size="sm" disabled={busy !== null} onClick={() => void mutate(computer.id, () => post(computer.id, "sleep"))}>{t("canvasComputers.sleep")}</BuiButton>}
            {ready && <BuiButton size="sm" title={t("canvasComputers.openTitle")} disabled={busy !== null} onClick={() => void mutate(computer.id, async () => {
              await post(computer.id, "control", { action: "take", controlLeaseId: controlLeaseId.current });
              setHeldHere(computer.id);
              return post(computer.id, "join");
            }, (value) => {
              // Security: only a deliberate https link; a blocked popup must not trigger another lifecycle request, and
              // provider URLs are never iframes.
              if (typeof value.joinUrl === "string" && value.joinUrl.startsWith("https://")) setViewer({ id: computer.id, url: value.joinUrl });
            })}>{t("canvasComputers.openDesktop")} <ExternalLink size={11} /></BuiButton>}
            {heldHereNow && <BuiButton size="sm" disabled={busy !== null} onClick={() => void mutate(computer.id, () => post(computer.id, "control", { action: "release", controlLeaseId: controlLeaseId.current }), () => { setHeldHere(null); setViewer(null); })}>{t("canvasComputers.returnToBots")}</BuiButton>}
            {computer.held && !heldHereNow && <BuiButton size="sm" disabled title={t("canvasComputers.inUseTitle")}>{t("canvasComputers.inUse")}</BuiButton>}
          </div>
          {viewer?.id === computer.id && <a href={viewer.url} target="_blank" rel="noopener noreferrer" className="mt-2 block rounded-bui-control px-3 py-2 text-[12px] text-bui-link interaction:bg-bui-hover">{t("canvasComputers.openSecure")} <ArrowUpRight size={14} aria-hidden="true" className="inline align-[-2px]" /></a>}
        </article>; })}
      </div>
      <footer className="border-t border-bui-line p-3"><BuiAction kind="row" className="w-full text-start" onClick={settings}>{t("canvasComputers.moreSettings")}</BuiAction></footer>
    </aside>}
    {dragging && createPortal(<div role="status" className="pointer-events-none fixed z-[70] rounded-bui-card border border-bui-brand/40 bg-bui-surface px-4 py-3 text-[12px] text-bui-ink shadow-bui-overlay" style={{ left: dragging.x + 14, top: dragging.y + 14 }}>
      <span className="flex items-center gap-2"><Box size={15} />{dragging.name}</span>
      <p className="mt-1 text-[10px] text-bui-muted">{dragging.hint}</p>
    </div>, document.body)}
    <ConfirmDialog open={assignment !== null} tone="neutral" title={assignment?.section === null ? t("canvasComputers.unassignTitle", { name: assignment?.computer.name ?? t("canvasComputers.computer") }) : t("canvasComputers.assignTitle", { name: assignment?.computer.name ?? t("canvasComputers.computer"), team: assignment?.section || t("settings.section.general") })}
      body={assignment?.section === null
        ? t("canvasComputers.unassignBody")
        : t("canvasComputers.assignBody")}
      confirmLabel={assignment?.section === null ? t("canvasComputers.unassign") : t("canvasComputers.assign")} onCancel={cancelAssignment} onConfirm={() => {
        const target = assignment;
        if (!target) return;
        setAssignment(null);
        setViewer(null);
        void mutate(target.computer.id, () => api(`/api/team-computers/${encodeURIComponent(target.computer.id)}`, { method: "PATCH", body: JSON.stringify({ section: target.section, acknowledgeSharedAccess: true }) }));
      }} />
  </>;
}
