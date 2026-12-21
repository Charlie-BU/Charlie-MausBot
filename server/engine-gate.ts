// Keeps a turn from starting an engine while the copy it would run is being switched for a new one: new starts are shut
// out first, then the switch waits for the starts already let in.
import { newId, TurnNotStartedError, type ProviderInstance, type ThreadId } from "./contracts.ts";

export interface EngineGate {
  /** Runs `start` once no switch of `engine`'s copy is under way; it counts as starting until it settles. */
  admit<T>(engine: string, start: () => Promise<T>, signal?: AbortSignal): Promise<T>;
  /** Shuts `engine` to new starts and waits for those already let in; it stays shut until the returned `open()`. Two
   * switches of one engine take turns. Null when those starts have not settled within the drain deadline: the gate is
   * open again then, so no turn waits on a switch that cannot begin. */
  shut(engine: string): Promise<(() => void) | null>;
  shutNow(engine: string): boolean;
}

interface Turnstile {
  shut: Promise<void> | null;
  starting: number;
  drained: Set<() => void>;
}

export const ENGINE_GATE_DRAIN_MS = 60_000;

const drainedWithin = (gate: Turnstile, ms: number) => new Promise<boolean>((resolve) => {
  const done = () => {
    clearTimeout(timer);
    resolve(true);
  };
  const timer = setTimeout(() => {
    gate.drained.delete(done);
    resolve(false);
  }, ms);
  timer.unref?.();
  gate.drained.add(done);
});

function waitForUpdate(opened: Promise<void>, signal?: AbortSignal): Promise<void> {
  if (!signal) return opened;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    void opened.then(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    });
  });
}

export function createEngineGate({ drainMs = ENGINE_GATE_DRAIN_MS }: { drainMs?: number } = {}): EngineGate {
  const gates = new Map<string, Turnstile>();
  const gateFor = (engine: string): Turnstile => {
    let gate = gates.get(engine);
    if (!gate) gates.set(engine, gate = { shut: null, starting: 0, drained: new Set() });
    return gate;
  };

  return {
    async admit(engine, start, signal) {
      const gate = gateFor(engine);
      while (gate.shut) await waitForUpdate(gate.shut, signal);
      signal?.throwIfAborted();
      gate.starting += 1;
      try {
        return await start();
      } finally {
        gate.starting -= 1;
        if (gate.starting === 0) {
          for (const done of gate.drained) done();
          gate.drained.clear();
        }
      }
    },
    async shut(engine) {
      const gate = gateFor(engine);
      while (gate.shut) await gate.shut;
      let open!: () => void;
      gate.shut = new Promise<void>((resolve) => { open = resolve; });
      if (gate.starting > 0 && !(await drainedWithin(gate, drainMs))) {
        gate.shut = null;
        open();
        return null;
      }
      let opened = false;
      return () => {
        if (opened) return;
        opened = true;
        gate.shut = null;
        open();
      };
    },
    shutNow: (engine) => gateFor(engine).shut !== null,
  };
}

/** This server's gate: the engine updater shuts it, every instance's turns and early starts pass it. */
export const engineGate = createEngineGate();

/** Stopping a queued turn must prevent its prompt reaching the driver, including when the update just finished. */
export function withEngineGate<I extends Pick<ProviderInstance, "adapter" | "driverKind">>(instance: I, gate: EngineGate = engineGate): I {
  const adapter = instance.adapter;
  const engine = instance.driverKind;
  const waiting = new Set<{ threadId: ThreadId; early: boolean; controller: AbortController }>();
  const cancel = (threadId?: ThreadId, onlyEarly = false) => {
    for (const entry of waiting) {
      if (threadId !== undefined && entry.threadId !== threadId) continue;
      if (!onlyEarly || entry.early) entry.controller.abort(new TurnNotStartedError(newId(), "stopped while waiting for an engine update"));
    }
  };
  const admit = async <T>(threadId: ThreadId, start: () => Promise<T>, early = false): Promise<T> => {
    if (!gate.shutNow(engine)) return gate.admit(engine, start);
    const entry = { threadId, early, controller: new AbortController() };
    waiting.add(entry);
    try {
      return await gate.admit(engine, () => {
        waiting.delete(entry);
        return start();
      }, entry.controller.signal);
    } finally {
      waiting.delete(entry);
    }
  };
  (instance as { adapter: ProviderInstance["adapter"] }).adapter = {
    ...adapter,
    sendTurn: (input) => admit(input.threadId, () => adapter.sendTurn(input)),
    interruptTurn: (threadId, turnId) => {
      if (turnId === undefined) cancel(threadId);
      return adapter.interruptTurn(threadId, turnId);
    },
    stopAll: () => {
      cancel();
      return adapter.stopAll();
    },
    ...(adapter.prestart ? { prestart: {
      ...adapter.prestart,
      start: async (input, waitMs) => {
        try { return await admit(input.threadId, () => adapter.prestart!.start(input, waitMs), true); }
        catch (error) {
          if (error instanceof TurnNotStartedError) return false;
          throw error;
        }
      },
      drop: (threadId) => {
        cancel(threadId, true);
        adapter.prestart!.drop(threadId);
      },
    } } : {}),
  };
  return instance;
}
