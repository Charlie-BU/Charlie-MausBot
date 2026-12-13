import { createHash } from "node:crypto";
import { redactSecretsInText } from "./redact.ts";

const LIMIT = 4096;
export const OMITTED_COMMAND = "[command too large to verify]";
const binary = "[binary content omitted]";

export function omitBinary(text: string): string {
  if (text.length < 512) return text;
  return text.replace(/[A-Za-z0-9+/_-]{512,}={0,2}/g, binary);
}

/** Display and replay evidence only. Permission checks and execution must keep the original command. */
export function commandTitle(command: string): string {
  const compact = omitBinary(command);
  const safe = compact.length > LIMIT ? OMITTED_COMMAND : redactSecretsInText(compact);
  if (compact === command && safe.length <= LIMIT && compact.length <= LIMIT) return safe;
  const id = createHash("sha256").update(command).digest("hex").slice(0, 16);
  return (safe.length > LIMIT ? OMITTED_COMMAND : safe) + " #" + id;
}
