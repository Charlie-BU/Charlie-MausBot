import { BuiAction, BuiButton, BuiEditor, BuiIconButton, BuiModal, BuiSwitch, BuiBadge } from "@/beautiful";
import { OverlayPresence, useOverlayPhase } from "@/components/ModalPresence";
import { useHeldMenuMotion } from "./MenuMotion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfirmation } from "./useConfirmation";
import { ArrowRight, Box, Loader2, Monitor, Users, UsersRound, X } from "lucide-react";

import { api, formatTime, openBot, openThread, useStore, type Bot } from "@/state/store";
import {
  EMPTY_TEAM_MAP_SNAPSHOT,
  buildTeamMapEdges,
  buildTeamMapSections,
  teamMapBotCount,
  type TeamMapEdge,
  type TeamMapSnapshot,
} from "@/lib/team-map";
import { cn } from "@/lib/cn";
import { useShowThreads } from "@/lib/thread-preferences";
import { useCaptionChrome } from "@/components/DesktopCapabilities";
import { placeOffered } from "@/lib/place";
import { TeamMenu } from "./TeamMenu";
import { ToolPage, TOOL_PAGE_TITLE } from "./ToolPageShell";
import { TeamCanvas } from "./TeamCanvas";
import { TeamDialog } from "./TeamDialog";
import { TeamMemoryDialog } from "./TeamMemoryDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { intlLocale, t } from "@/lib/i18n";
import { CanvasComputers } from "./CanvasComputers";
import { useMapComputers, useShowComputers } from "@/lib/map-computers";
import { MapComposer } from "./MapComposer";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { openBotSettings } from "./bot-panel/panel-link";
import type { TeamComputer } from "../../shared/team-computer";

export function EdgeRow({ edge, bots }: { edge: TeamMapEdge; bots: Bot[] }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const source = bots.find((bot) => bot.id === edge.sourceBotId);
  const target = bots.find((bot) => bot.id === edge.targetBotId);
  if (!source || !target) return null;
  const live = edge.state !== "connected";
  return (
    <BuiAction kind="row"
      onClick={() => {
        if (!edge.groupId && edge.threadId) openThread(dispatch, { botId: target.id, threadId: edge.threadId }, state, showThreads);
        else if (edge.groupId) dispatch({ type: "select", id: edge.groupId });
        else openBot(dispatch, target, showThreads);
      }}
      className="flex w-full items-center gap-3 rounded-bui-card border border-bui-line bg-bui-surface px-3 py-2.5 text-left transition interaction:bg-bui-hover"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="truncate text-[13px] font-medium text-bui-ink">{source.name}</span>
        <ArrowRight size={13} className={cn("shrink-0", live ? "text-bui-link" : "text-bui-muted")} />
        <span className="truncate text-[13px] font-medium text-bui-ink">{target.name}</span>
      </div>
      {edge.reason && <span className="max-w-[220px] truncate text-[12px] text-bui-muted">{edge.reason}</span>}
      <span
        className={cn(
          "rounded-full px-2 py-0.5 text-[11px] font-medium",
          edge.state === "running"
            ? "bg-bui-green-tint text-bui-success"
            : edge.state === "queued"
              ? "bg-bui-orange-tint text-bui-warning"
              : "bg-bui-canvas text-bui-muted",
        )}
      >
      {edge.state === "running" ? t("canvas.edge.running") : edge.state === "queued" ? t("canvas.edge.queued") : edge.lastAt ? formatTime(edge.lastAt) : t("canvas.edge.connected")}
      </span>
    </BuiAction>
  );
}

interface SectionContextResponse {
  section: string;
  label: string;
  text: string;
  updatedAt: number | null;
  maxBytes: number;
}

