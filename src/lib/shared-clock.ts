import { useSyncExternalStore } from "react";

interface Channel {
  now: number;
  listeners: Set<() => void>;
  timer: ReturnType<typeof setInterval> | null;
}

const channels = new Map<number, Channel>();

function getChannel(intervalMs: number): Channel {
  let channel = channels.get(intervalMs);
  if (!channel) {
    channel = { now: Date.now(), listeners: new Set(), timer: null };
    channels.set(intervalMs, channel);
  }
  return channel;
}

/** Shared coarse clock so idle timestamp views share one interval per period. */
export function useSharedClock(intervalMs = 30_000): number {
  const channel = getChannel(intervalMs);
  return useSyncExternalStore(
    (listener) => {
      channel.listeners.add(listener);
      if (channel.timer === null) {
        channel.timer = setInterval(() => {
          channel.now = Date.now();
          for (const notify of Array.from(channel.listeners)) notify();
        }, intervalMs);
      }
      return () => {
        channel.listeners.delete(listener);
        if (channel.listeners.size === 0) {
          if (channel.timer !== null) {
            clearInterval(channel.timer);
            channel.timer = null;
          }
          channels.delete(intervalMs);
        }
      };
    },
    () => channel.now,
    () => channel.now,
  );
}
