import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { MAX_COMMS_DEPTH } from "../internal-capability.ts";

export function allowsTestMint(kind: string, header: string | string[] | undefined): boolean {
  const expected = process.env.OMB_TEST_INTERNAL_CAPABILITY_KEY;
  if (kind !== "loopback" || !expected || typeof header !== "string") return false;
  const actualBytes = Buffer.from(header);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

const testCapability = z.object({
  botId: z.string().regex(/^[\w-]{1,128}$/),
  threadId: z.string().regex(/^[\w-]{1,128}$/),
  kind: z.enum(["agents", "connectors", "computer", "data", "email", "device"]).default("agents"),
  depth: z.number().int().min(0).max(MAX_COMMS_DEPTH).default(0),
  skillAuthoring: z.boolean().default(false),
  deliversSavedFiles: z.boolean().default(false),
}).strict();

export function parseTestMint(
  body: unknown,
  visible: { hides(threadId: string): boolean },
  store: { bot(id: string): unknown; botByThread(id: string): { id: string } | null | undefined },
) {
  const parsed = testCapability.safeParse(body);
  const invalid = { success: false, status: 400, error: "invalid test capability" } as const;
  if (!parsed.success) return invalid;
  const { botId, threadId } = parsed.data;
  if (visible.hides(threadId) && store.botByThread(threadId)?.id !== botId) {
    return { success: false, status: 404, error: "not found" } as const;
  }
  return store.bot(botId) ? parsed : invalid;
}
