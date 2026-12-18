// The sends a paired phone made, by sendId: a turn whose request line carries one was asked from that phone.
export interface PhoneSends {
  note(sendId: string, phoneKey?: string | null): void;
  has(sendId: string | undefined): boolean;
  keyOf(sendId: string | undefined): string | null;
}

export function createPhoneSends(limit = 500): PhoneSends {
  const ids = new Map<string, string | null>();
  return {
    note(sendId, phoneKey = null) {
      const previous = ids.get(sendId) ?? null;
      ids.delete(sendId);
      ids.set(sendId, phoneKey ?? previous);
      for (const oldest of ids.keys()) {
        if (ids.size <= limit) break;
        ids.delete(oldest);
      }
    },
    has: (sendId) => sendId !== undefined && ids.has(sendId),
    keyOf: (sendId) => (sendId !== undefined ? ids.get(sendId) ?? null : null),
  };
}
