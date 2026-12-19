import { BuiAction, BuiButton, BuiTextField } from "@/beautiful";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, CircleAlert, ExternalLink, Eye, EyeOff, Loader2, TriangleAlert } from "lucide-react";
import { useStore } from "@/state/store";
import { installCommandFor } from "@/state/engine-install";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { KeyResult, KeyVia } from "@/lib/analytics-allowlist";
import { keyRemoved, keySaved, keySaveFailure, savedKeyResult } from "@/lib/product-events";
import { InstanceProviderMark } from "../ProviderIcons";
import { SettingsLook, SettingsMark } from "../SettingsPrimitives";
import { keyEntry, keyForInstance, looksLikeOtherKey, savedState, shownKeyEntry, type KeyEntry, type KeyId, type SavedState } from "./key-catalog";
import { checkKey, cleanKey, looksLikeKey, saveKey } from "./key-save";

export const KEY_FIELD = "bui-native-field h-8 leading-8";
export const KEY_ROW = "group flex scroll-mt-24 flex-col gap-2 px-4 py-3 transition-[background-color,box-shadow] duration-500 data-[key-highlight]:bg-bui-tint data-[key-highlight]:ring-1 data-[key-highlight]:ring-bui-brand/40 motion-reduce:transition-none";
const MASK = "••••••••";

export function KeyMarkIcon({ entry }: { entry: KeyEntry }) {
  const { mark } = entry;
  if ("icon" in mark) {
    const Icon = mark.icon;
    return <Icon size={16} aria-hidden="true" className="shrink-0 text-bui-muted transition-colors group-hover:text-bui-muted group-focus-within:text-bui-muted" />;
  }
  return <InstanceProviderMark instance={{ driverKind: mark.driverKind, ...(mark.preset ? { icon: { kind: "preset", preset: mark.preset } } : {}) }} size={16} subtle />;
}

export type KeyStatus = { tone: "busy" | "ok" | "bad"; text: string } | null;

export function KeyStatusChip({ status }: { status: KeyStatus }) {
  return (
    <span aria-live="polite" className="flex min-h-5 shrink-0 items-center gap-1 text-[12px] leading-5 text-bui-muted">
      {status?.tone === "busy" && <Loader2 size={12} aria-hidden="true" className="animate-spin" />}
      {status?.tone === "ok" && <Check size={13} aria-hidden="true" className="text-bui-success" />}
      {status?.tone === "bad" && <CircleAlert size={13} aria-hidden="true" className="text-bui-danger" />}
      {status && <span className={cn(status.tone === "bad" && "text-bui-danger")}>{status.text}</span>}
    </span>
  );
}

export function MaskedKey({ saved, label }: { saved: SavedState; label: string }) {
  return (
    <span data-key-masked className={cn(KEY_FIELD, "block min-w-[min(100%,12rem)] flex-1 select-none truncate text-bui-muted")}>
      <span aria-hidden="true">{MASK}{saved.last4 ?? ""}</span>
      <span className="sr-only">{saved.last4 ? t("keys.row.endsIn", { label, last4: saved.last4 }) : t("keys.row.savedKey", { label })}</span>
    </span>
  );
}

export function SavedKeyLine({ id }: { id: KeyId }) {
  const { state } = useStore();
  const entry = keyEntry(id);
  const saved = savedState(entry, state.config);
  if (!saved.configured) return null;
  const label = t(entry.labelKey);
  return (
    <div data-key-summary={id} className="mt-1 flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-bui-muted">
      <Check size={13} aria-hidden="true" className="shrink-0 text-bui-success" />
      <span className="shrink-0">{entry.target?.test || entry.target?.verifiedOnSave ? t("keys.connected") : t("common.saved")}</span>
      <span aria-hidden="true" className="truncate font-mono">{MASK}{saved.last4 ?? ""}</span>
      <span className="sr-only">{saved.last4 ? t("keys.row.endsIn", { label, last4: saved.last4 }) : t("keys.row.savedKey", { label })}</span>
    </div>
  );
}

