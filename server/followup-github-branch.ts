import { ShortenedAnswerError } from "./connected-reads.ts";
import { GITHUB_TOOLS } from "./share-github-repo.ts";

export const GITHUB_COMPARE_TOOL = "GITHUB_COMPARE_TWO_COMMITS";
export interface CommitBranch { branch?: string; baseline?: string }
type Row = Record<string, unknown>;
const row = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
const fullSha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{40}$/i.test(v);
const count = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
function unwrap(value: unknown) {
  const data = row(value);
  return row(data.response_data ?? data.details ?? data.data ?? data);
}

export async function compareBranch(target: { owner: string; repo: string }, watch: CommitBranch,
  read: (slug: string, args: Record<string, string | number | boolean>) => Promise<unknown>) {
  const repository = target.owner + "/" + target.repo;
  const branch = watch.branch ?? unwrap(await read(GITHUB_TOOLS.repository, target)).default_branch;
  if (typeof branch !== "string" || !branch || branch.startsWith("-") || branch.endsWith(".") ||
      branch.includes("..") || branch.includes("@{") || /[\p{Cc}\s~^:?*[\\]/u.test(branch) ||
      branch.split("/").some(part => !part || part.startsWith(".") || part.endsWith(".lock"))) throw new Error("Invalid GitHub branch");
  const baseline = watch.baseline?.toLowerCase();
  if (baseline !== undefined && !/^[a-f0-9]{7,40}$/.test(baseline)) throw new Error("Invalid GitHub branch baseline");
  const ref = unwrap(await read(GITHUB_TOOLS.branch, { ...target, branch }));
  const sha = row(ref.commit).sha;
  if (ref.name !== branch || !fullSha(sha)) throw new Error("Invalid GitHub branch HEAD");
  const branchHead = sha.toLowerCase();
  const object = repository + "/branches/" + branch;
  const urlRoot = "https://github.com/" + repository;
  const snapshot = { object, branchName: branch, branchHead, branchBase: undefined, url: urlRoot + "/commit/" + branchHead,
    text: JSON.stringify({ repository, branch, head: branchHead }) };
  // Commit timestamps can predate the push by years. HEAD is the cursor.
  if (baseline === undefined || baseline === branchHead) return snapshot;
  const compareArgs = { ...target, basehead: baseline + "..." + branchHead };
  let comparison: Row;
  let metadataOnly = false;
  try {
    comparison = unwrap(await read(GITHUB_COMPARE_TOOL, { ...compareArgs, page: 1, per_page: 10 }));
  } catch (error) {
    if (!(error instanceof ShortenedAnswerError)) throw error;
    // GitHub includes all file patches on page one only. Later pages still
    // identify the immutable base and report totals, even for a large diff.
    comparison = unwrap(await read(GITHUB_COMPARE_TOOL, { ...compareArgs, page: 2, per_page: 1 }));
    metadataOnly = true;
  }
  const base = row(comparison.base_commit).sha;
  if (!fullSha(base) || !base.toLowerCase().startsWith(baseline)) throw new Error("Invalid GitHub comparison base");
  const branchBase = base.toLowerCase();
  if (branchBase === branchHead && comparison.status === "identical") return snapshot;
  const { status, ahead_by, behind_by, total_commits, commits, files } = comparison;
  if (branchBase === branchHead || !count(ahead_by) || !count(behind_by) || !count(total_commits) ||
      !(status === "ahead" && ahead_by > 0 && !behind_by || status === "behind" && behind_by > 0 && !ahead_by ||
        status === "diverged" && ahead_by > 0 && behind_by > 0) ||
      !Array.isArray(commits) || (metadataOnly ? commits.length !== (total_commits >= 2 ? 1 : 0) :
        !Array.isArray(files) || commits.length !== Math.min(total_commits, 10))) throw new Error("Incomplete GitHub branch comparison");
  const commitSample = commits.map(value => {
    const { sha, commit } = row(value);
    const message = row(commit).message;
    if (!fullSha(sha) || typeof message !== "string") throw new Error("Invalid GitHub comparison commit");
    return { sha, title: message.split("\n", 1)[0]!.slice(0, 240) };
  });
  if (!metadataOnly && total_commits > 0 && total_commits <= 10 && commitSample.at(-1)?.sha.toLowerCase() !== branchHead) throw new Error("Invalid GitHub comparison head");
  // The branch lookup already supplied the current head, including its title.
  const headMessage = row(row(ref.commit).commit).message;
  if (metadataOnly && ahead_by > 0 && typeof headMessage === "string" && !commitSample.some(c => c.sha === branchHead)) {
    commitSample.push({ sha: branchHead, title: headMessage.split("\n", 1)[0]!.slice(0, 240) });
  }
  const fileSample = !metadataOnly && Array.isArray(files) ? files.slice(0, 15).map(value => {
    const { filename, status, additions, deletions } = row(value);
    if (typeof filename !== "string" || typeof status !== "string") throw new Error("Invalid GitHub comparison file");
    return { filename: filename.slice(0, 256), status, additions, deletions };
  }) : undefined;
  return { object, branchName: branch, branchHead, branchBase, url: urlRoot + "/compare/" + branchBase + "..." + branchHead,
    text: JSON.stringify({ repository, branch, base: branchBase, head: branchHead, status, ahead_by, behind_by,
      total_commits, commits: commitSample, files: fileSample, filesReturned: Array.isArray(files) && !metadataOnly ? files.length : undefined,
      ...(metadataOnly ? { fileDetailsUnavailable: "GitHub comparison exceeded connector response size" } : {}) }) };
}
