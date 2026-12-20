import { BuiAlert, BuiButton, BuiModal, BuiSkeleton, useBuiScope } from "@/beautiful";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { listenLiveFrames } from "@/lib/live-events";
import { fetchTrace } from "@/lib/usage-trace";
import type { TraceDetail } from "../../../shared/usage-trace";
import { TraceWaterfall } from "./TraceWaterfall";
import "./trace-dialog.css";

/** Refetches at most this often while the run is live; the now-line ticks in between. */
const LIVE_REFRESH_MS = 1_000;

/** Loads one trace and keeps it current from the runtime events the app already receives. */
export function useTrace(id: string, at?: number): { detail: TraceDetail | null; error: string | null; now: number; retry(): void } {
  const [detail, setDetail] = useState<TraceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const running = Boolean(detail?.root.running);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const load = useRef<() => void>(() => {});

  useEffect(() => {
    let current = true;
    let request = 0;
    load.current = () => {
      const seq = ++request;
      void fetchTrace(id, at)
        .then((next) => { if (current && seq === request) { setDetail(next); setError(null); setNow(Date.now()); } })
        .catch((cause) => { if (current && seq === request) setError(cause instanceof Error ? cause.message : String(cause)); });
    };
    setError(null);
    setDetail(null);
    load.current();
    return () => {
      current = false;
      if (pending.current) clearTimeout(pending.current);
      pending.current = null;
    };
  }, [id, at]);

  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    const stop = listenLiveFrames({
      onFrame: (frame) => {
        if (frame.kind !== "runtime" || pending.current) return;
        pending.current = setTimeout(() => { pending.current = null; load.current(); }, LIVE_REFRESH_MS);
      },
      onMissedFrames: () => load.current(),
    });
    return () => { clearInterval(tick); stop(); };
  }, [running]);

  return { detail, error, now, retry: () => { setError(null); load.current(); } };
}

export function TraceView({ id, at, actions }: { id: string; at?: number; actions?: ReactNode }) {
  const { detail, error, now, retry } = useTrace(id, at);
  const scope = useBuiScope("flex min-w-0 flex-col gap-3");
  const missing = error !== null && /no such trace|404/i.test(error);
  return (
    <div {...scope}>
      {error !== null && (
        <BuiAlert type="error"
          content={missing ? t("trace.missing") : t("trace.error", { error })}
          action={<BuiButton size="sm" onClick={retry}>{t("chat.retry")}</BuiButton>}
        />
      )}
      {detail
        ? <TraceWaterfall key={id} detail={detail} now={now} actions={actions} />
        : <>
          {error === null && <BuiSkeleton label={t("trace.loading")} rows={5} />}
          {actions && <div className="flex justify-end">{actions}</div>}
        </>}
    </div>
  );
}

export function TraceDialog({ id, at, open, onClose }: { id: string; at?: number; open: boolean; onClose: () => void }) {
  return (
    <BuiModal open={open} onClose={onClose} title={t("trace.title")} closeLabel={t("trace.close")}
      width="min(940px, 100%)" className="trace-dialog" blur={false}>
      <TraceView id={id} at={at} />
    </BuiModal>
  );
}