/** Where a key row's content starts: past the 32 px leading slot and its 12 px gap, so it shares the title's edge. */
export const KEY_CONTENT = "pl-11";

export function RowHeading({ entry, status, titleId }: { entry: KeyEntry; status: KeyStatus; titleId?: string }) {
  return (
    <div className="flex items-center gap-3">
      <span data-settings-slot="" className="flex size-8 shrink-0 items-center justify-center"><SettingsMark><KeyMarkIcon entry={entry} /></SettingsMark></span>
      <div className="min-w-0 flex-1">
        <div id={titleId} className="text-[14px] leading-5 text-bui-ink">{t(entry.labelKey)}</div>
        <div className="text-[13px] leading-[18px] text-bui-muted">{t(entry.purposeKey)}</div>
      </div>
      <KeyStatusChip status={status} />
    </div>
  );
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']*': (?:\w+: )?/, "") : String(cause);
}

export function KeyRow({
  id,
  row: rowId,
  via = "settings",
  onSaved,
  bare = false,
  rejected: rejectedHere,
  className,
  children,
}: {
  id: KeyId;
  row?: KeyId;
  via?: KeyVia;
  onSaved?: (configured: boolean) => void;
  bare?: boolean;
  rejected?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const { state, dispatch, refreshInstances } = useStore();
  const titleId = useId();
  const [draft, setDraft] = useState("");
  const [shown, setShown] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [ownKey, setOwnKey] = useState(false);
  const [busy, setBusy] = useState<"saving" | "checking" | "removing" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<string | null>(null);
  const [works, setWorks] = useState(false);
  const [enginesChecking, setEnginesChecking] = useState(false);
  const [engineCheckError, setEngineCheckError] = useState<string | null>(null);
  const settings = useContext(SettingsLook) && !bare;
  const busyRef = useRef(false);
  const generation = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<"input" | "replace" | null>(null);

  useEffect(() => {
    const goal = focusAfter.current;
    if (!goal) return;
    focusAfter.current = null;
    (goal === "input" ? inputRef.current : replaceRef.current)?.focus();
  });

  const entry = shownKeyEntry(id, state.config);
  const row = rowId ? shownKeyEntry(rowId, state.config) : entry;
  // The Live key row changes service with the Live calls choice: a key typed for one service is never saved for another.
  const [draftFor, setDraftFor] = useState(entry.name);
  if (draftFor !== entry.name) {
    setDraftFor(entry.name);
    setDraft("");
    setShown(false);
    setReplacing(false);
    setProblem(null);
    setVerdict(null);
    setWorks(false);
  }
  // A check or save still running for the previous service must not show its result on this one. A layout effect's
  // cleanup runs while the new service commits, before any later answer can land, where a passive effect's may run after.
  useLayoutEffect(() => () => { generation.current += 1; }, [entry.name]);
  const target = entry.target;
  if (!target) throw new Error(`${id} is not saved by a key row`);
  const pointer = row.id !== entry.id;
  const label = t(entry.labelKey);
  const saved = savedState(entry, state.config);
  const engineRejected = (state.instances ?? []).some((instance) => instance.access === "api" && keyForInstance(instance.instanceId) === entry.id
    && instance.snapshot.state === "available" && instance.snapshot.authenticated === false);
  // A key engine with its own CLI (DeepSeek Harness) can't use a saved key until that CLI runs here.
  // The Grok CLI signs in with a grok.com account and drops XAI_API_KEY, so installing it never puts the xAI key to use.
  const keyEngines = saved.configured
    ? (state.instances ?? []).filter((instance) => instance.driverKind !== "grokAgent" && keyForInstance(instance.instanceId) === entry.id)
    : [];
  const missingEngine = keyEngines.some((instance) => instance.snapshot.state === "available")
    ? undefined
    : keyEngines.find((instance) => instance.snapshot.state === "unavailable" && installCommandFor(instance.install) !== null);
  const installCommand = installCommandFor(missingEngine?.install);
  const rejected = !works && (rejectedHere ?? (saved.configured && engineRejected));
  const failure = problem ?? (rejected && !busy ? t("keys.testRejected") : null);
  const editing = !saved.configured || replacing;
  const fieldShown = editing && (!saved.included || saved.configured || ownKey);
  const other = fieldShown && draft ? looksLikeOtherKey(row, draft) : null;

  const status: KeyStatus = busy === "saving" ? { tone: "busy", text: t("keys.row.saving") }
    : busy === "removing" ? { tone: "busy", text: t("keys.row.removing") }
      : busy === "checking" ? { tone: "busy", text: t("common.checking") }
        : failure && (saved.configured || !fieldShown) ? { tone: "bad", text: t("keys.row.didntWork") }
          : saved.configured ? { tone: "ok", text: target.test || target.verifiedOnSave || works ? t("keys.connected") : t("common.saved") }
            : saved.included ? { tone: "ok", text: t("keys.includedWithCloudPro") }
              : null;

  const runCheck = async (): Promise<KeyResult> => {
    if (!target.test) return "unverified";
    const mine = ++generation.current;
    setBusy("checking");
    try {
      const check = await checkKey(target.test);
      if (mine === generation.current) {
        setWorks(check.ok);
        setVerdict(check.ok ? check.text : null);
        setProblem(check.ok ? null : check.text);
      }
      return check.result;
    } catch (cause) {
      if (mine === generation.current) setProblem(errorText(cause));
      return "unverified";
    }
  };

  const save = async (raw: string) => {
    const value = cleanKey(raw);
    if (busyRef.current || !value) return;
    if (!looksLikeKey(value)) {
      setNotice(t("keys.notAKey"));
      return;
    }
    busyRef.current = true;
    const mine = ++generation.current;
    const hadFocus = document.activeElement === inputRef.current;
    setBusy("saving");
    setProblem(null);
    setNotice(null);
    setVerdict(null);
    setWorks(false);
    try {
      const status = await saveKey(target, value, !saved.configured);
      dispatch({ type: "configStatus", config: status });
      const now = target.saved(status);
      const current = mine === generation.current;
      if (current) {
        setDraft("");
        setShown(false);
        setReplacing(false);
        setOwnKey(false);
        if (hadFocus) focusAfter.current = now.configured ? "replace" : "input";
        if (!now.configured) setProblem(t("keys.row.notKept"));
      }
      onSaved?.(now.configured);
      if (now.configured && via === "settings") target.settingsEvent?.("add_key");
      keySaved(target.analytics, via, current && now.configured && target.test ? await runCheck() : savedKeyResult(target.analytics));
    } catch (cause) {
      if (mine === generation.current) setProblem(errorText(cause));
      keySaved(target.analytics, via, keySaveFailure(cause));
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const checkEngines = async () => {
    setEnginesChecking(true);
    setEngineCheckError(null);
    try {
      await refreshInstances({ reportErrors: true });
    } catch (cause) {
      setEngineCheckError(errorText(cause));
    } finally {
      setEnginesChecking(false);
    }
  };

  const recheck = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setVerdict(null);
    setProblem(null);
    try {
      await runCheck();
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const remove = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    generation.current += 1;
    setBusy("removing");
    setProblem(null);
    setVerdict(null);
    setWorks(false);
    try {
      const status = await saveKey(target, "", false);
      dispatch({ type: "configStatus", config: status });
      setReplacing(false);
      setDraft("");
      onSaved?.(target.saved(status).configured);
      keyRemoved(target.analytics, via);
    } catch (cause) {
      setProblem(errorText(cause));
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const startReplace = () => {
    setReplacing(true);
    setProblem(null);
    setVerdict(null);
    focusAfter.current = "input";
  };

  const cancelReplace = () => {
    setReplacing(false);
    setDraft("");
    setNotice(null);
    focusAfter.current = "replace";
  };

  const input = (
    <BuiTextField
      ref={inputRef}
      data-key-input
      type="password"
      value={draft}
      onChange={(event) => { setDraft(event.target.value); setNotice(null); setProblem(null); }}
      onPaste={(event) => {
        const pasted = cleanKey(event.clipboardData.getData("text"));
        if (!pasted) return;
        event.preventDefault();
        setDraft(pasted);
        setNotice(null);
        setProblem(null);
        if (looksLikeKey(pasted) && !looksLikeOtherKey(row, pasted)) void save(pasted);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void save(draft);
        } else if (event.key === "Escape" && replacing) {
          event.preventDefault();
          event.stopPropagation();
          cancelReplace();
        }
      }}
      disabled={busy === "saving"}
      placeholder={replacing ? t("keys.row.newKey") : t("keys.row.pasteKey")}
      aria-label={label}
      autoComplete="off"
      spellCheck={false}
      className="h-8"
    />
  );
  const settingsField = (
    <div className="bui-fade-swap flex flex-col gap-2">
      {input}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {target.href && (
          <a href={target.href} target="_blank" rel="noopener noreferrer" onClick={() => { if (via === "settings") target.settingsEvent?.("get_key"); }} className="me-auto text-[12px] text-bui-link hover:underline focus-visible:underline">
            {t("keys.row.getKey")}
          </a>
        )}
        {replacing && <BuiButton variant="ghost" size="sm" onClick={cancelReplace}>{t("common.cancel")}</BuiButton>}
        <BuiButton variant="primary" size="sm" data-key-save disabled={!draft.trim() || busy !== null} onClick={() => void save(draft)}>
          {t("common.save")}
        </BuiButton>
      </div>
    </div>
  );
  const field = settings ? settingsField : (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-[min(100%,12rem)] flex-1">
        <BuiTextField
          ref={inputRef}
          data-key-input
          type={shown ? "text" : "password"}
          value={draft}
          onChange={(event) => { setDraft(event.target.value); setNotice(null); setProblem(null); }}
          onPaste={(event) => {
            const pasted = cleanKey(event.clipboardData.getData("text"));
            if (!pasted) return;
            event.preventDefault();
            setDraft(pasted);
            setNotice(null);
            setProblem(null);
            if (looksLikeKey(pasted) && !looksLikeOtherKey(row, pasted)) void save(pasted);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void save(draft);
            } else if (event.key === "Escape" && replacing) {
              event.preventDefault();
              event.stopPropagation();
              cancelReplace();
            }
          }}
          disabled={busy === "saving"}
          placeholder={replacing ? t("keys.row.newKey") : target.placeholderKey ? t(target.placeholderKey) : target.placeholder}
          aria-label={label}
          autoComplete="off"
          spellCheck={false}
          className="h-8 pe-9"
        />
        <BuiAction kind="icon"
          onClick={() => setShown((current) => !current)}
          aria-label={shown ? t("keys.row.hide") : t("keys.row.show")}
          aria-pressed={shown}
          className="absolute end-0.5 top-1/2 size-7 -translate-y-1/2"
        >
          {shown ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
        </BuiAction>
      </div>
      <span className="flex shrink-0 items-center gap-2">
        <BuiButton variant="primary" data-key-save disabled={!draft.trim() || busy !== null} onClick={() => void save(draft)}>
          {t("common.save")}
        </BuiButton>
        {replacing && <BuiButton onClick={cancelReplace}>{t("common.cancel")}</BuiButton>}
      </span>
    </div>
  );

  const masked = (
    <div className="flex flex-wrap items-center gap-2">
      <MaskedKey saved={saved} label={label} />
      <span className="flex shrink-0 items-center gap-2">
        <BuiButton ref={replaceRef} data-key-replace disabled={busy !== null} onClick={startReplace}>{t("keys.row.replace")}</BuiButton>
        {!pointer && <BuiButton variant="ghost" danger size="sm" data-key-remove data-danger="" disabled={busy !== null} onClick={() => void remove()}>{t("keys.row.remove")}</BuiButton>}
      </span>
    </div>
  );

  const warning = target.warningKey && fieldShown ? t(target.warningKey) : null;
  const note = target.noteKey && fieldShown && !pointer ? t(target.noteKey) : null;

  return (
    <div
      data-key-row={row.id}
      data-api-key-row={pointer ? undefined : entry.id}
      data-key-state={saved.configured ? "saved" : saved.included ? "included" : "empty"}
      aria-labelledby={bare ? undefined : titleId}
      role="group"
      className={cn(KEY_ROW, className)}
    >
      {bare ? status && <KeyStatusChip status={status} /> : <RowHeading entry={row} status={status} titleId={titleId} />}
      <div className={cn("flex flex-col gap-2", !bare && KEY_CONTENT)}>
        {fieldShown ? field : saved.configured ? masked : (
          <div>
            <BuiButton data-key-own onClick={() => { setOwnKey(true); focusAfter.current = "input"; }}>{t("keys.row.useOwn")}</BuiButton>
          </div>
        )}
        {(notice || failure || other || warning || installCommand || note || verdict || (fieldShown && target.href && !settings) || (!fieldShown && saved.configured && target.test)) && (
          <div className="flex flex-col gap-1.5 text-[12px] leading-4">
            {notice && <p role="alert" className="text-bui-danger">{notice}</p>}
            {failure && (
              <p role="alert" className="flex gap-1.5 text-bui-danger">
                <CircleAlert size={13} aria-hidden="true" className="mt-px shrink-0" />
                <span>{t("keys.row.failed", { reason: failure })}</span>
              </p>
            )}
            {other && (
              <p className="flex gap-1.5 text-bui-warning">
                <TriangleAlert size={13} aria-hidden="true" className="mt-px shrink-0" />
                <span>{t("keys.row.looksLike", { label: t(other.labelKey) })}</span>
              </p>
            )}
            {warning && (
              <p className="flex gap-1.5 text-bui-warning">
                <TriangleAlert size={13} aria-hidden="true" className="mt-px shrink-0" />
                <span>{warning}</span>
              </p>
            )}
            {installCommand && missingEngine && (
              <div data-key-engine-missing className="flex flex-col gap-1">
                <p className="flex gap-1.5 text-bui-warning">
                  <TriangleAlert size={13} aria-hidden="true" className="mt-px shrink-0" />
                  <span>{t("keys.row.engineMissing", { engine: missingEngine.displayName })}</span>
                </p>
                <code className="select-all break-all rounded-bui-chip bg-bui-inset px-2 py-1 font-mono text-[12px] text-bui-ink">{installCommand}</code>
                <BuiAction kind="inline" data-key-engine-check className="self-start" disabled={enginesChecking}
                  onClick={() => void checkEngines()}>
                  {enginesChecking ? t("common.checking") : t("common.checkAgain")}
                </BuiAction>
                {engineCheckError && <p role="alert" className="text-bui-danger">{t("engineSetup.checkFailed", { reason: engineCheckError })}</p>}
              </div>
            )}
            {note && <p className="text-bui-muted">{note}</p>}
            {verdict && <p role="status" className="whitespace-pre-line text-bui-muted">{verdict}</p>}
            {(fieldShown && target.href && !settings) || (!fieldShown && saved.configured && target.test) ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {fieldShown && target.href && !settings && (
                  <a href={target.href} target="_blank" rel="noopener noreferrer" onClick={() => { if (via === "settings") target.settingsEvent?.("get_key"); }} className="inline-flex items-center gap-1 font-medium text-bui-link hover:underline">
                    {t("keys.row.getKey")}
                    <ExternalLink size={11} aria-hidden="true" />
                  </a>
                )}
                {!fieldShown && saved.configured && target.test && (
                  <BuiAction kind="inline" data-key-check disabled={busy !== null} onClick={() => void recheck()}>
                    {t("common.checkAgain")}
                  </BuiAction>
                )}
              </div>
            ) : null}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
