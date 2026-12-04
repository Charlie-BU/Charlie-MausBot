import type { ProactiveMatter, ProactiveWatch } from "../shared/proactive-v2.ts";

type Intent = Pick<ProactiveMatter, "title" | "summary"> & Partial<Pick<ProactiveMatter, "evidence">>;
const sha = /^[0-9a-f]{7,40}$/i;
const branchIntent = /\b(?:new commits?|commits|push(?:es)?|branch (?:updates?|changes?|head))\b|分支.{0,16}(?:改动|变更|更新|提交)|(?:新|最新|每次)提交|提交(?:变更|动态|提醒)|推送(?:记录|更新)/i;
const actionsIntent = /\b(?:CI|(?:GitHub )?Actions|workflows?|runners?|builds?|packaging|pipeline)\b|工作流|构建|持续集成|打包|流水线/i;

export function effectiveGithubMode(watch: ProactiveWatch, matter?: Intent): "actions" | "commits" {
  if (watch.githubMode) return watch.githubMode;
  if (watch.workflow || watch.object?.includes("/actions/runs/")) return "actions";
  for (const field of [matter?.title, matter?.summary]) {
    const text = watch.repository ? field?.replaceAll(watch.repository, "") : field;
    if (text && actionsIntent.test(text)) return "actions";
    if (text && (branchIntent.test(text) || text.match(reported) || text.match(baseline))) return "commits";
  }
  if (watch.ref && sha.test(watch.ref)) return "actions";
  const runs = "https://github.com/" + watch.repository?.toLowerCase() + "/actions/runs/";
  if (matter?.evidence?.some(e => e.source === "github" && e.url?.toLowerCase().startsWith(runs))) return "actions";
  return "commits";
}

export function effectiveCommitBranch(watch: ProactiveWatch): string | undefined {
  if (watch.githubMode === "commits" || !watch.ref || !sha.test(watch.ref)) return watch.ref;
  return undefined;
}

const hashGroup = String.raw`(?<![a-z0-9])([a-f0-9]{7,40})(?![a-z0-9])`;
const delimiters = String.raw`[\s:=：为是至到的\x60"'*（）()]{0,14}`;
const checkpointPattern = (before: string, after: string) =>
  new RegExp("(?:" + before + ")" + delimiters + hashGroup + "|" + hashGroup + delimiters + "(?:" + after + ")", "ig");
const reported = checkpointPattern(
  String.raw`last (?:reported|notified|processed)(?: (?:commit|sha))?|已(?:补报|通知|报告|处理)(?:到|至)?(?:的?提交)?|上次(?:通知|补报|报告|处理)(?:到|至)?`,
  String.raw`(?:作为|记为|记录为).{0,14}(?:补报|已通知|上次通知)|as (?:the )?last reported`,
);
const baseline = checkpointPattern(
  String.raw`baseline(?: (?:commit|sha))?|starting (?:commit|point)|(?:current|initial) (?:head|commit)|基线(?:提交)?|起点|当前提交`,
  String.raw`起算|开始(?:跟踪|跟进)|(?:作为|记为|记录为).{0,14}(?:基线|起点)|as (?:the )?baseline`,
);

/** Recover an explicitly reported position, falling back to an earlier starting point. */
export function legacyBranchBaseline(matter: ProactiveMatter, watch: ProactiveWatch): string | undefined {
  if (watch.baselineSha) return watch.baselineSha;
  const selectors = matter.watches.filter(w => w.source === "github");
  const sameScope = selectors.length > 0 && selectors.every(w => w.repository?.toLowerCase() === watch.repository?.toLowerCase()
    && w.ref === watch.ref && w.account === watch.account && w.principal === watch.principal && effectiveGithubMode(w, matter) === "commits");
  if (!sameScope) return undefined;
  const notes = [
    ...matter.evidence.filter(e => e.source === "chat").map(e => ({ at: e.at, text: e.text })),
    ...matter.trace.filter(e => e.eventId.startsWith("chat-") && (e.kind === "created" || e.kind === "updated")).map(e => ({ at: e.at, text: e.detail })),
    { at: matter.updatedAt, text: matter.summary },
  ].sort((a, b) => b.at - a.at);
  for (const pattern of [reported, baseline]) {
    for (const { text } of notes) {
      const match = [...text.matchAll(pattern)].at(-1);
      if (match) return (match[1] ?? match[2])!.toLowerCase();
    }
  }
  return watch.ref && sha.test(watch.ref) && !watch.githubMode ? watch.ref : undefined;
}
