export const PERSON_AWAY_SECONDS: number;
export const READS: ReadonlySet<string>;
/** Whether a lent screen call would take the person's mouse, keyboard or front window. */
export function takesForeground(name: string, args: unknown): boolean;
export function personActiveText(name: string, seconds?: number): string;
export function createLentScreenPresence(options?: {
  idleSeconds?: () => number | null;
  now?: () => number;
  awaySeconds?: number | (() => number | undefined);
}): {
  refusal(name: string, args: unknown): string | null;
  acted(name: string, args: unknown): void;
};
