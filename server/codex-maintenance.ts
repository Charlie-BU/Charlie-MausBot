import { maintainCodex } from "./drivers/codex-cold.ts";

const [, , mode, home] = process.argv;
if (!home || !["plan", "apply", "verify", "rollback"].includes(mode)) throw Error("Expected plan|apply|verify|rollback and absolute managed Codex home");
console.log(JSON.stringify(await maintainCodex(home, mode as Parameters<typeof maintainCodex>[1])));