export function SectionContextDialog({ section, label, onClose }: { section: string; label: string; onClose: () => void }) {
  const open = useOverlayPhase() !== "out";
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { ask, confirmation } = useConfirmation();
  const [text, setText] = useState("");
  const [savedText, setSavedText] = useState("");
  const [maxBytes, setMaxBytes] = useState(24_000);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = text !== savedText;
  const bytes = useMemo(() => new TextEncoder().encode(text).byteLength, [text]);
  const requestClose = async () => {
    if (saving) return;
    if (dirty && !await ask({
      title: t("team.instructionsDiscard"), body: label, confirmLabel: t("memory.discard"),
    })) return;
    onClose();
  };

  useEffect(() => {
    if (!loading && open) textareaRef.current?.focus({ preventScroll: true });
  }, [loading, open]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api(`/api/section-context?section=${encodeURIComponent(section)}`)
      .then((result: SectionContextResponse) => {
        if (cancelled) return;
        setText(result.text);
        setSavedText(result.text);
        setUpdatedAt(result.updatedAt);
        setMaxBytes(result.maxBytes);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [section]);

  const save = async () => {
    if (bytes > maxBytes) return;
    setSaving(true);
    setError(null);
    try {
      const result: SectionContextResponse = await api(
        `/api/section-context?section=${encodeURIComponent(section)}`,
        { method: "PUT", body: JSON.stringify({ text }) },
      );
      setSavedText(result.text);
      setText(result.text);
      setUpdatedAt(result.updatedAt);
      setMaxBytes(result.maxBytes);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  return <>
    <BuiModal open={open} title={t("team.instructionsTitle", { name: label })} blur={false}
      width="min(664px, 100%)" busy={saving} closeLabel={t("team.instructionsClose")}
      onClose={() => void requestClose()} footer={<>
        <BuiButton variant="ghost" onClick={() => void requestClose()} disabled={saving}>{t("common.cancel")}</BuiButton>
        <BuiButton variant="primary" loading={saving} onClick={() => void save()} disabled={loading || !dirty || bytes > maxBytes}>
          {t("team.instructionsSave")}
        </BuiButton>
      </>}>
      <p className="mb-4 text-[13px] leading-relaxed text-bui-muted">{t("team.instructionsHint")}</p>
      {loading ? (
        <div className="flex min-h-[260px] items-center justify-center text-bui-muted">
          <Loader2 size={20} className="animate-spin" aria-label={t("team.instructionsLoading")} />
        </div>
      ) : (
        <>
          <BuiEditor
            ref={textareaRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={t("team.instructionsPlaceholder")}
            aria-label={t("team.instructionsTitle", { name: label })}
            className="min-h-[min(36dvh,280px)] w-full resize-y"
          />
          <div className="mt-2 flex flex-wrap items-start justify-between gap-2 text-[12px] text-bui-muted">
            <span>
              {t("team.instructionsFactHint")} {updatedAt ? ` ${t("team.instructionsLastSaved", { time: new Date(updatedAt).toLocaleString(intlLocale()) })}` : ""}
            </span>
            <span className={cn("shrink-0 tabular-nums", bytes > maxBytes && "text-bui-danger")}>
              {t("team.instructionsBytes", { bytes: bytes.toLocaleString(intlLocale()), limit: maxBytes.toLocaleString(intlLocale()) })}
            </span>
          </div>
        </>
      )}
      {error && <p role="alert" className="mt-3 text-[13px] text-bui-danger">{error}</p>}
    </BuiModal>
    {confirmation}
  </>;
}

/** How long a card acknowledges a message sent from the map; its border fades within this. */
const SENT_HIGHLIGHT_MS = 1_400;

export function TeamMapPage() {
  const { state, dispatch } = useStore();
  const { dragProps, noDragStyle } = useCaptionChrome();
  const [adding, setAdding] = useState(false);
  const remoteClient = window.ogb?.remoteClient?.active === true;
  const admin = useOwnerOrAdmin();
  const [snapshot, setSnapshot] = useState<TeamMapSnapshot>(EMPTY_TEAM_MAP_SNAPSHOT);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [contextEditor, setContextEditor] = useState<{ section: string; label: string } | null>(null);
  const [memoryEditor, setMemoryEditor] = useState<{ section: string; label: string } | null>(null);
  const memoryMotion = useHeldMenuMotion(memoryEditor);
  const [teamEditor, setTeamEditor] = useState<{ section?: string; rename?: boolean } | null>(null);
  const [deletingTeam, setDeletingTeam] = useState<string | null>(null);
  const [computersOpen, setComputersOpen] = useState(false);
  const [createComputerRequest, setCreateComputerRequest] = useState(0);
  const [computers, setComputers] = useState<TeamComputer[]>([]);
  const [computerDrop, setComputerDrop] = useState<{ id: string; section: string } | null>(null);
  const clearComputerDrop = useCallback(() => setComputerDrop(null), []);
  const [pendingMove, setPendingMove] = useState<{ bot: Bot; destination: string; resolve: (moved: boolean) => void } | null>(null);
  const pendingMoveRef = useRef(pendingMove);
  pendingMoveRef.current = pendingMove;
  useEffect(() => () => pendingMoveRef.current?.resolve(false), []);
  const bots = useMemo(() => state.bots.filter((bot) => !bot.hidden), [state.bots]);
  const sections = useMemo(() => {
    const names = [...new Set([...(state.sections ?? []), ...state.groups.flatMap((group) => group.section ? [group.section] : [])])];
    const order = (key: string) => key === "" ? -1 : names.includes(key) ? names.indexOf(key) : names.length;
    return buildTeamMapSections(bots, names).sort((a, b) => order(a.key) - order(b.key));
  }, [bots, state.sections, state.groups]);
  const edges = useMemo(() => buildTeamMapEdges(bots, snapshot), [bots, snapshot]);
  const anyComputer = bots.some((bot) => bot.computer === "cloud" && bot.cloudBackend !== "vps") || computers.some((computer) => computer.section !== null);
  const { show: showComputers, loaded: computersChoiceLoaded, choose: setShowComputers } = useShowComputers(anyComputer);
  const mapComputers = useMapComputers(!remoteClient && computersChoiceLoaded && showComputers);
  const [taggedBotIds, setTaggedBotIds] = useState<string[]>([]);
  const [sent, setSent] = useState<{ botIds: string[]; key: number } | null>(null);
  const sentTimer = useRef<number | undefined>(undefined);
  const acknowledgeSent = useCallback((botIds: string[]) => {
    window.clearTimeout(sentTimer.current);
    setSent((previous) => ({ botIds, key: (previous?.key ?? 0) + 1 }));
    sentTimer.current = window.setTimeout(() => setSent(null), SENT_HIGHLIGHT_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(sentTimer.current), []);
  const composerTeams = useMemo(() => sections.map((section) => ({ key: section.key, name: section.name, count: section.chiefs.length + section.members.length })), [sections]);

  // `background`: the 3-second poll, which never wakes a Cloud home that went to sleep.
  const refresh = useCallback(async (background = false) => {
    try {
      setSnapshot(await api("/api/team-map", background ? { background } : undefined));
      setRefreshError(null);
    } catch (requestError) {
      setRefreshError(requestError instanceof Error ? requestError.message : String(requestError));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh(true);
    }, 3_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const moveBot = async (bot: Bot, destination: string) => {
    setError(null);
    try {
      const result: { sections: string[]; bots: Bot[] } = await api("/api/sidebar-sections", {
        method: "POST", body: JSON.stringify({ name: destination, botIds: [bot.id] }),
      });
      dispatch({ type: "sections", sections: result.sections });
      for (const patched of result.bots) dispatch({ type: "botPatched", bot: patched });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      throw cause;
    }
  };

  const requestMove = (bot: Bot, destination: string) => new Promise<boolean>((resolve) => {
    pendingMoveRef.current?.resolve(false);
    setPendingMove({ bot, destination, resolve });
  });
  const cancelMove = useCallback(() => {
    pendingMoveRef.current?.resolve(false);
    setPendingMove(null);
  }, []);

  return (
    <ToolPage label={t("canvas.title")}>
      <header {...dragProps} className="bui-tool-head flex flex-wrap items-center justify-between gap-x-3 gap-y-2 ps-14 md:ps-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <UsersRound size={17} className="text-bui-muted" />
            <h1 className={TOOL_PAGE_TITLE}>{t("canvas.title")}</h1>
            <BuiBadge>{teamMapBotCount(bots.length)}</BuiBadge>
          </div>
          <p className="mt-1 text-[12px] text-bui-muted">{t("canvas.description")}</p>
        </div>
        {!remoteClient && <div style={noDragStyle} className="ms-auto flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-bui-muted" title={t("canvas.showComputersHint")}>
            <BuiSwitch checked={showComputers} onChange={setShowComputers} aria-label={t("canvas.showComputers")} />
            {t("canvas.showComputers")}
          </label>
          <BuiIconButton variant="ghost" onClick={() => setComputersOpen(value => !value)} label={t("canvas.computers")}
            aria-expanded={computersOpen} icon={<Monitor size={17} />} />
          {admin !== false && <TeamMenu add label={t("canvas.addToMap")} open={adding} onOpenChange={setAdding}>
            <BuiAction kind="option" role="menuitem" onClick={() => setTeamEditor({})}>
              <Users size={15} />{t("team.create")}
            </BuiAction>
            <BuiAction kind="option" role="menuitem" onClick={() => { setComputersOpen(true); setCreateComputerRequest(value => value + 1); }}>
              <Box size={15} />{t("canvas.cloudComputer")}
            </BuiAction>
            {placeOffered("vm", state.config) && <BuiAction kind="option" role="menuitem"
              onClick={() => dispatch({ type: "toggleAppSettings", section: "computer", open: true })}>
              <Monitor size={15} />{t("canvas.localVm")}
            </BuiAction>}
          </TeamMenu>}
        </div>}
      </header>
      {(error || refreshError) && <div role="alert" className="flex shrink-0 items-center justify-between gap-3 border-b border-bui-red/20 bg-bui-red-tint px-6 py-2 text-[12px] text-bui-danger">
        {error || refreshError}
        <BuiAction kind="icon" aria-label={t("common.close")} onClick={() => { setError(null); setRefreshError(null); }}><X size={14} /></BuiAction>
      </div>}
      <div className="relative flex min-h-0 flex-1">
      <div className="bui-map-stage relative flex min-h-0 min-w-0 flex-1">
      <TeamCanvas sections={sections} canManage={!remoteClient && admin !== false} onMove={requestMove} taggedBotIds={taggedBotIds} sent={sent} bottomInset={bots.length ? 96 : 0}
        connectedBotIds={state.settingsOpen ? edges.flatMap((edge) => edge.sourceBotId === state.selectedId ? [edge.targetBotId] : edge.targetBotId === state.selectedId ? [edge.sourceBotId] : []) : []}
        onComputer={(bot) => openBotSettings(dispatch, "access", { botId: bot.id })}
        computers={showComputers && computersChoiceLoaded && !remoteClient ? mapComputers.computers : undefined} computerFrames={mapComputers.frames}
        onOpenComputer={(computer) => computer.kind === "team" ? setComputersOpen(true) : dispatch({ type: "toggleComputer", open: true, botId: computer.id })}
        teamComputers={Object.fromEntries(computers.filter((computer) => computer.section !== null).map((computer) => [computer.section!, { name: computer.name, state: computer.state }]))}
        onTeamComputer={() => setComputersOpen(true)}
        onComputerDrop={(id, section) => { if (!remoteClient) { setComputersOpen(true); setComputerDrop({ id, section }); } }}
        onInstructions={(section, label) => setContextEditor({ section, label })}
        onMemory={(section, label) => setMemoryEditor({ section, label })}
        onEditTeam={(section, rename) => setTeamEditor({ section, rename })}
        onDeleteTeam={setDeletingTeam}
        isEmpty={(key) => ![...state.bots, ...state.groups].some((record) => record.section?.trim() === key)} />
      {bots.length > 0 && <MapComposer bots={bots} teams={composerTeams} onTagged={setTaggedBotIds} onSent={acknowledgeSent} />}
      </div>
      {!remoteClient && <CanvasComputers open={computersOpen} createRequest={createComputerRequest} drop={computerDrop} sections={sections}
        onClose={() => setComputersOpen(false)} onDropHandled={clearComputerDrop} onChange={setComputers} />}
      </div>
      {edges.length > 0 && <details className="shrink-0 border-t border-bui-line bg-bui-surface px-6 py-3">
        <summary className="cursor-pointer text-[12px] text-bui-muted">{t("canvas.whoHandsOn")} · {edges.length}</summary>
        <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">{edges.slice(0, 12).map((edge) => <EdgeRow key={`${edge.sourceBotId}:${edge.targetBotId}`} edge={edge} bots={bots} />)}</div>
      </details>}
      <OverlayPresence>{contextEditor && (
        <SectionContextDialog
          section={contextEditor.section}
          label={contextEditor.label}
          onClose={() => setContextEditor(null)}
        />
      )}</OverlayPresence>
      <OverlayPresence>{teamEditor && <TeamDialog {...teamEditor} onClose={() => setTeamEditor(null)} />}</OverlayPresence>
      {memoryMotion.shown && memoryMotion.value && <TeamMemoryDialog open={memoryEditor !== null} key={memoryMotion.value.section} {...memoryMotion.value} onClose={() => setMemoryEditor(null)} />}
      <ConfirmDialog open={pendingMove !== null} tone="neutral" title={t("canvas.moveConfirmTitle", { name: pendingMove?.bot.name ?? t("canvas.bot"), team: pendingMove?.destination || t("settings.section.general") })}
        body={t("canvas.moveConfirmBody")}
        confirmLabel={t("canvas.moveConfirm") } onCancel={cancelMove} onConfirm={() => {
          const move = pendingMoveRef.current;
          if (!move) return;
          setPendingMove(null);
          void moveBot(move.bot, move.destination).then(() => move.resolve(true), () => move.resolve(false));
        }} />
      <ConfirmDialog open={deletingTeam !== null} title={t("team.deleteTitle", { name: deletingTeam ?? "" })}
        body={t("team.deleteKeepBotsDescription")}
        confirmLabel={t("team.delete")} onCancel={() => setDeletingTeam(null)} onConfirm={() => {
          const name = deletingTeam;
          setDeletingTeam(null);
          if (!name) return;
          void api(`/api/sidebar-sections?section=${encodeURIComponent(name)}`, { method: "DELETE" })
            .then(({ sections: names }) => dispatch({ type: "sections", sections: names }))
            .catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)));
        }} />
    </ToolPage>
  );
}
